#!/usr/bin/env python3
"""One-day takeover of the courtyard rotation, done with playlist dates only.

Run it AFTER build_playlist.py. It rewrites playlist.json so that on --date the screen
rotates only the featured sign(s) plus the signs you keep, and is back to the normal
rotation by itself the next morning. No player code is involved, so the screen picks it
up at its next data refresh (5 minutes).

  python3 tools/spotlight_day.py --date 2026-12-17 \
      --feature jade_holiday_party_tonight_2026-12-17.png \
      --keep-theme "🎄 Jade Christmas Week Marathon" \
      --keep-file the_christmas_chronicles_2026-12-17.png \
      --keep-general jade_christmas_2026-12-18.png

What it does, for --date only:
- Every event sign that is not featured or kept gets start = the day after (it leaves the
  rotation for the day and returns by itself). Countdown and chip are untouched: they are
  worked out from every sign's times, in rotation or not.
- The featured sign is repeated so it shows on every third event slot (--every, default 3).
  The repeats are extra entries of the same sign with start = end = --date.
- General signs (main zone and sidebar) not named by --keep-general get start = the day
  after. They come back as plain names at the next build_playlist.py run.

Still on the screen that day, because they are not date-controlled: the countdown card,
the weather card and, in season, the holiday greeting cards.

A later build_playlist.py run on the same day undoes the takeover: run this again after it.
"""
import argparse, copy, json, os
from datetime import date, timedelta

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ap = argparse.ArgumentParser()
ap.add_argument("--date", required=True)
ap.add_argument("--feature", action="append", default=[], help="sign file to repeat through the day")
ap.add_argument("--keep-theme", action="append", default=[])
ap.add_argument("--keep-file", action="append", default=[])
ap.add_argument("--keep-general", action="append", default=[])
ap.add_argument("--every", type=int, default=3, help="featured sign on every Nth event slot")
ap.add_argument("--playlist", default=os.path.join(HERE, "playlist.json"))
a = ap.parse_args()

day = a.date
y, m, d = map(int, day.split("-"))
nxt = str(date(y, m, d) + timedelta(days=1))
pl = json.load(open(a.playlist, encoding="utf-8"))

feat, kept, rest = [], [], []
for s in pl["signs"]:
    active = s["start"] <= day <= s["end"]
    if s["file"] in a.feature and active:
        if not any(f["file"] == s["file"] for f in feat): feat.append(s)   # a re-run: drop earlier repeats
    elif s["file"] in a.feature:
        rest.append(s)
    elif active and (s["file"] in a.keep_file or s.get("theme") in a.keep_theme):
        kept.append(s)
    else:
        if active: s["start"] = nxt
        rest.append(s)
missing = [f for f in a.feature if not any(s["file"] == f for s in feat)]
if missing: raise SystemExit("not in rotation on %s: %s" % (day, ", ".join(missing)))
if not kept: raise SystemExit("nothing kept: check --keep-theme / --keep-file")

# keep-file signs first (in the order given), then the rest of the kept signs in playlist order
kept.sort(key=lambda s: a.keep_file.index(s["file"]) if s["file"] in a.keep_file else len(a.keep_file))
n = max(2, a.every) - 1
today, fi = [], 0
for i, s in enumerate(kept):
    if i % n == 0:
        f = feat[fi % len(feat)]; fi += 1
        if fi > len(feat):                      # a repeat: same sign, this day only
            f = copy.deepcopy(f); f["start"] = f["end"] = day
        today.append(f)
    today.append(s)
pl["signs"] = today + rest

def generals(lst):
    out = []
    for g in lst:
        o = {"file": g} if isinstance(g, str) else dict(g)
        if o["file"] not in a.keep_general and o.get("start", "") <= day <= o.get("end", "9999"):
            o["start"] = nxt
        out.append(o if len(o) > 1 else o["file"])
    return out
pl["general_mains"] = generals(pl.get("general_mains", []))
pl["general_banners"] = generals(pl.get("general_banners", []))

json.dump(pl, open(a.playlist, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
act = [s["file"] for s in pl["signs"] if s["start"] <= day <= s["end"]]
print("%s: %d event slots (%d featured, %d kept); normal rotation from %s" % (day, len(act), len(act) - len(kept), len(kept), nxt))
