#!/usr/bin/env python3
"""QA for lobby.html (The Jade lobby screen).

Renders every slide in lobby mode and in each room mode at exactly 1920x1080 and FAILS
(exit 1) on: clipped text, an element escaping the stage, a failed image, a console error
or page error, text below WCAG AA contrast against what is actually behind it, or a slide
that should be hidden (expired offer) still showing. Also runs the un-held loop.

v2 (2026-12-09) adds: video slide playing; video forced to fail (stall / error / blank
picture) must fall back to the poster with no white or black box and no <video> left;
offer slide with and without its clip; social slide with 0, 1 and 3 fixture posts; the
holiday season on and off (before/after season.endsOn); audio-mode "Now playing" line
(generated test tones, kept in memory, never shipped); room modes stay silent.

v3 (2026-12-09) adds season.style. The round-2 cases above run with ?style=classic and must
keep exactly the round-2 structure (no festive node anywhere). Then every slide runs in
"festive" and "full" in lobby and conference mode, checking: the style's class and attribute;
no seasonal node visible on the offer slide at any level; decorations (bulbs, bows, ornaments,
wreath, drift, marks) never cover words, the wordmark, the clock, a QR code or the cast code;
out of season nothing festive renders; the config default style applies; the animated-node count
per level (motion running) stays under 120 with at most 40 flakes per slide; reduced motion
stops the twinkle and hides the snow.

v4 (2026-12-10) adds: the schedule slides (tonight, week, christmas, games) and "More at The
Jade" in every style and with the season off (?season=off), every page of each paged slide with
a check that the pages together hold exactly the expected showings, auto-hiding once nothing is
ahead, the longest real titles, room mode, the Instagram phone (never more than 3 posts in the DOM,
no digits that read as counts, the feed really steps), no "pizza" anywhere in config or rendered
text, the word-free promo slide, and the music control flow against a stubbed YT.Player (random
list, random start index, list-end and error rollover, nothing plays on the rest screen).

v5 (2026-12-10) adds: the "Before The Jade" history slides and the "Then and now" pairs in every
style, with the season off and in room mode, every page of each (one per visit, all different); a
deny list on the history text (UNVERIFIED items from the history dossier: Clemens, 1982, a season
count, "before or since", Christy's, Manny's, 1939) checked on screen and in lobby.json; no snow and
no side garland over the prints; prints, captions and photos clear of the music tile, the clock and
the share strip and of each other's words; no digits, years or money on the then/now slides; the
three new reel scenes (optional storage lockers, phone-key entry, laundry "in most homes"); the
enlarged Instagram phone (80 to 88% of the stage height in lobby mode, clear of the tile, clock and
strip, legible captions); the sequence rules; and the prints' motion (transform/opacity only,
frozen under reduced motion).

v6 (2026-12-10) adds: ?preview=1 (no music player, no <video> under ?still, no service worker, no
share receiver) while the page without it is unchanged; window.__lobbyInventory agrees with the slides
the loop really plays in one full pass, for the lobby and two rooms at different times; the pergola
photo with the red posts replaced everywhere; music with four single videos (random first pick, a
different video after an end or an error, no list code on a single video). The preview page itself
is checked by lobby/qa_preview.py.

Usage (from the repo root):
    python3 lobby/qa_lobby.py                     # all checks, server on :8101 started if needed
    python3 lobby/qa_lobby.py --base http://localhost:8101 --out /tmp/shots
    python3 lobby/qa_lobby.py --only bigscreen    # cases whose name contains this
    python3 lobby/qa_lobby.py --no-loop           # skip the un-held loop runs
    python3 lobby/qa_lobby.py --only loop         # only the un-held loop runs
"""
import argparse, io, json, os, socket, subprocess, sys, time

from playwright.sync_api import sync_playwright

try:
    import numpy as np
    from PIL import Image
except ImportError:  # contrast check needs both
    np = None

HERE = os.path.dirname(os.path.abspath(__file__))
CLASSIC_BULBS = 22   # round-2 string: bulbs on the three swags along the top edge
ROOT = os.path.dirname(HERE)
BEFORE = "2026-12-10T17:30"      # offer live, yoga tonight, TNF tonight, season on
AFTER = "2026-12-16T10:00"       # offer ended (endsOn 2026-12-15, inclusive)
SEASON_OFF = "2027-01-02T10:00"  # season.endsOn 2027-01-01 (inclusive) has passed
# v7: the conference room runs the share layout, so the strip-mode room cases that used it run in coworking
STRIP_ROOM = "coworking"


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


def video_ids():
    with open(os.path.join(HERE, "lobby.json")) as f:
        cfg = json.load(f)
    return ["video-" + v["id"] for v in (cfg.get("video") or {}).get("slides", [])]


NEW = ["tonight", "week", "christmas", "games", "more"]


def cases():
    out = []
    for c in classic_cases():
        c["q"] += "&style=classic"
        c["style"] = "classic"
        out.append(c)
    out += festive_cases()
    out += v4_cases()
    out += v5_cases()
    return out


V5_REEL = ["reel-storage", "reel-phone-key", "reel-laundry"]


def v5_count(key, sub):
    with open(os.path.join(HERE, "lobby.json")) as f:
        return len((json.load(f).get(key) or {}).get(sub) or [])


def v5_cases():
    out = []
    at = "2026-12-10T19:00"
    nh, nt = v5_count("history", "slides"), v5_count("thennow", "pairs")
    for st in ["classic", "festive", "full"]:
        for mode in ["", STRIP_ROOM]:
            room = ("&room=" + mode + "&castdemo=1") if mode else ""
            tag = (mode or "lobby") + "-" + st
            for kind, n in [("history", nh), ("thennow", nt)]:
                for pg in range(1, n + 1):
                    out.append(dict(name=f"v5-{tag}-{kind}-{pg}", q=f"slide={kind}&page={pg}&mock=1&still=1&at={at}{room}&style={st}", expect=kind, season=True, style=st))
                out.append(dict(name=f"v5-{tag}-{kind}-season-off", q=f"slide={kind}&page=1&mock=1&still=1&at={at}{room}&style={st}&season=off", expect=kind, season=False, style=st))
            for sid in V5_REEL + ["social"]:
                out.append(dict(name=f"v5-{tag}-{sid}", q=f"slide={sid}&mock=1&still=1&at={at}{room}&style={st}", expect=sid, season=True, style=st))
    for mode in ["", "coworking", "leasing"]:   # conference runs the share layout (v7 suite)
        room = ("&room=" + mode + "&castdemo=1") if mode else ""
        for kind in ["history", "thennow"]:
            out.append(dict(name=f"v5-{mode or 'lobby'}-{kind}-jan", q=f"slide={kind}&page=2&mock=1&still=1&at=2027-02-01T12:00{room}", expect=kind, season=False))
        for pos in [0, 4]:
            out.append(dict(name=f"v5-{mode or 'lobby'}-social-pos{pos}", q=f"slide=social&mock=1&still=1&igpos={pos}&at={at}{room}", expect="social"))
    return out


def v4_cases():
    out = []
    at = "2026-12-10T19:00"
    for st in ["classic", "festive", "full"]:
        for mode in ["", STRIP_ROOM]:
            room = ("&room=" + mode + "&castdemo=1") if mode else ""
            tag = (mode or "lobby") + "-" + st
            for sid in NEW + ["social", "video-promo", "video-pool", "reel-pet-park", "reel-ping-pong", "reel-hot-tub"]:
                out.append(dict(name=f"v4-{tag}-{sid}", q=f"slide={sid}&mock=1&still=1&at={at}{room}&style={st}", expect=sid,
                                video=("playing" if sid.startswith("video-") else None), season=True, style=st))
            # the season off on a date with events (QA switch), every new kind
            for sid in NEW + ["social"]:
                out.append(dict(name=f"v4-{tag}-{sid}-season-off", q=f"slide={sid}&mock=1&still=1&at={at}{room}&style={st}&season=off", expect=sid, season=False, style=st))
    for mode in ["", STRIP_ROOM]:
        room = ("&room=" + mode + "&castdemo=1") if mode else ""
        tag = mode or "lobby"
        # tonight with two still ahead, and the 3-film Christmas Day
        for t in ["2026-12-11T18:00", "2026-12-25T12:00", "2026-12-26T18:00", "2026-12-24T15:00", "2026-12-30T12:00"]:
            out.append(dict(name=f"v4-{tag}-tonight-{t[5:13]}", q=f"slide=tonight&mock=1&still=1&at={t}{room}", expect="tonight", season=True, style=default_style()))
        # longest titles through the week and lists
        for t in ["2026-12-24T09:00", "2026-12-26T09:00", "2026-12-28T09:00"]:
            for sid in ["week", "games", "christmas"]:
                if sid == "christmas" and t >= "2026-12-27":
                    continue
                out.append(dict(name=f"v4-{tag}-{sid}-{t[5:10]}", q=f"slide={sid}&mock=1&still=1&at={t}{room}", expect=sid, season=True, style=default_style()))
        # auto-hide: nothing ahead
        for sid, t in [("tonight", "2026-12-15T10:00"), ("tonight", "2026-12-10T23:30"), ("christmas", "2026-12-27T09:00"), ("week", "2027-01-01T12:00"),
                       ("games", "2027-01-01T12:00"), ("tonight", "2027-01-01T12:00")]:
            out.append(dict(name=f"v4-{tag}-{sid}-hidden-{t[:10]}", q=f"slide={sid}&mock=1&still=1&at={t}{room}", expect_not=sid))
        out.append(dict(name=f"v4-{tag}-more-2", q=f"slide=more&mock=1&still=1&page=2&at={at}{room}", expect="more", season=True, style=default_style()))
        for v in video_ids():
            out.append(dict(name=f"v4-{tag}-{v}-default", q=f"slide={v}&mock=1&still=1&at={at}{room}", expect=v, video="playing", season=True, style=default_style()))
    # Instagram scroll positions, and the empty-posts fallback card (fixture)
    for pos in [0, 4, 9]:
        out.append(dict(name=f"v4-lobby-social-pos{pos}", q=f"slide=social&mock=1&still=1&igpos={pos}&at={at}", expect="social", season=True, style=default_style()))
    out.append(dict(name="v4-lobby-social-season-off-feb", q="slide=social&mock=1&still=1&at=2027-02-01T12:00", expect="social", season=False))
    out.append(dict(name="v4-lobby-more-season-off-feb", q="slide=more&mock=1&still=1&at=2027-02-01T12:00", expect="more", season=False))
    return out


def festive_cases():
    out = []
    singles = ["offer", "bigscreen", "community", "weather", "visit", "greeting", "social"]
    for st in ["festive", "full"]:
        for mode in ["", STRIP_ROOM]:
            room = ("&room=" + mode + "&castdemo=1") if mode else ""
            tag = (mode or "lobby") + "-" + st
            for sid in reel_ids() + video_ids() + singles:
                out.append(dict(name=f"{tag}-{sid}", q=f"slide={sid}&mock=1&still=1&at={BEFORE}{room}&style={st}", expect=sid,
                                video=("playing" if sid == "offer" or sid.startswith("video-") else None), season=True, style=st))
            out.append(dict(name=f"{tag}-greeting-newyear", q=f"slide=greeting&mock=1&still=1&at=2026-12-28T19:00{room}&style={st}", expect="greeting", season=True, style=st, newyear=True))
            out.append(dict(name=f"{tag}-community-12-17", q=f"slide=community&mock=1&still=1&at=2026-12-17T09:00{room}&style={st}", expect="community", season=True, style=st))
            out.append(dict(name=f"{tag}-greeting-12-20", q=f"slide=greeting&mock=1&still=1&at=2026-12-20T12:00{room}&style={st}", expect="greeting", season=True, style=st))
            out.append(dict(name=f"{tag}-season-off", q=f"slide=reel-pool&mock=1&still=1&at={SEASON_OFF}{room}&style={st}", expect="reel-pool", season=False, style=st))
            out.append(dict(name=f"{tag}-offer-after-end", q=f"slide=offer&mock=1&still=1&at={AFTER}{room}&style={st}", expect_not="offer", style=st))
        for sid in ["social"]:
            for n in [1, 3]:
                out.append(dict(name=f"lobby-{st}-social-{n}posts", q=f"slide=social&mock=1&still=1&social={n}&at={BEFORE}&style={st}", expect="social", season=True, style=st))
        out.append(dict(name=f"lobby-{st}-audio-reel-pool", q=f"slide=reel-pool&mock=1&still=1&audiotest=1&at={BEFORE}&style={st}", expect="reel-pool", audio=True, season=True, style=st))
        for at in ["2026-12-18T09:00", "2026-12-24T09:00"]:
            out.append(dict(name=f"lobby-{st}-bigscreen-{at[5:10]}", q=f"slide=bigscreen&mock=1&still=1&at={at}&style={st}", expect="bigscreen", season=True, style=st))
    # the config default (no ?style=) is "festive"
    out.append(dict(name="lobby-default-style", q=f"slide=reel-pool&mock=1&still=1&at={BEFORE}", expect="reel-pool", season=True, style=default_style()))
    return out


def default_style():
    with open(os.path.join(HERE, "lobby.json")) as f:
        return ((json.load(f).get("season") or {}).get("style")) or "classic"


def classic_cases():
    out = []
    singles = ["offer", "bigscreen", "community", "weather", "visit", "greeting", "social"]
    for mode in ["", "coworking", "leasing"]:   # conference runs the share layout (v7 suite)
        room = ("&room=" + mode + "&castdemo=1") if mode else ""
        tag = mode or "lobby"
        for sid in reel_ids() + singles:
            out.append(dict(name=f"{tag}-{sid}", q=f"slide={sid}&mock=1&still=1&at={BEFORE}{room}", expect=sid,
                            video=("playing" if sid == "offer" else None), season=True))
        for vid in video_ids():
            out.append(dict(name=f"{tag}-{vid}", q=f"slide={vid}&mock=1&still=1&at={BEFORE}{room}", expect=vid, video="playing"))
            out.append(dict(name=f"{tag}-{vid}-fail-stall", q=f"slide={vid}&mock=1&still=1&videofail=stall&at={BEFORE}{room}", expect=vid, video="fallback"))
        out.append(dict(name=f"{tag}-offer-after-end", q=f"slide=offer&mock=1&still=1&at={AFTER}{room}", expect_not="offer"))
        out.append(dict(name=f"{tag}-offer-no-video", q=f"slide=offer&mock=1&still=1&novideo=1&at={BEFORE}{room}", expect="offer", novideo=True))
        out.append(dict(name=f"{tag}-greeting-season-off", q=f"slide=greeting&mock=1&still=1&at={SEASON_OFF}{room}", expect_not="greeting", season=False))
        out.append(dict(name=f"{tag}-rest", q=f"mock=1&still=1&at=2026-12-10T23:15{room}", rest=True))
    # video failures: error and blank picture too (lobby), offer clip failing
    for vid in video_ids():
        out.append(dict(name=f"lobby-{vid}-fail-error", q=f"slide={vid}&mock=1&still=1&videofail=error&at={BEFORE}", expect=vid, video="fallback"))
        out.append(dict(name=f"lobby-{vid}-fail-blank", q=f"slide={vid}&mock=1&still=1&videofail=blank&at={BEFORE}", expect=vid, video="fallback"))
    out.append(dict(name="lobby-offer-video-fail", q=f"slide=offer&mock=1&still=1&videofail=stall&at={BEFORE}", expect="offer", video="fallback"))
    # social: fixture posts (QA only; never shipped)
    for n in [0, 1, 3]:
        out.append(dict(name=f"lobby-social-{n}posts", q=f"slide=social&mock=1&still=1&social={n}&at={BEFORE}", expect="social"))
        out.append(dict(name=f"{STRIP_ROOM}-social-{n}posts", q=f"slide=social&mock=1&still=1&social={n}&at={BEFORE}&room={STRIP_ROOM}&castdemo=1", expect="social"))
    out.append(dict(name="lobby-social-2posts", q=f"slide=social&mock=1&still=1&social=2&at={BEFORE}", expect="social"))
    # season off: chrome lights gone, plain titles
    out.append(dict(name="lobby-reel-pool-season-off", q=f"slide=reel-pool&mock=1&still=1&at={SEASON_OFF}", expect="reel-pool", season=False))
    out.append(dict(name="lobby-community-12-30", q="slide=community&mock=1&still=1&at=2026-12-30T09:00", expect="community", season=True))
    # audio mode: "Now playing" line, no YouTube tile; rooms stay silent
    for sid in ["reel-pool", "reel-courtyards", "bigscreen", "weather", "greeting", "social", "visit"]:
        out.append(dict(name=f"lobby-audio-{sid}", q=f"slide={sid}&mock=1&still=1&audiotest=1&at={BEFORE}", expect=sid, audio=True))
    out.append(dict(name=f"{STRIP_ROOM}-audio-silent", q=f"slide=reel-pool&mock=1&still=1&audiotest=1&at={BEFORE}&room={STRIP_ROOM}&castdemo=1", expect="reel-pool", audio_silent=True))
    # longest real titles through the big-screen list, both modes
    for at in ["2026-12-11T12:00", "2026-12-24T09:00", "2026-12-26T09:00", "2026-12-18T09:00"]:
        out.append(dict(name=f"lobby-bigscreen-{at[5:10]}", q=f"slide=bigscreen&mock=1&still=1&at={at}", expect="bigscreen"))
        out.append(dict(name=f"leasing-bigscreen-{at[5:10]}", q=f"slide=bigscreen&mock=1&still=1&at={at}&room=leasing&castdemo=1", expect="bigscreen"))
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
    const isKB = (el.tagName === 'IMG' && el.closest('.photo')) || el.closest('.snow') || el.closest('#fest .garland') || el.closest('.feed .ig-post:not(.first)');
    if (!isKB && (r.left < S.left - 1 || r.top < S.top - 1 || r.right > S.right + 1 || r.bottom > S.bottom + 1))
      problems.push('escapes stage: ' + name(el) + ' ' + JSON.stringify([r.left, r.top, r.right, r.bottom].map(Math.round)));
    if (el.tagName === 'IMG' && !el.closest('.feed .ig-post:not(.first)') && !(el.complete && el.naturalWidth > 0)) problems.push('image failed: ' + el.src);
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
    for (let a = el.parentElement; a && a !== stage && !el.closest('.feed .ig-post:not(.first)'); a = a.parentElement) {
      const acs = getComputedStyle(a);
      if (acs.overflow === 'visible' && acs.overflowX === 'visible' && acs.overflowY === 'visible') continue;
      const ar = a.getBoundingClientRect();
      if (r.left < ar.left - 1 || r.top < ar.top - 1 || r.right > ar.right + 1 || r.bottom > ar.bottom + 1)
        problems.push('cut by ancestor: ' + name(el) + ' in ' + name(a).slice(0, 40));
    }
    if (el.closest('#slides') && el.closest('#slides') && blockers.some(b => hit(r, b)))
      problems.push('collides with tile/strip: ' + name(el));
    const np = document.getElementById('np-line');
    if (np && !np.hidden && el.closest('#slides') && hit(r, np.getBoundingClientRect()))
      problems.push('collides with now-playing line: ' + name(el));
    const fs = parseFloat(cs.fontSize);
    texts.push({ text: el.textContent.trim().slice(0, 40), cls: String(el.className), color: cs.color, fs, weight: +cs.fontWeight,
                 x: Math.round(r.left - S.left), y: Math.round(r.top - S.top), w: Math.round(r.width), h: Math.round(r.height) });
  }
  return { problems, texts, slide: document.body.getAttribute('data-slide'), held: document.body.getAttribute('data-held-available'),
           rest: !document.getElementById('rest').hidden, strip: !document.getElementById('cast-strip').hidden,
           tile: !document.getElementById('music-tile').hidden,
           np: !document.getElementById('np-line').hidden, npText: document.getElementById('np-title').textContent,
           audioEls: document.querySelectorAll('audio').length, audioState: document.body.getAttribute('data-audio'),
           video: document.body.getAttribute('data-video'), videos: document.querySelectorAll('#slides video').length,
           liveVideo: !!document.querySelector('#slides video.clip.live'),
           season: document.body.getAttribute('data-season'),
           lights: (() => { const l = document.getElementById('lights'); return !!l && getComputedStyle(l).display !== 'none' && l.children.length > 0; })(),
           ...festInfo(vis, S) };
}
"""

FEST_JS = r"""
function festInfo(vis, S) {
  const b = document.body, fest = document.getElementById('fest');
  const seasonalSel = '#fest, .snow, .holly, .wreath, .sparkles, .photo-veil, .mark, .ev-count, .count, .g-kick, #lights';
  const visibleSeasonal = [...document.querySelectorAll(seasonalSel)].filter(e => {
    if (e.id === 'lights') return vis(e) && e.children.length > 0;
    return vis(e) && e.getBoundingClientRect().width > 0;
  }).map(e => e.id ? '#' + e.id : String(e.className.baseVal !== undefined ? e.className.baseVal : e.className));
  const tile = document.getElementById('music-tile'), tcs = getComputedStyle(tile);
  // things decorations must never cover
  const guard = [];
  const walker = document.createTreeWalker(document.getElementById('stage'), NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent.trim() || !n.parentElement || n.parentElement.closest('#fest')) continue;
    if (!vis(n.parentElement)) continue;
    const rg = document.createRange(); rg.selectNodeContents(n);
    for (const r of rg.getClientRects()) if (r.width > 1 && r.height > 1) guard.push({ r, what: 'text "' + n.textContent.trim().slice(0, 30) + '"' });
  }
  for (const sel of ['#chrome .wordmark', '.qr', '#cast-code']) for (const e of document.querySelectorAll(sel)) if (vis(e)) guard.push({ r: e.getBoundingClientRect(), what: sel });
  const hits = [...document.querySelectorAll('#fest .hit, #slides .hit')].filter(e => vis(e));
  const covers = [];
  const strip = document.getElementById('cast-strip'), sr = strip.hidden ? null : strip.getBoundingClientRect();
  for (const hEl of hits) {
    const r = hEl.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
    const nm = String(hEl.getAttribute('class'));
    for (const g of guard) {
      const t = g.r;
      if (r.left < t.right - 2 && r.right > t.left + 2 && r.top < t.bottom - 2 && r.bottom > t.top + 2) covers.push(nm + ' covers ' + g.what);
    }
    if (sr && hEl.closest('#slides') && r.bottom > sr.top + 1 && r.top < sr.bottom) covers.push(nm + ' runs under the share strip');
  }
  const flakes = [...document.querySelectorAll('#slides .slide')].map(sl => sl.querySelectorAll('.snow i').length);
  return { fest: b.classList.contains('fest'), festFull: b.classList.contains('fest-full'), styleAttr: b.getAttribute('data-season-style'),
           festEl: !!fest, festOpacity: fest ? +getComputedStyle(fest).opacity : null, festNodes: fest ? fest.querySelectorAll('*').length : 0,
           visibleSeasonal, covers: [...new Set(covers)].slice(0, 12), flakes,
           classicBulbs: document.querySelectorAll('#lights g.bulb').length,
           festiveAny: document.querySelectorAll('#fest, .holly, .fsnow, .fest-greet, .row.holiday, .ev-count').length,
           tileStripe: tcs.borderImageSource !== 'none' };
}
"""
CHECK_JS = "() => {\n" + FEST_JS + "\n  return (" + CHECK_JS.strip() + ")();\n}"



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


def box_problems(shot, q):
    """No white, black or frozen box where the clip plays: the clip's area must hold a real picture."""
    img = np.asarray(Image.open(shot).convert("L")).astype(float)
    region = img[260:1000, 1360:1900] if "slide=offer" in q else img[300:640, 900:1900]
    out = []
    if region.std() < 6:
        out.append(f"clip area is a flat box (mean {region.mean():.0f}, std {region.std():.1f})")
    return out


def run(base, outdir, only, do_loop):
    os.makedirs(outdir, exist_ok=True)
    failures = []
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
        ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, device_scale_factor=1)
        for c in cases():
            if only and only not in c["name"]:
                continue
            page = ctx.new_page()
            errs = []
            page.on("console", lambda m, errs=errs: errs.append("console " + m.type + ": " + m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e, errs=errs: errs.append("pageerror: " + str(e)))
            # a clip whose request is cancelled because the slide fell back to its poster (or moved on) is not an error
            page.on("requestfailed", lambda r, errs=errs: None if (r.url.endswith(".mp4") and "ABORTED" in (r.failure or "")) else errs.append("request failed: " + r.url + " " + str(r.failure)))
            page.goto(base + "/lobby.html?" + c["q"], wait_until="load")
            try:
                if c.get("rest"):
                    page.wait_for_function("document.body.getAttribute('data-booted')==='1'", timeout=15000)
                else:
                    page.wait_for_function("!!document.body.getAttribute('data-slide')", timeout=15000)
            except Exception:
                errs.append("never rendered a slide")
            page.wait_for_timeout(400)
            if c.get("video"):
                try:
                    page.wait_for_function("['playing','fallback'].includes(document.body.getAttribute('data-video'))", timeout=9000)
                except Exception:
                    errs.append("video never reached playing or fallback")
                page.wait_for_timeout(900)
            if c.get("audio"):
                page.wait_for_timeout(1200)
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
            if "room=" not in c["q"] and not c.get("rest") and not c.get("audio") and not res["tile"]:
                probs.append("now-playing tile missing in lobby mock mode")
            if c.get("video") == "playing":
                if res["video"] != "playing" or not res["liveVideo"]:
                    probs.append(f'video should be playing, state={res["video"]} live={res["liveVideo"]}')
            if c.get("video") == "fallback":
                if res["video"] != "fallback":
                    probs.append(f'video should have fallen back to the poster, state={res["video"]}')
                if res["videos"]:
                    probs.append("a <video> element is still in the slide after fallback")
            if res["videos"] > 1:
                probs.append(f'{res["videos"]} <video> elements in the slides (max 1)')
            if c.get("novideo") and res["videos"]:
                probs.append("video.enabled off but a <video> is in the slide")
            st = c.get("style")
            fest_style = st in ("festive", "full")
            if c.get("season") is True and not (res["season"] and (res["lights"] if not fest_style else res["festEl"])):
                probs.append("season should be on (lights / garland in the chrome)")
            if c.get("season") is False and (res["season"] or res["lights"] or res["festiveAny"]):
                probs.append("season should be off after season.endsOn (no seasonal node)")
            if st == "classic":
                if res["fest"] or res["festFull"] or res["styleAttr"] or res["festiveAny"]:
                    probs.append(f'classic must add no festive node/class (fest={res["fest"]}, nodes={res["festiveAny"]})')
                if res["season"] and res["classicBulbs"] != CLASSIC_BULBS:
                    probs.append(f'classic lights changed: {res["classicBulbs"]} bulbs, expected {CLASSIC_BULBS}')
                if res["tileStripe"]:
                    probs.append("classic: music tile has a festive border")
            if fest_style and res["season"]:
                if not res["fest"] or res["styleAttr"] != st or res["festFull"] != (st == "full"):
                    probs.append(f'style {st} not applied (fest={res["fest"]}, full={res["festFull"]}, attr={res["styleAttr"]})')
                if res["festNodes"] < 5:
                    probs.append("festive decoration layer is empty")
            if res["slide"] == "offer":
                if res["visibleSeasonal"]:
                    probs.append("offer slide shows seasonal decoration: " + ", ".join(sorted(set(res["visibleSeasonal"])))[:200])
                if res["tileStripe"]:
                    probs.append("offer slide: music tile still festive")
            for cv in res["covers"]:
                probs.append("decoration " + cv)
            if any(n > 40 for n in res["flakes"]):
                probs.append(f'more than 40 snowflakes in a slide: {res["flakes"]}')
            if c.get("newyear") and fest_style:
                txt = " ".join(t["text"] for t in res["texts"])
                if "2027" not in txt:
                    probs.append("new-year greeting not shown in the Dec 26 window")
            if c.get("audio"):
                if res["tile"]:
                    probs.append("YouTube tile shown in audio mode")
                if not res["np"] or not res["npText"].strip():
                    probs.append("audio mode: 'Now playing' line missing")
                if res["audioEls"] != 1:
                    probs.append(f'audio mode: expected one <audio>, found {res["audioEls"]}')
            if c.get("audio_silent") and (res["audioEls"] or res["np"] or res["tile"]):
                probs.append("room mode must be silent (audio element / now-playing shown)")
            probs += v4_case_problems(page, c, res)
            probs += v5_case_problems(page, c, res)
            shot = os.path.join(outdir, c["name"] + ".png")
            page.screenshot(path=shot)
            if c.get("video") and np is not None:
                probs += box_problems(shot, c["q"])
            if not c.get("rest"):
                probs += contrast_problems(page, res["texts"])
            status = "PASS" if not probs else "FAIL"
            print(f'{status}  {c["name"]:<34} slide={res["slide"]}')
            for pr in probs:
                print("      - " + pr)
            if probs:
                failures.append(c["name"])
            page.close()

        if not only or "motion" in only:
            failures += motion_checks(browser, base, outdir)
        if not only or "v4" in only:
            failures += v4_suite(browser, base, outdir)
        if not only or "v5" in only:
            failures += v5_suite(browser, base, outdir)
        if not only or "v6" in only:
            failures += v6_suite(browser, base, outdir)
        if not only or "v7" in only:
            failures += v7_suite(browser, base, outdir)

        if do_loop and (not only or only == "loop"):   # --only loop: just the un-held loop runs
            for label, q, secs, need in [
                ("loop-fast", f"mock=1&at={BEFORE}&dwell=3", 150, None),
                ("loop-real", f"mock=1&at={BEFORE}", 125, None),
                ("loop-leasing", f"mock=1&at={BEFORE}&room=leasing&castdemo=1&dwell=3", 70, None),
                ("loop-season-off", f"mock=1&at={SEASON_OFF}&dwell=3", 80, None),   # v5: two more slides per loop
                ("loop-audio", f"mock=1&audiotest=1&at={BEFORE}&dwell=3", 40, None),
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
                        seen.add(s.split("-")[0] if (s.startswith("reel-") or s.startswith("video-")) else s)
                    nslides = page.evaluate("document.getElementById('slides').children.length")
                    if nslides > 2:
                        errs.append(f"{nslides} slides in the DOM")
                    nvid = page.evaluate("document.querySelectorAll('#slides video').length")
                    if nvid > 1:
                        errs.append(f"{nvid} <video> elements in the slides")
                    page.wait_for_timeout(500)
                # owner, 2026-12-10: thennow is out of every loop and bigscreen is out of the lobby loop (trimmed)
                kinds = {"reel", "offer", "community", "weather", "visit", "video", "greeting", "social",
                         "tonight", "week", "christmas", "games", "more", "history"}
                if "leasing" in label:
                    kinds = {"reel", "offer", "visit", "weather", "video", "greeting", "social", "more", "tonight", "history"}
                if label == "loop-real":
                    kinds = {"greeting", "reel", "tonight", "week", "video"}  # 125 s at real dwell covers the first 8 steps
                if label == "loop-season-off":
                    kinds = {"reel", "video", "social", "weather", "visit", "more", "history"}   # no offer, no events, no greeting in January
                    if "greeting" in seen:
                        errs.append("greeting shown after season.endsOn")
                if label == "loop-audio":
                    kinds = {"reel", "greeting", "tonight", "week", "video"}
                if label != "loop-season-off" and label != "loop-audio":
                    # no two event slides back to back in the loop
                    ev = {"tonight", "week", "christmas", "games", "bigscreen", "community"}
                    for a, b in zip(order, order[1:]):
                        if a in ev and b in ev:
                            errs.append(f"two event slides back to back: {a} > {b}")
                        if {a, b} == {"history", "thennow"}:
                            errs.append(f"history and then/now back to back: {a} > {b}")
                if label == "loop-audio":
                    # (v5 fix: this check sat in the branch above, so it ran on every loop but the audio one)
                    st = page.evaluate("[document.querySelectorAll('audio').length, document.getElementById('np-line').hidden, window.__lobbyMusic && window.__lobbyMusic()]")
                    if st[0] != 1 or st[1]:
                        errs.append(f"audio mode not playing after the loop: {st}")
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


ANIM_JS = r"""
() => {
  const run = document.getAnimations().filter(a => a.playState === 'running');
  const targets = new Set(run.map(a => a.effect && a.effect.target).filter(Boolean));
  const snow = [...targets].filter(t => t.closest && t.closest('.snow')).length;
  const glow = [...targets].filter(t => t.classList && t.classList.contains('glow')).length;
  const snowShown = [...document.querySelectorAll('.snow')].some(s => getComputedStyle(s).display !== 'none');
  return { total: targets.size, snow, glow, snowShown, slides: document.querySelectorAll('#slides .slide').length };
}
"""


def motion_checks(browser, base, outdir):
    """Motion running (no ?still): count animated nodes per style; reduced motion freezes it."""
    fails = []
    for reduced in [False, True]:
        ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, device_scale_factor=1,
                                  reduced_motion="reduce" if reduced else "no-preference")
        for st in ["classic", "festive", "full"]:
            for sid in ["greeting", "reel-pool", "bigscreen"]:
                page = ctx.new_page()
                page.goto(base + f"/lobby.html?slide={sid}&mock=1&at={BEFORE}&style={st}", wait_until="load")
                page.wait_for_function("!!document.body.getAttribute('data-slide')", timeout=15000)
                page.wait_for_timeout(2500)
                a = page.evaluate(ANIM_JS)
                probs = []
                if not reduced:
                    # a held slide has one slide in the DOM; a cross-fade briefly holds two, so the
                    # worst case adds one more slide's snow (and its photo drift)
                    worst = a["total"] + a["snow"] + 1
                    if worst > 120:
                        probs.append(f"animated nodes {a['total']} (+{a['snow'] + 1} in a cross-fade) over 120")
                    if a["snow"] > 40:
                        probs.append(f"{a['snow']} flakes animating in one slide")
                    if st != "classic" and a["glow"] == 0:
                        probs.append("no bulb twinkle running")
                    if sid == "reel-pool" and st == "full":
                        page.screenshot(path=os.path.join(outdir, f"motion-{st}-{sid}.png"))
                else:
                    if a["glow"] or a["snow"] or a["snowShown"]:
                        probs.append(f"reduced motion: twinkle {a['glow']}, snow animating {a['snow']}, snow shown {a['snowShown']}")
                label = f"motion-{'reduced-' if reduced else ''}{st}-{sid}"
                print(f'{"PASS" if not probs else "FAIL"}  {label:<34} animated={a["total"]} glow={a["glow"]} snow={a["snow"]}')
                for pr in probs:
                    print("      - " + pr)
                if probs:
                    fails.append(label)
                page.close()
        ctx.close()
    return fails


# ---------------------------------------------------------------------------- v4 (2026-12-10)

V4_JS = r"""
() => {
  const txt = [...document.querySelectorAll('#stage *')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
    .map(e => e.textContent.trim()).join(' | ');
  const phone = document.querySelector('#slides .slide.on .phone') || document.querySelector('#slides .phone');
  const slide = document.querySelector('#slides .slide.on') || document.querySelector('#slides .slide:last-child');
  const caps = slide ? [...slide.querySelectorAll('.cap, .cap-label, .cap-line')] : [];
  const emptyBoxes = slide ? [...slide.querySelectorAll('.cap-label-t, .cap-line, .h-display, .t-title, .drow-title, .wrow-title, .more-t, .ig-handle')]
    .filter(e => !e.textContent.trim()).map(e => e.className) : [];
  const first = phone ? phone.querySelector('.ig-post.first') : null, scr = phone ? phone.querySelector('.phone-screen') : null;
  let firstFits = true;
  if (first && scr) { const a = first.getBoundingClientRect(), b = scr.getBoundingClientRect(); firstFits = a.top >= b.top - 1 && a.left >= b.left - 1 && a.right <= b.right + 1 && a.top + 704 <= b.bottom + 160; }
  return { text: txt, posts: document.querySelectorAll('.feed .ig-post').length, phoneText: phone ? phone.textContent : '',
           caps: caps.length, emptyBoxes, firstFits, pager: (slide && slide.querySelector('.pager-t')) ? slide.querySelector('.pager-t').textContent : '',
           bare: slide ? slide.classList.contains('bare') : false, chromeHidden: document.body.classList.contains('bare-slide'),
           seasonAttr: document.body.getAttribute('data-season') };
}
"""


def v4_case_problems(page, c, res):
    probs = []
    if not c["name"].startswith("v4-") and res.get("slide") not in ("social",) + tuple(NEW):
        pass
    v = page.evaluate(V4_JS)
    if "pizza" in v["text"].lower():
        probs.append('the word "pizza" is on screen')
    # (the offer slide carries the website's offer wording verbatim and is exempt)
    if res.get("slide") != "offer" and " free" in (" " + v["text"].lower().replace("free twilight yoga", "")):
        probs.append('"free" on screen outside an event title')
    if res.get("slide") == "social":
        if v["posts"] > 3:
            probs.append(f'{v["posts"]} posts in the DOM (max 3)')
        import re
        if re.search(r"\d", v["phoneText"]):
            probs.append("digits on the phone (counts/dates are banned): " + v["phoneText"][:80])
        if not v["firstFits"]:
            probs.append("the top post does not sit inside the phone screen")
    if res.get("slide") == "video-promo":
        if v["caps"] or not v["bare"]:
            probs.append(f'promo slide carries page text boxes (caps={v["caps"]}, bare={v["bare"]})')
        if not v["chromeHidden"]:
            probs.append("promo slide: wordmark/clock should step aside")
    elif v["chromeHidden"]:
        probs.append("wordmark/clock hidden on a slide that has words")
    if v["emptyBoxes"]:
        probs.append("empty text boxes: " + ", ".join(v["emptyBoxes"][:5]))
    return probs


def load_events():
    with open(os.path.join(HERE, "events.json")) as f:
        return json.load(f)["events"]


def upcoming(evs, at, kinds):
    out = []
    for e in evs:
        if e["kind"] not in kinds:
            continue
        end = e.get("end") or e["start"]
        if end > at:
            out.append(e)
    return sorted(out, key=lambda e: e["start"])


def expected(kind, at):
    evs = load_events()
    if kind == "games":
        return [e["title"] for e in upcoming(evs, at, ["sports"])]
    if kind == "christmas":
        return [e["title"] for e in upcoming(evs, at, ["movie"]) if "christmas" in (e.get("series") or "").lower()]
    if kind == "week":
        import datetime
        d0 = datetime.date.fromisoformat(at[:10])
        end = (d0 + datetime.timedelta(days=6)).isoformat()
        return [e["title"] for e in upcoming(evs, at, ["movie", "sports"]) if e["start"][:10] <= end]
    return []


TITLES_JS = r"""
() => [...document.querySelectorAll('#slides .slide .wrow-title, #slides .slide .drow-title')].map(e => e.textContent.trim())
"""


def open_page(ctx, url, errs):
    page = ctx.new_page()
    page.on("console", lambda m: errs.append("console: " + m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
    page.goto(url, wait_until="load")
    page.wait_for_function("!!document.body.getAttribute('data-slide')", timeout=15000)
    page.wait_for_timeout(400)
    return page


def v4_suite(browser, base, outdir):
    fails = []
    ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, device_scale_factor=1)

    def report(label, probs, info=""):
        print(f'{"PASS" if not probs else "FAIL"}  {label:<34} {info}')
        for pr in probs[:12]:
            print("      - " + pr)
        if probs:
            fails.append(label)

    # 1. config: no pizza anywhere, the offer untouched, the package-room entry flagged
    probs = []
    for fn in ["lobby.json", "social.json", "events.json"]:
        with open(os.path.join(HERE, fn)) as f:
            if "pizza" in f.read().lower():
                probs.append(f'"pizza" in {fn}')
    with open(os.path.join(HERE, "lobby.json")) as f:
        cfg = json.load(f)
    off = cfg["offer"]
    if off["headline"] != "No rent *until* 2027." or off["endsOn"] != "2026-12-15":
        probs.append("offer wording or dates changed")
    pk = [r for r in cfg["reel"] if "package" in r["id"]]
    if pk and not all(r.get("_confirm") for r in pk):
        probs.append("package-room reel entry is not flagged _confirm")
    if cfg["season"].get("style") != "festive":
        probs.append("season.style should stay festive")
    vids = cfg["video"]["slides"]
    if [v["id"] for v in vids] != ["pool", "courtyard-play", "clubhouse", "promo"]:
        probs.append("video slides list changed")
    seq = cfg["sequence"]["lobby"]
    ev = {"tonight", "week", "christmas", "games", "bigscreen", "community"}
    for a, b in zip(seq + seq[:1], seq[1:] + seq[:1]):
        if a in ev and b in ev:
            probs.append(f"lobby sequence has {a} > {b}")
    if seq.count("video") != 2:
        probs.append("lobby sequence should hold two video slots")
    report("v4-config", probs)

    # 2. paged slides: every page, pages together hold exactly the expected showings, marker right
    for mode in ["", f"&room={STRIP_ROOM}&castdemo=1"]:
        for kind, at in [("week", "2026-12-10T19:00"), ("week", "2026-12-17T19:00"), ("week", "2026-12-24T09:00"), ("week", "2026-12-28T09:00"),
                         ("christmas", "2026-12-10T19:00"), ("christmas", "2026-12-19T12:00"), ("games", "2026-12-10T19:00"), ("games", "2026-12-24T09:00")]:
            errs, seen, probs, n = [], [], [], None
            p = 1
            while True:
                page = open_page(ctx, f"{base}/lobby.html?slide={kind}&mock=1&still=1&page={p}&at={at}{mode}", errs)
                if mode:
                    page.wait_for_timeout(300)
                titles = page.evaluate(TITLES_JS)
                pg = page.evaluate("(document.querySelector('#slides .pager-t')||{}).textContent || ''")
                res = page.evaluate(CHECK_JS)
                probs += [x for x in res["problems"]]
                page.close()
                m = pg.split(" of ")
                n = int(m[1]) if len(m) == 2 else 1
                if pg and int(m[0]) != p:
                    probs.append(f"page {p} shows marker {pg}")
                seen += titles
                if p >= n or p > 12:
                    break
                p += 1
            exp = expected(kind, at)
            if seen != exp:
                probs.append(f"pages hold {len(seen)} rows, expected {len(exp)}: missing {[t for t in exp if t not in seen][:4]}")
            report(f"v4-pages-{kind}-{at[5:10]}{'-room' if mode else ''}", probs + errs, f"{n} page(s), {len(seen)} rows")

    # 3. the phone: steps, recycles, never more than 3 posts, carries on next visit
    errs = []
    page = open_page(ctx, f"{base}/lobby.html?slide=social&mock=1&at=2026-12-10T19:00", errs)
    samples, firsts = [], []
    for i in range(30):
        samples.append(page.evaluate("document.querySelectorAll('.feed .ig-post').length"))
        firsts.append(page.evaluate("(() => { const f = document.querySelector('.feed .ig-post.first .ig-img img'); return f ? f.getAttribute('src') : ''; })()"))
        page.wait_for_timeout(500)
    anim = page.evaluate("document.getAnimations().filter(a => a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('.feed')).length")
    page.close()
    probs = []
    if max(samples) > 3:
        probs.append(f"up to {max(samples)} posts in the DOM")
    distinct = [x for i, x in enumerate(firsts) if x and (i == 0 or x != firsts[i - 1])]
    if len(distinct) < 3:
        probs.append(f"the feed did not step through posts: {distinct}")
    report("v4-instagram-scroll", probs + errs, f"posts seen at the top: {len(distinct)}; feed animations now {anim}")
    # reduced motion: no stepping
    rctx = browser.new_context(viewport={"width": 1920, "height": 1080}, reduced_motion="reduce")
    errs = []
    page = open_page(rctx, f"{base}/lobby.html?slide=social&mock=1&at=2026-12-10T19:00", errs)
    a0 = page.evaluate("document.querySelector('.feed .ig-post.first .ig-img img').getAttribute('src')")
    page.wait_for_timeout(6000)
    a1 = page.evaluate("document.querySelector('.feed .ig-post.first .ig-img img').getAttribute('src')")
    page.close(); rctx.close()
    report("v4-instagram-reduced-motion", (["feed stepped under reduced motion"] if a0 != a1 else []) + errs)
    # empty posts: the simple card (fixture social=0)
    errs = []
    page = open_page(ctx, f"{base}/lobby.html?slide=social&mock=1&still=1&social=0&at=2026-12-10T19:00", errs)
    st = page.evaluate("[!!document.querySelector('.social.follow'), document.querySelectorAll('.phone').length]")
    page.close()
    report("v4-instagram-empty-fallback", ([] if st == [True, 0] else [f"no-posts fallback wrong: {st}"]) + errs)

    # 4. music: stubbed YT.Player
    def music_run(seed, at, actions):
        c2 = browser.new_context(viewport={"width": 1920, "height": 1080})
        c2.add_init_script(f"(() => {{ let s = {seed}; for (let i = 0; i < 12; i++) s = (s * 16807) % 2147483647; Math.random = () => {{ s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }}; }})();")
        pg = c2.new_page(); e2 = []
        pg.on("pageerror", lambda e: e2.append(str(e)))
        hold = "" if at.endswith("T23:30") else "&slide=reel-pool"     # a held slide counts as on-hours
        pg.goto(f"{base}/lobby.html?mock=1&ytstub=1&still=1{hold}&at={at}", wait_until="load")
        pg.wait_for_function("document.body.getAttribute('data-booted')==='1'", timeout=15000)
        pg.wait_for_timeout(1800)
        out = {"first": pg.evaluate("window.__lobbyMusic()"), "calls": None}
        for act in actions:
            pg.evaluate(f"window.__ytStub.{act}()")
            pg.wait_for_timeout(3600)
        out["after"] = pg.evaluate("window.__lobbyMusic()")
        out["calls"] = pg.evaluate("window.__ytCalls")
        pg.close(); c2.close()
        return out, e2

    probs, picked, errs = [], set(), []
    for seed in [3, 11, 29, 47, 101]:
        r, e2 = music_run(seed, "2026-12-10T12:00", [])
        errs += e2
        f = r["first"]
        picked.add(f.get("listIndex"))
        calls = r["calls"]
        at_calls = [c for c in calls if c["m"] == "playVideoAt"]
        if f.get("lists") != 3:
            probs.append(f"seed {seed}: expected 3 lists, saw {f.get('lists')}")
        if not any(c["m"] == "setShuffle" and c["a"] == [True] for c in calls):
            probs.append(f"seed {seed}: shuffle never turned on")
        if len(at_calls) != 1 or not (0 <= at_calls[0]["a"][0] < 12):
            probs.append(f"seed {seed}: random start index wrong: {at_calls}")
        if not any(c["m"] == "setOption" and c["a"][:1] == ["captions"] for c in calls):
            probs.append(f"seed {seed}: captions not switched off")
        if f.get("startIndex") is None or f.get("url", "").find("PLqaStub") < 0:
            probs.append(f"seed {seed}: __lobbyMusic does not report the list: {f}")
    if len(picked) < 2:
        probs.append(f"the same list was picked on every load: {picked}")
    starts = set()
    for seed in [5, 977, 31337, 4242]:
        r, e2 = music_run(seed, "2026-12-10T12:00", [])
        starts.add(tuple(c["a"][0] for c in r["calls"] if c["m"] == "playVideoAt"))
    if len(starts) < 2:
        probs.append(f"start index never varies: {starts}")
    report("v4-music-random-list-and-start", probs + errs, f"lists picked {sorted(picked)}; starts {sorted(starts)}")

    r, errs = music_run(17, "2026-12-10T12:00", ["end"])
    first, after = r["first"], r["after"]
    probs = []
    if after.get("switches") != 1 or after.get("listIndex") == first.get("listIndex"):
        probs.append(f"list end did not hand over to another list: {first.get('listIndex')} -> {after.get('listIndex')} (switches {after.get('switches')})")
    if not any(c["m"] == "destroy" for c in r["calls"]):
        probs.append("old player not destroyed on hand-over")
    report("v4-music-list-end-rollover", probs + errs, f"list {first.get('listIndex')} -> {after.get('listIndex')}")

    r, errs = music_run(23, "2026-12-10T12:00", ["error", "error"])
    first, after = r["first"], r["after"]
    probs = []
    if after.get("listIndex") == first.get("listIndex") or (after.get("switches") or 0) < 1:
        probs.append(f"two errors did not move to another list: {first.get('listIndex')} -> {after.get('listIndex')}")
    report("v4-music-error-rollover", probs + errs, f"list {first.get('listIndex')} -> {after.get('listIndex')}")

    r, errs = music_run(31, "2026-12-10T23:30", [])
    plays = [c for c in r["calls"] if c["m"] in ("playVideo", "playVideoAt")]
    probs = []
    if plays:
        probs.append(f"music started while the rest screen was up: {plays}")
    if not any(c["m"] == "pauseVideo" for c in r["calls"]):
        probs.append("player not paused on the rest screen")
    report("v4-music-rest-screen-silent", probs + errs)

    ctx.close()
    return fails



# ---------------------------------------------------------------- v5 (2026-12-10)
HISTORY_DENY = ["clemens", "1982", "27 seasons", "26 seasons", "twenty-seven", "twenty-six", "before or since", "christy", "manny",
                "1939", "lounge chair", "lounge-chair", "60,000", "60,747", "attendance"]

V5_JS = r"""
() => {
  const slide = document.querySelector('#slides .slide.on') || document.querySelector('#slides .slide:last-child');
  if (!slide) return null;
  const R = e => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
  const vis = e => { for (let x = e; x && x !== document.body; x = x.parentElement) { const cs = getComputedStyle(x); if (x.hidden || cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false; } return true; };
  const get = sel => { const e = document.querySelector(sel); return e && vis(e) ? R(e) : null; };
  const words = [];
  const walker = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent.trim() || !vis(n.parentElement)) continue;
    const rg = document.createRange(); rg.selectNodeContents(n);
    for (const r of rg.getClientRects()) if (r.width > 1 && r.height > 1) words.push({ l: r.left, t: r.top, r: r.right, b: r.bottom, s: n.textContent.trim().slice(0, 30), inPrint: !!n.parentElement.closest('.print, .tn-panel') });
  }
  const prints = [...slide.querySelectorAll('.print')].map(e => ({ box: R(e), img: e.querySelector('img'), src: (e.querySelector('img') || {}).src || '' }))
    .map(p => ({ box: p.box, ok: !!(p.img && p.img.complete && p.img.naturalWidth > 0), src: p.src, nw: p.img ? p.img.naturalWidth : 0, dw: p.img ? p.img.getBoundingClientRect().width : 0 }));
  const panels = [...slide.querySelectorAll('.tn-panel')].map(e => ({ box: R(e), ok: !![...e.querySelectorAll('img')].every(i => i.complete && i.naturalWidth > 0), tag: (e.querySelector('.tn-tag') || {}).textContent || '' }));
  const fest = document.getElementById('fest');
  const sideVisible = fest ? [...fest.querySelectorAll('.f-side, .f-drift, .fside')].filter(e => +getComputedStyle(e).opacity > 0.01).length : 0;
  const phone = slide.querySelector('.phone');
  const cap = slide.querySelector('.ig-post.first .ig-cap');
  return {
    cls: slide.className, text: slide.innerText, words,
    prints, panels, snow: slide.querySelectorAll('.snow i').length, sideVisible,
    tile: get('#music-tile'), clock: get('#chrome .clock'), wordmark: get('#chrome .wordmark'), strip: get('#cast-strip'),
    np: get('#np-line'), phone: phone ? R(phone) : null, capFs: cap ? parseFloat(getComputedStyle(cap).fontSize) * (phone ? phone.getBoundingClientRect().width / phone.offsetWidth : 1) : 0,
    handleFs: (() => { const e = slide.querySelector('.ig-post.first .ig-handle'); return e && phone ? parseFloat(getComputedStyle(e).fontSize) * phone.getBoundingClientRect().width / phone.offsetWidth : 0; })(),
    cap: (() => { const e = slide.querySelector('.cap'); return e ? R(e) : null; })(),
    label: (() => { const e = slide.querySelector('.cap-label'); return e ? e.textContent : ''; })(),
    line: (() => { const e = slide.querySelector('.cap-line'); return e ? e.textContent : ''; })(),
    anims: document.getAnimations().filter(a => a.playState === 'running' && a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('.print'))
      .map(a => { const k = a.effect.getKeyframes(); return [...new Set(k.flatMap(f => Object.keys(f).filter(x => !['offset', 'easing', 'composite', 'computedOffset'].includes(x))))]; })
  };
}
"""


def _hit(a, b, pad=0):
    return a and b and a["l"] < b["r"] - 1 + pad and a["r"] > b["l"] + 1 - pad and a["t"] < b["b"] - 1 + pad and a["b"] > b["t"] + 1 - pad


def v5_case_problems(page, c, res):
    slide = res.get("slide") or ""
    if slide not in ("history", "thennow", "social") + tuple(V5_REEL):
        return []
    v = page.evaluate(V5_JS)
    if not v:
        return ["v5: no slide to inspect"]
    probs = []
    low = v["text"].lower()
    blockers = [("music tile", v["tile"]), ("clock", v["clock"]), ("wordmark", v["wordmark"]), ("share strip", v["strip"]), ("now-playing line", v["np"])]
    if slide == "history":
        for d in HISTORY_DENY:
            if d in low:
                probs.append(f'history text carries the denied "{d}"')
        if not v["prints"]:
            probs.append("history slide has no prints")
        for p in v["prints"]:
            if not p["ok"]:
                probs.append("print image failed: " + p["src"])
            for nm, b in blockers:
                if _hit(p["box"], b):
                    probs.append(f"a print collides with the {nm}: {p['src'].split('/')[-1]}")
            if p["box"]["l"] < 0 or p["box"]["t"] < 0 or p["box"]["r"] > 1920 or p["box"]["b"] > 1080:
                probs.append("a print leaves the stage: " + p["src"].split("/")[-1])
            # small archive prints are never shown larger than their pixels (no stretched full-bleed)
            if p["nw"] and p["nw"] <= 700 and p["dw"] > p["nw"] * 1.45:
                probs.append(f"a small print is enlarged {p['dw'] / p['nw']:.2f}x: {p['src'].split('/')[-1]}")
        for w in v["words"]:
            if any(_hit(w, p["box"]) for p in v["prints"]):
                probs.append(f'words over a print: "{w["s"]}"')
        if v["snow"]:
            probs.append(f'{v["snow"]} snowflakes over the history prints')
        if v["sideVisible"]:
            probs.append("side garland, side bulbs or snowdrift still showing on a history slide")
        if "Before The Jade" not in v["text"]:
            probs.append('history kicker "Before The Jade" missing')
    if slide == "thennow":
        import re
        if re.search(r"\d|\$", v["text"]):
            probs.append("digits or money on a then/now slide: " + v["text"][:80])
        for d in ["renovat", "built", "year", "%", "million"]:
            if d in low:
                probs.append(f'then/now text carries "{d}"')
        tags = [p["tag"].strip() for p in v["panels"]]
        if tags != ["Then", "Now"]:
            probs.append(f"then/now labels wrong: {tags}")
        for p in v["panels"]:
            if not p["ok"]:
                probs.append("then/now photo failed")
            for nm, b in blockers:
                if _hit(p["box"], b):
                    probs.append(f"a then/now photo collides with the {nm}")
        for w in v["words"]:
            if not w["inPrint"] and any(_hit(w, p["box"]) for p in v["panels"]):
                probs.append(f'words over a then/now photo: "{w["s"]}"')
        if v["snow"]:
            probs.append("snow over the then/now photos")
    if slide == "reel-storage":
        if "optional" not in (v["label"] + " " + v["line"]).lower():
            probs.append('storage lockers scene does not say "Optional"')
        for d in ["included", "free", "$", "sq", "size"]:
            if d in low:
                probs.append(f'storage lockers scene carries "{d}"')
    if slide == "reel-laundry" and "in-unit" not in v["line"].lower():
        probs.append('laundry scene must say "In-unit" (owner wording, 2026-12-10)')
    if slide == "reel-phone-key":
        if "phone" not in v["line"].lower() or "key" not in v["line"].lower():
            probs.append("phone-key line strays from the approved wording")
    if slide == "social" and v["phone"]:
        ph = v["phone"]
        room = "room=" in c["q"]
        for nm, b in blockers:
            if _hit(ph, b, 4):
                probs.append(f"the phone collides with the {nm}")
        if not room and not (0.80 * 1080 <= ph["h"] <= 0.885 * 1080):
            probs.append(f"phone height {ph['h']:.0f}px is not 80-88% of the stage in lobby mode")
        if room and v["strip"] and ph["b"] > v["strip"]["t"] - 8:
            probs.append("the phone runs into the share strip")
        if ph["t"] < 0 or ph["b"] > 1080:
            probs.append("the phone leaves the stage")
        if v["capFs"] and v["capFs"] < 23:
            probs.append(f"phone caption only {v['capFs']:.1f}px on screen")
    return probs


def v5_suite(browser, base, outdir):
    fails = []
    ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, device_scale_factor=1)

    def report(label, probs, info=""):
        print(f'{"PASS" if not probs else "FAIL"}  {label:<34} {info}')
        for pr in probs[:12]:
            print("      - " + pr)
        if probs:
            fails.append(label)

    with open(os.path.join(HERE, "lobby.json")) as f:
        raw = f.read()
    cfg = json.loads(raw)
    # 1. config: the deny list in the history copy, the sequences, the reel entries
    probs = []
    hist_txt = json.dumps({k: v for k, v in cfg["history"].items() if k != "_note"}, ensure_ascii=False).lower()
    for d in HISTORY_DENY:
        if d in hist_txt:
            probs.append(f'lobby.json history carries the denied "{d}"')
    if "red sox holiday inn" in hist_txt or "this building was" in hist_txt or "this hotel" in hist_txt:
        probs.append("history copy states the building was the Red Sox hotel as fact")
    ev = {"tonight", "week", "christmas", "games", "bigscreen", "community"}
    for mode, seq in cfg["sequence"].items():
        nh, nt = seq.count("history"), seq.count("thennow")
        # owner, 2026-12-10: then-and-now is out of every loop ("doesn't help sell to renter prospects"); history once
        if (nh, nt) != (1, 0):
            probs.append(f"{mode}: history x{nh}, thennow x{nt} (want history once, thennow never)")
            continue
        for a, b in zip(seq, seq[1:] + seq[:1]):
            if a in ev and b in ev:
                probs.append(f"{mode}: event slides back to back {a} > {b}")
    ids = [r["id"] for r in cfg["reel"]]
    for need in ["storage", "phone-key", "laundry"]:
        if need not in ids:
            probs.append(f"reel entry {need} missing")
    pk = [r for r in cfg["reel"] if r["id"] == "package-room"]
    if pk and (pk[0].get("label") != "Package Room" or pk[0].get("photo") != "package-room.jpg" or not pk[0].get("_confirm")):
        probs.append("package-room entry changed")
    for r in cfg["reel"]:
        if r["id"] == "storage" and "optional" not in (r["label"] + r["line"]).lower():
            probs.append("storage entry must say Optional")
    for fn in [p2["photo"] for s2 in cfg["history"]["slides"] for p2 in s2["prints"]] + [x for p3 in cfg["thennow"]["pairs"] for x in (p3["then"], p3["now"])]:
        fp = os.path.join(HERE, "photos", fn)
        if not os.path.exists(fp):
            probs.append("missing photo " + fn)
        elif np is not None:
            im = Image.open(fp)
            if im.width > 1920:
                probs.append(f"{fn} is {im.width}px wide (max 1920)")
    report("v5-config", probs, f"{len(cfg['history']['slides'])} history slides, {len(cfg['thennow']['pairs'])} then/now pairs")

    # 2. rotation: each ?page shows a different slide, and the pages together cover every entry
    for kind, key, sub in [("history", "history", "slides"), ("thennow", "thennow", "pairs")]:
        errs, seen = [], []
        n = len(cfg[key][sub])
        for pg in range(1, n + 1):
            page = open_page(ctx, f"{base}/lobby.html?slide={kind}&page={pg}&mock=1&still=1&at=2026-12-10T19:00", errs)
            seen.append(page.evaluate("(document.querySelector('#slides .slide.on')||{}).className || ''"))
            page.close()
        want = [("hist-" if kind == "history" else "tn-") + x["id"] for x in cfg[key][sub]]
        got = [next((w for w in want if w in s2.split()), "?") for s2 in seen]
        report(f"v5-rotation-{kind}", ([f"pages show {got}, want {want}"] if got != want else []) + errs, " > ".join(got))

    # 3. one per visit in the real loop: a page whose loop is only history and thennow (QA-only sequence override)
    errs = []
    c2 = browser.new_context(viewport={"width": 1920, "height": 1080})
    def route(rt):
        resp = rt.fetch()
        body = json.loads(resp.text())
        for m in body["sequence"]:
            body["sequence"][m] = ["history", "reel", "thennow", "reel"]
        rt.fulfill(response=resp, body=json.dumps(body), headers={**resp.headers, "content-type": "application/json"})
    c2.route("**/lobby/lobby.json*", route)
    page = c2.new_page()
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(f"{base}/lobby.html?mock=1&at=2026-12-10T19:00&dwell=2", wait_until="load")
    order, t0 = [], time.time()
    while time.time() - t0 < 60:
        cls = page.evaluate("(() => { const s = document.querySelector('#slides .slide.on'); return s ? s.className : ''; })()")
        tag = next((t for t in cls.split() if t.startswith("hist-") or t.startswith("tn-")), None)
        if ("history" in cls.split() or "thennow" in cls.split()) and tag and (not order or order[-1] != tag):
            order.append(tag)
        page.wait_for_timeout(300)
    page.close(); c2.close()
    probs = []
    h_seen = [t for t in order if t.startswith("hist-")]
    t_seen = [t for t in order if t.startswith("tn-")]
    nh, nt = len(cfg["history"]["slides"]), len(cfg["thennow"]["pairs"])
    if len(set(h_seen[:nh])) < min(nh, len(h_seen)) or len(h_seen) < 2:
        probs.append(f"history did not rotate one per visit: {h_seen}")
    if len(set(t_seen[:nt])) < min(nt, len(t_seen)) or len(t_seen) < 2:
        probs.append(f"then/now did not rotate one per visit: {t_seen}")
    report("v5-rotation-loop", probs + errs, " > ".join(order[:10]))

    # 4. motion: prints animate transform/opacity only; frozen under reduced motion and ?still
    for reduced in [False, True]:
        rc = browser.new_context(viewport={"width": 1920, "height": 1080}, reduced_motion="reduce" if reduced else "no-preference")
        errs = []
        page = open_page(rc, f"{base}/lobby.html?slide=history&page=2&mock=1&at=2026-12-10T19:00", errs)
        page.wait_for_timeout(100)
        v = page.evaluate(V5_JS)
        page.close(); rc.close()
        props = sorted(set(x for a in v["anims"] for x in a))
        probs = []
        if reduced and v["anims"]:
            probs.append(f"prints still animating under reduced motion: {props}")
        if not reduced and any(x not in ("transform", "opacity") for x in props):
            probs.append(f"prints animate more than transform/opacity: {props}")
        report(f"v5-motion{'-reduced' if reduced else ''}", probs + errs, f"print animations {len(v['anims'])} {props}")
    errs = []
    page = open_page(ctx, f"{base}/lobby.html?slide=history&page=2&mock=1&still=1&at=2026-12-10T19:00", errs)
    v = page.evaluate(V5_JS); page.close()
    report("v5-motion-still", ([f"prints animating under ?still: {v['anims']}"] if v["anims"] else []) + errs)
    ctx.close()
    return fails


# ---------------------------------------------------------------- v6 (2026-12-10)
def v6_suite(browser, base, outdir):
    """The preview flag, the inventory helper against the real loop, the pergola photo swap and
    music with four single videos."""
    fails = []
    ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, device_scale_factor=1)

    def report(label, probs, info=""):
        print(f'{"PASS" if not probs else "FAIL"}  {label:<34} {info}')
        for pr in probs[:12]:
            print("      - " + pr)
        if probs:
            fails.append(label)

    # 1. ?preview=1: no music player, no <video>, no service worker, no share receiver
    SILENT_JS = """async () => ({
        yt: !!document.querySelector('script[src*="youtube.com"], iframe[src*="youtube"]') || !!window.YT,
        tile: !document.getElementById('music-tile').hidden,
        videos: document.querySelectorAll('video:not(#cast-video)').length,
        cast: !!document.querySelector('script[src*="cast/"]'),
        sw: navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : 0,
        audio: document.querySelectorAll('audio').length,
        slide: document.body.getAttribute('data-slide') })"""
    for label, q, wait_video in [
        ("v6-preview-flag-lobby", "mock=1&preview=1&still=1&at=2026-12-10T19:00", False),
        ("v6-preview-flag-video", "mock=1&preview=1&still=1&slide=video-pool&at=2026-12-10T19:00", True),
        ("v6-preview-flag-offer", "mock=1&preview=1&still=1&slide=offer&at=2026-12-10T12:00", True),
        ("v6-preview-flag-room", "mock=1&preview=1&still=1&room=conference&at=2026-12-10T19:00", False),
        ("v6-preview-flag-strip-room", f"mock=1&preview=1&still=1&room={STRIP_ROOM}&at=2026-12-10T19:00", False),
        ("v6-preview-flag-live-view", "mock=1&preview=1&slide=reel-pool&at=2026-12-10T19:00", False),
    ]:
        c2 = browser.new_context(viewport={"width": 1920, "height": 1080})
        errs = []
        page = open_page(c2, f"{base}/lobby.html?{q}", errs)
        page.wait_for_timeout(4500 if wait_video else 2500)
        st = page.evaluate(SILENT_JS)
        page.close(); c2.close()
        probs = []
        if st["yt"] or st["tile"] or st["audio"]:
            probs.append(f"music player present: {st}")
        if st["videos"]:
            probs.append(f"<video> present under preview+still: {st}")
        if st["cast"]:
            probs.append("share receiver loaded")
        if st["sw"]:
            probs.append("service worker registered")
        report(label, probs + errs, f"slide={st['slide']}")
    # the TV page without the flag still behaves as before: video plays, room loads its receiver
    errs = []
    page = open_page(ctx, f"{base}/lobby.html?mock=1&still=1&slide=video-pool&at=2026-12-10T19:00", errs)
    try:
        page.wait_for_function("['playing','fallback'].includes(document.body.getAttribute('data-video'))", timeout=9000)
    except Exception:
        errs.append("video never started without the preview flag")
    page.close()
    report("v6-no-flag-video-unchanged", errs)

    # 2. inventory helper == what the loop really plays (one full pass from the top)
    for label, q, room in [
        ("v6-inventory-lobby-dec10", "at=2026-12-10T19:00", ""),
        ("v6-inventory-lobby-jan15", "at=2027-01-15T12:00", ""),
        ("v6-inventory-conference-dec10", "at=2026-12-10T19:00&room=conference", "conference"),
        ("v6-inventory-leasing-dec28", "at=2026-12-28T11:00&room=leasing", "leasing"),
    ]:
        errs = []
        page = ctx.new_page()
        page.on("pageerror", lambda e, errs=errs: errs.append(str(e)))
        page.goto(f"{base}/lobby.html?mock=1&novideo=1&dwell=2&{q}", wait_until="load")
        page.wait_for_function("document.body.getAttribute('data-booted')==='1'", timeout=15000)
        at = q.split("at=")[1].split("&")[0]
        inv = page.evaluate(f"window.__lobbyInventory('{at}', '{room}')")
        want = [x["slide"] for x in inv["loop"]]
        order, t0 = [], time.time()
        while len(order) < len(want) and time.time() - t0 < 4 * len(want) + 20:
            s = page.evaluate("document.body.getAttribute('data-slide')")
            if s and (not order or order[-1] != s):
                order.append(s)
            page.wait_for_timeout(250)
        page.close()
        probs = list(errs)
        if order != want:
            probs.append("loop played:  " + " > ".join(order))
            probs.append("inventory:    " + " > ".join(want))
        if inv["mode"] != (room or "lobby"):
            probs.append(f"inventory mode {inv['mode']}")
        report(label, probs, f"{len(want)} slides, hidden: " + ", ".join(h["kind"] for h in inv["hidden"]))

    # 3. the pergola photo with the red posts is gone everywhere
    with open(os.path.join(HERE, "lobby.json")) as f:
        raw = f.read()
    probs = []
    if "fire-pits.jpg" in raw:
        probs.append("lobby.json still uses fire-pits.jpg")
    with open(os.path.join(HERE, "lobby.js")) as f:
        if '"fire-pits.jpg"' in f.read():
            probs.append("lobby.js still defaults to fire-pits.jpg")
    if os.path.exists(os.path.join(HERE, "photos", "fire-pits.jpg")):
        probs.append("photos/fire-pits.jpg still in the folder")
    fp = os.path.join(HERE, "photos", "cabanas-firepits.jpg")
    if not os.path.exists(fp):
        probs.append("photos/cabanas-firepits.jpg missing")
    elif np is not None and Image.open(fp).width > 1920:
        probs.append("cabanas-firepits.jpg wider than 1920 px")
    srcs = []
    for slide in ["reel-fire-pits", "greeting", "christmas"]:
        errs = []
        page = open_page(ctx, f"{base}/lobby.html?mock=1&still=1&slide={slide}&at=2026-12-10T19:00", errs)
        srcs.append(page.evaluate("[...document.querySelectorAll('#slides .slide.on .photo img')].map(i => i.src.split('/').pop() + ':' + i.naturalWidth)"))
        page.close()
        probs += errs
    for slide, s in zip(["reel-fire-pits", "greeting", "christmas"], srcs):
        if not s or not s[0].startswith("cabanas-firepits.jpg:") or s[0].endswith(":0"):
            probs.append(f"{slide} photo is {s}")
    report("v6-pergola-photo-swapped", probs, "; ".join(f"{a}={b}" for a, b in zip(["reel", "greeting", "christmas"], srcs)))

    # 4. music: the four single videos in lobby.json (no list id), stubbed player
    def run_cfg(seed, actions):
        c2 = browser.new_context(viewport={"width": 1920, "height": 1080})
        c2.add_init_script(f"(() => {{ let s = {seed}; for (let i = 0; i < 12; i++) s = (s * 16807) % 2147483647; Math.random = () => {{ s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }}; }})();")
        pg = c2.new_page(); e2 = []
        pg.on("pageerror", lambda e: e2.append(str(e)))
        pg.goto(f"{base}/lobby.html?mock=1&ytstub=cfg&still=1&slide=reel-pool&at=2026-12-10T12:00", wait_until="load")
        pg.wait_for_function("document.body.getAttribute('data-booted')==='1'", timeout=15000)
        pg.wait_for_timeout(1500)
        out = {"first": pg.evaluate("window.__lobbyMusic()")}
        for act in actions:
            pg.evaluate(f"window.__ytStub.{act}()")
            pg.wait_for_timeout(5000)   # past the 3.5 s autoplay check of the new player
        out["after"] = pg.evaluate("window.__lobbyMusic()")
        out["calls"] = pg.evaluate("window.__ytCalls")
        pg.close(); c2.close()
        return out, e2

    cfg = json.loads(raw)
    want_ids = [u.split("v=")[1] for u in cfg["music"]["urls"]]
    probs, firsts, errs = [], set(), []
    if cfg["music"].get("url") or len(want_ids) < 2:      # any number of videos from 2 up (was fixed at 4 until 2026-12-17)
        probs.append(f"music config: url={cfg['music'].get('url')!r}, {len(want_ids)} urls")
    for seed in [3, 11, 29, 47, 101, 233]:
        r, e2 = run_cfg(seed, [])
        errs += e2
        f = r["first"]
        news = [c for c in r["calls"] if c["m"] == "new"]
        if f.get("lists") != len(want_ids) or f.get("list"):
            probs.append(f"seed {seed}: expected {len(want_ids)} single videos, no list: {f}")
        if len(news) != 1 or news[0]["a"][1] not in want_ids or news[0]["a"][0]:
            probs.append(f"seed {seed}: player created with {news}")
        else:
            firsts.add(news[0]["a"][1])
        if any(c["m"] in ("setShuffle", "playVideoAt", "nextVideo") for c in r["calls"]):
            probs.append(f"seed {seed}: list code ran on a single video: {[c['m'] for c in r['calls']]}")
        if not any(c["m"] == "setLoop" and c["a"] == [False] for c in r["calls"]):
            probs.append(f"seed {seed}: a single video among several must not loop by itself")
    if len(firsts) < 2:
        probs.append(f"the same video was picked on every load: {firsts}")
    report("v6-music-four-videos-random", probs + errs, f"first videos {sorted(firsts)}")
    for label, acts in [("v6-music-video-end-handover", ["end"]), ("v6-music-video-error-handover", ["error"]),
                        ("v6-music-three-handovers", ["end", "error", "end"])]:
        r, errs = run_cfg(17 + len(acts), acts)
        vids = [c["a"][1] for c in r["calls"] if c["m"] == "new"]
        probs = []
        if len(vids) != len(acts) + 1:
            probs.append(f"expected {len(acts) + 1} players, saw videos {vids}")
        for a, b in zip(vids, vids[1:]):
            if a == b:
                probs.append(f"the next video repeated the one that just ended/failed: {vids}")
        if any(v not in want_ids for v in vids):
            probs.append(f"unknown video {vids}")
        if r["after"].get("switches") != len(acts):
            probs.append(f"switches={r['after'].get('switches')}")
        report(label, probs + errs, " > ".join(vids))
    ctx.close()
    return fails




# ---------------------------------------------------------------------------------------------
# v7 (2026-12-12): the share layout (lobby.json layouts.conference = "share")
# ---------------------------------------------------------------------------------------------
SHARE_JS = r"""() => {
  const vis = e => { for (; e && e !== document.body; e = e.parentElement) { if (e.hidden) return false; const c = getComputedStyle(e);
      if (c.display === 'none' || c.visibility === 'hidden' || +c.opacity === 0) return false; } return true; };
  const on = [...document.querySelectorAll('#slides .slide.on')].pop();   // the newest slide (two carry .on mid-fade)
  const panel = on && on.querySelector('.share-panel');
  const S = document.getElementById('stage').getBoundingClientRect();
  const sc = S.width / 1920;
  const rel = e => { const r = e.getBoundingClientRect(); return [(r.left - S.left) / sc, (r.top - S.top) / sc, (r.right - S.left) / sc, (r.bottom - S.top) / sc].map(Math.round); };
  return {
    slide: document.body.getAttribute('data-slide'), layoutClass: document.body.classList.contains('layout-share'),
    band: document.body.classList.contains('share-band'),
    slideCls: on ? on.className : '', panel: !!panel, state: panel ? panel.getAttribute('data-state') : null,
    code: panel ? panel.querySelector('.sp-code').textContent : null, pending: panel ? panel.querySelector('.sp-code').classList.contains('pending') : null,
    codeVis: panel ? vis(panel.querySelector('.sp-code')) : false, readyVis: panel ? vis(panel.querySelector('.sp-ready')) : false,
    msgVis: panel ? vis(panel.querySelector('.sp-msg')) : false,
    addr: panel ? [...panel.querySelectorAll('.sp-addr-l')].map(e => e.textContent) : [],
    addrFs: panel ? [...panel.querySelectorAll('.sp-addr-l')].map(e => parseFloat(getComputedStyle(e).fontSize)) : [],
    codeFs: panel ? parseFloat(getComputedStyle(panel.querySelector('.sp-code')).fontSize) : 0,
    panelBox: panel ? rel(panel) : null, photoBox: on && on.querySelector('.photo') ? rel(on.querySelector('.photo')) : null,
    caption: on && on.querySelector('.sh-cap-t') ? on.querySelector('.sh-cap-t').textContent : '',
    chrome: vis(document.getElementById('chrome')), strip: vis(document.getElementById('cast-strip')),
    fest: !!document.getElementById('fest') && vis(document.getElementById('fest')), lights: vis(document.getElementById('lights')) && document.getElementById('lights').children.length > 0,
    tile: !document.getElementById('music-tile').hidden, audio: document.querySelectorAll('audio').length,
    snowInPhoto: on ? on.querySelectorAll('.photo .snow i').length : 0, snowOutside: on ? [...on.querySelectorAll('.snow')].filter(e => !e.closest('.photo')).length : 0,
    rest: !document.getElementById('rest').hidden, restShare: vis(document.getElementById('rest-share')),
    restCode: document.querySelector('#rest-share .rs-code').textContent,
    restUrl: [...document.querySelectorAll('#rest-share .rs-url-l')].map(e => e.textContent).join(''),
    castLayer: !document.getElementById('cast-layer').hidden,
    words: on ? on.innerText.replace(/\s+/g, ' ').trim() : ''
  };
}"""

FORBIDDEN_KINDS = ["offer", "bigscreen", "community", "weather", "visit", "greeting", "social", "tonight", "week",
                   "christmas", "games", "more", "history", "thennow", "video", "reel"]
FORBIDDEN_WORDS = ["$", "price", "pizza", "hotel", "holiday inn", "rent", "special", "tour", "apply", "lease"]
BAD_PHOTOS = ["fire-pits.jpg", "hot-tub.jpg", "package-room.jpg"]   # red primer posts; water level unconfirmed; empty shelves


def v7_suite(browser, base, outdir):
    fails = []

    def report(label, probs, info=""):
        print(f'{"PASS" if not probs else "FAIL"}  {label:<34} {info}')
        for pr in probs[:14]:
            print("      - " + pr)
        if probs:
            fails.append(label)

    with open(os.path.join(HERE, "lobby.json")) as f:
        cfg = json.load(f)
    with open(os.path.join(ROOT, "cast", "cast-config.json")) as f:
        disp = json.load(f)["displayUrl"].replace("https://", "").replace("http://", "").rstrip("/")
    sh = cfg.get("share") or {}
    photos = sh.get("photos") or []
    ids = [p["id"] for p in photos]

    # 1. config: conference = share, the other rooms unchanged, photos real and allowed, captions short
    probs = []
    lay = cfg.get("layouts") or {}
    if lay.get("conference") != "share":
        probs.append("layouts.conference is not 'share'")
    for r in ["coworking", "leasing", "lobby"]:
        if lay.get(r) not in (None, "loop"):
            probs.append(f"layouts.{r} changed: {lay.get(r)}")
    if not 6 <= len(photos) <= 8:
        probs.append(f"{len(photos)} share photos (want 6 to 8)")
    for ph in photos:
        fp = os.path.join(HERE, "photos", ph["photo"])
        if not os.path.exists(fp):
            probs.append("missing photo " + ph["photo"])
        if ph["photo"] in BAD_PHOTOS or ph["photo"].startswith(("tn-", "hist-", "video-")):
            probs.append("photo not allowed here: " + ph["photo"])
        cap = ph.get("caption", "")
        if len(cap.split()) > 4:
            probs.append(f"caption over 4 words: {cap}")
    txt = json.dumps(sh).lower()
    for w in FORBIDDEN_WORDS:
        if w in txt.replace('"_note"', ""):
            if w == "$" or w in " ".join([sh.get(k, "") for k in ("heading", "step1", "step2", "downLine", "downSub")] + [p.get("caption", "") for p in photos]).lower():
                probs.append(f"forbidden word in share config: {w}")
    report("v7-config", probs, f"{len(photos)} photos: " + ", ".join(ids))

    # 2. every photo, both panel sides, side and band, three sizes: no overflow, panel + code + address right
    sizes = [(1920, 1080), (1280, 720), (960, 540)]
    for panel in ["side", "band"]:
        for (w, hh) in sizes:
            ctx = browser.new_context(viewport={"width": w, "height": hh}, device_scale_factor=1)
            for pid in ids:
                for side in ["a", "b"]:
                    if panel == "band" and (w, hh) == (1280, 720) and side == "b":
                        continue
                    label = f"v7-{panel}-{w}-{pid}-{side}"
                    errs = []
                    page = open_page(ctx, f"{base}/lobby.html?room=conference&castdemo=1&mock=1&still=1&at=2026-12-12T14:00&slide=share-{pid}&side={side}&panel={panel}", errs)
                    try:
                        page.wait_for_function("document.querySelector('#slides .slide.on .share-panel[data-state=ready]')", timeout=8000)
                    except Exception:
                        errs.append("panel never reached the ready state")
                    page.wait_for_timeout(200)
                    res = page.evaluate(CHECK_JS)
                    st = page.evaluate(SHARE_JS)
                    probs = list(res["problems"]) + errs
                    if st["slide"] != f"share-{pid}":
                        probs.append(f"slide {st['slide']}")
                    if not st["layoutClass"] or st["band"] != (panel == "band"):
                        probs.append("layout classes wrong")
                    if f"side-{side}" not in st["slideCls"] or panel not in st["slideCls"]:
                        probs.append("slide classes " + st["slideCls"])
                    if not st["panel"] or st["code"] != "482 913" or not st["codeVis"]:
                        probs.append(f"code not shown: {st['code']}")
                    if "".join(st["addr"]) != disp:
                        probs.append(f"address {st['addr']} != cast-config displayUrl {disp}")
                    if st["addrFs"] and min(st["addrFs"]) < 40:
                        probs.append(f"address shrank below 40px: {st['addrFs']}")
                    if st["codeFs"] < 130:
                        probs.append(f"code smaller than 140px: {st['codeFs']}")
                    if st["chrome"] or st["strip"] or st["fest"] or st["lights"] or st["tile"] or st["audio"]:
                        probs.append(f"lobby chrome/strip/garland/music showing: chrome={st['chrome']} strip={st['strip']} fest={st['fest']} lights={st['lights']} tile={st['tile']}")
                    pb, ob = st["panelBox"], st["photoBox"]
                    if panel == "side":
                        want_right = side == "a"
                        if (pb[0] >= 1000) != want_right or pb[2] - pb[0] < 800:
                            probs.append(f"panel box {pb} for side {side}")
                        if ob and (ob[0] < pb[2] - 1 and ob[2] > pb[0] + 1):
                            probs.append(f"photo {ob} under the panel {pb}")
                    else:
                        if (pb[1] > 500) != (side == "a") or pb[2] - pb[0] < 1900:
                            probs.append(f"band box {pb} for side {side}")
                    if (w, hh) == (1920, 1080):
                        probs += contrast_problems(page, res["texts"])
                        if pid in ("pool", "courtyards") and side == "a":
                            page.screenshot(path=os.path.join(outdir, label + ".png"))
                    page.close()
                    report(label, probs, f"code {st['codeFs']:.0f}px, address {st['addrFs']}")
            ctx.close()

    ctx = browser.new_context(viewport={"width": 1920, "height": 1080}, device_scale_factor=1)

    # 3. receiver states: getting a code, unreachable, sharing, ended with a new code
    for cs, want in [("wait", "wait"), ("down", "down")]:
        for panel in ["side", "band"]:
            errs = []
            page = open_page(ctx, f"{base}/lobby.html?room=conference&castdemo=1&caststate={cs}&mock=1&still=1&at=2026-12-12T14:00&slide=share-theater&panel={panel}", errs)
            page.wait_for_timeout(900)
            res = page.evaluate(CHECK_JS); st = page.evaluate(SHARE_JS)
            probs = list(res["problems"]) + errs
            if st["state"] != want:
                probs.append(f"state {st['state']}, want {want}")
            if want == "wait" and (not st["pending"] or "Getting a code" not in st["code"] or not st["readyVis"]):
                probs.append(f"getting-a-code text missing: {st['code']}")
            if want == "down" and (st["readyVis"] or not st["msgVis"]):
                probs.append("unreachable message not shown (or steps still shown)")
            if st["restShare"]:
                probs.append("rest share block shown without a code")
            probs += contrast_problems(page, res["texts"])
            page.close()
            report(f"v7-state-{cs}-{panel}", probs)
    errs = []
    page = open_page(ctx, f"{base}/lobby.html?room=conference&castdemo=1&mock=1&dwell=3&at=2026-12-12T14:00", errs)
    page.wait_for_function("document.querySelector('#slides .slide.on .share-panel[data-state=ready]')", timeout=10000)
    probs = list(errs)
    page.evaluate("window.__lobbyCastDemo.onStart({})")
    page.wait_for_timeout(300)
    st = page.evaluate(SHARE_JS)
    cover = page.evaluate("(() => { const r = document.getElementById('cast-layer').getBoundingClientRect(); const z = +getComputedStyle(document.getElementById('cast-layer')).zIndex; return [r.width, r.height, z]; })()")
    if not st["castLayer"] or cover[0] < 1919 or cover[1] < 1079:
        probs.append(f"share layer does not cover the TV: {cover}")
    s0 = st["slide"]; page.wait_for_timeout(4500)
    if page.evaluate("document.body.getAttribute('data-slide')") != s0:
        probs.append("photos kept rotating under a live share")
    page.evaluate("window.__lobbyCastDemo.onEnd('sender')")
    page.wait_for_timeout(200)
    st = page.evaluate(SHARE_JS)
    if st["castLayer"]:
        probs.append("share layer still up after the share ended")
    if st["state"] != "wait":
        probs.append(f"after a share the old code must go (state {st['state']})")
    page.evaluate("window.__lobbyCastDemo.onStatus('ready'); window.__lobbyCastDemo.onCode('105377', " + json.dumps(disp) + ")")
    page.wait_for_timeout(200)
    st = page.evaluate(SHARE_JS)
    if st["state"] != "ready" or st["code"] != "105 377":
        probs.append(f"new code not shown after the share: {st['state']} {st['code']}")
    page.evaluate("window.__lobbyCastDemo.onStatus('offline')")
    page.wait_for_timeout(200)
    if page.evaluate(SHARE_JS)["state"] != "wait":
        probs.append("offline did not drop the code")
    page.close()
    report("v7-share-start-end-newcode", probs)

    # 4. the loop: only share photos, in order, sides alternate; forbidden kinds cannot be held
    errs = []
    page = open_page(ctx, f"{base}/lobby.html?room=conference&castdemo=1&mock=1&dwell=2&at=2026-12-12T14:00", errs)
    seen, t0 = [], time.time()
    while len(seen) < len(ids) + 2 and time.time() - t0 < 60:
        s2 = page.evaluate("[document.body.getAttribute('data-slide'), ([...document.querySelectorAll('#slides .slide.on')].pop() || {}).className || '']")
        if s2[0] and (not seen or seen[-1][0] != s2[0]):
            seen.append(s2)
        page.wait_for_timeout(200)
    page.close()
    probs = list(errs)
    order = [x[0] for x in seen]
    if order[:len(ids)] != ["share-" + i for i in ids]:
        probs.append("order " + " > ".join(order))
    # where the panel sits on each photo must follow cfg.share (panel + swapEvery), exactly as lobby.js decides it
    sh_mode = cfg["share"].get("panel", "side")
    sh_every = max(1, int(round(float(cfg["share"].get("swapEvery", 1) or 1))))
    def want_place(i):
        k = i // sh_every
        if sh_mode == "mix":
            return ("side" if k % 2 else "band") + ("-b" if (k // 2) % 2 else "-a")
        return (sh_mode if sh_mode == "band" else "side") + ("-b" if k % 2 else "-a")
    got_place = [("band" if "band" in x[1].split() else "side") + ("-b" if "side-b" in x[1].split() else "-a") for x in seen]
    exp_place = [want_place(i) for i in range(len(seen))]
    if got_place != exp_place:
        probs.append("panel places " + " ".join(got_place) + " but cfg.share gives " + " ".join(exp_place))
    if len(set(got_place)) < 2:
        probs.append("the panel never moved in one pass: " + " ".join(got_place))
    report("v7-loop-conference", probs, " > ".join(order))
    probs = []
    for k in FORBIDDEN_KINDS + ["reel-pool", "video-pool"]:
        errs = []
        page = open_page(ctx, f"{base}/lobby.html?room=conference&castdemo=1&mock=1&still=1&at=2026-12-10T19:00&slide={k}", errs)
        s3 = page.evaluate("document.body.getAttribute('data-slide')")
        words = page.evaluate(SHARE_JS)["words"].lower()
        page.close()
        probs += errs
        if not s3 or not s3.startswith("share-"):
            probs.append(f"?slide={k} showed {s3} in the conference room")
        for w in FORBIDDEN_WORDS:
            if w in words:
                probs.append(f"'{w}' on screen with ?slide={k}")
    report("v7-no-forbidden-kinds", probs)

    # 5. season: snow inside the photo only (Dec), nothing seasonal after Jan 1; flakes <= 40
    for label, at, want in [("v7-season-dec", "2026-12-12T14:00", True), ("v7-season-jan", "2027-01-05T14:00", False)]:
        for style in ["", "&style=classic", "&style=full"]:
            errs = []
            page = open_page(ctx, f"{base}/lobby.html?room=conference&castdemo=1&mock=1&still=1&at={at}&slide=share-pool{style}", errs)
            st = page.evaluate(SHARE_JS); res = page.evaluate(CHECK_JS)
            page.close()
            probs = list(errs) + list(res["problems"])
            if want and (st["snowInPhoto"] < 1 or st["snowInPhoto"] > 40):
                probs.append(f"snow in photo: {st['snowInPhoto']}")
            if not want and (st["snowInPhoto"] or res["season"]):
                probs.append("seasonal nodes after the season ended")
            if st["snowOutside"]:
                probs.append("snow outside the photo (over the panel)")
            report(label + (style.replace("&style=", "-") or "-default"), probs, f"flakes {st['snowInPhoto']}")

    # 6. overnight: rest screen with the code (dimmed), inside the stage at every drift extreme; rooms on the loop layout: no code there
    for room, want in [("conference", True), (STRIP_ROOM, False)]:
        errs = []
        page = ctx.new_page()
        page.on("pageerror", lambda e, errs=errs: errs.append("pageerror: " + str(e)))
        page.goto(f"{base}/lobby.html?room={room}&castdemo=1&mock=1&still=1&at=2026-12-12T23:15", wait_until="load")
        page.wait_for_function("document.body.getAttribute('data-booted')==='1'", timeout=15000)
        page.wait_for_timeout(600)
        st = page.evaluate(SHARE_JS)
        probs = list(errs)
        if not st["rest"]:
            probs.append("rest screen not shown off hours")
        if st["restShare"] != want:
            probs.append(f"rest share block shown={st['restShare']}, want {want}")
        if want:
            if st["restCode"] != "482 913" or st["restUrl"] != disp:
                probs.append(f"rest code/address wrong: {st['restCode']} {st['restUrl']}")
            ext = page.evaluate("""() => { const d = document.querySelector('.rest-drift'), S = document.getElementById('stage').getBoundingClientRect(), out = [];
                const kf = [[-420,-190],[400,-140],[180,170],[-360,120],[-60,-200],[430,160]];
                for (const [x, y] of kf) { d.style.animation = 'none'; d.style.transform = `translate3d(${x}px,${y}px,0)`;
                  for (const e of d.querySelectorAll('*')) { const r = e.getBoundingClientRect(); if (r.width && (r.left < S.left || r.right > S.right || r.top < S.top || r.bottom > S.bottom)) out.push(x + ',' + y + ' ' + e.className); } }
                return out; }""")
            probs += ["drift leaves the screen: " + e for e in ext[:5]]
            page.screenshot(path=os.path.join(outdir, f"v7-rest-{room}.png"))
        page.close()
        report(f"v7-rest-{room}", probs)

    # 7. the other screens are untouched by the share layout
    for room in ["", "coworking", "leasing"]:
        errs = []
        q = f"room={room}&castdemo=1&" if room else ""
        page = open_page(ctx, f"{base}/lobby.html?{q}mock=1&still=1&at=2026-12-12T14:00&slide=reel-pool", errs)
        st = page.evaluate(SHARE_JS)
        page.close()
        probs = list(errs)
        if st["layoutClass"] or st["panel"] or st["slide"] != "reel-pool" or not st["chrome"]:
            probs.append(f"layout changed: share={st['layoutClass']} panel={st['panel']} slide={st['slide']} chrome={st['chrome']}")
        if room and not st["strip"]:
            probs.append("share strip missing")
        report(f"v7-unchanged-{room or 'lobby'}", probs)

    # 8. the inventory for the preview page: share photos then the rest screen
    page = ctx.new_page()
    page.goto(f"{base}/lobby.html?mock=1&at=2026-12-12T14:00&room=conference&castdemo=1", wait_until="load")
    page.wait_for_function("document.body.getAttribute('data-booted')==='1'", timeout=15000)
    inv = page.evaluate("window.__lobbyInventory('2026-12-12T14:00', 'conference')")
    inv2 = page.evaluate("window.__lobbyInventory('2026-12-12T14:00', 'coworking')")
    page.close()
    probs = []
    if inv.get("layout") != "share" or [x["slide"] for x in inv["loop"]] != ["share-" + i for i in ids] or inv["all"][-1]["slide"] != "rest":
        probs.append(f"conference inventory: {inv.get('layout')} {[x['slide'] for x in inv['loop']]}")
    if inv2.get("layout") != "loop" or any(x["kind"] == "share" for x in inv2["loop"]):
        probs.append("coworking inventory changed")
    report("v7-inventory", probs)
    ctx.close()
    return fails


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:8111")
    ap.add_argument("--out", default="/home/claude/work/out/lobby-v3-shots/qa")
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
