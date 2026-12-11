#!/usr/bin/env python3
"""QA for the three preview pages (preview.html, street-preview.html, lobby-preview.html), at a phone
(390x844, touch) and a desktop (1366x768) size.

Checks:
  pictures   with ?thumbs=_thumbs/ (build them first: tools/build_thumbs.py --at <today>T12:00 --mock):
             scroll the whole page down and back up; no thumbnail iframe ever exists, every picture in
             view is loaded after a short settle, the page height never changes, layout shift ~0.
             Lobby Loop, lobby All slides, one room, the street page.
  live       ?thumbs=off, and another day: a loaded live view is never dropped while under the cap, no
             half-drawn view is ever uncovered, every card in view ends up drawn.
  switcher   six buttons in order on all three pages, the right one marked, each goes to the right
             address (with ?at= carried), lobby <-> room switches in place without a reload, the row
             fits a 390 px screen with 44 px targets.
  street     the pass for today equals what street.html itself plays (read from its page over time);
             after 2026-12-31 Promo is gone and Tour never shows twice in a row.
  courtyard  preview.html still renders its signs and its lightbox opens.
  console    no console errors on any page (thumbnails included).
Screenshots go to --out.

Usage (repo root): python3 tools/qa_all_previews.py [--base http://localhost:8111] [--out DIR] [--skip-street-play]
"""
import argparse, json, os, re, subprocess, sys, time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TODAY = datetime.now(ZoneInfo("America/New_York")).strftime("%Y-%m-%d")
NOON = TODAY + "T12:00"
OTHER = "2027-01-15T12:00"
LABELS = ["Courtyard TV", "Street sign", "Lobby", "Conference room", "Coworking", "Leasing office"]


def port_open(port):
    import socket
    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", port)) == 0


fails = []


def report(label, probs, info=""):
    print(f'{"PASS" if not probs else "FAIL"}  {label:<44} {info}', flush=True)
    for p in probs[:10]:
        print("      - " + p)
    if probs:
        fails.append(label)


SCROLL_STATE = """() => {
  const vh = innerHeight, r = {frames: document.querySelectorAll('.thumb iframe').length, h: document.documentElement.scrollHeight,
    inView: 0, notReady: [], live: 0};
  document.querySelectorAll('.slide').forEach(c => {
    const b = c.querySelector('.thumb').getBoundingClientRect();
    if (b.bottom <= 0 || b.top >= vh) return;
    r.inView++;
    const im = c.querySelector('img.pic');
    if (c.getAttribute('data-thumb') !== 'pic') r.live++;
    if (!im || !im.complete || !(im.naturalWidth > 0)) r.notReady.push(c.getAttribute('data-slide'));
  });
  return r;
}"""

# a live card whose cover is lifted must show its slide (or be marked as a 6 s timeout)
LIVE_STATE = """() => {
  const vh = innerHeight, out = {uncoveredNotDrawn: [], inViewNotReady: [], timeouts: []};
  function drawn(c) {
    const f = c.querySelector('iframe.lv'); if (!f) return false;
    try {
      const w = f.contentWindow, d = w.document;
      if (w.__lobby) {
        const want = c.getAttribute('data-slide').split(':')[0];
        if (d.body.getAttribute('data-booted') !== '1') return false;
        if (want === 'rest') { const r = d.getElementById('rest'); return !!(r && !r.hidden); }
        return w.__lobby.current() === want;
      }
      const s = d.getElementById('stage'); return !!(s && s.firstElementChild);
    } catch (e) { return false; }
  }
  document.querySelectorAll('.slide[data-thumb="live"]').forEach(c => {
    const sk = c.querySelector('.sk'), uncovered = !sk || sk.classList.contains('gone');
    const key = c.getAttribute('data-slide');
    if (c.getAttribute('data-live') === 'timeout') out.timeouts.push(key);
    else if (uncovered && !drawn(c)) out.uncoveredNotDrawn.push(key);
    const b = c.getBoundingClientRect();
    if (b.bottom > 0 && b.top < vh && c.getAttribute('data-live') !== 'ready') out.inViewNotReady.push(key);
  });
  return out;
}"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:8111")
    ap.add_argument("--out", default="/home/claude/work/out/allscreens")
    ap.add_argument("--skip-street-play", action="store_true")
    a = ap.parse_args()
    base = a.base.rstrip("/")
    os.makedirs(a.out, exist_ok=True)
    port = int(base.rsplit(":", 1)[1])
    srv = None
    if not port_open(port):
        srv = subprocess.Popen([sys.executable, "-m", "http.server", str(port)], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(1)
    man = json.load(open(os.path.join(ROOT, "_thumbs", "manifest.json")))
    if man["date"] != TODAY:
        print(f"NOTE: _thumbs was built for {man['date']}, not today ({TODAY}): rebuild with tools/build_thumbs.py --at {NOON} --mock")
    errs = []

    try:
        with sync_playwright() as p:
            br = p.chromium.launch()
            SIZES = {"phone": p.devices["iPhone 13"], "desktop": {"viewport": {"width": 1366, "height": 768}}}

            def new_page(size):
                ctx = br.new_context(**SIZES[size])
                pg = ctx.new_page()
                pg.on("console", lambda m: errs.append(f"{size} {pg.url.split('/')[-1][:60]}: {m.text}") if m.type == "error" else None)
                pg.on("pageerror", lambda e: errs.append(f"{size} pageerror {pg.url.split('/')[-1][:60]}: {e}"))
                return pg

            def wait_cards(pg):
                pg.wait_for_function("document.querySelectorAll('#out .slide').length > 0", timeout=60000)
                pg.wait_for_timeout(800)

            # ---------------- pictures ----------------
            pic_pages = [("lobby-loop", f"lobby-preview.html?mock=1&thumbs=_thumbs/&at={NOON}"),
                         ("lobby-all", f"lobby-preview.html?mock=1&thumbs=_thumbs/&at={NOON}&tab=all"),
                         ("room-coworking", f"lobby-preview.html?mock=1&thumbs=_thumbs/&at={NOON}&room=coworking"),
                         ("street", "street-preview.html?thumbs=_thumbs/")]
            for size in ("phone", "desktop"):
                for name, url in pic_pages:
                    pg = new_page(size)
                    pg.goto(f"{base}/{url}")
                    wait_cards(pg)
                    pg.wait_for_timeout(1200)
                    load_cls = pg.evaluate("""() => new Promise(r => { let s = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) s += e.value; })
                                              .observe({type: 'layout-shift', buffered: true}); setTimeout(() => r(s), 50); })""")
                    pg.evaluate("() => { window.__cls = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) window.__cls += e.value; }).observe({type: 'layout-shift'}); }")
                    total = pg.evaluate("document.querySelectorAll('#out .slide').length")
                    notpic = pg.evaluate("[...document.querySelectorAll('#out .slide')].filter(c => c.getAttribute('data-thumb') !== 'pic').map(c => c.getAttribute('data-slide'))")
                    H = pg.evaluate("document.documentElement.scrollHeight")
                    vh = pg.evaluate("innerHeight")
                    probs, heights, steps, frames_max, waits = [], set(), 0, 0, []
                    ys = list(range(0, max(1, H - vh) + 1, int(vh * 0.6))) + [H - vh]
                    ys = ys + ys[::-1][1:]
                    mid_shot = False
                    for y in ys:
                        pg.evaluate(f"scrollTo(0,{y})")
                        pg.wait_for_timeout(250)
                        st = pg.evaluate(SCROLL_STATE)
                        t0 = time.time()
                        while st["notReady"] and time.time() - t0 < 2.5:
                            pg.wait_for_timeout(150)
                            st = pg.evaluate(SCROLL_STATE)
                        waits.append(time.time() - t0)
                        steps += 1
                        heights.add(st["h"])
                        frames_max = max(frames_max, st["frames"])
                        if st["notReady"]:
                            probs.append(f"y={y}: pictures not loaded after settle: {st['notReady']}")
                        if size == "phone" and name == "lobby-all" and not mid_shot and y > H / 2:
                            pg.screenshot(path=os.path.join(a.out, "lobby-all-pictures-phone-midscroll.png"))
                            mid_shot = True
                    cls = pg.evaluate("window.__cls")
                    if frames_max:
                        probs.append(f"{frames_max} thumbnail iframes")
                    if len(heights) > 1:
                        probs.append(f"page height changed: {sorted(heights)}")
                    if cls > 0.01:
                        probs.append(f"layout shift during scroll {cls:.4f}")
                    if notpic:
                        probs.append(f"cards without a picture: {notpic}")
                    report(f"pictures-{name}-{size}", probs,
                           f"{total} cards, {steps} steps, iframes max {frames_max}, heights {sorted(heights)}, scroll CLS {cls:.4f}, load CLS {load_cls:.4f}, longest settle {max(waits):.2f}s")
                    pg.context.close()

            # ---------------- live ----------------
            live_pages = [("lobby-all-off", "phone", f"lobby-preview.html?mock=1&thumbs=off&at={NOON}&tab=all"),
                          ("lobby-loop-otherday", "phone", f"lobby-preview.html?mock=1&thumbs=_thumbs/&at={OTHER}"),
                          ("lobby-all-off", "desktop", f"lobby-preview.html?mock=1&thumbs=off&at={NOON}&tab=all"),
                          ("street-otherday", "phone", "street-preview.html?thumbs=_thumbs/&date=2027-01-05")]
            for name, size, url in live_pages:
                pg = new_page(size)
                pg.goto(f"{base}/{url}")
                wait_cards(pg)
                note = pg.evaluate("(document.getElementById('picnote')||{}).textContent || ''")
                H = pg.evaluate("document.documentElement.scrollHeight")
                vh = pg.evaluate("innerHeight")
                probs, samples, bad_uncovered, timeouts, unload_under_cap = [], 0, set(), set(), []
                stats_key = "window.__lobbyPreview ? window.__lobbyPreview.live() : window.__streetPreview.live()"
                seen_ready = 0

                def sample():
                    nonlocal samples, seen_ready
                    st = pg.evaluate(LIVE_STATE)
                    samples += 1
                    bad_uncovered.update(st["uncoveredNotDrawn"])
                    timeouts.update(st["timeouts"])
                    s = pg.evaluate(stats_key)
                    seen_ready = max(seen_ready, s["readies"] + s["timeouts"])
                    # under the cap nothing may have been dropped
                    if s["unloads"] and seen_ready <= s["cap"]:
                        unload_under_cap.append(dict(s))
                    return st

                def settle(where):
                    t0 = time.time()
                    st = sample()
                    while st["inViewNotReady"] and time.time() - t0 < 20:
                        pg.wait_for_timeout(250)
                        st = sample()
                    if st["inViewNotReady"]:
                        probs.append(f"{where}: in view but not drawn after 20 s: {st['inViewNotReady']}")
                    return time.time() - t0

                y, steps = 0, 0
                settle_times = [settle("top")]
                while y < H - vh:
                    y = min(H - vh, y + int(vh * 0.6))
                    pg.evaluate(f"scrollTo(0,{y})")
                    for _ in range(4):
                        pg.wait_for_timeout(150)
                        sample()
                    steps += 1
                settle_times.append(settle("bottom"))
                while y > 0:
                    y = max(0, y - int(vh * 0.9))
                    pg.evaluate(f"scrollTo(0,{y})")
                    for _ in range(3):
                        pg.wait_for_timeout(150)
                        sample()
                settle_times.append(settle("back at the top"))
                s = pg.evaluate(stats_key)
                total = pg.evaluate("document.querySelectorAll('#out .slide').length")
                if bad_uncovered:
                    probs.append(f"half-drawn view uncovered: {sorted(bad_uncovered)}")
                if unload_under_cap:
                    probs.append(f"a loaded view was dropped under the cap: {unload_under_cap[0]}")
                if s["loaded"] > s["cap"] + s["maxLoading"]:
                    probs.append(f"{s['loaded']} loaded, cap {s['cap']}")
                if "otherday" in name and "another day" not in note:
                    probs.append(f"note does not say another day: {note!r}")
                report(f"live-{name}-{size}", probs,
                       f"{total} cards, {samples} samples; loaded {s['loaded']} cap {s['cap']} max loading {s['maxLoading']}; drawn {s['readies']}, "
                       f"6 s timeouts {s['timeouts']} {sorted(timeouts)}, dropped {s['unloads']}; settle {max(settle_times):.1f}s; note {note[:60]!r}")
                pg.context.close()

            # ---------------- switcher ----------------
            def nav_info(pg):
                return pg.evaluate("""() => [...document.querySelectorAll('.snav a')].map(a => { const r = a.getBoundingClientRect();
                    return {t: a.textContent, active: a.classList.contains('active'), w: r.width, h: r.height, right: r.right, left: r.left}; })""")
            want_active = {"preview.html": "Courtyard TV", "street-preview.html": "Street sign", "lobby-preview.html": "Lobby",
                           "lobby-preview.html?room=leasing": "Leasing office"}
            for size in ("phone", "desktop"):
                for path, act in want_active.items():
                    pg = new_page(size)
                    pg.goto(f"{base}/{path}{'&' if '?' in path else '?'}mock=1&thumbs=off")
                    pg.wait_for_selector(".snav a")
                    pg.wait_for_timeout(500)
                    nv = nav_info(pg)
                    probs = []
                    if [x["t"] for x in nv] != LABELS:
                        probs.append(f"buttons {[x['t'] for x in nv]}")
                    if [x["t"] for x in nv if x["active"]] != [act]:
                        probs.append(f"marked {[x['t'] for x in nv if x['active']]}, want {act}")
                    vw = pg.evaluate("innerWidth")
                    if any(x["right"] > vw + 0.5 or x["left"] < -0.5 for x in nv):
                        probs.append("a button sticks out of the screen")
                    if any(x["h"] < 44 for x in nv):
                        probs.append(f"button shorter than 44 px: {[round(x['h']) for x in nv]}")
                    if size == "phone" and any(x["w"] < 44 for x in nv):
                        probs.append("button narrower than 44 px")
                    report(f"switcher-{path}-{size}", probs, f"heights {sorted({round(x['h']) for x in nv})}, widths {min(round(x['w']) for x in nv)}-{max(round(x['w']) for x in nv)}")
                    if size == "phone" or path in ("preview.html", "street-preview.html", "lobby-preview.html"):
                        shot = {"preview.html": "courtyard", "street-preview.html": "street", "lobby-preview.html": "lobby",
                                "lobby-preview.html?room=leasing": "leasing"}[path]
                        if path != "lobby-preview.html?room=leasing":
                            pg.wait_for_timeout(2500)
                            pg.screenshot(path=os.path.join(a.out, f"{shot}-{size}-top.png"))
                    pg.context.close()

            # navigation targets, with the time carried
            pg = new_page("desktop")
            AT = "2026-12-20T19:30"
            expect = {"Courtyard TV": f"preview.html?at={AT.replace(':', '%3A')}", "Street sign": f"street-preview.html?at={AT.replace(':', '%3A')}"}
            probs = []
            for start in ("lobby-preview.html", "street-preview.html", "preview.html"):
                for label in LABELS:
                    if start == "lobby-preview.html" and label in ("Lobby", "Conference room", "Coworking", "Leasing office"):
                        continue
                    pg.goto(f"{base}/{start}?at={AT}&thumbs=off&mock=1")
                    pg.wait_for_selector(".snav a")
                    pg.click(f".snav a:text-is('{label}')")
                    pg.wait_for_load_state("load")
                    pg.wait_for_timeout(300)
                    u = pg.url.split("/")[-1]
                    room = {"Conference room": "room=conference", "Coworking": "room=coworking", "Leasing office": "room=leasing"}.get(label)
                    target = {"Courtyard TV": "preview.html", "Street sign": "street-preview.html"}.get(label, "lobby-preview.html")
                    if not u.startswith(target + "?") and u != target:
                        probs.append(f"{start} -> {label}: {u}")
                    if room and room not in u:
                        probs.append(f"{start} -> {label}: no {room} in {u}")
                    if label == "Lobby" and "room=" in u:
                        probs.append(f"{start} -> Lobby: {u}")
                    carried = "at=2026-12-20T" in u.replace("%3A", ":")
                    if not carried:
                        probs.append(f"{start} -> {label}: time not carried ({u})")
            # the time arrives: preview.html and lobby read it
            pg.goto(f"{base}/lobby-preview.html?at={AT}&thumbs=off&mock=1")
            pg.wait_for_selector(".snav a")
            pg.click(".snav a:text-is('Courtyard TV')")
            pg.wait_for_load_state("load")
            v = pg.evaluate("document.getElementById('when').value")
            if v != AT:
                probs.append(f"preview.html did not take ?at=: {v}")
            pg.goto(f"{base}/street-preview.html?at={AT}&thumbs=off")
            pg.wait_for_selector("#out .slide")
            if pg.evaluate("document.getElementById('when').value") != AT[:10]:
                probs.append("street-preview did not take the date from ?at=")
            report("switcher-navigates", probs, "all links from all three pages, time carried")

            # lobby <-> rooms in place, without a reload
            pg.goto(f"{base}/lobby-preview.html?mock=1&thumbs=off&at={NOON}")
            wait_cards(pg)
            pg.evaluate("window.__noReload = 1")
            probs = []
            for label, room in (("Conference room", "conference"), ("Coworking", "coworking"), ("Leasing office", "leasing"), ("Lobby", "")):
                pg.click(f".snav a:text-is('{label}')")
                pg.wait_for_function(f"window.__lobbyPreview.room() === '{room}'", timeout=20000)
                wait_cards(pg)
                st = pg.evaluate("""() => ({flag: window.__noReload, url: location.search, active: [...document.querySelectorAll('.snav a.active')].map(a => a.textContent),
                                           sub: document.getElementById('sub').textContent, mode: window.__lobbyPreview.inventory().mode})""")
                if st["flag"] != 1:
                    probs.append(f"{label}: page reloaded")
                if st["active"] != [label]:
                    probs.append(f"{label}: marked {st['active']}")
                if (room and f"room={room}" not in st["url"]) or (not room and "room=" in st["url"]):
                    probs.append(f"{label}: address {st['url']}")
                if st["mode"] != (room or "lobby"):
                    probs.append(f"{label}: inventory mode {st['mode']}")
            report("switcher-lobby-rooms-in-place", probs, "Conference, Coworking, Leasing, Lobby")
            pg.context.close()

            # ---------------- street ----------------
            html = open(os.path.join(ROOT, "street.html"), encoding="utf-8").read()
            rot = json.loads(re.search(r"var ROTATION = (\[.*?\]);", html).group(1))
            built = re.search(r"var BUILT = '(\d{4}-\d{2}-\d{2})'", html).group(1)

            def py_pass(d):
                lst = [r for r in rot if not r.get("until") or (d >= built and d <= r["until"])]
                return [r["f"] for i, r in enumerate(lst) if i == 0 or r["f"] != lst[i - 1]["f"]]
            pg = new_page("desktop")
            pg.goto(f"{base}/street-preview.html?thumbs=off")
            wait_cards(pg)
            probs = []
            for d in (TODAY, "2026-12-31", "2027-01-01", "2027-01-05", "2026-11-01"):
                got = [x["f"] for x in pg.evaluate(f"window.__streetPreview.pass('{d}').list")]
                if got != py_pass(d):
                    probs.append(f"{d}: page {got} != rule {py_pass(d)}")
            jan = [x["f"] for x in pg.evaluate("window.__streetPreview.pass('2027-01-05').list")]
            if "Promo" in jan:
                probs.append("Promo still in on 2027-01-05")
            if any(jan[i] == jan[i + 1] for i in range(len(jan) - 1)):
                probs.append(f"a slide twice in a row on 2027-01-05: {jan}")
            skipped = pg.evaluate("window.__streetPreview.pass('2027-01-05').skipped")
            cards_today = pg.evaluate("[...document.querySelectorAll('#out .slide')].map(c => c.getAttribute('data-slide'))")
            if cards_today != py_pass(TODAY):
                probs.append(f"cards today {cards_today}")
            report("street-pass-rule", probs, f"Jan 5: {len(jan)} slides {jan}; skipped {[s['f'] + ': ' + s['why'] for s in skipped]}")
            # the page in January lists the skipped entries
            pg.fill("#when", "2027-01-05")
            pg.dispatch_event("#when", "change")
            pg.wait_for_timeout(800)
            items = pg.evaluate("[...document.querySelectorAll('.hidden-list li')].map(l => l.textContent)")
            ok = len(items) == len(skipped) and any("Promo" in x and "Dec 31" in x for x in items)
            report("street-january-skipped-list", [] if ok else [f"list {items}"], " | ".join(items))
            # lightbox
            pg.fill("#when", TODAY)
            pg.dispatch_event("#when", "change")
            wait_cards(pg)
            pg.click("#out .slide >> nth=3")
            pg.wait_for_timeout(2500)
            st = pg.evaluate("[document.getElementById('lb').classList.contains('open'), (document.querySelector('#lb iframe')||{}).src || '', document.querySelector('#lb .lb-open').href]")
            pg.screenshot(path=os.path.join(a.out, "street-lightbox-desktop.png"))
            probs = [] if st[0] and "still=1" not in st[1] and "slide=" in st[1] and st[1] == st[2] else [f"lightbox {st}"]
            pg.keyboard.press("Escape")
            pg.wait_for_timeout(300)
            if pg.evaluate("document.getElementById('lb').classList.contains('open')"):
                probs.append("Esc did not close")
            report("street-lightbox", probs, st[1].split("/")[-1])
            pg.context.close()

            if not a.skip_street_play:
                # what street.html itself plays, read from its page (3 s per slide)
                pg = new_page("desktop")
                pg.goto(f"{base}/street.html?fit=contain&date={TODAY}&secs=3")
                names = [r["f"] for r in rot]
                ident = """(names) => { const s = document.getElementById('stage'); if (!s || !s.firstElementChild) return null;
                    const h = s.innerHTML; for (const n of names) { const t = document.getElementById('t-' + n); if (t && t.innerHTML === h) return n; } return '?'; }"""
                seq, last, t0 = [], None, time.time()
                want = py_pass(TODAY)
                while len(seq) < len(want) and time.time() - t0 < len(want) * 3 + 20:
                    n = pg.evaluate(ident, sorted(set(names)))
                    if n and n != last:
                        seq.append(n)
                        last = n
                    pg.wait_for_timeout(250)
                report("street-pass-equals-sign", [] if seq == want else [f"sign played {seq}, page says {want}"], f"{len(seq)} slides read off street.html")
                pg.context.close()

            # ---------------- courtyard preview still works ----------------
            pg = new_page("desktop")
            pg.goto(f"{base}/preview.html")
            pg.wait_for_function("document.querySelectorAll('.sign img.art').length > 0", timeout=30000)
            n = pg.evaluate("document.querySelectorAll('.sign').length")
            pg.click(".sign img.art >> nth=0")
            pg.wait_for_timeout(1200)
            opened = pg.evaluate("document.getElementById('lb').classList.contains('open') && !!document.querySelector('#lb img.lb-main').getAttribute('src')")
            pg.screenshot(path=os.path.join(a.out, "courtyard-lightbox-desktop.png"))
            pg.keyboard.press("Escape")
            report("courtyard-preview-intact", [] if n and opened else [f"signs {n}, lightbox {opened}"], f"{n} sign cards, lightbox opens")
            pg.context.close()

            # lobby lightbox screenshot (phone)
            pg = new_page("phone")
            pg.goto(f"{base}/lobby-preview.html?mock=1&thumbs=_thumbs/&at={NOON}")
            wait_cards(pg)
            pg.click("#out .slide >> nth=2")
            pg.wait_for_timeout(3000)
            pg.screenshot(path=os.path.join(a.out, "lobby-lightbox-phone.png"))
            pg.context.close()
            pg = new_page("phone")
            pg.goto(f"{base}/street-preview.html?thumbs=_thumbs/")
            wait_cards(pg)
            pg.wait_for_timeout(1500)
            pg.evaluate("scrollTo(0, 700)")
            pg.wait_for_timeout(1200)
            pg.screenshot(path=os.path.join(a.out, "street-phone-scrolled.png"))
            pg.context.close()

            report("console", errs, f"{len(errs)} errors")
            br.close()
    finally:
        if srv:
            srv.terminate()
    print()
    print("RESULT:", "PASS" if not fails else f"FAIL ({len(fails)}): " + ", ".join(fails))
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
