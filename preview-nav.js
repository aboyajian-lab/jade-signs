/* preview-nav.js: the one SCREEN switcher shared by the preview pages
   (preview.html = courtyard TV, street-preview.html = street sign, lobby-preview.html = lobby + rooms).
   View-only: it only moves between preview pages.

   Usage: <div id="screennav" data-current="courtyard|street|lobby"></div> and right after it
   <script src="preview-nav.js"></script>: the row is drawn at once (so nothing below jumps when the
   page loads). "lobby" picks Lobby or a room from ?room=. Later, the page may call
     JadePreviewNav.configure({ at: function () { return "YYYY-MM-DDTHH:MM" or null },  // carried as ?at=
                                onRoom: function (room) { ... } });                        // switch lobby/rooms in place
   JadePreviewNav.set(current) marks another button (after an in-place switch). */
(function () {
  "use strict";
  var SCREENS = [
    { id: "courtyard", label: "Courtyard TV", href: "preview.html" },
    { id: "street", label: "Street sign", href: "street-preview.html" },
    { id: "", label: "Lobby", href: "lobby-preview.html", room: true },
    { id: "conference", label: "Conference room", href: "lobby-preview.html?room=conference", room: true },
    { id: "coworking", label: "Coworking", href: "lobby-preview.html?room=coworking", room: true },
    { id: "leasing", label: "Leasing office", href: "lobby-preview.html?room=leasing", room: true }
  ];
  var CSS =
    ".snav{display:flex;gap:10px 12px;flex-wrap:wrap;align-items:center;margin:0 0 14px}" +
    ".snav .lbl{font-size:10.5px;letter-spacing:.22em;color:#93A2A8;font-weight:700}" +
    ".snav .row{display:grid;grid-template-columns:repeat(6,auto);gap:1px;background:rgba(238,235,233,.14);" +
      "border:1px solid rgba(238,235,233,.14);border-radius:10px;overflow:hidden}" +
    ".snav a{display:flex;align-items:center;justify-content:center;text-align:center;min-height:44px;padding:8px 14px;" +
      "background:#060809;color:#93A2A8;font:600 13px/1.25 'Segoe UI',Verdana,Arial,Helvetica,sans-serif;text-decoration:none;" +
      "-webkit-tap-highlight-color:transparent}" +
    ".snav a:hover{color:#EEEBE9}" +
    ".snav a.active{background:#0d2427;color:#5CE1E6}" +
    ".snav a:focus-visible{outline:2px solid #5CE1E6;outline-offset:-2px}" +
    "@media (max-width:720px){.snav .row{grid-template-columns:repeat(3,1fr);width:100%}.snav a{padding:8px 6px}}";

  var el = null, cur = null, opts = {};
  var QS = new URLSearchParams(location.search);

  function carry(href, s) {
    var u = new URL(href, location.href), p = u.searchParams;
    var at = opts.at ? opts.at() : null;
    if (at && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(at)) p.set("at", at);
    // testing options travel with you
    ["thumbs", "mock"].forEach(function (k) { if (QS.get(k)) p.set(k, QS.get(k)); });
    return u.pathname.split("/").pop() + (p.toString() ? "?" + p.toString() : "");
  }
  function draw() {
    el.innerHTML = '<span class="lbl">SCREEN</span><nav class="row" aria-label="Screen"></nav>';
    var row = el.querySelector(".row");
    SCREENS.forEach(function (s) {
      var a = document.createElement("a");
      a.textContent = s.label; a.href = s.href;
      a.setAttribute("data-screen", s.id === "" ? "lobby" : s.id);
      if (s.id === cur) { a.className = "active"; a.setAttribute("aria-current", "page"); }
      a.addEventListener("click", function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) { a.href = carry(s.href, s); return; }
        if (s.room && opts.onRoom) { e.preventDefault(); if (s.id !== cur) opts.onRoom(s.id); return; }
        e.preventDefault();
        location.href = carry(s.href, s);
      });
      // long-press / right-click "open in new tab" gets the same address
      a.addEventListener("pointerdown", function () { a.href = carry(s.href, s); });
      row.appendChild(a);
    });
  }
  function mount(target, o) {
    opts = o || {}; el = target; cur = opts.current == null ? null : opts.current;
    if (!document.getElementById("snav-css")) {
      var st = document.createElement("style"); st.id = "snav-css"; st.textContent = CSS; document.head.appendChild(st);
    }
    el.className = (el.className ? el.className + " " : "") + "snav";
    draw();
  }
  function set(id) {
    cur = id;
    if (!el) return;
    [].forEach.call(el.querySelectorAll("a"), function (a) {
      var on = a.getAttribute("data-screen") === (id === "" ? "lobby" : id);
      a.className = on ? "active" : "";
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
  }
  function configure(o) { for (var k in o) opts[k] = o[k]; }
  // draw at once when the row's element is already in the page
  var auto = document.getElementById("screennav");
  if (auto && auto.getAttribute("data-current")) {
    var c = auto.getAttribute("data-current");
    if (c === "lobby") { var r = QS.get("room") || ""; c = /^(conference|coworking|leasing)$/.test(r) ? r : ""; }
    mount(auto, { current: c });
  }
  window.JadePreviewNav = { mount: mount, configure: configure, set: set, screens: SCREENS, href: function (id) {
    var s = SCREENS.filter(function (x) { return x.id === id; })[0]; return s ? carry(s.href, s) : null; } };
})();
