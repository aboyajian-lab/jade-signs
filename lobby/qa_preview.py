#!/usr/bin/env python3
"""QA for lobby-preview.html (the lobby screen's preview page).

Checks: the page loads with no console errors (its own or its thumbnails'); the Loop tab lists
exactly the slides window.__lobbyInventory returns, in order; the All slides tab lists every slide
and page (paged slides expanded by the measured page counts); lazy loading keeps the number of live
thumbnail iframes bounded while scrolling the whole page; a thumbnail is silent (no music player,
no <video>, no service worker); the lightbox opens a live view and closes on Esc and on a click;
picking a room changes the loop; moving the date to 2027-02-01 drops the seasonal and event
slides. Screenshots at 1440x900.

Usage (from the repo root): python3 lobby/qa_preview.py [--base http://localhost:8111] [--out DIR]
"""
import argparse, os, subprocess, sys, time

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
AT = "2026-12-10T19:00"
SEASONAL_EVENT = {"greeting", "tonight", "week", "christmas", "games", "bigscreen", "community"}


def port_open(port):
    import socket
    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", port)) == 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:8111")
    ap.add_argument("--out", default="/home/claude/work/out/lobby-v6-shots")
    a = ap.parse_args()
    base = a.base.rstrip("/")
    os.makedirs(a.out, exist_ok=True)
    port = int(base.rsplit(":", 1)[1])
    srv = None
    if not port_open(port):
        srv = subprocess.Popen([sys.executable, "-m", "http.server", str(port)], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(1)
    fails = []

    def report(label, probs, info=""):
        print(f'{"PASS" if not probs else "FAIL"}  {label:<34} {info}')
        for p in probs[:12]:
            print("      - " + p)
        if probs:
            fails.append(label)

    try:
        with sync_playwright() as p:
            br = p.chromium.launch()
            ctx = br.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            errs = []
            page.on("console", lambda m: errs.append(f"console {m.type}: {m.text}") if m.type == "error" else None)
            page.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
            # mock=1: fixture weather (this sandbox cannot reach the forecast service); thumbs=off: live views
            # (the picture mode and the other preview pages are checked by tools/qa_all_previews.py)
            page.goto(f"{base}/lobby-preview.html?mock=1&thumbs=off&at={AT}", wait_until="load")

            def wait_cards():
                page.wait_for_function("document.querySelectorAll('#out .slide').length > 0", timeout=40000)
                page.wait_for_timeout(1500)

            # 1. Loop tab = inventory loop, in order
            wait_cards()
            inv = page.evaluate("window.__lobbyPreview.inventory()")
            counts = page.evaluate("window.__lobbyPreview.counts()")
            cards = page.evaluate("[...document.querySelectorAll('#out .slide')].map(c => c.getAttribute('data-slide'))")
            labels = page.evaluate("[...document.querySelectorAll('#out .slide .ti')].map(c => c.textContent)")
            want = [x["slide"] for x in inv["loop"]]
            got = [c.split(":")[0] for c in cards]
            probs = []
            if got != want:
                probs.append(f"loop cards {got} != inventory {want}")
            if not all(labels):
                probs.append("a card without a label")
            for k, n in counts.items():
                if not n or n < 1:
                    probs.append(f"page count for {k} not measured")
            hidden = page.evaluate("[...document.querySelectorAll('.hidden-list li')].map(l => l.textContent)")
            if len(hidden) != len(inv["hidden"]):
                probs.append(f"{len(hidden)} hidden notes for {len(inv['hidden'])} hidden steps")
            report("preview-loop-matches-inventory", probs, f"{len(cards)} slides; pages {counts}; hidden: {hidden}")
            page.screenshot(path=os.path.join(a.out, "preview-loop-top.png"))
            print("      labels: " + " | ".join(labels))

            # 2. a thumbnail is silent and still
            page.wait_for_function("document.querySelectorAll('.thumb iframe').length > 0", timeout=20000)
            page.wait_for_timeout(3500)
            fr = [f for f in page.frames if "lobby.html" in f.url]
            probs = []
            if not fr:
                probs.append("no thumbnail frame loaded")
            for f in fr[:6]:
                try:
                    st = f.evaluate("""async () => ({ yt: !!window.YT || !!document.querySelector('script[src*="youtube"]'), v: document.querySelectorAll('video:not(#cast-video)').length,
                                      sw: navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : 0,
                                      still: document.body.classList.contains('still'), slide: document.body.getAttribute('data-slide') })""")
                except Exception as e:  # frame navigated away
                    continue
                if st["yt"] or st["v"] or st["sw"] or not st["still"]:
                    probs.append(f"thumbnail not silent/still: {f.url} {st}")
            report("preview-thumbnails-silent", probs, f"{len(fr)} thumbnail frames live")

            # 3. lazy loading stays bounded while scrolling the whole page (Loop, then All)
            def scroll_through():
                peak, h = 0, page.evaluate("document.body.scrollHeight")
                # live views: at most the cap, plus the few still drawing
                y = 0
                while y < h:
                    page.evaluate(f"window.scrollTo(0, {y})")
                    page.wait_for_timeout(350)
                    peak = max(peak, page.evaluate("document.querySelectorAll('.thumb iframe').length"))
                    y += 450
                    h = page.evaluate("document.body.scrollHeight")
                page.wait_for_timeout(1200)
                return peak, page.evaluate("document.querySelectorAll('.thumb iframe').length")
            peak, end = scroll_through()
            mx = page.evaluate("window.__lobbyPreview.maxLive + window.__lobbyPreview.live().maxLoading")
            report("preview-lazy-loop", [] if peak <= mx else [f"{peak} live iframes (max {mx})"], f"peak {peak}, at the bottom {end}, of {len(cards)} cards")
            page.evaluate("window.scrollTo(0, 0)")

            # 4. All slides tab
            page.click("#tabAll")
            wait_cards()
            inv_all = page.evaluate("window.__lobbyPreview.inventory()")
            counts = page.evaluate("window.__lobbyPreview.counts()")
            n_all = page.evaluate("document.querySelectorAll('#out .slide').length")
            expect = sum((counts.get(x["slide"], 1) if x["paged"] else 1) for x in inv_all["all"])
            groups = page.evaluate("[...document.querySelectorAll('#out h2')].map(h => h.textContent)")
            probs = []
            if n_all != expect:
                probs.append(f"{n_all} cards, expected {expect}")
            if not any("Overnight screen" in g for g in groups):
                probs.append("no Overnight screen group")
            outs = page.evaluate("[...document.querySelectorAll('#out .slide')].filter(c => c.textContent.includes('NOT IN THIS LOOP')).map(c => c.getAttribute('data-slide'))")
            report("preview-all-slides", probs, f"{n_all} cards; groups: " + ", ".join(groups[1:]) + f"; not in this loop: {outs}")
            page.screenshot(path=os.path.join(a.out, "preview-all-slides.png"))
            peak, end = scroll_through()
            report("preview-lazy-all", [] if peak <= mx else [f"{peak} live iframes (max {mx})"], f"peak {peak}, at the bottom {end}, of {n_all} cards")
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(800)

            # 5. lightbox
            page.click("#tabLoop")
            wait_cards()
            page.click("#out .slide >> nth=1")
            page.wait_for_timeout(3500)
            st = page.evaluate("[document.getElementById('lb').classList.contains('open'), (document.querySelector('#lb iframe')||{}).src || '', document.querySelector('#lb .lb-open').href]")
            probs = []
            if not st[0] or "still=1" in st[1] or "lobby.html?slide=" not in st[1]:
                probs.append(f"lightbox not a live view: {st}")
            if st[2] != st[1]:
                probs.append("open full screen link differs from the live view")
            page.screenshot(path=os.path.join(a.out, "preview-lightbox.png"))
            page.keyboard.press("Escape")
            page.wait_for_timeout(300)
            if page.evaluate("document.getElementById('lb').classList.contains('open') || !!document.querySelector('#lb iframe')"):
                probs.append("Esc did not close the lightbox")
            page.click("#out .slide >> nth=0")
            page.wait_for_timeout(800)
            page.mouse.click(10, 10)
            page.wait_for_timeout(300)
            if page.evaluate("document.getElementById('lb').classList.contains('open')"):
                probs.append("a click outside did not close the lightbox")
            report("preview-lightbox", probs, st[1].split("/")[-1])

            # 6. a room
            page.click('.snav a[data-screen="conference"]')
            wait_cards()
            inv_c = page.evaluate("window.__lobbyPreview.inventory()")
            got = [c.split(":")[0] for c in page.evaluate("[...document.querySelectorAll('#out .slide')].map(c => c.getAttribute('data-slide'))")]
            probs = []
            if inv_c["mode"] != "conference":
                probs.append(f"mode {inv_c['mode']}")
            if got != [x["slide"] for x in inv_c["loop"]]:
                probs.append("conference cards differ from the inventory")
            play = page.evaluate("document.querySelector('.play').getAttribute('href')")
            if "room=conference" not in play or f"at={AT.replace(':', '%3A')}" not in play:
                probs.append(f"play link {play}")
            page.wait_for_timeout(2500)
            page.screenshot(path=os.path.join(a.out, "preview-room-conference.png"))
            report("preview-room", probs, f"{len(got)} slides; play {play}")

            # 7. February: no season, no events
            page.click('.snav a[data-screen="lobby"]')
            wait_cards()
            page.fill("#when", "2027-02-01T12:00")
            page.dispatch_event("#when", "change")
            page.wait_for_function("window.__lobbyPreview.inventory().at === '2027-02-01T12:00'", timeout=20000)
            wait_cards()
            inv_f = page.evaluate("window.__lobbyPreview.inventory()")
            kinds = {x["kind"] for x in inv_f["loop"]}
            got = [c.split(":")[0] for c in page.evaluate("[...document.querySelectorAll('#out .slide')].map(c => c.getAttribute('data-slide'))")]
            probs = []
            if kinds & SEASONAL_EVENT:
                probs.append(f"seasonal/event slides still in February: {sorted(kinds & SEASONAL_EVENT)}")
            if any(g in SEASONAL_EVENT for g in got):
                probs.append(f"cards still show {got}")
            if "offer" in kinds:
                probs.append("offer still in the loop after its end date")
            report("preview-february", probs, f"{len(got)} slides; hidden: {[h['kind'] for h in inv_f['hidden']]}")

            # 8. reset to now
            page.click("#nowbtn")
            page.wait_for_timeout(500)
            v = page.evaluate("document.getElementById('when').value")
            report("preview-reset-to-now", [] if v and v != "2027-02-01T12:00" else [f"value {v}"], v)

            report("preview-console", errs, f"{len(errs)} errors")
            br.close()
    finally:
        if srv:
            srv.terminate()
    print()
    print("RESULT:", "PASS" if not fails else f"FAIL ({len(fails)}): " + ", ".join(fails))
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
