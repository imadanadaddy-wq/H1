"""pc_care.py - keeps this PC tidy while the agent runs (형 2026-12-19: "브라우저 이런 거 좀 제때 주기적으로 정리하는 역할을 에이전트가").

Every minute: memory, CPU and the number of games, for the PC tab on VCW (numbers only, never program names).
Every minute: a MapleStory window that has been open for 5 minutes is minimized, ONCE per game. If someone opens it again it stays
open, and it is left alone while someone is using it. (12-19, PC 1: 11 games minimized, CPU 53% -> 19%; hunting went on.)
Every 10 minutes: headless browsers left behind by our own page tests (user-data-dir named vcw-ui-...) that are still there after
20 minutes are closed. Nothing else is ever closed: no browser of 형, no game, no other program.

The games run as administrator, so a normal ShowWindow may not reach them. Then minimize.ps1 runs once as administrator, but only on a PC
that does not ask ("UAC" set to never notify). On other PCs nothing pops up; VCW shows "관리자 권한 없음".
Off: "care": false in vcw_agent.json (all of it) or "minimize": false (only the windows).
"""
import ctypes
import json
import os
import subprocess
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
LOOK_S, SWEEP_S = 60, 600
GAME, OPEN_S, TRIES, IDLE_S = "maplestory", 300, 3, 60     # a game window: minimized after 5 min, 3 tries; "in use" = in front and touched within 60 s
MARK, LEFT_S, BROWSERS = "vcw-ui-", 1200, ("msedge.exe", "chrome.exe", "chrome-headless-shell.exe")
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
GB = 1024 ** 3


# ---------- what to do (no Windows calls: tested in test_care.py) ----------
def left_over(procs, first, now):
    """pids of our own forgotten test browsers. procs: [(pid, command line)]; first: pid -> when first seen (kept up to date here)."""
    ours = {p for p, line in procs if MARK in (line or "") and "--user-data-dir" in line}
    for p in list(first):
        if p not in ours:
            del first[p]
    for p in ours:
        first.setdefault(p, now)
    return sorted(p for p in ours if now - first[p] >= LEFT_S)


def to_minimize(wins, games, now, front, idle):
    """hwnds to minimize. wins: [(hwnd, pid, minimized)]; games: pid -> {"at", "done", "n"} (kept up to date here)."""
    alive = {p for _, p, _ in wins}
    for p in list(games):
        if p not in alive:
            del games[p]
    out = []
    for h, p, small in wins:
        g = games.setdefault(p, {"at": now, "done": False, "n": 0})
        if small:
            g["done"] = True                              # minimized by us or by hand: from now on it is 형's
        elif not g["done"] and g["n"] < TRIES and now - g["at"] >= OPEN_S and not (h == front and idle < IDLE_S):
            out.append(h)
            g["n"] += 1
    return out


# ---------- Windows ----------
class _Mem(ctypes.Structure):
    _fields_ = [("size", ctypes.c_uint32), ("load", ctypes.c_uint32)] + [(n, ctypes.c_uint64) for n in ("ram", "free", "limit", "left", "v", "vfree", "x")]


class _Proc(ctypes.Structure):
    _fields_ = [("size", ctypes.c_uint32), ("usage", ctypes.c_uint32), ("pid", ctypes.c_uint32), ("heap", ctypes.c_size_t), ("module", ctypes.c_uint32),
                ("threads", ctypes.c_uint32), ("parent", ctypes.c_uint32), ("pri", ctypes.c_long), ("flags", ctypes.c_uint32), ("exe", ctypes.c_wchar * 260)]


class _Input(ctypes.Structure):
    _fields_ = [("size", ctypes.c_uint32), ("tick", ctypes.c_uint32)]


def memory():
    m = _Mem()
    m.size = ctypes.sizeof(m)
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
    return {"free": m.free / GB, "ram": m.ram / GB, "used": (m.limit - m.left) / GB, "limit": m.limit / GB}


def cpu_times():
    t = [ctypes.c_uint64() for _ in range(3)]             # idle, kernel (idle included), user
    ctypes.windll.kernel32.GetSystemTimes(*[ctypes.byref(x) for x in t])
    return t[0].value, t[1].value + t[2].value


def programs():
    """pid -> program name of everything that runs (a snapshot: opens no process)."""
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.CreateToolhelp32Snapshot.restype = ctypes.c_void_p
    k.Process32FirstW.argtypes = k.Process32NextW.argtypes = [ctypes.c_void_p, ctypes.POINTER(_Proc)]
    k.CloseHandle.argtypes = [ctypes.c_void_p]
    snap, out, e = k.CreateToolhelp32Snapshot(2, 0), {}, _Proc()
    e.size = ctypes.sizeof(e)
    if not snap or snap == ctypes.c_void_p(-1).value:
        return out
    try:
        go = k.Process32FirstW(snap, ctypes.byref(e))
        while go:
            out[e.pid] = e.exe.lower()
            go = k.Process32NextW(snap, ctypes.byref(e))
    finally:
        k.CloseHandle(snap)
    return out


def user32():
    u = ctypes.WinDLL("user32")
    for f in ("IsWindowVisible", "IsIconic", "GetWindowTextLengthW"):
        getattr(u, f).argtypes = [ctypes.c_void_p]
    u.GetWindow.argtypes, u.GetWindow.restype = [ctypes.c_void_p, ctypes.c_uint], ctypes.c_void_p
    u.GetForegroundWindow.restype = ctypes.c_void_p
    u.GetWindowThreadProcessId.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint32)]
    u.ShowWindowAsync.argtypes = [ctypes.c_void_p, ctypes.c_int]
    return u


def game_windows(names):
    """[(hwnd, pid, minimized)]: the main window of every game (visible, with a title, owned by no other window)."""
    u, out, seen = user32(), [], set()

    @ctypes.WINFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p)
    def each(h, _):
        pid = ctypes.c_uint32()
        u.GetWindowThreadProcessId(h, ctypes.byref(pid))
        p = pid.value
        if p not in seen and names.get(p, "").startswith(GAME) and u.IsWindowVisible(h) and not u.GetWindow(h, 4) and u.GetWindowTextLengthW(h):
            seen.add(p)
            out.append((h, p, bool(u.IsIconic(h))))
        return 1

    u.EnumWindows(each, None)
    return out


def idle_s():
    i = _Input()
    i.size = ctypes.sizeof(i)
    ctypes.windll.user32.GetLastInputInfo(ctypes.byref(i))
    return ((ctypes.windll.kernel32.GetTickCount() - i.tick) & 0xFFFFFFFF) / 1000


def silent_admin():
    """True when a program can be started as administrator here without any question on the screen."""
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System") as k:
            if winreg.QueryValueEx(k, "ConsentPromptBehaviorAdmin")[0] != 0 and winreg.QueryValueEx(k, "EnableLUA")[0] != 0:
                return False
        who = subprocess.run(["whoami", "/groups"], capture_output=True, text=True, errors="replace", timeout=30, creationflags=NO_WINDOW).stdout
        return "S-1-5-32-544" in who                      # in Administrators; else Windows would ask for a password
    except (OSError, subprocess.SubprocessError):
        return False


def minimize(hwnds):
    """How many of them are minimized afterwards. Normal first, then (only where Windows does not ask) as administrator."""
    u = user32()
    left = lambda: [h for h in hwnds if not u.IsIconic(h)]
    for h in hwnds:
        u.ShowWindowAsync(h, 7)                           # minimized, without taking the keyboard from anyone
    time.sleep(2)
    if left() and silent_admin():
        script = os.path.join(HERE, "minimize.ps1")
        cmd = "Start-Process powershell -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File \"%s\" -H %s'" % (script.replace("'", "''"), ",".join(str(int(h)) for h in left()))
        subprocess.run(["powershell", "-NoProfile", "-Command", cmd], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60, creationflags=NO_WINDOW)
        time.sleep(1)
    return len(hwnds) - len(left())


def browser_lines():
    """[(pid, command line)] of the running Edge / Chrome processes."""
    q = " or ".join("Name='%s'" % n for n in BROWSERS)
    cmd = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; ConvertTo-Json -Compress @(Get-CimInstance Win32_Process -Filter \"%s\" | ForEach-Object { ,@($_.ProcessId, [string]$_.CommandLine) })" % q
    out = subprocess.run(["powershell", "-NoProfile", "-Command", cmd], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60, creationflags=NO_WINDOW).stdout
    return [(int(x[0]), x[1]) for x in json.loads(out or "[]") or []]


class Care:
    """Runs beside the agent in its own thread, so a Launch never waits for it. take() gives the newest numbers once."""

    def __init__(self, say, windows=True):
        self.say, self.windows, self.new = say, windows, None
        self.games, self.first, self.swept, self.minimized, self.closed, self.note = {}, {}, 0.0, 0, 0, ""
        self.cpu, self.warned = cpu_times(), set()

    def start(self):
        threading.Thread(target=self.loop, daemon=True, name="pc-care").start()
        return self

    def loop(self):
        while True:
            time.sleep(LOOK_S)
            try:
                self.look()
            except Exception as exc:
                self.once("PC care: " + str(exc).splitlines()[0][:120])

    def once(self, text):
        if text not in self.warned:
            self.warned.add(text)
            self.say(text)

    def take(self):
        new, self.new = self.new, None
        return new

    def look(self):
        now, names = time.monotonic(), programs()
        if self.windows:
            self.shrink(now, names)
        if now - self.swept >= SWEEP_S or not self.swept:
            self.swept = now
            self.sweep(now, names)
        idle, total = cpu_times()
        di, dt, self.cpu = idle - self.cpu[0], total - self.cpu[1], (idle, total)
        n = {k: round(v, 1) for k, v in memory().items()}
        self.new = {**n, "cpu": round(100 * (1 - di / dt)) if dt > 0 else None, "games": sum(1 for x in names.values() if x.startswith(GAME)),
                    "min": self.minimized, "closed": self.closed, "note": self.note}

    def shrink(self, now, names):
        front = user32().GetForegroundWindow()
        todo = to_minimize(game_windows(names), self.games, now, front, idle_s())
        if not todo:
            return
        done = minimize(todo)
        self.minimized += done
        self.note = "" if done else "admin"
        if done:
            self.say("PC care: %d game window(s) minimized" % done)
        else:
            self.once("PC care: the game windows could not be minimized (they run as administrator and this PC asks first)")

    def sweep(self, now, names):
        if not any(x in BROWSERS for x in names.values()):
            self.first.clear()
            return
        old = left_over(browser_lines(), self.first, now)
        for p in old:
            subprocess.run(["taskkill", "/PID", str(p), "/F"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
        if old:
            self.closed += len(old)
            self.say("PC care: %d forgotten test browser process(es) closed" % len(old))
