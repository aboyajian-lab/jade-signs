/* The Jade lobby screen (lobby.html).
   Unattended kiosk page for the clubhouse lobby TV (Fire TV Stick 4K, Fully Kiosk Browser).
   All content: lobby/lobby.json (config) + lobby/events.json (calendar snapshot).
   All schedule math is America/New_York wall clock, whatever the device clock says.
   ES5-style on purpose (older Android WebViews). */
(function () {
  "use strict";

  var TZ = "America/New_York";
  var BASE = "lobby/";
  var Q = parseQuery(location.search);
  var MOCK = Q.mock === "1";
  var STILL = Q.still === "1";
  var HOLD = Q.slide || "";
  var ROOM = /^(conference|coworking|leasing)$/.test(Q.room || "") ? Q.room : "";
  var MODE = ROOM || "lobby";
  var CASTDEMO = Q.castdemo === "1";
  var QA = !!(HOLD || Q.at || MOCK);
  var DWELL_QA = +Q.dwell || 0;     // QA only: every slide holds this many seconds

  var stage = document.getElementById("stage");
  var slidesEl = document.getElementById("slides");
  var body = document.body;

  var cfg = null, events = [];
  var current = null;          // { el, spec }
  var seqIdx = 0, reelPtr = {}, timer = null, lastAdvance = Date.now(), advancing = false;
  var casting = false, resting = false;
  var wx = null, wxAt = 0;
  var errorTimes = [], forcedAdvances = 0;
  var loadedAt = Date.now();

  if (STILL) body.className += " still";

  /* ======================================================================
     Time — "venue ms" = the venue wall clock encoded as if it were UTC.
     Event and forecast strings ("2026-12-11T18:30") parse with Date.UTC, so
     the device time zone never enters the math.
     ==================================================================== */
  var partsFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit"
  });
  function venueMsOf(realMs) {
    var p = {}, arr = partsFmt.formatToParts(new Date(realMs));
    for (var i = 0; i < arr.length; i++) p[arr[i].type] = arr[i].value;
    var h = +p.hour; if (h === 24) h = 0;
    return Date.UTC(+p.year, +p.month - 1, +p.day, h, +p.minute, +p.second);
  }
  function parseWall(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(s || "");
    if (!m) return NaN;
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
  }
  var atBase = Q.at ? parseWall(Q.at) : NaN;
  function nowV() {
    if (!isNaN(atBase)) return atBase + (Date.now() - loadedAt);
    return venueMsOf(Date.now());
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function dateStr(v) { var d = new Date(v); return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()); }
  function hmStr(v) { var d = new Date(v); return pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()); }
  var DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var DAYS3 = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var MON3 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function time12(v) {
    var d = new Date(v), h = d.getUTCHours(), m = d.getUTCMinutes();
    return { hm: (h % 12 || 12) + ":" + pad(m), ap: h < 12 ? "AM" : "PM", short: (h % 12 || 12) + (m ? ":" + pad(m) : "") + " " + (h < 12 ? "AM" : "PM") };
  }

  /* ======================================================================
     Small helpers
     ==================================================================== */
  function parseQuery(s) {
    var o = {}; s.replace(/^\?/, "").split("&").forEach(function (kv) {
      if (!kv) return; var i = kv.indexOf("=");
      var k = decodeURIComponent(i < 0 ? kv : kv.slice(0, i)), v = i < 0 ? "" : decodeURIComponent(kv.slice(i + 1).replace(/\+/g, " "));
      o[k] = v;
    });
    return o;
  }
  function h(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function add(parent) { for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]); return parent; }
  /* numerals in Roboto: wrap every run of digits in a .num span */
  function withNums(cls, text, tag) {
    var e = h(tag || "div", cls), parts = String(text).split(/(\d[\d:,.]*\d|\d)/);
    for (var i = 0; i < parts.length; i++) {
      if (!parts[i]) continue;
      if (i % 2) add(e, h("span", "num", parts[i])); else e.appendChild(document.createTextNode(parts[i]));
    }
    return e;
  }
  /* headline text: *one accent* becomes <em>, digits go to Roboto */
  function rich(cls, text, tag) {
    var e = h(tag || "div", cls), bits = String(text || "").split(/\*([^*]+)\*/);
    for (var i = 0; i < bits.length; i++) {
      if (!bits[i]) continue;
      var part = withNums("x", bits[i], i % 2 ? "em" : "span");
      part.className = "";
      e.appendChild(part);
    }
    return e;
  }
  function plain(text) { return String(text || "").replace(/\*([^*]+)\*/g, "$1"); }
  function fetchJSON(path) {
    return fetch(path + (path.indexOf("?") < 0 ? "?" : "&") + "v=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement("script"); s.src = src; s.async = true;
      s.onload = function () { res(); }; s.onerror = function () { rej(new Error("load " + src)); };
      document.head.appendChild(s);
    });
  }
  function overflows(el) { return el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1; }

  /* ======================================================================
     Stage scaling (contain) — previews correctly at any window size
     ==================================================================== */
  function fitStage() {
    // Near 16:9 (a TV): overfill by a few pixels so no hairline of background can show at the
    // screen edges and the stage's own clip edge sits off-screen. Other shapes (a desktop
    // preview window): letterbox. Offsets are whole pixels so edges never land on half pixels.
    var w = window.innerWidth, hh = window.innerHeight, sx = w / 1920, sy = hh / 1080;
    var near = Math.abs(sx - sy) / Math.max(sx, sy) < 0.03;
    var s = near ? Math.max(sx, sy) * 1.006 : Math.min(sx, sy);
    stage.style.transform = "translate(" + Math.round((w - 1920 * s) / 2) + "px," + Math.round((hh - 1080 * s) / 2) + "px) scale(" + s + ")";
  }
  window.addEventListener("resize", fitStage);
  fitStage();

  /* ======================================================================
     Clock + chrome
     ==================================================================== */
  function tickClock() {
    var v = nowV(), d = new Date(v), t = time12(v);
    document.getElementById("clock-hm").textContent = t.hm;
    document.getElementById("clock-ap").textContent = t.ap;
    document.getElementById("clock-date").textContent = DAYS[d.getUTCDay()] + ", " + MONTHS[d.getUTCMonth()] + " ";
    var dn = document.getElementById("clock-date");
    dn.appendChild(h("span", "num", String(d.getUTCDate())));
    document.getElementById("rest-clock").textContent = t.hm + " " + t.ap;
    var temp = wxFresh() ? Math.round(wx.current.temperature_2m) + "°" : "";
    document.getElementById("clock-temp").textContent = temp;
  }
  if (!STILL) {
    document.querySelector("#chrome .wordmark").className += " drift";
    document.querySelector("#chrome .clock").className += " drift";
  }

  /* ======================================================================
     Hours / rest screen
     ==================================================================== */
  function isOnHours() {
    if (HOLD === "rest") return false;
    if (HOLD) return true;
    var hrs = (cfg && cfg.hours) || { on: "06:00", off: "22:00" };
    var now = hmStr(nowV()), on = hrs.on || "06:00", off = hrs.off || "22:00";
    if (on === off) return true;
    return on < off ? (now >= on && now < off) : (now >= on || now < off);
  }
  function checkHours() {
    var on = isOnHours();
    if (!on && !resting) {
      resting = true;
      document.getElementById("rest").hidden = false;
      clearTimeout(timer);
      Music.pause();
    } else if (on && resting) {
      resting = false;
      document.getElementById("rest").hidden = true;
      Music.resume();
      advance();
    }
  }

  /* ======================================================================
     Data
     ==================================================================== */
  function refreshData(first) {
    var pc = fetchJSON(BASE + "lobby.json").then(function (c) { if (c && c.reel) cfg = c; }).catch(function () {});
    var pe = fetchJSON(BASE + "events.json").then(function (d) { if (d && d.events) events = d.events; }).catch(function () {});
    return Promise.all([pc, pe]);
  }

  /* ======================================================================
     Offline copy. Registers lobby-sw.js (scope: this page only), then asks
     for every file the page uses once more so the stick stores them. After
     that the page starts even when the Wi-Fi is not up yet (power cut).
     Off in QA/preview modes.
     ==================================================================== */
  function offlineCopy() {
    if (QA || Q.castdemo || !("serviceWorker" in navigator)) return;
    var warmed = false;
    function warm() {
      if (warmed) return; warmed = true;
      var seen = {}, urls = ["lobby.html"], i, m, re = /"([A-Za-z0-9_-]+\.jpe?g)"/g, text = "";
      try {
        var res = performance.getEntriesByType("resource");
        for (i = 0; i < res.length; i++) if (res[i].name.indexOf(location.origin) === 0) urls.push(res[i].name);
      } catch (e) {}
      try { text = JSON.stringify(cfg || {}); } catch (e2) {}
      while ((m = re.exec(text))) urls.push(BASE + "photos/" + m[1]);
      for (i = 0; i < urls.length; i++) {
        if (seen[urls[i]]) continue; seen[urls[i]] = 1;
        fetch(urls[i]).catch(function () {});
      }
    }
    navigator.serviceWorker.register("lobby-sw.js", { scope: "./lobby" }).then(function () {
      return navigator.serviceWorker.ready;
    }).then(function () {
      if (navigator.serviceWorker.controller) setTimeout(warm, 6000);
      navigator.serviceWorker.addEventListener("controllerchange", function () { setTimeout(warm, 6000); });
    }).catch(function () {});
  }

  /* ======================================================================
     Weather (Open-Meteo, free, no key). ?mock=1 uses a fixture built
     around the venue clock.
     ==================================================================== */
  var WMO = {
    0: ["sun", "Clear"], 1: ["sun", "Mostly clear"], 2: ["part", "Partly cloudy"], 3: ["cloud", "Cloudy"],
    45: ["fog", "Fog"], 48: ["fog", "Fog"], 51: ["rain", "Light drizzle"], 53: ["rain", "Drizzle"], 55: ["rain", "Drizzle"],
    56: ["rain", "Freezing drizzle"], 57: ["rain", "Freezing drizzle"], 61: ["rain", "Light rain"], 63: ["rain", "Rain"],
    65: ["rain", "Heavy rain"], 66: ["rain", "Freezing rain"], 67: ["rain", "Freezing rain"], 71: ["snow", "Light snow"],
    73: ["snow", "Snow"], 75: ["snow", "Heavy snow"], 77: ["snow", "Snow"], 80: ["rain", "Showers"], 81: ["rain", "Showers"],
    82: ["rain", "Heavy showers"], 85: ["snow", "Snow showers"], 86: ["snow", "Snow showers"],
    95: ["storm", "Thunderstorms"], 96: ["storm", "Thunderstorms"], 99: ["storm", "Thunderstorms"]
  };
  function wmo(c) { return WMO[c] || ["cloud", "Cloudy"]; }
  var ICONS = {
    sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.2v2M12 19.8v2M2.2 12h2M19.8 12h2M5 5l1.4 1.4M17.6 17.6L19 19M19 5l-1.4 1.4M6.4 17.6L5 19"/>',
    part: '<circle cx="8.5" cy="8.5" r="3.2"/><path d="M8.5 1.8v1.6M1.8 8.5h1.6M3.9 3.9l1.1 1.1M13.1 3.9L12 5"/><path d="M17.5 20H8a4 4 0 0 1 0-8 5.2 5.2 0 0 1 9.9 1.3A3.4 3.4 0 0 1 17.5 20z"/>',
    cloud: '<path d="M17.5 19H7a4.2 4.2 0 0 1 0-8.4 5.5 5.5 0 0 1 10.4 1.4A3.5 3.5 0 0 1 17.5 19z"/>',
    rain: '<path d="M17.5 15.5H7a4.2 4.2 0 0 1 0-8.4 5.5 5.5 0 0 1 10.4 1.4 3.5 3.5 0 0 1 .1 7z"/><path d="M8.5 19l-.9 2.4M12.5 19l-.9 2.4M16.5 19l-.9 2.4"/>',
    storm: '<path d="M17.5 14.5H7a4.2 4.2 0 0 1 0-8.4 5.5 5.5 0 0 1 10.4 1.4 3.5 3.5 0 0 1 .1 7z"/><path d="M12.6 16l-2.4 3.6h3l-2 3.4"/>',
    snow: '<path d="M17.5 15.5H7a4.2 4.2 0 0 1 0-8.4 5.5 5.5 0 0 1 10.4 1.4 3.5 3.5 0 0 1 .1 7z"/><path d="M9 19.2h.01M12 21h.01M15 19.2h.01"/>',
    fog: '<path d="M4 9h16M6 13h12M4 17h16"/>',
    moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>'
  };
  function icon(kind) {
    var w = document.createElement("span");
    w.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[kind] || ICONS.cloud) + "</svg>";
    return w.firstChild;
  }
  function wxFresh() {
    var w = (cfg && cfg.weather) || {};
    return !!(wx && wx.current && (Date.now() - wxAt) < (w.staleMinutes || 90) * 60000);
  }
  function mockWeather() {
    var v = nowV(), start = Date.UTC(new Date(v).getUTCFullYear(), new Date(v).getUTCMonth(), new Date(v).getUTCDate());
    var times = [], temps = [], codes = [], probs = [];
    for (var i = 0; i < 24 * 6; i++) {
      var t = start + i * 3600000, hr = i % 24;
      times.push(dateStr(t) + "T" + pad(hr) + ":00");
      temps.push(63 + 15 * Math.sin((hr - 9) / 24 * 2 * Math.PI) + (i / 24));
      var wet = hr >= 19 && hr <= 20 && i < 24;
      codes.push(wet ? 61 : (hr > 11 && hr < 18 ? 2 : 1));
      probs.push(wet ? 65 : 10);
    }
    var days = [], dmax = [], dmin = [], dcode = [];
    for (var d = 0; d < 6; d++) { days.push(dateStr(start + d * 864e5)); dmax.push(78 + (d % 3) * 2 - (d === 3 ? 6 : 0)); dmin.push(58 + (d % 2) * 3); dcode.push([2, 1, 3, 61, 0, 2][d]); }
    return {
      current: { temperature_2m: 74.4, apparent_temperature: 76.1, weather_code: 2, precipitation: 0 },
      hourly: { time: times, temperature_2m: temps, weather_code: codes, precipitation_probability: probs },
      daily: { time: days, weather_code: dcode, temperature_2m_max: dmax, temperature_2m_min: dmin }
    };
  }
  function loadWeather() {
    var w = (cfg && cfg.weather) || {};
    if (w.enabled === false) { wx = null; return Promise.resolve(); }
    if (MOCK) { wx = mockWeather(); wxAt = Date.now(); return Promise.resolve(); }
    var u = "https://api.open-meteo.com/v1/forecast?latitude=" + (w.lat || 28.0222) + "&longitude=" + (w.lon || -81.7328) +
      "&current=temperature_2m,apparent_temperature,weather_code,precipitation" +
      "&hourly=temperature_2m,weather_code,precipitation_probability" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min" +
      "&temperature_unit=fahrenheit&timezone=" + encodeURIComponent(TZ) + "&forecast_days=7";
    return fetch(u, { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("wx " + r.status); return r.json(); })
      .then(function (d) {
        if (d && d.current && d.hourly && d.daily && typeof d.current.temperature_2m === "number") { wx = d; wxAt = Date.now(); }
      })
      .catch(function () { /* keep the last good data until it goes stale; then the slide is skipped */ });
  }
  function rainCall(d) {
    var hh = d.hourly || {}, times = hh.time || [], now = nowV();
    if ((d.current.precipitation || 0) > 0) return "Rain falling now";
    for (var i = 0; i < times.length; i++) {
      var t = parseWall(times[i]); if (t < now - 3600000) continue;
      var ahead = (t - now) / 36e5; if (ahead > 12) break;
      var p = (hh.precipitation_probability || [])[i] || 0, c = (hh.weather_code || [])[i];
      if (p >= 55 || (c >= 61 && c <= 82) || c >= 95) {
        if (ahead < 1) return "Rain likely within the hour";
        return "Rain likely around " + time12(t).short;
      }
    }
    return null;
  }

  /* ======================================================================
     Music — YouTube IFrame Player API (lobby mode only)
     ==================================================================== */
  var Music = (function () {
    var player = null, ready = false, vol = 35, pausedByUs = false, apiLoading = false;
    var errTimes = [], recreateTimes = [], lastT = -1, stallCount = 0, giveUpUntil = 0, id = "";
    var vid = "", listId = "", listFailed = false;
    // music.url may be any YouTube link (watch?v=...&list=..., youtu.be/..., playlist?list=...);
    // music.playlistId still works. With a video and a list, the list plays; if the list will not
    // load in an embedded player (YouTube "Mix" lists often will not), the one video loops instead.
    function readSource() {
      var m = (cfg && cfg.music) || {}, u = String(m.url || "").trim(), v = "", l = String(m.playlistId || "").trim(), x;
      if (u) {
        x = /[?&]v=([A-Za-z0-9_-]{6,})/.exec(u) || /youtu\.be\/([A-Za-z0-9_-]{6,})/.exec(u) || /\/embed\/([A-Za-z0-9_-]{6,})/.exec(u);
        if (x) v = x[1];
        x = /[?&]list=([A-Za-z0-9_-]{6,})/.exec(u);
        if (x) l = x[1];
      }
      return { vid: v, list: l, key: v + "|" + l };
    }
    var tile = document.getElementById("music-tile"), titleEl = document.getElementById("music-title");

    function showTile(on) {
      tile.hidden = !on;
      if (on) { if (body.className.indexOf("has-tile") < 0) body.className += " has-tile"; }
      else body.className = body.className.replace(/\s*has-tile/g, "");
    }
    function setTitle(t) {
      titleEl.textContent = t || "";
      if (!t) return;
      // fit on one line: drop words until it fits (never clips)
      var words = t.split(/\s+/);
      while (overflows(titleEl) && words.length > 1) { words.pop(); titleEl.textContent = words.join(" ").replace(/[\s,;:\-–—|]+$/, "") + "…"; }
    }
    function gesture() {
      if (player && ready) { try { player.unMute(); player.setVolume(vol); } catch (e) {} }
      document.removeEventListener("keydown", gesture, true);
      document.removeEventListener("click", gesture, true);
      document.removeEventListener("touchstart", gesture, true);
    }
    function armGesture() {
      document.addEventListener("keydown", gesture, true);
      document.addEventListener("click", gesture, true);
      document.addEventListener("touchstart", gesture, true);
    }
    function create() {
      if (Date.now() < giveUpUntil) return;
      var holder = document.getElementById("music-player");
      holder.innerHTML = '<div id="yt-player"></div>';
      ready = false; lastT = -1; stallCount = 0;
      try {
        var useList = listId && !listFailed;
        var pv = { autoplay: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, playsinline: 1, rel: 0, loop: 1, modestbranding: 1 };
        if (useList) { pv.listType = "playlist"; pv.list = listId; }
        else if (vid) { pv.playlist = vid; }            // one video, looping
        var opts = { width: 356, height: 200, playerVars: pv };
        if (vid) opts.videoId = vid;
        opts.events = {
            onReady: function () {
              ready = true;
              try {
                player.setLoop(true);
                if (!cfg.music || cfg.music.shuffle !== false) player.setShuffle(true);
                player.setVolume(vol); player.unMute();
                if (resting) { pausedByUs = true; player.pauseVideo(); }
                else if (useList && !vid) player.playVideoAt(0);
                else player.playVideo();
              } catch (e) {}
              showTile(true);
              setTimeout(function () {   // autoplay with sound blocked? start muted, unmute on first key/click
                try {
                  var st = player.getPlayerState();
                  if (!resting && st !== 1 && st !== 3) { player.mute(); player.playVideo(); armGesture(); }
                  else if (player.isMuted && player.isMuted()) armGesture();
                } catch (e) {}
              }, 3500);
            },
            onStateChange: function (ev) {
              if (ev.data === 1) {
                try { var d = player.getVideoData(); setTitle(d && d.title); } catch (e) {}
              } else if (ev.data === 0) {
                setTimeout(function () { try { if (player.getPlayerState() === 0) again(); } catch (e) {} }, 1500);
              }
            },
            onError: function () { onErr(); }
        };
        player = new window.YT.Player("yt-player", opts);
      } catch (e) { showTile(false); }
    }
    function onErr() {
      var now = Date.now();
      errTimes.push(now); errTimes = errTimes.filter(function (t) { return now - t < 300000; });
      if (vid && listId && !listFailed && errTimes.length >= 2) {   // the list will not play embedded: loop the one video
        listFailed = true; errTimes = []; recreateTimes = [];
        try { if (player && player.destroy) player.destroy(); } catch (e0) {}
        player = null; ready = false; setTimeout(create, 1500); return;
      }
      if (errTimes.length >= 4) { errTimes = []; recreate(); return; }
      try { player.nextVideo(); } catch (e) { recreate(); }
    }
    function recreate() {
      var now = Date.now();
      recreateTimes.push(now); recreateTimes = recreateTimes.filter(function (t) { return now - t < 1800000; });
      try { if (player && player.destroy) player.destroy(); } catch (e) {}
      player = null; ready = false;
      if (recreateTimes.length >= 3) {   // something is wrong upstream: rest for 30 min, no tile
        showTile(false); giveUpUntil = now + 1800000; recreateTimes = [];
        setTimeout(function () { if (window.YT && window.YT.Player) create(); }, 1800000 + 1000);
        return;
      }
      setTimeout(create, 4000);
    }
    function again() {   // a video ended: next one in the list, or start the one video over
      try {
        var pl = player.getPlaylist() || [];
        if (pl.length > 1) player.nextVideo(); else { player.seekTo(0, true); player.playVideo(); }
      } catch (e) {}
    }
    function watchdog() {
      if (!player || !ready || resting || pausedByUs) return;
      try {
        var st = player.getPlayerState(), t = player.getCurrentTime();
        if (st === 1 || st === 3 || st === -1 || st === 5) {
          if (t === lastT) stallCount++; else stallCount = 0;
          lastT = t;
          if (stallCount === 3) player.nextVideo();          // ~60 s without progress
          else if (stallCount >= 6) { stallCount = 0; recreate(); }
        } else if (st === 2) { player.playVideo(); }          // paused by something else
        else if (st === 0) { again(); }
      } catch (e) { recreate(); }
    }
    function start() {
      if (ROOM) return;                               // room mode is silent
      if (MOCK) {
        var holder = document.getElementById("music-player");
        holder.innerHTML = "";
        var img = h("img"); img.src = BASE + "photos/lounge.jpg"; img.alt = "";
        holder.appendChild(img);
        showTile(true);
        setTitle("Lobby playlist preview track with a long title that has to fit");
        return;
      }
      var src = readSource(); id = src.key === "|" ? "" : src.key; vid = src.vid; listId = src.list; listFailed = false;
      vol = Math.max(0, Math.min(100, +(cfg && cfg.music && cfg.music.volume) || 35));
      if (!id || apiLoading) return;
      apiLoading = true;
      window.onYouTubeIframeAPIReady = function () { create(); };
      loadScript("https://www.youtube.com/iframe_api").catch(function () { apiLoading = false; showTile(false); });
      setInterval(watchdog, 20000);
    }
    function configChanged() {
      if (ROOM || MOCK) return;
      var src = readSource(), nid = src.key === "|" ? "" : src.key;
      vol = Math.max(0, Math.min(100, +(cfg && cfg.music && cfg.music.volume) || 35));
      if (nid === id) { try { if (player && ready) player.setVolume(vol); } catch (e) {} return; }
      id = nid; vid = src.vid; listId = src.list; listFailed = false;
      if (!id) { try { if (player) player.destroy(); } catch (e) {} player = null; showTile(false); return; }
      if (window.YT && window.YT.Player) { try { if (player) player.destroy(); } catch (e) {} create(); }
      else start();
    }
    // Diagnostics for whoever is checking the page: what the player is doing right now.
    window.__lobbyMusic = function () {
      var o = { source: id, video: vid, list: listId, listFailed: listFailed, ready: ready, tile: !tile.hidden };
      try { if (player && ready) { o.state = player.getPlayerState(); o.muted = player.isMuted(); o.volume = player.getVolume(); o.time = Math.round(player.getCurrentTime()); o.title = (player.getVideoData() || {}).title; o.listLength = (player.getPlaylist() || []).length; } } catch (e) { o.error = String(e); }
      return o;
    };
    return {
      start: start, configChanged: configChanged,
      pause: function () { pausedByUs = true; try { if (player && ready) player.pauseVideo(); } catch (e) {} },
      resume: function () { pausedByUs = false; try { if (player && ready) player.playVideo(); } catch (e) {} }
    };
  })();

  /* ======================================================================
     Cast receiver hooks (room mode). The receiver itself lives in cast/.
     ==================================================================== */
  var Cast = (function () {
    var strip = document.getElementById("cast-strip"), layer = document.getElementById("cast-layer"), code = "";
    function strip_(on) {
      strip.hidden = !on;
      if (on) { if (body.className.indexOf("has-strip") < 0) body.className += " has-strip"; }
      else body.className = body.className.replace(/\s*has-strip/g, "");
      if (current) settle(current.el);
    }
    function hooks() {
      return {
        room: ROOM,
        videoEl: document.getElementById("cast-video"),
        onCode: function (c, displayUrl) {
          code = String(c || "").replace(/\D/g, "");
          if (code.length !== 6) { strip_(false); return; }
          document.getElementById("cast-code").textContent = code.slice(0, 3) + " " + code.slice(3);
          document.getElementById("cast-url").textContent = displayUrl || (cfg && cfg.cast && cfg.cast.displayUrl) || "jadewh.com/cast";
          strip_(true);
        },
        onStatus: function (state) {
          if (state === "offline") strip_(false);
          else if (state === "ready" && code) strip_(true);
        },
        onStart: function () {
          casting = true; clearTimeout(timer);
          layer.hidden = false;
        },
        onEnd: function () {
          layer.hidden = true;
          if (casting) { casting = false; advance(); }
        }
      };
    }
    function init() {
      if (!ROOM) return;
      if (CASTDEMO) {
        window.JadeCast = {
          initReceiver: function (o) {
            window.__lobbyCastDemo = o;   // QA: call onStart/onEnd to exercise the share layer
            setTimeout(function () { o.onStatus("ready"); o.onCode("482913", (cfg && cfg.cast && cfg.cast.displayUrl) || "jadewh.com/cast"); }, 30);
          }
        };
        go(); return;
      }
      loadScript("cast/peerjs.min.js")
        .then(function () { return loadScript("cast/cast-receiver.js"); })
        .then(go)
        .catch(function () { strip_(false); });
    }
    function go() {
      if (!window.JadeCast || typeof window.JadeCast.initReceiver !== "function") { strip_(false); return; }
      try { window.JadeCast.initReceiver(hooks()); } catch (e) { strip_(false); }
    }
    return { init: init };
  })();

  /* ======================================================================
     Slides
     ==================================================================== */
  function photoLayer(file, focus, kb, durS) {
    var wrap = h("div", "photo"), img = h("img");
    img.alt = "";
    img.style.objectPosition = focus || "50% 50%";
    if (kb && !STILL) {
      var dx = { left: "-34px", right: "34px", up: "0px", down: "0px" }[kb] || "0px";
      var dy = { up: "-22px", down: "22px", left: "-8px", right: "8px" }[kb] || "0px";
      img.className = "kb";
      img.style.setProperty("--kb-x", dx); img.style.setProperty("--kb-y", dy);
      img.style.setProperty("--kb-dur", (durS || 12) + "s");
    }
    img.src = BASE + "photos/" + file;
    wrap.appendChild(img);
    return { el: wrap, img: img };
  }
  function waitImg(img) {
    return new Promise(function (res, rej) {
      var done = false, to = setTimeout(function () { if (!done) { done = true; rej(new Error("img timeout")); } }, 12000);
      function ok() { if (!done) { done = true; clearTimeout(to); res(); } }
      function bad() { if (!done) { done = true; clearTimeout(to); rej(new Error("img " + img.src)); } }
      if (img.complete && img.naturalWidth) return ok();
      img.addEventListener("load", function () { (img.decode ? img.decode().catch(function () {}) : Promise.resolve()).then(ok); });
      img.addEventListener("error", bad);
    });
  }
  function dwellOf(kind) { if (DWELL_QA) return Math.max(2, DWELL_QA); var d = (cfg.dwell || {})[kind]; return Math.max(4, +d || 10); }

  /* Upcoming = not yet ended (venue clock). Missing end → start + 2 h. */
  function upcoming(kinds) {
    var now = nowV();
    return events.filter(function (e) {
      if (kinds.indexOf(e.kind) < 0) return false;
      var s = parseWall(e.start), en = e.end ? parseWall(e.end) : s + 7200000;
      return !isNaN(s) && en > now;
    }).sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });
  }
  function dayLabel(startV) {
    var now = nowV(), today = dateStr(now), d = dateStr(startV);
    var dd = new Date(startV);
    if (d === today) return { text: new Date(startV).getUTCHours() >= 17 ? "Tonight" : "Today", now: true };
    if (d === dateStr(now + 864e5)) return { text: "Tomorrow", now: false };
    var diff = (parseWall(d) - parseWall(today)) / 864e5;
    if (diff < 7) return { text: DAYS[dd.getUTCDay()], now: false };
    return { text: DAYS3[dd.getUTCDay()] + ", " + MON3[dd.getUTCMonth()] + " " + dd.getUTCDate(), now: false };
  }

  function offerLive() {
    var o = cfg.offer;
    if (!o || o.enabled === false || !o.headline || !o.sentence || /^(PLACEHOLDER|PENDING)/.test(o.headline)) return false;
    return !o.endsOn || dateStr(nowV()) <= o.endsOn;
  }
  function available(kind) {
    switch (kind) {
      case "offer": return offerLive();
      case "bigscreen": return upcoming(["movie", "sports"]).length > 0;
      case "community": return upcoming(["community"]).length > 0;
      case "weather": return wxFresh() && !!(wx.daily && wx.daily.time && wx.daily.time.length >= 6);
      case "visit": return !!cfg.visit;
      default: return true;
    }
  }

  var builders = {
    reel: function (item) {
      var el = h("div", "slide reel" + (item.scrim === "strong" ? " strong" : "")), dur = dwellOf("reel") + (cfg.transitionSeconds || 1.4) * 2;
      var ph = photoLayer(item.photo, item.focus, item.drift || "left", dur);
      var place = item.place === "top-left" ? "tl" : "bl";
      add(el, ph.el, h("div", "scrim side"), h("div", "scrim cap-" + place), place === "bl" ? h("div", "scrim top") : null);
      var cap = h("div", "cap " + place);
      var lab = h("div", "cap-label"); lab.appendChild(withNums("cap-label-t fit1", item.label || "", "span"));
      add(cap, lab, rich("cap-line", item.line || ""));
      el.appendChild(cap);
      return waitImg(ph.img).then(function () { return el; });
    },

    offer: function () {
      var o = cfg.offer, el = h("div", "slide offer");
      var ph = photoLayer(o.photo || "offer-pool.jpg", o.focus, STILL ? null : "up", dwellOf("offer") + 3);
      var panel = h("div", "panel"), b = h("div", "body");
      add(b, h("div", "rule"),
        rich("headline h-display fit1", o.headline),
        withNums("sentence", o.sentence),
        withNums("terms shrink", (o.terms || []).join(" ")),
        o.disclaimer ? h("div", "disc", o.disclaimer) : null);
      add(el, ph.el, h("div", "scrim top"), panel, b);
      return waitImg(ph.img).then(function () { return el; });
    },

    bigscreen: function () {
      var c = cfg.bigscreen || {}, el = h("div", "slide bigscreen");
      var ph = photoLayer(c.photo || "theater.jpg", c.focus, null);
      var b = h("div", "body"), rows = h("div", "rows trim");
      add(b, rich("h-display fit1", c.title || "On the big screen"), h("div", "sub fit1", c.where || ""), rows);
      upcoming(["movie", "sports"]).slice(0, c.max || 6).forEach(function (e) {
        var s = parseWall(e.start), dl = dayLabel(s), t = time12(s);
        var row = h("div", "row"), when = h("div", "when"), what = h("div", "what");
        add(when, withNums("when-day" + (dl.now ? " now" : ""), dl.text), h("div", "when-time num", t.short));
        var meta = e.kind === "movie"
          ? [e.year, e.rating ? (e.rating === "NR" ? "Not rated" : "Rated " + e.rating) : ""].filter(Boolean).join(", ")
          : (e.series || "");
        add(what, h("div", "what-title fit1", e.title), meta ? withNums("what-meta fit1", meta) : null);
        add(row, when, what);
        rows.appendChild(row);
      });
      add(el, ph.el, h("div", "scrim top"), b);
      return waitImg(ph.img).then(function () { return el; });
    },

    community: function () {
      var c = cfg.community || {}, el = h("div", "slide community");
      var ph = photoLayer(c.photo || "lounge-seating.jpg", c.focus, STILL ? null : "left", dwellOf("community") + 3);
      var evs = h("div", "events trim-x");
      upcoming(["community"]).slice(0, c.max || 4).forEach(function (e) {
        var s = parseWall(e.start), d = new Date(s), dl = dayLabel(s), t = time12(s);
        var ev = h("div", "ev"), date = h("div", "ev-date");
        var mo = h("div", "ev-month");
        add(mo, h("div", null, MONTHS[d.getUTCMonth()]), h("div", "ev-wd" + (dl.now ? " now" : ""), dl.now || dl.text === "Tomorrow" ? dl.text : DAYS[d.getUTCDay()]));
        add(date, h("div", "ev-day num", String(d.getUTCDate())), mo);
        var where = e.place ? " in the " + e.place.replace(/^the\s+/i, "") : "";
        add(ev, date, h("div", "ev-title", e.title), withNums("ev-meta", t.short + where));
        evs.appendChild(ev);
      });
      add(el, ph.el, h("div", "scrim cap-bl"), h("div", "scrim top"), rich("h-display fit1", c.title || "Happening at The Jade"), evs);
      return waitImg(ph.img).then(function () { return el; });
    },

    weather: function () {
      var w = cfg.weather || {}, d = wx, c = d.current, m = wmo(c.weather_code);
      var el = h("div", "slide weather");
      var ph = photoLayer(w.photo || "sky-pool.jpg", w.focus, STILL ? null : "right", dwellOf("weather") + 3);
      var nowBox = h("div", "wx-now");
      var hi = Math.round(d.daily.temperature_2m_max[0]), lo = Math.round(d.daily.temperature_2m_min[0]);
      var call = rainCall(d);
      var tw = h("div", "wx-tempwrap");
      add(tw, h("div", "wx-temp num", Math.round(c.temperature_2m) + "°"));
      add(nowBox,
        h("div", "wx-place", (w.place || "Winter Haven") + " right now"),
        h("div", "wx-cond h-display fit1", m[1]),
        tw,
        withNums("wx-feel", "Feels like " + Math.round(c.apparent_temperature) + "°. Today’s high " + hi + "°, low " + lo + "°."));
      if (call) { var al = h("div", "wx-alert"); add(al, icon("rain"), h("span", null, call)); nowBox.appendChild(al); }

      // next hours: the next four whole hours, at 3-hour steps
      var hrs = h("div", "wx-hours"), hh = d.hourly, now = nowV(), picked = 0;
      for (var i = 0; i < hh.time.length && picked < 4; i++) {
        var t = parseWall(hh.time[i]); if (t - now < 40 * 60000) continue;
        if (picked > 0 && (t - parseWall(hrs.lastT)) < 2 * 3600000) continue;
        hrs.lastT = hh.time[i];
        var p = (hh.precipitation_probability || [])[i] || 0, code = hh.weather_code[i];
        var wet = p >= 55 || (code >= 61 && code <= 82) || code >= 95;
        var row = h("div", "wx-h" + (wet ? " wet" : ""));
        var hr = new Date(t).getUTCHours(), kind = wmo(code)[0];
        if ((hr >= 19 || hr < 7) && (kind === "sun" || kind === "part")) kind = "moon";
        add(row, withNums("wx-h-t", time12(t).short), icon(kind), h("div", "wx-h-temp num", Math.round(hh.temperature_2m[i]) + "°"),
          p >= 20 ? withNums("wx-h-p", p + "% rain") : h("div", "wx-h-p", ""));
        hrs.appendChild(row); picked++;
      }

      var days = h("div", "wx-days");
      for (var k = 1; k <= 5 && k < d.daily.time.length; k++) {
        var dv = parseWall(d.daily.time[k]), dn = new Date(dv);
        var dc = h("div", "wx-d"), tt = h("div", "wx-d-t");
        add(tt, h("span", "wx-d-hi num", Math.round(d.daily.temperature_2m_max[k]) + "°"), h("span", "wx-d-lo num", Math.round(d.daily.temperature_2m_min[k]) + "°"));
        add(dc, h("div", "wx-d-name", k === 1 ? "Tomorrow" : DAYS[dn.getUTCDay()]), icon(wmo(d.daily.weather_code[k])[0]), tt);
        days.appendChild(dc);
      }
      add(el, ph.el, h("div", "scrim wx"), h("div", "scrim wxb"), nowBox, hrs, days);
      return waitImg(ph.img).then(function () { return el; });
    },

    visit: function () {
      var v = cfg.visit, el = h("div", "slide visit");
      var ph = photoLayer(v.photo || "leasing.jpg", v.focus, STILL ? null : "left", dwellOf("visit") + 3);
      var b = h("div", "body"), facts = h("div", "facts");
      var today = dateStr(nowV()), closed = (v.closures || []).filter(function (c) { return c && c.date === today; })[0];
      var reach = h("div", "reach");
      add(reach, withNums("fact fact-phone", v.phone || ""), h("div", "fact fact-web", v.web || ""));
      add(facts, reach,
        closed ? withNums("fact fact-closed", closed.label || "The leasing office is closed today") : withNums("fact fact-hours", v.hours || ""));
      add(b, rich("h-display", v.headline || ""), v.line ? h("div", "line", v.line) : null, facts);
      add(el, ph.el, h("div", "scrim cap-bl"), h("div", "scrim top"), b);
      return waitImg(ph.img).then(function () { return el; });
    }
  };

  /* Fit pass (after the slide is in the DOM and fonts are loaded):
     .fit1   single line; shrink to a floor, then allow wrapping
     .shrink block; shrink to a floor while its column overflows
     .trim   list; drop trailing rows while it overflows (keeps at least one)
     .trim-x row of columns; drop trailing columns while any column overflows */
  function settle(el) {
    var i, list;
    list = el.querySelectorAll(".fit1");
    for (i = 0; i < list.length; i++) fitOne(list[i]);
    list = el.querySelectorAll(".trim");
    for (i = 0; i < list.length; i++) {
      var t = list[i];
      while (t.scrollHeight > t.clientHeight + 1 && t.children.length > 1) t.removeChild(t.lastChild);
    }
    list = el.querySelectorAll(".trim-x");
    for (i = 0; i < list.length; i++) {
      var r = list[i];
      while (r.children.length > 1 && (overflows(r) || anyOver(r))) r.removeChild(r.lastChild);
    }
    list = el.querySelectorAll(".shrink");
    for (i = 0; i < list.length; i++) {
      var s = list[i], col = s.parentNode, fs = parseFloat(getComputedStyle(s).fontSize), n = 0;
      while (col.scrollHeight > col.clientHeight + 1 && fs > 34 && n++ < 20) { fs -= 1; s.style.fontSize = fs + "px"; }
    }
  }
  function anyOver(r) { for (var i = 0; i < r.children.length; i++) if (r.children[i].scrollHeight > r.children[i].clientHeight + 1) return true; return false; }
  function fitOne(e) {
    var base = e.getAttribute("data-fs");
    if (!base) { base = parseFloat(getComputedStyle(e).fontSize); e.setAttribute("data-fs", base); }
    base = +base;
    e.style.fontSize = ""; e.style.whiteSpace = "";
    var floor = Math.max(26, Math.round(base * 0.72)), fs = base, n = 0;
    while (e.scrollWidth > e.clientWidth + 1 && fs > floor && n++ < 60) { fs -= 2; e.style.fontSize = fs + "px"; }
    if (e.scrollWidth > e.clientWidth + 1) e.style.whiteSpace = "normal";
  }

  /* ---- sequence ------------------------------------------------------ */
  function seqList() {
    var s = (cfg.sequence || {})[MODE] || (cfg.sequence || {}).lobby;
    return (s && s.length) ? s : ["reel", "offer", "reel", "bigscreen", "reel", "community", "reel", "weather", "reel", "visit"];
  }
  function nextReel(tag) {
    var items = (cfg.reel || []).filter(function (r) { return !tag || (r.tags || []).indexOf(tag) >= 0; });
    if (!items.length) items = cfg.reel || [];
    if (!items.length) return null;
    var key = tag || "*", p = reelPtr[key] || 0;
    var it = items[p % items.length]; reelPtr[key] = p + 1;
    // avoid showing the photo that is on screen right now
    if (current && current.spec && current.spec.item === it && items.length > 1) { it = items[(p + 1) % items.length]; reelPtr[key] = p + 2; }
    return it;
  }
  function specFor(id) {
    var m = /^reel-(.+)$/.exec(id);
    if (m) { var it = (cfg.reel || []).filter(function (r) { return r.id === m[1]; })[0]; return it ? { kind: "reel", item: it, id: id } : null; }
    if (builders[id] && id !== "reel") return available(id) ? { kind: id, id: id } : null;
    return null;
  }
  function nextSpec() {
    if (HOLD) {
      var held = specFor(HOLD);
      body.setAttribute("data-held-available", held ? "1" : "0");
      if (held) return held;
      // held slide is not available (expired offer, no events, no weather): show what the loop would
    }
    var s = seqList();
    for (var tries = 0; tries < s.length * 2; tries++) {
      var entry = String(s[seqIdx % s.length]); seqIdx++;
      var parts = entry.split(":"), kind = parts[0];
      if (kind === "reel") { var it = nextReel(parts[1]); if (it) return { kind: "reel", item: it, id: "reel-" + it.id }; continue; }
      if (builders[kind] && available(kind)) return { kind: kind, id: kind };
    }
    var any = nextReel(); return any ? { kind: "reel", item: any, id: "reel-" + any.id } : null;
  }

  /* ---- loop ---------------------------------------------------------- */
  function advance() {
    clearTimeout(timer);
    if (!cfg || resting || casting || advancing) return;
    advancing = true;
    var spec = nextSpec();
    if (!spec) { advancing = false; timer = setTimeout(advance, 5000); return; }
    var p;
    try { p = builders[spec.kind](spec.item); } catch (e) { p = Promise.reject(e); }
    p.then(function (el) {
      advancing = false;
      if (resting || casting) return;
      show(el, spec);
    }, function () {
      advancing = false;
      noteError();
      timer = setTimeout(advance, 300);          // skip a slide that failed to build
    });
  }
  function show(el, spec) {
    var prev = current;
    el.setAttribute("data-slide", spec.id);
    slidesEl.appendChild(el);
    try { settle(el); } catch (e) {}
    // force style flush so the fade runs
    void el.offsetWidth;
    el.className += " on";
    current = { el: el, spec: spec };
    body.setAttribute("data-slide", spec.id);
    lastAdvance = Date.now(); forcedAdvances = 0;
    var x = ((cfg.transitionSeconds || 1.4) * 1000) + 200;
    if (prev) setTimeout(function () { if (prev.el.parentNode) prev.el.parentNode.removeChild(prev.el); }, STILL ? 0 : x);
    // keep at most two slides in the DOM
    while (slidesEl.children.length > 2) slidesEl.removeChild(slidesEl.firstChild);
    if (HOLD) return;
    var dwell = dwellOf(spec.kind) * 1000;
    timer = setTimeout(advance, Math.max(1500, dwell - 1200)); // build the next one (photo preload) just before the cut
  }

  /* ======================================================================
     Recovery: errors, watchdog, nightly reload, data refresh
     ==================================================================== */
  function noteError() {
    var now = Date.now();
    errorTimes.push(now); errorTimes = errorTimes.filter(function (t) { return now - t < 600000; });
    if (errorTimes.length >= 10 && !QA) location.reload();
  }
  window.addEventListener("error", function (e) {
    if (e && e.target && e.target !== window && e.target.tagName) return; // resource errors handled where loaded
    noteError(); if (!advancing && !HOLD) { clearTimeout(timer); timer = setTimeout(advance, 500); }
  }, true);
  window.addEventListener("unhandledrejection", function () { noteError(); });

  setInterval(function () {
    tickClock();
    if (!cfg) return;
    checkHours();
    // nightly reload at 4:00 AM venue time (not while time-travelling)
    if (isNaN(atBase) && hmStr(nowV()) === "04:00" && Date.now() - loadedAt > 600000) location.reload();
    // loop watchdog
    if (!HOLD && !resting && !casting && Date.now() - lastAdvance > 90000) {
      forcedAdvances++; lastAdvance = Date.now(); advancing = false;
      if (forcedAdvances >= 3 && !QA) location.reload(); else advance();
    }
  }, 1000);

  setInterval(function () {
    refreshData().then(function () { Music.configChanged(); });
  }, 5 * 60000);
  setInterval(loadWeather, 20 * 60000);

  /* ======================================================================
     Boot
     ==================================================================== */
  function fontsReady() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    var f = ['500 40px "Cormorant"', '400 40px "Poppins"', '500 40px "Poppins"', '400 40px "Roboto"', '500 40px "Roboto"'];
    return Promise.all(f.map(function (x) { return document.fonts.load(x).catch(function () {}); }))
      .then(function () { return document.fonts.ready; });
  }
  function boot() {
    tickClock();
    refreshData(true).then(function () {
      offlineCopy();
      if (!cfg) {                    // no config yet: show the rest card (never blank) and retry
        document.getElementById("rest").hidden = false;
        setTimeout(boot, 30000);
        return;
      }
      document.getElementById("rest").hidden = true;
      if (cfg.transitionSeconds) stage.style.setProperty("--xfade", (+cfg.transitionSeconds) + "s");
      if (HOLD) body.setAttribute("data-hold", HOLD);
      body.setAttribute("data-mode", MODE);
      return Promise.all([fontsReady(), loadWeather()]).then(function () {
        tickClock();
        Music.start();
        Cast.init();
        checkHours();
        if (!resting) advance();
        body.setAttribute("data-booted", "1");
      });
    });
  }
  boot();

  // QA hook: lets the headless checker know when a held slide has settled.
  window.__lobby = { nowV: nowV, current: function () { return current && current.spec && current.spec.id; }, mode: MODE };
})();
