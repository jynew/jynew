// Run only in the isolated project prepared by scripts/export-jyx2-motion.ts.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using UnityEditor;
using UnityEngine;
using UnityEngine.Animations;
using UnityEngine.Playables;
using UnityEngine.Timeline;
using Object = UnityEngine.Object;

public static class Jyx3MotionSampler
{
    [Serializable] class Source { public int id, fps; public string path, fileId; }
    [Serializable] class Model { public string model, path; }
    [Serializable] class Timeline { public string key, path; }
    [Serializable] class Binding
    {
        public string name, path, key, track, target, model;
        public int id;
        public bool dynamic;
    }
    [Serializable] class Input
    {
        public Source[] clips;
        public Model[] avatars, extras;
        public Timeline[] timelines;
        public Binding[] bindings;
    }
    [Serializable] class Bone
    {
        public int human;
        public string name;
        public float[] rest, pre, post;
        public float scale;
    }
    [Serializable] class Take
    {
        public int id, count;
        public string name;
        public float duration;
        public bool loop;
    }
    [Serializable] class Result
    {
        public bool human;
        public float height;
        public float[] modelTransform;
        public List<Bone> bones = new List<Bone>();
        public List<Take> takes = new List<Take>();
    }

    class Skeleton
    {
        public readonly Animator anim;
        public readonly Transform[] bones;
        public readonly Result result;
        readonly Quaternion[] rotations;
        readonly Vector3[] positions;
        readonly Vector3[] scales;

        static float[] Basis(Avatar avatar, string name, int index)
        {
            if (index < 0) return null;
            var method = typeof(Avatar).GetMethod(name, BindingFlags.NonPublic | BindingFlags.Instance);
            if (method == null) return null;
            var q = (Quaternion)method.Invoke(avatar, new object[] { index });
            return new[] {q.x, -q.y, -q.z, q.w};
        }

        public Skeleton(GameObject go, bool includeRoot = false)
        {
            go.transform.SetPositionAndRotation(Vector3.zero, Quaternion.identity);
            go.transform.localScale = Vector3.one;
            anim = go.GetComponentInChildren<Animator>(true) ?? go.AddComponent<Animator>();
            for (var t = anim.transform; t != null; t = t.parent) t.gameObject.SetActive(true);
            anim.enabled = true;
            anim.runtimeAnimatorController = null;
            anim.cullingMode = AnimatorCullingMode.AlwaysAnimate;
            anim.applyRootMotion = false;
            result = new Result { human = anim.isHuman, height = anim.isHuman ? anim.humanScale : 1 };
            var ids = new Dictionary<Transform, int>();
            if (anim.isHuman) {
                for (int i = 0; i < (int)HumanBodyBones.LastBone; i++) {
                    var tf = anim.GetBoneTransform((HumanBodyBones)i);
                    if (tf != null) ids[tf] = i;
                }
            }
            bones = go.GetComponentsInChildren<Transform>(true).Where(t => includeRoot || t != go.transform).ToArray();
            rotations = bones.Select(t => t.localRotation).ToArray();
            positions = bones.Select(t => t.localPosition).ToArray();
            scales = bones.Select(t => t.localScale).ToArray();
            foreach (var b in bones) {
                int i = ids.TryGetValue(b, out var n) ? n : -1;
                var rest = new float[7];
                Copy(b, rest, 0);
                result.bones.Add(new Bone {
                    name = b == go.transform ? "__actorRoot" : b.name, human = i, rest = rest,
                    scale = b.parent == null ? 1 : b.parent.lossyScale.x,
                    pre = Basis(anim.avatar, "GetPreRotation", i), post = Basis(anim.avatar, "GetPostRotation", i)
                });
            }
        }
        public void Reset()
        {
            for (int b = 0; b < bones.Length; b++) {
                bones[b].SetLocalPositionAndRotation(positions[b], rotations[b]);
                bones[b].localScale = scales[b];
            }
        }
        static void Copy(Transform t, float[] data, int i)
        {
            t.GetLocalPositionAndRotation(out var p, out var q);
            // Unity LH to glTF RH, identical to the model exporter.
            data[i] = -p.x; data[i+1] = p.y; data[i+2] = p.z;
            data[i+3] = q.x; data[i+4] = -q.y; data[i+5] = -q.z; data[i+6] = q.w;
        }
        public void Record(Stream output, Take take, int fps, Action<double> evaluate)
        {
            take.count = Mathf.Clamp(Mathf.CeilToInt(take.duration * fps) + 1, 2, 2401);
            var data = new float[take.count * bones.Length * 7];
            int n = 0;
            for (int f = 0; f < take.count; f++) {
                evaluate((double)take.duration * f / (take.count - 1));
                foreach (var bone in bones) {
                    Copy(bone, data, n);
                    n += 7;
                }
            }
            var bytes = new byte[data.Length * sizeof(float)];
            Buffer.BlockCopy(data, 0, bytes, 0, bytes.Length);
            output.Write(bytes, 0, bytes.Length);
            result.takes.Add(take);
        }
    }

    static AnimationClip Load(Source s)
    {
        var all = AssetDatabase.LoadAllAssetsAtPath(s.path).OfType<AnimationClip>();
        foreach (var c in all) {
            if (AssetDatabase.TryGetGUIDAndLocalFileIdentifier(c, out string _, out long id) &&
                id.ToString() == s.fileId) return c;
        }
        throw new Exception("Missing clip " + s.path + " " + s.fileId + " (" +
            string.Join(", ", all.Select(c => c.name)) + ")");
    }

    static void Sample(Model m, Input input, AnimationClip[] clips)
    {
        var go = Object.Instantiate(AssetDatabase.LoadAssetAtPath<GameObject>(m.path));
        try {
            // BattleRole instantiates the prefab and zeroes only its position.
            // Store the authored scale and rotation separately. GLBs and bone
            // samples are both normalized, so this must be applied just once.
            var scale = go.transform.localScale;
            var rot = go.transform.localRotation;
            var rig = new Skeleton(go);
            rig.result.modelTransform = new[] { scale.x, scale.y, scale.z, rot.x, -rot.y, -rot.z, rot.w };
            var file = "Raw/" + m.model;
            using (var stream = File.Create(file + ".bin")) {
                foreach (var s in input.clips) {
                    var clip = clips[s.id];
                    if (clip.isHumanMotion != rig.anim.isHuman) continue;
                    rig.Reset();
                    var graph = PlayableGraph.Create("Sample " + m.model);
                    try {
                        graph.SetTimeUpdateMode(DirectorUpdateMode.Manual);
                        var output = AnimationPlayableOutput.Create(graph, "Motion", rig.anim);
                        var playable = AnimationClipPlayable.Create(graph, clip);
                        // Animancer defaults to having both IK passes disabled.
                        playable.SetApplyFootIK(false);
                        playable.SetApplyPlayableIK(false);
                        output.SetSourcePlayable(playable);
                        rig.Record(stream, new Take {
                            id = s.id, name = clip.name, duration = Mathf.Max(clip.length, 1f / 30f), loop = clip.isLooping || clip.length == 0,
                        }, s.fps, time => {
                            playable.SetTime(Math.Min(time, clip.length));
                            graph.Evaluate(0f);
                        });
                    } finally { graph.Destroy(); }
                }
            }
            File.WriteAllText(file + ".json", JsonUtility.ToJson(rig.result));
            Debug.Log("Sampled " + m.model + ": " + rig.result.takes.Count + " clips, " +
                rig.result.bones.Count(b => b.human >= 0) + " human bones.");
        } finally { Object.DestroyImmediate(go); }
    }

    static void SampleTimeline(Input input, Binding binding)
    {
        var tl = input.timelines.First(t => t.key == binding.key);
        var asset = AssetDatabase.LoadAssetAtPath<TimelineAsset>(tl.path);
        if (asset == null) throw new Exception("Missing timeline " + tl.path);
        var tracks = input.bindings.Where(b => b.name == binding.name && b.target == binding.target)
            .Select(b => b.track).ToHashSet();
        var host = new GameObject("Timeline sampler");
        var director = host.AddComponent<PlayableDirector>();
        var go = Object.Instantiate(AssetDatabase.LoadAssetAtPath<GameObject>(binding.path));
        try {
            var rig = new Skeleton(go, true);
            director.playOnAwake = false;
            director.timeUpdateMode = DirectorUpdateMode.Manual;
            director.extrapolationMode = DirectorWrapMode.Hold;
            director.playableAsset = asset;
            int matches = 0;
            foreach (var output in asset.outputs) {
                if (output.outputTargetType != typeof(Animator)) continue;
                var track = output.sourceObject as AnimationTrack;
                if (!track || track.mutedInHierarchy) continue;
                AssetDatabase.TryGetGUIDAndLocalFileIdentifier(track, out string _, out long id);
                if (!binding.dynamic && !tracks.Contains(id.ToString())) continue;
                director.SetGenericBinding(track, rig.anim);
                matches++;
            }
            if (matches == 0) {
                Debug.LogWarning("No active animation tracks " + binding.name + "/" + binding.model);
                return;
            }
            director.RebuildGraph();
            string file = "Raw/timeline-" + binding.id;
            using (var stream = File.Create(file + ".bin")) {
                var take = new Take { id = binding.id, name = binding.name, duration = (float)asset.duration };
                rig.Record(stream, take, 24, time => {
                    // At exactly t = 0 a zero-weight ease-in can expose the avatar reference pose.
                    director.time = Math.Min(Math.Max(time, 0.0001), asset.duration - 0.00001);
                    director.Evaluate();
                });
            }
            File.WriteAllText(file + ".json", JsonUtility.ToJson(rig.result));
            Debug.Log("Timeline " + binding.id + " " + binding.name + " " + binding.model +
                " " + matches + " tracks " + asset.duration.ToString("F3") + "s");
        } finally {
            director.Stop();
            Object.DestroyImmediate(host);
            Object.DestroyImmediate(go);
        }
    }

    static void Timelines(Input input)
    {
        var seen = new HashSet<string>();
        foreach (var b in input.bindings) {
            if (string.IsNullOrEmpty(b.path) || !seen.Add(b.name + "/" + b.target)) continue;
            SampleTimeline(input, b);
        }
    }

    public static void ExportTimelines() => Timelines(JsonUtility.FromJson<Input>(File.ReadAllText("input.json")));

    public static void Export()
    {
        var input = JsonUtility.FromJson<Input>(File.ReadAllText("input.json"));
        var clips = input.clips.Select(Load).ToArray();
        foreach (var m in input.avatars) Sample(m, input, clips);
        foreach (var extra in input.extras.Where(m => m.model == "Eagle" || m.model == "Xiaoyaozi"))
            Sample(extra, input, clips);
        Timelines(input);
    }
}
