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
  // v6 (2026-12-10): lobby-preview.html loads this file in "library" mode (window.LOBBY_LIBRARY = true):
  // the rules only (which slides play, which are hidden), no rendering, no music, no timers.
  var LIB = window.LOBBY_LIBRARY === true;
  // ?preview=1 (the preview page's thumbnails and live views): no music player, no service worker,
  // no share receiver; with ?still=1 also no video playback (the poster shows). TV URLs never carry it.
  var PREVIEW = Q.preview === "1";
  var QA = !!(HOLD || Q.at || MOCK || PREVIEW);
  var DWELL_QA = +Q.dwell || 0;     // QA only: every slide holds this many seconds
  var VIDEOFAIL = MOCK ? (Q.videofail || "") : "";   // QA only: "stall" | "error" | "blank"
  var SOCIAL_QA = MOCK && /^[0-3]$/.test(Q.social || "") ? +Q.social : -1;   // QA only: fixture posts
  var AUDIO_QA = MOCK && Q.audiotest === "1";       // QA only: audio mode with generated test tones
  var YT_STUB = MOCK && (Q.ytstub === "1" || Q.ytstub === "cfg");   // QA only: fake YT.Player that records calls;
  // ytstub=1 plays three fixture lists, ytstub=cfg the links in lobby.json (music.urls + music.url)
  var YT_STUB_URLS = ["https://www.youtube.com/playlist?list=PLqaStubListAAAA", "https://www.youtube.com/watch?v=qaStubVid01&list=PLqaStubListBBBB",
                      "https://www.youtube.com/playlist?list=PLqaStubListCCCC"];
  var PAGE_QA = (HOLD || MOCK) && /^[1-9]\d?$/.test(Q.page || "") ? +Q.page : 0;   // QA only: which page of a paged slide
  var IG_QA = MOCK && /^\d{1,2}$/.test(Q.igpos || "") ? +Q.igpos : -1;             // QA only: first post on the phone

  var stage = document.getElementById("stage");
  var slidesEl = document.getElementById("slides");
  var body = document.body;

  var cfg = null, events = [], social = null, castCfg = null;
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
  var invAt = NaN, invMode = "";   // set only while inventory() runs (see "Inventory" below)
  function nowV() {
    if (!isNaN(invAt)) return invAt;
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
  if (!LIB) { window.addEventListener("resize", fitStage); fitStage(); }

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
    var sc = document.querySelectorAll(".sp-clock");
    for (var i = 0; i < sc.length; i++) sc[i].textContent = t.hm + " " + t.ap;
  }
  if (!STILL && !LIB) {
    document.querySelector("#chrome .wordmark").className += " drift";
    document.querySelector("#chrome .clock").className += " drift";
  }

  /* ======================================================================
     Hours / rest screen
     ==================================================================== */
  function isOnHours() {
    if (HOLD === "rest") return false;
    if (HOLD) return true;
    return hoursOpen();
  }
  function hoursOpen() {
    var hrs = (cfg && cfg.hours) || { on: "06:00", off: "22:00" };
    var now = hmStr(nowV()), on = hrs.on || "06:00", off = hrs.off || "22:00";
    // hours.awakeUntil ("YYYY-MM-DDTHH:MM", venue time): stay on past the off hour until then, for
    // setting up or testing a screen at night. It expires by itself.
    if (hrs.awakeUntil && (dateStr(nowV()) + "T" + now) < String(hrs.awakeUntil)) return true;
    if (on === off) return true;
    return on < off ? (now >= on && now < off) : (now >= on || now < off);
  }
  function checkHours() {
    var on = isOnHours();
    if (!on && !resting) {
      resting = true;
      document.getElementById("rest").hidden = false;
      renderShare();
      clearTimeout(timer);
      VideoCtl.stop();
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
    var ps = fetchJSON(BASE + "social.json").then(function (d) { if (d && (d.handle || d.profileUrl)) social = d; }).catch(function () {});
    // room screens: the share address shown on screen comes from cast/cast-config.json (displayUrl)
    var pk = ROOM ? fetchJSON("cast/cast-config.json").then(function (d) { if (d && d.displayUrl) castCfg = d; }).catch(function () {}) : null;
    return Promise.all([pc, pe, ps, pk]).then(function () { if (cfg) applySeason(); });
  }

  /* ======================================================================
     Holiday season layer. cfg.season = { id, startsOn, endsOn } (venue dates,
     inclusive). Outside those dates nothing seasonal renders: no code change
     needed to switch it off.
     ==================================================================== */
  function seasonOn() {
    if (MOCK && Q.season === "off") return false;     // QA only: render any date with the season off
    var s = cfg && cfg.season;
    if (!s || s.enabled === false) return false;
    var d = dateStr(nowV());
    return (!s.startsOn || d >= s.startsOn) && (!s.endsOn || d <= s.endsOn);
  }
  /* season.style: "classic" (the round-2 look) | "festive" | "full". ?style= overrides it for QA.
     A missing or unknown value is "classic". */
  var STYLES = { classic: 1, festive: 1, full: 1 };
  function seasonStyle() {
    if (Q.style && STYLES[Q.style]) return Q.style;
    var st = cfg && cfg.season && cfg.season.style;
    return STYLES[st] ? st : "classic";
  }
  function festOn() { return seasonOn() && seasonStyle() !== "classic"; }
  function toggleClass(cls, on) {
    var re = new RegExp("(^|\\s)" + cls + "(?=\\s|$)", "g"), has = re.test(body.className);
    if (on && !has) body.className += " " + cls;
    if (!on && has) body.className = body.className.replace(new RegExp("\\s*\\b" + cls + "\\b(?!-)", "g"), "");
  }
  var lightsBuilt = false, festBuilt = "";
  function applySeason() {
    if (LIB) return;
    var on = seasonOn(), has = /(^|\s)season(\s|$)/.test(body.className);
    if (on && !has) body.className += " season";
    if (!on && has) body.className = body.className.replace(/\s*\bseason\b/g, "");
    body.setAttribute("data-season", on ? ((cfg.season && cfg.season.id) || "on") : "");
    var st = on ? seasonStyle() : "";
    if (st === "classic" && !lightsBuilt) { buildLights(); lightsBuilt = true; }
    // festive / full: their own chrome decoration (#fest); classic keeps exactly the round-2 layer
    var fest = st === "festive" || st === "full";
    toggleClass("fest", fest);
    toggleClass("fest-full", st === "full");
    if (fest) body.setAttribute("data-season-style", st); else body.removeAttribute("data-season-style");
    if (fest && festBuilt !== st) { buildFest(st); festBuilt = st; }
    if (!fest && festBuilt) { removeFest(); festBuilt = ""; }
  }
  /* A swag of bistro bulbs along the top edge of the stage, like the string lights under the
     courtyard pergola. One SVG, ~30 circles; a few bulbs breathe (opacity only). */
  function buildLights() {
    var holder = document.getElementById("lights");
    if (!holder) return;
    var NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 1920 96"); svg.setAttribute("width", "1920"); svg.setAttribute("height", "96");
    svg.setAttribute("aria-hidden", "true");
    var defs = document.createElementNS(NS, "defs");
    defs.innerHTML = '<radialGradient id="bulb-glow"><stop offset="0" stop-color="#ffe7c2" stop-opacity=".55"/><stop offset=".45" stop-color="#f4b97d" stop-opacity=".22"/><stop offset="1" stop-color="#f4b97d" stop-opacity="0"/></radialGradient>';
    svg.appendChild(defs);
    // two catenary-ish swags hung from three points just above the frame
    var spans = [[2, 700, 30], [700, 1340, 22], [1340, 1918, 26]], d = "", bulbs = [];
    spans.forEach(function (sp) {
      var x0 = sp[0], x1 = sp[1], dip = sp[2], y0 = 4;
      d += "M" + x0 + " " + y0 + " Q" + ((x0 + x1) / 2) + " " + (y0 + dip * 2) + " " + x1 + " " + y0 + " ";
      var n = Math.round((x1 - x0) / 76);
      for (var i = 1; i < n; i++) {
        var t = i / n, x = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * ((x0 + x1) / 2) + t * t * x1;
        var y = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * (y0 + dip * 2) + t * t * y0;
        if (x > 8 && x < 1912) bulbs.push([x, y]);
      }
    });
    var wire = document.createElementNS(NS, "path");
    wire.setAttribute("d", d); wire.setAttribute("fill", "none"); wire.setAttribute("stroke", "#c9c2b8"); wire.setAttribute("stroke-width", "1.6");
    wire.setAttribute("stroke-opacity", ".45");
    svg.appendChild(wire);
    bulbs.forEach(function (b, i) {
      var g = document.createElementNS(NS, "g");
      g.setAttribute("class", "bulb" + (i % 5 === 2 ? " breathe b" + (i % 3) : ""));
      g.innerHTML = '<line x1="' + b[0].toFixed(1) + '" y1="' + b[1].toFixed(1) + '" x2="' + b[0].toFixed(1) + '" y2="' + (b[1] + 9).toFixed(1) + '" stroke="#c9c2b8" stroke-opacity=".45" stroke-width="1.6"/>' +
        '<circle class="glow" cx="' + b[0].toFixed(1) + '" cy="' + (b[1] + 17).toFixed(1) + '" r="22" fill="url(#bulb-glow)"/>' +
        '<circle cx="' + b[0].toFixed(1) + '" cy="' + (b[1] + 17).toFixed(1) + '" r="6.5" fill="#ffe2b8"/>' +
        '<circle cx="' + (b[0] - 1.8).toFixed(1) + '" cy="' + (b[1] + 15).toFixed(1) + '" r="2.2" fill="#fff6e8"/>';
      svg.appendChild(g);
    });
    holder.appendChild(svg);
  }
  /* Snowfall inside one slide (behind its words): at most cfg.season.snowFlakes (≤40)
     small dots, transform/opacity only. Seeded so QA screenshots repeat. */
  function snowLayer(kind) {
    var s = cfg.season || {};
    if (festOn()) return festSnow(kind);
    if (!seasonOn() || s.snow === false || (s.snowOn || []).indexOf(kind) < 0) return null;
    var n = Math.max(0, Math.min(40, +s.snowFlakes || 34)), wrap = h("div", "snow"), seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
    for (var i = 0; i < n; i++) {
      var f = h("i"), size = 4 + Math.round(rnd() * 7), dur = 16 + rnd() * 14;
      f.style.left = (rnd() * 100).toFixed(2) + "%";
      f.style.width = f.style.height = size + "px";
      f.style.opacity = (0.35 + rnd() * 0.45).toFixed(2);
      f.style.setProperty("--sx", Math.round((rnd() - 0.5) * 120) + "px");
      f.style.animationDuration = dur.toFixed(1) + "s";
      f.style.animationDelay = (-rnd() * dur).toFixed(1) + "s";
      wrap.appendChild(f);
    }
    return wrap;
  }

  /* ======================================================================
     v3 (2026-12-09): festive and full holiday styles (season.style).
     All original drawings (inline SVG). Fire TV rules: only the bulb glows (HTML
     discs with a pre-drawn radial gradient) and the snow animate, opacity and
     transform only. Everything sits in #fest (z 19: above the slides, under the
     wordmark/clock, music tile and share strip) and fades out on the offer slide.
     ==================================================================== */
  var SVGNS = "http://www.w3.org/2000/svg";
  var BULB_COL = {
    warm: ["#fff6e2", "#f3c98a"], amber: ["#ffe6b8", "#e59f45"], red: ["#ffb4b0", "#b3263a"],
    gold: ["#fff3c8", "#d4a33c"], blue: ["#f1f9ff", "#86b5d6"], green: ["#e2f7d8", "#4e9a5f"]
  };
  function f1(n) { return (Math.round(n * 10) / 10).toString(); }
  function fdefs() {
    var g = "";
    for (var k in BULB_COL) g += '<radialGradient id="fb-' + k + '" cx=".4" cy=".42" r=".7"><stop offset="0" stop-color="' + BULB_COL[k][0] + '"/><stop offset=".55" stop-color="' + BULB_COL[k][1] + '"/><stop offset="1" stop-color="' + BULB_COL[k][1] + '" stop-opacity=".9"/></radialGradient>';
    var orn = { red: ["#e2606a", "#9b1f30", "#5e0f1b"], gold: ["#ffe7a8", "#c9963a", "#7a5414"], cream: ["#ffffff", "#e6dccd", "#a89a86"], blue: ["#8fc1de", "#1b6083", "#062f45"], green: ["#7fc08e", "#256b40", "#0e3a22"] };
    for (var o in orn) g += '<radialGradient id="fo-' + o + '" cx=".36" cy=".32" r=".78"><stop offset="0" stop-color="' + orn[o][0] + '"/><stop offset=".55" stop-color="' + orn[o][1] + '"/><stop offset="1" stop-color="' + orn[o][2] + '"/></radialGradient>';
    g += '<linearGradient id="fo-cap" x1="0" x2="1"><stop offset="0" stop-color="#8a6a2e"/><stop offset=".45" stop-color="#f2d690"/><stop offset="1" stop-color="#8a6a2e"/></linearGradient>';
    g += '<linearGradient id="f-drift" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbf8f3"/><stop offset=".55" stop-color="#e9eef2"/><stop offset="1" stop-color="#c9d8e3"/></linearGradient>';
    return "<defs>" + g + "</defs>";
  }
  /* evergreen garland along a polyline of [x, y] points: a dark core plus thousands of short
     needle strokes (seeded, so every render is the same), batched into one path per shade */
  var NEEDLE = ["#0d3020", "#15442d", "#1c5638", "#256a44", "#367f52", "#5f9c6c"];
  function garland(pts, w, seed) {
    seed = seed || 3;
    function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
    var core = "", paths = NEEDLE.map(function () { return ""; }), i, acc = 0;
    for (i = 0; i < pts.length; i++) core += (i ? "L" : "M") + f1(pts[i][0]) + " " + f1(pts[i][1]);
    for (i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.sqrt(dx * dx + dy * dy) || 1;
      acc += L;
      while (acc >= 2.2) {
        acc -= 2.2;
        var tx = dx / L, ty = dy / L, nx = -ty, ny = tx;
        for (var k = 0; k < 3; k++) {
          var off = (rnd() - 0.5) * w * 0.35, bx = b[0] + nx * off, by = b[1] + ny * off;
          var side = rnd() < 0.5 ? -1 : 1, tilt = (rnd() - 0.3) * 1.1, len = w * (0.28 + rnd() * 0.3);
          var ux = nx * side + tx * tilt, uy = ny * side + ty * tilt, ul = Math.sqrt(ux * ux + uy * uy);
          var shade = Math.min(NEEDLE.length - 1, Math.floor(Math.pow(rnd(), 1.15) * NEEDLE.length));
          paths[shade] += "M" + f1(bx) + " " + f1(by) + "l" + f1(ux / ul * len) + " " + f1(uy / ul * len);
        }
      }
    }
    var out = '<g class="garland"><path d="' + core + '" fill="none" stroke="#0b281c" stroke-width="' + f1(w * 0.55) + '" stroke-linecap="round" stroke-linejoin="round"/>';
    for (i = 0; i < NEEDLE.length; i++) out += '<path d="' + paths[i] + '" fill="none" stroke="' + NEEDLE[i] + '" stroke-width="' + (i > 3 ? 1.5 : 1.9) + '" stroke-linecap="round"' + (i === 5 ? ' stroke-opacity=".6"' : "") + "/>";
    return out + "</g>";
  }
  function quadPts(p0, c, p1, step) {
    var out = [], n = Math.max(2, Math.round(Math.abs(p1[0] - p0[0]) / (step || 6)) || Math.round(Math.abs(p1[1] - p0[1]) / (step || 6)));
    for (var i = 0; i <= n; i++) out.push(quad(p0, c, p1, i / n));
    return out;
  }
  function beads(d) { return '<path d="' + d + '" fill="none" stroke="#e3c47e" stroke-width="5.5" stroke-linecap="round" stroke-dasharray=".01 13"/>'; }
  function bulb(x, y, col, rot, s, cls) {
    return '<g class="bulb hit' + (cls ? " " + cls : "") + '" transform="translate(' + f1(x) + " " + f1(y) + ") rotate(" + (rot || 0) + ") scale(" + (s || 1) + ')">' +
      '<rect x="-4.6" y="-2" width="9.2" height="12" rx="1.6" fill="#22342a"/><rect x="-4.6" y="3" width="9.2" height="1.4" fill="#4f6353"/>' +
      '<path d="M0 9C8 11 11 19 11 26C11 34 6 40 0 41C-6 40-11 34-11 26C-11 19-8 11 0 9Z" fill="url(#fb-' + col + ')"/>' +
      '<ellipse cx="-4.2" cy="21" rx="2.4" ry="6" fill="#fff" fill-opacity=".6"/></g>';
  }
  function bow(x, y, s) {
    var half = '<path d="M-2 4C-7 20-13 36-22 56L-12 51-7 62C-1 43 2 23 3 6Z" fill="#87202f"/>' +
      '<path d="M0 0C-9-21-46-26-46-4-46 13-14 10 0 0Z" fill="#b4313f" stroke="#d9b46c" stroke-width="1.4"/>' +
      '<path d="M0 0C-12-12-35-15-37-5-31 3-14 3 0 0Z" fill="#8c2232"/>' +
      '<path d="M-10-10C-20-16-34-16-38-9" fill="none" stroke="#e5747c" stroke-width="2" stroke-opacity=".6" stroke-linecap="round"/>';
    return '<g class="bow hit" transform="translate(' + f1(x) + " " + f1(y) + ") scale(" + (s || 1) + ')">' + half +
      '<g transform="scale(-1 1)">' + half + '</g><rect x="-8" y="-8" width="16" height="15" rx="5" fill="#c43c4a" stroke="#d9b46c" stroke-width="1.2"/></g>';
  }
  function ornament(x, y, r, col, hang, band) {
    var cy = y + r * 0.34 + r - 1;
    return '<g class="orn hit">' + (hang ? '<line x1="' + f1(x) + '" y1="' + f1(y - hang) + '" x2="' + f1(x) + '" y2="' + f1(y + 1) + '" stroke="#d9b46c" stroke-width="1.6"/>' : "") +
      '<rect x="' + f1(x - r * 0.3) + '" y="' + f1(y) + '" width="' + f1(r * 0.6) + '" height="' + f1(r * 0.36) + '" rx="1.2" fill="url(#fo-cap)"/>' +
      '<circle cx="' + f1(x) + '" cy="' + f1(cy) + '" r="' + r + '" fill="url(#fo-' + col + ')"/>' +
      (band ? '<path d="M' + f1(x - r) + " " + f1(cy - r * 0.12) + "Q" + f1(x) + " " + f1(cy + r * 0.22) + " " + f1(x + r) + " " + f1(cy - r * 0.12) + '" fill="none" stroke="#f0d48e" stroke-width="' + f1(r * 0.16) + '" stroke-opacity=".9"/>' : "") +
      '<ellipse cx="' + f1(x - r * 0.36) + '" cy="' + f1(cy - r * 0.38) + '" rx="' + f1(r * 0.24) + '" ry="' + f1(r * 0.14) + '" fill="#fff" fill-opacity=".55" transform="rotate(-32 ' + f1(x - r * 0.36) + " " + f1(cy - r * 0.38) + ')"/></g>';
  }
  function quad(p0, c, p1, t) {
    var u = 1 - t;
    return [u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1]];
  }
  function svgEl(cls, w, hgt, inner) {
    var s = document.createElementNS(SVGNS, "svg");
    s.setAttribute("class", cls); s.setAttribute("width", w); s.setAttribute("height", hgt);
    s.setAttribute("viewBox", "0 0 " + w + " " + hgt); s.setAttribute("aria-hidden", "true");
    s.innerHTML = fdefs() + inner;
    return s;
  }
  function glowDiv(x, y, col, i, cls) {
    var g = h("i", "glow c-" + col + (cls ? " " + cls : ""));
    g.style.left = f1(x) + "px"; g.style.top = f1(y) + "px";
    var dur = 2.6 + ((i * 37) % 23) / 10;
    g.style.animationDuration = dur.toFixed(1) + "s";
    g.style.animationDelay = (-((i * 53) % 31) / 10).toFixed(1) + "s";
    return g;
  }
  /* Areas the top string keeps clear: the wordmark, the clock and the audio "Now playing" line. */
  var KEEP = [[96, 44, 470, 152], [1350, 40, 1836, 180], [580, 121, 1322, 178]];
  function clear(x0, y0, x1, y1) {
    for (var i = 0; i < KEEP.length; i++) { var k = KEEP[i]; if (x0 < k[2] && x1 > k[0] && y0 < k[3] && y1 > k[1]) return false; }
    return true;
  }
  function buildFest(st) {
    var full = st === "full", fest = document.getElementById("fest");
    if (!fest) {
      fest = h("div"); fest.id = "fest"; fest.setAttribute("aria-hidden", "true");
      stage.insertBefore(fest, document.getElementById("chrome"));
    }
    fest.innerHTML = ""; fest.className = st;
    var pal = full ? ["red", "gold", "blue", "warm", "green", "amber"] : ["warm", "amber", "warm", "red", "warm", "gold"];
    // top: four swags hung from five points; shallow over the wordmark and clock, deep in the middle
    var hang = [[0, 3], [560, 9], [960, 7], [1360, 9], [1920, 3]], mids = [26, 64, 64, 26];
    var gp = [], bd = "", segs = [], bulbs = "", glows = [], n = 0;
    for (var i = 0; i < 4; i++) {
      var p0 = hang[i], p1 = hang[i + 1], c = [(p0[0] + p1[0]) / 2, (4 * mids[i] - p0[1] - p1[1]) / 2];
      segs.push([p0, c, p1]);
      gp = gp.concat(quadPts(p0, c, p1).slice(i ? 1 : 0));
      // gold bead strand: a deeper swag under the middle two only (stays clear of the clock and wordmark)
      if (i === 1 || i === 2) {
        var bc = [c[0], c[1] + (full ? 40 : 30)];
        bd += "M" + (p0[0] + 26) + " " + (p0[1] + 12) + " Q" + f1(bc[0]) + " " + f1(bc[1]) + " " + (p1[0] - 26) + " " + (p1[1] + 12) + " ";
      }
    }
    var spacing = full ? 56 : 64, bs = 0.9;
    segs.forEach(function (sg, si) {
      var len = sg[2][0] - sg[0][0], k = Math.round(len / spacing);
      for (var j = 0; j < k; j++) {
        var t = (j + 0.5) / k, p = quad(sg[0], sg[1], sg[2], t), ay = p[1] + 7;
        if (Math.abs(p[0] - 560) < 52 || Math.abs(p[0] - 960) < 52 || Math.abs(p[0] - 1360) < 52) continue;   // the bows
        if (p[0] < 46 || p[0] > 1874) continue;   // glows stay inside the stage
        if (!clear(p[0] - 14, ay - 4, p[0] + 14, ay + 42 * bs + 2)) continue;
        var col = pal[n % pal.length];
        bulbs += bulb(p[0], ay, col, 0, bs);
        glows.push([p[0], ay + 25 * bs, col, n, ""]); n++;
      }
    });
    var top = garland(gp, 36, 3) + beads(bd) + bulbs + bow(560, 25, 0.92) + bow(960, 27, 1) + bow(1360, 25, 0.92);
    if (full) {
      // ornaments hanging from the bows, short enough to clear the clock row and the "Now playing" line
      [[560, "gold", "red"], [960, "red", "gold"], [1360, "gold", "red"]].forEach(function (o, oi) {
        var x = o[0];
        top += ornament(x - 26, 64, 13, o[1], 26, false) + ornament(x + 26, 64, 13, o[1], 26, false) + ornament(x, 74, 16, o[2], 40, true);
      });
      // corner bows where the side garlands meet the top
      top += bow(52, 30, 0.78) + bow(1868, 30, 0.78);
    }
    fest.appendChild(svgEl("f-top", 1920, 200, top));
    if (full) {
      // light-strung garlands down both sides
      var side = function (x, mx, dir, right) {
        var out = garland(quadPts([x, 0], [mx, 540], [x, 1080], 6), 32, right ? 9 : 5), m = 0;
        for (var y = 150; y < 1060; y += 104) {
          var tt = y / 1080, px = quad([x, 0], [mx, 540], [x, 1080], tt)[0];
          var cls = right && y > 640 ? "rlow" : "";
          var col = pal[(m + (right ? 3 : 0)) % pal.length];
          out += bulb(px + dir * 6, y, col, -90 * dir, bs, cls);
          glows.push([px + dir * (6 + 25 * bs), y, col, 40 + m + (right ? 20 : 0), (cls ? cls + " " : "") + "fside"]); m++;
        }
        return out;
      };
      var ls = svgEl("f-side f-left", 120, 1080, side(26, 40, 1, false));
      var rs = svgEl("f-side f-right", 120, 1080, side(94, 80, -1, true));
      rs.style.left = "1800px";
      fest.appendChild(ls); fest.appendChild(rs);
      // a low snowdrift along the bottom edge (hidden in room modes, where the share strip sits there)
      var dd = "M0 64 L0 34 C90 20 170 22 250 32 C340 44 420 26 520 24 C620 22 700 40 800 38 C900 36 960 18 1060 22 C1160 26 1220 42 1330 40 C1440 38 1500 20 1610 24 C1720 28 1800 40 1920 30 L1920 64 Z";
      var sparks = "", seed = 11;
      for (var q = 0; q < 26; q++) { seed = (seed * 16807) % 2147483647; var sx = (seed % 1900) + 10; seed = (seed * 16807) % 2147483647; sparks += '<circle cx="' + sx + '" cy="' + (40 + (seed % 20)) + '" r="1.6" fill="#fff"/>'; }
      var drift = svgEl("f-drift hit", 1920, 64, '<path d="' + dd + '" fill="url(#f-drift)"/><path d="' + dd.replace(/ L1920 64 Z$/, "").replace(/^M0 64 L0 34/, "M0 34") + '" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-opacity=".9"/>' + sparks);
      fest.appendChild(drift);
    }
    var gl = h("div", "f-glows");
    glows.forEach(function (g) { gl.appendChild(glowDiv(g[0], g[1], g[2], g[3], g[4])); });
    // twinkle: festive every bulb, full two of three (keeps the animated count modest)
    if (full) { var all = gl.children; for (var a = 0; a < all.length; a++) if (a % 3 === 2) all[a].className += " steady"; }
    fest.insertBefore(gl, fest.firstChild);
    // a holly sprig beside the clock
    var ct = document.querySelector("#chrome .clock-time");
    if (ct && !ct.querySelector(".holly")) {
      var ho = h("span", "holly");
      ho.innerHTML = '<svg viewBox="0 0 48 40" width="48" height="40" aria-hidden="true"><path d="M23 22C17 12 9 14 2 9c3 6 0 9 4 12-3 2-1 5 2 6 4-3 9 0 15-5z" fill="#2f7a4a"/><path d="M23 22C17 12 9 14 2 9" fill="none" stroke="#174d30" stroke-width="1.2"/>' +
        '<path d="M25 22c6-10 14-8 21-13-3 6 0 9-4 12 3 2 1 5-2 6-4-3-9 0-15-5z" fill="#3a8a55"/><path d="M25 22c6-10 14-8 21-13" fill="none" stroke="#174d30" stroke-width="1.2"/>' +
        '<circle cx="20" cy="26" r="5" fill="#c02f3e"/><circle cx="28" cy="27" r="5" fill="#ad2536"/><circle cx="24" cy="20" r="5" fill="#d23d4b"/><circle cx="22.6" cy="18.6" r="1.4" fill="#fff" fill-opacity=".7"/></svg>';
      ct.insertBefore(ho, ct.firstChild);
    }
  }
  function removeFest() {
    var f = document.getElementById("fest"); if (f && f.parentNode) f.parentNode.removeChild(f);
    var ho = document.querySelector("#chrome .holly"); if (ho && ho.parentNode) ho.parentNode.removeChild(ho);
  }
  /* festive snow: every slide but the offer. Small dots plus larger soft flakes (festive) or
     drawn six-arm crystals (full) nearer the viewer. At most 40, seeded so QA repeats. */
  function festSnow(kind) {
    var s = cfg.season || {};
    if (kind === "offer" || s.snow === false) return null;
    var full = seasonStyle() === "full", small = full ? 24 : 26, big = full ? 14 : 8;
    var wrap = h("div", "snow fsnow"), seed = 7 + kind.length * 13;
    // the near flakes fall on the photo side, clear of the words (panel slides: right of the panel)
    var bigFrom = { greeting: 63, social: 76, bigscreen: 71, week: 75, christmas: 75, games: 75, tonight: 74, more: 74 }[kind] || 73;
    function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
    for (var i = 0; i < small + big; i++) {
      var isBig = i >= small, f = h("i", isBig ? (full && i % 2 ? "xtal" : "soft") : null);
      var size = isBig ? (full && i % 2 ? 26 + Math.round(rnd() * 18) : 14 + Math.round(rnd() * 12)) : 4 + Math.round(rnd() * 6);
      var dur = isBig ? 11 + rnd() * 7 : 16 + rnd() * 14;
      f.style.left = (isBig ? bigFrom + rnd() * (97 - bigFrom) : rnd() * 100).toFixed(2) + "%";
      f.style.width = f.style.height = size + "px";
      f.style.opacity = (isBig ? 0.6 + rnd() * 0.3 : 0.4 + rnd() * 0.45).toFixed(2);
      f.style.setProperty("--sx", Math.round((rnd() - 0.5) * (isBig ? 160 : 120)) + "px");
      f.style.animationDuration = dur.toFixed(1) + "s";
      f.style.animationDelay = (-rnd() * dur).toFixed(1) + "s";
      wrap.appendChild(f);
    }
    return wrap;
  }
  /* days from today (venue) to a venue date string */
  function daysTo(dayStr) { return Math.round((parseWall(dayStr.slice(0, 10)) - parseWall(dateStr(nowV()))) / 864e5); }
  /* The countdown: to the featured event while it is ahead, then to the new year. */
  function countdown() {
    var s = cfg.season || {}, feat = String(s.feature || "").toLowerCase();
    var ev = feat ? upcoming(["community", "movie", "sports"]).filter(function (e) { return String(e.title).toLowerCase() === feat; })[0] : null;
    if (ev) return { days: daysTo(ev.start), what: ev.title, ev: ev, evening: new Date(parseWall(ev.start)).getUTCHours() >= 17 };
    var today = dateStr(nowV());
    if (today.slice(5, 7) !== "12") return null;
    return { days: daysTo((+today.slice(0, 4) + 1) + "-01-01"), what: "the new year", ny: true };
  }
  function countBadge(cd) {
    if (!cd) return null;
    var b = h("div", "count"), ring = h("div", "count-ring");
    if (cd.days <= 0) ring.appendChild(h("div", "count-word", cd.evening ? "Tonight" : "Today"));
    else ring.appendChild(h("div", "count-n num", String(cd.days)));
    var lab = h("div", "count-l");
    if (cd.days > 0) add(lab, h("div", "count-l1", (cd.days === 1 ? "day" : "days") + " until"), h("div", "count-l2", cd.ny ? "the new year" : "the " + cd.what.replace(/^the\s+/i, "")));
    else add(lab, h("div", "count-l2", cd.what));
    add(b, ring, lab);
    return b;
  }
  /* New-year greeting window: season.newYear.from through season.endsOn */
  var greetCount = 0;
  function nyWindow() {
    var s = cfg.season || {}, ny = s.newYear;
    if (!ny || !ny.from || !ny.headline) return false;
    var d = dateStr(nowV());
    return d >= ny.from && (!s.endsOn || d <= s.endsOn);
  }
  function wreath(cx, cy, r, full) {
    var R = r + 60, W = R * 2, c = R, out = "", i;
    var ring = function (rr) { var pts = [], k = Math.round(rr * 2 * Math.PI / 5); for (var j = 0; j <= k; j++) { var an = j / k * Math.PI * 2; pts.push([c + Math.cos(an) * rr, c + Math.sin(an) * rr]); } return pts; };
    out += garland(ring(r + 18), 38, 21) + garland(ring(r - 16), 38, 23) + garland(ring(r), 44, 25);
    // berries and ornaments around the ring
    var cols = ["red", "gold", "cream", "red", "gold", "blue"];
    for (i = 0; i < 12; i++) {
      var a = (i / 12) * Math.PI * 2 + 0.26, x = c + Math.cos(a) * (r + (i % 2 ? 10 : -8)), y = c + Math.sin(a) * (r + (i % 2 ? 10 : -8));
      if (Math.abs(a % (Math.PI * 2) - Math.PI * 1.5) < 0.5) continue;   // under the bow
      if (i % 2) out += ornament(x, y - 14, full ? 15 : 13, cols[i % cols.length], 0, i % 4 === 1);
      else out += '<circle cx="' + f1(x - 6) + '" cy="' + f1(y) + '" r="6" fill="#b52d3c"/><circle cx="' + f1(x + 5) + '" cy="' + f1(y + 3) + '" r="6" fill="#9e2233"/><circle cx="' + f1(x) + '" cy="' + f1(y - 7) + '" r="6" fill="#cc3a49"/><circle cx="' + f1(x - 2) + '" cy="' + f1(y - 9) + '" r="1.6" fill="#fff" fill-opacity=".7"/>';
    }
    out += bow(c, c - r - 4, full ? 1.5 : 1.3);
    var s = svgEl("wreath hit", W, W, out);
    s.style.left = (cx - R) + "px"; s.style.top = (cy - R) + "px";
    return s;
  }
  function sparkles(x0, y0, x1, y1, count) {
    var out = "", seed = 5;
    function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
    for (var i = 0; i < count; i++) {
      var x = x0 + rnd() * (x1 - x0), y = y0 + rnd() * (y1 - y0), r = 4 + rnd() * 7;
      out += '<path d="M' + f1(x) + " " + f1(y - r) + "Q" + f1(x) + " " + f1(y) + " " + f1(x + r) + " " + f1(y) + "Q" + f1(x) + " " + f1(y) + " " + f1(x) + " " + f1(y + r) + "Q" + f1(x) + " " + f1(y) + " " + f1(x - r) + " " + f1(y) + "Q" + f1(x) + " " + f1(y) + " " + f1(x) + " " + f1(y - r) + 'Z" fill="#e3c47e" fill-opacity="' + (0.12 + rnd() * 0.16).toFixed(2) + '"/>';
    }
    return svgEl("sparkles", 1920, 1080, out);
  }
  /* The festive greeting slide: kicker, big headline, a wreath on the photo, the countdown. */
  function festGreeting() {
    var s = cfg.season || {}, base = s.greeting || {}, full = seasonStyle() === "full";
    var ny = nyWindow() && greetCount % 2 === 0;   // in the new-year window the two greetings alternate, new year first
    greetCount++;
    var g = ny ? s.newYear : base, el = h("div", "slide greeting fest-greet" + (ny ? " ny" : ""));
    var ph = photoLayer(base.photo || "cabanas-firepits.jpg", base.focus, STILL ? null : "left", dwellOf("greeting") + 3);
    var b = h("div", "body"), cd = countdown();
    var kick = h("div", "g-kick");
    kick.innerHTML = '<svg viewBox="-12 -12 24 24" width="30" height="30" aria-hidden="true"><path d="M0-11Q0 0 11 0Q0 0 0 11Q0 0-11 0Q0 0 0-11Z" fill="#e3c47e"/></svg>';
    kick.appendChild(h("span", null, g.kicker || (ny ? "Happy New Year" : "Season’s greetings")));
    add(b, kick, rich("h-display", g.headline || "Happy holidays *from The Jade.*"), g.line ? h("div", "line", g.line) : null);
    var div = h("div", "g-div"); add(div, h("span", "g-div-l"), h("span", "g-div-gem"), h("span", "g-div-l"));
    b.appendChild(div);
    var row = h("div", "g-row");
    if (cd && !(ny && !cd.ny)) row.appendChild(countBadge(cd));
    if (cd && cd.ev && !ny) {
      var ev = cd.ev, st = parseWall(ev.start), dd = new Date(st), dl = dayLabel(st), t = time12(st);
      var when = dl.now || dl.text === "Tomorrow" ? dl.text : DAYS[dd.getUTCDay()] + ", " + MONTHS[dd.getUTCMonth()] + " " + dd.getUTCDate();
      var f = h("div", "feature");
      add(f, withNums("feature-when" + (dl.now ? " now" : ""), when + ", " + t.short), h("div", "feature-title", ev.title), ev.place ? withNums("feature-where", ev.place) : null);
      row.appendChild(f);
      // the badge already names the event: keep it to the number
      var l2 = row.querySelector(".count-l2"); if (l2 && cd.days > 0) l2.textContent = "to go";
      var l1 = row.querySelector(".count-l1"); if (l1 && cd.days > 0) l1.textContent = cd.days === 1 ? "day" : "days";
    }
    if (row.children.length) b.appendChild(row);
    add(el, ph.el, h("div", "panel"), full ? sparkles(70, 40, 1130, 1040, 46) : null, snowLayer("greeting"), h("div", "scrim top"),
      h("div", "photo-veil"), wreath(1550, full ? 455 : 450, full ? 168 : 150, full), b);
    return waitImg(ph.img).then(function () { return el; });
  }
  /* small festive marks */
  var FLAKE = '<svg viewBox="-20 -20 40 40" aria-hidden="true"><g stroke="#e3c47e" stroke-width="2.4" stroke-linecap="round" fill="none">' +
    [0, 60, 120].map(function (a) { return '<g transform="rotate(' + a + ')"><path d="M0-17V17M0-11l-5-5M0-11l5-5M0 11l-5 5M0 11l5 5"/></g>'; }).join("") + '</g></svg>';
  function holidaySeries() { var s = cfg.season || {}; return s.holidaySeries || (s.series ? [s.series] : []); }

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
      // social post images and QR codes (paths relative to lobby/); videos are never stored
      var re2 = /"((?:social|qr)\/[A-Za-z0-9_.\/-]+\.(?:jpe?g|png|webp|svg))"/g, st = "";
      try { st = JSON.stringify(social || {}); } catch (e3) {}
      while ((m = re2.exec(st))) urls.push(BASE + m[1]);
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
    var vid = "", listId = "", listFailed = false, ccFor = "";
    var mode = "";                    // "youtube" | "audio" (music.source)
    // YouTube shows captions on some devices by default. Never on this screen.
    function noCaptions() {
      if (!player) return;
      try { player.unloadModule("captions"); } catch (e1) {}
      try { player.unloadModule("cc"); } catch (e2) {}
      try { player.setOption("captions", "track", {}); } catch (e3) {}
    }
    function sourceOf() {
      if (AUDIO_QA) return "audio";
      var s = String(((cfg && cfg.music) || {}).source || "youtube").toLowerCase();
      return s === "audio" ? "audio" : "youtube";
    }

    /* ---- audio mode: plain <audio>, music.tracks (shuffled, looping) or music.stream ---- */
    var Au = { el: null, list: [], idx: 0, lastT: -1, stillFor: 0, fails: 0, key: "", retry: null, dog: null };
    var npLine = document.getElementById("np-line"), npTitle = document.getElementById("np-title");
    function npShow(t) {
      npTitle.textContent = t || "";
      npLine.hidden = !t;
      if (!t) return;
      var words = String(t).split(/\s+/);
      while (overflows(npTitle) && words.length > 1) { words.pop(); npTitle.textContent = words.join(" ").replace(/[\s,;:\-–—|]+$/, "") + "…"; }
    }
    function toneWav(freq, secs) {          // QA only: a short generated tone, kept in memory
      var rate = 8000, n = Math.round(rate * secs), buf = new ArrayBuffer(44 + n * 2), dv = new DataView(buf), i;
      function str(o, s) { for (var k = 0; k < s.length; k++) dv.setUint8(o + k, s.charCodeAt(k)); }
      str(0, "RIFF"); dv.setUint32(4, 36 + n * 2, true); str(8, "WAVE"); str(12, "fmt "); dv.setUint32(16, 16, true);
      dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true);
      dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); str(36, "data"); dv.setUint32(40, n * 2, true);
      for (i = 0; i < n; i++) dv.setInt16(44 + i * 2, Math.round(Math.sin(2 * Math.PI * freq * i / rate) * 6000 * Math.min(1, i / 400, (n - i) / 400)), true);
      return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
    }
    function audioTracks() {
      var m = (cfg && cfg.music) || {}, out = [];
      if (AUDIO_QA) {
        return [
          { file: toneWav(440, 3), title: "Test tone one, a long title that has to fit on a single quiet line" },
          { file: URL.createObjectURL(new Blob(["not audio"], { type: "audio/wav" })), title: "Broken test file (must be skipped)" },
          { file: toneWav(523, 3), title: "Test tone two" }
        ];
      }
      (m.tracks || []).forEach(function (t) {
        if (typeof t === "string") t = { file: t, title: "" };
        if (t && t.file) out.push({ file: String(t.file), title: String(t.title || "") });
      });
      if (!out.length && m.stream) out.push({ file: String(m.stream), title: String(m.streamTitle || ""), stream: true });
      return out;
    }
    function shuffled(a) {
      a = a.slice();
      if (((cfg && cfg.music) || {}).shuffle === false) return a;
      for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
      return a;
    }
    function audioPlayNext() {
      clearTimeout(Au.retry);
      if (!Au.el || resting || pausedByUs) return;
      if (!Au.list.length) { npShow(""); return; }
      if (Au.idx >= Au.list.length) { Au.list = shuffled(Au.list); Au.idx = 0; }
      var t = Au.list[Au.idx++];
      Au.cur = t; Au.lastT = -1; Au.stillFor = 0;
      try {
        Au.el.src = t.file;
        Au.el.volume = vol / 100;
        var p = Au.el.play();
        if (p && p.catch) p.catch(function (err) {
          if (err && err.name === "NotAllowedError") {           // sound blocked: play muted, unmute on first key
            try { Au.el.muted = true; Au.el.play().catch(function () {}); armGesture(); } catch (e) {}
          }
        });
      } catch (e) { audioFailed(); }
      npShow(t.title);
      body.setAttribute("data-audio", "playing");
    }
    function audioFailed() {
      Au.fails++;
      body.setAttribute("data-audio", "skipped");
      if (Au.fails >= Math.max(3, Au.list.length)) {     // nothing plays: rest a minute, then try the list again
        Au.fails = 0; npShow("");
        Au.retry = setTimeout(audioPlayNext, 60000);
        return;
      }
      Au.retry = setTimeout(audioPlayNext, 800);
    }
    function audioStart() {
      vol = Math.max(0, Math.min(100, +(cfg && cfg.music && cfg.music.volume) || 35));
      var tracks = audioTracks();
      Au.key = JSON.stringify(tracks.map(function (t) { return t.file; }));
      if (!Au.el) {
        Au.el = document.createElement("audio");
        Au.el.preload = "auto";
        Au.el.setAttribute("aria-hidden", "true");
        Au.el.addEventListener("ended", function () {
          Au.fails = 0;
          if (Au.cur && Au.cur.stream) { Au.idx = 0; Au.retry = setTimeout(audioPlayNext, 3000); } else audioPlayNext();
        });
        Au.el.addEventListener("error", function () { if (Au.el.getAttribute("src")) audioFailed(); });
        Au.el.addEventListener("playing", function () {
          Au.fails = 0;
          if (resting) { try { pausedByUs = true; Au.el.pause(); } catch (e0) {} }
        });
        document.body.appendChild(Au.el);
        Au.dog = setInterval(function () {          // stalled (no progress for ~15 s while meant to play): skip
          if (!Au.el || resting || pausedByUs || !Au.list.length) return;
          var t = Au.el.currentTime;
          if (!Au.el.paused && t === Au.lastT) { Au.stillFor += 5; if (Au.stillFor >= 15) { Au.stillFor = 0; audioFailed(); } }
          else if (Au.el.paused && Au.el.getAttribute("src") && !Au.el.ended) { Au.el.play().catch(function () {}); }
          else Au.stillFor = 0;
          Au.lastT = t;
        }, 5000);
      }
      Au.list = shuffled(tracks); Au.idx = 0; Au.fails = 0;
      if (!Au.list.length) { npShow(""); return; }
      audioPlayNext();
    }
    function audioPause() { try { if (Au.el) Au.el.pause(); } catch (e) {} clearTimeout(Au.retry); }
    function audioResume() { if (!Au.el) return; try { if (Au.el.getAttribute("src")) Au.el.play().catch(function () {}); else audioPlayNext(); } catch (e) {} }
    // music.url may be any YouTube link (watch?v=...&list=..., youtu.be/..., playlist?list=...);
    // music.urls is a list of such links (v4, 2026-12-10); music.playlistId still works. One link is
    // picked at random on each page load; a list then starts shuffled at a random position, and when
    // it finishes or will not play, another link from the set takes over. With a single link that has
    // a video and a list and the list will not load in an embedded player (YouTube "Mix" lists often
    // will not), the one video loops instead.
    function parseLink(u, l) {
      var v = "", x;
      u = String(u || "").trim(); l = String(l || "").trim();
      if (u) {
        x = /[?&]v=([A-Za-z0-9_-]{6,})/.exec(u) || /youtu\.be\/([A-Za-z0-9_-]{6,})/.exec(u) || /\/embed\/([A-Za-z0-9_-]{6,})/.exec(u);
        if (x) v = x[1];
        x = /[?&]list=([A-Za-z0-9_-]{6,})/.exec(u);
        if (x) l = x[1];
      }
      return { vid: v, list: l, key: v + "|" + l, url: u };
    }
    function sources() {
      var m = (cfg && cfg.music) || {}, out = [], seen = {};
      var fixture = YT_STUB && Q.ytstub === "1";
      var links = (fixture ? YT_STUB_URLS : (m.urls || [])).slice();
      if (!fixture && (m.url || m.playlistId)) links.push({ u: m.url, l: m.playlistId });
      links.forEach(function (it) {
        var s = typeof it === "string" ? parseLink(it, "") : parseLink(it && it.u, it && it.l);
        if (s.key !== "|" && !seen[s.key]) { seen[s.key] = 1; out.push(s); }
      });
      return out;
    }
    var srcs = [], srcIdx = -1;
    function pickSource(avoid) {       // random; never the one that just finished or failed (if there is another)
      if (!srcs.length) return null;
      var i = Math.floor(Math.random() * srcs.length);
      if (srcs.length > 1 && i === avoid) i = (i + 1 + Math.floor(Math.random() * (srcs.length - 1))) % srcs.length;
      srcIdx = i;
      return srcs[i];
    }
    function srcSetKey() { return srcs.map(function (x) { return x.key; }).join(","); }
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
      if (Au.el) { try { Au.el.muted = false; Au.el.volume = vol / 100; } catch (e4) {} }
      document.removeEventListener("keydown", gesture, true);
      document.removeEventListener("click", gesture, true);
      document.removeEventListener("touchstart", gesture, true);
    }
    function armGesture() {
      document.addEventListener("keydown", gesture, true);
      document.addEventListener("click", gesture, true);
      document.addEventListener("touchstart", gesture, true);
    }
    /* v7 (2026-12-10): the muted start can misfire on a slow player (a pre-roll ad or slow buffering
       looks like "blocked" at 3.5 s), which left the lobby silent until someone pressed a remote key.
       So while the video plays muted, try sound once without a key press. A kiosk browser that allows
       autoplay keeps playing and the music is on. A browser that forbids it pauses the video: then go
       back to muted and wait for a key, and do not try again for 30 minutes. */
    var probeAfter = 0, probing = false, probes = 0, probeOk = 0;
    function soundProbe() {
      if (!player || !ready || resting || pausedByUs || probing) return;
      try {
        if (!(player.isMuted && player.isMuted())) return;
        if (player.getPlayerState() !== 1 || Date.now() < probeAfter) return;
        probing = true; probes++; probeAfter = Date.now() + 30 * 60000;
        player.unMute(); player.setVolume(vol);
        setTimeout(function () {
          probing = false;
          try {
            if (resting || pausedByUs) return;
            var st = player.getPlayerState();
            if (st === 1 || st === 3) { probeOk++; gesture(); }                  // sound is allowed: stop waiting for a key
            else { player.mute(); player.playVideo(); armGesture(); }          // refused: back to muted
          } catch (e) {}
        }, 2500);
      } catch (e) { probing = false; }
    }
    /* autoplay with sound blocked? start muted, unmute on first key/click (or by the sound probe).
       v8: also run when the screen wakes in the morning. The nightly 4 AM reload makes the player while
       the screen is resting, so at 6 AM it has never played, and a kiosk browser can refuse to start it
       with sound. */
    function startCheck(p) {
      setTimeout(function () {
        try {
          if (p !== player || !ready || resting || pausedByUs) return;
          var st = player.getPlayerState();
          if (st !== 1 && st !== 3 && st !== 0) { player.mute(); player.playVideo(); armGesture(); setTimeout(soundProbe, 8000); }   // 0 = it already played to the end
          else if (player.isMuted && player.isMuted()) { armGesture(); setTimeout(soundProbe, 8000); }
        } catch (e) {}
      }, 3500);
    }
    function create() {
      if (Date.now() < giveUpUntil) return;
      var holder = document.getElementById("music-player");
      holder.innerHTML = '<div id="yt-player"></div>';
      ready = false; lastT = -1; stallCount = 0;
      try {
        var useList = listId && !listFailed;
        // v6: with several links, a single video does not loop by itself: when it ends, another link
        // takes over (music.urls may be four single long videos). With one link it loops forever.
        var soloLoop = srcs.length < 2;
        var pv = { autoplay: resting ? 0 : 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, playsinline: 1, rel: 0, loop: soloLoop || useList ? 1 : 0, modestbranding: 1, cc_load_policy: 0 };
        if (useList) { pv.listType = "playlist"; pv.list = listId; }
        else if (vid && soloLoop) { pv.playlist = vid; }            // one video, looping
        var opts = { width: 356, height: 200, playerVars: pv };
        if (vid) opts.videoId = vid;
        opts.events = {
            onReady: function () {
              ready = true;
              noCaptions();
              try {
                // one link: the list loops forever; several: a finished list hands over to another link
                player.setLoop(srcs.length < 2);
                player.setVolume(vol); player.unMute();
                if (resting) { pausedByUs = true; player.pauseVideo(); }
                else if (!useList) player.playVideo();
              } catch (e) {}
              if (useList) cueRandom(player, 0);
              showTile(true);
              startCheck(player);
            },
            onStateChange: function (ev) {
              if (resting && (ev.data === 1 || ev.data === 3)) {   // never play while the screen is resting
                try { pausedByUs = true; player.pauseVideo(); } catch (e0) {}
                return;
              }
              if (ev.data === 1) {
                try {
                  var d = player.getVideoData(); setTitle(d && d.title);
                  if (d && d.video_id !== ccFor) { ccFor = d.video_id; noCaptions(); }
                } catch (e) {}
              } else if (ev.data === 0) {
                setTimeout(function () { try { if (player.getPlayerState() === 0) again(); } catch (e) {} }, 1500);
              }
            },
            // the captions module can load late (per video): switch it off again whenever it does
            onApiChange: function () { noCaptions(); },
            onError: function () { onErr(); }
        };
        player = new window.YT.Player("yt-player", opts);
        // v8: a player that never becomes ready (YouTube unreachable) is thrown away and made again
        var mine = player;
        setTimeout(function () {
          if (player !== mine || ready) return;
          notReady++;
          try { mine.destroy(); } catch (e9) {}
          player = null; showTile(false);
          setTimeout(function () { if (!player) create(); }, 15000);
        }, 45000);
      } catch (e) { showTile(false); }
    }
    /* Once the list is cued: shuffle on (unless music.shuffle is false), then start at a random
       position instead of the link's own first video. Never starts anything while resting. */
    function cueRandom(p, tries) {
      if (p !== player) return;
      var pl = [];
      try { pl = p.getPlaylist() || []; } catch (e) {}
      if (!pl.length && tries < 8) { setTimeout(function () { cueRandom(p, tries + 1); }, 1000); return; }
      var shuffle = !cfg.music || cfg.music.shuffle !== false;
      try { if (shuffle) p.setShuffle(true); } catch (e1) {}
      startIdx = pl.length ? (shuffle ? Math.floor(Math.random() * pl.length) : 0) : -1;
      if (resting) { pausedByUs = true; try { p.pauseVideo(); } catch (e2) {} return; }
      try { if (startIdx >= 0) p.playVideoAt(startIdx); else p.playVideo(); } catch (e3) {}
    }
    var startIdx = -1, switches = 0;
    /* hand over to another link from music.urls (a list finished, or will not play) */
    function nextSource() {
      var s2 = pickSource(srcIdx);
      if (!s2) return;
      switches++;
      id = s2.key; vid = s2.vid; listId = s2.list; listFailed = false; errTimes = [];
      try { if (player && player.destroy) player.destroy(); } catch (e0) {}
      player = null; ready = false; setTimeout(create, 1500);
    }
    function onErr() {
      var now = Date.now();
      errTimes.push(now); errTimes = errTimes.filter(function (t) { return now - t < 300000; });
      // several links: a list moves on after two errors; a single video (nothing else to try in it) at once
      if (srcs.length > 1 && (errTimes.length >= 2 || !listId || listFailed)) { recreateTimes = []; nextSource(); return; }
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
        if (srcs.length > 1 && (!listId || listFailed || pl.length < 2)) { nextSource(); return; }   // a single video ended: another link
        if (pl.length > 1 && srcs.length > 1 && listId && !listFailed && player.getPlaylistIndex() >= pl.length - 1) { nextSource(); return; }
        if (pl.length > 1) player.nextVideo(); else { player.seekTo(0, true); player.playVideo(); }
      } catch (e) {}
    }
    function watchdog() {
      if (!player || !ready || resting || pausedByUs) return;
      soundProbe();
      try {
        var st = player.getPlayerState(), t = player.getCurrentTime();
        if (st === 1 || st === 3 || st === -1 || st === 5) {
          if (t === lastT) stallCount++; else stallCount = 0;
          lastT = t;
          if (stallCount === 3) { if (srcs.length > 1 && (!listId || listFailed)) { stallCount = 0; nextSource(); return; } player.nextVideo(); }   // ~60 s without progress
          else if (stallCount >= 6) { stallCount = 0; recreate(); }
        } else if (st === 2) { player.playVideo(); }          // paused by something else
        else if (st === 0) { again(); }
      } catch (e) { recreate(); }
    }
    /* QA only (?mock=1&ytstub=1): a stand-in for the YouTube IFrame API. Each player records every
       call in window.__ytCalls; its list (12 fixture ids) is "cued" 300 ms after it is ready.
       window.__ytStub.end() ends the last video of the list, .error() fires a player error. */
    function installYtStub() {
      var calls = window.__ytCalls = [], n = 0, all = [];
      function P(elId, opts) {
        var me = this, num = ++n, st = -1, idx = 0, cued = false, muted = false;
        var list = (opts.playerVars || {}).list || "", ids = [];
        for (var i = 0; i < 12; i++) ids.push((list || "solo") + "-v" + i);
        all.push(me);
        function rec(m, a) { calls.push({ p: num, list: list, m: m, a: a || [] }); }
        function fire(name, data) { var f = opts.events && opts.events[name]; if (f) f({ data: data, target: me }); }
        function set(s2) { st = s2; fire("onStateChange", s2); }
        rec("new", [list, opts.videoId || ""]);
        me.list = list; me.num = num;
        ["setLoop", "setShuffle", "setVolume", "unloadModule", "setOption", "seekTo"].forEach(function (m) { me[m] = function () { rec(m, [].slice.call(arguments)); }; });
        me.unMute = function () { muted = false; rec("unMute"); };
        me.mute = function () { muted = true; rec("mute"); };
        me.isMuted = function () { return muted; };
        me.playVideo = function () { rec("playVideo"); set(1); };
        me.pauseVideo = function () { rec("pauseVideo"); set(2); };
        me.playVideoAt = function (i) { rec("playVideoAt", [i]); idx = i; set(1); };
        me.nextVideo = function () { rec("nextVideo"); idx = (idx + 1) % ids.length; set(1); };
        me.getPlaylist = function () { return list && cued ? ids.slice() : (list ? [] : null); };
        me.getPlaylistIndex = function () { return idx; };
        me.getPlayerState = function () { return st; };
        me.getCurrentTime = function () { return 0; };
        me.getVolume = function () { return 35; };
        me.getVideoData = function () { return { title: "Stub track " + (list || "solo") + " " + idx, video_id: (list || "solo") + "-v" + idx }; };
        me.destroy = function () { rec("destroy"); me.dead = true; };
        me.__end = function () { idx = ids.length - 1; set(0); };
        me.__error = function () { fire("onError", 150); };
        setTimeout(function () { if (me.dead) return; fire("onReady"); setTimeout(function () { cued = true; }, 300); }, 60);
      }
      window.YT = { Player: P };
      window.__ytStub = {
        live: function () { for (var i = all.length - 1; i >= 0; i--) if (!all[i].dead) return all[i]; return null; },
        end: function () { var p = this.live(); if (p) p.__end(); },
        error: function () { var p = this.live(); if (p) p.__error(); }
      };
    }
    function start() {
      if (ROOM || PREVIEW || LIB) return;             // room mode is silent; the preview page never plays music
      mode = sourceOf();
      if (mode === "audio") { showTile(false); audioStart(); return; }
      if (MOCK && !YT_STUB) {
        var holder = document.getElementById("music-player");
        holder.innerHTML = "";
        var img = h("img"); img.src = BASE + "photos/lounge.jpg"; img.alt = "";
        holder.appendChild(img);
        showTile(true);
        setTitle("Lobby playlist preview track with a long title that has to fit");
        return;
      }
      srcs = sources(); var src = pickSource(-1);
      id = src ? src.key : ""; vid = src ? src.vid : ""; listId = src ? src.list : ""; listFailed = false;
      vol = Math.max(0, Math.min(100, +(cfg && cfg.music && cfg.music.volume) || 35));
      if (!id || apiLoading) return;
      apiLoading = true;
      setInterval(watchdog, 20000);
      if (YT_STUB) { installYtStub(); create(); return; }     // QA: a fake YT.Player that records calls
      window.onYouTubeIframeAPIReady = function () { create(); };
      loadApi();
    }
    /* v8 (2026-12-11): YouTube can be unreachable when the page starts (a stick that powers up before
       its Wi-Fi is connected starts from the offline copy). The script used to be tried once, which
       left the lobby with no music and no box until the next reload. Now: once a minute until it loads. */
    var apiTries = 0, notReady = 0;
    function dropApiScripts() {
      try {
        var dead = document.querySelectorAll('script[src*="youtube.com/iframe_api"]');
        for (var i = 0; i < dead.length; i++) dead[i].parentNode.removeChild(dead[i]);
      } catch (e) {}
    }
    function loadApi() {
      if (window.YT && window.YT.Player) { if (!player) create(); return; }
      apiTries++;
      loadScript("https://www.youtube.com/iframe_api").then(function () {
        // the first script pulls in a second one; if that never arrives, start over
        setTimeout(function () { if (!(window.YT && window.YT.Player)) { dropApiScripts(); loadApi(); } }, 30000);
      }).catch(function () {
        showTile(false); dropApiScripts();
        setTimeout(loadApi, 60000);
      });
    }
    function configChanged() {
      if (ROOM || PREVIEW || LIB || (MOCK && !YT_STUB)) return;
      if (sourceOf() !== mode) { if (!QA) location.reload(); return; }   // switched YouTube <-> audio: start clean
      if (mode === "audio") {
        vol = Math.max(0, Math.min(100, +(cfg && cfg.music && cfg.music.volume) || 35));
        try { if (Au.el) Au.el.volume = vol / 100; } catch (e5) {}
        var k = JSON.stringify(audioTracks().map(function (t) { return t.file; }));
        if (k !== Au.key) audioStart();
        return;
      }
      var oldSet = srcSetKey(); srcs = sources();
      vol = Math.max(0, Math.min(100, +(cfg && cfg.music && cfg.music.volume) || 35));
      if (srcSetKey() === oldSet) { try { if (player && ready) player.setVolume(vol); } catch (e) {} return; }
      var src = pickSource(-1);
      id = src ? src.key : ""; vid = src ? src.vid : ""; listId = src ? src.list : ""; listFailed = false;
      if (!id) { try { if (player) player.destroy(); } catch (e) {} player = null; showTile(false); return; }
      if (window.YT && window.YT.Player) { try { if (player) player.destroy(); } catch (e) {} create(); }
      else start();
    }
    // Diagnostics for whoever is checking the page: what the player is doing right now.
    window.__lobbyMusic = function () {
      if (mode === "audio") {
        return { mode: "audio", tracks: Au.list.length, now: Au.cur ? Au.cur.title : "", src: Au.el ? Au.el.currentSrc : "",
                 paused: Au.el ? Au.el.paused : null, muted: Au.el ? Au.el.muted : null, time: Au.el ? Math.round(Au.el.currentTime) : 0, volume: vol };
      }
      var o = { mode: "youtube", source: id, video: vid, list: listId, listFailed: listFailed, ready: ready, tile: !tile.hidden,
                lists: srcs.length, listIndex: srcIdx, url: srcIdx >= 0 && srcs[srcIdx] ? srcs[srcIdx].url : "", startIndex: startIdx, switches: switches, soundProbes: probes, soundProbesOk: probeOk, apiTries: apiTries, notReady: notReady };
      try { if (player && ready) { o.playlistIndex = player.getPlaylistIndex(); o.state = player.getPlayerState(); o.muted = player.isMuted(); o.volume = player.getVolume(); o.time = Math.round(player.getCurrentTime()); o.title = (player.getVideoData() || {}).title; o.listLength = (player.getPlaylist() || []).length; } } catch (e) { o.error = String(e); }
      return o;
    };
    return {
      start: start, configChanged: configChanged,
      pause: function () { pausedByUs = true; if (mode === "audio") { audioPause(); return; } try { if (player && ready) player.pauseVideo(); } catch (e) {} },
      resume: function () { pausedByUs = false; if (mode === "audio") { audioResume(); return; } try { if (player && ready) { player.playVideo(); startCheck(player); } } catch (e) {} }
    };
  })();

  /* ======================================================================
     Cast receiver hooks (room mode). The receiver itself lives in cast/.
     ==================================================================== */
  var Cast = (function () {
    var strip = document.getElementById("cast-strip"), layer = document.getElementById("cast-layer"), code = "";
    function strip_(on) {
      on = on && !shareOn();                        // the share layout carries the code in its own panel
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
          if (code.length !== 6) { strip_(false); shareSet("wait"); return; }
          document.getElementById("cast-code").textContent = code.slice(0, 3) + " " + code.slice(3);
          document.getElementById("cast-url").textContent = displayUrl || castUrl();
          Share.code = code; Share.url = displayUrl || "";
          shareSet("ready");
          strip_(true);
        },
        onStatus: function (state) {
          if (state === "offline") { strip_(false); shareSet("wait"); }
          else if (state === "connecting") shareSet("wait");
          else if (state === "ready" && code) { strip_(true); shareSet("ready"); }
        },
        onStart: function () {
          casting = true; clearTimeout(timer);
          layer.hidden = false;
        },
        onEnd: function () {
          layer.hidden = true;
          shareSet("wait");                          // the old code is gone; a new one follows
          if (casting) { casting = false; advance(); }
        }
      };
    }
    function init() {
      if (!ROOM) return;
      if (PREVIEW) {                                // the preview page never starts a share receiver;
        if (shareOn()) { Share.code = "482913"; shareSet("ready"); }   // its pictures show a sample code
        return;
      }
      if (CASTDEMO) {
        window.JadeCast = {
          initReceiver: function (o) {
            window.__lobbyCastDemo = o;   // QA: call onStart/onEnd/onStatus/onCode to exercise the share layer
            var st = Q.caststate || "";   // QA only: "wait" (getting a code) | "down" (service unreachable)
            setTimeout(function () {
              if (st === "wait") { o.onStatus("connecting"); return; }
              if (st === "down") { Share.downMs = 0; o.onStatus("offline"); return; }
              o.onStatus("ready"); o.onCode("482913", castUrl());
            }, 30);
          }
        };
        go(); return;
      }
      loadScript("cast/peerjs.min.js")
        .then(function () { return loadScript("cast/cast-receiver.js"); })
        .then(go)
        .catch(function () { strip_(false); shareSet("wait"); });
    }
    function go() {
      if (!window.JadeCast || typeof window.JadeCast.initReceiver !== "function") { strip_(false); shareSet("wait"); return; }
      try { window.JadeCast.initReceiver(hooks()); } catch (e) { strip_(false); shareSet("wait"); }
    }
    function relayout() { strip_(!!code && Share.state === "ready"); }
    return { init: init, relayout: relayout };
  })();

  /* ======================================================================
     Share layout (v7, 2026-12-12). A room whose cfg.layouts[room] is "share"
     drops the marketing loop: a slow rotation of cfg.share.photos with a big
     share-your-screen panel beside (or under) each photo. The panel is built
     into every slide, so the code never disappears during a cross-fade, and it
     changes side every cfg.share.swapEvery photos (no fixed pixels all day).
     Panel states: "ready" (code), "wait" (getting a code), "down" (no code for
     Share.downMs: the sharing service cannot be reached; the receiver keeps
     retrying by itself). While someone shares, their screen covers everything.
     ==================================================================== */
  var Share = { state: "wait", code: "", url: "", downMs: 20000, downT: null };
  function shareCfg() { return (cfg && cfg.share) || {}; }
  function shareItems() { return (shareCfg().photos || []).filter(function (p) { return p && p.id && p.photo; }); }
  function layoutFor(mode) {
    if (!cfg || !/^(conference|coworking|leasing)$/.test(mode || "")) return "loop";
    return (cfg.layouts || {})[mode] === "share" && shareItems().length ? "share" : "loop";
  }
  function shareOn() { return layoutFor(invMode || MODE) === "share"; }
  /* cfg.share.panel: "side", "band", or "mix" (band below, side right, band above, side left, ...) */
  function sharePanelMode() {
    var q = Q.panel === "band" || Q.panel === "side" || Q.panel === "mix" ? Q.panel : "", c = shareCfg().panel;
    return q || (c === "band" || c === "mix" ? c : "side");
  }
  function shareStep(n) { return Math.floor((+n || 0) / Math.max(1, Math.round(+shareCfg().swapEvery || 1))); }
  function sharePanelKind(n) {
    var m = sharePanelMode();
    return m !== "mix" ? m : (shareStep(n) % 2 ? "side" : "band");
  }
  function castUrl() { return (castCfg && castCfg.displayUrl) || (cfg && cfg.cast && cfg.cast.displayUrl) || "jadewh.com/cast"; }
  /* the address in at most two lines, broken after the host (before the first "/") */
  function addrLines(u) {
    u = String(u || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
    if (u.length <= 20) return [u];
    var i = u.indexOf("/");
    if (i > 0 && i < u.length - 1) return [u.slice(0, i), u.slice(i)];
    var d = u.lastIndexOf(".", Math.ceil(u.length / 2) + 4);
    return d > 0 ? [u.slice(0, d), u.slice(d)] : [u];
  }
  function shareSet(st) {
    clearTimeout(Share.downT); Share.downT = null;
    if (st === "wait") {
      if (Share.state === "down") { renderShare(); return; }     // stays "down" until a code arrives
      Share.state = "wait";
      Share.downT = setTimeout(function () { if (Share.state === "wait") { Share.state = "down"; renderShare(); } }, Share.downMs);
      if (!Share.downMs) Share.state = "down";
    } else Share.state = st;
    renderShare();
  }
  function sharePanel() {
    var c = shareCfg(), p = h("div", "share-panel"), inn = h("div", "sp-in" + (STILL ? "" : " drift"));
    var top = h("div", "sp-top"), mark = h("img", "sp-mark");
    mark.src = BASE + "jade-logo-rect-cream.svg"; mark.alt = "The Jade";
    add(top, mark, h("div", "sp-clock num"));
    var main = h("div", "sp-main"), ready = h("div", "sp-ready"), addr = h("div", "sp-addr");
    add(ready,
      add(h("div", "sp-step"), add(h("span", "sp-n"), h("span", "num", "1")), h("span", "sp-t", c.step1 || "On a laptop, go to")), addr,
      add(h("div", "sp-step"), add(h("span", "sp-n"), h("span", "num", "2")), h("span", "sp-t", c.step2 || "Enter this code")),
      add(h("div", "sp-codebox"), h("div", "sp-code num")));
    var msg = add(h("div", "sp-msg"), h("div", "sp-msg-1", c.downLine || "Screen sharing is offline right now."),
      h("div", "sp-msg-2", c.downSub || "This screen keeps trying by itself."));
    add(main, h("div", "sp-rule"), rich("h-display sp-h", c.heading || "Share your *screen.*"), ready, msg);
    add(inn, top, main);
    p.appendChild(inn);
    fillPanel(p);
    return p;
  }
  function fillPanel(p) {
    p.setAttribute("data-state", Share.state);
    var code = Share.code && Share.state === "ready" ? Share.code.slice(0, 3) + " " + Share.code.slice(3) : "";
    var cEl = p.querySelector(".sp-code");
    if (cEl) { cEl.textContent = code || "Getting a code\u2026"; cEl.className = "sp-code num" + (code ? "" : " pending"); cEl.style.fontSize = ""; }
    var a = p.querySelector(".sp-addr");
    if (a) {
      var url = Share.url || castUrl(), key = url;
      if (a.getAttribute("data-url") !== key) {
        a.innerHTML = ""; a.setAttribute("data-url", key);
        addrLines(url).forEach(function (l) { a.appendChild(h("span", "sp-addr-l", l)); });
      }
    }
    var ck = p.querySelector(".sp-clock"); if (ck) { var t = time12(nowV()); ck.textContent = t.hm + " " + t.ap; }
    if (p.parentNode) fitPanel(p);
  }
  /* shrink the address (all lines to one size) and the code until they fit the panel width */
  function fitPanel(p) {
    var a = p.querySelector(".sp-addr");
    if (a && a.offsetWidth) {
      var ls = a.querySelectorAll(".sp-addr-l"), i, fs;
      for (i = 0; i < ls.length; i++) { ls[i].style.fontSize = ""; ls[i].style.whiteSpace = ""; ls[i].style.wordBreak = ""; }
      fs = parseFloat(getComputedStyle(ls[0]).fontSize);
      var over = function () { for (var k = 0; k < ls.length; k++) if (ls[k].scrollWidth > ls[k].clientWidth + 1) return true; return false; };
      var n = 0;
      while (over() && fs > 34 && n++ < 60) { fs -= 1; for (i = 0; i < ls.length; i++) ls[i].style.fontSize = fs + "px"; }
      if (over()) for (i = 0; i < ls.length; i++) { ls[i].style.whiteSpace = "normal"; ls[i].style.wordBreak = "break-all"; }
    }
    var c = p.querySelector(".sp-code");
    if (c && c.offsetWidth) {
      var f = parseFloat(getComputedStyle(c).fontSize), m = 0;
      while (c.scrollWidth > c.clientWidth + 1 && f > 60 && m++ < 80) { f -= 2; c.style.fontSize = f + "px"; }
    }
  }
  function renderShare() {
    var ps = document.querySelectorAll(".share-panel");
    for (var i = 0; i < ps.length; i++) fillPanel(ps[i]);
    var r = document.getElementById("rest-share");
    if (!r) return;
    var on = shareOn() && Share.state === "ready" && !!Share.code;
    r.hidden = !on;
    if (on) {
      var ru = r.querySelector(".rs-url"); ru.innerHTML = "";
      addrLines(Share.url || castUrl()).forEach(function (l) { ru.appendChild(h("span", "rs-url-l", l)); });
      r.querySelector(".rs-code").textContent = Share.code.slice(0, 3) + " " + Share.code.slice(3);
    }
  }
  function applyLayout() {
    var on = shareOn();
    toggleClass("layout-share", on);
    toggleClass("share-band", on && sharePanelMode() === "band");
    if (!LIB) Cast.relayout();
    renderShare();
  }

  /* ======================================================================
     Video (video slides + the offer slide's clip). One <video> in the slides
     at a time. The poster photo always sits underneath; the video only
     becomes visible once it is really drawing frames. If it has not within
     cfg.video.startTimeoutSeconds (4 s), errors, freezes, or draws a blank
     (all white / all black) picture, it is removed and the poster runs the
     normal slow photo motion instead. Never a white, black or frozen box.
     ==================================================================== */
  function videoOn() { if (MOCK && Q.novideo === "1") return false; var v = cfg && cfg.video; return !(v && v.enabled === false); }
  var VideoCtl = (function () {
    var cur = null;     // { v, el, timers[], state }
    var probe = document.createElement("canvas"); probe.width = 24; probe.height = 14;
    function setState(s) { if (cur) cur.state = s; body.setAttribute("data-video", s || ""); }
    function clear(c) {
      if (!c) return;
      c.timers.forEach(function (t) { clearTimeout(t); clearInterval(t); });
      c.timers = [];
      var v = c.v;
      if (v) {
        try { v.pause(); } catch (e) {}
        try { v.removeAttribute("src"); v.load(); } catch (e2) {}
        if (v.parentNode) v.parentNode.removeChild(v);
      }
      c.v = null;
    }
    function blank(v) {   // true when the frame is one flat colour (white box, black box) or unreadable size
      try {
        if (!v.videoWidth) return true;
        var cx = probe.getContext("2d");
        cx.drawImage(v, 0, 0, probe.width, probe.height);
        var d = cx.getImageData(0, 0, probe.width, probe.height).data, n = d.length / 4, sum = 0, sq = 0, i, l;
        for (i = 0; i < d.length; i += 4) { l = (d[i] * 2 + d[i + 1] * 5 + d[i + 2]) / 8; sum += l; sq += l * l; }
        var mean = sum / n, varc = sq / n - mean * mean;
        return varc < 12;
      } catch (e) { return false; }   // cannot read pixels: trust the playing/progress checks
    }
    function fallback(c, why) {
      if (!c || c.state === "fallback") return;
      clear(c);
      c.state = "fallback";
      if (cur === c) setState("fallback");
      body.setAttribute("data-video-why", why || "");
      var img = c.opts.ph.img;
      if (!STILL) {
        var kb = c.opts.drift || "left";
        img.style.setProperty("--kb-x", { left: "-34px", right: "34px" }[kb] || "0px");
        img.style.setProperty("--kb-y", { up: "-22px", down: "22px" }[kb] || "0px");
        img.style.setProperty("--kb-dur", (c.opts.fallbackSeconds || 12) + 4 + "s");
        img.className = "kb";
      }
      if (c.opts.onFallback) c.opts.onFallback();
    }
    function start(el, opts) {
      stop();
      var c = { el: el, opts: opts, timers: [], state: "waiting", v: null };
      cur = c; setState("waiting");
      var v = document.createElement("video");
      v.muted = true; v.defaultMuted = true; v.setAttribute("muted", ""); v.setAttribute("playsinline", ""); v.setAttribute("webkit-playsinline", "");
      v.playsInline = true; v.autoplay = false; v.preload = "auto"; v.controls = false; v.disablePictureInPicture = true;
      v.setAttribute("disableremoteplayback", ""); v.setAttribute("aria-hidden", "true");
      v.loop = !!opts.loop;
      v.className = "clip";
      if (opts.focus) v.style.objectPosition = opts.focus;
      c.v = v;
      opts.ph.el.parentNode.insertBefore(v, opts.ph.el.nextSibling);
      var timeout = Math.max(1, +((cfg.video || {}).startTimeoutSeconds) || 4) * 1000;
      var t0 = -1, frozen = 0, lastT = -1;
      c.timers.push(setTimeout(function () { if (c.state === "waiting") fallback(c, "no frames in time"); }, timeout));
      v.addEventListener("error", function () { fallback(c, "error"); });
      v.addEventListener("playing", function () {
        if (c.state !== "waiting" || VIDEOFAIL === "stall") return;
        if (t0 < 0) t0 = v.currentTime;
        var iv = setInterval(function () {
          if (c.state !== "waiting") { clearInterval(iv); return; }
          if (v.currentTime > t0 + 0.08) {          // time is moving: check the picture is real
            if (VIDEOFAIL === "blank" || blank(v)) return;   // keep waiting; the start timeout decides
            clearInterval(iv);
            c.state = "live"; setState("playing");
            v.className = "clip live";
          }
        }, 200);
        c.timers.push(iv);
      });
      // once live: a picture that stops moving (not ended, not paused by us) for 3 s falls back
      c.timers.push(setInterval(function () {
        if (c.state !== "live") return;
        if (v.ended) return;
        if (v.currentTime === lastT) { frozen++; if (frozen >= 3) fallback(c, "froze"); } else frozen = 0;
        lastT = v.currentTime;
      }, 1000));
      v.addEventListener("ended", function () { if (c.state === "live" && opts.onEnded) opts.onEnded(); });
      var src = opts.file;
      if (VIDEOFAIL === "error") src = "data:video/mp4;base64,AAAAAAAAAAAAAAAA";
      v.src = /^(https?:|data:|blob:|\/)/.test(src) ? src : BASE + src;
      try { var p = v.play(); if (p && p.catch) p.catch(function () { /* timeout / error decide */ }); } catch (e) {}
    }
    function stop() { if (cur) { clear(cur); cur = null; } body.setAttribute("data-video", ""); }
    function stopFor(el) { if (cur && cur.el === el) stop(); }
    function state() { return cur ? cur.state : ""; }
    return { start: start, stop: stop, stopFor: stopFor, state: state };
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
  function reelCaption(el, ph, item) {
    var place = item.place === "top-left" ? "tl" : "bl";
    // no words (a finished clip with its own captions and logo, e.g. the promo): the picture alone,
    // no scrims and no empty text boxes; the wordmark and clock step aside while it runs (body.bare-slide)
    // so they never sit on the clip's own logo.
    if (!plain(item.label).trim() && !plain(item.line).trim()) { add(el, ph.el); el.className += " bare"; return; }
    add(el, ph.el, h("div", "scrim side"), h("div", "scrim cap-" + place), place === "bl" ? h("div", "scrim top") : null);
    var cap = h("div", "cap " + place + (item.narrow ? " narrow" : ""));   // narrow (v5): words kept left of a subject in mid-frame
    var lab = h("div", "cap-label"); lab.appendChild(withNums("cap-label-t fit1", item.label || "", "span"));
    add(cap, lab, rich("cap-line", item.line || ""));
    el.appendChild(cap);
  }
  /* festive styles: snow over the photo, under the caption */
  function festSnowUnder(el, kind) {
    if (!festOn()) return;
    var sn = snowLayer(kind), cap = el.querySelector(".cap");
    if (sn) el.insertBefore(sn, cap);
  }
  function platformName(p) { return { instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok" }[String(p || "").toLowerCase()] || String(p || ""); }
  /* social.json, or (QA only, ?mock=1&social=N) N fixture posts that reuse property photos */
  function socialData() {
    var s = social || {}, out = {};
    for (var k in s) if (Object.prototype.hasOwnProperty.call(s, k)) out[k] = s[k];
    out.posts = (s.posts || []).filter(function (p) { return p && p.image; });
    if (SOCIAL_QA >= 0) {
      var fx = [
        { image: "photos/pool.jpg", caption: "Saturday at the pool. The water is warm and the loungers are out all week.", date: "2026-12-06" },
        { image: "photos/theater.jpg", caption: "Holiday films on the courtyard screen all month, from It's a Wonderful Life to The Holiday. Check this screen for tonight's start time.", date: "2026-12-04" },
        { image: "photos/lounge-fireplace.jpg", caption: "The lounge is ready for the Jade Holiday Party.", date: "2026-12-01" }
      ];
      out.posts = fx.slice(0, SOCIAL_QA);
      // fixture images live under photos/, not social/
    }
    out.handle = out.handle || "@thejaderesidenceswh";
    out.qr = out.qr || "qr/instagram.svg";
    return out;
  }
  function dwellOf(kind, item) {
    if (kind === "video") {        // until the clip ends, capped at maxSeconds (or dwell.video)
      var cap = +(item && item.maxSeconds) || +((cfg.dwell || {}).video) || 30;
      return DWELL_QA ? Math.max(DWELL_QA, Math.min(cap, 14)) : Math.max(4, cap);
    }
    if (DWELL_QA) return Math.max(2, DWELL_QA); var d = (cfg.dwell || {})[kind]; return Math.max(4, +d || (kind === "share" ? 20 : 10));
  }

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
      case "greeting": return seasonOn() && !!(cfg.season && cfg.season.greeting);
      case "social": return !!social || SOCIAL_QA >= 0;
      case "tonight": return todayShowings().length > 0;
      case "week": return weekShowings().length > 0;
      case "christmas": return christmasShowings().length > 0;
      case "games": return gameShowings().length > 0;
      case "more": return moreItems().length > 0;
      case "history": return historyItems().length > 0;
      case "thennow": return thenNowItems().length > 0;
      default: return true;
    }
  }


  /* ---- the Instagram phone (social slide with posts) ------------------ */
  var IG_POST_H = 704, IG_PAUSE = 3200, IG_MOVE = 900, igNext = 0;
  function igNode(handle, imgs, wait) {
    var post = h("div", "ig-post"), head = h("div", "ig-head"), av = h("div", "ig-av"), gem = h("img");
    gem.alt = ""; gem.src = BASE + "social/avatar-gem.png"; av.appendChild(gem);
    add(head, av, h("span", "ig-handle", handle));
    var fr = h("div", "ig-img"), im = h("img"); im.alt = ""; fr.appendChild(im);
    // a landscape post shows whole (letterboxed in the 4:5 frame) so words in it are never cut
    function shape() { fr.className = "ig-img" + (im.naturalWidth > im.naturalHeight ? " wide" : ""); }
    im.addEventListener("load", shape);
    if (wait) imgs.push(im);
    add(post, head, fr, h("div", "ig-cap clamp"));
    post.__img = im;
    return post;
  }
  function igSet(node, p) {
    node.__img.src = BASE + p.image;
    var cap = node.querySelector(".ig-cap");
    cap.removeAttribute("data-full");
    cap.textContent = p.caption || "";
    if (cap.isConnected) clampEl(cap);
  }
  function igRun(el, nodes, posts, start) {
    var still = STILL || (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (still || nodes.length < 3 || HOLD === "social-still") return;
    var top = start;
    function alive() { return el.parentNode && current && current.el === el && !resting; }
    function step() {
      if (!alive()) return;
      nodes.forEach(function (nd) { nd.__y -= IG_POST_H; nd.className = "ig-post mv" + (nd.__y === 0 ? " first" : ""); nd.style.transform = "translate3d(0," + nd.__y + "px,0)"; });
      top++; igNext = top + 1;
      setTimeout(function () {
        if (!el.parentNode) return;
        nodes.forEach(function (nd) {
          if (nd.__y >= 0) return;            // scrolled off the top: becomes the post after the last one
          nd.className = "ig-post";
          nd.__y = 2 * IG_POST_H; nd.style.transform = "translate3d(0," + nd.__y + "px,0)";
          igSet(nd, posts[(top + 2) % posts.length]);
          void nd.offsetWidth;
        });
        setTimeout(step, IG_PAUSE);
      }, IG_MOVE + 60);
    }
    setTimeout(step, IG_PAUSE + 600);
  }
  function clampEl(c) {
    var ccs = getComputedStyle(c), lines = parseInt(ccs.getPropertyValue("--lines"), 10) || +c.getAttribute("data-lines") || 3, lh = parseFloat(ccs.lineHeight) || 40;
    var words = (c.getAttribute("data-full") || c.textContent).split(/\s+/);
    if (!c.getAttribute("data-full")) c.setAttribute("data-full", c.textContent);
    c.textContent = words.join(" ");
    while (c.scrollHeight > lines * lh + 2 && words.length > 1) { words.pop(); c.textContent = words.join(" ").replace(/[\s,;:.\-–—|]+$/, "") + "…"; }
  }

  /* ======================================================================
     v4 (2026-12-10): schedule slides. Everything comes from events.json:
     titles, dates and times verbatim, nothing invented, typography only.
     ==================================================================== */
  function todayShowings() { var t = dateStr(nowV()); return upcoming(["movie", "sports"]).filter(function (e) { return String(e.start).slice(0, 10) === t; }); }
  function weekShowings() {
    var t = parseWall(dateStr(nowV())), end = dateStr(t + 6 * 864e5);
    return upcoming(["movie", "sports"]).filter(function (e) { return String(e.start).slice(0, 10) <= end; });
  }
  function christmasShowings() {
    var m = String(((cfg.christmas || {}).match) || "Christmas").toLowerCase();
    return upcoming(["movie"]).filter(function (e) { return String(e.series || "").toLowerCase().indexOf(m) >= 0; });
  }
  function gameShowings() { return upcoming(["sports"]); }
  function moreItems() { return (((cfg.more || {}).slides) || []).filter(function (m) { return m && m.items && m.items.length; }); }
  /* v5 (2026-12-10): "Before The Jade" history slides and "Then and now" pairs */
  function historyItems() { return (((cfg.history || {}).slides) || []).filter(function (m) { return m && m.title && m.prints && m.prints.length; }); }
  function thenNowItems() { return (((cfg.thennow || {}).pairs) || []).filter(function (m) { return m && m.title && m.then && m.now; }); }
  /* a vintage print: paper border (or the card's own), a soft stepped shadow drawn with plain
     translucent boxes (no blur, no filter), a static tilt. The image keeps its own aspect. */
  function printEl(p) {
    var wrap = h("div", "print" + (p.paper === false ? " bare" : "")), sh = h("div", "print-sh"), paper = h("div", "print-paper"), img = h("img");
    img.alt = ""; img.src = BASE + "photos/" + p.photo;
    wrap.style.left = (+p.left || 0) + "px"; wrap.style.top = (+p.top || 0) + "px"; wrap.style.width = (+p.width || 600) + "px";
    wrap.style.setProperty("--rot", (+p.rot || 0) + "deg");
    paper.appendChild(img); add(wrap, sh, paper);
    return { el: wrap, img: img };
  }
  function metaOf(e) {
    return e.kind === "movie"
      ? [e.year, e.rating ? (e.rating === "NR" ? "Not rated" : "Rated " + e.rating) : ""].filter(Boolean).join(", ")
      : (e.series || "");
  }
  function isHoliday(e) { return festOn() && holidaySeries().indexOf(e.series) >= 0; }
  function shortDate(v) { var d = new Date(v); return MON3[d.getUTCMonth()] + " " + d.getUTCDate(); }
  /* "Dec 18 to 26", "Dec 28 to Jan 3" */
  function rangeText(a, b) {
    var da = new Date(a), db = new Date(b);
    return shortDate(a) + " to " + (da.getUTCMonth() === db.getUTCMonth() ? db.getUTCDate() : shortDate(b));
  }
  function flakeMark() { var mk = h("span", "mark hit"); mk.innerHTML = FLAKE; return mk; }

  /* Paged slides: one page per visit. pagePtr counts visits per kind; ?page=N holds a page (QA). */
  var pagePtr = {}, pageCounts = {};   // pageCounts: pages measured at the last build (read by the preview page)
  function nextPage(kind, count) {
    if (PAGE_QA) return Math.min(PAGE_QA, count) - 1;
    var p = pagePtr[kind] || 0; pagePtr[kind] = p + 1;
    return p % count;
  }
  /* Lay blocks into the columns by measuring them in the real slide (fonts loaded, body classes
     in place), never by guessing heights. Columns fill in order; a column takes at most maxPer
     blocks; a block that does not fit moves to the next column or page. Returns [start, end) pairs. */
  function paginate(el, cols, blocks, maxPer) {
    el.style.visibility = "hidden";
    slidesEl.appendChild(el);
    var pages = [], i = 0, guard = 0;
    function fit(b) { var f = b.querySelectorAll(".fit1"); for (var k = 0; k < f.length; k++) fitOne(f[k]); if (/(^|\s)fit1(\s|$)/.test(b.className)) fitOne(b); }
    try {
      while (i < blocks.length && guard++ < 60) {
        var page = [];
        for (var c = 0; c < cols.length && i < blocks.length; c++) {
          var col = cols[c], from = i;
          col.innerHTML = "";
          // a column that opens mid-day repeats that day's header
          if (blocks[i].__head) { var hc = blocks[i].__head(); col.appendChild(hc); fit(hc); }
          while (i < blocks.length && (!maxPer || i - from < maxPer)) {
            col.appendChild(blocks[i]); fit(blocks[i]);
            if (col.scrollHeight > col.clientHeight + 1 && i > from) { col.removeChild(blocks[i]); break; }
            i++;
          }
          // a day header never ends a column: it moves on with its first showing
          if (i > from + 1 && i < blocks.length && blocks[i - 1].__keep) i--;
          if (i === from && !page.length) i++;     // one block taller than a column: it goes alone (trimmed later)
          page.push([from, i]);
        }
        pages.push(page);
      }
    } finally {
      cols.forEach(function (c2) { c2.innerHTML = ""; });
      if (el.parentNode) el.parentNode.removeChild(el);
      el.style.visibility = "";
    }
    return pages;
  }
  /* the same number of pages, rows shared out evenly (no page with a single straggler) */
  function balancedPages(fr, blocks, per) {
    var pages = paginate(fr.el, fr.cols, blocks, per);
    if (pages.length < 2) return pages;
    var even = paginate(fr.el, fr.cols, blocks, Math.ceil(blocks.length / pages.length));
    return even.length === pages.length ? even : pages;
  }
  function fillPage(cols, blocks, page) {
    page.forEach(function (r, c) {
      if (r[1] > r[0] && blocks[r[0]].__head) cols[c].appendChild(blocks[r[0]].__head());
      for (var i = r[0]; i < r[1]; i++) cols[c].appendChild(blocks[i]);
    });
  }
  /* The shared frame of the three list slides: two columns on navy at the left, and a rail on a
     darkened photo at the right holding the headline, the place, the dates and the page marker.
     In the lobby the music tile sits at the foot of that rail, never over a column. */
  function scheduleFrame(kind, c, title, kicker, lines, single) {
    var el = h("div", "slide sched sched-" + kind + (single ? " single" : ""));
    var ph = photoLayer(c.photo || "theater.jpg", c.focus, STILL ? null : "up", dwellOf(kind) + 3);
    var head = h("div", "sched-head"), sub = h("div", "sched-sub"), cols = h("div", "cols"), c1 = h("div", "col trim"), c2 = h("div", "col trim");
    add(cols, c1, single ? null : c2);
    var kk = h("span", "sched-kick");
    if (festOn() && kind === "christmas") kk.appendChild(flakeMark());
    kk.appendChild(withNums("sched-kick-t", kicker, "span"));
    sub.appendChild(kk);
    (lines || []).forEach(function (l) { if (l) { sub.appendChild(h("span", "sched-dot")); sub.appendChild(withNums("sched-line", l, "span")); } });
    var pager = h("div", "pager");
    add(head, rich("h-display sched-h fit1", title), sub, pager);
    add(el, ph.el, snowLayer(kind), h("div", "scrim top"), head, cols);
    return { el: el, img: ph.img, cols: single ? [c1] : [c1, c2], pager: pager };
  }
  function pagerText(pager, p, n) {
    if (n < 2) { pager.parentNode.removeChild(pager); return; }
    add(pager, withNums("pager-t", (p + 1) + " of " + n, "span"));
    var dots = h("span", "pager-dots");
    for (var i = 0; i < n; i++) dots.appendChild(h("i", i === p ? "on" : null));
    pager.appendChild(dots);
  }
  /* a dated row: big day number, month + weekday, then time, title and its quiet line */
  function datedRow(e, showMeta) {
    var s = parseWall(e.start), d = new Date(s), dl = dayLabel(s), t = time12(s);
    var row = h("div", "drow" + (isHoliday(e) ? " holiday" : "")), date = h("div", "drow-date");
    var mo = h("div", "drow-mo");
    add(mo, h("div", null, MON3[d.getUTCMonth()]), h("div", "drow-wd" + (dl.now ? " now" : ""), dl.now || dl.text === "Tomorrow" ? dl.text : DAYS3[d.getUTCDay()]));
    add(date, h("div", "drow-day num", String(d.getUTCDate())), mo);
    var meta = showMeta ? metaOf(e) : "";
    var tt = withNums("drow-title fit1", e.title); tt.setAttribute("data-floor", "0.62");
    add(row, date, withNums("drow-time", t.short), tt, meta ? withNums("drow-meta", meta) : h("div", "drow-meta"));
    return row;
  }

  var builders = {

    /* Tonight / next up: the next showing today (not yet ended) in large type; the rest of today
       as a short "also" list under it. Schedule only: never "now playing". */
    tonight: function () {
      var c = cfg.tonight || {}, list = todayShowings(), e = list[0], el = h("div", "slide tonight");
      var ph = photoLayer(c.photo || "theater-lawn.jpg", c.focus, STILL ? null : "left", dwellOf("tonight") + 3);
      var s0 = parseWall(e.start), t = time12(s0), eve = new Date(s0).getUTCHours() >= 17;
      var b = h("div", "body fit-box"), kick = h("div", "t-kick");
      if (isHoliday(e)) kick.appendChild(flakeMark());
      kick.appendChild(h("span", null, (eve ? "Tonight" : "Today") + " on the big screen"));
      var when = h("div", "t-when");
      add(when, h("span", "t-hm num", t.hm), h("span", "t-ap", t.ap));
      var meta = metaOf(e);
      add(b, kick, when, withNums("t-title shrink-big", e.title), meta ? withNums("t-meta", meta) : null,
        h("div", "t-where", (cfg.bigscreen || {}).where || "Outdoor theater, in the courtyard"));
      var rest = list.slice(1, 4);
      if (rest.length) {
        var also = h("div", "t-also");
        also.appendChild(h("div", "t-also-h", eve ? "Also tonight" : "Later today"));
        rest.forEach(function (r) {
          var row = h("div", "t-also-row");
          add(row, withNums("t-also-time", time12(parseWall(r.start)).short), withNums("t-also-title fit1", r.title));
          also.appendChild(row);
        });
        b.appendChild(also);
      }
      add(el, ph.el, h("div", "scrim tonight-l"), h("div", "scrim top"), snowLayer("tonight"), b);
      return waitImg(ph.img).then(function () { return el; });
    },

    /* This week on the big screen: today and the next six days, grouped by day. */
    week: function () {
      var c = cfg.week || {}, list = weekShowings(), now = nowV();
      var fr = scheduleFrame("week", c, c.title || "This week *on the big screen.*", (cfg.bigscreen || {}).where || "Outdoor theater, in the courtyard",
        [rangeText(now, now + 6 * 864e5)]);
      var days = [], byDay = {};
      list.forEach(function (e) { var d = String(e.start).slice(0, 10); if (!byDay[d]) { byDay[d] = []; days.push(d); } byDay[d].push(e); });
      var blocks = [];
      days.forEach(function (d) {
        var v = parseWall(d), dd = new Date(v), first = parseWall(byDay[d][0].start), dl = dayLabel(first);
        var name = dl.now ? dl.text : (dl.text === "Tomorrow" ? "Tomorrow" : DAYS[dd.getUTCDay()]);
        function mkHead() { var hd = h("div", "day-h"); add(hd, h("span", "day-name" + (dl.now ? " now" : ""), name), withNums("day-date", shortDate(v), "span")); return hd; }
        var head = mkHead(); head.__keep = true; blocks.push(head);
        byDay[d].forEach(function (e, j) {
          var row = h("div", "wrow" + (isHoliday(e) ? " holiday" : "") + (j === byDay[d].length - 1 ? " last" : ""));
          add(row, withNums("wrow-time", time12(parseWall(e.start)).short), withNums("wrow-title fit1", e.title));
          row.__head = mkHead;
          blocks.push(row);
        });
      });
      var pages = paginate(fr.el, fr.cols, blocks, 0), p = nextPage("week", pages.length);
      pageCounts.week = pages.length;
      fillPage(fr.cols, blocks, pages[p]);
      pagerText(fr.pager, p, pages.length);
      return waitImg(fr.img).then(function () { return fr.el; });
    },

    /* Christmas movie nights: every upcoming film whose series names Christmas. The kicker names the
       marathon with its own first and last dates from the data, nothing else. */
    christmas: function () {
      var c = cfg.christmas || {}, list = christmasShowings();
      var mar = list.filter(function (e) { return /marathon/i.test(e.series || ""); }), kicker = "On the big screen";
      if (mar.length) {
        var all = events.filter(function (e) { return e.series === mar[0].series && e.start; });
        var lo = all.reduce(function (m, e) { return e.start < m ? e.start : m; }, all[0].start), hi = all.reduce(function (m, e) { return e.start > m ? e.start : m; }, all[0].start);
        kicker = "Christmas week marathon, " + rangeText(parseWall(lo), parseWall(hi));
      }
      var fr = scheduleFrame("christmas", c, c.title || "Christmas *movie nights.*", kicker, [], true);
      var blocks = list.map(function (e) { return datedRow(e, true); });
      var pages = balancedPages(fr, blocks, c.perPage || 8), p = nextPage("christmas", pages.length);
      pageCounts.christmas = pages.length;
      fillPage(fr.cols, blocks, pages[p]);
      pagerText(fr.pager, p, pages.length);
      return waitImg(fr.img).then(function () { return fr.el; });
    },

    /* Game days: upcoming sports, matchup verbatim, series under it. */
    games: function () {
      var c = cfg.games || {}, list = gameShowings();
      var fr = scheduleFrame("games", c, c.title || "Game days *on the big screen.*", (cfg.bigscreen || {}).where || "Outdoor theater, in the courtyard", [], true);
      var blocks = list.map(function (e) { return datedRow(e, true); });
      var pages = balancedPages(fr, blocks, c.perPage || 8), p = nextPage("games", pages.length);
      pageCounts.games = pages.length;
      fillPage(fr.cols, blocks, pages[p]);
      pagerText(fr.pager, p, pages.length);
      return waitImg(fr.img).then(function () { return fr.el; });
    },

    /* More at The Jade: a calm list over a darkened photo, for things with no good photo. */
    more: function () {
      var all = moreItems(), m = all[nextPage("more", all.length)], el = h("div", "slide more");
      var ph = photoLayer(m.photo || "clubhouse-lounge.jpg", m.focus, STILL ? null : (m.drift || "right"), dwellOf("more") + 3);
      var b = h("div", "body fit-box"), list = h("div", "more-list shrink-big");
      m.items.forEach(function (it) { var li = h("div", "more-item"); add(li, h("i", "more-gem"), withNums("more-t", it, "span")); list.appendChild(li); });
      add(b, m.kicker ? h("div", "more-kick", m.kicker) : null, rich("h-display", m.title || "More at *The Jade.*"), list);
      add(el, ph.el, h("div", "scrim more-veil"), h("div", "scrim top"), snowLayer("more"), b);
      return waitImg(ph.img).then(function () { return el; });
    },
    /* Before The Jade: one history label per visit, period prints framed on the navy field.
       No snow over the prints (the chrome garland may stay). Words from lobby.json only. */
    history: function () {
      var all = historyItems(), m = all[nextPage("history", all.length)], H = cfg.history || {};
      var el = h("div", "slide history hist-" + String(m.id || "x").replace(/[^a-z0-9-]/gi, "")), imgs = [];
      var prints = h("div", "prints");
      m.prints.forEach(function (p, i) {
        var pe = printEl(p);
        pe.el.style.zIndex = String(i + 1);
        if (!STILL) pe.el.style.animationDelay = (0.25 + i * 0.35).toFixed(2) + "s";
        prints.appendChild(pe.el); imgs.push(pe.img);
      });
      var cap = null;
      if (m.caption) {
        cap = withNums("hist-cap", m.caption);
        var cb = m.captionBox || {};
        if (cb.left != null) cap.style.left = (+cb.left) + "px";
        if (cb.top != null) cap.style.top = (+cb.top) + "px";
        if (cb.width != null) cap.style.width = (+cb.width) + "px";
      }
      var b = h("div", "body hist-body fit-box");
      add(b, h("div", "hist-kick", H.kicker || "Before The Jade"), rich("h-display hist-h", m.title),
        m.body ? withNums("hist-text shrink-big", m.body) : null);
      add(el, h("div", "hist-field"), prints, cap, b);
      return Promise.all(imgs.map(waitImg)).then(function () { return el; });
    },

    /* Then and now: the hotel before (left) and the same place today (right), one pair per visit */
    thennow: function () {
      var all = thenNowItems(), m = all[nextPage("thennow", all.length)], T = cfg.thennow || {};
      var el = h("div", "slide thennow tn-" + String(m.id || "x").replace(/[^a-z0-9-]/gi, ""));
      function panel(cls, file, focus, label, drift) {
        var p = h("div", "tn-panel " + cls), ph = photoLayer(file, focus, STILL ? null : drift, dwellOf("thennow") + 3);
        add(p, ph.el, h("div", "tn-tag", label));
        return { el: p, img: ph.img };
      }
      var a = panel("tn-then", m.then, m.thenFocus, T.thenLabel || "Then", null);
      var n = panel("tn-now", m.now, m.nowFocus, T.nowLabel || "Now", m.drift || "left");
      var b = h("div", "body tn-body");
      add(b, h("div", "hist-kick", T.kicker || "Then and now"), rich("h-display tn-h fit1", m.title));
      add(el, h("div", "hist-field"), a.el, n.el, b);
      return Promise.all([a.img, n.img].map(waitImg)).then(function () { return el; });
    },

    reel: function (item) {
      var el = h("div", "slide reel" + (item.scrim === "strong" ? " strong" : "")), dur = dwellOf("reel") + (cfg.transitionSeconds || 1.4) * 2;
      var ph = photoLayer(item.photo, item.focus, item.drift || "left", dur);
      reelCaption(el, ph, item);
      festSnowUnder(el, "reel");
      return waitImg(ph.img).then(function () { return el; });
    },

    /* share layout: one photo with the share panel beside it (side) or under it (band) */
    share: function (item, side, panel) {
      var el = h("div", "slide share side-" + (side || "a") + " " + (panel || sharePanelKind())), dur = dwellOf("share") + (cfg.transitionSeconds || 1.4) * 2;
      var ph = photoLayer(item.photo, item.focus, item.drift || "left", dur);
      if (seasonOn()) { var sn = snowLayer("share"); if (sn) ph.el.appendChild(sn); }
      add(el, ph.el);
      if (plain(item.caption || "").trim()) {
        add(el, h("div", "scrim sh-scrim"));
        var cap = h("div", "sh-cap"); cap.appendChild(h("span", "sh-cap-t", plain(item.caption)));
        el.appendChild(cap);
      }
      el.appendChild(sharePanel());
      return waitImg(ph.img).then(function () { return el; });
    },

    /* video slide: the poster photo underneath, the clip on top once it is drawing frames */
    video: function (item) {
      var el = h("div", "slide reel videoslide" + (item.scrim === "strong" ? " strong" : ""));
      var ph = photoLayer(item.poster, item.focus, null);
      reelCaption(el, ph, item);
      festSnowUnder(el, "video");
      el.__video = {
        file: item.file, focus: item.videoFocus || "50% 50%", drift: item.drift || "left", ph: ph, loop: !!HOLD,
        fallbackSeconds: dwellOf("reel"),
        onEnded: function () { if (current && current.el === el && !HOLD) { clearTimeout(timer); advance(); } },
        onFallback: function () {
          if (!current || current.el !== el || HOLD) return;
          // hold the poster for an ordinary photo dwell, counted from when the slide appeared
          var left = dwellOf("reel") * 1000 - (Date.now() - lastAdvance);
          clearTimeout(timer); timer = setTimeout(advance, Math.max(1500, left - 1200));
        }
      };
      return waitImg(ph.img).then(function () { return el; });
    },

    greeting: function () {
      if (festOn()) return festGreeting();
      var s = cfg.season || {}, g = s.greeting || {}, el = h("div", "slide greeting");
      var ph = photoLayer(g.photo || "cabanas-firepits.jpg", g.focus, STILL ? null : "left", dwellOf("greeting") + 3);
      var b = h("div", "body");
      add(b, h("div", "rule"), rich("h-display", g.headline || "Happy holidays *from The Jade.*"),
        g.line ? h("div", "line", g.line) : null);
      // one dated moment from the calendar (e.g. the holiday party), only while it is still ahead
      var feat = (s.feature || "").toLowerCase(), ev = feat ? upcoming(["community", "movie", "sports"]).filter(function (e) { return String(e.title).toLowerCase() === feat; })[0] : null;
      if (ev) {
        var st = parseWall(ev.start), d = new Date(st), dl = dayLabel(st), t = time12(st);
        var when = dl.now || dl.text === "Tomorrow" ? dl.text : DAYS[d.getUTCDay()] + ", " + MONTHS[d.getUTCMonth()] + " " + d.getUTCDate();
        var f = h("div", "feature"), where = ev.place ? " in the " + ev.place.replace(/^the\s+/i, "") : "";
        add(f, withNums("feature-when" + (dl.now ? " now" : ""), when + ", " + t.short), h("div", "feature-title", ev.title), where ? withNums("feature-where", where.replace(/^ in the /, "")) : null);
        b.appendChild(f);
      }
      add(el, ph.el, h("div", "panel"), snowLayer("greeting"), h("div", "scrim top"), b);
      return waitImg(ph.img).then(function () { return el; });
    },

    social: function () {
      var sd = socialData(), el = h("div", "slide social" + (sd.posts.length ? " has-posts n" + sd.posts.length : " follow"));
      var photo = sd.photo || "pickleball.jpg";
      var ph = photoLayer(photo, sd.focus, STILL ? null : "right", dwellOf("social") + 3);
      var imgs = [ph.img];
      var qr = h("div", "qr"), qi = h("img"); qi.alt = ""; qi.src = BASE + sd.qr; qr.appendChild(qi); imgs.push(qi);
      var also = (sd.also || []).filter(function (a) { return a && (a.handle || a.label); });
      if (!sd.posts.length) {
        // day one: "Follow along" — handle, QR, a real property photo
        var b = h("div", "body");
        var who = h("div", "who");
        add(who, h("div", "handle fit1", sd.handle), h("div", "scan", sd.scanLine || "Scan to follow us on Instagram"),
          also.length ? h("div", "also", "Also on " + also.map(function (a) { return platformName(a.platform) + " as " + (a.handle || a.label); }).join(" and ") + ".") : null);
        var row = h("div", "qr-row"); add(row, qr, who);
        add(b, h("div", "rule"), rich("h-display", sd.headline || "Follow along *on Instagram.*"),
          sd.line ? h("div", "line", sd.line) : null, row);
        add(el, ph.el, h("div", "panel"), snowLayer("social"), h("div", "scrim top"), b);
      } else {
        // posts (v4): a phone on screen, its feed step-scrolling through the real posts like a thumb
        // flick. Three post nodes at most, moved with transform only and recycled. Generic phone
        // drawing, no app chrome, no counts, no dates.
        var lb = h("div", "body ig-left");
        var scanRow = h("div", "qr-row"), who2 = h("div", "who");
        // v5: the phone is the hero, so the left column is narrower; "Also on" runs under the QR row
        add(who2, h("div", "scan", sd.scanLine || "Scan to follow us on Instagram"));
        add(scanRow, qr, who2);
        add(lb, h("div", "rule"), rich("h-display", sd.headline || "Follow along *on Instagram.*"), h("div", "handle fit1", sd.handle), scanRow,
          also.length ? h("div", "also", "Also on " + also.map(function (a) { return platformName(a.platform) + " as " + (a.handle || a.label); }).join(" and ") + ".") : null);
        var phone = h("div", "phone"), scr = h("div", "phone-screen"), feed = h("div", "feed");
        add(phone, scr); scr.appendChild(feed);
        var posts = sd.posts, n = posts.length, start = IG_QA >= 0 ? IG_QA % n : igNext % n, nodes = [];
        igNext = start + 1;
        var handle = String(sd.handle || "").replace(/^@/, "");
        for (var k = 0; k < Math.min(3, n === 1 ? 1 : 3); k++) {
          var node = igNode(handle, imgs, k < 2);
          igSet(node, posts[(start + k) % n]);
          node.__y = k * IG_POST_H; node.style.transform = "translate3d(0," + node.__y + "px,0)";
          if (!k) node.className += " first";
          feed.appendChild(node); nodes.push(node);
        }
        // warm the cache for the rest of the feed (small images) so a recycled post never pops in
        posts.forEach(function (pp) { var w = new Image(); w.src = BASE + pp.image; });
        add(el, h("div", "panel ig-panel"), ph.el, h("div", "ig-veil"), snowLayer("social"), h("div", "scrim top"), lb, phone);
        el.className += " ig";
        el.__onShow = function () { igRun(el, nodes, posts, start); };
      }
      return Promise.all(imgs.map(waitImg)).then(function () { return el; });
    },

    offer: function () {
      var o = cfg.offer, el = h("div", "slide offer");
      var clip = o.video && o.video.file && videoOn() ? o.video : null;
      // with a clip, the poster waits still underneath; it only moves if the clip falls back
      var ph = photoLayer(o.photo || "cabana-courtyard.jpg", o.focus, (STILL || clip) ? null : "up", dwellOf("offer") + 3);
      if (clip) {
        el.className += " with-clip";
        el.__video = { file: clip.file, focus: clip.focus || "50% 50%", drift: "up", ph: ph, loop: clip.loop !== false, fallbackSeconds: dwellOf("offer") };
      }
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
      var ss = seasonOn() ? (cfg.season || {}) : {}, list = upcoming(["movie", "sports"]).slice(0, c.max || 6);
      var seasonal = ss.bigscreenTitle && ss.series && list.some(function (e) { return e.series === ss.series; });
      var fest = festOn(), hs = fest ? holidaySeries() : [];
      if (seasonal) el.className += " seasonal";
      add(b, rich("h-display fit1", seasonal ? ss.bigscreenTitle : (c.title || "On the big screen")), h("div", "sub fit1", c.where || ""), rows);
      list.forEach(function (e) {
        var s = parseWall(e.start), dl = dayLabel(s), t = time12(s);
        var row = h("div", "row" + (seasonal && e.series === ss.series ? " in-series" : "") + (fest && hs.indexOf(e.series) >= 0 ? " holiday" : "")), when = h("div", "when"), what = h("div", "what");
        if (fest && hs.indexOf(e.series) >= 0) { var mk = h("span", "mark hit"); mk.innerHTML = FLAKE; row.appendChild(mk); }
        add(when, withNums("when-day" + (dl.now ? " now" : ""), dl.text), h("div", "when-time num", t.short));
        var meta = e.kind === "movie"
          ? [e.year, e.rating ? (e.rating === "NR" ? "Not rated" : "Rated " + e.rating) : ""].filter(Boolean).join(", ")
          : (e.series || "");
        add(what, h("div", "what-title fit1", e.title), meta ? withNums("what-meta fit1", meta) : null);
        add(row, when, what);
        rows.appendChild(row);
      });
      add(el, ph.el, (seasonal || fest) ? snowLayer("bigscreen") : null, h("div", "scrim top"), b);
      return waitImg(ph.img).then(function () { return el; });
    },

    community: function () {
      var c = cfg.community || {}, el = h("div", "slide community");
      var ph = photoLayer(c.photo || "lounge-seating.jpg", c.focus, STILL ? null : "left", dwellOf("community") + 3);
      var evs = h("div", "events trim-x"), cs = seasonOn() ? (cfg.season || {}) : {};
      var feat = String(cs.feature || "").toLowerCase();
      upcoming(["community"]).slice(0, c.max || 4).forEach(function (e) {
        var s = parseWall(e.start), d = new Date(s), dl = dayLabel(s), t = time12(s);
        var ev = h("div", "ev" + (feat && String(e.title).toLowerCase() === feat ? " featured" : "")), date = h("div", "ev-date");
        var mo = h("div", "ev-month");
        add(mo, h("div", null, MONTHS[d.getUTCMonth()]), h("div", "ev-wd" + (dl.now ? " now" : ""), dl.now || dl.text === "Tomorrow" ? dl.text : DAYS[d.getUTCDay()]));
        add(date, h("div", "ev-day num", String(d.getUTCDate())), mo);
        var where = e.place ? " in the " + e.place.replace(/^the\s+/i, "") : "";
        add(ev, date, h("div", "ev-title", e.title), withNums("ev-meta", t.short + where));
        if (festOn() && feat && String(e.title).toLowerCase() === feat) {
          var dl2 = daysTo(e.start);
          if (dl2 >= 2) ev.appendChild(withNums("ev-count", dl2 + " days to go"));
        }
        evs.appendChild(ev);
      });
      if (cs.communityTitle) el.className += " seasonal";
      add(el, ph.el, h("div", "scrim cap-bl"), h("div", "scrim top"), snowLayer("community"), rich("h-display fit1", cs.communityTitle || c.title || "Happening at The Jade"), evs);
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
      add(el, ph.el, h("div", "scrim wx"), h("div", "scrim wxb"), festOn() ? snowLayer("weather") : null, nowBox, hrs, days);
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
      add(el, ph.el, h("div", "scrim cap-bl"), h("div", "scrim top"), festOn() ? snowLayer("visit") : null, b);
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
    list = el.querySelectorAll(".share-panel");
    for (i = 0; i < list.length; i++) fitPanel(list[i]);
    list = el.querySelectorAll(".fit1");
    for (i = 0; i < list.length; i++) fitOne(list[i]);
    list = el.querySelectorAll(".trim");
    for (i = 0; i < list.length; i++) {
      var t = list[i];
      while (t.scrollHeight > t.clientHeight + 1 && t.children.length > 1) t.removeChild(t.lastChild);
      while (t.children.length > 1 && t.lastChild.__keep) t.removeChild(t.lastChild);   // no header left without its rows
    }
    list = el.querySelectorAll(".trim-x");
    for (i = 0; i < list.length; i++) {
      var r = list[i];
      while (r.children.length > 1 && (overflows(r) || anyOver(r))) r.removeChild(r.lastChild);
    }
    list = el.querySelectorAll(".clamp");     // at most --lines lines: drop words, end with an ellipsis
    for (i = 0; i < list.length; i++) clampEl(list[i]);
    // .shrink-big: a large element steps down 4px at a time while its .fit-box ancestor overflows
    list = el.querySelectorAll(".shrink-big");
    for (i = 0; i < list.length; i++) {
      var sb = list[i], box = sb.closest(".fit-box") || sb.parentNode, f0 = parseFloat(getComputedStyle(sb).fontSize), floor = f0 * 0.62, m = 0;
      while (box.scrollHeight > box.clientHeight + 1 && f0 > floor && m++ < 30) { f0 -= 4; sb.style.fontSize = f0 + "px"; }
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
    var floor = Math.max(26, Math.round(base * (+e.getAttribute("data-floor") || 0.72))), fs = base, n = 0;
    while (e.scrollWidth > e.clientWidth + 1 && fs > floor && n++ < 60) { fs -= 2; e.style.fontSize = fs + "px"; }
    if (e.scrollWidth > e.clientWidth + 1) e.style.whiteSpace = "normal";
  }

  /* ---- sequence ------------------------------------------------------ */
  function seqList() {
    var s = (cfg.sequence || {})[invMode || MODE] || (cfg.sequence || {}).lobby;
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
  function videoItems() {
    if (!videoOn()) return [];
    return ((cfg.video || {}).slides || []).filter(function (v) { return v && v.file && v.poster && v.enabled !== false; });
  }
  function nextVideo() {
    var items = videoItems(); if (!items.length) return null;
    var p = reelPtr["video"] || 0; reelPtr["video"] = p + 1;
    return items[p % items.length];
  }
  function shareSide(n) {
    if (Q.side === "a" || Q.side === "b") return Q.side;      // QA / preview override
    var k = shareStep(n);                                      // mix: the side changes every second step
    return (sharePanelMode() === "mix" ? Math.floor(k / 2) : k) % 2 ? "b" : "a";
  }
  function nextShare() {
    var items = shareItems(); if (!items.length) return null;
    var p = reelPtr["share"] || 0, it = items[p % items.length]; reelPtr["share"] = p + 1;
    return { kind: "share", item: it, id: "share-" + it.id, side: shareSide(p), panel: sharePanelKind(p) };
  }
  function specFor(id) {
    if (shareOn()) {          // the share layout shows only its own photos (and the rest screen)
      var sm = /^share-(.+)$/.exec(id), items = shareItems();
      for (var si = 0; sm && si < items.length; si++) if (items[si].id === sm[1]) return { kind: "share", item: items[si], id: id, side: shareSide(si), panel: sharePanelKind(si) };
      return null;
    }
    var m = /^reel-(.+)$/.exec(id);
    if (m) { var it = (cfg.reel || []).filter(function (r) { return r.id === m[1]; })[0]; return it ? { kind: "reel", item: it, id: id } : null; }
    m = /^video-(.+)$/.exec(id);
    if (m) { var vi = videoItems().filter(function (r) { return r.id === m[1]; })[0]; return vi ? { kind: "video", item: vi, id: id } : null; }
    if (builders[id] && id !== "reel" && id !== "video") return available(id) ? { kind: id, id: id } : null;
    return null;
  }
  function nextSpec() {
    if (HOLD) {
      var held = specFor(HOLD);
      body.setAttribute("data-held-available", held ? "1" : "0");
      if (held) return held;
      // held slide is not available (expired offer, no events, no weather): show what the loop would
    }
    if (shareOn()) return nextShare();
    var s = seqList();
    for (var tries = 0; tries < s.length * 2; tries++) {
      var entry = String(s[seqIdx % s.length]); seqIdx++;
      var parts = entry.split(":"), kind = parts[0];
      if (kind === "reel") { var it = nextReel(parts[1]); if (it) return { kind: "reel", item: it, id: "reel-" + it.id }; continue; }
      if (kind === "video") { var vi = nextVideo(); if (vi) return { kind: "video", item: vi, id: "video-" + vi.id }; continue; }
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
    try { p = builders[spec.kind](spec.item, spec.side, spec.panel); } catch (e) { p = Promise.reject(e); }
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
    applySeason();
    applyLayout();
    el.setAttribute("data-slide", spec.id);
    if (prev) VideoCtl.stopFor(prev.el);       // its poster shows through the cross-fade; one <video> at a time
    slidesEl.appendChild(el);
    if (spec.kind === "share") renderShare();   // the code may have arrived while this slide was being built
    try { settle(el); } catch (e) {}
    // force style flush so the fade runs
    void el.offsetWidth;
    el.className += " on";
    current = { el: el, spec: spec };
    body.setAttribute("data-slide", spec.id);
    toggleClass("bare-slide", /(^|\s)bare(\s|$)/.test(el.className));
    lastAdvance = Date.now(); forcedAdvances = 0;
    var x = ((cfg.transitionSeconds || 1.4) * 1000) + 200;
    if (prev) setTimeout(function () { if (prev.el.parentNode) prev.el.parentNode.removeChild(prev.el); }, STILL ? 0 : x);
    // keep at most two slides in the DOM
    while (slidesEl.children.length > 2) slidesEl.removeChild(slidesEl.firstChild);
    if (el.__video && !(PREVIEW && STILL)) { try { VideoCtl.start(el, el.__video); } catch (e2) { body.setAttribute("data-video", "fallback"); } }
    if (el.__onShow) { try { el.__onShow(); } catch (e3) {} }
    if (HOLD) return;
    var dwell = dwellOf(spec.kind, spec.item) * 1000;
    timer = setTimeout(advance, Math.max(1500, dwell - 1200)); // build the next one (photo preload) just before the cut
  }

  /* ======================================================================
     Inventory (v6, 2026-12-10): what the loop plays at a given moment, for the
     preview page (lobby-preview.html). Read-only: it simulates one full pass of
     the sequence from the top with its own pointers, using the same rules the
     loop uses (seqList, available, nextReel's order, one item or page per visit).
     window.__lobbyInventory(at, room) on the TV page; window.__lobbyLib in
     library mode. `at` = "YYYY-MM-DDTHH:MM" venue time (empty = now).
     ==================================================================== */
  var GROUP_OF = { greeting: "Greeting", reel: "Photos", tonight: "Events", week: "Events", christmas: "Events", games: "Events",
    bigscreen: "Events", community: "Events", more: "Amenity lists", history: "History", thennow: "History", social: "Instagram",
    video: "Video", offer: "Offer", weather: "Weather", visit: "Visit", rest: "Overnight screen", share: "Photos" };
  var PAGED = { week: 1, christmas: 1, games: 1 };          // page count known only by laying the slide out
  var LISTED = { more: moreItems, history: historyItems, thennow: thenNowItems };   // one entry per visit
  function bare(t) { return plain(t).replace(/[\s.]+$/, ""); }
  function labelOf(kind, item, visit) {
    var c = cfg || {}, ss = seasonOn() ? (c.season || {}) : {};
    switch (kind) {
      case "reel": return item ? "Photo: " + bare(item.label || item.id) : "Photos";
      case "share": return item ? "Share your screen + photo: " + bare(item.caption || item.id) : "Share your screen";
      case "video": return !item ? "Videos" : "Video: " + (String(item.file || "").replace(/^.*\//, "").replace(/\.[A-Za-z0-9]+$/, "").replace(/[-_]+/g, " ") || item.id);
      case "tonight": { var e = todayShowings()[0]; return (e && new Date(parseWall(e.start)).getUTCHours() < 17 ? "Today" : "Tonight") + " on the big screen"; }
      case "week": return bare((c.week || {}).title || "This week on the big screen");
      case "christmas": return bare((c.christmas || {}).title || "Christmas movie nights");
      case "games": return bare((c.games || {}).title || "Game days on the big screen");
      case "bigscreen": return bare((ss.bigscreenTitle && ss.series && upcoming(["movie", "sports"]).slice(0, (c.bigscreen || {}).max || 6).some(function (x) { return x.series === ss.series; })) ? ss.bigscreenTitle : ((c.bigscreen || {}).title || "On the big screen"));
      case "community": return bare(ss.communityTitle || (c.community || {}).title || "Happening at The Jade");
      case "more": return "More at The Jade: " + bare(item && (item.kicker || item.title) || "");
      case "history": return "Before The Jade: " + bare(item && item.title || "");
      case "thennow": return "Then and now: " + bare(item && item.title || "");
      case "offer": return "Offer: " + bare((c.offer || {}).headline || "");
      case "greeting": return nyWindow() && (visit || 0) % 2 === 0 ? "New Year greeting" : "Holiday greeting";
      case "social": return "Instagram";
      case "weather": return "Weather";
      case "visit": return "Visit: " + bare((c.visit || {}).headline || "");
      case "rest": return "Overnight screen";
    }
    return kind;
  }
  function hiddenReason(kind) {
    var c = cfg || {}, s = c.season || {}, o = c.offer || {}, d = dateStr(nowV());
    switch (kind) {
      case "offer":
        if (!c.offer || o.enabled === false) return "the offer is switched off";
        if (!o.headline || !o.sentence || /^(PLACEHOLDER|PENDING)/.test(o.headline)) return "no offer wording yet";
        return "the offer ended on " + o.endsOn;
      case "tonight": return "nothing left on the big screen today";
      case "week": return "nothing on the big screen in the next seven days";
      case "christmas": return "no Christmas films ahead";
      case "games": return "no games ahead";
      case "bigscreen": return "nothing ahead on the big screen";
      case "community": return "no resident events ahead";
      case "weather": return c.weather && c.weather.enabled === false ? "weather is switched off" : "no current forecast (it could not be loaded)";
      case "greeting":
        if (!c.season || s.enabled === false || !s.greeting) return "the holiday layer is switched off";
        return s.startsOn && d < s.startsOn ? "the holiday season starts on " + s.startsOn : "the holiday season ended on " + s.endsOn;
      case "video": return videoOn() ? "no video slides" : "videos are switched off";
      case "social": return "no Instagram details";
      case "visit": return "no visit details";
      case "reel": return "no photos";
    }
    return "nothing to show";
  }
  function inventory(at, room) {
    if (!cfg) return null;
    var keepAt = invAt, keepMode = invMode;
    invAt = at && !isNaN(parseWall(at)) ? parseWall(at) : venueMsOf(Date.now());
    invMode = /^(conference|coworking|leasing)$/.test(room || "") ? room : "lobby";
    try {
      if (shareOn()) {          // share layout: its photos in order, each with the share panel; then the rest screen
        var sl = shareItems().map(function (it, i) {
          return { kind: "share", slide: "share-" + it.id, page: 0, paged: false, visit: 0, group: GROUP_OF.share, inSeq: true,
                   label: labelOf("share", it, 0), note: "panel " + (shareSide(i) === "a" ? (sharePanelKind(i) === "band" ? "below" : "right") : (sharePanelKind(i) === "band" ? "above" : "left")) };
        });
        return {
          at: dateStr(invAt) + "T" + hmStr(invAt), mode: invMode, layout: "share", resting: !hoursOpen(),
          hours: { on: (cfg.hours || {}).on || "06:00", off: (cfg.hours || {}).off || "22:00" },
          season: seasonOn(), style: seasonOn() ? seasonStyle() : "", sequence: sl.map(function (x) { return x.slide; }),
          loop: sl, hidden: [], all: sl.concat([{ kind: "rest", slide: "rest", page: 0, paged: false, visit: 0, group: GROUP_OF.rest, inSeq: true,
            label: labelOf("rest"), note: "Off hours: " + (((cfg.hours || {}).off) || "22:00") + " to " + (((cfg.hours || {}).on) || "06:00") + "; the share code stays on" }]),
          measure: []
        };
      }
      var seq = seqList(), inSeq = {}, loop = [], hidden = [], hiddenSeen = {}, all = [];
      seq.forEach(function (en) { inSeq[String(en).split(":")[0]] = 1; });
      var ptr = {}, visits = {}, prev = null;
      var entry = function (kind, slide, extra) {
        var o = { kind: kind, slide: slide, page: 0, paged: false, visit: 0, group: GROUP_OF[kind] || kind, inSeq: !!inSeq[kind] };
        for (var k in extra) o[k] = extra[k];
        if (!o.label) o.label = labelOf(kind, o.item, o.visit);
        delete o.item;
        return o;
      };
      var hide = function (kind, en) {
        if (hiddenSeen[kind]) return; hiddenSeen[kind] = 1;
        hidden.push({ entry: String(en), kind: kind, label: labelOf(kind, null, 0).replace(/:\s*$/, ""), reason: hiddenReason(kind) });
      };
      seq.forEach(function (en) {
        var parts = String(en).split(":"), kind = parts[0], items, p, it, v;
        if (kind === "reel") {
          items = (cfg.reel || []).filter(function (r) { return !parts[1] || (r.tags || []).indexOf(parts[1]) >= 0; });
          if (!items.length) items = cfg.reel || [];
          if (!items.length) return hide("reel", en);
          var key = parts[1] || "*"; p = ptr[key] || 0; it = items[p % items.length]; ptr[key] = p + 1;
          if (prev === it && items.length > 1) { it = items[(p + 1) % items.length]; ptr[key] = p + 2; }
          prev = it;
          loop.push(entry("reel", "reel-" + it.id, { item: it, note: bare(it.line || "") }));
          return;
        }
        if (kind === "video") {
          items = videoItems();
          if (!items.length) { prev = null; return hide("video", en); }
          p = ptr.video || 0; ptr.video = p + 1; it = items[p % items.length]; prev = it;
          loop.push(entry("video", "video-" + it.id, { item: it, note: bare(it.line || "") }));
          return;
        }
        prev = null;
        if (!builders[kind] || kind === "reel" || kind === "video") return;
        if (!available(kind)) return hide(kind, en);
        v = visits[kind] || 0; visits[kind] = v + 1;
        if (LISTED[kind]) {
          items = LISTED[kind]();
          loop.push(entry(kind, kind, { item: items[v % items.length], page: v % items.length + 1, visit: v }));
        } else {
          loop.push(entry(kind, kind, { visit: v, paged: !!PAGED[kind] }));
        }
      });
      // every slide that exists now, in or out of this screen's sequence
      if (available("greeting")) all.push(entry("greeting", "greeting", {}));
      (cfg.reel || []).forEach(function (r) { all.push(entry("reel", "reel-" + r.id, { item: r, note: bare(r.line || "") })); });
      ["tonight", "week", "christmas", "games", "bigscreen", "community"].forEach(function (k) {
        if (available(k)) all.push(entry(k, k, { paged: !!PAGED[k] }));
      });
      ["more", "history", "thennow"].forEach(function (k) {
        if (!available(k)) return;
        LISTED[k]().forEach(function (m, i) { all.push(entry(k, k, { item: m, page: i + 1 })); });
      });
      if (available("social")) all.push(entry("social", "social", {}));
      videoItems().forEach(function (vi) { all.push(entry("video", "video-" + vi.id, { item: vi, note: bare(vi.line || "") })); });
      ["offer", "weather", "visit"].forEach(function (k) { if (available(k)) all.push(entry(k, k, {})); });
      all.push(entry("rest", "rest", { note: "Off hours: " + (((cfg.hours || {}).off) || "22:00") + " to " + (((cfg.hours || {}).on) || "06:00") }));
      var measure = [];
      all.forEach(function (x) { if (x.paged && measure.indexOf(x.slide) < 0) measure.push(x.slide); });
      return {
        at: dateStr(invAt) + "T" + hmStr(invAt), mode: invMode, layout: "loop", resting: !hoursOpen(),
        hours: { on: (cfg.hours || {}).on || "06:00", off: (cfg.hours || {}).off || "22:00" },
        season: seasonOn(), style: seasonOn() ? seasonStyle() : "", sequence: seq.slice(),
        loop: loop, hidden: hidden, all: all, measure: measure
      };
    } finally { invAt = keepAt; invMode = keepMode; }
  }
  window.__lobbyInventory = inventory;
  if (LIB) {
    window.__lobbyLib = {
      inventory: inventory,
      ready: refreshData(true).then(function () { if (!cfg) throw new Error("no lobby.json"); return loadWeather(); }),
      refresh: function () { return refreshData().then(loadWeather); }
    };
    return;      // library mode: nothing below runs (no loop, no timers, no boot)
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
        applyLayout();
        Cast.init();
        checkHours();
        if (!resting) advance();
        body.setAttribute("data-booted", "1");
      });
    });
  }
  boot();

  // QA hook: lets the headless checker know when a held slide has settled.
  window.__lobby = { nowV: nowV, current: function () { return current && current.spec && current.spec.id; }, mode: MODE,
                     pages: function () { return pageCounts; },
                     season: function () { return !!(cfg && seasonOn()); }, style: function () { return cfg && seasonOn() ? seasonStyle() : ""; }, video: function () { return VideoCtl.state(); } };
})();
