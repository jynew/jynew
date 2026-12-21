#!/usr/bin/env python3
"""One-shot Steam ticket verifier for the bundled linux64 Steamworks v013 game server.

No network listener. Read requests only from the parent on stdin. A successful
BeginAuthSession means "queued": only callback 143 with response 0 grants a seat.
"""
import ctypes as c
import json
import os
import pathlib
import select
import sys
import time

lib = c.CDLL(str(pathlib.Path(__file__).resolve().with_name("libsteam_api.so")))
ptr, integer, u16, u32, u64, boolean = c.c_void_p, c.c_int32, c.c_uint16, c.c_uint32, c.c_uint64, c.c_bool


def bind(name, result, *args):
    fn = getattr(lib, name)
    fn.argtypes, fn.restype = args, result
    return fn


def report(**row):
    print("STEAM " + json.dumps(row, separators=(",", ":")), flush=True)


class Callback(c.Structure):
    _pack_ = 4
    _fields_ = [("user", integer), ("code", integer), ("data", ptr), ("length", integer)]


def main():
    app_id = os.environ.get("SteamAppId", "2098790")
    if not app_id.isdigit():
        raise ValueError("invalid app id")
    os.environ["SteamGameId"] = os.environ["SteamAppId"] = app_id
    # Auth only. No server browser advertising, VAC or external game socket.
    init = bind("SteamInternal_GameServer_Init", boolean, u32, u16, u16, u16, integer, c.c_char_p)
    if not init(0, 0, 0, 65535, 2, b"1.0.0.0"):
        raise RuntimeError("SteamGameServer_Init failed")
    server = bind("SteamAPI_SteamGameServer_v013", ptr)()
    if not server:
        raise RuntimeError("Steam game server interface unavailable")

    def api(name, result, *args):
        fn = bind("SteamAPI_ISteamGameServer_" + name, result, ptr, *args)
        return lambda *values: fn(server, *values)

    bind("SteamAPI_ManualDispatch_Init", None)()
    pipe = bind("SteamGameServer_GetHSteamPipe", integer)()
    pump = bind("SteamAPI_ManualDispatch_RunFrame", None, integer)
    pop = bind("SteamAPI_ManualDispatch_GetNextCallback", boolean, integer, c.POINTER(Callback))
    release = bind("SteamAPI_ManualDispatch_FreeLastCallback", None, integer)
    logged_on = api("BLoggedOn", boolean)
    begin = api("BeginAuthSession", integer, ptr, integer, u64)
    end = api("EndAuthSession", None, u64)
    api("SetProduct", None, c.c_char_p)(app_id.encode())
    api("SetGameDescription", None, c.c_char_p)(b"JYX3")
    api("SetModDir", None, c.c_char_p)(b"jyx3")
    api("SetDedicatedServer", None, boolean)(True)
    api("EnableHeartbeats", None, boolean)(False)
    api("LogOnAnonymous", None)()
    pending = {}
    last_ready = None
    started = time.monotonic()
    last_online = started
    last_report = started
    buf = b""
    probe = "--probe" in sys.argv

    def finish(user, status):
        entry = pending.pop(user, None)
        if entry:
            end(user)
            report(id=entry[0], status=status)

    try:
        while True:
            pump(pipe)
            cb = Callback()
            while pop(pipe, c.byref(cb)):
                try:
                    if cb.code == 143 and cb.data and cb.length >= 12:
                        user = u64.from_address(cb.data).value
                        result = integer.from_address(cb.data + 8).value
                        finish(user, "verified" if result == 0 else "rejected")
                finally:
                    release(pipe)
            ready = logged_on()
            if last_ready != ready or time.monotonic() - last_report >= 5:
                last_report = time.monotonic()
                report(ready=ready)
                last_ready = ready
            if ready:
                last_online = time.monotonic()
            elif not probe and time.monotonic() - last_online > 45:
                # A failed Steam login can stop retrying. The parent restarts only
                # this verifier while the authority continues to run live games.
                return 1
            if probe:
                if ready:
                    return 0
                if time.monotonic() - started > 32:
                    return 1
                time.sleep(0.04)
                continue
            for user, (_, deadline) in list(pending.items()):
                if deadline < time.monotonic() or not ready:
                    finish(user, "unavailable")
            if not select.select([0], [], [], 0.04)[0]:
                continue
            part = os.read(0, 16384)
            if not part:
                return 0
            buf += part
            if len(buf) > 32768:
                return 1
            while b"\n" in buf:
                line, buf = buf.split(b"\n", 1)
                # Only the parent can write here. Do not log unparsed ticket data.
                try:
                    data = json.loads(line)
                    key, user = data["id"], int(data["steamId"])
                    ticket = bytes.fromhex(data["ticket"])
                except (ValueError, KeyError, TypeError, RecursionError):
                    return 1
                if type(key) is not int or not 0 < user < 2**64 or not 16 <= len(ticket) <= 4096:
                    return 1
                if not ready or user in pending or len(pending) >= 64:
                    report(id=key, status="unavailable")
                elif begin(ticket, len(ticket), user) != 0:
                    report(id=key, status="rejected")
                else:
                    pending[user] = (key, time.monotonic() + 8)
    finally:
        for user in pending:
            end(user)
        api("LogOff", None)()
        bind("SteamGameServer_Shutdown", None)()


if __name__ == "__main__":
    sys.exit(main())
