# The Jade lobby screen

`lobby.html` is the full-screen page on the clubhouse lobby TV (Fire TV Stick 4K running
Fully Kiosk Browser). Live address once pushed:
https://aboyajian-lab.github.io/jade-signs/lobby.html

It plays a calm loop of slides: a photo reel, short property videos, the current offer, the
courtyard big-screen schedule (tonight, this week, Christmas movie nights, game days), resident
events, "More at The Jade", Instagram on a phone, the weather and a closing "come see a home" slide. In season (December) a holiday layer switches itself on and off.
The page fetches its content again every 5 minutes, so the TV never has to be touched.

## Files

| File | What it is |
|---|---|
| `lobby.html` (repo root) | The page shell |
| `lobby/lobby.json` | **Everything you edit**: music, offer, slide order and timing, hours, reel photos and lines |
| `lobby/events.json` | The events calendar, refreshed hourly by `lobby/build_events.py` (see below) |
| `lobby-preview.html` (repo root) | The preview page (see "Preview pages") |
| `lobby/social.json` | Instagram handle, QR code and (optional) recent posts for the social slide |
| `lobby/social/` | Photos for the social posts (empty until posts are added) |
| `lobby/qr/` | Scannable QR codes (SVG) for Instagram, Facebook and TikTok |
| `lobby/video/` | Short muted property clips (H.264 MP4, no sound) |
| `lobby/lobby.css`, `lobby/lobby.js` | Look and behavior. No need to touch them for content changes |
| `lobby/photos/` | Property photos (real photos only, max 1920 px wide) |
| `lobby/fonts/` | Cormorant, Poppins, Roboto (self-hosted, no outside font service) |
| `lobby/qa_lobby.py` | The automated check (see "QA") |

## lobby.json, key by key

- `hours.on` / `hours.off`: when the slides run (venue time, 24 h `HH:MM`). Outside these
  hours the screen shows a dark rest card (dim logo and clock that drift slowly) and the
  music pauses.
- `music.source`: `"youtube"` (default: the YouTube "Now playing" tile, from `music.url`) or
  `"audio"` (plays `music.tracks` with a plain audio player; no video tile, just a small
  "Now playing" line at the top of the screen between the logo and the clock).
  `music.tracks`: list of `{ "file": "url-or-path", "title": "Shown after Now playing" }`
  (paths are from the repo root, e.g. `lobby/music/song.mp3`, or full `https://` links;
  shuffled when `shuffle` is true, loops forever, a file that fails or stalls is skipped).
  `music.stream` + `music.streamTitle`: one continuous stream URL, used when `tracks` is empty.
  Empty title = no line. Paused off hours, resumed in the morning. Room modes stay silent.
  An outside music host is a new third-party host for this page: check it with Armand first.
- `music.playlistId`: the YouTube playlist ID: the part after `list=` in a playlist link
  (`https://www.youtube.com/playlist?list=PLxxxx` → `PLxxxx`). Empty = no music and no
  "Now playing" tile. `music.volume` 0–100. `music.shuffle` true/false.
- `dwell`: seconds each kind of slide stays up (`reel`, `offer`, `bigscreen`,
  `community`, `weather`, `visit`, `greeting`, `social`, `tonight`, `week`, `christmas`,
  `games`, `more`; `video` is the longest a video slide
  may run when its own `maxSeconds` is not set). `transitionSeconds`: length of the cross-fade.
- `sequence`: the loop order for each screen mode (`lobby`, `leasing`, `conference`,
  `coworking`). Entries: `reel` (next reel photo), `reel:interior` (next reel photo tagged
  `interior`), `video` (next video slide), `offer`, `bigscreen`, `community`, `weather`,
  `visit`, `greeting` (holiday slide, only in season), `social`, `tonight`, `week`,
  `christmas`, `games`, `more`. Keep an ordinary slide (a `reel`) between two schedule slides
  (`tonight`, `week`, `christmas`, `games`, `bigscreen`, `community`) so two never run back to back. A slide that has nothing to
  show (offer ended, no upcoming events, weather unavailable, season over, video switched
  off) is skipped.
- `layouts` (v7): per room screen, `"share"` or `"loop"` (missing = `"loop"`). `"share"` drops
  the room's `sequence` and shows the `share` photos, each with a large share-your-screen panel
  (heading, the address from `cast/cast-config.json` `displayUrl`, the 6-digit code). Today only
  `conference` is `"share"`; switching another room is this one value. The lobby always loops.
  Overnight the rest screen keeps the code on (dimmed, drifting). While someone shares, their screen
  covers everything, as before.
- `share`: `panel` (`"side"`: panel beside the photo; `"band"`: a band under/over it; `"mix"`:
  band below, side right, band above, side left, in turn; QA override `?panel=`), `swapEvery`
  (the panel moves to its next place every N photos; 1 = every photo; live value 3 = about once a minute),
  `heading`, `step1`, `step2`, `downLine` / `downSub` (shown when the sharing service cannot be
  reached for 20 s), `photos` (`id`, `photo` in `lobby/photos/`, `caption` 2 to 4 words or empty,
  `focus`, `drift`). Slide ids are `share-<id>`; `dwell.share` is seconds per photo (20).
  QA options: `?castdemo=1&caststate=wait|down`, `?side=a|b`.
- `reel`: the photo slides, in rotation order. Each has:
  `id` (short name, used in `?slide=reel-<id>`), `photo` (file in `lobby/photos/`),
  `label` (amenity name, use the names in the website's amenity list), `line` (the big
  line, 8 words or fewer), `focus` (which part of the photo to keep when cropping,
  e.g. `"50% 60%"` = centre, a bit low), `drift` (slow-zoom direction: `left`, `right`,
  `up`, `down`), `place` (`bottom-left` or `top-left`: where the words sit; pick the side
  of the photo that is calm), optional `tags` (e.g. `["interior"]`), optional
  `"scrim": "strong"` for busy photos where the words need a darker backing.
  In `line` (and in any headline), wrap the one italic accent in asterisks:
  `"Your resort life *starts here.*"` (brand rule: exactly one italic accent per headline).
- `offer.video` (optional): `{ "file": "video/offer-homes.mp4", "focus": "50% 50%", "loop": true }`,
  a portrait clip in the right-hand column instead of the still `photo` (which stays as its
  poster). It is plain property footage with no words; the offer words always come from the
  fields below.
- `offer`: copy the current offer word for word from the website (`content/special.ts`):
  `headline`, `sentence`, `terms` (list, shown as one paragraph), `disclaimer`. `endsOn`
  (`YYYY-MM-DD`) is the last day it shows, read in Winter Haven time; the slide
  disappears by itself the next morning. `enabled: false` hides it now.
- `bigscreen`: `title`, `where` (the line under the title), `max` (rows; fewer are shown
  if they do not fit), `photo`, `focus`.
- `community`: `title`, `max`, `photo`, `focus`.
- `weather`: `place`, `lat`, `lon`, `refreshMinutes`, `staleMinutes` (older data than
  this is never shown: the slide is skipped), `photo`, `focus`. `enabled: false` turns it off.
- `visit`: `headline`, `line`, `hours`, `phone`, `web`, `photo`, `focus`, and `closures`:
  a list like `[{"date": "2026-12-25", "label": "The leasing office is closed today"}]`;
  on that date the label replaces the hours line.
- `video.enabled`: `false` switches every video off (video slides are skipped, the offer
  shows its photo). `video.startTimeoutSeconds` (4): how long a clip may take to draw real
  frames before the poster photo replaces it.
  `video.slides`: list of video slides, each `id` (`?slide=video-<id>`), `file` (in
  `lobby/video/`), `poster` (photo in `lobby/photos/`, shown underneath and used whenever
  the clip cannot play), `focus` (poster crop), `videoFocus` (clip crop), `label`, `line`,
  `place`, `drift`, optional `scrim: "strong"`, `maxSeconds`. The slide moves on when the clip
  ends (or at `maxSeconds`). Clips: H.264 MP4, no sound, ≤ 4 Mbps, `+faststart`; real
  footage only, no identifiable faces.
- `season`: the holiday layer. `startsOn` / `endsOn` (venue dates, inclusive: on from
  2026-12-01 through 2027-01-01) — outside those dates nothing seasonal renders, no edit
  needed. `enabled: false` turns it off now. While on: string lights along the top edge of
  every slide (not on the offer), gentle snowfall on the slides listed in `snowOn` (at most
  40 small dots, `snowFlakes`, `snow: false` turns it off), the `greeting` slide (headline,
  line, photo, focus), the calendar event named in `feature` shown on the greeting and marked
  on the community slide, `bigscreenTitle` when the list holds films from `series`, and
  `communityTitle`. For next year: change the dates (and wording) and keep `enabled`.
- `season.style`: how much holiday decoration shows while the season is on: `"classic"` (the
  round-2 look: a string of bistro bulbs along the top and light snow on a few slides),
  `"festive"` (a garland with bows and twinkling bulbs, gold accents, snow on most slides, the
  greeting with a wreath and countdown) or `"full"` (festive plus garlands down both sides,
  ornaments, drawn snow crystals and a snowdrift along the bottom). A missing or unknown value is
  `"classic"`. The offer slide never carries any seasonal decoration in any style. `?style=` on
  the URL overrides it for QA.
- `tonight`: `photo`, `focus` for the "Tonight on the big screen" slide.
- `week`, `christmas`, `games`: `title` (one `*accent*`), `photo`, `focus`; `christmas.match`
  (default `"Christmas"`: films whose series contains it) and `perPage` (most rows per page,
  default 8) for `christmas` and `games`.
- `more.slides`: the text-forward "More at The Jade" slides, each `id`, `kicker`, `title`,
  `photo`, `focus`, `drift` and `items` (list of short lines). Wording comes from the website's
  amenity list; no prices, speeds, counts beyond what the website says, fees or "free".
- `cast.displayUrl`: fallback address shown in the share strip if the receiver gives none.

No prices, unit counts or "perfect for…" language anywhere on this screen (fair housing
and owner rulings). Write "Winter Haven", not "Winter Haven, FL".

## social.json and adding posts

`lobby/social.json` holds the Instagram handle (`handle`), the profile link (`profileUrl`),
the QR code file (`qr`, under `lobby/qr/`), the headlines, a property `photo` for the
"Follow along" card, the other accounts (`also`: Facebook, TikTok) and `posts`.

With `"posts": []` the slide is a simple "Follow along on Instagram" card: handle, a large QR
code that opens the profile, the other accounts, and a property photo.

With posts, the slide shows a plain drawn phone whose screen scrolls through the posts like a thumb
flick: a header row (round avatar with the Jade gem, the handle), the post photo in a 4:5 frame,
up to two lines of caption, then the next post slides up after about 3 seconds. About five posts
per visit; the next visit carries on from where the last stopped. At most three post nodes exist at
once (they are recycled), moved with transform only. Under `?still=1` or reduced motion it holds
still.

To add a post:

1. Save the post's photo as a JPEG (real photo, no identifiable resident faces unless they
   signed a release) in `lobby/social/` under a new file name (the screen keeps stored copies).
2. Add an entry at the top of `posts`: `{ "image": "social/ig-13.jpg", "caption": "The words from the post." }`
   Trim the caption to one short line. Never copy prices, offers, dates or counts into a caption.
3. Commit. The screen picks it up within 5 minutes. Long captions are cut with "…".

No like counts, follower counts, dates, Instagram logos or app chrome, nothing about residents. To regenerate a QR code (new
handle): `pip install segno`, then
`python3 -c "import segno; segno.make('https://www.instagram.com/<handle>/', error='m').save('lobby/qr/instagram.svg', kind='svg', scale=10, border=4, dark='#002c3f', light='#f4f1ee', xmldecl=False, omitsize=True)"`
and check it scans with a phone.

## events.json: events follow the calendar (since 2026-12-10)

`lobby/events.json` is rebuilt from the property's public Google Calendar "The Jade Winter Haven
Events" by `lobby/build_events.py`, run every hour (minute 17) by the GitHub Action
`.github/workflows/lobby-events.yml`. The Action commits `lobby/events.json` only when the events
changed ("Lobby events: refresh from the calendar", author "jade-signs bot"); the screen picks the
change up within 5 minutes (it refetches `events.json` every 5 minutes, and the offline copy fetches
it from the network first). Nothing to do by hand month to month: put the showings on the calendar.

**How to write an event in the calendar so the lobby reads it** (the way the monthly task and the ops
team already write them):

- Title: one emoji, a space, the title. Films end with `(year, rating)`:
  `🍿 It's a Wonderful Life (1946, PG)`. Sports: `🏈 Vikings at Patriots`, `🏀 Knicks at Heat`,
  `🏈 Fiesta Bowl: CFP Quarterfinal`. Resident events: `🎄 Jade Holiday Party`, `Free Twilight Yoga`.
  The emoji decides the kind: 🍿 = film; 🏈 🏀 ⚾ ⚽ 🏒 🎾 ⛳ 🏁 🥊 = game; anything else (or none) = resident
  event. It is not shown on the screen. A not-rated film is `(1965, NR)` (shown as "Not rated").
- Description, first line: `Event Type: <emoji> <series>` (e.g. `Event Type: 🏈 NFL Thursday Night
  Football`). The series shows under game titles and groups the Christmas films. Nothing else in the
  description is ever read or shown (synopses, channels, the `Showing ID:` line stay private).
- Location: anything with "Outdoor" in it (e.g. "The Jade Apartments – Outdoor Big Screen") shows as
  the outdoor theater; "Resident Lounge" as the Resident Lounge; anything else shows no place.
- Cancelled and all-day events are left out. Repeating events (the weekly yoga) are expanded,
  skipped dates and moved dates included. The file holds yesterday through 45 days ahead.

**Run it by hand:** Actions tab → "Lobby events" → "Run workflow"; or locally
`pip install -r lobby/requirements-events.txt && python3 lobby/build_events.py` (`--check` validates
without writing; a path to a saved `.ics` file can be given instead of the feed).
Tests: `python3 lobby/test_build_events.py` (no network).

**Safety gates** (the script exits with an error and writes nothing, so the job shows as failed in the
Actions tab and the screen keeps the last good file): the feed cannot be downloaded or read; it has no
events in the window; it has under 40 percent of the future events the file has now while the file has
more than 10 (an emptied or broken feed); or any event fails the format check. A stale file is never
announced on the TV; the slides just keep the last good schedule (events drop off as they end).

The Action runs from the default branch (`main`): it starts once this folder and the workflow are on
`main`. The file's shape is unchanged:

```json
{ "source": "...", "generated": "2026-12-08T17:45", "timezone": "America/New_York",
  "events": [ { "start": "2026-12-11T18:30", "end": "2026-12-11T20:55",
                "title": "It's a Wonderful Life", "kind": "movie",
                "series": "Jade Christmas Month", "year": 1946, "rating": "PG",
                "place": "Outdoor theater" } ] }
```

`start` / `end` are venue wall-clock time. An event drops off the screen when its `end` passes
(start + 2 h if there is no end).

## Screen modes and URL options

| URL | What it does |
|---|---|
| `lobby.html` | Lobby mode: music tile + slides |
| `lobby.html?room=conference` (or `coworking`, `leasing`) | Room mode: silent, no YouTube, share-your-screen strip at the bottom (needs `cast/`); `leasing` leans on the offer, homes and "come see" |
| `?slide=<id>` | Hold one slide: `reel-pool`, `reel-courtyards`, …, `video-pool`, `video-promo`, `offer`, `bigscreen`, `tonight`, `week`, `christmas`, `games`, `more`, `community`, `weather`, `visit`, `greeting`, `social`, `rest` |
| `?page=2` | With `?slide=`: show that page of a paged slide (`week`, `christmas`, `games`) or that `more` slide (QA only) |
| `?style=classic` (or `festive`, `full`) | Override `season.style` (QA only) |
| `?mock=1&season=off` | Render with the holiday layer off on any date (QA only) |
| `?mock=1&igpos=4` | Start the Instagram phone at that post (QA only) |
| `?mock=1&ytstub=1` | Music with a fake YouTube player and three fixture lists; calls recorded in `window.__ytCalls` (QA only) |
| `?at=2026-12-10T17:30` | Run as if it were that venue time (QA only) |
| `?still=1` | No motion (QA screenshots) |
| `?preview=1` | Used by the preview page: no music player, no offline copy (service worker), no share receiver; with `?still=1` also no video playback (the poster shows) |
| `?mock=1&ytstub=cfg` | Music with a fake YouTube player using the real links in `lobby.json` (QA only) |
| `?mock=1` | Fixture weather and a fake "Now playing" tile (no network needed) |
| `?castdemo=1` | Fake share receiver, shows code 482 913 in the strip |
| `?dwell=3` | Every slide holds 3 seconds (QA only) |
| `?mock=1&videofail=stall` (or `error`, `blank`) | Force the video fallback (QA only) |
| `?mock=1&novideo=1` | As if `video.enabled` were false (QA only) |
| `?mock=1&social=0`…`3` | Social slide with 0–3 fixture posts made from property photos (QA only, never shipped) |
| `?mock=1&audiotest=1` | Audio music mode with generated test tones held in memory (QA only) |

Never put QA options on the TV's URL.

## Unattended behavior

- Scales the 1920×1080 design to any screen size (letterboxed, never cropped).
- Next photo is loaded before the cross-fade; at most two slides exist at once.
- Content re-fetched every 5 minutes, weather every 20; full reload at 4:00 AM venue time.
- Errors skip the slide; 10 errors in 10 minutes or a stuck loop reloads the page.
- Music: tries to start with sound; if the browser blocks that it starts muted and
  unmutes on the first remote key press. A video that errors or stalls is skipped; after
  repeated errors the player is rebuilt; if YouTube keeps failing the tile disappears for
  30 minutes and tries again. Never an error message on screen.
- Share strip: only shown when the receiver is loaded and reports a code; hidden when the
  receiver is offline. A share takes over the whole screen and pauses the loop; the loop
  resumes when it ends.

## QA

From the repo root:

```bash
python3 -m http.server 8111 &          # or let the script start one
python3 lobby/qa_lobby.py              # every slide, every mode, + un-held loop runs
python3 lobby/qa_lobby.py --only bigscreen --no-loop
```

Screenshots go to `/home/claude/work/out/lobby-v2-shots/` (`--out` to change). The script
fails on clipped or overflowing text, text colliding with the music tile or share strip,
anything outside the 1920×1080 stage, a failed image, a console or page error, text under
WCAG AA contrast against the pixels actually behind it, an offer still showing after
`endsOn`, a missing rest screen off hours, music in room mode, and a loop that does not
reach every slide. Needs Python Playwright, Pillow and numpy.


## Offline copy (added 2026-12-09)

`lobby-sw.js` (repo root) keeps a copy of the page and everything it uses on the device. After a power cut the stick starts its browser before the Wi-Fi is back; with the stored copy the loop starts anyway and fresh data arrives once the connection returns.

- It only covers `lobby.html` and the files that page asks for (scope `./lobby`). The courtyard and street pages are not touched.
- The page, scripts, styles, `lobby.json` and `events.json` are fetched from the network first; the stored copy is used when the network fails or takes more than 6 seconds.
- Photos, fonts and logos use the stored copy first. To replace a photo, give the new file a new name.
- A device stores its copy the first time it loads the page with a working connection (give it about 20 seconds). It is off in preview/QA modes (`?mock`, `?slide`, `?at`, `?castdemo`).
- Tested 2026-12-09 in headless Chromium: page loaded online, web server stopped, page reopened in lobby and room mode and ran from the stored copy. Not yet confirmed on a Fire Stick.


## Music source (changed 2026-12-09)

`music.url` in `lobby.json` takes any YouTube link (a video, a playlist, or a video opened from a list). `music.playlistId` still works. With both a video and a list in the link, the list plays; if YouTube will not play that list in an embedded player (its auto-made "Mix" lists often will not), the one video loops instead. To check what the player is doing, run `__lobbyMusic()` in the browser console on the lobby page.


## v2 (2026-12-09)

- Photos: the construction-era pool shots (half-filled, green water) are gone. Removed
  `hot-tub.jpg`, `courtyard-aerial.jpg`, `offer-pool.jpg`, `community-lounge.jpg`; added
  `courtyards-above.jpg`, `cabana-courtyard.jpg`, `lounge-fireplace.jpg`,
  `outdoor-kitchen.jpg`. No photo of the hot tub with a full tub exists, so the Hot Tub
  scene is dropped (Outdoor Kitchen added). Every pool photo left shows a full, blue pool.
- Holiday layer (`season`), video slides and the offer clip (`video`, `offer.video`), the
  social slide (`social.json`), audio music mode (`music.source`), YouTube captions forced off.
- Video never shows as a box: the clip stays invisible until it is drawing real, changing
  frames; otherwise its poster photo runs with the usual slow motion. The offline copy never
  stores video (byte-range requests); offline, posters show instead. Service worker cache v2.
- `video/courtyard-reel.mp4` is cut from the website's hero loop (`public/videos/hero/`): the
  shots with identifiable people are left out, and the water's teal grade is pulled toward
  blue (cyan hue +13°). `video/offer-homes.mp4` is the property footage (courtyard, gym,
  kitchen) from the No-rent ad cut, without its title cards.
- Not yet confirmed on the Fire Stick: video playback in Fully's WebView, audio mode, the
  YouTube caption switch-off.


## Staying on past closing time (added 2026-12-09)

`hours.awakeUntil` in `lobby.json` (for example `"2026-12-10T02:00"`, Winter Haven time) keeps the loop and the music on past the `off` hour until that moment, then the normal hours apply again with no further change. Use it when setting up or testing a screen at night. Leave an old value in place or delete it; a time in the past does nothing.

Music never plays while the overnight screen is showing: the player is paused if it starts during those hours.


## v4 (2026-12-10): more schedule, the phone, pets, videos, several playlists

- **Schedule slides**, all from `events.json` only (titles, dates and times verbatim, typography
  only, no logos or posters, schedule never status), each skipped by itself when nothing is ahead:
  - `tonight`: when something on the big screen today has not ended, the next one in large type
    (time, title, year and rating or series, "Outdoor theater, in the courtyard"), the rest of
    today in an "Also tonight" list.
  - `week`: today and the next six days, grouped by day, in two columns.
  - `christmas`: every upcoming film whose series contains "Christmas", one row each (date, time,
    title, year and rating). The kicker names the marathon with its first and last dates from the data.
  - `games`: upcoming sports, matchup verbatim, series on the right.
  - Paging: the slide measures itself in the real layout, fills its column(s) and shows one page
    per visit with a "1 of 3" marker. In room modes the share strip's space is always left free.
- **More at The Jade** (`more`): two calm lists over a darkened photo.
- **Reel**: pizza oven gone (the outdoor-kitchen scene and the old courtyard video were dropped).
  Pet parks moved to second place with a new gate photo. New scenes: Ping Pong & Lawn Games,
  Hot Tub. New pro photos (May 2024, photographer's strip cropped off the bottom) for the pet
  park, pickleball, resident lounge billiards, outdoor theater lawn, and the More backgrounds.
  The `package-room` entry uses a shelving-room photo that has not been confirmed as the package
  room: it carries `"_confirm"`; delete the whole entry if it is not.
- **Videos**: `pool`, `courtyard-play`, `clubhouse` (with words) and `promo` (the finished promo,
  no page words; the wordmark and clock fade out while it runs so they never sit on its own logo).
  `courtyard-reel.mp4` stays in the folder, unused.
- **Music**: `music.urls` (a list of YouTube links) next to `music.url`; both are used. One link is
  picked at random per page load; a list starts shuffled at a random position; when it ends or will
  not play, another link takes over. `__lobbyMusic()` reports `lists`, `listIndex`, `url`,
  `startIndex` and `switches`.
- Service worker cache v3 (new photos).


## v5 (2026-12-10): history, then and now, three new scenes, a bigger phone

- **`history`** ("Before The Jade"): one history label per visit (paged like `more`), each a
  period print or two on the navy field with a kicker, headline, one or two sentences and a dated
  caption. Content in `lobby.json` → `history.slides`: `id`, `title` (one `*accent*`), `body`,
  `caption`, `captionBox` (`left`, `top`, `width` in stage px) and `prints` (each `photo`, `left`,
  `top`, `width`, `rot` in degrees, `paper: false` for a scan that already carries its own card
  border). Keep prints above the music tile (bottom-right, from about y 700 at x 1440) and every
  caption above y 900 so the share strip stays clear in room modes. No snow and no side garland on
  these slides; the top garland stays.
  **Wording rule:** the copy follows the history dossier (2026-12-10). Only CONFIRMED items, plus
  PROBABLE ones worded so they stay true either way. The building is never stated to be the Red Sox
  Holiday Inn. Never print: the Clemens lounge-chair story, "1982", a season count (26/27), "before
  or since", Christy's/Manny's, 1939. The QA script checks a deny list on screen and in the config.
  The sign photo's letter board reads WELCOME / RED SOX / TO YOUR / WINTER HOME (read at full size);
  the small plate on its pole reads "© 1982 Holiday Inns, Inc." (the sign's own copyright plate, not
  a photo date, and probably where the booklet's "1982" came from).
- **`thennow`** ("Then and now"): one before/after pair per visit, `thennow.pairs` (`id`, `title`,
  `then`, `thenFocus`, `now`, `nowFocus`). No years, money or "renovated in" claims. Pairs kept:
  pool, cabana courtyard, lawn, courtyard walk. Dropped: the entry walk (does not read as the same
  place) and the lobby (people in the old photo; cropped, it no longer reads as the same room).
- **Reel**: `storage` (optional storage lockers: the label says "Optional"; no prices or sizes),
  `phone-key` (phone-key entry, panel shot with the vendor mark cropped out of frame) and `laundry`
  ("Washer and dryer *in most homes.*", tagged `interior`). New reel option `narrow: true`: a
  narrower caption column with the line a size down, for a photo whose subject sits mid-frame.
  `package-room` is unchanged and still waits for confirmation.
- **Social**: the phone is now the hero, centred, about 946 px tall (88% of the stage) in lobby mode and
  scaled to 0.92 in room modes; post captions 26 px (about 28 px on screen). "Also on…" runs under
  the QR row.
- Sequences: `history` and `thennow` once per loop in every mode, never adjacent.
- Photos added (all ≤ 1920 px, photographer's strips and listing watermarks cropped off):
  `hist-*.jpg`, `tn-*.jpg`, `storage-lockers.jpg`, `phone-key-entry.jpg`, `in-home-laundry.jpg`.
  Service worker cache v4.


## Preview page (added 2026-12-10)

https://aboyajian-lab.github.io/jade-signs/lobby-preview.html (once pushed) shows what the lobby TV,
the conference room, the coworking room and the leasing office screens show at any moment, the
sibling of the courtyard's `preview.html`. View-only: it never changes what a TV shows, and nothing
on the TV page links to it.

- Screen selector (Lobby / Conference room / Coworking / Leasing office) and a "showing as of" date
  and time (venue time, with "reset to now").
- **Loop**: one full pass of that screen's `sequence`, in play order, as live thumbnails with plain
  labels ("Tonight on the big screen", "Photo: Resort Pool", "Christmas movie nights, page 1 of 3").
  Steps with nothing to show at that moment are listed underneath with the reason (offer ended,
  nothing ahead, season over). Photos, videos, pages and lists change one per visit, so a second pass
  differs. Off hours it shows the overnight screen.
- **All slides**: every slide and every page that exists at that moment, grouped (Greeting, Photos,
  Events, Amenity lists, History, Instagram, Video, Offer, Weather, Visit, Overnight screen); slides that
  are not in that screen's sequence are marked.
- Click a thumbnail for a large live view (motion running; Esc or a click closes it) with "open full
  screen". "Play the whole loop" opens the real loop for that screen and time in a new tab (silent,
  `?preview=1`).
- The order and the hidden slides come from `lobby.js` itself: the preview loads it in library mode
  (`window.LOBBY_LIBRARY = true`) and calls `window.__lobbyLib.inventory(at, room)`; the TV page also
  has `window.__lobbyInventory(at, room)`. The page counts of the schedule slides are measured by the
  screen page in a hidden frame. Thumbnails: see "Preview pages" below (pictures since 2026-12-11).
- QA: `python3 lobby/qa_preview.py`.

## Preview pages (2026-12-11): one switcher, pictures instead of live thumbnails

Three view-only pages share one SCREEN row (`preview-nav.js`): Courtyard TV (`preview.html`), Street
sign (`street-preview.html`, new), Lobby, Conference room, Coworking, Leasing office
(`lobby-preview.html`; these four switch in place). A chosen "showing as of" time travels with you
as `?at=`. None of them changes what a screen shows.

- **Why pictures.** A grid of 40+ live pages could not scroll smoothly on a phone (thumbnails went
  black and reloaded). Now `tools/build_thumbs.py` renders every lobby, room and street slide to a
  JPEG (640x360 lobby, 576x384 street) and writes `manifest.json`. The list of lobby slides comes from
  `lobby-preview.html` itself, so the keys always match; the street list from `var ROTATION` in
  `street.html`. It fails (and writes nothing) if a screen has no slides, more than 10% fail, or a
  picture is blank; a single failed slide is left out and shows live.
- **The job.** `.github/workflows/preview-thumbs.yml` runs hourly at :37, on demand, and on pushes
  that touch the lobby, the street sign or the script. It force-pushes the pictures as one commit to
  the branch `preview-thumbs` (no history there, no bot commits on main). If it fails, nothing is
  pushed and the last good pictures stay.
- **How the pages use them.** They read
  `https://raw.githubusercontent.com/aboyajian-lab/jade-signs/preview-thumbs/manifest.json`. A card
  shows its picture when the manifest is for the venue date being shown, is less than 26 hours old
  and has that slide; otherwise (another day, a new slide) it loads the real page live: a few at a
  time, a quiet cover until the slide is drawn, and loaded ones are only dropped when there are more
  than 24 (10 on a phone). A line above the grid says which.
- **URL options** (all three pages): `?at=YYYY-MM-DDTHH:MM` (venue time; the street page uses the
  date, or `?date=YYYY-MM-DD`), `?thumbs=off` (always live), `?thumbs=_thumbs/` (pictures from a
  same-site folder, for local testing), `?mock=1` (fixture weather, QA). `lobby-preview.html` also
  takes `?room=` and `?tab=all`.
- **Local test.**
  ```bash
  python3 tools/build_thumbs.py --at "$(TZ=America/New_York date +%F)T12:00" --mock   # into _thumbs/ (git-ignored)
  python3 tools/qa_all_previews.py      # pictures, live views, switcher, street rule, console
  python3 lobby/qa_preview.py           # the lobby preview's own checks (live views)
  ```
- The street page: a running live view ("On the sign now"; it starts from the first slide, so the
  wall may be elsewhere), one full pass in order (8 seconds a slide), and the slides left out that
  day with the reason, using the sign's own rule (a dated slide only through its date; never the same
  slide twice in a row).

## v6 (2026-12-10)

- Preview page (above), `?preview=1`, the inventory helper.
- Events follow the calendar (above).
- Pergola photo: `fire-pits.jpg` (red primer posts in the shot) is replaced everywhere (reel
  `fire-pits`, the `greeting` slide, the `christmas` rail) by `cabanas-firepits.jpg`, cropped from the
  May 2024 pro shot of the cabana fire pits (no red posts, no worker behind the slats, no © strip). The
  reel scene now has its words at the top so the fire pits show. Service worker cache v5.
- Music: `music.urls` holds four single long videos and `music.url` is empty. One is picked at random
  per load; when it ends or will not play, a different one starts (a single video among several no
  longer loops by itself; with only one link it still loops).

Pictures from a nearby day (2026-12-11): GitHub runs the hourly picture job late or skips it (one scheduled run of
"Lobby events" in its first 21 hours, none of "Preview thumbnails" in its first 6). So when the pictures are from
another day within 3 days, the lobby and room previews still use them for slides that do not change by the day
(photos, lists, history, Instagram, video, offer, visit) and load only the dated ones live (greeting, events, weather,
overnight card); the street preview uses them for every slide. The note above the grid says which day they are from.
A push that touches the lobby or street files always rebuilds the pictures. Check: `python3 tools/qa_previews_nearby_day.py`
(needs `_thumbs/` built with `--at 2026-12-11T12:00 --mock`; its dates are fixed to that build).
