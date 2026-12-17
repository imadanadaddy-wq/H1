"""VCW helper against a fake VCW (localhost) and a stand-in agent (the real agent's code, but its main only keeps a pid and waits).

Checks: status / restart; the watcher starts a stopped agent, never a second one, wakes the supporter when the commander asks
(and when the agent stopped 3 times in 30 min), and sends the supporter's answer to VCW with the token hidden.
Run: python helper/test_helper.py
"""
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
got = {"ticks": [], "reports": [], "wake": "확인 부탁"}


class Fake(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])) or b"{}")
        if self.headers.get("Authorization") != "Bearer tok":
            self.send_response(401); self.end_headers(); return
        if self.path == "/api/helper/tick":
            got["ticks"].append(body)
            res = {"ok": True, "agent": {"v": "0.1.3", "ago_s": 3, "login": True, "online": True, "ready": True, "lost": False, "note": ""}}
            if got["wake"] and not body.get("peek"):
                res["wake"], got["wake"] = got["wake"], None
        elif self.path == "/api/helper/report":
            got["reports"].append(body)
            res = {"ok": True}
        else:
            self.send_response(404); self.end_headers(); return
        out = json.dumps(res).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(out))); self.end_headers()
        self.wfile.write(out)


STUB = r'''import os, time
REAL = %r
src = open(REAL, encoding="utf-8").read().replace('if __name__ == "__main__":', 'if False:')
exec(compile(src, REAL, "exec"))
def main(s=None, stop=None):
    other = read_pid()
    if other and other != os.getpid() and pid_alive(other):
        return 3
    with open(PID_FILE, "w", encoding="ascii") as f:
        f.write(str(os.getpid()))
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
        stop.set()
        t.join(5)
        H.stop()
        print("helper test OK (%d ticks, %d reports)" % (len(got["ticks"]), len(got["reports"])))
    finally:
        stop_pid = None
        try:
            import helper_ctl
            stop_pid = helper_ctl.alive()
        except Exception:
            pass
        if stop_pid:
            subprocess.run(["taskkill", "/PID", str(stop_pid), "/T", "/F"], capture_output=True)
        srv.shutdown()
        time.sleep(0.5)
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    run()
