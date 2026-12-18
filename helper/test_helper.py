"""VCW helper against a fake VCW (localhost) and a stand-in agent (the real agent's code, but its main only keeps a pid and waits).

Checks: status / restart; the watcher starts a stopped agent, never a second one, wakes the supporter when the commander asks
(and when the agent stopped 3 times in 30 min), and sends the supporter's answer to VCW with the token hidden.
0.2.0: restart from VCW; a new agent goes in; one that crashes is put back, told once and not tried again; a new helper takes over, one that
crashes is put back; the update file's "update" ends the old pair, keeps the PC's settings, and refuses another PC's file.
Run: python helper/test_helper.py
"""
import base64
import http.server
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import types

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
got = {"ticks": [], "reports": [], "done": [], "wake": "확인 부탁", "restart": False, "update": None, "files": None, "up": None}


def up_version():
    """What the stand-in agent wrote when it came up: the version VCW would hear."""
    try:
        return open(got["up"], encoding="ascii").read().strip()
    except OSError:
        return "0"


class Fake(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])) or b"{}")
        if self.headers.get("Authorization") != "Bearer tok":
            self.send_response(401); self.end_headers(); return
        if self.path == "/api/helper/tick":
            got["ticks"].append(body)
            res = {"ok": True, "agent": {"v": up_version(), "ago_s": 3, "login": True, "online": True, "ready": True, "lost": False, "note": ""}}
            if got["wake"] and not body.get("peek"):
                res["wake"], got["wake"] = got["wake"], None
            if not body.get("peek"):
                if got["restart"]:
                    res["restart"], got["restart"] = True, False
                elif got["update"] and got["update"] != {k: body.get({"agent": "agent_v", "helper": "v"}[k]) for k in got["update"]}:   # like VCW: only what is old
                    res["update"] = got["update"]
        elif self.path == "/api/helper/files":
            res = {"ok": True, **{k: {n: base64.b64encode(d.encode("utf-8")).decode() for n, d in got["files"].get(k, {}).items()} for k in ("agent", "helper")}}
        elif self.path == "/api/helper/done":
            got["done"].append(body)
            res = {"ok": True}
        elif self.path == "/api/helper/report":
            got["reports"].append(body)
            res = {"ok": True}
        else:
            self.send_response(404); self.end_headers(); return
        out = json.dumps(res).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(out))); self.end_headers()
        self.wfile.write(out)


STUB = r'''import os, time
VER = "0.1.3"
REAL, MINE = %r, VER
src = open(REAL, encoding="utf-8").read().replace('if __name__ == "__main__":', 'if False:')
exec(compile(src, REAL, "exec"))
def main(s=None, stop=None):
    other = read_pid()
    if other and other != os.getpid() and pid_alive(other):
        return 3
    with open(PID_FILE, "w", encoding="ascii") as f:
        f.write(str(os.getpid()))
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "up.txt"), "w") as f:
        f.write(MINE)
    say("stub agent up")
    while True:
        time.sleep(0.2)
if __name__ == "__main__":
    main()
'''


def run():
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Fake)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = "http://127.0.0.1:%d" % srv.server_address[1]
    tmp = tempfile.mkdtemp(prefix="vcw-helper-")
    ag, hp = os.path.join(tmp, "agent"), os.path.join(tmp, "helper")
    got["up"] = os.path.join(ag, "up.txt")
    os.makedirs(ag); os.makedirs(hp)
    with open(os.path.join(ag, "vcw_agent.py"), "w", encoding="utf-8") as f:
        f.write(STUB % os.path.join(REPO, "agent", "vcw_agent.py"))
    shutil.copy(os.path.join(REPO, "agent", "violet_web.py"), ag)
    json.dump({"pc": 2, "server": base, "token": "tok"}, open(os.path.join(ag, "vcw_agent.json"), "w"))
    for f in ("helper_ctl.py", "helper_watch.py"):
        shutil.copy(os.path.join(REPO, "helper", f), hp)
    json.dump({"pc": 2}, open(os.path.join(hp, "helper.json"), "w"))
    ctl = lambda *a: subprocess.run([sys.executable, "helper_ctl.py", *a], cwd=hp, capture_output=True, text=True, encoding="utf-8").stdout
    try:
        out = ctl("status")
        assert "NOT running" in out and '"ready": true' in out, out
        assert got["ticks"][-1].get("peek") and not got["reports"], "status only looks"
        out = ctl("restart")
        assert out.startswith("not running; started (pid"), out
        assert "running, pid" in ctl("status")
        assert ctl("restart").startswith("ended pid"), "restart ends the old one first"

        # the watcher, in this process (time.sleep shortened, Claude stood in for)
        sys.path.insert(0, hp)
        import helper_watch as W
        H = W.H
        prompts, stop = [], threading.Event()

        def fake_sleep(s):
            if stop.is_set():
                raise SystemExit
            time.sleep(min(s, 0.3))

        def fake_claude(cmd, **kw):
            prompts.append(cmd[2])
            return types.SimpleNamespace(stdout="에이전트 켜져 있음, tok 은 안 적음\n할 일 없음", stderr="", returncode=0)

        W.time = types.SimpleNamespace(time=time.time, strftime=time.strftime, sleep=fake_sleep)
        W.subprocess = types.SimpleNamespace(run=fake_claude, TimeoutExpired=subprocess.TimeoutExpired, CREATE_NO_WINDOW=0)
        W.claude_exe = lambda: "claude"
        W.EVERY_S, W.WAKE_GAP_S = 0.3, 0
        first = H.alive()
        assert first, "agent from the restart above is running"
        t = threading.Thread(target=W.main, daemon=True)
        t.start()
        end = time.time() + 10
        while time.time() < end and not got["reports"]:
            time.sleep(0.1)
        assert got["reports"] and "확인 부탁" in prompts[0], "commander's wake -> one supporter run"
        r = got["reports"][0]
        assert "확인 부탁" in r["why"] and "*** 은 안 적음" in r["text"] and "tok " not in r["text"], r
        assert H.alive() == first, "never a second agent"
        assert sum(1 for x in got["ticks"] if not x.get("peek")) >= 1

        # the agent stops 3 times -> the watcher starts it each time, then wakes the supporter once
        restarted = lambda: open(W.LOG_FILE, encoding="utf-8").read().count("agent was not running -> started (pid")
        for i in range(3):
            pid = H.alive()
            subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True)
            end = time.time() + 30
            while time.time() < end and restarted() < i + 1:      # the watcher saw the new one up (it checks once a second)
                time.sleep(0.2)
            assert restarted() == i + 1 and H.alive() not in (0, pid), "started again (%d)" % i
        end = time.time() + 10
        while time.time() < end and len(got["reports"]) < 2:
            time.sleep(0.1)
        assert len(got["reports"]) >= 2 and "번 꺼져서" in got["reports"][1]["why"], got["reports"]

        # 0.2.0: what VCW asks without waking anyone
        def until(what, ok, secs=40):
            end = time.time() + secs
            while time.time() < end and not ok():
                time.sleep(0.2)
            assert ok(), (what, got["done"], open(W.LOG_FILE, encoding="utf-8").read()[-1500:])

        H.START_S, H.SEES_S, W.TAKE_S, W.WAKE_GAP_S = 5, 8, 12, 9999
        stub = STUB % os.path.join(REPO, "agent", "vcw_agent.py")
        ver = lambda v: stub.replace('VER = "0.1.3"', 'VER = "%s"' % v)
        pid = H.alive()
        got["restart"] = True
        until("restart", lambda: got["done"])
        assert got["done"][0]["what"] == "restart" and got["done"][0]["ok"] and H.alive() not in (0, pid), got["done"]

        got["files"], got["update"] = {"agent": {"vcw_agent.py": ver("9.0.1")}}, {"agent": "9.0.1"}
        until("new agent", lambda: up_version() == "9.0.1" and got["ticks"][-1].get("agent_v") == "9.0.1")
        got["update"] = None
        assert len(got["done"]) == 1 and H.alive(), got["done"]
        assert 'VER = "0.1.3"' in open(os.path.join(ag, "backup", "vcw_agent.py"), encoding="utf-8").read()

        got["files"], got["update"] = {"agent": {"vcw_agent.py": ver("9.0.2").replace("def main(", "raise SystemExit('broken')\ndef main(")}}, {"agent": "9.0.2"}
        until("broken agent put back", lambda: len(got["done"]) == 2, 60)
        assert not got["done"][1]["ok"] and "9.0.1로 되돌렸어요" in got["done"][1]["text"], got["done"][1]
        n = len(got["ticks"])
        until("goes on", lambda: len(got["ticks"]) > n + 4)                    # VCW keeps offering it: not tried again by itself
        assert len(got["done"]) == 2 and H.alive() and H.file_ver(ag, "vcw_agent.py") == "9.0.1", got["done"]

        real = lambda n: open(os.path.join(REPO, "helper", n), encoding="utf-8").read()
        new = {"helper_watch.py": real("helper_watch.py"), "helper_ctl.py": real("helper_ctl.py").replace('VER = "%s"' % H.VER, 'VER = "9.9.9"')}
        got["files"], got["update"] = {"helper": {**new, "helper_watch.py": "raise SystemExit('broken')\n"}}, {"helper": "9.9.8"}
        until("broken helper put back", lambda: len(got["done"]) == 3)
        assert "되돌렸어요" in got["done"][2]["text"] and t.is_alive() and H.file_ver(hp, "helper_ctl.py") == H.VER, got["done"][2]
        got["files"], got["update"] = {"helper": new}, {"helper": "9.9.9"}
        until("new helper took over", lambda: not t.is_alive() and got["ticks"][-1]["v"] == "9.9.9")
        got["update"] = None
        second = W.other_pid()
        assert second != os.getpid() and H.A.pid_alive(second) and len(got["done"]) == 3, got["done"]

        # the update file: from an unpacked kit over the running pair
        kit, root = os.path.join(tmp, "kit"), tmp
        for d in ("agent", "helper"):
            os.makedirs(os.path.join(kit, d))
        for f in ("helper_ctl.py", "helper_watch.py"):
            shutil.copy(os.path.join(REPO, "helper", f), os.path.join(kit, "helper"))
        shutil.copy(os.path.join(REPO, "agent", "violet_web.py"), os.path.join(kit, "agent"))
        open(os.path.join(kit, "agent", "vcw_agent.py"), "w", encoding="utf-8").write(ver("9.0.5"))
        json.dump({"pc": 2, "server": base, "token": "tok"}, open(os.path.join(kit, "agent", "vcw_agent.json"), "w"))
        json.dump({"pc": 2, "server": base, "token": "tok", "computer": "02"}, open(os.path.join(ag, "vcw_agent.json"), "w"))
        run_kit = lambda: subprocess.run([sys.executable, "helper_ctl.py", "update", root], cwd=os.path.join(kit, "helper"), capture_output=True, text=True, encoding="utf-8",
                                         env={**os.environ, "PYTHONIOENCODING": "utf-8"})
        json.dump({"pc": 7}, open(os.path.join(kit, "helper", "helper.json"), "w"))
        r = run_kit()
        assert r.returncode == 1 and "PC 7용인데 여기는 PC 2" in r.stdout and H.A.pid_alive(second), (r.stdout, r.stderr)
        json.dump({"pc": 2}, open(os.path.join(kit, "helper", "helper.json"), "w"))
        r = run_kit()
        assert r.returncode == 0 and r.stdout.startswith("OK  에이전트 9.0.5"), (r.stdout, r.stderr)
        assert not H.A.pid_alive(second) and W.other_pid() not in (0, second) and H.alive() and up_version() == "9.0.5"
        assert json.load(open(os.path.join(ag, "vcw_agent.json"), encoding="utf-8"))["computer"] == "02", "the PC's own settings stay"
        print("helper test OK (%d ticks, %d reports)" % (len(got["ticks"]), len(got["reports"])))
    finally:
        if "stop" in locals():
            stop.set()
        for name in (os.path.join(hp, "helper.pid"), os.path.join(ag, "agent.pid")):      # what this test started, never ourselves
            try:
                pid = int(open(name, encoding="ascii").read())
                if pid != os.getpid() and tmp.lower() in H.cmdline(pid).lower():
                    subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True)
            except Exception:
                pass
        srv.shutdown()
        time.sleep(0.5)
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    run()
