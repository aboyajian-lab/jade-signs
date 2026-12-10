#!/usr/bin/env python3
"""Tests for lobby/build_events.py. No network. Run: python3 lobby/test_build_events.py"""
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_events as B  # noqa: E402

VTZ = """BEGIN:VTIMEZONE
TZID:America/New_York
X-LIC-LOCATION:America/New_York
BEGIN:DAYLIGHT
TZOFFSETFROM:-0500
TZOFFSETTO:-0400
TZNAME:EDT
DTSTART:19700308T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:-0400
TZOFFSETTO:-0500
TZNAME:EST
DTSTART:19701101T020000
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
END:STANDARD
END:VTIMEZONE"""


def esc(s):
    return s.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def vevent(uid, lines):
    return "BEGIN:VEVENT\r\nUID:" + uid + "\r\nDTSTAMP:20261201T000000Z\r\n" + "\r\n".join(lines) + "\r\nEND:VEVENT"


def calendar(events):
    body = "\r\n".join(events)
    return ("BEGIN:VCALENDAR\r\nPRODID:-//Google Inc//Google Calendar 70.9054//EN\r\nVERSION:2.0\r\nCALSCALE:GREGORIAN\r\n"
            "X-WR-CALNAME:The Jade Winter Haven Events\r\nX-WR-TIMEZONE:America/New_York\r\n"
            + VTZ.replace("\n", "\r\n") + "\r\n" + body + "\r\nEND:VCALENDAR\r\n").encode("utf-8")


FIXTURE = calendar([
    # timed, TZID, movie with (year, rating), HTML description with an Event Type line and a Showing ID
    vevent("m1", ["DTSTART;TZID=America/New_York:20261211T183000", "DTEND;TZID=America/New_York:20261211T205500",
                  "SUMMARY:" + esc("🍿 It's a Wonderful Life (1946, PG)"),
                  "DESCRIPTION:" + esc("<b>Event Type: 🎄 Jade Christmas Month</b><br>A small-town banker &amp; an angel.<br>Showing ID: 2026-12-11-wonderful-life"),
                  "LOCATION:" + esc("Outdoor Theater, The Jade, 1150 3rd St SW, Winter Haven, FL")]),
    # UTC Z times, sports emoji, plain-text description
    vevent("s1", ["DTSTART:20261211T011500Z", "DTEND:20261211T042700Z",
                  "SUMMARY:" + esc("🏈 Vikings at Patriots"),
                  "DESCRIPTION:" + esc("Event Type: 🏈 NFL Thursday Night Football\nShowing ID: 2026-12-10-vikings-at-patriots"),
                  "LOCATION:" + esc("Outdoor Theater")]),
    # NR rating, basketball emoji with a variation selector on a movie? no: a not-rated film
    vevent("m2", ["DTSTART;TZID=America/New_York:20261219T190000", "DTEND;TZID=America/New_York:20261219T203000",
                  "SUMMARY:" + esc("🍿 A Charlie Brown Christmas (1965, NR)"),
                  "DESCRIPTION:" + esc("Event Type: 🎄 Jade Christmas Week Marathon"), "LOCATION:Outdoor Theater"]),
    vevent("s2", ["DTSTART;TZID=America/New_York:20261212T203000", "DTEND;TZID=America/New_York:20261212T234200",
                  "SUMMARY:" + esc("🏀 Knicks at Heat"), "DESCRIPTION:" + esc("Event Type: 🏀 NBA Saturday Primetime"),
                  "LOCATION:Outdoor Theater"]),
    vevent("s3", ["DTSTART;TZID=America/New_York:20261231T201500", "DTEND;TZID=America/New_York:20261231T233000",
                  "SUMMARY:" + esc("🏈 Fiesta Bowl: CFP Quarterfinal"), "DESCRIPTION:" + esc("Event Type: 🏈 College Football Playoff"),
                  "LOCATION:Outdoor Theater"]),
    # community with a series and the lounge
    vevent("c1", ["DTSTART;TZID=America/New_York:20261217T183000", "DTEND;TZID=America/New_York:20261217T203000",
                  "SUMMARY:" + esc("🎄 Jade Holiday Party"), "DESCRIPTION:" + esc("<p>Event Type: 🎄 Jade Holiday Party</p><p>Food and music.</p>"),
                  "LOCATION:" + esc("Resident Lounge, The Jade")]),
    # weekly yoga series: no emoji, no Event Type line; one EXDATE and one moved instance
    vevent("yoga", ["DTSTART;TZID=America/New_York:20261203T180000", "DTEND;TZID=America/New_York:20261203T190000",
                    "RRULE:FREQ=WEEKLY;BYDAY=TH", "EXDATE;TZID=America/New_York:20261224T180000",
                    "SUMMARY:Free Twilight Yoga", "DESCRIPTION:Bring a mat.", "LOCATION:Courtyard lawn"]),
    vevent("yoga", ["RECURRENCE-ID;TZID=America/New_York:20261217T180000",
                    "DTSTART;TZID=America/New_York:20261216T173000", "DTEND;TZID=America/New_York:20261216T183000",
                    "SUMMARY:Free Twilight Yoga", "DESCRIPTION:Moved for the party.", "LOCATION:Courtyard lawn"]),
    # cancelled, all-day, out of window (too far ahead), and before yesterday
    vevent("x1", ["DTSTART;TZID=America/New_York:20261213T130000", "DTEND;TZID=America/New_York:20261213T160000",
                  "STATUS:CANCELLED", "SUMMARY:" + esc("🏈 Cancelled Game")]),
    vevent("x2", ["DTSTART;VALUE=DATE:20261225", "DTEND;VALUE=DATE:20261226", "SUMMARY:" + esc("🎄 Christmas Day")]),
    vevent("x3", ["DTSTART;TZID=America/New_York:20270301T190000", "DTEND;TZID=America/New_York:20270301T210000", "SUMMARY:" + esc("🍿 Far Away (2001, PG)")]),
    vevent("x4", ["DTSTART;TZID=America/New_York:20261205T190000", "DTEND;TZID=America/New_York:20261205T210000", "SUMMARY:" + esc("🍿 Long Ago (2001, PG)")]),
])
NOW = datetime(2026, 12, 10, 12, 0)


def read(p):
    with open(p, encoding="utf-8") as f:
        return f.read()


class BuildTests(unittest.TestCase):
    def setUp(self):
        self.events = B.build(FIXTURE, NOW)
        self.by = {}
        for e in self.events:
            self.by.setdefault(e["title"], []).append(e)

    def test_movie(self):
        e = self.by["It's a Wonderful Life"][0]
        self.assertEqual(e, {"start": "2026-12-11T18:30", "end": "2026-12-11T20:55", "title": "It's a Wonderful Life", "kind": "movie",
                             "series": "Jade Christmas Month", "year": 1946, "rating": "PG", "place": "Outdoor theater"})

    def test_utc_converted(self):
        e = self.by["Vikings at Patriots"][0]
        self.assertEqual((e["start"], e["end"], e["kind"], e["series"]), ("2026-12-10T20:15", "2026-12-10T23:27", "sports", "NFL Thursday Night Football"))

    def test_nr_rating_kept(self):
        e = self.by["A Charlie Brown Christmas"][0]
        self.assertEqual((e["year"], e["rating"], e["series"]), (1965, "NR", "Jade Christmas Week Marathon"))

    def test_sports_title_with_colon(self):
        e = self.by["Fiesta Bowl: CFP Quarterfinal"][0]
        self.assertEqual((e["kind"], e["series"], e["year"], e["rating"]), ("sports", "College Football Playoff", None, None))

    def test_community(self):
        e = self.by["Jade Holiday Party"][0]
        self.assertEqual((e["kind"], e["series"], e["place"]), ("community", "Jade Holiday Party", "Resident Lounge"))

    def test_yoga_series(self):
        starts = [e["start"] for e in self.by["Free Twilight Yoga"]]
        # Dec 10 (today), Dec 16 17:30 (moved from the 17th), Dec 31, Jan 7, 14, 21; not Dec 24 (EXDATE)
        self.assertEqual(starts, ["2026-12-10T18:00", "2026-12-16T17:30", "2026-12-31T18:00", "2027-01-07T18:00", "2027-01-14T18:00", "2027-01-21T18:00"])
        y = self.by["Free Twilight Yoga"][0]
        self.assertEqual((y["kind"], y["series"], y["place"], y["year"], y["rating"]), ("community", None, "", None, None))

    def test_skipped(self):
        for t in ["Cancelled Game", "Christmas Day", "Far Away", "Long Ago"]:
            self.assertNotIn(t, self.by)

    def test_no_description_text(self):
        blob = json.dumps(self.events, ensure_ascii=False)
        for bad in ["banker", "Showing ID", "Bring a mat", "<", "Food and music", "Moved for"]:
            self.assertNotIn(bad, blob)

    def test_sorted_and_schema(self):
        self.assertEqual(self.events, sorted(self.events, key=lambda e: (e["start"], e["end"] or "", e["title"])))
        self.assertEqual(B.schema_problems(self.events), [])

    def test_summary_parsing(self):
        self.assertEqual(B.parse_summary("🏈 NFL Sundays 4 Games")["title"], "NFL Sundays 4 Games")
        self.assertEqual(B.parse_summary("⚾️ Rays at Yankees")["kind"], "sports")
        self.assertEqual(B.parse_summary("🍿 Elf (2003, PG)")["title"], "Elf")
        self.assertEqual(B.parse_summary("🍿 Elf (2003, pg)")["rating"], "PG")
        self.assertEqual(B.parse_summary("🍿 Home Alone (1990, Not Rated)")["rating"], "NR")
        self.assertEqual(B.parse_summary("Free Twilight Yoga")["kind"], "community")
        self.assertEqual(B.series_of("Event Type: 🏈 NFL Thursday Night Football"), "NFL Thursday Night Football")
        self.assertIsNone(B.series_of("Bring a mat.\nEvent Type: x"))


class RunTests(unittest.TestCase):
    def tmpdir(self):
        d = tempfile.mkdtemp(prefix="lobby-events-test-")
        return d

    def write_ics(self, d, data):
        p = os.path.join(d, "feed.ics")
        with open(p, "wb") as f:
            f.write(data)
        return p

    def test_write_then_unchanged(self):
        d = self.tmpdir(); out = os.path.join(d, "events.json"); src = self.write_ics(d, FIXTURE)
        self.assertTrue(B.run(src, out, NOW, log=lambda *a: None))
        text = read(out)
        self.assertTrue(text.endswith("}\n"))
        doc = json.loads(text)
        self.assertEqual(list(doc.keys()), ["source", "generated", "timezone", "events"])
        self.assertEqual((doc["generated"], doc["timezone"]), ("2026-12-10T12:00", "America/New_York"))
        mtime = os.path.getmtime(out)
        self.assertFalse(B.run(src, out, datetime(2026, 12, 10, 12, 5), log=lambda *a: None))   # same list: untouched
        self.assertEqual(read(out), text)
        self.assertEqual(os.path.getmtime(out), mtime)

    def test_gate_parse_error(self):
        d = self.tmpdir(); out = os.path.join(d, "events.json")
        src = self.write_ics(d, b"<html>not a calendar</html>")
        with self.assertRaises(B.GateError) as cm:
            B.run(src, out, NOW, log=lambda *a: None)
        self.assertEqual(cm.exception.code, 2)
        self.assertFalse(os.path.exists(out))

    def test_gate_missing_file(self):
        d = self.tmpdir()
        with self.assertRaises(B.GateError) as cm:
            B.run(os.path.join(d, "nope.ics"), os.path.join(d, "events.json"), NOW, log=lambda *a: None)
        self.assertEqual(cm.exception.code, 2)

    def test_gate_zero_events(self):
        d = self.tmpdir(); out = os.path.join(d, "events.json")
        src = self.write_ics(d, calendar([]))
        with self.assertRaises(B.GateError) as cm:
            B.run(src, out, NOW, log=lambda *a: None)
        self.assertEqual(cm.exception.code, 3)

    def test_gate_shrunk_feed(self):
        d = self.tmpdir(); out = os.path.join(d, "events.json")
        many = [{"start": f"2026-12-{11 + i:02d}T19:00", "end": f"2026-12-{11 + i:02d}T21:00", "title": f"Film {i}", "kind": "movie",
                 "series": None, "year": 2000, "rating": "PG", "place": "Outdoor theater"} for i in range(15)]
        before = json.dumps({"source": B.SOURCE, "generated": "x", "timezone": B.TZ_NAME, "events": many}, indent=1)
        with open(out, "w") as f:
            f.write(before)
        one = calendar([vevent("a", ["DTSTART;TZID=America/New_York:20261211T190000", "DTEND;TZID=America/New_York:20261211T210000", "SUMMARY:" + esc("🍿 Only One (2001, PG)")])])
        src = self.write_ics(d, one)
        with self.assertRaises(B.GateError) as cm:
            B.run(src, out, NOW, log=lambda *a: None)
        self.assertEqual(cm.exception.code, 4)
        self.assertEqual(read(out), before)       # nothing written

    def test_gate_schema(self):
        d = self.tmpdir(); out = os.path.join(d, "events.json")
        bad = calendar([vevent("b", ["DTSTART;TZID=America/New_York:20261211T190000", "DTEND;TZID=America/New_York:20261211T210000", "SUMMARY:" + esc("🍿 ")])])
        src = self.write_ics(d, bad)
        with self.assertRaises(B.GateError) as cm:
            B.run(src, out, NOW, log=lambda *a: None)
        self.assertEqual(cm.exception.code, 5)
        self.assertFalse(os.path.exists(out))

    def test_cli_exit_codes(self):
        d = self.tmpdir(); out = os.path.join(d, "events.json")
        src = self.write_ics(d, b"garbage")
        self.assertEqual(B.main([src, "--out", out, "--now", "2026-12-10T12:00"]), 2)
        src = self.write_ics(d, FIXTURE)
        self.assertEqual(B.main([src, "--out", out, "--now", "2026-12-10T12:00"]), 0)


class RoundTrip(unittest.TestCase):
    """Generate an ICS the way the ops team writes the calendar from the current events.json; the
    script must give back the same events list."""

    def test_round_trip(self):
        with open(os.path.join(HERE, "events.json"), encoding="utf-8") as f:
            doc = json.load(f)
        evs = doc["events"]
        vev = []
        for i, e in enumerate(evs):
            if e["kind"] == "movie":
                mark = "🍿 "
            elif e["kind"] == "sports":
                mark = "🏀 " if "NBA" in (e["series"] or "") else "🏈 "
            else:
                mark = "🎄 " if e["series"] else ""
            summ = mark + e["title"] + (f" ({e['year']}, {e['rating']})" if e["year"] else "")
            desc = (f"<b>Event Type: 🎄 {e['series']}</b><br>" if e["series"] else "") + f"Notes &amp; more<br>Showing ID: x-{i}"
            loc = {"Outdoor theater": "Outdoor Theater, The Jade", "Resident Lounge": "Resident Lounge, Clubhouse", "": "Courtyard"}[e["place"]]
            s = e["start"].replace("-", "").replace(":", "") + "00"
            en = e["end"].replace("-", "").replace(":", "") + "00"
            vev.append(vevent(f"rt{i}", [f"DTSTART;TZID=America/New_York:{s}", f"DTEND;TZID=America/New_York:{en}",
                                         "SUMMARY:" + esc(summ), "DESCRIPTION:" + esc(desc), "LOCATION:" + esc(loc)]))
        now = datetime.strptime(doc["generated"], "%Y-%m-%dT%H:%M")
        got = B.build(calendar(vev), now)
        want = sorted(evs, key=lambda e: (e["start"], e["end"] or "", e["title"]))
        self.assertEqual(got, want)
        # every kind / series / place in the file is reproduced
        self.assertEqual({(e["kind"], e["series"], e["place"]) for e in got}, {(e["kind"], e["series"], e["place"]) for e in evs})


if __name__ == "__main__":
    unittest.main(verbosity=2)
