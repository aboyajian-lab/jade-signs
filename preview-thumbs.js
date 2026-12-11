/* preview-thumbs.js: shared by the preview pages (lobby-preview.html, street-preview.html).
   View-only helpers. Nothing here changes what a screen shows.

   1. Pictures. tools/build_thumbs.py renders every slide to a JPEG once an hour (GitHub Actions,
      .github/workflows/preview-thumbs.yml) and publishes them with a manifest.json on the
      `preview-thumbs` branch. JadeThumbs.load() fetches that manifest; JadeThumbs.pic() turns a
      manifest entry into a safe image URL.
        ?thumbs=off          never use pictures (always live views)
        ?thumbs=_thumbs/     read the manifest from this same-site folder instead (local testing)
   2. Live views. When there is no picture for a card, JadeThumbs.live() loads the real page in an
      iframe, steadily: a quiet cover stays on top until the page has drawn the slide (or 6 s after
      it loaded), a few load at a time, starting well before they scroll into view, and a loaded one
      is only dropped when there are too many, farthest first. */
(function () {
  "use strict";
  var REMOTE = "https://raw.githubusercontent.com/aboyajian-lab/jade-signs/preview-thumbs/";
  var MAX_AGE_MS = 26 * 3600 * 1000;
  var TZ = "America/New_York";
  var QS = new URLSearchParams(location.search);

  function source() {
    var t = QS.get("thumbs");
    if (t === "off") return { mode: "off", base: "" };
    if (t != null && t !== "") {
      // same-site relative folder only: no leading slash, no "..", no "//", ends with "/"
      if (/^[\w./-]+\/$/.test(t) && t.charAt(0) !== "/" && t.indexOf("..") < 0 && t.indexOf("//") < 0) return { mode: "local", base: t };
      return { mode: "off", base: "" };
    }
    return { mode: "remote", base: REMOTE };
  }
  var SRC = source();

  var fmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  function nowWall() {
    var p = {}; fmt.formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    return p.year + "-" + p.month + "-" + p.day + "T" + (p.hour === "24" ? "00" : p.hour) + ":" + p.minute;
  }

  var manifestP = null;
  function load() {
    if (manifestP) return manifestP;
    if (SRC.mode === "off") { manifestP = Promise.resolve(null); return manifestP; }
    var url = SRC.base + "manifest.json" + (SRC.mode === "local" ? "?t=" + Date.now() : "");
    var p = fetch(url, { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (m) {
        if (!m || m.v !== 1 || typeof m.date !== "string" || typeof m.built !== "string") return null;
        return m;
      })
      .catch(function () { return null; });
    // never hold the page up for long: after 5 s go on without pictures
    manifestP = Promise.race([p, new Promise(function (res) { setTimeout(function () { res(null); }, 5000); })]);
    return manifestP;
  }
  /* the pictures can stand in for the chosen moment: built for that venue date, less than 26 h old */
  function usable(m, date) {
    if (!m || m.date !== date) return false;
    var t = Date.parse(m.built);
    return !isNaN(t) && Date.now() - t < MAX_AGE_MS && Date.now() - t > -3600 * 1000;
  }
  /* the pictures are from a nearby day (within `days` of the chosen one): good enough for slides
     that do not change by the day. GitHub often runs the hourly job late or skips it. */
  function near(m, date, days) {
    if (!m || !/^\d{4}-\d{2}-\d{2}$/.test(m.date) || !/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return false;
    var a = Date.UTC(+m.date.slice(0, 4), +m.date.slice(5, 7) - 1, +m.date.slice(8, 10));
    var b = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10));
    return Math.abs(a - b) <= (days || 3) * 86400000;
  }
  function pic(m, rel) {
    if (!m || typeof rel !== "string" || !/^[\w/-]+\.jpg$/.test(rel) || rel.indexOf("..") >= 0 || rel.charAt(0) === "/") return null;
    return SRC.base + rel + "?v=" + String(m.built).replace(/[^0-9]/g, "");
  }
  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function clock(w) {         // "3:37 AM" from "YYYY-MM-DDTHH:MM"
    var h = +w.slice(11, 13), mi = w.slice(14, 16);
    return (h % 12 || 12) + ":" + mi + " " + (h < 12 ? "AM" : "PM");
  }
  function dayLabel(d) {      // "Fri Dec 11" from "YYYY-MM-DD"
    var x = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)));
    return DAYS[x.getUTCDay()] + " " + MON[x.getUTCMonth()] + " " + x.getUTCDate();
  }

  /* ---- steady live views ------------------------------------------------------------------
     opts.ready(win, card) -> true once the page in the frame has drawn the card's slide.
     Each card: card.__url (frame URL), and an element matching opts.box ('.thumb') holding the
     frame. The loader adds a cover (.sk) on top; it fades out once the slide is drawn. */
  var CSS = ".thumb .sk{position:absolute;inset:0;z-index:2;background:#0c1012;transition:opacity .15s ease;pointer-events:none}" +
    ".thumb .sk::before,.thumb .sk::after{content:'';position:absolute;left:9%;height:7%;border-radius:4px;background:#161c1f}" +
    ".thumb .sk::before{top:58%;width:46%}.thumb .sk::after{top:71%;width:28%}" +
    ".thumb .sk.gone{opacity:0}" +
    ".thumb iframe.lv{position:absolute;inset:0;width:100%;height:100%;border:0;pointer-events:none;background:#000;z-index:1}";
  var cssDone = false;
  function addCss() { if (cssDone) return; cssDone = true; var s = document.createElement("style"); s.textContent = CSS; document.head.appendChild(s); }

  function live(opts) {
    addCss();
    var narrow = Math.min(innerWidth, screen.width || innerWidth) < 700;
    var CAP = opts.cap || (narrow ? 10 : 24), MAXLOAD = opts.maxLoading || (narrow ? 2 : 3);
    var READY_WAIT = 6000;
    var cards = [], inRange = new Set(), loading = [], loaded = [], stats = { timeouts: 0, unloads: 0, readies: 0 };
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) inRange.add(e.target); else inRange.delete(e.target); });
      pump();
    }, { rootMargin: "800px 0px" });

    function boxOf(card) { return card.querySelector(opts.box || ".thumb"); }
    function cover(card) {
      var b = boxOf(card), sk = b.querySelector(".sk");
      if (!sk) { sk = document.createElement("div"); sk.className = "sk"; sk.setAttribute("aria-hidden", "true"); b.appendChild(sk); }
      sk.classList.remove("gone");
      return sk;
    }
    function dist(card) {
      var r = card.getBoundingClientRect(), mid = innerHeight / 2;
      return Math.abs(r.top + r.height / 2 - mid);
    }
    function inView(card) { var r = card.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }

    function add(card) {
      cover(card); card.__lv = ""; cards.push(card); io.observe(card);
    }
    function pump() {
      while (loading.length < MAXLOAD) {
        var best = null, bd = Infinity;
        inRange.forEach(function (c) { if (!c.__lv && c.isConnected) { var d = dist(c); if (d < bd) { bd = d; best = c; } } });
        if (!best) return;
        start(best);
      }
    }
    function start(card) {
      card.__lv = "loading"; loading.push(card);
      var f = document.createElement("iframe");
      f.className = "lv"; f.setAttribute("aria-hidden", "true"); f.tabIndex = -1; f.setAttribute("scrolling", "no");
      var t0 = Date.now(), loadedAt = 0;
      f.addEventListener("load", function () { loadedAt = Date.now(); });
      f.src = card.__url;
      boxOf(card).insertBefore(f, boxOf(card).firstChild);
      card.__frame = f;
      var iv = setInterval(function () {
        if (card.__frame !== f) { clearInterval(iv); return; }
        var ok = false;
        try { ok = !!(f.contentWindow && opts.ready(f.contentWindow, card)); } catch (e) {}
        var late = loadedAt ? Date.now() - loadedAt > READY_WAIT : Date.now() - t0 > READY_WAIT + 8000;
        if (ok || late) {
          clearInterval(iv);
          if (!ok) { stats.timeouts++; card.setAttribute("data-live", "timeout"); } else { stats.readies++; card.setAttribute("data-live", "ready"); }
          // one more frame so the slide is painted, then lift the cover
          setTimeout(function () {
            if (card.__frame !== f) return;
            var sk = boxOf(card).querySelector(".sk"); if (sk) sk.classList.add("gone");
            done(card);
          }, ok ? 120 : 0);
        }
      }, 150);
    }
    function done(card) {
      loading = loading.filter(function (c) { return c !== card; });
      card.__lv = "live"; loaded.push(card);
      trim(); pump();
    }
    function trim() {   // over the cap: drop the loaded ones farthest from the middle of the window, never one in view
      if (loaded.length <= CAP) return;
      var extra = loaded.length - CAP;
      loaded.slice().filter(function (c) { return !inView(c); })
        .sort(function (a, b) { return dist(b) - dist(a); })
        .slice(0, extra).forEach(unload);
    }
    function unload(card) {
      if (card.__frame) { try { card.__frame.src = "about:blank"; } catch (e) {} if (card.__frame.parentNode) card.__frame.parentNode.removeChild(card.__frame); }
      card.__frame = null; card.__lv = ""; card.removeAttribute("data-live"); stats.unloads++;
      loaded = loaded.filter(function (c) { return c !== card; });
      loading = loading.filter(function (c) { return c !== card; });
      cover(card);
    }
    function reset() {
      io.disconnect();
      cards.forEach(function (c) { if (c.__frame) unload(c); });
      cards = []; inRange = new Set(); loading = []; loaded = [];
      stats.unloads = 0; stats.timeouts = 0; stats.readies = 0;
    }
    return {
      add: add, reset: reset, cap: CAP, maxLoading: MAXLOAD,
      stats: function () { return { cards: cards.length, loading: loading.length, loaded: loaded.length, cap: CAP, maxLoading: MAXLOAD, timeouts: stats.timeouts, unloads: stats.unloads, readies: stats.readies }; }
    };
  }

  window.JadeThumbs = { source: SRC, load: load, usable: usable, near: near, pic: pic, live: live, nowWall: nowWall, clock: clock, dayLabel: dayLabel, TZ: TZ };
})();
