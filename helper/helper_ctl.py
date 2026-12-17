"""helper_ctl.py - the only things the VCW helper on this PC does with the agent (the helper's Claude Code uses these too).

  python helper_ctl.py status          is the agent alive (pid), what VCW says about it, last 30 lines of agent.log
  python helper_ctl.py log [n]         last n lines of agent.log (default 80)
  python helper_ctl.py restart         end the agent and its Firefox, start it again
  python helper_ctl.py report "text"   send a report to VCW (최근 일 + this PC's card)

Settings: helper.json next to this file, e.g. {"pc": 3}. Optional "agent_dir" (default ../agent). The server address and the
token are the agent's own (vcw_agent.json / vcw_agent.py), so the helper keeps no second copy of the token.
"""
import json
import os
import subprocess
import sys
import time
import urllib.request

VER = "0.1.0"
HERE = os.path.dirname(os.path.abspath(__file__))


def conf():
    s = {}
    p = os.path.join(HERE, "helper.json")
    if os.path.exists(p):
        with open(p, encoding="utf-8") as f:
            s = json.load(f)
    s["agent_dir"] = os.path.abspath(os.path.join(HERE, s.get("agent_dir") or os.path.join("..", "agent")))
    return s


C = conf()
sys.path.insert(0, C["agent_dir"])
import vcw_agent as A  # noqa: E402  (pid_alive, read_pid, settings: the agent's own)

S = A.settings()
PC = C.get("pc") or S["pc"]


def post(path, body):
    req = urllib.request.Request(S["server"].rstrip("/") + "/api/" + path, data=json.dumps(body).encode("utf-8"),
                                 headers={"Content-Type": "application/json", "Authorization": "Bearer " + S["token"]})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode("utf-8"))


def clean(text):
    """Never send the token anywhere (a report could quote a file)."""
    t = str(text)
    return t.replace(S["token"], "***") if S["token"] else t


def alive():
    pid = A.read_pid()
    return pid if pid and A.pid_alive(pid) else 0


def tail(n=80):
    try:
        with open(A.LOG_FILE, encoding="utf-8", errors="replace") as f:
            return [x.rstrip("\n") for x in f.readlines()[-n:]]
    except OSError:
        return []


def python_w():
    """pythonw.exe next to this python (no console window), else this python."""
    d = os.path.dirname(sys.executable)
    w = os.path.join(d, "pythonw.exe")
    return w if os.path.exists(w) else sys.executable


def start():
    if alive():
        return "already running"
    lock = os.path.join(A.HERE, "firefox-profile", "parent.lock")   # left behind when Firefox was ended: Firefox refuses the profile
    try:
        if os.path.exists(lock):
            os.remove(lock)
    except OSError:
        pass
    flags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    subprocess.Popen([python_w(), "-u", os.path.join(A.HERE, "vcw_agent.py")], cwd=A.HERE, creationflags=flags,
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True)
    for _ in range(20):
        time.sleep(1)
        if alive():
            return "started (pid %d)" % alive()
    return "started, but no agent.pid after 20 s (see: python helper_ctl.py log)"


def stop():
    pid = alive()
    if not pid:
        return "not running"
    subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)   # /T: its Firefox too
    for _ in range(10):
        time.sleep(1)
        if not A.pid_alive(pid):
            return "ended pid %d" % pid
    return "pid %d did not end" % pid


def restart():
    return stop() + "; " + start()


def status():
    pid = alive()
    out = ["agent: " + ("running, pid %d" % pid if pid else "NOT running"), "PC %s, Violet computer '%s'" % (PC, S["computer"])]
    try:
        r = post("helper/tick", {"pc": PC, "v": VER, "peek": True})
        a = r.get("agent")
        out.append("VCW about this agent: " + (json.dumps({k: a.get(k) for k in ("v", "ago_s", "login", "online", "ready", "lost", "note")}) if a else "never heard from it"))
    except Exception as exc:
        out.append("VCW does not answer: " + str(exc)[:120])
    out.append("--- agent.log (last 30) ---")
    out += tail(30)
    return "\n".join(out)


def report(text, why=""):
    return post("helper/report", {"pc": PC, "v": VER, "why": clean(why)[:200], "text": clean(text)[:4000]})


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    if cmd == "status":
        print(clean(status()))
    elif cmd == "log":
        print(clean("\n".join(tail(int(sys.argv[2]) if len(sys.argv) > 2 else 80))))
    elif cmd == "restart":
        print(restart())
    elif cmd == "report":
        print(report(" ".join(sys.argv[2:])).get("ok"))
    else:
        print(__doc__)
        sys.exit(2)
