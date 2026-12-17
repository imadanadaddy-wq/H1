"""VCW agent, one round against a fake Violet site and a fake VCW (both on localhost), headless Firefox.
Checks: it waits for the login without moving the page, finds computer "1" (not "2"), opens it, presses Launch on the named card
only, reports the result with the key, says "nocard" for a card that is not there, and reports login/online to VCW.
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

LOGIN = """<body><h1>Sign in</h1><button>Log in</button><script>
// 형 logs in after a moment: the site then goes to the computer list by itself
setTimeout(() => { location.href = '/home'; }, 1500);
</script></body>"""
HOME = """<body><h1>Computers</h1><h3>Your computers</h3><div class=grid>
<div class=card><div>2</div><div>Online</div><div>CPU 1%</div><a href="/c?computer=147"><button>Open</button></a></div>
<div class=card><div>1</div><div>Online</div><div>CPU 1%</div><a href="/c?computer=146"><button>Open</button></a></div></div></body>"""
CARD = '<div class=card><div><div>{n}</div><div>ab***@x.com</div></div><div>1.2.3.4:80</div><button onclick="{js}">{b}</button></div>'
COMPUTER = ("<body><h2>1</h2><span>Online</span><div>Profiles 3</div><div class=grid>"
            + CARD.format(n="1-1-A", b="Launch", js="window.pressed=(window.pressed||[]).concat('1-1-A');fetch('/pressed?n=1-1-A')")
            + CARD.format(n="1-1-B", b="Stop", js="")
            + CARD.format(n="1-1-C", b="Launch", js="window.pressed=(window.pressed||[]).concat('1-1-C');fetch('/pressed?n=1-1-C')")
            + "</div></body>")

state = {"logged": False, "pressed": [], "ticks": [], "results": [], "given": False}


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def page(self, html):
        self.send_response(200); self.send_header("Content-Type", "text/html; charset=utf-8"); self.end_headers()
        self.wfile.write(html.encode("utf-8"))

    def do_GET(self):
        if self.path.startswith("/pressed"):
            state["pressed"].append(self.path.split("n=")[1]); return self.page("ok")
        if self.path.startswith("/home"):
            state["logged"] = True
        if self.path.startswith("/c?computer=146"):
            return self.page(COMPUTER if state["logged"] else LOGIN)
        return self.page(HOME if state["logged"] else LOGIN)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])).decode("utf-8"))
        assert self.headers["Authorization"] == "Bearer tok", self.headers["Authorization"]
        state["ticks"].append(body); state["results"] += body["results"]
        ops = []
        if body["login"] and body["online"] and not state["given"]:      # 형's VCW hands out two Launches once the agent is ready
            state["given"] = True
            ops = [{"op": "launch", "key": "k1", "car": "P1", "profile": "1-1-A"}, {"op": "launch", "key": "k2", "car": "P2", "profile": "1-1-Z"}]
        out = json.dumps({"ok": True, "ops": ops}).encode("utf-8")
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.end_headers(); self.wfile.write(out)


srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = "http://127.0.0.1:%d" % srv.server_address[1]
_sleep = time.sleep
time.sleep = lambda s: _sleep(min(s, 0.2))                 # the site waits are for the real site (one time module for all)
A.TICK_S = 0.3
end = time.time() + 60
with tempfile.TemporaryDirectory() as prof:
    s = {"server": base, "url": base + "/", "pc": 1, "computer": "1", "token": "tok", "headless": True, "profile_dir": prof}
    A.main(s, stop=lambda: len(state["results"]) >= 2 or time.time() > end)
srv.shutdown()

assert state["ticks"][0]["login"] is False, state["ticks"][0]                 # reported "no login" while 형 had not logged in yet
assert any(t["login"] and t["online"] and t["computer"] == "1" for t in state["ticks"])
assert state["pressed"] == ["1-1-A"], state["pressed"]                         # only the named card, on computer 1
r = {x["key"]: x for x in state["results"]}
assert r["k1"]["ok"] is True and r["k1"]["car"] == "P1", r
assert r["k2"]["ok"] is False and r["k2"]["error"] == "nocard", r             # no such card: not pressed, and VCW is told why
assert any("Launch pressed: '1-1-A'" in line for t in state["ticks"] for line in t["log"])
print("OK: waits for the login, opens computer 1, presses Launch on 1-1-A only, reports k1 ok and k2 nocard")
