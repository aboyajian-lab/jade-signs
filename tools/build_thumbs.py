#!/usr/bin/env python3
"""Render a picture of every preview thumbnail (lobby, the three room screens, the street sign).

The preview pages (lobby-preview.html, street-preview.html) show these pictures instead of
loading dozens of live pages, which is what made them glitch on a phone. Run hourly by
.github/workflows/preview-thumbs.yml, which publishes the output folder to the
`preview-thumbs` branch. View-only: nothing here changes what a screen shows.

Lobby and rooms: the list of slides comes from lobby-preview.html itself (tab=all and the loop
tab, thumbs=off), so the keys can never differ from the page's. Each slide is rendered from the
card's own thumbnail address at 1280x720 and saved as a 640x360 JPEG.
Street sign: the slide names come from `var ROTATION = [...]` in street.html; each slide that
plays on that date is rendered at 1152x768 and saved as 576x384.

Output (--out, default _thumbs/): manifest.json + lobby/<room>/<key>.jpg + street/<Name>.jpg
  {"v":1, "built": ISO UTC, "at": venue wall time, "date": YYYY-MM-DD, "commit": sha,
   "lobby": {"lobby"|"conference"|...: {key: path}}, "street": {Name: path}}

Fails (exit 1, nothing written) when a screen yields no slides, more than 10% of slides fail,
a picture is blank, or ROTATION cannot be read. A slide that fails alone is left out of the
manifest; the page then shows a live view for it.

Usage: python3 tools/build_thumbs.py [--out _thumbs] [--at 2026-12-11T12:00] [--base URL]
                                     [--workers 4] [--mock]   (--mock: fixture weather, local QA only)
"""
import argparse, functools, http.server, io, json, os, queue, re, shutil, socketserver, subprocess, sys, tempfile, threading, time
from datetime import datetime, timezone
from urllib.parse import urljoin
from zoneinfo import ZoneInfo

from PIL import Image, ImageStat
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TZ = ZoneInfo("America/New_York")
ROOMS = ["", "conference", "coworking", "leasing"]
SLIDE_CAP_MS = 20000          # hard cap per slide
FAIL_SHARE = 0.10


def log(*a):
    print(*a, flush=True)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def start_server():
    handler = functools.partial(QuietHandler, directory=ROOT)
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}/"


def safe_name(key):
    return re.sub(r"[^A-Za-z0-9_-]", "_", key.replace(":", "_p"))


def blank(img):
    """near-uniform picture (e.g. all black): the spread of brightness is tiny"""
    g = img.convert("L")
    hist = g.histogram()
    n = sum(hist)
    lo_cut, hi_cut, acc, lo, hi = n * 0.002, n * 0.998, 0, None, None
    for v, c in enumerate(hist):
        acc += c
        if lo is None and acc >= lo_cut:
            lo = v
        if hi is None and acc >= hi_cut:
            hi = v
    return (hi - lo) < 10, (lo, hi, round(ImageStat.Stat(g).mean[0], 1))


def save_jpeg(png_bytes, path, size):
    img = Image.open(io.BytesIO(png_bytes)).convert("RGB").resize(size, Image.LANCZOS)
    is_blank, info = blank(img)
    if is_blank:
        return f"blank picture {info}"
    img.save(path, "JPEG", quality=72, optimize=True, progressive=True)
    return None


# ---- what to render ------------------------------------------------------------------------
def lobby_cards(browser, base, at, room, mock):
    """{key: absolute url} for one screen, read from the preview page's own cards"""
    out = {}
    page = browser.new_page(viewport={"width": 900, "height": 300})
    try:
        for tab in ("all", "loop"):
            q = f"tab={tab}&at={at}&thumbs=off" + (f"&room={room}" if room else "") + ("&mock=1" if mock else "")
            page.goto(urljoin(base, "lobby-preview.html?" + q), wait_until="load")
            page.wait_for_function(f"""() => window.__lobbyPreview && window.__lobbyPreview.view() === '{tab}' &&
                                    window.__lobbyPreview.room() === '{room}' && document.querySelectorAll('#out .slide').length > 0""", timeout=60000)
            page.wait_for_timeout(300)
            cards = page.evaluate("[...document.querySelectorAll('#out .slide')].map(c => [c.getAttribute('data-slide'), c.__url])")
            for key, url in cards:
                if key and url:
                    out.setdefault(key, urljoin(base, url))
    finally:
        page.close()
    return out


def street_slides(date):
    html = open(os.path.join(ROOT, "street.html"), encoding="utf-8").read()
    m = re.search(r"var ROTATION = (\[.*?\]);", html)
    if not m:
        raise SystemExit("FAIL: cannot find `var ROTATION = [...]` in street.html")
    try:
        rot = json.loads(m.group(1))
        assert isinstance(rot, list) and rot and all(isinstance(r, dict) and isinstance(r.get("f"), str) for r in rot)
    except Exception as e:
        raise SystemExit(f"FAIL: cannot read ROTATION in street.html ({e})")
    b = re.search(r"var BUILT = '(\d{4}-\d{2}-\d{2})'", html)
    built = b.group(1) if b else "0000-00-00"
    names = []
    for r in rot:   # the sign's own rule: a dated entry only while date <= until (and the clock is set)
        if r.get("until") and not (date >= built and date <= r["until"]):
            continue
        if not re.fullmatch(r"[A-Za-z0-9_-]+", r["f"]):
            raise SystemExit(f"FAIL: unexpected slide name {r['f']!r} in ROTATION")
        if r["f"] not in names:
            names.append(r["f"])
    return names


# ---- rendering ------------------------------------------------------------------------------
LOBBY_READY = """(want) => {
  const L = window.__lobby, b = document.body;
  if (!L || !L.current || !b || b.getAttribute('data-booted') !== '1') return false;
  if (want === 'rest') { const r = document.getElementById('rest'); return !!(r && !r.hidden); }
  return L.current() === want;
}"""
STREET_READY = """() => { const s = document.getElementById('stage'); return !!(s && s.firstElementChild); }"""
SETTLED = """async () => {
  if (document.fonts) await document.fonts.ready;
  const imgs = [...document.images].filter(i => i.getBoundingClientRect().width > 0);
  await Promise.all(imgs.map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
  // CSS background pictures: wait until each has loaded
  const urls = new Set();
  document.querySelectorAll('body *').forEach(el => {
    const bg = getComputedStyle(el).backgroundImage;
    (bg.match(/url\\("?([^")]+)"?\\)/g) || []).forEach(u => urls.add(u.replace(/^url\\("?|"?\\)$/g, '')));
  });
  await Promise.all([...urls].map(u => new Promise(r => { const im = new Image(); im.onload = im.onerror = r; im.src = u; if (im.complete) r(); })));
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  return true;
}"""


def render_job(page, job):
    t0 = time.time()
    page.goto(job["url"], wait_until="load", timeout=SLIDE_CAP_MS)
    left = max(1000, SLIDE_CAP_MS - int((time.time() - t0) * 1000))
    if job["kind"] == "lobby":
        page.wait_for_function(LOBBY_READY, arg=job["slide"], timeout=left)
    else:
        page.wait_for_function(STREET_READY, timeout=left)
    left = max(1000, SLIDE_CAP_MS - int((time.time() - t0) * 1000))
    page.evaluate(f"() => Promise.race([({SETTLED})(), new Promise(r => setTimeout(r, {left}))])")
    page.wait_for_timeout(250)
    return save_jpeg(page.screenshot(type="png"), job["path"], job["size"])


def worker(jobs, results, lock):
    with sync_playwright() as p:
        br = p.chromium.launch()
        pages = {}
        try:
            while True:
                try:
                    job = jobs.get_nowait()
                except queue.Empty:
                    return
                vp = job["viewport"]
                if vp not in pages:
                    pages[vp] = br.new_page(viewport={"width": vp[0], "height": vp[1]})
                err = None
                try:
                    err = render_job(pages[vp], job)
                except Exception as e:
                    err = str(e).splitlines()[0][:160]
                    try:   # a page stuck on a bad slide must not hold up the next one
                        pages[vp].close()
                    except Exception:
                        pass
                    pages.pop(vp, None)
                with lock:
                    results.append((job, err))
                    log(("ok   " if not err else "FAIL ") + job["label"] + ("" if not err else "  " + err))
        finally:
            br.close()


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--out", default=os.path.join(ROOT, "_thumbs"))
    ap.add_argument("--at", help="venue wall time YYYY-MM-DDTHH:MM (default: now in America/New_York)")
    ap.add_argument("--base", help="site to render (default: a local server for this repo)")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--mock", action="store_true", help="fixture weather (local QA only; never for the published pictures)")
    a = ap.parse_args()

    at = a.at or datetime.now(TZ).strftime("%Y-%m-%dT%H:%M")
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}", at):
        raise SystemExit("FAIL: --at must look like 2026-12-11T12:00")
    date = at[:10]
    srv = None
    base = a.base
    if not base:
        srv, base = start_server()
    base = base.rstrip("/") + "/"
    out = os.path.abspath(a.out)
    tmp = tempfile.mkdtemp(prefix="jade-thumbs-")
    log(f"Rendering preview pictures for {at} (venue time) from {base}")

    try:
        jobs, manifest_lobby, manifest_street, problems = [], {}, {}, []
        with sync_playwright() as p:
            br = p.chromium.launch()
            try:
                for room in ROOMS:
                    rname = room or "lobby"
                    cards = lobby_cards(br, base, at, room, a.mock)
                    log(f"{rname}: {len(cards)} slides")
                    if not cards:
                        problems.append(f"{rname}: no slides")
                    manifest_lobby[rname] = {}
                    os.makedirs(os.path.join(tmp, "lobby", rname), exist_ok=True)
                    used = set()
                    for key, url in cards.items():
                        fn = safe_name(key)
                        if fn in used:
                            raise SystemExit(f"FAIL: two slides map to the file name {fn}")
                        used.add(fn)
                        rel = f"lobby/{rname}/{fn}.jpg"
                        jobs.append({"kind": "lobby", "label": f"{rname} {key}", "url": url, "slide": key.split(":")[0],
                                     "path": os.path.join(tmp, rel), "rel": rel, "screen": rname, "key": key,
                                     "viewport": (1280, 720), "size": (640, 360)})
            finally:
                br.close()
        names = street_slides(date)
        log(f"street: {len(names)} slides")
        if not names:
            problems.append("street: no slides")
        os.makedirs(os.path.join(tmp, "street"), exist_ok=True)
        for n in names:
            rel = f"street/{n}.jpg"
            jobs.append({"kind": "street", "label": f"street {n}", "slide": n, "screen": "street", "key": n, "rel": rel,
                         "url": urljoin(base, f"street.html?slide={n}&still=1&fit=contain&date={date}"),
                         "path": os.path.join(tmp, rel), "viewport": (1152, 768), "size": (576, 384)})
        if problems:
            raise SystemExit("FAIL: " + "; ".join(problems))

        q, results, lock = queue.Queue(), [], threading.Lock()
        for j in jobs:
            q.put(j)
        threads = [threading.Thread(target=worker, args=(q, results, lock)) for _ in range(max(1, min(a.workers, 8)))]
        t0 = time.time()
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        failed = [(j, e) for j, e in results if e]
        blanks = [(j, e) for j, e in failed if e.startswith("blank")]
        log(f"Rendered {len(results) - len(failed)} of {len(jobs)} in {time.time() - t0:.0f} s; {len(failed)} failed")
        if len(results) != len(jobs):
            raise SystemExit(f"FAIL: only {len(results)} of {len(jobs)} slides were attempted")
        if blanks:
            raise SystemExit("FAIL: blank pictures: " + ", ".join(j["label"] for j, _ in blanks))
        if len(failed) > FAIL_SHARE * len(jobs):
            raise SystemExit(f"FAIL: {len(failed)} of {len(jobs)} slides failed (more than 10%)")
        for j, e in results:
            if e:
                continue
            if j["kind"] == "lobby":
                manifest_lobby[j["screen"]][j["key"]] = j["rel"]
            else:
                manifest_street[j["key"]] = j["rel"]
        for screen, d in list(manifest_lobby.items()) + [("street", manifest_street)]:
            if not d:
                raise SystemExit(f"FAIL: {screen}: no pictures")
        commit = os.environ.get("GITHUB_SHA", "")
        if not commit:
            try:
                commit = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True, timeout=10).stdout.strip()
            except Exception:
                commit = ""
        manifest = {"v": 1, "built": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "at": at, "date": date,
                    "commit": commit, "lobby": {k: dict(sorted(v.items())) for k, v in manifest_lobby.items()},
                    "street": manifest_street}
        with open(os.path.join(tmp, "manifest.json"), "w", encoding="utf-8") as f:
            json.dump(manifest, f, indent=1)
            f.write("\n")
        # replace the output folder only now, and only one this script made (or an empty one)
        if os.path.exists(out):
            if os.listdir(out) and not os.path.exists(os.path.join(out, "manifest.json")):
                raise SystemExit(f"FAIL: {out} exists and is not a thumbnails folder; not replacing it")
            shutil.rmtree(out)
        shutil.move(tmp, out)
        tmp = None
        n = sum(len(v) for v in manifest_lobby.values()) + len(manifest_street)
        log(f"Wrote {n} pictures and manifest.json to {out}")
        return 0
    finally:
        if tmp and os.path.exists(tmp):
            shutil.rmtree(tmp, ignore_errors=True)
        if srv:
            srv.shutdown()


if __name__ == "__main__":
    sys.exit(main())
