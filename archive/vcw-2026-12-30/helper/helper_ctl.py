"""helper_ctl.py - the only things the VCW helper on this PC does with the agent (the helper's Claude Code uses the first four too).

  python helper_ctl.py status          is the agent alive (pid), what VCW says about it, last 30 lines of agent.log
  python helper_ctl.py log [n]         last n lines of agent.log (default 80)
  python helper_ctl.py restart         end the agent and its Firefox, start it again
  python helper_ctl.py report "text"   send a report to VCW (최근 일 + this PC's card)
  python helper_ctl.py install <dir>   run from an unpacked kit: put its agent and helper into <dir>, end the old ones, start the new
  python helper_ctl.py update <dir>    the same, only on the PC that already has this PC number (the update file)

New versions (형 2026-12-18 "너무 번거로운데요"): VCW says when this PC gets one (one PC at a time) and hands out the files; update_agent /
update_helper put them in place, check that the new one really talks to VCW, and put the old files back when it does not.

Settings: helper.json next to this file, e.g. {"pc": 3}. Optional "agent_dir" (default ../agent). The server address and the
token are the agent's own (vcw_agent.json / vcw_agent.py), so the helper keeps no second copy of the token.
"""
import base64
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.request

VER = "0.2.0"
START_S, SEES_S = 20, 150        # waits: a started agent writes its pid; a new version is heard by VCW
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


def spawn(script, *args):
    """A program of its own: no window, and it goes on when we end."""
    flags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    return subprocess.Popen([python_w(), "-u", script, *args], cwd=os.path.dirname(script), creationflags=flags,
                            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True)


def start():
    if alive():
        return "already running"
    lock = os.path.join(A.HERE, "firefox-profile", "parent.lock")   # left behind when Firefox was ended: Firefox refuses the profile
    try:
        if os.path.exists(lock):
            os.remove(lock)
    except OSError:
        pass
    spawn(os.path.join(A.HERE, "vcw_agent.py"))
    for _ in range(START_S):
        time.sleep(1)
        if alive():
            return "started (pid %d)" % alive()
    return "started, but no agent.pid after %d s (see: python helper_ctl.py log)" % START_S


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


def file_ver(folder, name):
    """VER as written in the file on disk (not the one this process loaded at its start)."""
    try:
        with open(os.path.join(folder, name), encoding="utf-8") as f:
            m = re.search(r'^VER = "([\d.]+)"', f.read(), re.M)
        return m.group(1) if m else "0"
    except OSError:
        return "0"


def put(folder, files):
    """Files {name: bytes} into folder. Every .py must compile before anything is touched; the old files are kept in ./backup."""
    for name, data in files.items():
        if os.path.isabs(name) or ":" in name or ".." in name.replace("\\", "/").split("/"):
            raise ValueError("bad file name " + name[:60])
        if name.endswith(".py"):
            compile(data.decode("utf-8"), name, "exec")
    back = os.path.join(folder, "backup")
    shutil.rmtree(back, ignore_errors=True)
    os.makedirs(back)
    for name in files:
        path, old = os.path.join(folder, name), os.path.join(back, name)
        if os.path.exists(path):
            os.makedirs(os.path.dirname(old), exist_ok=True)
            shutil.copy2(path, old)
    try:
        for name, data in files.items():
            path = os.path.join(folder, name)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path + ".new", "wb") as f:
                f.write(data)
            os.replace(path + ".new", path)
    except OSError:
        restore(folder)                                   # never half new, half old
        raise


def restore(folder):
    shutil.copytree(os.path.join(folder, "backup"), folder, dirs_exist_ok=True)


def vcw_hears(ver):
    """Does VCW hear an agent of version ver from this PC? The proof that a new version works, not only runs."""
    end = time.time() + SEES_S
    while time.time() < end:
        try:
            a = post("helper/tick", {"pc": PC, "v": VER, "peek": True}).get("agent") or {}
            if a.get("v") == ver and (a.get("ago_s") or 0) < 30 and alive():
                return True
        except Exception:
            pass
        time.sleep(3)
    return False


def fetch():
    """The files VCW hands out for this PC now: {"agent": {name: bytes}, "helper": {...}} (the PC's own settings are not among them)."""
    r = post("helper/files", {"pc": PC})
    return {k: {n: base64.b64decode(d) for n, d in r[k].items()} for k in ("agent", "helper")}


def update_agent(files, ver):
    """(ok, what happened). Games are not touched: only the agent and its own Firefox end and start."""
    was = file_ver(A.HERE, "vcw_agent.py")
    put(A.HERE, files)
    said = restart()
    if vcw_hears(ver):
        return True, "에이전트 %s → %s" % (was, ver)
    restore(A.HERE)
    return False, "에이전트 %s가 VCW에 연락하지 않아 %s로 되돌렸어요 (%s; %s)" % (ver, file_ver(A.HERE, "vcw_agent.py"), said, restart())


def cmdline(pid):
    try:
        return subprocess.run(["powershell", "-NoProfile", "-Command", "(Get-CimInstance Win32_Process -Filter 'ProcessId=%d').CommandLine" % pid],
                              capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30).stdout or ""
    except (OSError, subprocess.TimeoutExpired):
        return ""


def end_old(folder, pid_file, script):
    """End the program of ours that runs from folder (only if that pid really is our script)."""
    try:
        with open(os.path.join(folder, pid_file), encoding="ascii") as f:
            pid = int(f.read().strip() or 0)
    except (OSError, ValueError):
        return True
    if not pid or not A.pid_alive(pid) or script not in cmdline(pid):
        return True
    subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(20):
        if not A.pid_alive(pid):
            return True
        time.sleep(0.5)
    return False


def read_all(folder):
    out = {}
    for d, _, names in os.walk(folder):
        if os.path.basename(d) != "__pycache__":
            for n in names:
                with open(os.path.join(d, n), "rb") as f:
                    out[os.path.relpath(os.path.join(d, n), folder).replace("\\", "/")] = f.read()
    return out


def install(root, same_pc=False):
    """From an unpacked kit (this file lies in its helper folder). The PC's own settings, Violet login and logs stay."""
    agent, helper = os.path.join(root, "agent"), os.path.join(root, "helper")
    if same_pc:
        try:
            with open(os.path.join(helper, "helper.json"), encoding="utf-8") as f:
                here = json.load(f).get("pc")
        except (OSError, ValueError):
            return False, "이 PC에는 VCW가 안 깔려 있어요. PC 탭의 설치 키트로 깔아 주세요"
        if here != PC:                                    # 12-18: PC 2 got PC 1's kit
            return False, "이 파일은 PC %s용인데 여기는 PC %s이에요. PC 탭의 PC %s 줄에서 받아 주세요. 아무것도 안 바꿨어요" % (PC, here, here)
    kit = {agent: read_all(A.HERE), helper: read_all(HERE)}
    for folder, pid_file, script in ((helper, "helper.pid", "helper_watch.py"), (agent, "agent.pid", "vcw_agent.py")):
        if not end_old(folder, pid_file, script):
            return False, "돌고 있는 %s를 끄지 못했어요" % script
    for folder, files in kit.items():
        own = "vcw_agent.json" if folder == agent else "helper.json"
        mine = os.path.join(folder, own)
        if os.path.exists(mine):                          # keep what was set here, the PC number is the kit's
            with open(mine, encoding="utf-8") as f:
                files[own] = json.dumps({**json.load(f), **json.loads(files[own].decode("utf-8"))}, indent=1).encode("utf-8")
        os.makedirs(folder, exist_ok=True)
        put(folder, files)
    spawn(os.path.join(helper, "helper_watch.py"))        # it starts the agent
    end, ver = time.time() + SEES_S, file_ver(agent, "vcw_agent.py")
    while time.time() < end:
        time.sleep(2)
        try:
            a = post("helper/tick", {"pc": PC, "v": VER, "peek": True}).get("agent") or {}
            if a.get("v") == ver and (a.get("ago_s") or 0) < 30:
                return True, "에이전트 %s · 헬퍼 %s" % (ver, VER) + ("" if a.get("login") else " · Violet 로그인은 아직이에요 (열린 Firefox 창을 봐 주세요)")
        except Exception:
            pass
    return False, "파일은 바꿨는데 VCW가 새 에이전트의 연락을 아직 못 받았어요"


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
    elif cmd in ("install", "update") and len(sys.argv) > 2:
        done, text = install(os.path.abspath(sys.argv[2]), cmd == "update")
        print(clean(("OK  " if done else "FAILED  ") + text))
        sys.exit(0 if done else 1)
    elif cmd == "report":
        print(report(" ".join(sys.argv[2:])).get("ok"))
    else:
        print(__doc__)
        sys.exit(2)
