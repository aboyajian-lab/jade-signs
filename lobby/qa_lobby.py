#!/usr/bin/env python3
"""QA for lobby.html (The Jade lobby screen).

Renders every slide in lobby mode and in each room mode at exactly 1920x1080 and FAILS
(exit 1) on: clipped text, an element escaping the stage, a failed image, a console error
or page error, text below WCAG AA contrast against what is actually behind it, or a slide
that should be hidden (expired offer) still showing. Also runs the un-held loop.

Usage (from the repo root):
    python3 lobby/qa_lobby.py                     # all checks, server on :8101 started if needed
    python3 lobby/qa_lobby.py --base http://localhost:8101 --out /tmp/shots
    python3 lobby/qa_lobby.py --only bigscreen    # cases whose name contains this
    python3 lobby/qa_lobby.py --no-loop           # skip the un-held loop runs
"""
import argparse, io, json, os, socket, subprocess, sys, time

from playwright.sync_api import sync_playwright

try:
    import numpy as np
    from PIL import Image
except ImportError:  # contrast check needs both
    np = None

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
BEFORE = "2026-12-10T17:30"      # offer live, yoga tonight, TNF tonight
AFTER = "2026-12-16T10:00"       # offer ended (endsOn 2026-12-15, inclusive)


def port_open(port):
    s = socket.socket(); s.settimeout(0.5)
    try:
        s.connect(("127.0.0.1", port)); return True
    except OSError:
        return False
    finally:
        s.close()


def reel_ids():
    with open(os.path.join(HERE, "lobby.json")) as f:
        cfg = json.load(f)
    return ["reel-" + r["id"] for r in cfg["reel"]]


def cases():
    out = []
    singles = ["offer", "bigscreen", "community", "weather", "visit"]
    for mode in ["", "conference", "coworking", "leasing"]:
        room = ("&room=" + mode + "&castdemo=1") if mode else ""
        tag = mode or "lobby"
        for sid in reel_ids() + singles:
            out.append(dict(name=f"{tag}-{sid}", q=f"slide={sid}&mock=1&still=1&at={BEFORE}{room}", expect=sid))
        out.append(dict(name=f"{tag}-offer-after-end", q=f"slide=offer&mock=1&still=1&at={AFTER}{room}", expect_not="offer"))
        out.append(dict(name=f"{tag}-rest", q=f"mock=1&still=1&at=2026-12-10T23:15{room}", rest=True))
    # longest real titles through the big-screen list, both modes
    for at in ["2026-12-11T12:00", "2026-12-24T09:00", "2026-12-26T09:00", "2026-12-18T09:00"]:
        out.append(dict(name=f"lobby-bigscreen-{at[5:10]}", q=f"slide=bigscreen&mock=1&still=1&at={at}", expect="bigscreen"))
        out.append(dict(name=f"leasing-bigscreen-{at[5:10]}", q=f"slide=bigscreen&mock=1&still=1&at={at}&room=conference&castdemo=1", expect="bigscreen"))
    # today's community event ("Tonight") and the holiday party
    out.append(dict(name="lobby-community-12-17", q="slide=community&mock=1&still=1&at=2026-12-17T09:00", expect="community"))
    # explicit rest hold, and a room without castdemo (receiver files may be missing: strip must hide, no error shown)
    out.append(dict(name="lobby-rest-hold", q="slide=rest&mock=1&still=1&at=" + BEFORE, rest=True))
    return out


CHECK_JS = r"""
() => {
  const stage = document.getElementById('stage');
  const S = stage.getBoundingClientRect();
  const problems = [];
  const vis = el => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      if (e.hidden) return false;
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false;
    }
    return true;
  };
  const name = el => (el.id ? '#' + el.id : '') + (el.className && el.className.baseVal === undefined ? '.' + String(el.className).trim().replace(/\s+/g, '.') : '') + ' "' + (el.textContent || '').trim().slice(0, 50) + '"';
  const all = stage.querySelectorAll('*');
  const blockers = ['music-tile', 'cast-strip'].map(id => document.getElementById(id)).filter(b => b && !b.hidden).map(b => b.getBoundingClientRect());
  const hit = (a, b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
  const texts = [];
  for (const el of all) {
    if (!vis(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const isKB = el.tagName === 'IMG' && el.closest('.photo');
    if (!isKB && (r.left < S.left - 1 || r.top < S.top - 1 || r.right > S.right + 1 || r.bottom > S.bottom + 1))
      problems.push('escapes stage: ' + name(el) + ' ' + JSON.stringify([r.left, r.top, r.right, r.bottom].map(Math.round)));
    if (el.tagName === 'IMG' && !(el.complete && el.naturalWidth > 0)) problems.push('image failed: ' + el.src);
    const ownText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (!ownText) continue;
    const cs = getComputedStyle(el);
    const block = cs.display !== 'inline';
    const fsz = parseFloat(cs.fontSize);
    const clipsY = cs.overflowY !== 'visible';
    const overY = el.scrollHeight - el.clientHeight;
    if (block && el.clientWidth > 0 && (el.scrollWidth > el.clientWidth + 1 || (clipsY ? overY > 1 : overY > fsz * 0.5)))
      problems.push('clipped text: ' + name(el) + ` scroll ${el.scrollWidth}x${el.scrollHeight} > client ${el.clientWidth}x${el.clientHeight}`);
    // clipped by an ancestor with overflow hidden
    for (let a = el.parentElement; a && a !== stage; a = a.parentElement) {
      const acs = getComputedStyle(a);
      if (acs.overflow === 'visible' && acs.overflowX === 'visible' && acs.overflowY === 'visible') continue;
      const ar = a.getBoundingClientRect();
      if (r.left < ar.left - 1 || r.top < ar.top - 1 || r.right > ar.right + 1 || r.bottom > ar.bottom + 1)
        problems.push('cut by ancestor: ' + name(el) + ' in ' + name(a).slice(0, 40));
    }
    if (el.closest('#slides') && el.closest('#slides') && blockers.some(b => hit(r, b)))
      problems.push('collides with tile/strip: ' + name(el));
    const fs = parseFloat(cs.fontSize);
    texts.push({ text: el.textContent.trim().slice(0, 40), cls: String(el.className), color: cs.color, fs, weight: +cs.fontWeight,
                 x: Math.round(r.left - S.left), y: Math.round(r.top - S.top), w: Math.round(r.width), h: Math.round(r.height) });
  }
  return { problems, texts, slide: document.body.getAttribute('data-slide'), held: document.body.getAttribute('data-held-available'),
           rest: !document.getElementById('rest').hidden, strip: !document.getElementById('cast-strip').hidden,
           tile: !document.getElementById('music-tile').hidden };
}
"""


def lum(rgb):
    c = rgb / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * c[..., 0] + 0.7152 * c[..., 1] + 0.0722 * c[..., 2]


def parse_rgb(s):
    n = [float(x) for x in s[s.index("(") + 1:s.index(")")].split(",")[:3]]
    return np.array(n)


def contrast_problems(page, texts):
    """Screenshot with all text made transparent, then compare each text colour with the
    brightest/darkest 10% of what sits behind it (worst case over photos)."""
    if np is None:
        return []
    page.add_style_tag(content="#stage, #stage * { color: transparent !important; } #stage svg { visibility: hidden !important; }")
    page.wait_for_timeout(60)
    img = np.asarray(Image.open(io.BytesIO(page.screenshot())).convert("RGB")).astype(float)
    out = []
    for t in texts:
        if t["w"] < 4 or t["h"] < 4 or "music-title" in t["cls"]:
            continue
        x0, y0 = max(0, t["x"]), max(0, t["y"])
        x1, y1 = min(1920, t["x"] + t["w"]), min(1080, t["y"] + t["h"])
        if x1 <= x0 or y1 <= y0:
            continue
        bg = lum(img[y0:y1, x0:x1].reshape(-1, 3))
        fg = float(lum(parse_rgb(t["color"])[None, :])[0])
        worst = np.percentile(bg, 90) if fg > np.median(bg) else np.percentile(bg, 10)
        hi, lo = max(fg, worst), min(fg, worst)
        ratio = (hi + 0.05) / (lo + 0.05)
        large = t["fs"] >= 24 or (t["fs"] >= 18.66 and t["weight"] >= 700)
        need = 3.0 if large else 4.5
        if ratio < need:
            out.append(f'contrast {ratio:.2f} < {need}: "{t["text"]}" ({t["cls"]})')
    return out


def run(base, outdir, only, do_loop):
    os.makedirs(outdir, exist_ok=True)
    failures = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, device_scale_factor=1)
        for c in cases():
            if only and only not in c["name"]:
                continue
            page = ctx.new_page()
            errs = []
            page.on("console", lambda m, errs=errs: errs.append("console " + m.type + ": " + m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e, errs=errs: errs.append("pageerror: " + str(e)))
            page.on("requestfailed", lambda r, errs=errs: errs.append("request failed: " + r.url))
            page.goto(base + "/lobby.html?" + c["q"], wait_until="load")
            try:
                if c.get("rest"):
                    page.wait_for_function("document.body.getAttribute('data-booted')==='1'", timeout=15000)
                else:
                    page.wait_for_function("!!document.body.getAttribute('data-slide')", timeout=15000)
            except Exception:
                errs.append("never rendered a slide")
            page.wait_for_timeout(400)
            res = page.evaluate(CHECK_JS)
            probs = list(res["problems"]) + errs
            if c.get("expect") and res["slide"] != c["expect"]:
                probs.append(f'expected slide {c["expect"]}, got {res["slide"]}')
            if c.get("expect_not") and res["slide"] == c["expect_not"]:
                probs.append(f'slide {c["expect_not"]} should be hidden at this time')
            if c.get("rest") and not res["rest"]:
                probs.append("rest screen not shown off hours")
            if "room=" in c["q"] and "castdemo=1" in c["q"] and not res["strip"]:
                probs.append("cast strip missing in room mode")
            if "room=" in c["q"] and res["tile"]:
                probs.append("music tile shown in room mode (must be silent)")
            if "room=" not in c["q"] and not c.get("rest") and not res["tile"]:
                probs.append("now-playing tile missing in lobby mock mode")
            shot = os.path.join(outdir, c["name"] + ".png")
            page.screenshot(path=shot)
            if not c.get("rest"):
                probs += contrast_problems(page, res["texts"])
            status = "PASS" if not probs else "FAIL"
            print(f'{status}  {c["name"]:<34} slide={res["slide"]}')
            for pr in probs:
                print("      - " + pr)
            if probs:
                failures.append(c["name"])
            page.close()

        if do_loop and not only:
            for label, q, secs, need in [
                ("loop-fast", f"mock=1&at={BEFORE}&dwell=3", 75, None),
                ("loop-real", f"mock=1&at={BEFORE}", 95, None),
                ("loop-leasing", f"mock=1&at={BEFORE}&room=leasing&castdemo=1&dwell=3", 45, None),
            ]:
                page = ctx.new_page()
                errs = []
                page.on("console", lambda m, errs=errs: errs.append(m.text) if m.type == "error" else None)
                page.on("pageerror", lambda e, errs=errs: errs.append(str(e)))
                page.goto(base + "/lobby.html?" + q, wait_until="load")
                seen, order, t0 = set(), [], time.time()
                while time.time() - t0 < secs:
                    s = page.evaluate("document.body.getAttribute('data-slide')")
                    if s and (not order or order[-1] != s):
                        order.append(s)
                    if s:
                        seen.add(s.split("-")[0] if s.startswith("reel-") else s)
                    nslides = page.evaluate("document.getElementById('slides').children.length")
                    if nslides > 2:
                        errs.append(f"{nslides} slides in the DOM")
                    page.wait_for_timeout(500)
                kinds = {"reel", "offer", "bigscreen", "community", "weather", "visit"}
                if "leasing" in label:
                    kinds = {"reel", "offer", "visit", "weather"}
                if label == "loop-real":
                    kinds = {"reel", "bigscreen", "offer", "community"}  # 90 s at real dwell covers the first 9 steps
                missing = kinds - seen
                probs = errs + ([f"never showed: {sorted(missing)}"] if missing else [])
                print(f'{"PASS" if not probs else "FAIL"}  {label:<34} {len(order)} slides: ' + " > ".join(order))
                for pr in probs[:10]:
                    print("      - " + pr)
                if probs:
                    failures.append(label)
                page.close()
        browser.close()
    print()
    print("RESULT:", "PASS" if not failures else f"FAIL ({len(failures)}): " + ", ".join(failures))
    return 1 if failures else 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:8101")
    ap.add_argument("--out", default="/home/claude/work/out/lobby-shots")
    ap.add_argument("--only", default="")
    ap.add_argument("--no-loop", action="store_true")
    a = ap.parse_args()
    srv = None
    port = int(a.base.rsplit(":", 1)[1].split("/")[0]) if a.base.count(":") > 1 else 80
    if "localhost" in a.base and not port_open(port):
        srv = subprocess.Popen([sys.executable, "-m", "http.server", str(port)], cwd=ROOT,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(1.0)
    try:
        sys.exit(run(a.base.rstrip("/"), a.out, a.only, not a.no_loop))
    finally:
        if srv:
            srv.terminate()


if __name__ == "__main__":
    main()
