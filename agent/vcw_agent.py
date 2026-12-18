"""vcw_agent.py - VCW agent: presses Launch on the Violet web (game.violet.cx) for this PC's Violet computer when VCW asks.

Why (형 2026-12-17): the tower Lua launches with core.game_profiles.launch, which only works on the computer its own game runs on,
and on 12-17 09:36 Violet lost that link ("no_computer") while nobody had touched the tower or Violet. The web panel launches on
the computer you pick, so this agent does the launching. The tower keeps the account-wide jobs (list, create, edit, close).

Stopped accounts (0.1.6): the list says which accounts are stopped and until when; it tells VCW (every minute and before each Launch).
What it clicks: the computer's Open link and the Launch button of the profile card VCW names.
Login: kept in ./firefox-profile. When it is gone (0.1.7) it presses "Connect with Discord" and the approval in this PC's Discord app
(discord_approve.ps1), once per loss and at most 3 times a day; if that does not work, YOU log in in the Firefox window. No passwords here.
Keeps the PC tidy (0.1.9, pc_care.py): memory and CPU for the PC tab, new game windows minimized once, our forgotten test browsers closed.
Settings: vcw_agent.json next to this file, e.g. {"pc": 1}. Optional: "computer" (Violet computer name, default the PC number),
"server", "token", "headless", "discord_login": false (never log in by itself), "care": false, "minimize": false. Run: python vcw_agent.py
Files it keeps here: agent.log (what it did, also when started without a window; 1 MB, then agent.log.1) and agent.pid (so the
VCW helper on this PC can see it is alive, restart it, and never start a second one).
"""
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
import uuid

import violet_web as w

VER = "0.1.9"
TOKEN = "__VCW_LUA_TOKEN__"      # the VCW download fills this in (or "token" in vcw_agent.json)
HERE = os.path.dirname(os.path.abspath(__file__))
TICK_S = 2                       # ask VCW for work every 2 s
READ_S = 60                      # look at the computer list again every 60 s
ID = uuid.uuid4().hex[:12]       # new at every start: lets VCW see two agents that use the same PC number
REOPEN_S = [2, 10, 30]           # Firefox window closed: waits before each try to open it again (the old one lets go of its profile)
HOME_S = 90                      # Launch is pressed right on the computer page if we read it less than 90 s ago
LOG = []                         # lines since the last report (VCW shows them on the PC card)
LOG_FILE = os.path.join(HERE, "agent.log")
PID_FILE = os.path.join(HERE, "agent.pid")


def to_file(text):
    """agent.log: kept for the helper (and for a start without a console window, where print shows nothing)."""
    try:
        if os.path.exists(LOG_FILE) and os.path.getsize(LOG_FILE) > 1_000_000:
            os.replace(LOG_FILE, LOG_FILE + ".1")
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(text + "\n")
    except OSError:
        pass


def say(msg):
    line = time.strftime("%H:%M:%S ") + str(msg)
    try:
        print(line, flush=True)
    except Exception:
        pass
    to_file(time.strftime("%Y-%m-%d ") + line)
    LOG.append(line[:200])
    del LOG[:-40]


def pid_alive(pid):
    """True if process pid runs and is a Python (a pid number can be reused by another program after a reboot)."""
    try:
        pid = int(pid)
    except (TypeError, ValueError):
        return False
    if pid <= 0:
        return False
    if os.name != "nt":
        try:
            os.kill(pid, 0)
            return True
        except OSError:
            return False
    import ctypes
    from ctypes import wintypes
    k = ctypes.windll.kernel32
    h = k.OpenProcess(0x1000, False, pid)            # PROCESS_QUERY_LIMITED_INFORMATION; os.kill(pid, 0) would END it on Windows
    if not h:
        return False
    try:
        code = wintypes.DWORD()
        if not k.GetExitCodeProcess(h, ctypes.byref(code)) or code.value != 259:   # 259 = still running
            return False
        buf, n = ctypes.create_unicode_buffer(1024), wintypes.DWORD(1024)
        if not k.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(n)):
            return True
        return os.path.basename(buf.value).lower().startswith("python")
    finally:
        k.CloseHandle(h)


def read_pid():
    try:
        with open(PID_FILE, encoding="ascii") as f:
            return int(f.read().strip() or 0)
    except (OSError, ValueError):
        return 0


def settings():
    path = os.path.join(HERE, "vcw_agent.json")
    s = {}
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            s = json.load(f)
    s.setdefault("server", "https://vcw.up.railway.app")
    s.setdefault("url", "https://game.violet.cx")
    s.setdefault("pc", 1)
    s.setdefault("computer", str(s["pc"]))
    tok = s.get("token") or (TOKEN if not TOKEN.startswith("__") else "") or os.environ.get("VCW_TOKEN", "")
    s["token"] = tok
    return s


def call(s, body):
    req = urllib.request.Request(s["server"].rstrip("/") + "/api/agent/tick", data=json.dumps(body).encode("utf-8"),
                                 headers={"Content-Type": "application/json", "Authorization": "Bearer " + s["token"]})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode("utf-8"))


def approver():
    """Presses the approval in the Discord app on this PC (and nothing else there)."""
    return subprocess.Popen(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", os.path.join(HERE, "discord_approve.ps1"), "-Wait", "85"],
                            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


class Agent:
    def __init__(self, s, page):
        self.s, self.page = s, page
        self.tried, self.sent = False, 0.0               # tried: one Discord login per lost login; sent: last report
        self.login, self.online, self.read_at, self.home = False, False, 0.0, None   # home: our computer page's url when last read
        self.href = None                                 # our computer page's address (…?computer=146), learned when first opened
        self.results, self.note = [], ""
        self.care = None                                 # pc_care.Care while the real agent runs (0.1.9)
        self.words, self.rows, self.stopped = [], None, None   # words: from VCW. rows/stopped: the list as last read (None = sent)

    def read(self):
        """Home page -> our computer (online?) -> open it and stay there, so a Launch can be pressed at once."""
        p, base = self.page, self.s["url"]
        self.read_at, self.home = time.time(), None
        w.goto(p, base); w.settle(p); time.sleep(1)
        comps = w.read_computers(p)
        if not comps and w.logged_in(p):              # 12-17 15:40: the site showed a computer page at its home address
            p.evaluate(w.JS_CLICK_TEXT, ["Computers", "컴퓨터"]); w.settle(p)
            comps = w.read_computers(p)
        if not comps and not w.logged_in(p):
            if self.login:
                say("Violet login is gone. Log in again in the Firefox window. Page: " + w.seen(p))
            self.login, self.online, self.note = False, False, "login"
            return
        self.login = True
        i = next((k for k, c in enumerate(comps) if w.same_pc(c["name"], self.s["computer"])), None)
        if i is None:
            self.online, self.note = False, "no computer named '%s' (have: %s)" % (self.s["computer"], ", ".join(c["name"] for c in comps)[:120])
            say(self.note)
            return
        was, self.online = self.online, bool(comps[i]["online"])
        self.note = "" if self.online else "computer '%s' is offline" % self.s["computer"]
        if was != self.online:
            say(("computer '%s' online" % self.s["computer"]) if self.online else self.note)
        if self.online:
            comp = dict(comps[i], href=comps[i]["href"] or self.href)
            w.open_computer(p, base, comp)              # by name, and checked: raises on any other computer's page
            if "computer=" in p.url:
                self.href = p.url
            if not w.list_view(p):                      # the List view has the search box the Launch is found with
                say("no search box on the computer page (List view)")
            else:
                got = w.stopped_rows(p, self.words)
                self.rows, self.stopped = got["rows"], got["stopped"]
            self.home = p.url

    def discord_login(self):
        """One try per lost login, 10 min apart and 3 a day at most (the times are kept, so a restart does not try again and again)."""
        self.tried = True
        path = os.path.join(profile_dir(self.s), "vcw-discord.json")
        try:
            with open(path, encoding="ascii") as f:
                tries = [t for t in json.load(f) if time.time() - t < 86400]
        except (OSError, ValueError):
            tries = []
        if len(tries) >= 3 or (tries and time.time() - tries[-1] < 600):
            self.note = "login: 방금 했거나 하루 3번을 다 써서 자동 로그인은 쉬어요"
            say("Violet login is gone; no more tries through Discord for now (%d today)" % len(tries))
            return
        with open(path, "w", encoding="ascii") as f:
            json.dump(tries + [time.time()], f)
        say("Violet login is gone: one try through Discord")

        def tick():                                       # VCW keeps hearing from us meanwhile
            if time.time() - self.sent > 10:
                try:
                    self.report()
                except Exception:
                    pass
        try:
            got = w.discord_login(self.page, approver, tick)
        except Exception as exc:
            got = "error: " + str(exc).splitlines()[0][:100]
        if got != "ok":
            self.note = "login: " + got
            say("Discord login did not work (%s). Log in in the Firefox window." % got)
        elif not w.logged_in(self.page):                  # the login came back in another tab
            w.goto(self.page, self.s["url"])

    def at_home(self):
        try:
            return bool(self.home and self.online and time.time() - self.read_at < HOME_S and self.page.url == self.home)
        except Exception:
            return False

    def launch(self, op):
        """One Launch (형 2026-12-17: exactly the right profile): the Violet profile name VCW sends is typed into the computer page's
        search box, and Launch is pressed only on the ONE row that IS that name (1-1-A never presses 11-1-A). ok = pressed; the game
        takes a while to come up (VCW sees it in the tower's list)."""
        name = str(op.get("profile") or "").strip()     # the Violet profile name only: never guessed from a label
        # 0.1.8, recheck = the one login on the day a quarantine ends (형 2026-12-18): VCW's words do not hold it back, only an end time still ahead
        check = bool(op.get("recheck"))
        press = lambda: w.search_launch(self.page, name, words=() if check else self.words, note=check)
        try:
            if not name:
                got = "noname"
            elif not self.login:
                got = "login"                         # no Violet login: nothing to press (and the page is 형's to type in)
            else:
                fresh = not self.at_home()
                if fresh:                             # open our computer page afresh
                    self.read()
                got = "login" if not self.login else "offline" if not self.online else press()
                if got == "nocard" and not fresh:     # 12-17 12:48: VCW had just renamed the profile and our page was older: read it again, once
                    self.read()
                    got = "login" if not self.login else "offline" if not self.online else press()
        except Exception as exc:
            got = "error: " + str(exc).splitlines()[0][:100]
            self.read_at = 0                          # read the page again next time
        ok, text = got == "pressed", None
        if got.startswith("nolaunch "):
            got, text = "nolaunch", re.sub(r"\S+@\S+", "***", got[9:])[:300]
        say(("Launch pressed: '%s'" % name) if ok else ("Launch NOT pressed: '%s' (%s)" % (name, got)))
        self.results.append({"key": op.get("key"), "car": op.get("car"), "ok": ok, "error": None if ok else got, **({"text": text} if text else {})})
        time.sleep(w.LAUNCH_GAP_S)

    def report(self):
        body = {"pc": self.s["pc"], "v": VER, "id": ID, "computer": self.s["computer"], "login": self.login, "online": self.online,
                "note": self.note, "results": list(self.results), "log": list(LOG), "rows": self.rows}
        if self.stopped is not None:
            body["stopped"] = self.stopped[:500]
        care = self.care.take() if self.care else None
        if care:
            body["care"] = care
        self.sent = time.time()
        res = call(self.s, body)
        self.stopped = None
        self.words = res.get("words") or []
        del self.results[:len(body["results"])]        # sent: not again
        del LOG[:len(body["log"])]
        return res


def profile_dir(s):
    return s.get("profile_dir") or os.path.join(HERE, "firefox-profile")


def open_browser(pw, s):
    """Our own Firefox (not the one in the Start menu) with the Violet login kept in ./firefox-profile."""
    # background throttling off; a minimized window is "hidden" to the site, so the page always reports itself visible
    prefs = {"dom.min_background_timeout_value": 0, "dom.timeout.enable_budget_timer_throttling": False,
             "dom.timeout.background_throttling_max_budget": -1, "widget.windows.window_occlusion_tracking.enabled": False}
    ctx = pw.firefox.launch_persistent_context(profile_dir(s), headless=bool(s.get("headless")),
                                               viewport={"width": 1400, "height": 900}, firefox_user_prefs=prefs)
    ctx.add_init_script(w.ALWAYS_VISIBLE)
    return ctx, (ctx.pages[0] if ctx.pages else ctx.new_page())


def first_page(a):
    w.goto(a.page, a.s["url"]); w.settle(a.page)
    if not w.logged_in(a.page):
        say("No Violet login yet in this Firefox")
        a.note = "login"


def closed(page):
    """True when the Firefox window (or its tab) is gone, not when the page is only loading."""
    try:
        page.evaluate("1")
        return False
    except Exception as exc:
        return page.is_closed() or any(x in str(exc).lower() for x in ("has been closed", "connection closed", "crashed"))


def reopen(pw, s, a, ctx):
    """12-18: someone closed the window and the agent went on without it, saying "login OK" and pressing nothing. Open it again;
    after three failed tries give up loudly (the helper then starts the whole agent again)."""
    say("the Firefox window was closed: opening it again")
    a.login, a.online, a.home, a.read_at, a.note = False, False, None, 0.0, "firefox"
    try:
        a.report()                                    # VCW must not hand out a Launch meanwhile
    except Exception:
        pass
    for i, wait in enumerate(REOPEN_S):
        try:
            ctx.close()
        except Exception:
            pass
        time.sleep(wait)
        try:
            ctx, a.page = open_browser(pw, s)
            a.note = ""
            first_page(a)
            say("Firefox window is open again")
            return ctx
        except Exception as exc:
            a.note = "firefox"
            say("opening Firefox failed (%d/%d): %s" % (i + 1, len(REOPEN_S), str(exc).splitlines()[0][:120]))
    raise RuntimeError("Firefox could not be opened again")


def main(s=None, stop=None):
    """stop: for the test, a function that says when to end (the real agent runs until Ctrl+C or the window closes)."""
    s = s or settings()
    if not s["token"]:
        print("No token: put \"token\" in vcw_agent.json (or download the agent from VCW).")
        return 2
    other = read_pid()
    if other and other != os.getpid() and pid_alive(other) and not stop:
        say("another agent already runs here (pid %d): not starting a second one" % other)
        return 3
    if not stop:
        with open(PID_FILE, "w", encoding="ascii") as f:
            f.write(str(os.getpid()))
    say("VCW agent %s - PC %s - Violet computer '%s' - %s" % (VER, s["pc"], s["computer"], s["server"]))
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        ctx, page = open_browser(pw, s)
        a = Agent(s, page)
        if not stop and os.name == "nt" and s.get("care", True):
            try:                                      # never a reason not to launch games
                import pc_care
                a.care = pc_care.Care(say, windows=bool(s.get("minimize", True))).start()
            except Exception as exc:
                say("PC care does not run: " + str(exc).splitlines()[0][:120])
        first_page(a)
        fails, dup = 0, False
        while not (stop and stop()):
            try:
                if closed(a.page):
                    ctx = reopen(pw, s, a, ctx)
                if not a.login:                       # never move the page while someone types
                    if w.logged_in(a.page):
                        a.login, a.read_at, a.tried = True, 0, False
                        say("Violet login OK")
                    elif not a.tried and s.get("discord_login", True) and w.discord_button(a.page):
                        a.discord_login()
                        continue
                if a.login and time.time() - a.read_at > READ_S:
                    try:
                        a.read()
                    except Exception as exc:
                        a.read_at, a.home = time.time(), None
                        say("reading the Violet page failed: " + str(exc).splitlines()[0][:150])
                try:
                    res = a.report()
                    if fails >= 3:
                        say("VCW answers again")
                    fails = 0
                except Exception as exc:
                    fails += 1
                    if fails == 3:
                        say("VCW does not answer: " + str(exc)[:120])
                    time.sleep(5)
                    continue
                if bool(res.get("dup")) != dup:
                    dup = not dup
                    say(("VCW: another agent also runs as PC %s. One of the two PCs has the wrong kit: get that PC's own kit on the PC tab"
                         if dup else "VCW: only one agent runs as PC %s now") % s["pc"])
                ops = [o for o in res.get("ops") or [] if o.get("op") == "launch"]
                for op in ops:
                    a.launch(op)
                if res.get("read"):
                    a.read_at = 0
                if not ops:
                    time.sleep(TICK_S)
            except KeyboardInterrupt:
                say("stopped")
                break
        ctx.close()
    if read_pid() == os.getpid():
        try:
            os.remove(PID_FILE)
        except OSError:
            pass
    return 0


if __name__ == "__main__":
    code = 1
    try:
        code = main()
    except BaseException:                        # a crash must stay on screen: print it and wait, never just close the window
        import traceback
        to_file(time.strftime("%Y-%m-%d %H:%M:%S ") + "CRASH\n" + traceback.format_exc())
        try:
            traceback.print_exc()
        except Exception:
            pass
        if sys.stdin and sys.stdin.isatty():
            try:
                input("\nThe agent stopped. Press Enter to close this window...")
            except (EOFError, KeyboardInterrupt):
                pass
    sys.exit(code)
