// Emits the December 2026 rows for schedule_clean.csv from the same data the signs were rendered from.
const D = require(require('path').join(__dirname, 'data.js'));
const DOW = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const day = iso => DOW[new Date(iso + 'T12:00:00Z').getUTCDay()];
const cap = t => { const s = t.toLowerCase().replace(/monday night football/g, 'Monday Night Football').replace(/christmas/g, 'Christmas'); return s.charAt(0).toUpperCase() + s.slice(1); };
const q = v => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
const rows = [];
const add = (date, time, title, year, rating, cat, theme, note) => rows.push({ date, time, title, year, rating, cat, theme, note });
// movies
D.movies.forEach(m => add(m.date, m.time, m.csv, m.year, m.rating, 'Movie',
  m.k1 === 'JADE CHRISTMAS MONTH' ? '🎄 Jade Christmas Month' : '🎄 Jade Christmas Week Marathon', cap(m.k2)));
// one-shot games
const NET = { '🏈 NFL Thursday Night Football': 'Prime Video', '🏈 NFL Sunday Night Football': 'NBC', '🏈 NFL Monday Night Football': 'ESPN', '🏈 Army–Navy Game': 'CBS', '🏀 NBA Saturday Primetime': 'ABC · replaces the Saturday movie' };
D.games.forEach(g => add(g.date, g.time, g.csv, '', '', 'Sports', g.theme,
  [NET[g.theme], g.csv === 'Texans at Eagles' ? 'Christmas Eve' : g.csv === 'Ravens at Bengals' ? "New Year's Eve" : ''].filter(Boolean).join(' · ')));
// NFL Sunday windows (fold into the NFL Sundays series card)
const SUN = [
  ['2026-12-06', '1:00 PM', 'Chargers at Buccaneers · Lions at Falcons'], ['2026-12-06', '4:05 PM', 'Dolphins at Broncos · Bills at Patriots 4:25'],
  ['2026-12-13', '1:00 PM', 'Buccaneers at Ravens · Bears at Dolphins · Saints at Panthers'], ['2026-12-13', '4:25 PM', 'Chiefs at Bengals · Rams at 49ers'],
  ['2026-12-20', '1:00 PM', 'Saints at Buccaneers · Dolphins at Packers'], ['2026-12-20', '4:25 PM', 'Cowboys at Rams · Broncos at Raiders'],
  ['2026-12-27', '1:00 PM', 'Chargers at Dolphins · Patriots at Jets'], ['2026-12-27', '4:25 PM', '49ers at Chiefs']];
SUN.forEach(([d, t, n]) => add(d, t, 'NFL Sundays 4 Games', '', '', 'Sports', '🏈 NFL Sunday @ Jade', n));
// shared cards
add('2026-12-05', '12:00 PM', 'ACC Championship: Miami vs Wake Forest', '', '', 'Sports', '🏈 Championship Saturday', 'ABC · Charlotte');
add('2026-12-05', '4:00 PM', 'SEC Championship: Georgia vs Texas', '', '', 'Sports', '🏈 Championship Saturday', 'ABC · Atlanta');
add('2026-12-19', '12:00 PM', 'CFP First Round', '', '', 'Sports', '🏈 College Football Playoff', 'Matchups set Sun Dec 6');
add('2026-12-30', '7:30 PM', 'Fiesta Bowl: CFP Quarterfinal', '', '', 'Sports', '🏈 College Football Playoff', 'TNT');
add('2026-12-25', '4:30 PM', 'Bills at Broncos', '', '', 'Sports', '🎄 Christmas Day Football', 'Netflix (not YouTube TV) · Roku Netflix app');
add('2026-12-25', '8:15 PM', 'Rams at Seahawks', '', '', 'Sports', '🎄 Christmas Day Football', 'FOX');
// resident event + open item
add('2026-12-17', '6:30 PM', 'Jade Holiday Party', '', '', 'Event', '🎄 Jade Holiday Party', '6:30–8:30 PM · Resident Lounge · giveaways · ornament decorating · food and drinks');
add('2026-12-17', '8:45 PM', 'The Christmas Chronicles', 2018, 'PG', 'Movie', '🎄 Jade Christmas Month', 'After the Jade Holiday Party');
add('2026-12-26', 'TBD', 'Buccaneers at Falcons', '', '', 'Sports', '🏈 NFL Week 16 Flex', 'Sat 12/26 or Sun 12/27 · NFL sets the date');
const t24 = t => { const m = /(\d+):(\d+) (AM|PM)/.exec(t); if (!m) return '99:99'; let h = +m[1] % 12 + (m[3] === 'PM' ? 12 : 0); return String(h).padStart(2, '0') + ':' + m[2]; };
rows.sort((a, b) => (a.date + t24(a.time)).localeCompare(b.date + t24(b.time)));
process.stdout.write(rows.map(r => [r.date, day(r.date), r.time, r.title, r.year, r.rating, r.cat, r.theme, r.note].map(q).join(',')).join('\n') + '\n');
console.error(rows.length + ' rows');
