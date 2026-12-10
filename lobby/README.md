# The Jade lobby screen

`lobby.html` is the full-screen page on the clubhouse lobby TV (Fire TV Stick 4K running
Fully Kiosk Browser). Live address once pushed:
https://aboyajian-lab.github.io/jade-signs/lobby.html

It plays a calm loop of slides: a photo reel, short property videos, the current offer, what
is next on the courtyard big screen, resident events, Instagram, the weather and a closing
"come see a home" slide. In season (December) a holiday layer switches itself on and off.
The page fetches its content again every 5 minutes, so the TV never has to be touched.

## Files

| File | What it is |
|---|---|
| `lobby.html` (repo root) | The page shell |
| `lobby/lobby.json` | **Everything you edit**: music, offer, slide order and timing, hours, reel photos and lines |
| `lobby/events.json` | Snapshot of the events calendar (see below) |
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
  `community`, `weather`, `visit`, `greeting`, `social`; `video` is the longest a video slide
  may run when its own `maxSeconds` is not set). `transitionSeconds`: length of the cross-fade.
- `sequence`: the loop order for each screen mode (`lobby`, `leasing`, `conference`,
  `coworking`). Entries: `reel` (next reel photo), `reel:interior` (next reel photo tagged
  `interior`), `video` (next video slide), `offer`, `bigscreen`, `community`, `weather`,
  `visit`, `greeting` (holiday slide, only in season), `social`. A slide that has nothing to
  show (offer ended, no upcoming events, weather unavailable, season over, video switched
  off) is skipped.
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
- `cast.displayUrl`: fallback address shown in the share strip if the receiver gives none.

No prices, unit counts or "perfect for…" language anywhere on this screen (fair housing
and owner rulings). Write "Winter Haven", not "Winter Haven, FL".

## social.json and adding posts

`lobby/social.json` holds the Instagram handle (`handle`), the profile link (`profileUrl`),
the QR code file (`qr`, under `lobby/qr/`), the headlines, a property `photo` for the
"Follow along" card, the other accounts (`also`: Facebook, TikTok) and `posts`.

With `"posts": []` the slide is a simple "Follow along on Instagram" card: handle, a large QR
code that opens the profile, the other accounts, and a property photo.

To add posts (shown newest first, at most three):

1. Save the post's photo as a JPEG (max 1920 px wide, real photo, no identifiable resident
   faces unless they signed a release) in `lobby/social/`, e.g. `lobby/social/2026-12-12-pool.jpg`.
   Give each new photo a new file name (the screen keeps stored copies).
2. Add an entry at the top of `posts`:
   `{ "image": "social/2026-12-12-pool.jpg", "caption": "The words from the post.", "date": "2026-12-12" }`
3. Commit. The screen picks it up within 5 minutes. Long captions are cut with "…".

No like counts, no app chrome, nothing about residents. To regenerate a QR code (new
handle): `pip install segno`, then
`python3 -c "import segno; segno.make('https://www.instagram.com/<handle>/', error='m').save('lobby/qr/instagram.svg', kind='svg', scale=10, border=4, dark='#002c3f', light='#f4f1ee', xmldecl=False, omitsize=True)"`
and check it scans with a phone.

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
| `?slide=<id>` | Hold one slide: `reel-pool`, `reel-courtyards`, …, `video-courtyard`, `offer`, `bigscreen`, `community`, `weather`, `visit`, `greeting`, `social`, `rest` |
| `?at=2026-12-10T17:30` | Run as if it were that venue time (QA only) |
| `?still=1` | No motion (QA screenshots) |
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
