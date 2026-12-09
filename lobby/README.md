# The Jade lobby screen

`lobby.html` is the full-screen page on the clubhouse lobby TV (Fire TV Stick 4K running
Fully Kiosk Browser). Live address once pushed:
https://aboyajian-lab.github.io/jade-signs/lobby.html

It plays a calm loop of slides: a photo reel, the current offer, what is next on the
courtyard big screen, resident events, the weather and a closing "come see a home" slide.
The page fetches its content again every 5 minutes, so the TV never has to be touched.

## Files

| File | What it is |
|---|---|
| `lobby.html` (repo root) | The page shell |
| `lobby/lobby.json` | **Everything you edit**: music, offer, slide order and timing, hours, reel photos and lines |
| `lobby/events.json` | Snapshot of the events calendar (see below) |
| `lobby/lobby.css`, `lobby/lobby.js` | Look and behavior. No need to touch them for content changes |
| `lobby/photos/` | Property photos (real photos only, max 1920 px wide) |
| `lobby/fonts/` | Cormorant, Poppins, Roboto (self-hosted, no outside font service) |
| `lobby/qa_lobby.py` | The automated check (see "QA") |

## lobby.json, key by key

- `hours.on` / `hours.off`: when the slides run (venue time, 24 h `HH:MM`). Outside these
  hours the screen shows a dark rest card (dim logo and clock that drift slowly) and the
  music pauses.
- `music.playlistId`: the YouTube playlist ID: the part after `list=` in a playlist link
  (`https://www.youtube.com/playlist?list=PLxxxx` → `PLxxxx`). Empty = no music and no
  "Now playing" tile. `music.volume` 0–100. `music.shuffle` true/false.
- `dwell`: seconds each kind of slide stays up (`reel`, `offer`, `bigscreen`,
  `community`, `weather`, `visit`). `transitionSeconds`: length of the cross-fade.
- `sequence`: the loop order for each screen mode (`lobby`, `leasing`, `conference`,
  `coworking`). Entries: `reel` (next reel photo), `reel:interior` (next reel photo tagged
  `interior`), `offer`, `bigscreen`, `community`, `weather`, `visit`. A slide that has
  nothing to show (offer ended, no upcoming events, weather unavailable) is skipped.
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
- `cast.displayUrl`: fallback address shown in the share strip if the receiver gives none.

No prices, unit counts or "perfect for…" language anywhere on this screen (fair housing
and owner rulings). Write "Winter Haven", not "Winter Haven, FL".

## events.json (manual snapshot for now)

The events page reads the Google Calendar "The Jade Winter Haven Events"; this screen
does not read the calendar directly yet. `lobby/events.json` is a snapshot of it,
refreshed by hand (or by the monthly calendar task) and committed. Shape:

```json
{ "source": "...", "generated": "2026-12-08T17:45", "timezone": "America/New_York",
  "events": [ { "start": "2026-12-11T18:30", "end": "2026-12-11T20:55",
                "title": "It's a Wonderful Life", "kind": "movie",
                "series": "Jade Christmas Month", "year": 1946, "rating": "PG",
                "place": "Outdoor theater" } ] }
```

- `start` / `end`: venue wall-clock time (Winter Haven), no time zone suffix.
- `kind`: `movie` or `sports` → "On the big screen"; `community` → "Happening at The Jade".
- `series`: shown under sports titles. `year` + `rating` shown under movie titles
  (`NR` shows as "Not rated").
- `place`: shown on community events ("6:30 PM in the Resident Lounge"); leave empty when
  there is no single place.

An event drops off the screen when its `end` time passes (start + 2 h if there is no end).

## Screen modes and URL options

| URL | What it does |
|---|---|
| `lobby.html` | Lobby mode: music tile + slides |
| `lobby.html?room=conference` (or `coworking`, `leasing`) | Room mode: silent, no YouTube, share-your-screen strip at the bottom (needs `cast/`); `leasing` leans on the offer, homes and "come see" |
| `?slide=<id>` | Hold one slide: `reel-pool`, `reel-courtyards`, …, `offer`, `bigscreen`, `community`, `weather`, `visit`, `rest` |
| `?at=2026-12-10T17:30` | Run as if it were that venue time (QA only) |
| `?still=1` | No motion (QA screenshots) |
| `?mock=1` | Fixture weather and a fake "Now playing" tile (no network needed) |
| `?castdemo=1` | Fake share receiver, shows code 482 913 in the strip |
| `?dwell=3` | Every slide holds 3 seconds (QA only) |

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
python3 -m http.server 8101 &          # or let the script start one
python3 lobby/qa_lobby.py              # every slide, every mode, + un-held loop runs
python3 lobby/qa_lobby.py --only bigscreen --no-loop
```

Screenshots go to `/home/claude/work/out/lobby-shots/` (`--out` to change). The script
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
