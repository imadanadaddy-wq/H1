"""test_care.py - python agent/test_care.py : the rules (no Windows calls), then real numbers from this PC (nothing is closed or minimized)."""
import pc_care as C

# forgotten test browsers: only ours (vcw-ui- user-data-dir), only after 20 minutes
ours, his = 'msedge.exe --headless=new "--user-data-dir=C:\\T\\vcw-ui-ab12"', "msedge.exe --no-startup-window"
first = {}
assert C.left_over([(1, ours), (2, his), (3, None), (4, "msedge.exe https://x/?q=vcw-ui-1")], first, 0) == [] and set(first) == {1}
assert C.left_over([(1, ours), (2, his)], first, C.LEFT_S - 1) == []
assert C.left_over([(1, ours), (2, his), (5, ours)], first, C.LEFT_S) == [1]
assert C.left_over([(2, his)], first, C.LEFT_S + 1) == [] and first == {}                # gone: forgotten (a pid can be used again)

# game windows: after 5 minutes, once per game, never the one in use
g, T = {}, C.OPEN_S
assert C.to_minimize([(10, 1, False), (20, 2, True)], g, 0, None, 999) == []
assert C.to_minimize([(10, 1, False), (20, 2, False)], g, T, None, 999) == [10]           # game 2 was minimized before and 형 opened it: left open
assert C.to_minimize([(10, 1, True)], g, T + 60, None, 999) == [] and set(g) == {1}
assert C.to_minimize([(10, 1, False)], g, T + 120, None, 999) == []                       # opened again by 형: stays open
g = {}
C.to_minimize([(30, 3, False)], g, 0, 30, 5)
assert C.to_minimize([(30, 3, False)], g, T, 30, 5) == []                                 # in front and someone is at the PC
assert C.to_minimize([(30, 3, False)], g, T, 30, 600) == [30]                             # in front, nobody there
assert [C.to_minimize([(30, 3, False)], g, T, None, 0) for _ in range(3)] == [[30], [30], []]   # it does not work here: 3 tries, then no more

m, names, wins = C.memory(), C.programs(), None
assert 1 < m["ram"] < 4096 and 0 <= m["free"] <= m["ram"] and 0 < m["used"] <= m["limit"], m
assert len(names) > 20 and any(x.startswith("python") for x in names.values())
wins = C.game_windows(names)
assert len(wins) <= sum(1 for x in names.values() if x.startswith(C.GAME)) and C.idle_s() >= 0
said = []
care = C.Care(said.append, windows=False)
care.look()
n = care.take()
assert n and care.take() is None and set(n) == {"free", "ram", "used", "limit", "cpu", "games", "min", "closed", "note"} and n["closed"] == 0, n
print("OK: care rules; here: %s, %d game window(s), %d minimized, silent admin %s" % (n, len(wins), sum(1 for w in wins if w[2]), C.silent_admin()), said)
