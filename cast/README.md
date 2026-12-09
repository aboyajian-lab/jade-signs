# Jade screen cast

Put a laptop's screen on a room TV (conference room, coworking room, leasing office)
from a browser. No app, no account, no extension. Laptops only: phone and tablet
browsers cannot share their screen, and the page says so.

## How it works, in plain words

1. The TV page (`lobby.html?room=…`, or `cast/receiver-test.html?room=…` for testing)
   shows a 6-digit code and the short URL `jadewh.com/cast` along the bottom.
2. Someone opens that URL on their laptop and types the code. The page finds the TV
   that is showing that code (it checks each room), and says "Found the Conference
   Room screen". A wrong or old code gets "That code isn't on a screen right now."
3. They press **Share my screen**, pick a tab, window or screen in the browser's own
   picker, and the picture goes straight from the laptop to the TV.
4. The share ends when they press Stop sharing, use the browser's own "Stop sharing"
   bar, close the tab, lose the connection for more than ~10 s, after 4 hours, or when
   anyone presses any button on the TV remote. The TV then shows a new code.

Under the hood: a free public "rendezvous" service (PeerJS cloud, `0.peerjs.com`) only
introduces the two browsers to each other; the picture itself travels laptop → TV by
WebRTC, encrypted (DTLS-SRTP), and is never stored anywhere. Because residents' laptops
and the TV sticks sit on separate VLANs, a direct path may be blocked. In that case a
TURN relay (Cloudflare Realtime TURN, free for the first 1,000 GB/month) passes the
encrypted stream through; it can't read it.

## Files

| File | What it is |
|---|---|
| `../cast.html` | The laptop page (site root, so the URL is short). |
| `cast-sender.js`, `cast.css` | Laptop page logic and styles. |
| `cast-receiver.js` | TV module, `window.JadeCast` (contract below). |
| `cast-config.json` | All settings. Change behaviour here, not in code. |
| `peerjs.min.js` | PeerJS 1.5.5 client, vendored (MIT, `peerjs.LICENSE.txt`). |
| `receiver-test.html` | Stand-alone TV page for testing on a real Fire Stick. |
| `turn-worker-example.js` | Cloudflare Worker that mints short-lived TURN credentials. |
| `e2e_test.py` | Automated end-to-end test (headless Chromium + local PeerServer). |
| `fonts/`, `jade-logo-rect-*.svg` | Self-hosted brand fonts and logos. |

## Receiver contract (for lobby.html)

```html
<video id="cast-video" autoplay playsinline></video>
<script src="cast/peerjs.min.js"></script>
<script src="cast/cast-receiver.js"></script>
<script>
JadeCast.initReceiver({
  room: 'conference',            // any [a-z0-9-]
  videoEl: document.getElementById('cast-video'),
  onCode:   function (code, displayUrl) {},  // fresh 6-digit code ready (string), + "jadewh.com/cast"
  onStatus: function (state) {},             // 'ready' | 'connecting' | 'offline'
  onStart:  function (meta) {},              // {startedAt}: show the video layer
  onEnd:    function (reason) {}             // 'sender-stopped'|'disconnected'|'timeout'|'staff'|'error'
});
</script>
```

Notes for the page author:
- `onStatus('connecting')` fires when a laptop starts sending and **stays** for the
  whole share; after `onEnd`, a new code is registered and `onCode` + `'ready'` follow
  (usually within a second). `'offline'` means the rendezvous service is unreachable;
  the module retries forever (1 s, 2 s … 60 s backoff, plus on the browser `online`
  event and a 15 s watchdog). Keep showing signage while offline.
- During a share, any `keydown` on the page (Fire TV remote D-pad, OK, Back if Fully
  passes it) ends it with `'staff'`. The module listens in the capture phase and
  stops the event, so the page's own key handlers won't see that press.
- `JadeCast.destroy()` tears everything down; `JadeCast.version` is `"1.0.0"`.
  `initReceiver` also returns `{ destroy, endSession(reason), getCode }`.
- The module never throws to the page; callback exceptions are caught and logged.
- Volume from the laptop's slider sets `videoEl.volume`. If the browser refuses
  autoplay with sound, it plays muted and the laptop shows "Sound is off on the TV".
  In Fully Kiosk Browser enable **Web Content Settings → Autoplay Videos** (and
  "Enable Media Autoplay"/unmute options where offered) so sound works.

The TV registers as `jadewh-cast-<room>-<code>`. The laptop only knows the code, so
it tries each room listed in `rooms` (in parallel). `cast.html?room=conference`
limits it to one room; `cast.html?code=482913` pre-fills the code (useful for a QR).

## Config keys (`cast-config.json`)

| Key | Default | Meaning |
|---|---|---|
| `displayUrl` | `aboyajian-lab.github.io/jade-signs/cast` | Address the TV tells people to open. Switch to `thejadewh.com/cast` once the website has that redirect. |
| `rooms` | conference/coworking/leasing | Room id → display name. The laptop searches these ids. |
| `signaling.host/port/path/secure/key` | PeerJS cloud (`0.peerjs.com`, 443, `/`, true, `peerjs`) | Rendezvous server. Swap in a self-hosted PeerServer here. |
| `signaling.idPrefix` | `jadewh-cast-` | Prefix of the TV's id. Must match on both sides. |
| `iceServers` | Cloudflare + Google STUN | Static ICE servers. TURN entries with `username`/`credential` may be added here (they'd be public in the repo; prefer the URL below). |
| `turnCredentialsUrl` | empty | URL returning `{iceServers:[…]}` (the Worker). Fetched by both sides before connecting; on failure/timeout they fall back to STUN only. |
| `turnCredentialsTimeoutMs` | 4000 | Timeout for that fetch. |
| `iceTransportPolicy` | `all` | Set `relay` to force everything through TURN (diagnostics). |
| `maxSessionMinutes` | 240 | Hard limit per share. |
| `idleCodeHours` | 12 | New code at least this often when idle. |
| `connectTimeoutSeconds` | 12 | Laptop gives up and shows the relay message after this. |
| `dropGraceSeconds` | 10 | TV ends a share after this long without hearing from the laptop. |
| `video.maxWidth/maxHeight/frameRate/maxBitrateKbps` | 1920/1080/24/2500 | Capture and encoder caps. |

URL overrides on either page: `?signal=local` → PeerServer on `localhost:9000`
(insecure, no STUN; testing only). `?config=<url>` → load another config file, **same
origin only** (a link can't point a resident's laptop at a stranger's server).

## Local test

```bash
cd <repo root>
python3 -m http.server 8102 &
python3 cast/e2e_test.py            # starts/stops its own PeerServer on :9000
```
Needs Python Playwright + Chromium and the `peer` npm package (`npx peerjs` or pass
`--peerjs /path/to/node_modules/.bin/peerjs`). Screenshots go to `--shots DIR`.

By hand: run `peerjs --port 9000 --path / --host 127.0.0.1`, open
`http://localhost:8102/cast/receiver-test.html?room=conference&signal=local` in one
window and `http://localhost:8102/cast.html?signal=local` in another.

`?teststream=1` on `cast.html` is a **test-only** hook: it replaces the screen picker
with a moving test pattern and tone so headless browsers can run the whole path. It
exposes `window.__castSenderTest`. It is harmless in production (it only sends a test
pattern) but is not linked anywhere.

## On-site test plan (Fire TV Stick 4K + Fully Kiosk Browser)

1. In Fully, set the start URL to
   `https://aboyajian-lab.github.io/jade-signs/cast/receiver-test.html?room=conference`.
   Enable autoplay (see above). A code appears along the bottom within a few seconds.
   If it says "reconnecting", the stick can't reach `0.peerjs.com` (check the TV VLAN's
   outbound HTTPS/WebSockets).
2. On a laptop **on resident Wi-Fi** (not the office LAN), open
   `https://aboyajian-lab.github.io/jade-signs/cast.html`, type the code, share a Chrome
   tab playing a video with "Also share tab audio" on.
3. Expected: "Found the Conference Room screen" within ~1 s; picture on the TV within
   ~3 s; laptop says "On the TV now". Move the volume slider; press a remote button
   (share ends, new code). Repeat with Edge, Safari and Firefox (picture only).
4. **Is a TURN relay needed?** If step 3 ends with "Your screen couldn't reach the TV …
   relay needs to be turned on" (after ~12 s), the VLANs block a direct path. To
   confirm, open `chrome://webrtc-internals` on the laptop during an attempt: no
   "succeeded" candidate pair = relay needed. Also test from a phone hotspot laptop: if
   that works but resident Wi-Fi doesn't, it's the property network.
5. With the relay deployed (below), repeat step 2. In `webrtc-internals` the selected
   candidate pair shows `relay` when TURN is in use. Also run once with
   `"iceTransportPolicy": "relay"` temporarily in config to prove the relay alone works.
6. Leave it running a few days; confirm it recovers by itself after a Wi-Fi blip or a
   stick reboot (Fully: "Reload on network reconnect" helps).

## Deploying the TURN relay (Cloudflare, free tier)

> **Verify first:** the Worker calls
> `POST https://rtc.live.cloudflare.com/v1/turn/keys/{KEY_ID}/credentials/generate-ice-servers`
> with `Authorization: Bearer {API_TOKEN}` and `{"ttl": 86400}`. This was written
> without access to Cloudflare's docs; check the current Cloudflare Realtime TURN
> documentation before deploying and adjust the URL/response handling if needed.

1. Cloudflare dashboard → **Realtime → TURN Server** → create a TURN key. Note the
   **Key ID** and **API token** (shown once).
2. Install wrangler (`npm i -g wrangler`), `wrangler login`.
3. In an empty folder: copy `turn-worker-example.js` as `src/index.js`, and create
   `wrangler.toml`:
   ```toml
   name = "jade-cast-turn"
   main = "src/index.js"
   compatibility_date = "2026-01-01"
   [vars]
   ALLOWED_ORIGINS = "https://aboyajian-lab.github.io"
   TTL_SECONDS = "86400"
   ```
4. `wrangler secret put TURN_KEY_ID` and `wrangler secret put TURN_KEY_API_TOKEN`
   (paste the values; they never go in the repo).
5. `wrangler deploy` → note the URL, e.g. `https://jade-cast-turn.<acct>.workers.dev`.
   Test: `curl -H "Origin: https://aboyajian-lab.github.io" <url>` returns
   `{"iceServers":[…]}`; without the Origin header it returns 403.
6. Set `"turnCredentialsUrl": "<url>"` in `cast/cast-config.json` and push.
   (If the site later moves to thejadewh.com, add that origin to `ALLOWED_ORIGINS`.)
7. Set a usage notification in Cloudflare billing. A 1080p share at ≤2.5 Mbps uses at
   most ~1.1 GB/hour through the relay, so 1,000 GB/month is far above expected use.

## Security model and its limits

- **Who can reach a TV:** only someone who knows the current 6-digit code, which is
  only shown on that TV. Codes change after every share and at least every 12 h.
- **One share at a time;** anyone in the room can end it with the remote.
- **Media is end-to-end encrypted** between laptop and TV (WebRTC). The PeerJS cloud
  and a TURN relay see connection metadata (IP addresses, timing), not the picture.
- **Nothing is recorded or stored** by this system.
- Limits, stated honestly:
  - 6 digits = 1,000,000 codes per room. Someone off-site could try random codes
    against the public rendezvous service; each miss takes ~5 s and codes rotate, but
    there is no rate limiting we control on the PeerJS cloud. Worst case they'd put an
    unwanted picture on an idle TV until someone presses a button. A self-hosted
    PeerServer with rate limits closes this.
  - The PeerJS cloud is a free community service with no SLA. If it's down, casting is
    down (the TV says "reconnecting", laptops get a plain message). The signaling host
    can be swapped in config without code changes.
  - TURN credentials from the Worker are fetchable by any browser on the allowed
    origin (it's a public site). They are short-lived; usage alerts cover abuse.
  - The TV page and a laptop must both trust GitHub Pages and the vendored PeerJS.

## Website redirect (not part of this build)

`jadewh.com/cast` must redirect to
`https://aboyajian-lab.github.io/jade-signs/cast.html` (keep the query string so
`?code=` works). Until then, use the full URL or change `displayUrl` in config.
