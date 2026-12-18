"""violet_web.py - the Violet web panel (game.violet.cx) as the VCW agent uses it: the computer list and the Launch button of a
named profile card. Taken from the V1 agent (CW agent/violet_read.py, 2026-12-13), which pressed Launch on the real site.
It only clicks the computer's Open button, the List view and the Launch button of a named row, and types only a profile name
into the search box, one key at a time. Login: only "Connect with Discord" (0.1.7); it never types a name or a password.
12-18 (0.1.4, the site's 12-17 15:40 layout): computers are found by name on cards with an Online/Offline line, the opened page
is checked ("Computers / 1"), DOM focus instead of mouse clicks (a minimized window), "Sessions 1/207" counts as logged in.
"""
import re
import time

# The site is English by default and can be switched to Korean: every word we look for is listed in both.
SLOTS_EN = re.compile(r"(\d+)\s+of\s+(\d+)\s+session slots", re.I)
SLOTS_KO = re.compile(r"세션 슬롯\s*(\d+)개\s*중\s*(\d+)개")
OPEN = ["Open", "열기"]
LAUNCH = ["Launch", "실행"]
ONLINE, OFFLINE = ["Online", "온라인"], ["Offline", "오프라인"]
LAST_SEEN = ("Last seen", "마지막 접속")
BAN_START = ("Reported suspension", "보고된 정지")
BAN_END = ("Reported:", "보고 시각")
HOME_MARKS = ["Your computers", "Running now", "Your games", "My computers", "My Computers", "내 컴퓨터"]
ACTION_WORDS = {"Launch", "실행", "Edit", "수정", "Delete", "삭제"}
# Logged in (12-17 15:40 the computer page has none of HOME_MARKS): the header shows "Sessions 1/207", a computer page "Computers / 1"
SESSIONS = re.compile(r"(Sessions|세션)\s*\d+\s*/\s*\d+")
CRUMB = re.compile(r"(?:Computers|컴퓨터)\s*/\s*(\S+)")


# Find the "card" of every button/link whose text is one of `labels`: climb to the biggest ancestor that still contains
# exactly one such button. Text-based on purpose: layouts may differ per computer, the words do not.
# Also returns the card's link to a computer page (…/?computer=ID) when it has one (the 12-17 layout has none: Open is a button).
# Never climbs into a section heading (HOME_MARKS): with one computer the card would grow into the whole page.
JS_CARDS = """([labels, stops]) => {
  const sel = 'button, a, [role=button]';
  // a profile card holds one masked e-mail: never climb into a parent that holds two (running neighbours show no Launch)
  const mails = (x) => ((x.innerText || '').match(/[^\\s]*\\*{2,}@[^\\s]*/g) || []).length;
  const heads = (x) => (x.innerText || '').split('\\n').some((l) => stops.includes(l.trim()));
  // a link wrapping a button counts once: only the innermost element carrying the label is a "button"
  const isBtn = (x) => labels.includes((x.innerText || '').trim()) && ![...x.querySelectorAll(sel)].some((y) => labels.includes((y.innerText || '').trim()));
  return [...document.querySelectorAll(sel)].filter(isBtn).map((b) => {
    let el = b;
    while (el.parentElement && [...el.parentElement.querySelectorAll(sel)].filter(isBtn).length === 1 && mails(el.parentElement) <= 1 && !heads(el.parentElement)) el = el.parentElement;
    const a = b.closest('a[href*="computer="]') || el.querySelector('a[href*="computer="]');
    return { text: el.innerText, href: a ? a.href : '' };
  });
}"""
JS_HAS_COMPUTER_LINK = "() => document.querySelectorAll('a[href*=\"computer=\"]').length"
# 12-18: press the Open button of the computer card whose first line IS `name` (by name, never by position: 12-17 16:35 the
# running characters' cards were read as computers and the n-th Open was another one). A DOM click: works minimized.
JS_OPEN_NAMED = """([labels, stops, name]) => {
  const sel = 'button, a, [role=button]';
  const heads = (x) => (x.innerText || '').split('\\n').some((l) => stops.includes(l.trim()));
  const isBtn = (x) => labels.includes((x.innerText || '').trim()) && ![...x.querySelectorAll(sel)].some((y) => labels.includes((y.innerText || '').trim()));
  const hit = [...document.querySelectorAll(sel)].filter(isBtn).filter((b) => {
    let el = b;
    while (el.parentElement && [...el.parentElement.querySelectorAll(sel)].filter(isBtn).length === 1 && !heads(el.parentElement)) el = el.parentElement;
    return ((el.innerText || '').split('\\n').map((x) => x.trim()).filter(Boolean)[0] || '') === name;
  });
  if (hit.length !== 1) return hit.length;
  hit[0].click();
  return 1;
}"""


def goto(page, url, tries=4):
    """page.goto that survives 'NS_BINDING_ABORTED': the site redirects/loads by itself right after login and aborts our navigation."""
    for i in range(tries):
        try:
            page.goto(url, wait_until="domcontentloaded", timeout=45000)
            return
        except Exception as exc:
            if i == tries - 1 or not any(w in str(exc) for w in ("ABORTED", "detached", "interrupted", "Timeout")):
                raise
            time.sleep(2 + 2 * i)


def lines(text):
    return [l.strip() for l in (text or "").splitlines() if l.strip()]


def parse_computer(text):
    ls = lines(text)
    name = ls[0] if ls else ""
    online = any(l in ONLINE for l in ls) and not any(l in OFFLINE for l in ls)
    last = next((l for l in ls if l.startswith(LAST_SEEN)), "")
    return {"name": name, "online": online, "lastSeen": last}


def read_computers(page):
    """Computer cards only: a card with an Online / Offline line and no character line (" · Lv"): 12-17 16:35 the cards of
    running characters (TOWERD …) were read as computers."""
    out = []
    for c in page.evaluate(JS_CARDS, [OPEN, HOME_MARKS]):
        ls = lines(c["text"])
        if not any(l in ONLINE + OFFLINE for l in ls) or any(" · Lv" in l for l in ls):
            continue
        item = parse_computer(c["text"]); item["href"] = c["href"]
        out.append(item)
    return out


def page_computer(page):
    """The computer whose page this is ("Computers / 1" at the top), or None when the page shows no such line."""
    try:
        got = CRUMB.search(" ".join((page.inner_text("body") or "").split()))
        return got.group(1) if got else None
    except Exception:
        return None


def logged_in(page):
    try:
        if page.evaluate(JS_HAS_COMPUTER_LINK) > 0:
            return True
        body = page.inner_text("body")
        return any(mark in body for mark in HOME_MARKS) or bool(SESSIONS.search(" ".join(body.split())))
    except Exception:
        return False


# Login through Discord (형 2026-12-18: "비밀번호 입력할 거 없이 디스코드 로그인 누르고 승인만 하면 되는데요"). The site's button opens
# discord.com/oauth2/authorize; with a Discord app running on this PC that page says "Discord App Launched", the approval dialog comes
# up in the app, and this tab must stay open until the app sends it back to Violet (12-18 20:11, seen on PC 1).
DISCORD = "discord.com"
DISCORD_WAIT_S = 100
JS_DISCORD = """(press) => {
  if ([...document.querySelectorAll('input')].some((x) => ['text', 'email', 'password'].includes(x.type) && x.value)) return 0;   // someone is typing
  const b = [...document.querySelectorAll('button, a, [role=button]')].filter((x) => /discord/i.test(x.innerText || '') && (x.offsetWidth || x.offsetHeight));
  if (b.length === 1 && press) b[0].click();
  return b.length;
}"""
JS_CONSENT = """() => {   // Discord is logged in in this Firefox itself: its own approval page
  if (!/violet/i.test(document.body.innerText || '')) return false;
  const b = [...document.querySelectorAll('button')].filter((x) => /^\\s*(authorize|승인|인증)\\s*$/i.test(x.innerText || '') && !x.disabled);
  if (b.length === 1) b[0].click();
  return b.length === 1;
}"""


def discord_button(page):
    try:
        return page.evaluate(JS_DISCORD, False) == 1
    except Exception:
        return False


def discord_login(page, approver, tick):
    """One login through Discord. approver() starts the helper that presses the approval in the Discord app and returns its process;
    tick() is called while waiting. Returns "ok" or why not. Never presses "Continue to Discord": that page asks for a password."""
    if page.evaluate(JS_DISCORD, True) != 1:
        return "Discord 로그인 버튼이 없음"
    ask, end = None, time.time() + DISCORD_WAIT_S
    try:
        while time.time() < end:
            time.sleep(1)
            tick()
            for p in list(page.context.pages):
                try:
                    if DISCORD in p.url:
                        if "/login" in p.url:
                            return "이 PC의 Discord 앱이 켜져 있지 않음 (비밀번호 화면이 나옴)"
                        p.evaluate(JS_CONSENT)
                        ask = ask or approver()
                    elif "/login" not in p.url and logged_in(p):
                        return "ok"
                except Exception:
                    pass                                  # the page is on its way to the next one
        said = ((ask.stdout.read() if ask.poll() is not None else "") or "").strip().splitlines() if ask else []
        return {"APPROVED": "승인은 눌렀는데 Violet으로 안 돌아옴", "NO_APP": "이 PC에 Discord 앱이 켜져 있지 않음"}.get(said[-1] if said else "", "Discord 앱에 승인 창이 안 뜸")
    finally:
        if ask and ask.poll() is None:
            ask.kill()


def seen(page):
    """What the page shows right now, short: its address and its first words (to tell a login page from an empty or error page)."""
    try:
        words = " ".join((page.inner_text("body") or "").split())[:80]
    except Exception as exc:
        words = "(못 읽음: " + str(exc).splitlines()[0][:60] + ")"
    try:
        url = page.url.split("?")[0][:80]
    except Exception:
        url = "?"
    return f"{url} · {words or '(빈 화면)'}"


ALWAYS_VISIBLE = """(() => {
  try {
    Object.defineProperty(document, 'hidden', { get: () => false });
    Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });
    document.addEventListener('visibilitychange', (e) => e.stopImmediatePropagation(), true);
  } catch (e) {}
})()"""

def open_computer(page, base, comp):
    """Open the page of computer comp["name"] and make sure it IS that computer. Raises when it cannot."""
    if comp.get("href"):
        goto(page, comp["href"])
    else:
        if comp["name"] not in [c["name"] for c in read_computers(page)]:
            goto(page, base); time.sleep(2)
        # a DOM click, not Playwright's mouse click: a minimized window draws nothing, so the mouse click waits forever for the page to "settle"
        n = page.evaluate(JS_OPEN_NAMED, [OPEN, HOME_MARKS, comp["name"]])
        if n != 1:
            raise RuntimeError("computer '%s': %s Open buttons" % (comp["name"], n))
    # the profile cards are there: a Launch button, or a card's masked e-mail (when every RACER on the page runs, none shows Launch)
    page.wait_for_function("""(labels) => [...document.querySelectorAll('button, a, [role=button]')].some((x) => labels.includes((x.innerText || '').trim()))
                              || /\\*{2,}@/.test(document.body.innerText || '')""", arg=LAUNCH, timeout=25000)
    settle(page)
    time.sleep(1)
    shown = page_computer(page)
    if shown is not None and not same_pc(shown, comp["name"]):      # 형: the exact PC, never a neighbour
        raise RuntimeError("opened computer '%s', not '%s'" % (shown, comp["name"]))


LAUNCH_GAP_S = 0.3   # between two Launch presses on one computer page (형 2026-12-12: 파바박, was 1.5)
JS_CLICK_LAUNCH = """([labels, name, press]) => {
  // the Launch button on the card of profile `name` (its first line, or the line before its e-mail). press=false only looks.
  // Returns "pressed" | "disabled" | "nocard".
  // 형 (2026-12-12, 600+ cards): the page is indexed ONCE (name -> button) and kept on window; a press looks its card up there instead of
  // walking every card again. The index is built again when a looked-up button is gone, or when a name is missing and the index is
  // older than 1 s (one rebuild covers a whole batch of presses or checks).
  const sel = 'button, a, [role=button]';
  // a profile card holds one masked e-mail: never climb into a parent that holds two (running neighbours show no Launch)
  const mails = (x) => ((x.innerText || '').match(/[^\\s]*\\*{2,}@[^\\s]*/g) || []).length;
  const isBtn = (x) => labels.includes((x.innerText || '').trim()) && ![...x.querySelectorAll(sel)].some((y) => labels.includes((y.innerText || '').trim()));
  const build = () => {
    const idx = new Map();
    for (const b of [...document.querySelectorAll(sel)].filter(isBtn)) {
      let el = b;
      while (el.parentElement && [...el.parentElement.querySelectorAll(sel)].filter(isBtn).length === 1 && mails(el.parentElement) <= 1) el = el.parentElement;
      const ls = (el.innerText || '').split('\\n').map((x) => x.trim()).filter(Boolean), ix = ls.findIndex((x) => /\\*{2,}@/.test(x));
      for (const n of [ls[0], ix > 0 ? ls[ix - 1] : null]) if (n && !idx.has(n)) idx.set(n, b);
    }
    window.__hvIdx = idx; window.__hvAt = Date.now(); window.__hvUrl = location.href;
    return idx;
  };
  const live = (b) => b && b.isConnected && labels.includes((b.innerText || '').trim());
  let idx = window.__hvIdx && window.__hvUrl === location.href ? window.__hvIdx : build();
  let b = idx.get(name);
  if ((b && !live(b)) || (!b && Date.now() - (window.__hvAt || 0) > 1000)) { idx = build(); b = idx.get(name); }
  if (!live(b)) return 'nocard';
  if (b.disabled || b.getAttribute('aria-disabled') === 'true') return 'disabled';
  if (!press) return 'pressed';
  // the whole pointer sequence, not only click(): some buttons start on pointerdown/mousedown and ignore a bare click
  b.scrollIntoView({block: 'center'});
  const r = b.getBoundingClientRect(), at = {bubbles: true, cancelable: true, view: window, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, button: 0};
  for (const t of ['pointerover', 'pointerenter', 'mouseover', 'pointerdown', 'mousedown', 'pointerup', 'mouseup'])
    b.dispatchEvent(t.startsWith('pointer') ? new PointerEvent(t, {...at, pointerId: 1, pointerType: 'mouse', isPrimary: true}) : new MouseEvent(t, at));
  b.click();
  return 'pressed';
}"""
JS_FORGET_INDEX = "() => { window.__hvIdx = null; }"   # before each batch of presses / checks: index the page as it is now

def same_pc(name, pc):
    """Violet computer name "07" is LEAGUE 7."""
    name, pc = str(name or "").strip(), str(pc).strip()
    return name == pc or (name.isdigit() and pc.isdigit() and int(name) == int(pc))


def settle(page):
    try:
        page.wait_for_load_state("networkidle", timeout=15000)
    except Exception:
        pass
    time.sleep(1)


# 형 (2026-12-17): "켤 때는 정말 정확하게. 11-1-A를 켜야 하는데 1-1-A를 켜면 안 된다. 검색으로 대상을 찾고 그 카드를 켜게."
# The computer page's List view has a search box ("Find character, account, PC…"). It matches by "contains", so typing 1-1-A also
# leaves 11-1-A: after the search, a row is the target only if one of its cells IS the name (a profile that is not running shows its
# name as its own line; a running one shows "Beginner · Lv. 3 · <name>"). Pressed only when exactly ONE row is the target.
LIST = ["List", "목록"]
CARDS = ["Cards", "카드"]
SEARCH = "input[type=search]"
JS_HAS_SEARCH = "(sel) => { const e = document.querySelector(sel); return !!(e && (e.offsetWidth || e.offsetHeight)); }"
JS_CLICK_TEXT = """(labels) => { const b = [...document.querySelectorAll('button, [role=button], [role=tab]')].find((x) => labels.includes((x.innerText || '').trim()));
  if (!b) return false; b.click(); return true; }"""
# 12-18 (0.1.6): the row of a stopped account says until when ("Unlock deadline: 2026-12-18 18:57:00 UTC", Korean "해제 예정: ..."). Such a
# row has no Launch in the List, but the Cards view still shows one: the words decide, never the button. An end time in the past does not
# count. `words` (for a stop without an end time) come from VCW's settings, not from here. Gives "" | the end time | "unknown".
JS_STOPPED = r"""(row, words) => {
  const t = (row.innerText || '').replace(/\s+/g, ' '), m = /(?:Unlock deadline|해제 예정)\s*:\s*(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) UTC/.exec(t);
  if (m) return Date.parse(m[1].replace(' ', 'T') + 'Z') > Date.now() ? m[1] : '';
  return words.some((w) => t.toLowerCase().includes(w)) ? 'unknown' : '';
}"""
JS_STOPPED_ROWS = "(words) => { const stopped = " + JS_STOPPED + r""";
  // every row of the list as it is: how many, and the stopped ones by their profile name (a row without a name shows a masked e-mail: skipped)
  const rows = [...document.querySelectorAll('tr, [role=row]')].filter((r) => !r.querySelector('th, [role=columnheader]')), out = [];
  for (const r of rows) { const u = stopped(r, words); if (!u) continue; const name = ((r.innerText || '').split(/[\n\t]/).map((x) => x.trim()).filter(Boolean)[0] || ''); if (name && !name.includes('*')) out.push({ name, until: u }); }
  return { rows: rows.length, stopped: out };
}"""
JS_ROW_LAUNCH = "([labels, name, press, words, note]) => { const stopped = " + JS_STOPPED + """;
  // Returns "pressed" | "nocard" (no row IS that name) | "many" (two or more) | "stopped <end time>" | "nolaunch" (its row has no Launch: running?) | "disabled".
  const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
  const rows = [...document.querySelectorAll('tr, [role=row]')].filter(vis).filter((r) => !r.querySelector('th, [role=columnheader]'));
  const cells = (r) => (r.innerText || '').split(/[\\n\\t]/).map((x) => x.trim()).filter(Boolean);
  const hit = rows.filter((r) => cells(r).some((x) => x === name || x.endsWith(' · ' + name)));
  if (!hit.length) return 'nocard';
  if (hit.length > 1) return 'many';
  const until = stopped(hit[0], words);
  if (until) return 'stopped ' + until;
  const b = [...hit[0].querySelectorAll('button, a, [role=button]')].find((x) => labels.includes((x.innerText || '').trim()));
  if (!b) return note ? 'nolaunch ' + (hit[0].innerText || '').replace(/\\s+/g, ' ').trim() : 'nolaunch';
  if (b.disabled || b.getAttribute('aria-disabled') === 'true') return 'disabled';
  if (!press) return 'pressed';
  // the whole pointer sequence, not only click(): some buttons start on pointerdown/mousedown and ignore a bare click
  b.scrollIntoView({block: 'center'});
  const r = b.getBoundingClientRect(), at = {bubbles: true, cancelable: true, view: window, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, button: 0};
  for (const t of ['pointerover', 'pointerenter', 'mouseover', 'pointerdown', 'mousedown', 'pointerup', 'mouseup'])
    b.dispatchEvent(t.startsWith('pointer') ? new PointerEvent(t, {...at, pointerId: 1, pointerType: 'mouse', isPrimary: true}) : new MouseEvent(t, at));
  b.click();
  return 'pressed';
}"""


def list_view(page):
    """The List view (it has the search box). True when the search box is there."""
    if page.evaluate(JS_HAS_SEARCH, SEARCH):
        return True
    page.evaluate(JS_CLICK_TEXT, LIST)
    for _ in range(20):
        time.sleep(0.25)
        if page.evaluate(JS_HAS_SEARCH, SEARCH):
            return True
    return False


def clear_search(page):
    # DOM focus, not Playwright's click: 12-17 16:31/16:39 the click waited 30 s on a minimized window ("Locator.click: Timeout")
    page.locator(SEARCH).first.evaluate("e => e.focus()")
    page.keyboard.press("Control+A")
    page.keyboard.press("Backspace")


def stopped_rows(page, words=()):
    """{"rows": n, "stopped": [{"name", "until"}]} of the whole (unfiltered) list. The rows come in a moment after the view: read until the count stands still."""
    got, last = {"rows": 0, "stopped": []}, -1
    for _ in range(10):
        got = page.evaluate(JS_STOPPED_ROWS, [str(x).lower() for x in words])
        if got["rows"] and got["rows"] == last:
            break
        last = got["rows"]
        time.sleep(0.5)
    return got


def search_launch(page, name, press=True, words=(), note=False):
    """Search for `name` (typed key by key, never pasted), then press Launch on the one row that IS that name. Never on a stopped account.
    note (0.1.8, the check on the day a quarantine ends): "nolaunch" comes with what the row says, so VCW can show 형 why there is no button."""
    words = [str(x).lower() for x in words]
    if not list_view(page):
        return "nosearch"
    clear_search(page)                      # leaves the focus in the search box
    page.keyboard.type(name, delay=40)      # one key at a time (형: never paste, never set the text)
    got = "nocard"
    for _ in range(12):                     # the list filters as you type: wait until the target row is there (up to ~3 s)
        time.sleep(0.25)
        got = page.evaluate(JS_ROW_LAUNCH, [LAUNCH, name, False, words, note])
        if got != "nocard":
            break
    if got == "pressed" and press:
        got = page.evaluate(JS_ROW_LAUNCH, [LAUNCH, name, True, words, note])
    time.sleep(0.5)
    clear_search(page)                      # leave the list unfiltered
    return got
