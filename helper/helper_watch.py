"""helper_watch.py - the VCW helper's watcher (형 2026-12-17: 형 -> 총괄 Claude Code -> PC마다 서포터 -> 에이전트).

Runs all the time on this PC (Windows Startup starts it), costs no AI tokens:
  - every 60 s: tells VCW it is alive, and starts the agent if it is not running (the agent never runs twice);
  - wakes this PC's Claude Code (the supporter) only for a real problem:
      the agent keeps stopping (3 starts in 30 min), the agent runs but VCW has not heard from it for 5 min,
      or the commander asked (VCW "헬퍼 깨우기");
    at most once in 30 min (the commander's ask always), the supporter's answer goes to VCW (최근 일 + PC card).
  - no Violet login is NOT a problem for the supporter: only 형 logs in (VCW already shows it on the PC card).
Run: pythonw helper_watch.py   (log: helper.log here)
"""
import os
import shutil
import subprocess
import sys
import time

import helper_ctl as H

VER = "0.1.0"
EVERY_S = 60
WAKE_GAP_S = 30 * 60
CLAUDE_MAX_S = 15 * 60
LOG_FILE = os.path.join(H.HERE, "helper.log")
PID_FILE = os.path.join(H.HERE, "helper.pid")


def say(msg):
    line = time.strftime("%Y-%m-%d %H:%M:%S ") + str(msg)
    try:
        if os.path.exists(LOG_FILE) and os.path.getsize(LOG_FILE) > 500_000:
            os.replace(LOG_FILE, LOG_FILE + ".1")
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except OSError:
        pass
    try:
        print(line, flush=True)
    except Exception:
        pass


def claude_exe():
    for p in (shutil.which("claude"), os.path.join(os.path.expanduser("~"), ".local", "bin", "claude.exe")):
        if p and os.path.exists(p):
            return p
    return None


def wake(why):
    """One run of this PC's Claude Code in this folder (CLAUDE.md = its rules, .claude/settings.json = what it may run)."""
    exe = claude_exe()
    if not exe:
        H.report("Claude Code가 이 PC에 없어서 서포터를 깨우지 못했어요 (설치 키트로 깔고 claude 로그인 한 번)", why)
        return
    prompt = ("문제: %s\n이 PC(PC %s)의 서포터로서 CLAUDE.md 순서대로 살펴보고, 허락된 것만 하고, "
              "마지막 답은 형과 총괄이 읽을 한국어 보고 5줄 이내로 써 주세요." % (why, H.PC))
    say("waking Claude Code: " + why)
    try:
        r = subprocess.run([exe, "-p", prompt], cwd=H.HERE, capture_output=True, text=True, encoding="utf-8", errors="replace",
                           timeout=CLAUDE_MAX_S, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        text = (r.stdout or "").strip() or ("(답 없음, 종료 코드 %s) %s" % (r.returncode, (r.stderr or "").strip()[:300]))
    except subprocess.TimeoutExpired:
        text = "서포터가 %d분 안에 끝내지 못했어요" % (CLAUDE_MAX_S // 60)
    say("supporter answer: " + text.replace("\n", " / ")[:300])
    H.report(text, why)


def main():
    try:
        with open(PID_FILE, encoding="ascii") as f:
            other = int(f.read().strip() or 0)
    except (OSError, ValueError):
        other = 0
    if other and other != os.getpid() and H.A.pid_alive(other):
        say("another helper already runs here (pid %d): not starting a second one" % other)
        return
    with open(PID_FILE, "w", encoding="ascii") as f:
        f.write(str(os.getpid()))
    say("VCW helper %s - PC %s - agent folder %s" % (VER, H.PC, H.A.HERE))
    starts, seen_ok, last_wake, fails = [], time.time(), 0.0, 0
    while True:
        now = time.time()
        pid = H.alive()
        if not pid:
            msg = H.start()
            starts.append(now)
            say("agent was not running -> " + msg)
            pid = H.alive()
        starts = [t for t in starts if now - t < 30 * 60]
        try:
            r = H.post("helper/tick", {"pc": H.PC, "v": VER, "alive": bool(pid), "starts_30m": len(starts), "claude": bool(claude_exe())})
            fails = 0
        except Exception as exc:
            fails += 1
            if fails in (1, 10):
                say("VCW does not answer: " + str(exc)[:150])
            time.sleep(EVERY_S)
            continue
        a = r.get("agent") or {}
        if a and not a.get("lost") and (a.get("ago_s") or 0) < 120:
            seen_ok = now
        why = None
        if r.get("wake"):
            why = "총괄이 확인을 부탁함: " + str(r["wake"])[:200]
        elif len(starts) >= 3 and now - last_wake > WAKE_GAP_S:
            why = "에이전트가 30분 안에 %d번 꺼져서 다시 켰어요" % len(starts)
        elif pid and now - seen_ok > 5 * 60 and now - last_wake > WAKE_GAP_S:
            why = "에이전트는 켜져 있는데 VCW에 %d분째 연락이 없어요" % ((now - seen_ok) // 60)
        if why:
            last_wake = now
            try:
                wake(why)
            except Exception as exc:
                say("waking failed: " + str(exc)[:150])
        time.sleep(EVERY_S)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except BaseException:
        import traceback
        say("CRASH\n" + traceback.format_exc())
        raise
