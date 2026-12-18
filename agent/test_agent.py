"""VCW agent, one round against a fake Violet site and a fake VCW (both on localhost), headless Firefox.
Checks: it waits for the login without moving the page, finds computer "1" (not "2"), opens it, switches to the List view,
types the name into the search box, and presses Launch only on the row that IS that name (형 2026-12-17: 1-1-A never 11-1-A),
says nocard / many / nolaunch when there is no single target, never presses a stopped account (12-18: 2-3-B, English and Korean words, an end
time in the past does not count), reads the stopped ones from the whole list, and reports each result with its key. Then the Firefox window is
closed (12-18: someone closed it and the agent went on without one): it opens it again and the next Launch works.
Last, the login is gone and the page offers Discord (0.1.7): one try, approved in the (stand-in) Discord app, and it is logged in; when the
approval does not come, or the last try was a moment ago, it stops, says why, and does not press again.
The fake search matches by "contains" like the real one, so typing 1-1-A leaves 1-1-A, 11-1-A and 21-1-A.
Run: python agent/test_agent.py"""
import json
import os
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import vcw_agent as A  # noqa: E402

w = A.w

LOGIN = """<body><h1>Sign in</h1><button>Log in</button><script>
// 형 logs in after a moment: the site then goes to the computer list by itself
setTimeout(() => { location.href = '/home'; }, 1500);
</script></body>"""
LOGIN_D = """<body><h1>Sign in</h1><input type=text><input type=password><button onclick="fetch('/connect').then(() => { location.href = '/oauth2/authorize?x=1'; })">Connect with Discord</button></body>"""
OAUTH = """<body><h1>Discord App Launched</h1>keep this tab open<button onclick="fetch('/bad')">Continue to Discord</button><script>
setInterval(() => fetch('/approved').then((r) => r.text()).then((t) => { if (t === 'yes') location.href = '/home'; }), 200);
</script></body>"""
# the site's 12-17 15:40 layout: "Sessions 1/207" in the header, a running character's card with its own Open (12-17 16:35 it was
# read as a computer), computer cards whose Open is a button without a link (the page address is learned after opening it)
HOME = """<body><div>Sessions 1/207</div><h3>Running now</h3><div class=card><div>TOWERD · Lv 10</div><div>Rogue · 1</div><button>Open</button></div>
<h3>Your computers</h3><div class=grid>
<div class=card><div>2</div><div>Online</div><div>CPU 1%</div><button onclick="location.href='/c?computer=147'">Open</button></div>
<div class=card><div>1</div><div>Online</div><div>CPU 1%</div><button onclick="location.href='/c?computer=146'">Open</button></div></div></body>"""
# rows: the two shown lines of the Character cell (a running one shows "Beginner · Lv. 3 · <profile name>" and has no Launch)
ROWS = [["1-1-A", "ab***@x.com"], ["11-1-A", "cd***@x.com"], ["21-1-A", "ef***@x.com"], ["1-1-C", "gh***@x.com"],
        ["Galriius", "Beginner · Lv. 3 · 1-1-E"], ["1-2-A", "ij***@x.com"], ["1-2-A", "kl***@x.com"],
        ["1-4-A", "op***@x.com", "Stopped|Temporary · Unlock deadline: 2099-12-18 18:57:00 UTC · ZZTEST (2)|Reported: 2026-12-18 06:56:48 UTC"],
        ["1-4-B", "qr***@x.com", "일시 · 해제 예정: 2099-01-02 03:04:05 UTC · ZZTEST"], ["1-4-C", "st***@x.com", "Unlock deadline: 2020-01-01 00:00:00 UTC · old"],
        ["1-4-D", "uv***@x.com", "ZZTEST Forever words"], ["zz***@x.com", "", "Unlock deadline: 2099-01-01 00:00:00 UTC"]]
COMPUTER_T = """<body><div>Sessions 1/207</div><div>Computers / 1</div><div>Online</div><div>Profiles 7</div>
<div><button id=cards>Cards</button><button id=list>List</button></div><div id=view></div><script>
const ROWS = %s;
const running = (r) => r[1].startsWith('Beginner');
function cardsView() {
  document.getElementById('view').innerHTML = ROWS.map((r) => '<div class=card><div>' + r[0] + '</div><div>' + r[1] + '</div>' + (running(r) ? '<button>Stop</button>' : '<button>Launch</button>') + '</div>').join('');
}
function listView() {
  document.getElementById('view').innerHTML = '<input type=search placeholder="Find character, account, PC…"><table><tr><th>Character</th><th>Status</th><th>Action</th></tr>'
    + ROWS.map((r, i) => '<tr data-i=' + i + '><td><div>' + r[0] + '</div><div>' + r[1] + '</div></td><td>' + (running(r) ? 'Playing' : (r[2] || 'Idle').split('|').map((x) => '<div>' + x + '</div>').join('')) + '</td><td>'
      + (running(r) ? '' : '<button data-i=' + i + '>Launch</button>') + '</td></tr>').join('') + '</table>';
  const box = document.querySelector('input');
  box.addEventListener('input', () => { const q = box.value.toLowerCase();
    document.querySelectorAll('tr[data-i]').forEach((tr) => { const r = ROWS[tr.dataset.i]; tr.style.display = (r[0] + ' ' + r[1]).toLowerCase().includes(q) ? '' : 'none'; }); });
  document.querySelectorAll('button[data-i]').forEach((b) => { b.onclick = () => fetch('/pressed?n=' + encodeURIComponent(ROWS[b.dataset.i][0] + '#' + b.dataset.i)); });
}
document.getElementById('cards').onclick = cardsView;
document.getElementById('list').onclick = listView;
cardsView();
</script></body>"""

state = {"logged": False, "pressed": [], "ticks": [], "results": [], "given": False, "opened": [], "closed": False, "again": False,
         "offer": False, "approved": False, "discord": []}
OPS = [("k1", "1-1-A"), ("k2", "1-1-Z"), ("k3", "1-1-E"), ("k4", "1-2-A"), ("k5", "11-1-A"), ("k6", ""), ("k7", "1-3-E"),
       ("s1", "1-4-A"), ("s2", "1-4-B"), ("s3", "1-4-C"), ("s4", "1-4-D"),
       ("c1", "1-4-D"), ("c2", "1-4-A"), ("c3", "1-1-E")]   # the check on the day a quarantine ends ("recheck")
# 12-17 12:48: VCW renamed a profile to 1-3-E just before handing out its Launch; the page the agent had open was older.
# Here 1-3-E is on the page only when it is loaded after the Launches were handed out.
RENAMED = ["1-3-E", "mn***@x.com"]


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def page(self, html):
        self.send_response(200); self.send_header("Content-Type", "text/html; charset=utf-8"); self.end_headers()
        self.wfile.write(html.encode("utf-8"))

    def do_GET(self):
        from urllib.parse import unquote
        if self.path.startswith("/pressed"):
            state["pressed"].append(unquote(self.path.split("n=")[1])); return self.page("ok")
        if self.path.startswith(("/connect", "/bad")):
            state["discord"].append(self.path); return self.page("ok")
        if self.path.startswith("/oauth2/"):
            return self.page(OAUTH)
        if self.path.startswith("/approved"):
            return self.page("yes" if state["approved"] else "no")
        if self.path.startswith("/home"):
            state["logged"] = True
        if self.path.startswith("/c?computer=146"):
            state["opened"].append(146)
            return self.page(COMPUTER_T % json.dumps(ROWS + ([RENAMED] if state["given"] else [])) if state["logged"] else LOGIN)
        if self.path.startswith("/c?computer="):
            state["opened"].append(self.path); return self.page("<body>Computers / 2</body>")
        return self.page(HOME if state["logged"] else LOGIN_D if state["offer"] else LOGIN)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])).decode("utf-8"))
        assert self.headers["Authorization"] == "Bearer tok", self.headers["Authorization"]
        state["ticks"].append(body); state["results"] += body["results"]
        ops = []
        if body["login"] and body["online"] and not state["given"]:      # 형's VCW hands out the Launches once the agent is ready
            state["given"] = True
            ops = [{"op": "launch", "key": k, "car": "P" + k, "profile": n, "label": "1-1-A", **({"recheck": True} if k[0] == "c" else {})} for k, n in OPS]
        if state["closed"] and body["login"] and body["online"] and not state["again"]:   # the window was closed and is open again
            state["again"] = True
            ops = [{"op": "launch", "key": "k8", "car": "Pk8", "profile": "11-1-A", "label": "11-1-A"}]
        out = json.dumps({"ok": True, "ops": ops, "words": ["zztest forever"], **({"dup": True} if state["closed"] else {})}).encode("utf-8")
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.end_headers(); self.wfile.write(out)


srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = "http://127.0.0.1:%d" % srv.server_address[1]
_sleep = time.sleep
time.sleep = lambda s: _sleep(min(s, 0.2))                 # the site waits are for the real site (one time module for all)
A.TICK_S = 0.3
end = time.time() + 90
windows, _open = [], A.open_browser


def opened(pw, s):
    windows.append(_open(pw, s))
    return windows[-1]


def stop():
    if len(state["results"]) >= len(OPS) and not state["closed"]:
        state["closed"] = True
        windows[0][0].close()                              # 형 closes the Firefox window
    return any(x["key"] == "k8" for x in state["results"]) or time.time() > end


A.open_browser = opened
with tempfile.TemporaryDirectory() as prof:
    s = {"server": base, "url": base + "/", "pc": 1, "computer": "1", "token": "tok", "headless": True, "profile_dir": prof}
    A.main(s, stop=stop)

# the login is gone and the page offers Discord
first, opened_n = len(state["ticks"]), len(windows)
w.DISCORD = "/oauth2/"


class App:                                                 # stands in for discord_approve.ps1 and the Discord app
    def __init__(self, ok):
        self.stdout, state["approved"] = self, ok

    def read(self):
        return "APPROVED\n" if state["approved"] else "NO_WINDOW\n"

    def poll(self):
        return 0


def login_run(prof, ok, secs):
    state.update(logged=False, offer=True, approved=False, discord=[])
    A.approver, w.DISCORD_WAIT_S, n, t = (lambda: App(ok)), 6, len(state["ticks"]), time.time() + secs
    A.main({"server": base, "url": base + "/", "pc": 1, "computer": "1", "token": "tok", "headless": True, "profile_dir": prof},
           stop=lambda: time.time() > t or any(x["login"] and x["online"] for x in state["ticks"][n:]))
    return state["ticks"][n:]


with tempfile.TemporaryDirectory() as prof:
    ok_run, pressed_ok = login_run(prof, True, 40), list(state["discord"])
    again, pressed_again = login_run(prof, True, 8), list(state["discord"])     # the same Firefox a moment later: no second try
with tempfile.TemporaryDirectory() as prof:
    no_run, pressed_no = login_run(prof, False, 14), list(state["discord"])
_sleep(0.5)
srv.shutdown()
assert pressed_ok == ["/connect"] and ok_run[-1]["login"] and ok_run[-1]["online"], (pressed_ok, ok_run[-1])    # once, never "Continue to Discord"
assert pressed_again == [] and not again[-1]["login"] and again[-1]["note"].startswith("login: "), (pressed_again, again[-1])
assert pressed_no == ["/connect"] and no_run[-1]["note"] == "login: Discord 앱에 승인 창이 안 뜸" and not no_run[-1]["login"], (pressed_no, no_run[-1])
state["ticks"] = state["ticks"][:first]

assert state["ticks"][0]["login"] is False, state["ticks"][0]                 # reported "no login" while 형 had not logged in yet
assert any(t["login"] and t["online"] and t["computer"] == "1" for t in state["ticks"])
assert state["pressed"] == ["1-1-A#0", "11-1-A#1", "1-3-E#12", "1-4-C#9", "1-4-D#10", "11-1-A#1"], state["pressed"]  # exactly the named rows: 1-1-A (not 11-1-A, 21-1-A), 11-1-A, 1-3-E
r = {x["key"]: x for x in state["results"]}
assert r["k1"]["ok"] is True and r["k1"]["car"] == "Pk1", r
assert r["k2"]["error"] == "nocard", r                                        # no such profile
assert r["k3"]["error"] == "nolaunch", r                                      # running: its row has no Launch
assert r["k4"]["error"] == "many", r                                          # two rows named 1-2-A: never guess
assert r["k5"]["ok"] is True, r
assert r["k6"]["error"] == "noname", r                                        # no Violet profile name: never pressed from the label
assert r["k7"]["ok"] is True, r                                               # not on the old page: read again once, then found
# stopped accounts: the row still has a Launch here (like the real Cards view) and is not pressed
assert r["s1"]["error"] == "stopped 2099-12-18 18:57:00" and r["s2"]["error"] == "stopped 2099-01-02 03:04:05", r
assert r["s3"]["ok"] is True, r                                               # its end time is over: a normal account again
assert r["s4"]["error"] == "stopped unknown", r                               # no end time: by VCW's words
# recheck: pressed although VCW's words are in the row, never before its end time; without a button the row's own words come back (no e-mail)
assert r["c1"]["ok"] is True and r["c2"]["error"] == "stopped 2099-12-18 18:57:00" and "text" not in r["k3"], r
assert r["c3"]["error"] == "nolaunch" and "1-1-E" in r["c3"]["text"] and "@" not in r["c3"]["text"], r
scans = [t for t in state["ticks"] if "stopped" in t]
assert scans and scans[0]["rows"] >= 12 and {x["name"]: x["until"] for x in scans[-1]["stopped"]} == {"1-4-A": "2099-12-18 18:57:00", "1-4-B": "2099-01-02 03:04:05", "1-4-D": "unknown"}, scans[-1:]
assert len(scans) < len(state["ticks"]), "sent once per read, not every tick"
assert any("Launch pressed: '1-1-A'" in line for t in state["ticks"] for line in t["log"])
assert state["opened"] and set(state["opened"]) == {146}, state["opened"]           # only computer 1's page, never 2's
assert not any("no computer named" in line or "login is gone" in line for t in state["ticks"] for line in t["log"])
assert r["k8"]["ok"] is True and opened_n == 2, (r, opened_n)          # window closed: opened again once, and it can launch
lines = [line for t in state["ticks"] for line in t["log"]]
assert any("window was closed" in x for x in lines) and any("open again" in x for x in lines), lines
assert any(t["note"] == "firefox" and not t["login"] for t in state["ticks"])   # VCW hears it at once and hands out nothing meanwhile
assert len({t["id"] for t in state["ticks"]}) == 1 and state["ticks"][0]["id"]   # one id for this run
assert sum("another agent also runs as PC 1" in x for x in lines) == 1, lines    # said once, not every 2 s
print("OK: login wait, computer 1, List view search typed key by key, Launch only on the exact single row "
      "(1-1-A not 11-1-A/21-1-A), nocard / nolaunch / many / noname / stopped reported, "
      "closed Firefox window opened again, one Discord login per lost login")
