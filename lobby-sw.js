/* The Jade lobby screen: offline copy.

   Why: after a power cut the TV stick starts its browser before the Wi-Fi is back. Without this
   file the browser shows "webpage not available" and stays there. With it, the lobby page starts
   from the stick's own storage and picks up fresh data once the connection returns.

   Scope: registered by lobby.js with scope "./lobby", so it only ever touches lobby.html and the
   files that page asks for. It never controls the courtyard or street sign pages.

   Rules:
   - Page, scripts, styles, config, events: network first (so a new version always wins when the
     connection works), with the stored copy used when the network fails or takes over 6 seconds.
   - Photos, fonts, logos: stored copy first. To replace a photo, give the new file a new name
     (or raise CACHE below).
   - Other sites (weather, YouTube, cast signaling) are not touched.
   - Video and audio files (.mp4, .webm, .m4a, .mp3, .wav) and any request with a Range header go
     straight to the network and are never stored: media players fetch in byte ranges, which a
     stored whole-file copy breaks. Offline, the page shows each video's poster photo instead.
     (Added 2026-12-09, cache v2.)
*/
var CACHE = "jade-lobby-v2";
var NET_TIMEOUT_MS = 6000;

self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (names) {
      return Promise.all(names.map(function (n) {
        return (n.indexOf("jade-lobby-") === 0 && n !== CACHE) ? caches.delete(n) : null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

function keyFor(url, isNav) {
  // One stored copy of the page whatever its options (?room=...), and one of each data file
  // whatever cache-buster the page added.
  if (isNav || /\/lobby\.html$/.test(url.pathname) || /\.json$/.test(url.pathname)) return url.origin + url.pathname;
  return url.href;
}
function after(ms) {
  return new Promise(function (_, reject) { setTimeout(function () { reject(new Error("timeout")); }, ms); });
}

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (/\.(mp4|webm|m4a|mp3|wav|ogg)$/i.test(url.pathname) || req.headers.has("range")) return;
  var key = keyFor(url, req.mode === "navigate");
  var keepForever = /\.(jpe?g|png|webp|svg|woff2|ico)$/i.test(url.pathname);

  e.respondWith(caches.open(CACHE).then(function (cache) {
    function fromNetwork() {
      return fetch(req).then(function (res) {
        if (res && res.ok) cache.put(key, res.clone()).catch(function () {});
        return res;
      });
    }
    if (keepForever) {
      return cache.match(key).then(function (hit) { return hit || fromNetwork(); });
    }
    return Promise.race([fromNetwork(), after(NET_TIMEOUT_MS)]).catch(function () {
      return cache.match(key).then(function (hit) { return hit || fetch(req); });
    });
  }));
});
