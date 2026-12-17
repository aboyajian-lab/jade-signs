/*
 * Jade Big Screen — scheduling semantics QA (no browser needed).
 *
 * Runs jade-sched.js — the exact module the live player and preview.html load —
 * against playlist.json at a list of moments and asserts what the screen would
 * feature: mode (overnight / countdown / showtime / normal), the countdown
 * target, and the corner chip. Each monthly campaign has its own acceptance table
 * (SETS below); only the tables for months present in playlist.json run.
 * 2026-09 = the Showrunner QA fix brief (2026-09-07). 2026-12 = December 2026.
 *
 * Usage:  node qa_sched.js            (run it with TZ=UTC and TZ=America/Los_Angeles
 *         too — results must be identical, because all math is venue time.)
 * Exit code 0 = all rows as expected, 1 = mismatch.
 */
const S = require('./jade-sched.js');
const pl = JSON.parse(require('fs').readFileSync(__dirname + '/playlist.json', 'utf8'));

function state(now) {
  if (S.inOvernight(pl.config, now)) return { mode: 'overnight', cd: null, chip: null, kicker: null };
  const cd = S.countdown(pl.signs, pl.config, now);
  const ch = S.chip(pl.signs, now);
  return {
    mode: cd ? (cd.state === 'live' ? 'showtime' : 'countdown') : 'normal',
    cd: cd ? cd.sign.title + ' @ ' + S.fmtTime(cd.at) : null,
    chip: ch ? ch.sign.title + ' @ ' + S.fmtTime(ch.at) : null,
    kicker: ch ? S.dayWord(ch.at, now) : null
  };
}

/* now (ET wall) -> expected. `cd`/`chip` are substrings of the title (or null = none). */
const SETS = {};
SETS['2026-09'] = [
  ['2026-09-05T09:00', { mode: 'countdown', cd: 'College Gameday', chip: 'College Gameday', kicker: 'TODAY' }],
  ['2026-09-05T12:00', { mode: 'countdown', cd: 'Lord of the Rings', chip: 'Lord of the Rings', kicker: 'TONIGHT' }],
  ['2026-09-05T15:00', { mode: 'countdown', cd: 'Lord of the Rings', chip: 'Lord of the Rings', kicker: 'TONIGHT' }],
  ['2026-09-05T18:59', { mode: 'countdown', cd: 'Lord of the Rings', chip: 'Lord of the Rings', kicker: 'TONIGHT' }],
  ['2026-09-05T19:00', { mode: 'showtime',  cd: 'Lord of the Rings', chip: 'Lord of the Rings', kicker: 'TONIGHT' }],
  ['2026-09-05T19:01', { mode: 'showtime',  cd: 'Lord of the Rings', chip: 'Lord of the Rings', kicker: 'TONIGHT' }],
  ['2026-09-05T21:59', { mode: 'showtime',  cd: 'Lord of the Rings', chip: 'Lord of the Rings', kicker: 'TONIGHT' }],
  ['2026-09-05T22:00', { mode: 'overnight' }],
  ['2026-09-06T06:00', { mode: 'countdown', cd: 'Wicked', chip: 'Wicked', kicker: 'TONIGHT' }],
  ['2026-09-06T19:59', { mode: 'countdown', cd: 'Wicked', chip: 'Wicked', kicker: 'TONIGHT' }],
  ['2026-09-06T20:00', { mode: 'showtime',  cd: 'Wicked', chip: 'Wicked', kicker: 'TONIGHT' }],
  ['2026-09-06T20:01', { mode: 'showtime',  cd: 'Wicked', chip: 'Wicked', kicker: 'TONIGHT' }],
  ['2026-09-06T22:00', { mode: 'overnight' }],
  ['2026-09-07T05:59', { mode: 'overnight' }],
  ['2026-09-07T06:00', { mode: 'countdown', cd: 'Shrek', chip: 'Shrek', kicker: 'TONIGHT' }],
  ['2026-09-08T08:19', { mode: 'normal',    cd: null, chip: null }],                       /* Patriots 36h+ out */
  ['2026-09-08T08:21', { mode: 'countdown', cd: 'Patriots at Seahawks', chip: null }],    /* inside 36h, not today -> no chip */
  ['2026-09-09T20:19', { mode: 'countdown', cd: 'Patriots at Seahawks', chip: 'Patriots at Seahawks', kicker: 'TONIGHT' }],
  ['2026-09-09T20:20', { mode: 'showtime',  cd: 'Patriots at Seahawks', chip: 'Patriots at Seahawks', kicker: 'TONIGHT' }],
  ['2026-09-10T09:00', { mode: 'countdown', cd: '49ers at Rams', chip: '49ers at Rams', kicker: 'TONIGHT' }],
  ['2026-09-13T10:00', { mode: 'countdown', cd: 'NFL Sundays @ Jade @ 1:00 PM', chip: 'NFL Sundays', kicker: 'TODAY' }],
  ['2026-09-13T13:00', { mode: 'countdown', cd: 'NFL Sundays @ Jade @ 4:25 PM', chip: 'NFL Sundays @ Jade @ 4:25 PM', kicker: 'TODAY' }],
  ['2026-09-13T18:00', { mode: 'countdown', cd: 'NFL Sundays @ Jade @ 8:20 PM', chip: 'NFL Sundays @ Jade @ 8:20 PM', kicker: 'TONIGHT' }],
  ['2026-09-13T21:00', { mode: 'showtime',  cd: 'NFL Sundays @ Jade @ 8:20 PM', chip: 'NFL Sundays', kicker: 'TONIGHT' }],
  ['2026-09-15T12:00', { mode: 'normal',    cd: null, chip: null }],                       /* Tuesday in the Gameday window: nothing today, TNF Thu 56h out */
  ['2026-09-16T08:14', { mode: 'normal',    cd: null, chip: null }],                       /* TNF Thu 8:15 PM is 36h01m out */
  ['2026-09-16T08:16', { mode: 'countdown', cd: 'Thursday & Monday Night Football', chip: null }],
  ['2026-09-19T14:00', { mode: 'countdown', cd: 'Florida State at Alabama + Florida at Auburn @ 3:30 PM', chip: 'Florida State', kicker: 'TODAY' }],
  ['2026-09-19T15:30', { mode: 'countdown', cd: 'Florida State at Alabama + Florida at Auburn @ 7:00 PM', chip: 'Florida State', kicker: 'TONIGHT' }],
  ['2026-09-19T19:00', { mode: 'showtime',  cd: 'Florida State at Alabama + Florida at Auburn @ 7:00 PM', chip: 'Florida State', kicker: 'TONIGHT' }],
  ['2026-09-26T11:00', { mode: 'countdown', cd: 'College Gameday', chip: 'College Gameday', kicker: 'TODAY' }],
  ['2026-09-26T12:00', { mode: 'countdown', cd: 'Wonder Woman', chip: 'Wonder Woman', kicker: 'TONIGHT' }],
  ['2026-08-23T09:00', { mode: 'showtime',  cd: 'F1 Dutch Grand Prix', chip: 'F1 Dutch Grand Prix', kicker: 'TODAY' }]
];
SETS['2026-12'] = [
  ['2026-12-01T09:00', { mode: 'normal',    cd: null, chip: null }],                       /* TNF Thu 8:15 PM is 59h out */
  ['2026-12-02T08:14', { mode: 'normal',    cd: null, chip: null }],                       /* 36h01m out */
  ['2026-12-02T08:16', { mode: 'countdown', cd: 'Chiefs at Rams', chip: null }],          /* one-shot beats the Prime Time series airing at the same time */
  ['2026-12-03T12:00', { mode: 'countdown', cd: 'Chiefs at Rams @ 8:15 PM', chip: 'Chiefs at Rams', kicker: 'TONIGHT' }],
  ['2026-12-03T20:30', { mode: 'showtime',  cd: 'Chiefs at Rams', chip: 'Chiefs at Rams', kicker: 'TONIGHT' }],   /* live tie -> one-shot */
  ['2026-12-03T22:00', { mode: 'overnight' }],
  ['2026-12-04T06:00', { mode: 'countdown', cd: 'The Polar Express', chip: 'The Polar Express', kicker: 'TONIGHT' }],
  ['2026-12-05T09:00', { mode: 'countdown', cd: 'Championship Saturday @ 12:00 PM', chip: 'Championship Saturday', kicker: 'TODAY' }],
  ['2026-12-05T13:00', { mode: 'countdown', cd: 'Championship Saturday @ 4:00 PM', chip: 'Championship Saturday @ 4:00 PM', kicker: 'TODAY' }],
  ['2026-12-05T17:00', { mode: 'countdown', cd: 'Last Christmas @ 7:30 PM', chip: 'Last Christmas', kicker: 'TONIGHT' }],
  ['2026-12-05T19:45', { mode: 'showtime',  cd: 'Last Christmas', chip: 'Last Christmas', kicker: 'TONIGHT' }],
  ['2026-12-06T10:00', { mode: 'countdown', cd: 'NFL Sundays @ Jade @ 1:00 PM', chip: 'NFL Sundays', kicker: 'TODAY' }],
  ['2026-12-06T13:30', { mode: 'countdown', cd: 'NFL Sundays @ Jade @ 4:05 PM', chip: 'NFL Sundays @ Jade @ 4:05 PM', kicker: 'TODAY' }],
  ['2026-12-06T16:30', { mode: 'countdown', cd: 'Texans at Steelers @ 8:20 PM', chip: 'Texans at Steelers', kicker: 'TONIGHT' }],
  ['2026-12-07T21:00', { mode: 'showtime',  cd: 'Cowboys at Seahawks', chip: 'Cowboys at Seahawks', kicker: 'TONIGHT' }],
  ['2026-12-08T12:00', { mode: 'normal',    cd: null, chip: null }],                       /* Tuesday: TNF Thu is 56h out */
  ['2026-12-09T08:16', { mode: 'countdown', cd: 'Vikings at Patriots', chip: null }],
  ['2026-12-11T19:00', { mode: 'countdown', cd: 'The Nightmare Before Christmas @ 8:55 PM', chip: 'The Nightmare Before Christmas', kicker: 'TONIGHT' }],
  ['2026-12-12T12:00', { mode: 'countdown', cd: 'Army vs Navy @ 3:00 PM', chip: 'Army vs Navy', kicker: 'TODAY' }],
  ['2026-12-12T16:00', { mode: 'countdown', cd: 'Knicks at Heat @ 8:30 PM', chip: 'Knicks at Heat', kicker: 'TONIGHT' }],
  ['2026-12-16T06:29', { mode: 'normal',    cd: null, chip: null }],                       /* party (6:30 PM Thu) is 36h01m out */
  ['2026-12-16T06:31', { mode: 'countdown', cd: 'Jade Holiday Party', chip: null }],      /* 35h59m out */
  ['2026-12-17T12:00', { mode: 'countdown', cd: 'Jade Holiday Party @ 6:30 PM', chip: 'Jade Holiday Party', kicker: 'TONIGHT' }],
  ['2026-12-17T18:30', { mode: 'countdown', cd: 'The Christmas Chronicles @ 8:45 PM', chip: 'The Christmas Chronicles', kicker: 'TONIGHT' }],   /* party has started: the movie after it is next */
  ['2026-12-17T20:50', { mode: 'showtime',  cd: 'The Christmas Chronicles', chip: 'The Christmas Chronicles', kicker: 'TONIGHT' }],
  ['2026-12-18T09:00', { mode: 'countdown', cd: 'Elf @ 7:00 PM', chip: 'Elf', kicker: 'TONIGHT' }],
  ['2026-12-19T09:00', { mode: 'countdown', cd: 'College Football @ Jade @ 12:00 PM', chip: 'College Football', kicker: 'TODAY' }],
  ['2026-12-19T13:00', { mode: 'countdown', cd: 'The Muppet Christmas Carol @ 7:00 PM', chip: 'Muppet', kicker: 'TONIGHT' }],
  ['2026-12-21T19:00', { mode: 'countdown', cd: 'Patriots at Chiefs @ 8:15 PM', chip: 'Patriots at Chiefs', kicker: 'TONIGHT' }],
  ['2026-12-24T12:00', { mode: 'countdown', cd: 'Home Alone @ 3:45 PM', chip: 'Home Alone @ 3:45 PM', kicker: 'TODAY' }],
  ['2026-12-24T16:00', { mode: 'countdown', cd: 'Home Alone 2', chip: 'Home Alone 2', kicker: 'TONIGHT' }],
  ['2026-12-24T20:30', { mode: 'showtime',  cd: 'Texans at Eagles', chip: 'Texans at Eagles', kicker: 'TONIGHT' }],
  ['2026-12-25T09:00', { mode: 'countdown', cd: 'Klaus @ 1:00 PM', chip: 'Klaus', kicker: 'TODAY' }],
  ['2026-12-25T15:00', { mode: 'countdown', cd: 'Christmas Day Football @ 4:30 PM', chip: 'Christmas Day Football', kicker: 'TODAY' }],
  ['2026-12-25T21:00', { mode: 'showtime',  cd: 'Christmas Day Football @ 8:15 PM', chip: 'Christmas Day Football', kicker: 'TONIGHT' }],
  ['2026-12-26T09:00', { mode: 'countdown', cd: "National Lampoon's Christmas Vacation @ 7:00 PM", chip: 'Christmas Vacation', kicker: 'TONIGHT' }],
  ['2026-12-27T13:30', { mode: 'countdown', cd: 'NFL Sundays @ Jade @ 4:25 PM', chip: 'NFL Sundays', kicker: 'TODAY' }],
  ['2026-12-29T12:00', { mode: 'countdown', cd: 'College Football @ Jade @ 7:30 PM', chip: null }],
  ['2026-12-31T12:00', { mode: 'countdown', cd: 'Ravens at Bengals @ 8:15 PM', chip: 'Ravens at Bengals', kicker: 'TONIGHT' }],
  ['2026-12-31T22:00', { mode: 'overnight' }],
  ['2027-01-01T09:00', { mode: 'normal',    cd: null, chip: null }]
];
const months = new Set();
pl.signs.forEach(s => S.timesOf(s).forEach(t => months.add(t.slice(0, 7))));
const ROWS = [].concat(...Object.keys(SETS).filter(m => months.has(m)).map(m => SETS[m]));
if (!ROWS.length) { console.log('FAIL no acceptance table for playlist months ' + [...months].sort().join(', ') + ' (add one to SETS)'); process.exit(1); }

let bad = 0;
const has = (got, want) => (want === null ? got === null : got !== null && got.indexOf(want) >= 0);
ROWS.forEach(([now, exp]) => {
  const got = state(now), problems = [];
  if (got.mode !== exp.mode) problems.push('mode ' + got.mode + ' != ' + exp.mode);
  if (exp.mode !== 'overnight') {
    if (!has(got.cd, exp.cd)) problems.push('countdown ' + JSON.stringify(got.cd) + ' !~ ' + JSON.stringify(exp.cd));
    if (!has(got.chip, exp.chip)) problems.push('chip ' + JSON.stringify(got.chip) + ' !~ ' + JSON.stringify(exp.chip));
    if (exp.kicker && got.kicker !== exp.kicker) problems.push('kicker ' + got.kicker + ' != ' + exp.kicker);
  }
  const line = now.replace('T', ' ') + '  ' + got.mode.padEnd(9) + ' cd=' + (got.cd || '—').padEnd(48) + ' chip=' + (got.kicker ? got.kicker + ' · ' : '') + (got.chip || '—');
  if (problems.length) { bad++; console.log('FAIL ' + line + '\n      ' + problems.join('; ')); }
  else console.log('ok   ' + line);
});

/* Series signs must never present as a one-shot that already happened. */
pl.signs.forEach(s => {
  if (s.series && (s.at || !(s.airings && s.airings.length) || !s.cadence)) { bad++; console.log('FAIL series sign ' + s.file + ' needs airings + cadence and no at'); }
  if (!s.series && !s.at && !(s.airings && s.airings.length)) { bad++; console.log('FAIL sign ' + s.file + ' has no time at all'); }
});
['overnight_mains', 'overnight_banners'].forEach(k => { if (k in pl) { bad++; console.log('FAIL dead playlist key ' + k); } });

/* Every sign the playlist names must have its art in both panes. */
const fs = require('fs'), path = require('path');
const need = (dir, f) => { if (!fs.existsSync(path.join(__dirname, 'signs', dir, f))) { bad++; console.log('FAIL missing signs/' + dir + '/' + f); } };
pl.signs.forEach(s => { need('main_signs', s.file); need('side_banners', s.file); });
(pl.general_mains || []).forEach(g => need('general_mains', typeof g === 'string' ? g : g.file));
(pl.general_banners || []).forEach(g => need('general_banners', typeof g === 'string' ? g : g.file));

/* Holiday season layer (season.json): same module, so the preview and the screen agree. */
try {
  const se = JSON.parse(require('fs').readFileSync(__dirname + '/season.json', 'utf8'));
  if (se.id === 'holidays-2026') {
    const first = (now, v) => { const c = S.seasonCards(se, now).filter(x => x.v === v)[0]; return c ? (c.num != null ? c.num + ' ' + c.label : c.title) : null; };
    const SE = [
      ['on  11-30', S.seasonOn(se, '2026-11-30T14:00'), false],
      ['on  12-01', S.seasonOn(se, '2026-12-01T00:00'), true],
      ['hearth 12-10 night', S.seasonHearth(se, '2026-12-10T23:00'), true],
      ['cards 12-10', S.seasonCards(se, '2026-12-10T14:00').length, 3],
      ['count 12-10', first('2026-12-10T14:00', 'count'), '15 days until Christmas'],
      ['count 12-24', first('2026-12-24T09:00', 'count'), 'Christmas Eve'],
      ['count 12-25', first('2026-12-25T09:00', 'count'), 'Merry Christmas'],
      ['count 12-31', first('2026-12-31T09:00', 'count'), '1 day until 2027'],
      ['count 01-01', first('2027-01-01T09:00', 'count'), 'Happy New Year'],
      ['xmas  12-26', first('2026-12-26T09:00', 'christmas'), 'Happy New Year'],
      ['on  01-01', S.seasonOn(se, '2027-01-01T23:59'), true],
      ['on  01-02', S.seasonOn(se, '2027-01-02T00:00'), false],
      ['cards 01-02', S.seasonCards(se, '2027-01-02T14:00').length, 0]
    ];
    SE.forEach(([name, got, want]) => { const ok = got === want; if (!ok) bad++; console.log((ok ? 'ok  ' : 'FAIL') + ' season ' + name + '  ' + JSON.stringify(got) + (ok ? '' : '  (want ' + JSON.stringify(want) + ')')); });
  }
} catch (e) { console.log('season.json not checked: ' + e.message); }

console.log('\nTZ=' + (process.env.TZ || 'system') + ' · venue ' + S.TZ + ' (Intl ' + (S.TZ_OK ? 'ok' : 'UNAVAILABLE — device clock fallback') + ') · ' + (ROWS.length - bad) + '/' + ROWS.length + ' rows as expected');
process.exit(bad ? 1 : 0);
