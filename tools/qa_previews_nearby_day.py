import json, time, sys
from playwright.sync_api import sync_playwright
B="http://localhost:8111/"; fails=0
def rep(name, ok, info=""):
    global fails; print(("PASS  " if ok else "FAIL  ")+name.ljust(40)+str(info)); fails += 0 if ok else 1
STATE = """() => { const by = {}; document.querySelectorAll('.slide').forEach(c => { const g = (c.querySelector('.badge:not(.step):not(.out)')||{}).textContent || '?'; const k = c.getAttribute('data-thumb'); by[g] = by[g] || {pic:0, live:0}; by[g][k === 'pic' ? 'pic' : 'live']++; });
  const P = (window.__lobbyPreview || window.__streetPreview); return {by, note: (document.getElementById('picnote')||{}).textContent, pics: P && P.pictures ? P.pictures() : null, frames: document.querySelectorAll('.thumb iframe').length}; }"""
with sync_playwright() as p:
    b = p.chromium.launch()
    for dev in ("phone", "desktop"):
        ctx = b.new_context(**(p.devices["iPhone 13"] if dev == "phone" else {"viewport": {"width": 1366, "height": 768}}))
        pg = ctx.new_page(); errs = []
        pg.on("console", lambda m: errs.append(m.text[:100]) if m.type == "error" else None)
        # next day: undated slides are pictures, dated ones live
        pg.goto(B + "lobby-preview.html?thumbs=_thumbs/&mock=1&tab=all&at=2026-12-12T12:00"); pg.wait_for_selector(".slide", timeout=60000); time.sleep(3)
        s = pg.evaluate(STATE); dated = {"GREETING","EVENTS","WEATHER","OVERNIGHT SCREEN"}
        bad = [g for g,v in s["by"].items() if (g in dated and v["pic"]) or (g not in dated and v["live"])]
        npic = sum(v["pic"] for v in s["by"].values()); nlive = sum(v["live"] for v in s["by"].values())
        rep(f"{dev} lobby next day: split", not bad and npic > 20 and 0 < nlive < 20 and s["pics"]["near"] and not s["pics"]["on"], f"{npic} pictures, {nlive} live; wrong groups: {bad}")
        rep(f"{dev} lobby next day: note", "Pictures taken Fri Dec 11" in (s["note"] or "") and "change by the day load live" in s["note"], s["note"])
        # scroll through: page height constant, undated pics loaded
        H = pg.evaluate("document.documentElement.scrollHeight"); hs=set(); y=0
        while y < H: 
            y += 500; pg.evaluate(f"scrollTo(0,{y})"); time.sleep(0.2); hs.add(pg.evaluate("document.documentElement.scrollHeight"))
        rep(f"{dev} lobby next day: height steady", len(hs) == 1, sorted(hs))
        # same day: everything pictures
        pg.goto(B + "lobby-preview.html?thumbs=_thumbs/&mock=1&tab=all&at=2026-12-11T15:00"); pg.wait_for_selector(".slide", timeout=60000); time.sleep(3)
        s = pg.evaluate(STATE); nlive = sum(v["live"] for v in s["by"].values())
        rep(f"{dev} lobby same day: all pictures", nlive == 0 and s["pics"]["on"] and not s["pics"]["near"] and s["frames"] == 0, f"{nlive} live; {s['note'][:40]}")
        # 9 days away: all live
        pg.goto(B + "lobby-preview.html?thumbs=_thumbs/&mock=1&at=2026-12-20T12:00"); pg.wait_for_selector(".slide", timeout=60000); time.sleep(2)
        s = pg.evaluate(STATE); npic = sum(v["pic"] for v in s["by"].values())
        rep(f"{dev} lobby 9 days away: all live", npic == 0 and not s["pics"]["on"] and not s["pics"]["near"], s["note"][:60])
        # season boundary: 2 days from a Dec 31 manifest would be Jan 2 (season off) -> checked by logic only
        # street: next day pictures, 9 days live
        pg.goto(B + "street-preview.html?thumbs=_thumbs/&date=2026-12-13"); pg.wait_for_selector(".slide", timeout=60000); time.sleep(2)
        s = pg.evaluate("""() => ({pic: document.querySelectorAll('.slide[data-thumb=pic]').length, live: document.querySelectorAll('.slide[data-thumb=live]').length, note: document.getElementById('picnote').textContent})""")
        rep(f"{dev} street 2 days later: pictures", s["pic"] >= 15 and s["live"] == 0 and "Pictures taken Fri Dec 11" in s["note"], s)
        pg.goto(B + "street-preview.html?thumbs=_thumbs/&date=2026-12-20"); pg.wait_for_selector(".slide", timeout=60000); time.sleep(2)
        s = pg.evaluate("""() => ({pic: document.querySelectorAll('.slide[data-thumb=pic]').length, live: document.querySelectorAll('.slide[data-thumb=live]').length})""")
        rep(f"{dev} street 9 days later: live", s["pic"] == 0 and s["live"] >= 15, s)
        errs = [e for e in errs if "open-meteo" not in e and "ERR_" not in e]
        rep(f"{dev} console", not errs, errs[:3]); ctx.close()
    b.close()
print("RESULT:", "PASS" if not fails else f"FAIL ({fails})"); sys.exit(1 if fails else 0)
