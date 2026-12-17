"""Compress Unity's sampled local bone poses for the JYX3 motion bank.

Only used offline by export-jyx2-motion.ts. Requires Python 3 and numpy.
Run after Unity, never in the archived project. No FBX or generated code ships.
"""
import gzip
import json
import os
from pathlib import Path
import struct
import sys

os.environ.setdefault("OPENBLAS_NUM_THREADS", "4")
import numpy as np

project = Path(sys.argv[1])
output = Path(sys.argv[2])
config = json.loads((project / "input.json").read_text("utf-8"))
bank = {k: config[k] for k in ("skills", "defaults", "controllers")}
bank.update(version=1, rigs={}, curves=[], clips={}, local={}, timelines={}, battleTransforms={})
payload = bytearray()
groups = {}


def mul(a, b):
    x, y, z, w = np.moveaxis(a, -1, 0)
    i, j, k, l = np.moveaxis(b, -1, 0)
    return np.stack([w*i+x*l+y*k-z*j, w*j-x*k+y*l+z*i,
                     w*k+x*j-y*i+z*l, w*l-x*i-y*j-z*k], axis=-1)


def inverse(q):
    return np.array(q) * [-1, -1, -1, 1]


def normalize(q):
    return q / np.maximum(np.linalg.norm(q, axis=-1, keepdims=True), 1e-10)


def array(v):
    return np.round(v, 8).tolist()


def curves(values, precision):
    # Every row is an independently quantized basis curve. Separate channels
    # in the raw byte stream to make the gzip dictionary useful across frames.
    size, frames, width = values.shape
    step = np.maximum(precision, np.max(np.abs(values), axis=(1, 2)) / 32760)
    quantized = np.rint(values / step[:, None, None]).astype("<i2")
    offset = len(payload) // 2
    payload.extend(quantized.transpose(0, 2, 1).tobytes())
    index = len(bank["curves"])
    bank["curves"].append([offset, frames, width])
    return index, step, quantized


def pack_joint(joint, entries):
    # In the avatar's pre/post rotation basis, most joints have exactly one
    # common rotation curve. PCA recovers this and the few extra axes needed
    # for twist, body proportions and Unity's center-of-mass compensation.
    # Fit offline only. The player only evaluates a small linear combination.
    rotation = joint < 100
    values = np.stack([v for _, _, v in entries]).astype(np.float64)
    if rotation:
        signs = (values[0, 1:] * values[0, :-1]).sum(axis=1)
        values[0, 1:] *= np.cumprod(np.where(signs < 0, -1, 1))[:, None]
        values *= np.where((values[:1] * values).sum(axis=2, keepdims=True) < 0, -1, 1)
    n, frames, size = values.shape
    flat = values.reshape(n, -1)
    energy, axes = np.linalg.eigh(flat @ flat.T)
    # Bound reconstruction error even for outliers such as a fast somersault.
    tolerance = .003 if rotation else .0035
    rank = int(np.sum(energy > n * frames * (tolerance * .045) ** 2))
    rank = min(n, 26 if joint in (0, 100) else 8, max(1, rank))
    axes = axes[:, -rank:][:, ::-1]
    peak = np.max(np.abs(axes), axis=0)
    basis = (axes.T @ flat * peak[:, None]).reshape(rank, frames, size)
    curve, step, samples = curves(basis, tolerance * .038)
    weights = axes / peak * step
    reconstructed = (weights @ samples.astype(np.float64).reshape(rank, -1)).reshape(values.shape)
    if rotation:
        reconstructed = normalize(reconstructed)
    errors = np.linalg.norm(reconstructed - values, axis=-1)
    for i, (model, binding, _) in enumerate(entries):
        # Sparse exact exceptions are cheaper than extra basis curves for all
        # characters. Entries are sorted by frame for cheap random access.
        frames = np.flatnonzero(errors[i] > tolerance)
        binding.update(c=curve, w=weights[i].tolist())
        if frames.size:
            binding["fix"] = [[int(f), *array(values[i, f])] for f in frames]
        bank["rigs"][model].append(binding)


def human(model, desc, raw):
    bank["rigs"][model] = []
    start = 0
    for take in desc["takes"]:
        take["start"] = start
        start += take["count"]
        existing = bank["clips"].setdefault(take["id"], take)
        if take != existing:
            raise ValueError("Sample times differ between rigs: " + model)
    for i, bone in enumerate(desc["bones"]):
        b = bone["human"]
        rest = np.array(bone["rest"])
        data = raw[:, i, :].astype(np.float64)
        scale = bone["scale"]
        name = bone["name"]
        if b >= 0:
            pre, post = normalize(np.array(bone["pre"])), normalize(np.array(bone["post"]))
            q = mul(inverse(pre), mul(data[:, 3:], post))
            if b == 0:
                pre = mul(pre, q[0])
                q = mul(inverse(q[0]), q)
            groups.setdefault(b, []).append((model, dict(n=name, a=array(pre), b=array(inverse(post))), q))
        if np.max(np.abs(data[:, :3] - rest[:3])) * abs(scale) > .00005:
            if np.max(np.ptp(data[:, :3], axis=0)) * abs(scale) < .00005:
                bank["rigs"][model].append(dict(n=name, p=array(data[0, :3])))
            else:
                groups.setdefault(100+b, []).append((model, dict(n=name, s=scale), data[:, :3] * scale))


def local_take(model, desc, take, raw):
    # Generic rigs (animals, props and Story Timeline tracks) cannot share
    # humanoid axes. Keep only tracks that differ from the original bind pose.
    tracks = []
    for i, bone in enumerate(desc["bones"]):
        rest = np.array(bone["rest"])
        for a, b in [(0, 3), (3, 7)]:
            data = raw[:, i, a:b].astype(np.float64)
            if a == 3:
                signs = np.sum(data[1:] * data[:-1], axis=1)
                data[1:] *= np.cumprod(np.where(signs < 0, -1, 1))[:, None]
                if data[0] @ rest[a:b] < 0:
                    data *= -1
            tolerance = .00015 if a == 3 else .00008 / max(.0001, abs(bone["scale"]))
            if np.max(np.abs(data - rest[a:b])) < tolerance:
                continue
            if np.max(np.ptp(data, axis=0)) < tolerance:
                data = data[:1]
            curve, step, _ = curves(data[None], tolerance)
            tracks.append(dict(n=bone["name"], c=curve, w=step.tolist()))
    if tracks:
        bank["local"].setdefault(model, {})[take["id"]] = dict(**take, start=0, tracks=tracks)


def sample(model, file, shared):
    desc = json.loads(file.with_suffix(".json").read_text("utf-8"))
    raw = np.memmap(file.with_suffix(".bin"), "<f4", "r").reshape(-1, len(desc["bones"]), 7)
    if not np.isfinite(raw).all():
        raise ValueError("Non-finite pose in " + model)
    if shared:
        transform = desc["modelTransform"]
        if transform != [1, 1, 1, 0, 0, 0, 1]:
            bank["battleTransforms"][model] = transform
    if shared and desc["human"]:
        human(model, desc, raw)
    else:
        pos = 0
        for take in desc["takes"]:
            local_take(model, desc, take, raw[pos:pos+take["count"]])
            pos += take["count"]


for avatar in config["avatars"]:
    sample(avatar["model"], project / "Raw" / avatar["model"], True)
sample("Xiaoyaozi", project / "Raw/Xiaoyaozi", True)
for joint, entries in sorted(groups.items()):
    pack_joint(joint, entries)

# Skin mesh names survive embedding in scenes even when GLTFLoader suffixes
# duplicate node names. Use those names to find the original actor skeleton.
bank["skins"] = {}
for avatar in config["avatars"]:
    model = avatar["model"]
    with (output.parent / "models" / (model + ".glb")).open("rb") as glb:
        glb.seek(12)
        length, _ = struct.unpack("<II", glb.read(8))
        scene = json.loads(glb.read(length))
    for node in scene["nodes"]:
        if "skin" in node:
            bank["skins"].setdefault(node["name"].lower(), model)

sample("Eagle", project / "Raw/Eagle", False)
bank["skins"]["eagle_01_0_skin"] = "Eagle"
bank["skins"]["xiaoyaozi_skin"] = "Xiaoyaozi"
seen = set()
for binding in config["bindings"]:
    name, model = binding["name"], binding["model"]
    key = (name, binding.get("target"))
    if key in seen:
        continue
    seen.add(key)
    take_id = binding["id"]
    actor = dict(model=model, id=take_id, world=binding["world"])
    if model.startswith("effect_"):
        actor["effect"] = model[7:]
        actor["duration"] = 59 / 60
    else:
        file = project / "Raw" / f"timeline-{take_id}"
        sample(model, file, False)
        take = bank["local"][model][take_id]
        actor["duration"] = take["duration"]
        # Tracks with transform offsets drive the actor relative to its parent.
        # Other tracks displace the actor relative to its placement in the scene.
        if any(t["n"] == "__actorRoot" for t in take["tracks"]) and "parent" in binding:
            actor["world"] = binding["parent"]
        if name.endswith("思过崖_令狐冲演练"):
            actor["world"] = binding["parent"]
    bank["timelines"].setdefault(name, []).append(actor)

header = json.dumps(bank, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")
raw_file = struct.pack("<I", len(header)) + header + bytes(len(header) % 2) + payload
packed = gzip.compress(raw_file, compresslevel=9, mtime=0)
output.parent.mkdir(parents=True, exist_ok=True)
output.write_bytes(packed)
print(f"Motion bank: {len(bank['rigs'])} humanoids, {len(bank['clips'])} shared clips, "
      f"{sum(len(v) for v in bank['local'].values())} local takes, {len(packed):,} bytes.")
