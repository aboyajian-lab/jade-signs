#!/usr/bin/env python3
"""Refresh lobby/events.json from the property's public Google Calendar.

The lobby screen (lobby.html) reads lobby/events.json. This script rebuilds that file from the
public iCal feed of "The Jade Winter Haven Events" so the lobby follows the official calendar.
It is run every hour by .github/workflows/lobby-events.yml; it can also be run by hand:

    pip install -r lobby/requirements-events.txt
    python3 lobby/build_events.py                      # download the feed, write lobby/events.json
    python3 lobby/build_events.py path/to/feed.ics     # read a local file instead (tests)
    LOBBY_EVENTS_ICS=https://... python3 lobby/build_events.py

Options: --out FILE (default lobby/events.json), --now YYYY-MM-DDTHH:MM (venue time, tests),
--check (build and validate, never write).

Rules (how the ops team writes the calendar):
- Summary: "<emoji> Title" or "<emoji> Title (1946, PG)". The leading emoji is dropped and decides
  the kind: popcorn = movie, a sports emoji = sports, anything else (or none) = community. The
  trailing "(year, rating)" becomes `year` and `rating` and is cut from the title.
- Description, first line only: "Event Type: <emoji> <series name>" gives `series` (emoji dropped).
  No such line = no series. Nothing else in the description is ever read or copied.
- Location containing "Outdoor" = "Outdoor theater"; containing "Resident Lounge" =
  "Resident Lounge"; anything else = "".
- Cancelled events and all-day events are skipped. Recurring series are expanded (exceptions and
  moved instances included). Times are converted to America/New_York wall clock.
- Window: from yesterday (venue date) through 45 days ahead, by start time.

Safety gates (fail closed: exit non-zero and write nothing):
- the feed cannot be downloaded or parsed;
- the feed yields zero events in the window;
- the file today lists more than 10 future events and the feed yields fewer than 40 percent of
  that number of future events (an emptied or broken feed);
- any event fails the schema.
When the events list is identical to the one already in the file, the file is left untouched (so
the hourly job only commits when the calendar changed).
"""
import argparse
import html
import json
import os
import re
import sys
import tempfile
import unicodedata
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

CALENDAR_ID = "c_b372893151b4482d6b1a0df62de54ad1a84acdc5d70f135c16b426dd95364226@group.calendar.google.com"
ICS_URL = "https://calendar.google.com/calendar/ical/" + urllib.parse.quote(CALENDAR_ID, safe="") + "/public/basic.ics"
SOURCE = "The Jade Winter Haven Events (Google Calendar)"
TZ_NAME = "America/New_York"
TZ = ZoneInfo(TZ_NAME)
DAYS_AHEAD = 45
MIN_KEEP_RATIO = 0.40          # new future count must be at least this share of the current one ...
MIN_GUARDED = 10               # ... when the current file lists more than this many future events
HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_OUT = os.path.join(HERE, "events.json")

MOVIE_MARKS = {"\U0001F37F"}                                   # popcorn
SPORT_MARKS = {"\U0001F3C8", "\U0001F3C0", "⚾", "⚽", "\U0001F3D2", "\U0001F3BE", "⛳", "\U0001F3C1", "\U0001F94A"}
KINDS = {"movie", "sports", "community"}
WALL_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$")
TRAIL_RE = re.compile(r"\s*\(\s*(\d{4})\s*(?:,\s*([^()]*?))?\s*\)\s*$")
TYPE_RE = re.compile(r"^\s*Event Type\s*:\s*(.+?)\s*$", re.I)


class GateError(Exception):
    def __init__(self, code, msg):
        super().__init__(msg)
        self.code = code


def _is_mark(ch):
    """True for emoji / pictographs and their joiners and variation selectors."""
    if ch in "‍︎️⃣":
        return True
    cat = unicodedata.category(ch)
    return cat in ("So", "Sk", "Sm", "Mn", "Cf") or 0x1F000 <= ord(ch) <= 0x1FAFF or 0x2600 <= ord(ch) <= 0x27BF


def split_mark(text):
    """'🏈 Vikings at Patriots' -> ('🏈', 'Vikings at Patriots')."""
    text = (text or "").strip()
    i = 0
    while i < len(text) and (_is_mark(text[i]) or text[i].isspace()):
        i += 1
    return text[:i].strip(), text[i:].strip()


def norm_rating(r):
    r = (r or "").strip()
    if not r:
        return None
    if re.fullmatch(r"(?i)not\s*rated|unrated|n/?r", r):
        return "NR"
    return r.upper() if re.fullmatch(r"(?i)g|pg|pg-13|r|nc-17", r) else r


def parse_summary(summary):
    mark, rest = split_mark(summary)
    year = rating = None
    m = TRAIL_RE.search(rest)
    if m:
        year = int(m.group(1))
        rating = norm_rating(m.group(2))
        rest = rest[: m.start()].rstrip()
    if any(c in MOVIE_MARKS for c in mark):
        kind = "movie"
    elif any(c in SPORT_MARKS for c in mark):
        kind = "sports"
    else:
        kind = "community"
    return {"title": rest, "kind": kind, "year": year, "rating": rating}


def first_line(description):
    """First non-empty line of a description that may be plain text or HTML."""
    d = str(description or "")
    d = re.sub(r"(?i)<br\s*/?>|</p\s*>|</div\s*>|</li\s*>", "\n", d)
    d = re.sub(r"<[^>]+>", "", d)
    d = html.unescape(d).replace("\r", "\n").replace(" ", " ")
    for line in d.split("\n"):
        if line.strip():
            return line.strip()
    return ""


def series_of(description):
    m = TYPE_RE.match(first_line(description))
    if not m:
        return None
    return split_mark(m.group(1))[1] or None


def place_of(location):
    loc = str(location or "")
    if "outdoor" in loc.lower():
        return "Outdoor theater"
    if "resident lounge" in loc.lower():
        return "Resident Lounge"
    return ""


def to_wall(v):
    """A DTSTART/DTEND value -> venue wall-clock datetime (naive), or None for an all-day date."""
    if isinstance(v, datetime):
        if v.tzinfo is None:                   # floating time: read as venue time
            return v.replace(second=0, microsecond=0)
        return v.astimezone(TZ).replace(tzinfo=None, second=0, microsecond=0)
    return None                                 # a plain date = all-day


def fmt(dt):
    return dt.strftime("%Y-%m-%dT%H:%M")


def venue_now():
    return datetime.now(timezone.utc).astimezone(TZ).replace(tzinfo=None, second=0, microsecond=0)


def read_feed(src):
    if re.match(r"^https?://", src):
        req = urllib.request.Request(src, headers={"User-Agent": "jade-signs-lobby-events/1"})
        with urllib.request.urlopen(req, timeout=30) as r:
            if getattr(r, "status", 200) != 200:
                raise GateError(2, f"download failed: HTTP {r.status}")
            return r.read()
    with open(src, "rb") as f:
        return f.read()


def build(ics_bytes, now):
    """Return the sorted events list for the window around `now` (venue wall clock, naive)."""
    import icalendar
    import recurring_ical_events
    try:
        cal = icalendar.Calendar.from_ical(ics_bytes)
    except Exception as e:  # noqa: BLE001
        raise GateError(2, f"could not parse the feed: {e}")
    if cal.name != "VCALENDAR":
        raise GateError(2, "the feed is not a calendar")
    lo = datetime.combine(now.date() - timedelta(days=1), datetime.min.time())
    hi = datetime.combine(now.date() + timedelta(days=DAYS_AHEAD + 1), datetime.min.time())
    try:
        # query a day wider on each side (in UTC terms) and filter on venue start time below
        occ = recurring_ical_events.of(cal).between((lo - timedelta(days=1)).replace(tzinfo=TZ), (hi + timedelta(days=1)).replace(tzinfo=TZ))
    except Exception as e:  # noqa: BLE001
        raise GateError(2, f"could not expand the feed: {e}")
    out, seen = [], set()
    for ev in occ:
        if str(ev.get("STATUS", "")).upper() == "CANCELLED":
            continue
        ds = ev.get("DTSTART")
        if ds is None:
            continue
        start = to_wall(ds.dt)
        if start is None:                       # all-day
            continue
        if not (lo <= start < hi):
            continue
        end = None
        de = ev.get("DTEND")
        if de is not None:
            end = to_wall(de.dt)
        elif ev.get("DURATION") is not None:
            end = start + ev.get("DURATION").dt
        s = parse_summary(str(ev.get("SUMMARY", "")))
        item = {
            "start": fmt(start),
            "end": fmt(end) if end else None,
            "title": s["title"],
            "kind": s["kind"],
            "series": series_of(ev.get("DESCRIPTION", "")),
            "year": s["year"],
            "rating": s["rating"],
            "place": place_of(ev.get("LOCATION", "")),
        }
        key = json.dumps(item, sort_keys=True, ensure_ascii=False)
        if key in seen:                         # the same showing twice (a duplicated publish) shows once
            continue
        seen.add(key)
        out.append(item)
    out.sort(key=lambda e: (e["start"], e["end"] or "", e["title"]))
    return out


def schema_problems(events):
    probs = []
    for i, e in enumerate(events):
        tag = f"event {i} ({e.get('title', '?')!r} {e.get('start', '?')})"
        if list(e.keys()) != ["start", "end", "title", "kind", "series", "year", "rating", "place"]:
            probs.append(f"{tag}: keys {list(e.keys())}")
            continue
        if not isinstance(e["start"], str) or not WALL_RE.match(e["start"]):
            probs.append(f"{tag}: bad start")
        if e["end"] is not None and (not isinstance(e["end"], str) or not WALL_RE.match(e["end"]) or e["end"] < e["start"]):
            probs.append(f"{tag}: bad end {e['end']!r}")
        if not isinstance(e["title"], str) or not e["title"].strip() or len(e["title"]) > 140:
            probs.append(f"{tag}: bad title")
        if e["kind"] not in KINDS:
            probs.append(f"{tag}: bad kind {e['kind']!r}")
        if e["series"] is not None and (not isinstance(e["series"], str) or not e["series"].strip()):
            probs.append(f"{tag}: bad series")
        if e["year"] is not None and (not isinstance(e["year"], int) or not 1880 <= e["year"] <= 2100):
            probs.append(f"{tag}: bad year {e['year']!r}")
        if e["rating"] is not None and (not isinstance(e["rating"], str) or not re.fullmatch(r"[A-Z0-9-]{1,6}", e["rating"])):
            probs.append(f"{tag}: bad rating {e['rating']!r}")
        if e["place"] not in ("", "Outdoor theater", "Resident Lounge"):
            probs.append(f"{tag}: bad place {e['place']!r}")
    return probs


def future_count(events, now):
    n = fmt(now)
    c = 0
    for e in events:
        end = e.get("end")
        if not end:
            try:
                end = fmt(datetime.strptime(e["start"], "%Y-%m-%dT%H:%M") + timedelta(hours=2))
            except Exception:  # noqa: BLE001
                continue
        if end > n:
            c += 1
    return c


def run(src, out_path, now, check_only=False, log=print):
    try:
        data = read_feed(src)
    except GateError:
        raise
    except Exception as e:  # noqa: BLE001
        raise GateError(2, f"download failed: {e}")
    events = build(data, now)
    if not events:
        raise GateError(3, "the feed has no events in the window (yesterday through 45 days ahead)")
    probs = schema_problems(events)
    if probs:
        raise GateError(5, "schema check failed:\n  " + "\n  ".join(probs[:20]))
    current = None
    if os.path.exists(out_path):
        try:
            with open(out_path, encoding="utf-8") as f:
                current = json.load(f)
        except Exception:  # noqa: BLE001
            current = None
    cur_events = (current or {}).get("events") or []
    cur_future, new_future = future_count(cur_events, now), future_count(events, now)
    log(f"feed: {len(events)} events in the window, {new_future} still ahead; file: {len(cur_events)} events, {cur_future} still ahead")
    if cur_future > MIN_GUARDED and new_future < MIN_KEEP_RATIO * cur_future:
        raise GateError(4, f"the feed has {new_future} future events, under {int(MIN_KEEP_RATIO * 100)}% of the {cur_future} in the file: not writing")
    if cur_events == events:
        log("unchanged: lobby/events.json left as it is")
        return False
    if check_only:
        log("changed (check only, nothing written)")
        return True
    doc = {"source": SOURCE, "generated": fmt(now), "timezone": TZ_NAME, "events": events}
    text = json.dumps(doc, indent=1, ensure_ascii=False) + "\n"
    d = os.path.dirname(os.path.abspath(out_path))
    fd, tmp = tempfile.mkstemp(prefix=".events-", suffix=".json", dir=d)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, out_path)
    log(f"wrote {out_path}")
    return True


def main(argv=None):
    ap = argparse.ArgumentParser(description="Refresh lobby/events.json from the public events calendar.")
    ap.add_argument("source", nargs="?", default=os.environ.get("LOBBY_EVENTS_ICS") or ICS_URL, help="feed URL or local .ics file")
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--now", default="", help="venue time YYYY-MM-DDTHH:MM (tests)")
    ap.add_argument("--check", action="store_true", help="validate only, never write")
    a = ap.parse_args(argv)
    now = datetime.strptime(a.now, "%Y-%m-%dT%H:%M") if a.now else venue_now()
    try:
        run(a.source, a.out, now, check_only=a.check)
    except GateError as e:
        print("ERROR:", e, file=sys.stderr)
        return e.code
    return 0


if __name__ == "__main__":
    sys.exit(main())
