// Builds the December 2026 Jade courtyard signs as HTML, then renders exact-pixel PNGs.
// node make_signs.js [--only substr] [--html-only]
const fs = require('fs'), path = require('path');
const D = require('./data.js');
const ROOT = __dirname, F = 'file://' + ROOT + '/node_modules/@fontsource';
const ART = 'file://' + ROOT + '/art/', LOGO = 'file://' + ROOT + '/logos/';
const OUT = path.join(ROOT, 'out'), HTML = path.join(ROOT, 'html');
['main_signs', 'side_banners', 'general_mains', 'general_banners'].forEach(d => fs.mkdirSync(path.join(OUT, d), { recursive: true }));
fs.mkdirSync(HTML, { recursive: true });

const slug = t => t.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const DAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
function dt(iso) { const [y, m, d] = iso.split('-').map(Number); const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); return { y, m, d, wd: DAYS[w], mon: MONTHS[m - 1] }; }
function ord(n) { const s = (n % 100 >= 11 && n % 100 <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'); return s; }
const sup = (n, up) => `${n}<sup class="o${up ? ' up' : ''}">${up ? ord(n).toUpperCase() : ord(n)}</sup>`;
const timeHTML = t => t; // "7:00 PM"

// deterministic snow
function snow(n, x0, x1, y0, y1, seed, op = [0.12, 0.5], sz = [2, 6]) {
  let s = seed; const r = () => (s = (s * 9301 + 49297) % 233280) / 233280; let h = '';
  for (let i = 0; i < n; i++) {
    const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0), z = sz[0] + r() * (sz[1] - sz[0]), o = op[0] + r() * (op[1] - op[0]);
    h += `<i class="sn" style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px;width:${z.toFixed(1)}px;height:${z.toFixed(1)}px;opacity:${o.toFixed(2)}"></i>`;
  }
  return h;
}
const seedOf = s => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 100000, 7);

function page(w, h, body, extraCss = '') {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Mont;src:url(${F}/montserrat/files/montserrat-latin-500-normal.woff2);font-weight:500}
@font-face{font-family:Mont;src:url(${F}/montserrat/files/montserrat-latin-600-normal.woff2);font-weight:600}
@font-face{font-family:Mont;src:url(${F}/montserrat/files/montserrat-latin-700-normal.woff2);font-weight:700}
@font-face{font-family:Mont;src:url(${F}/montserrat/files/montserrat-latin-800-normal.woff2);font-weight:800}
@font-face{font-family:Mont;src:url(${F}/montserrat/files/montserrat-latin-900-normal.woff2);font-weight:900}
@font-face{font-family:Cinzel;src:url(${F}/cinzel/files/cinzel-latin-700-normal.woff2);font-weight:700}
@font-face{font-family:Cinzel;src:url(${F}/cinzel/files/cinzel-latin-800-normal.woff2);font-weight:800}
@font-face{font-family:Cinzel;src:url(${F}/cinzel/files/cinzel-latin-900-normal.woff2);font-weight:900}
*{box-sizing:border-box}
html,body{margin:0;background:#000}
.c{position:relative;width:${w}px;height:${h}px;overflow:hidden;font-family:Mont,sans-serif;color:#fff}
.abs{position:absolute}
.gold{background:linear-gradient(180deg,#fff5d6 0%,#fbdc86 40%,#eeb04a 78%,#d98f2b 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
.dsh{filter:drop-shadow(0 4px 12px rgba(0,0,0,.75))}
.ts{text-shadow:0 3px 14px rgba(0,0,0,.7),0 1px 3px rgba(0,0,0,.6)}
sup.o{font-size:.48em;vertical-align:.78em;margin-left:.03em;letter-spacing:0;line-height:0}
sup.o.up{font-size:.45em;vertical-align:.85em}
.sn{position:absolute;border-radius:50%;background:#fff;filter:blur(.4px)}
.k{font-weight:700;letter-spacing:.14em;text-transform:uppercase}
.red{color:#ff4258}.teal{color:#62dbcf}.gf{color:#f6c453}
.pill{display:inline-block;border:2px solid rgba(255,255,255,.85);border-radius:999px;padding:.12em .7em .14em;margin-left:.6em;line-height:1}
.fitw{white-space:nowrap;display:inline-block}
.lg{filter:drop-shadow(0 0 1.2px rgba(255,255,255,.75)) drop-shadow(0 0 18px rgba(255,255,255,.22)) drop-shadow(0 10px 22px rgba(0,0,0,.55))}
${extraCss}
</style></head><body><div class="c" id="c">${body}</div>
<script>
function fit(){
  document.querySelectorAll('[data-fitw]').forEach(el=>{const max=+el.dataset.fitw;let fs=parseFloat(getComputedStyle(el).fontSize),g=0;while(el.getBoundingClientRect().width>max+0.5&&fs>8&&g++<400){fs-=1;el.style.fontSize=fs+'px';}});
  document.querySelectorAll('[data-fith]').forEach(el=>{const max=+el.dataset.fith;let fs=parseFloat(getComputedStyle(el).fontSize),g=0;while((el.getBoundingClientRect().height>max+0.5||el.scrollWidth>el.clientWidth+1)&&fs>8&&g++<400){fs-=1;el.style.fontSize=fs+'px';}});
}
function qa(){const W=${w},H=${h},bad=[];document.querySelectorAll('.t').forEach(el=>{const r=el.getBoundingClientRect();if(r.width===0)return;if(r.left<0||r.top<0||r.right>W||r.bottom>H)bad.push((el.dataset.n||el.textContent.slice(0,40))+' out-of-canvas '+[r.left,r.top,r.right,r.bottom].map(Math.round).join(','));if(el.scrollWidth>el.clientWidth+2&&getComputedStyle(el).overflow!=='visible')bad.push((el.dataset.n||el.textContent.slice(0,40))+' clipped');});return bad;}
Promise.all([document.fonts.ready,...[...document.images].map(i=>i.complete?1:new Promise(r=>{i.onload=i.onerror=r}))]).then(()=>{fit();requestAnimationFrame(()=>{window.__qa=qa();window.__ready=true;});});
</script></body></html>`;
}

/* ---------------- MOVIE ---------------- */
function movieMain(m) {
  const d = dt(m.date);
  const body = `
<div class="abs" style="left:450px;top:0;right:0;bottom:0;background:url(${ART}${m.art}_bd.jpg) ${m.bgpos || 'center'}/cover"></div>
<div class="abs" style="inset:0;background:linear-gradient(90deg,#000 0,#000 24%,rgba(0,0,0,.93) 30%,rgba(0,0,0,.62) 41%,rgba(0,0,0,.18) 56%,rgba(0,0,0,0) 68%)"></div>
<div class="abs" style="inset:0;background:linear-gradient(0deg,rgba(0,0,0,.6) 0,rgba(0,0,0,0) 26%),linear-gradient(180deg,rgba(0,0,0,.35) 0,rgba(0,0,0,0) 18%)"></div>
${snow(70, 30, 820, 20, 1060, seedOf(m.csv))}
<div class="abs" style="left:110px;top:0;bottom:0;width:1400px;display:flex;flex-direction:column;justify-content:center">
  ${m.pre ? `<div class="t k gf ts" data-n="pre" style="font-size:34px;letter-spacing:.2em;margin-bottom:6px">${esc(m.pre)}</div>` : ''}
  <div class="t gold dsh" data-n="title" data-fith="${m.sub ? 230 : 290}" style="font-family:Cinzel;font-weight:900;font-size:124px;line-height:1.02;width:980px;letter-spacing:.01em">${esc(m.title)}</div>
  ${m.sub ? `<div class="t gold dsh" data-n="sub" style="font-family:Cinzel;font-weight:800;font-size:52px;line-height:1.1;margin-top:4px">${esc(m.sub)}</div>` : ''}
  <div class="t k red ts" data-n="k1" style="font-size:34px;margin-top:40px">${esc(m.k1)}</div>
  <div class="t k teal ts" data-n="k2" style="font-size:30px;margin-top:8px">${esc(m.k2)}</div>
  <div><div class="t fitw ts" data-n="date" data-fitw="1000" style="font-weight:800;font-size:86px;line-height:1.08;margin-top:22px">${d.wd},${m.dateBreak ? '<br>' : ' '}${d.mon} ${sup(d.d)}</div></div>
  <div class="t ts" data-n="time" style="font-weight:800;font-size:86px;line-height:1.05">${m.time}</div>
  <div class="t ts" data-n="meta" style="font-weight:700;font-size:28px;color:#d6d6d6;margin-top:34px;letter-spacing:.1em">${m.year}<span class="pill">${m.rating}</span></div>
</div>`;
  return page(1920, 1080, body);
}
function movieSide(m) {
  const d = dt(m.date);
  const body = `
${snow(40, 10, 432, 10, 1070, seedOf(m.csv) + 3, [0.1, 0.4], [2, 5])}
<div class="abs" style="top:84px;left:16px;right:16px;text-align:center">
  <div class="t k red" data-n="k1" style="font-size:19px;letter-spacing:.12em">${esc(m.k1)}</div>
  <div class="t k teal" data-n="k2" style="font-size:16px;letter-spacing:.12em;margin-top:8px;white-space:nowrap" data-fitw="410">${esc(m.k2)}</div>
</div>
<div class="abs" style="top:150px;left:61px;width:320px;height:480px;border-radius:6px;background:url(${ART}${m.art}_po.jpg) center/cover;box-shadow:0 18px 40px rgba(0,0,0,.8),0 0 0 1px rgba(255,255,255,.08)"></div>
<div class="abs" style="top:652px;left:0;right:0;text-align:center">
  <div class="t" data-n="wd" style="font-weight:700;font-size:30px;letter-spacing:.12em;color:#dcdcdc">${d.wd}</div>
  <div class="t" data-n="mon" style="font-weight:800;font-size:46px;letter-spacing:.04em;margin-top:2px">${d.mon}</div>
  <div class="t" data-n="day" style="font-weight:800;font-size:112px;line-height:1.02;margin-top:-2px">${sup(d.d)}</div>
  <div class="t" data-n="time" style="font-weight:800;font-size:48px;margin-top:2px">${m.time}</div>
</div>
<div class="abs t" data-n="meta" style="bottom:46px;left:0;right:0;text-align:center;font-weight:700;font-size:24px;color:#d6d6d6;letter-spacing:.1em">${m.year}<span class="pill">${m.rating}</span></div>`;
  return page(442, 1080, body);
}

/* ---------------- MATCHUP ---------------- */
function shortDate(iso, up = true) { const d = dt(iso); return `${d.wd}, ${d.mon.slice(0, 3)} ${sup(d.d, up)}`; }
function teamBg(t) { return `radial-gradient(circle at 50% 46%, ${t.glow} 0, ${t.bg} 46%, #000 125%)`; }
function gameMain(g) {
  const A = D.T[g.a], H = D.T[g.h];
  const body = `
<div class="abs" style="inset:0;background:${teamBg(A)};clip-path:polygon(0 0,57.5% 0,42.5% 100%,0 100%)"></div>
<div class="abs" style="inset:0;background:${teamBg(H)};clip-path:polygon(57.5% 0,100% 0,100% 100%,42.5% 100%)"></div>
<div class="abs" style="left:0;top:0;width:1920px;height:1080px;background:linear-gradient(90deg,rgba(0,0,0,.25),rgba(0,0,0,0) 30%,rgba(0,0,0,0) 70%,rgba(0,0,0,.25))"></div>
<svg class="abs" style="inset:0" width="1920" height="1080"><line x1="1104" y1="-10" x2="816" y2="1090" stroke="#fff" stroke-width="14" opacity=".92"/><line x1="1104" y1="-10" x2="816" y2="1090" stroke="#fff" stroke-width="34" opacity=".12"/></svg>
<div class="abs" style="inset:0;background:repeating-linear-gradient(0deg,rgba(255,255,255,.025) 0 2px,rgba(0,0,0,0) 2px 6px)"></div>
<div class="abs" style="left:0;right:0;top:0;height:200px;background:linear-gradient(180deg,rgba(0,0,0,.82) 0,rgba(0,0,0,.62) 52%,rgba(0,0,0,0) 100%)"></div>
<div class="abs t" data-n="kick" style="top:62px;left:0;right:0;text-align:center"><span class="k gf ts" style="font-weight:800;font-size:36px;letter-spacing:.24em">${esc(g.k)}</span></div>
<div class="abs t" data-n="sub" style="top:116px;left:0;right:0;text-align:center"><span class="k ts" style="font-weight:700;font-size:22px;letter-spacing:.22em">${esc(g.sub || 'COURTYARD BIG SCREEN')}</span></div>
<img class="abs lg" src="${LOGO}${A.logo}.png" style="left:${480 - 175}px;top:250px;width:350px;height:350px;object-fit:contain">
<img class="abs lg" src="${LOGO}${H.logo}.png" style="left:${1440 - 175}px;top:250px;width:350px;height:350px;object-fit:contain">
<div class="abs t ts" data-n="away" style="left:80px;width:800px;top:640px;text-align:center;font-weight:800;font-size:60px;letter-spacing:.07em">${A.name}</div>
<div class="abs t ts" data-n="home" style="left:1040px;width:800px;top:640px;text-align:center;font-weight:800;font-size:60px;letter-spacing:.07em">${H.name}</div>
<div class="abs" style="left:885px;top:400px;width:150px;height:150px;border-radius:50%;background:#fff;box-shadow:0 10px 30px rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:50px;color:#141414;letter-spacing:.02em">${g.vs ? 'VS' : 'AT'}</div>
<div class="abs" style="left:0;right:0;bottom:0;height:200px;background:linear-gradient(0deg,rgba(0,0,0,.92) 0,rgba(0,0,0,.82) 62%,rgba(0,0,0,0) 100%)"></div>
<div class="abs" style="left:0;right:0;bottom:54px;display:flex;justify-content:center;align-items:center;gap:40px">
  <div class="t fitw" data-n="date" style="font-weight:800;font-size:74px;letter-spacing:.01em">${shortDate(g.date)}</div>
  <div style="width:4px;height:70px;background:#f6c453;opacity:.9"></div>
  <div class="t fitw gf" data-n="time" style="font-weight:800;font-size:80px">${g.time}</div>
</div>`;
  return page(1920, 1080, body);
}
function gameSide(g) {
  const A = D.T[g.a], H = D.T[g.h];
  const d = dt(g.date);
  const body = `
<div class="abs" style="left:0;top:0;width:442px;height:500px;background:${teamBg(A)}"></div>
<div class="abs" style="left:0;top:500px;width:442px;height:580px;background:${teamBg(H)}"></div>
<div class="abs" style="left:0;top:495px;width:442px;height:10px;background:#fff;opacity:.92"></div>
<div class="abs t" data-n="kick" style="top:82px;left:10px;right:10px;text-align:center"><span class="k gf ts fitw" data-fitw="420" style="font-weight:800;font-size:17px;letter-spacing:.2em">${esc(g.k)}</span></div>
<img class="abs lg" src="${LOGO}${A.logo}.png" style="left:106px;top:128px;width:230px;height:230px;object-fit:contain">
<div class="abs t ts" data-n="away" style="left:10px;right:10px;top:372px;text-align:center;font-weight:800;font-size:40px;letter-spacing:.06em"><span class="fitw" data-fitw="420">${A.name}</span></div>
<div class="abs" style="left:171px;top:450px;width:100px;height:100px;border-radius:50%;background:#fff;box-shadow:0 8px 22px rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:34px;color:#141414">${g.vs ? 'VS' : 'AT'}</div>
<img class="abs lg" src="${LOGO}${H.logo}.png" style="left:101px;top:582px;width:240px;height:240px;object-fit:contain">
<div class="abs t ts" data-n="home" style="left:10px;right:10px;top:832px;text-align:center;font-weight:800;font-size:40px;letter-spacing:.06em"><span class="fitw" data-fitw="420">${H.name}</span></div>
<div class="abs" style="left:0;right:0;bottom:0;height:200px;background:linear-gradient(0deg,rgba(0,0,0,.94) 0,rgba(0,0,0,.85) 60%,rgba(0,0,0,0) 100%)"></div>
<div class="abs" style="left:0;right:0;bottom:40px;text-align:center">
  <div class="t" data-n="date" style="font-weight:800;font-size:30px;letter-spacing:.02em"><span class="fitw" data-fitw="420">${d.wd}, ${d.mon.slice(0, 3)} ${sup(d.d, true)}</span></div>
  <div class="t gf" data-n="time" style="font-weight:800;font-size:70px;line-height:1.05">${g.time}</div>
</div>`;
  return page(442, 1080, body);
}

/* ---------------- SERIES: shared backgrounds ---------------- */
const FIELD = `background:radial-gradient(ellipse at 50% -10%, rgba(255,240,200,.22) 0, rgba(0,0,0,0) 45%), radial-gradient(ellipse at 15% 0%, rgba(255,255,230,.12) 0, rgba(0,0,0,0) 35%), linear-gradient(180deg,#14361f 0%,#0e2a18 45%,#081a0f 100%);`;
const GRID = `<div class="abs" style="inset:0;background:repeating-linear-gradient(90deg,rgba(255,255,255,.045) 0 2px,rgba(0,0,0,0) 2px 120px),repeating-linear-gradient(0deg,rgba(255,255,255,.035) 0 2px,rgba(0,0,0,0) 2px 120px)"></div>
<div class="abs" style="inset:0;background:radial-gradient(ellipse at 50% 40%, rgba(0,0,0,0) 40%, rgba(0,0,0,.55) 100%)"></div>`;
const NAVY = `background:radial-gradient(ellipse at 50% -10%, rgba(255,230,190,.25) 0, rgba(0,0,0,0) 42%), linear-gradient(180deg,#1b2c4f 0%,#121f3a 40%,#0a1224 100%);`;

function card(dateIso, inner, w, gold = '#f2b632') {
  const d = dt(dateIso);
  return `<div style="width:${w}px;background:rgba(0,0,0,.52);border:1px solid rgba(255,255,255,.12);border-top:7px solid ${gold};border-radius:8px;padding:30px 28px 28px;box-shadow:0 14px 30px rgba(0,0,0,.35)">
  <div class="t" data-n="cd" style="font-weight:900;font-size:68px;line-height:1">${d.mon.slice(0, 3)} ${sup(d.d, true)}</div>${inner}</div>`;
}
function rowsHTML(rows, fs = 31, gap = 22) {
  return rows.map(([t, g]) => `<div style="display:flex;gap:16px;margin-top:${gap}px;align-items:flex-start"><div class="t gf" style="font-weight:800;font-size:${fs}px;min-width:${fs * 2.6}px">${t}</div><div class="t" style="font-weight:800;font-size:${fs}px;line-height:1.2;text-transform:uppercase">${esc(g)}</div></div>`).join('');
}

function nflMain() {
  const cards = D.nflSundays.map(c => card(c.date, rowsHTML(c.rows) + (c.note ? `<div class="t" style="margin-top:24px;font-weight:700;font-size:22px;letter-spacing:.08em;color:#c9b27a">${c.note}</div>` : ''), 410)).join('');
  const body = `<div class="abs" style="inset:0;${FIELD}"></div>${GRID}
<div class="abs t k gf" data-n="kick" style="left:100px;top:78px;font-weight:800;font-size:30px;letter-spacing:.22em">THE JADE · EVERY SUNDAY IN DECEMBER</div>
<div class="abs t ts" data-n="title" style="left:96px;top:118px;font-weight:900;font-size:156px;line-height:1;letter-spacing:-.01em">NFL SUNDAYS</div>
<div class="abs t k" data-n="line" style="left:100px;top:308px;font-weight:800;font-size:30px;letter-spacing:.18em">1:00 PM · 4:05 / 4:25 PM · SUNDAY NIGHT FOOTBALL 8:20 PM</div>
<div class="abs" style="left:100px;right:100px;top:380px;display:flex;gap:30px;align-items:stretch">${cards}</div>
<div class="abs t k" data-n="foot" style="left:0;right:0;bottom:40px;text-align:center;font-weight:700;font-size:22px;letter-spacing:.3em;color:#cfcfcf">MULTIVIEW ON THE EARLY WINDOW · BEST GAME GETS THE SOUND</div>`;
  return page(1920, 1080, body);
}
function sideCard(dateIso, inner, gold = '#f2b632') {
  const d = dt(dateIso);
  return `<div style="background:rgba(0,0,0,.55);border:1px solid rgba(255,255,255,.1);border-left:6px solid ${gold};border-radius:6px;padding:12px 14px 12px;margin-top:12px">
  <div class="t" style="font-weight:900;font-size:34px;line-height:1">${d.mon.slice(0, 3)} ${sup(d.d, true)}</div>${inner}</div>`;
}
function sideRows(rows, fs = 17) {
  return rows.map(([t, g]) => `<div style="display:flex;gap:10px;margin-top:7px"><div class="t gf" style="font-weight:800;font-size:${fs}px;min-width:${fs * 2.7}px">${t}</div><div class="t" style="font-weight:800;font-size:${fs}px;line-height:1.2">${esc(g)}</div></div>`).join('');
}
function nflSide() {
  const cards = D.nflSundays.map(c => sideCard(c.date, sideRows(c.rows) + (c.note ? `<div class="t" style="margin-top:7px;font-weight:700;font-size:12px;letter-spacing:.06em;color:#c9b27a">${c.note}</div>` : ''))).join('');
  const body = `<div class="abs" style="inset:0;${FIELD}"></div>${GRID}
<div class="abs" style="top:82px;left:0;right:0;text-align:center">
  <div class="t k gf" style="font-weight:800;font-size:15px;letter-spacing:.2em">THE JADE · DECEMBER</div>
  <div class="t ts" style="font-weight:900;font-size:76px;line-height:.98;margin-top:10px">NFL<br>SUNDAYS</div>
  <div class="t k" style="font-weight:800;font-size:15px;letter-spacing:.14em;margin-top:14px">1:00 · 4:05 / 4:25 · SNF 8:20</div>
</div>
<div class="abs" style="left:20px;right:20px;top:336px">${cards}</div>`;
  return page(442, 1080, body);
}

function ptPanel(title, list, grad, w, big = true) {
  const rows = list.map(([iso, g]) => { const d = dt(iso); return `<div style="display:flex;gap:28px;margin-top:${big ? 28 : 12}px;align-items:baseline"><div class="t gf" style="font-weight:800;font-size:${big ? 34 : 19}px;min-width:${big ? 150 : 80}px">${d.mon.slice(0, 1) + d.mon.slice(1, 3).toLowerCase()} ${sup(d.d)}</div><div class="t" style="font-weight:800;font-size:${big ? 37 : 19}px">${g}</div></div>`; }).join('');
  return `<div style="width:${w}px;background:${grad};border:1px solid rgba(255,255,255,.18);border-radius:${big ? 12 : 8}px;padding:${big ? '38px 46px 42px' : '22px 20px 24px'};box-shadow:0 18px 40px rgba(0,0,0,.4)">
  <div class="t ts" style="font-weight:900;font-size:${big ? 70 : 40}px;line-height:1">${title}</div>
  <div class="t k gf" style="font-weight:800;font-size:${big ? 24 : 15}px;letter-spacing:.2em;margin-top:${big ? 10 : 8}px">8:15 PM KICKOFF</div>
  <div style="height:2px;background:rgba(255,255,255,.18);margin:${big ? '26px 0 6px' : '12px 0 2px'}"></div>${rows}</div>`;
}
const RED = 'linear-gradient(160deg,#7a1424 0%,#4a0c16 100%)', BLUE = 'linear-gradient(160deg,#1c4a86 0%,#0d2a52 100%)';
function ptMain() {
  const body = `<div class="abs" style="inset:0;${NAVY}"></div>
<div class="abs" style="inset:0;background:repeating-linear-gradient(0deg,rgba(255,255,255,.02) 0 2px,rgba(0,0,0,0) 2px 7px)"></div>
<div class="abs" style="top:62px;left:0;right:0;text-align:center">
  <div class="t k gf" style="font-weight:800;font-size:30px;letter-spacing:.24em">THE JADE · COURTYARD BIG SCREEN</div>
  <div class="t ts" style="font-weight:900;font-size:142px;line-height:1;margin-top:8px">PRIME TIME FOOTBALL</div>
  <div class="t k" style="font-weight:800;font-size:27px;letter-spacing:.3em;margin-top:18px;color:#e2e2e2">EVERY MONDAY &amp; THURSDAY NIGHT IN DECEMBER</div>
</div>
<div class="abs" style="left:96px;right:96px;top:372px;display:flex;gap:44px;justify-content:center;align-items:flex-start">
  ${ptPanel('MONDAY NIGHT', D.mnf, RED, 842)}${ptPanel('THURSDAY NIGHT', D.tnf, BLUE, 842)}
</div>`;
  return page(1920, 1080, body);
}
function ptSide() {
  const body = `<div class="abs" style="inset:0;${NAVY}"></div>
<div class="abs" style="top:82px;left:0;right:0;text-align:center">
  <div class="t k gf" style="font-weight:800;font-size:15px;letter-spacing:.2em">THE JADE · DECEMBER</div>
  <div class="t ts" style="font-weight:900;font-size:58px;line-height:1;margin-top:10px">PRIME TIME<br>FOOTBALL</div>
</div>
<div class="abs" style="left:18px;right:18px;top:286px;display:flex;flex-direction:column;gap:30px">${ptPanel('MONDAY NIGHT', D.mnf, RED, 406, false)}${ptPanel('THURSDAY NIGHT', D.tnf, BLUE, 406, false)}</div>`;
  return page(442, 1080, body);
}

function collegeMain() {
  const cards = D.college.map(c => card(c.date, `<div class="t k gf" style="font-weight:800;font-size:20px;letter-spacing:.16em;margin-top:14px">${c.label}</div>` + rowsHTML(c.rows, 30, 20), 410)).join('');
  const body = `<div class="abs" style="inset:0;${FIELD}"></div>${GRID}
<div class="abs t k gf" style="left:100px;top:78px;font-weight:800;font-size:30px;letter-spacing:.22em">THE JADE · DECEMBER</div>
<div class="abs t ts" style="left:96px;top:124px;font-weight:900;font-size:126px;line-height:1;letter-spacing:-.01em">COLLEGE FOOTBALL</div>
<div class="abs t k" style="left:100px;top:296px;font-weight:800;font-size:28px;letter-spacing:.18em">CHAMPIONSHIP SATURDAY · ARMY–NAVY · THE PLAYOFF</div>
<img class="abs dsh" src="${LOGO}ncaa_miami.png" style="right:110px;top:70px;width:220px;height:220px;object-fit:contain">
<div class="abs" style="left:100px;right:100px;top:380px;display:flex;gap:30px;align-items:stretch">${cards}</div>
<div class="abs t k" style="left:0;right:0;bottom:40px;text-align:center;font-weight:700;font-size:22px;letter-spacing:.3em;color:#cfcfcf">MIAMI PLAYS FOR THE ACC TITLE · SAT DEC 5 · NOON</div>`;
  return page(1920, 1080, body);
}
function collegeSide() {
  const cards = D.college.map(c => sideCard(c.date, `<div class="t k gf" style="font-weight:800;font-size:12px;letter-spacing:.14em;margin-top:6px">${c.label}</div>` + sideRows(c.rows, 15))).join('');
  const body = `<div class="abs" style="inset:0;${FIELD}"></div>${GRID}
<div class="abs" style="top:82px;left:0;right:0;text-align:center">
  <div class="t k gf" style="font-weight:800;font-size:15px;letter-spacing:.2em">THE JADE · DECEMBER</div>
  <div class="t ts" style="font-weight:900;font-size:60px;line-height:1;margin-top:10px">COLLEGE<br>FOOTBALL</div>
</div>
<img class="abs dsh" src="${LOGO}ncaa_miami.png" style="left:171px;top:232px;width:100px;height:100px;object-fit:contain">
<div class="abs" style="left:20px;right:20px;top:348px">${cards}</div>`;
  return page(442, 1080, body);
}

/* ---------------- Thanksgiving-style multi-row signs ---------------- */
const WARM = `background:radial-gradient(ellipse at 50% -5%, rgba(255,214,140,.45) 0, rgba(0,0,0,0) 46%), linear-gradient(180deg,#4a1414 0%,#2e0b0e 46%,#160507 100%);`;
const DEEPBLUE = `background:radial-gradient(ellipse at 50% -5%, rgba(255,220,150,.32) 0, rgba(0,0,0,0) 46%), linear-gradient(180deg,#132a4a 0%,#0c1b33 46%,#060d1a 100%);`;
function matchRow(a, h, time, label, vs) {
  const A = D.T[a], H = D.T[h];
  return `<div style="position:relative;height:250px;display:flex;align-items:center;border-top:1px solid rgba(255,255,255,.14)">
  ${label ? `<div class="t k gf" style="position:absolute;top:18px;left:0;font-weight:800;font-size:20px;letter-spacing:.2em">${label}</div>` : ''}
  <div class="t ts" style="width:330px;text-align:right;font-weight:800;font-size:44px;letter-spacing:.04em">${A.name}</div>
  <img class="lg" src="${LOGO}${A.logo}.png" style="width:170px;height:170px;object-fit:contain;margin:0 26px">
  <div class="t gf" style="font-weight:800;font-size:30px;width:70px;text-align:center">${vs ? 'VS' : 'AT'}</div>
  <img class="lg" src="${LOGO}${H.logo}.png" style="width:170px;height:170px;object-fit:contain;margin:0 26px">
  <div class="t ts" style="width:360px;font-weight:800;font-size:44px;letter-spacing:.04em">${H.name}</div>
  <div class="t gold dsh" style="margin-left:auto;font-weight:900;font-size:78px">${time}</div></div>`;
}
function champMain() {
  const body = `<div class="abs" style="inset:0;${DEEPBLUE}"></div>
<div class="abs" style="top:52px;left:0;right:0;text-align:center">
  <div class="t k gf" style="font-weight:800;font-size:30px;letter-spacing:.24em">THE JADE · SATURDAY, DECEMBER 5<sup class="o up">TH</sup></div>
  <div class="t gold dsh" style="font-weight:900;font-size:128px;line-height:1;margin-top:6px">CHAMPIONSHIP SATURDAY</div>
  <div class="t k" style="font-weight:800;font-size:27px;letter-spacing:.26em;margin-top:16px">CONFERENCE TITLE GAMES · ALL DAY ON THE BIG SCREEN</div>
</div>
<div class="abs" style="left:110px;right:110px;top:350px">
  ${matchRow('um', 'wf', '12:00 PM', 'ACC CHAMPIONSHIP', true)}
  ${matchRow('uga', 'tex', '4:00 PM', 'SEC CHAMPIONSHIP', true)}
  <div style="border-top:1px solid rgba(255,255,255,.14)"></div>
</div>
<div class="abs t k" style="left:0;right:0;bottom:44px;text-align:center;font-weight:700;font-size:24px;letter-spacing:.28em;color:#d8d8d8">THEN ON THE BIG SCREEN · LAST CHRISTMAS · 7:30 PM</div>`;
  return page(1920, 1080, body);
}
function stackPair(a, h, time, label, vs) {
  const A = D.T[a], H = D.T[h];
  return `<div style="text-align:center;margin-top:26px">
  ${label ? `<div class="t k gf" style="font-weight:800;font-size:14px;letter-spacing:.18em;margin-bottom:10px">${label}</div>` : ''}
  <div style="display:flex;justify-content:center;align-items:center;gap:16px">
    <img class="lg" src="${LOGO}${A.logo}.png" style="width:120px;height:120px;object-fit:contain">
    <div class="t gf" style="font-weight:800;font-size:20px">${vs ? 'VS' : 'AT'}</div>
    <img class="lg" src="${LOGO}${H.logo}.png" style="width:120px;height:120px;object-fit:contain"></div>
  <div class="t" style="font-weight:800;font-size:18px;letter-spacing:.06em;margin-top:8px">${A.name} ${vs ? 'VS' : 'AT'} ${H.name}</div>
  <div class="t gold dsh" style="font-weight:900;font-size:52px;line-height:1.05;margin-top:4px">${time}</div></div>`;
}
function champSide() {
  const body = `<div class="abs" style="inset:0;${DEEPBLUE}"></div>
<div class="abs" style="top:82px;left:0;right:0;text-align:center">
  <div class="t k gf" style="font-weight:800;font-size:15px;letter-spacing:.2em">SAT · DEC 5</div>
  <div class="t gold dsh" style="font-weight:900;font-size:43px;line-height:1;margin-top:12px">CHAMPIONSHIP</div><div class="t gold dsh" style="font-weight:900;font-size:70px;line-height:1;margin-top:2px">SATURDAY</div>
  <div class="t k" style="font-weight:800;font-size:14px;letter-spacing:.16em;margin-top:12px">CONFERENCE TITLE GAMES</div>
</div>
<div class="abs" style="left:10px;right:10px;top:330px">${stackPair('um', 'wf', '12:00 PM', 'ACC CHAMPIONSHIP', true)}${stackPair('uga', 'tex', '4:00 PM', 'SEC CHAMPIONSHIP', true)}</div>
<div class="abs t k" style="left:0;right:0;bottom:40px;text-align:center;font-weight:700;font-size:13px;letter-spacing:.14em;color:#d8d8d8">THEN · LAST CHRISTMAS · 7:30 PM</div>`;
  return page(442, 1080, body);
}

function xmasRowMovie(time, art, title) {
  return `<div style="height:168px;display:flex;align-items:center;border-top:1px solid rgba(255,255,255,.14)">
  <div class="t gold dsh" style="width:330px;font-weight:900;font-size:66px">${time}</div>
  <div style="width:96px;height:144px;border-radius:5px;background:url(${ART}${art}_po.jpg) center/cover;box-shadow:0 8px 20px rgba(0,0,0,.6);margin-right:34px"></div>
  <div><div class="t k teal" style="font-size:20px;letter-spacing:.18em">CHRISTMAS MOVIE</div><div class="t ts" style="font-family:Cinzel;font-weight:900;font-size:62px;line-height:1.05">${esc(title)}</div></div></div>`;
}
function xmasRowGame(time, a, h) {
  const A = D.T[a], H = D.T[h];
  return `<div style="height:168px;display:flex;align-items:center;border-top:1px solid rgba(255,255,255,.14)">
  <div class="t gold dsh" style="width:330px;font-weight:900;font-size:66px">${time}</div>
  <img class="lg" src="${LOGO}${A.logo}.png" style="width:120px;height:120px;object-fit:contain">
  <div class="t ts" style="font-weight:800;font-size:44px;letter-spacing:.04em;margin:0 22px">${A.name}</div>
  <div class="t gf" style="font-weight:800;font-size:28px;margin:0 22px">AT</div>
  <img class="lg" src="${LOGO}${H.logo}.png" style="width:120px;height:120px;object-fit:contain">
  <div class="t ts" style="font-weight:800;font-size:44px;letter-spacing:.04em;margin-left:22px">${H.name}</div></div>`;
}
function xmasDayMain() {
  const body = `<div class="abs" style="inset:0;${WARM}"></div>${snow(140, 0, 1920, 0, 1080, 4242, [0.08, 0.38], [2, 6])}
<div class="abs" style="top:40px;left:0;right:0;text-align:center">
  <div class="t k gf" style="font-weight:800;font-size:28px;letter-spacing:.24em">THE JADE · FRIDAY, DECEMBER 25<sup class="o up">TH</sup></div>
  <div class="t gold dsh" style="font-family:Cinzel;font-weight:900;font-size:134px;line-height:1;margin-top:4px">CHRISTMAS DAY</div>
  <div class="t k" style="font-weight:800;font-size:25px;letter-spacing:.28em;margin-top:12px">MOVIES &amp; FOOTBALL · ALL DAY ON THE BIG SCREEN</div>
</div>
<div class="abs" style="left:150px;right:150px;top:318px">
  ${xmasRowMovie('1:00 PM', 'klaus', 'Klaus')}${xmasRowMovie('2:45 PM', 'arthur', 'Arthur Christmas')}${xmasRowGame('4:30 PM', 'buf', 'den')}${xmasRowGame('8:15 PM', 'lar', 'sea')}
  <div style="border-top:1px solid rgba(255,255,255,.14)"></div></div>`;
  return page(1920, 1080, body, `.c{background:#160507}`);
}
const T2 = Object.assign({}, D.T, { buf: D.T.buf, den: D.T.den, lar: D.T.lar, sea: D.T.sea });
function xmasDaySide() {
  const item = (time, inner) => `<div style="display:flex;align-items:center;gap:14px;padding:24px 0;border-top:1px solid rgba(255,255,255,.14)"><div class="t gold dsh" style="width:118px;font-weight:900;font-size:36px;line-height:1">${time}</div>${inner}</div>`;
  const mv = (art, t) => `<div style="width:76px;height:114px;border-radius:4px;background:url(${ART}${art}_po.jpg) center/cover;box-shadow:0 6px 14px rgba(0,0,0,.6)"></div><div class="t" style="font-family:Cinzel;font-weight:900;font-size:27px;line-height:1.05;width:160px">${t}</div>`;
  const gm = (a, h) => `<div style="display:flex;align-items:center;gap:8px"><img class="lg" src="${LOGO}${D.T[a].logo}.png" style="width:96px;height:96px;object-fit:contain"><div class="t gf" style="font-weight:800;font-size:14px">AT</div><img class="lg" src="${LOGO}${D.T[h].logo}.png" style="width:96px;height:96px;object-fit:contain"></div>`;
  const body = `<div class="abs" style="inset:0;${WARM}"></div>${snow(60, 0, 442, 0, 1080, 777, [0.08, 0.38], [2, 5])}
<div class="abs" style="top:82px;left:0;right:0;text-align:center">
  <div class="t k gf" style="font-weight:800;font-size:15px;letter-spacing:.2em">FRI · DEC 25</div>
  <div class="t gold dsh" style="font-family:Cinzel;font-weight:900;font-size:66px;line-height:1;margin-top:10px">CHRISTMAS<br>DAY</div>
  <div class="t k" style="font-weight:800;font-size:13px;letter-spacing:.16em;margin-top:12px">MOVIES &amp; FOOTBALL · ALL DAY</div>
</div>
<div class="abs" style="left:22px;right:22px;top:330px">
  ${item('1:00<br><span style="font-size:18px">PM</span>', mv('klaus', 'Klaus'))}${item('2:45<br><span style="font-size:18px">PM</span>', mv('arthur', 'Arthur Christmas'))}${item('4:30<br><span style="font-size:18px">PM</span>', gm('buf', 'den'))}${item('8:15<br><span style="font-size:18px">PM</span>', gm('lar', 'sea'))}
  <div style="border-top:1px solid rgba(255,255,255,.14)"></div></div>`;
  return page(442, 1080, body);
}

/* ---------------- Holiday party ---------------- */
const PARTY_BG = `background:radial-gradient(ellipse at 70% 30%, rgba(255,200,120,.20) 0, rgba(0,0,0,0) 40%), radial-gradient(ellipse at 20% -10%, rgba(255,230,170,.25) 0, rgba(0,0,0,0) 42%), linear-gradient(180deg,#0f3a24 0%,#0a2a1a 50%,#06170e 100%);`;
function ornament(x, y, r, col, hl, seed) {
  return `<div class="abs" style="left:${x - 1}px;top:${y - r - 120}px;width:2px;height:${120}px;background:linear-gradient(180deg,rgba(255,230,160,0),rgba(255,230,160,.7))"></div>
<div class="abs" style="left:${x - r * 0.22}px;top:${y - r - 14}px;width:${r * 0.44}px;height:${r * 0.26}px;border-radius:4px;background:linear-gradient(180deg,#f8e2a0,#b98b33)"></div>
<div class="abs" style="left:${x - r}px;top:${y - r}px;width:${r * 2}px;height:${r * 2}px;border-radius:50%;background:radial-gradient(circle at 35% 30%, ${hl} 0, ${col} 42%, #000 140%);box-shadow:0 18px 40px rgba(0,0,0,.55)"></div>
<div class="abs" style="left:${x - r * 0.55}px;top:${y - r * 0.62}px;width:${r * 0.38}px;height:${r * 0.22}px;border-radius:50%;background:rgba(255,255,255,.45);filter:blur(6px)"></div>`;
}
function bokeh(n, x0, x1, y0, y1, seed) {
  let s = seed; const r = () => (s = (s * 9301 + 49297) % 233280) / 233280; let h = '';
  const cols = ['255,214,120', '255,120,110', '140,230,170', '255,240,200'];
  for (let i = 0; i < n; i++) { const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0), z = 18 + r() * 60, c = cols[Math.floor(r() * 4)];
    h += `<i class="abs" style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px;width:${z.toFixed(0)}px;height:${z.toFixed(0)}px;border-radius:50%;background:radial-gradient(circle, rgba(${c},.55) 0, rgba(${c},0) 70%)"></i>`; }
  return h;
}
/* Line icons for the party's three draws (stroke only, gold). */
const PICON = {
  gift: `<svg viewBox="0 0 48 48" fill="none" stroke="#f6c453" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="20" width="36" height="22" rx="2"/><rect x="3" y="12" width="42" height="8" rx="2"/><path d="M24 12v30"/><path d="M24 12c-3-8-13-8-11-2 1 3 6 2 11 2zM24 12c3-8 13-8 11-2-1 3-6 2-11 2z"/></svg>`,
  ornament: `<svg viewBox="0 0 48 48" fill="none" stroke="#f6c453" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><circle cx="24" cy="29" r="15"/><rect x="19.5" y="8" width="9" height="6" rx="1.5"/><path d="M24 8V3"/><path d="M10 25c5 4 9-4 14 0s9-4 14 0"/><path d="M12 35c4 3 8-3 12 0s8-3 12 0"/></svg>`,
  cup: `<svg viewBox="0 0 48 48" fill="none" stroke="#f6c453" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M8 18h26v10c0 8-5 13-13 13S8 36 8 28z"/><path d="M34 21h4a5 5 0 0 1 0 10h-4"/><path d="M15 11c-2-3 2-4 0-7M22 11c-2-3 2-4 0-7M29 11c-2-3 2-4 0-7"/></svg>`
};
const PARTY = { time: '6:30 – 8:30 PM', timeS: '6:30 – 8:30 PM', where: 'RESIDENT LOUNGE',
  draws: [['gift', 'GIVEAWAYS'], ['ornament', 'ORNAMENT<br>DECORATING'], ['cup', 'FOOD &amp;<br>DRINKS']],
  then: 'THEN ON THE BIG SCREEN · THE CHRISTMAS CHRONICLES 8:45 PM · CHRISTMAS WEEK MARATHON STARTS FRIDAY' };
function partyMain() {
  const tile = ([ic, label]) => `<div style="display:flex;align-items:center;gap:20px;padding:18px 30px 18px 24px;border:2px solid rgba(246,196,83,.55);border-radius:18px;background:rgba(0,0,0,.28)">
    <div style="width:62px;height:62px;flex:none">${PICON[ic]}</div><div class="t" style="font-weight:800;font-size:30px;line-height:1.12;letter-spacing:.08em">${label}</div></div>`;
  const body = `<div class="abs" style="inset:0;${PARTY_BG}"></div>${bokeh(26, 1250, 1900, 40, 900, 99)}${snow(120, 0, 1920, 0, 1080, 1717, [0.08, 0.4], [2, 6])}
${ornament(1500, 400, 120, '#b3122a', '#ff7a7a', 1)}${ornament(1716, 520, 88, '#c99326', '#ffe7a3', 2)}${ornament(1330, 548, 76, '#11613a', '#7fe0a6', 3)}
<div class="abs" style="left:150px;top:0;bottom:56px;width:1250px;display:flex;flex-direction:column;justify-content:center">
  <div class="t k gf" data-n="kicker" style="font-weight:800;font-size:32px;letter-spacing:.22em">TONIGHT AT THE JADE · ${PARTY.where}</div>
  <div class="t gold dsh" data-n="title" style="font-family:Cinzel;font-weight:900;font-size:172px;line-height:.98;margin-top:12px">HOLIDAY<br>PARTY</div>
  <div class="t ts" data-n="date" style="font-weight:800;font-size:58px;margin-top:26px">THURSDAY, DECEMBER 17</div>
  <div class="t gold dsh" data-n="time" style="font-weight:900;font-size:92px;line-height:1.05">${PARTY.time}</div>
  <div style="display:flex;gap:22px;margin-top:36px">${PARTY.draws.map(tile).join('')}</div>
</div>
<div class="abs t k" data-n="then" style="left:0;right:0;bottom:38px;text-align:center;font-weight:700;font-size:21px;letter-spacing:.2em;color:#d8d8d8">${PARTY.then}</div>`;
  return page(1920, 1080, body);
}
function partySide() {
  const row = ([ic, label]) => `<div style="display:flex;align-items:center;gap:16px;padding:13px 0;border-top:1px solid rgba(246,196,83,.35)">
    <div style="width:44px;height:44px;flex:none">${PICON[ic]}</div><div class="t" style="font-weight:800;font-size:21px;line-height:1.15;letter-spacing:.08em;text-align:left">${label.replace('<br>', ' ')}</div></div>`;
  const body = `<div class="abs" style="inset:0;${PARTY_BG}"></div>${bokeh(10, 20, 420, 760, 1040, 55)}${snow(50, 0, 442, 0, 1080, 2323, [0.08, 0.4], [2, 5])}
<div class="abs" style="top:92px;left:0;right:0;text-align:center">
  <div class="t k gf" data-n="kicker" style="font-weight:800;font-size:17px;letter-spacing:.2em">TONIGHT AT THE JADE</div>
  <div class="t gold dsh" data-n="title" style="font-family:Cinzel;font-weight:900;font-size:82px;line-height:.98;margin-top:20px">HOLIDAY<br>PARTY</div>
  <div class="t" data-n="date" style="font-weight:700;font-size:25px;letter-spacing:.1em;margin-top:34px;color:#e6e6e6">THURSDAY, DEC 17</div>
  <div class="t gold dsh" data-n="time" style="font-weight:900;font-size:46px;margin-top:8px;white-space:nowrap">${PARTY.timeS}</div>
  <div class="t k" data-n="where" style="font-weight:800;font-size:22px;letter-spacing:.2em;margin-top:14px">${PARTY.where}</div>
</div>
<div class="abs" style="left:52px;right:36px;top:560px">${PARTY.draws.map(row).join('')}<div style="border-top:1px solid rgba(246,196,83,.35)"></div></div>
<div class="abs" style="left:0;right:0;bottom:46px;text-align:center">
  <div class="t k gf" data-n="then1" style="font-weight:800;font-size:13px;letter-spacing:.18em">THEN ON THE BIG SCREEN</div>
  <div class="t k" data-n="then2" style="font-weight:800;font-size:17px;letter-spacing:.1em;margin-top:8px">THE CHRISTMAS CHRONICLES</div>
  <div class="t k" data-n="then3" style="font-weight:700;font-size:15px;letter-spacing:.14em;margin-top:5px;color:#d8d8d8">8:45 PM</div>
</div>`;
  return page(442, 1080, body);
}

/* ---------------- The Christmas Chronicles (Thu 12/17, after the party) ----------------
   Typeset only: added the day of the showing, with no poster art on hand. */
const CC_BG = `background:radial-gradient(ellipse at 78% 22%, rgba(255,214,140,.22) 0, rgba(0,0,0,0) 44%), radial-gradient(ellipse at 20% -10%, rgba(190,220,255,.20) 0, rgba(0,0,0,0) 46%), linear-gradient(180deg,#10283c 0%,#0a1b2b 50%,#050d16 100%);`;
function star(x, y, r, op) {
  return `<svg class="abs" style="left:${x - r}px;top:${y - r}px;width:${2 * r}px;height:${2 * r}px;opacity:${op}" viewBox="-12 -12 24 24"><path d="M0-11 2.6-2.6 11 0 2.6 2.6 0 11-2.6 2.6-11 0-2.6-2.6z" fill="#fff2c4"/></svg>`;
}
function chroniclesMain() {
  const body = `<div class="abs" style="inset:0;${CC_BG}"></div>${bokeh(22, 1180, 1900, 60, 940, 41)}${snow(150, 0, 1920, 0, 1080, 4242, [0.1, 0.5], [2, 6])}
${star(1470, 300, 150, .95)}${star(1720, 520, 70, .8)}${star(1290, 560, 52, .7)}${star(1610, 760, 40, .6)}${star(1800, 220, 34, .55)}
<div class="abs" style="left:110px;top:0;bottom:0;width:1160px;display:flex;flex-direction:column;justify-content:center">
  <div class="t k red ts" data-n="k1" style="font-size:34px">JADE CHRISTMAS MONTH</div>
  <div class="t k teal ts" data-n="k2" style="font-size:30px;margin-top:8px">TONIGHT · AFTER THE HOLIDAY PARTY</div>
  <div class="t gold dsh" data-n="title" style="font-family:Cinzel;font-weight:900;font-size:128px;line-height:1.02;margin-top:26px;letter-spacing:.01em">The Christmas<br>Chronicles</div>
  <div class="t ts" data-n="date" style="font-weight:800;font-size:80px;line-height:1.08;margin-top:34px">THURSDAY, DECEMBER ${sup(17)}</div>
  <div class="t ts" data-n="time" style="font-weight:800;font-size:86px;line-height:1.05">8:45 PM</div>
  <div class="t ts" data-n="meta" style="font-weight:700;font-size:28px;color:#d6d6d6;margin-top:30px;letter-spacing:.1em">2018<span class="pill">PG</span><span style="margin-left:1.2em;letter-spacing:.2em">COURTYARD BIG SCREEN</span></div>
</div>`;
  return page(1920, 1080, body);
}
function chroniclesSide() {
  const body = `<div class="abs" style="inset:0;${CC_BG}"></div>${snow(60, 0, 442, 0, 1080, 777, [0.1, 0.45], [2, 5])}
${star(221, 300, 86, .95)}${star(96, 420, 30, .7)}${star(352, 196, 26, .6)}${star(340, 430, 20, .55)}
<div class="abs" style="top:84px;left:16px;right:16px;text-align:center">
  <div class="t k red" data-n="k1" style="font-size:19px;letter-spacing:.12em">JADE CHRISTMAS MONTH</div>
  <div class="t k teal" data-n="k2" style="font-size:16px;letter-spacing:.12em;margin-top:8px">AFTER THE HOLIDAY PARTY</div>
</div>
<div class="abs" style="top:462px;left:10px;right:10px;text-align:center">
  <div class="t gold dsh" data-n="title" style="font-family:Cinzel;font-weight:900;font-size:50px;line-height:1.06">The Christmas<br>Chronicles</div>
</div>
<div class="abs" style="top:652px;left:0;right:0;text-align:center">
  <div class="t" data-n="wd" style="font-weight:700;font-size:30px;letter-spacing:.12em;color:#dcdcdc">THURSDAY</div>
  <div class="t" data-n="mon" style="font-weight:800;font-size:46px;letter-spacing:.04em;margin-top:2px">DECEMBER</div>
  <div class="t" data-n="day" style="font-weight:800;font-size:112px;line-height:1.02;margin-top:-2px">${sup(17)}</div>
  <div class="t" data-n="time" style="font-weight:800;font-size:48px;margin-top:2px">8:45 PM</div>
</div>
<div class="abs t" data-n="meta" style="bottom:46px;left:0;right:0;text-align:center;font-weight:700;font-size:24px;color:#d6d6d6;letter-spacing:.1em">2018<span class="pill">PG</span></div>`;
  return page(442, 1080, body);
}

/* ---------------- Month grid (general) ---------------- */
const NIGHT = `background:radial-gradient(ellipse at 50% -15%, rgba(255,224,160,.30) 0, rgba(0,0,0,0) 45%), linear-gradient(180deg,#0f2a3a 0%,#0b1e2c 45%,#06111a 100%);`;
function shortLabel(m) { const d = dt(m.date); return `${d.wd.slice(0, 3)} ${d.mon.slice(0, 3)} ${d.d}`; }
function gridMain(V) {
  const card = m => `<div style="width:160px"><div style="width:160px;height:240px;border-radius:6px;background:url(${ART}${m.art}_po.jpg) center/cover;box-shadow:0 12px 26px rgba(0,0,0,.6),0 0 0 1px rgba(255,255,255,.1)"></div>
    <div class="t" style="text-align:center;font-weight:800;font-size:17px;margin-top:9px">${shortLabel(m)}</div>
    <div class="t" style="text-align:center;font-weight:700;font-size:15px;color:#f6c453;margin-top:2px">${m.time}</div></div>`;
  const L = V.list, h = Math.ceil(L.length / 2), r1 = L.slice(0, h).map(card).join(''), r2 = L.slice(h).map(card).join('');
  const body = `<div class="abs" style="inset:0;${NIGHT}"></div>${snow(170, 0, 1920, 0, 1080, 2026, [0.08, 0.42], [2, 6])}
<div class="abs" style="top:40px;left:0;right:0;text-align:center">
  <div class="t k gf" style="font-weight:800;font-size:28px;letter-spacing:.24em">THE JADE · COURTYARD BIG SCREEN · DECEMBER</div>
  <div class="t gold dsh" style="font-family:Cinzel;font-weight:900;font-size:132px;line-height:1;margin-top:4px">JADE CHRISTMAS</div>
  <div class="t k" style="font-weight:800;font-size:26px;letter-spacing:.24em;margin-top:12px">${V.sub}</div>
</div>
<div class="abs" style="left:80px;right:80px;top:316px;display:flex;flex-direction:column;gap:22px;align-items:center">
  <div style="display:flex;gap:16px">${r1}</div><div style="display:flex;gap:16px">${r2}</div></div>
<div class="abs t k" style="left:0;right:0;bottom:40px;text-align:center;font-weight:700;font-size:24px;letter-spacing:.26em;color:#e0e0e0">${V.foot}</div>`;
  return page(1920, 1080, body);
}
function gridSide(V) {
  const card = m => `<div style="width:74px"><div style="width:74px;height:111px;border-radius:4px;background:url(${ART}${m.art}_po.jpg) center/cover;box-shadow:0 6px 14px rgba(0,0,0,.6),0 0 0 1px rgba(255,255,255,.1)"></div>
    <div class="t" style="text-align:center;font-weight:800;font-size:11px;margin-top:5px">${shortLabel(m).replace(/^(\w+) /, '')}</div><div class="t" style="text-align:center;font-weight:700;font-size:10px;color:#f6c453">${m.time}</div></div>`;
  const body = `<div class="abs" style="inset:0;${NIGHT}"></div>${snow(60, 0, 442, 0, 1080, 909, [0.08, 0.42], [2, 5])}
<div class="abs" style="top:82px;left:0;right:0;text-align:center">
  <div class="t k gf" style="font-weight:800;font-size:14px;letter-spacing:.2em">THE JADE · DECEMBER</div>
  <div class="t gold dsh" style="font-family:Cinzel;font-weight:900;font-size:60px;line-height:1;margin-top:8px">JADE<br>CHRISTMAS</div>
  <div class="t k" style="font-weight:800;font-size:13px;letter-spacing:.14em;margin-top:12px">${V.subS}</div>
</div>
<div class="abs" style="left:10px;right:10px;top:292px;display:grid;grid-template-columns:repeat(5,74px);column-gap:9px;row-gap:16px;justify-content:center">${V.list.map(card).join('')}</div>
<div class="abs" style="left:0;right:0;bottom:46px;text-align:center">${V.footS}</div>`;
  return page(442, 1080, body);
}

/* ---------------- manifest ---------------- */
const JOBS = [];
const add = (dir, file, html, w, h) => JOBS.push({ dir, file, html, w, h });
D.movies.forEach(m => { const f = `${slug(m.csv)}_${m.date}.png`; add('main_signs', f, movieMain(m), 1920, 1080); add('side_banners', f, movieSide(m), 442, 1080); });
D.games.forEach(g => { const f = `${slug(g.csv)}_${g.date}.png`; add('main_signs', f, gameMain(g), 1920, 1080); add('side_banners', f, gameSide(g), 442, 1080); });
add('main_signs', 'nfl_sundays_at_jade_2026-12-06.png', nflMain(), 1920, 1080); add('side_banners', 'nfl_sundays_at_jade_2026-12-06.png', nflSide(), 442, 1080);
add('main_signs', 'thursday_monday_night_football_at_jade_2026-12-03.png', ptMain(), 1920, 1080); add('side_banners', 'thursday_monday_night_football_at_jade_2026-12-03.png', ptSide(), 442, 1080);
add('main_signs', 'college_football_at_jade_2026-12-19.png', collegeMain(), 1920, 1080); add('side_banners', 'college_football_at_jade_2026-12-19.png', collegeSide(), 442, 1080);
add('main_signs', 'championship_saturday_2026-12-05.png', champMain(), 1920, 1080); add('side_banners', 'championship_saturday_2026-12-05.png', champSide(), 442, 1080);
add('main_signs', 'christmas_day_at_jade_2026-12-25.png', xmasDayMain(), 1920, 1080); add('side_banners', 'christmas_day_at_jade_2026-12-25.png', xmasDaySide(), 442, 1080);
add('main_signs', 'jade_holiday_party_tonight_2026-12-17.png', partyMain(), 1920, 1080); add('side_banners', 'jade_holiday_party_tonight_2026-12-17.png', partySide(), 442, 1080);
add('main_signs', 'the_christmas_chronicles_2026-12-17.png', chroniclesMain(), 1920, 1080); add('side_banners', 'the_christmas_chronicles_2026-12-17.png', chroniclesSide(), 442, 1080);
const GV = {
  month: { list: D.movies, sub: '19 CHRISTMAS MOVIES · MARATHON DEC 18–26', foot: 'JADE HOLIDAY PARTY · THURSDAY DEC 17 · 6:30–8:30 PM',
           subS: '19 MOVIES · MARATHON DEC 18–26', footS: `<div class="t k gf" style="font-weight:800;font-size:14px;letter-spacing:.16em">HOLIDAY PARTY</div><div class="t k" style="font-weight:800;font-size:15px;letter-spacing:.12em;margin-top:6px">THU DEC 17 · 6:30–8:30 PM</div>` },
  marathon: { list: D.movies.filter(m => m.date >= '2026-12-18'), sub: 'CHRISTMAS WEEK MARATHON · 15 MOVIES · DEC 18–26', foot: 'NOW THROUGH SATURDAY, DECEMBER 26 · COURTYARD BIG SCREEN',
           subS: 'CHRISTMAS WEEK MARATHON', footS: `<div class="t k gf" style="font-weight:800;font-size:14px;letter-spacing:.16em">15 MOVIES</div><div class="t k" style="font-weight:800;font-size:15px;letter-spacing:.12em;margin-top:6px">NOW THROUGH DEC 26</div>` }
};
add('general_mains', 'jade_christmas_2026-12-01.png', gridMain(GV.month), 1920, 1080); add('general_banners', 'jade_christmas_2026-12-01.png', gridSide(GV.month), 442, 1080);
add('general_mains', 'jade_christmas_2026-12-18.png', gridMain(GV.marathon), 1920, 1080); add('general_banners', 'jade_christmas_2026-12-18.png', gridSide(GV.marathon), 442, 1080);

(async () => {
  const only = (i => i > 0 ? process.argv[i + 1] : null)(process.argv.indexOf('--only'));
  const jobs = JOBS.filter(j => !only || (j.dir + '/' + j.file).includes(only));
  jobs.forEach(j => fs.writeFileSync(path.join(HTML, j.dir + '__' + j.file.replace(/\.png$/, '.html')), j.html));
  if (process.argv.includes('--html-only')) { console.log(jobs.length, 'html written'); return; }
  const puppeteer = require('puppeteer-core');
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--allow-file-access-from-files', '--font-render-hinting=none', '--force-color-profile=srgb'] });
  const page = await browser.newPage();
  const report = [];
  for (const j of jobs) {
    await page.setViewport({ width: j.w, height: j.h, deviceScaleFactor: 1 });
    await page.goto('file://' + path.join(HTML, j.dir + '__' + j.file.replace(/\.png$/, '.html')), { waitUntil: 'load' });
    await page.waitForFunction('window.__ready === true', { timeout: 30000 });
    const qa = await page.evaluate('window.__qa');
    await page.screenshot({ path: path.join(OUT, j.dir, j.file), clip: { x: 0, y: 0, width: j.w, height: j.h } });
    report.push({ file: j.dir + '/' + j.file, qa });
    if (qa.length) console.log('QA', j.dir + '/' + j.file, qa);
  }
  await browser.close();
  fs.writeFileSync(path.join(ROOT, 'qa_report.json'), JSON.stringify(report, null, 1));
  console.log('rendered', jobs.length, '· with QA issues:', report.filter(r => r.qa.length).length);
})();
