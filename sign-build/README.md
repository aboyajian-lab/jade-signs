# sign-build — monthly courtyard signs

Renders every event sign as an exact-pixel PNG pair: `out/main_signs/<slug>_<date>.png` (1920×1080) and
`out/side_banners/<slug>_<date>.png` (442×1080), plus dated general signs. File names follow
`build_playlist.py`: `slug(CSV Title)_YYYY-MM-DD.png` for one-shots, `<stem>_<first airing>.png` for shared cards.

December 2026 was the first month built this way (Dec 1 2026).

## Run
1. `npm install` (needs a Chrome/Chromium; `make_signs.js` launches `/usr/bin/google-chrome`).
2. Supply art (not committed):
   - `art/<key>_bd.jpg` backdrop (~1280 wide) and `art/<key>_po.jpg` poster (~500 wide) for each movie key in `data.js` (TMDB images).
   - `logos/<league>_<abbr>.png` team logos from `a.espncdn.com/i/teamlogos/<nfl|nba|ncaa>/500/<abbr>.png`; use the `500-dark` variant where a logo is dark on dark (Rams, Giants, Wake Forest).
3. Edit `data.js` (movies, games, series rows), then `node make_signs.js` (`--only <substr>` to re-render some). Each page runs its own
   overflow/clipping QA; the run prints `with QA issues: 0` when clean (details in `qa_report.json`).
4. `node csv_rows.js > rows.csv` prints the month's `schedule_clean.csv` rows from the same data.
5. Copy `out/*` into `../signs/`, add dated generals to `_dates.json`, run `python build_playlist.py --start YYYY-MM-01`,
   then `node qa_sched.js` (also with `TZ=UTC` and `TZ=America/Los_Angeles`) and `qa_screen.js` (needs a local http server).
6. `node render_player.js http://localhost:8100/` renders the live player at real moments (`?at=`) for the review page.

Rules carried in the templates: no streaming or network marks; titles typeset (no studio logos); the top ~72 px of every side
banner stays clear for the corner chip.
