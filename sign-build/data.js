// December 2026 sign data — mirrors claude/DECEMBER-2026-DRAFT-SCHEDULE.md (rev 4) + party moved to 6–8 PM.
const MOVIE_MONTH = 'JADE CHRISTMAS MONTH';
const MARATHON = 'CHRISTMAS WEEK MARATHON';

const movies = [
  { csv: 'The Polar Express', year: 2004, rating: 'G', date: '2026-12-04', time: '7:00 PM', art: 'polar_express', k1: MOVIE_MONTH, k2: 'FAMILY NIGHT', title: 'The Polar Express' },
  { csv: 'Last Christmas', year: 2019, rating: 'PG-13', date: '2026-12-05', time: '7:30 PM', art: 'last_christmas', k1: MOVIE_MONTH, k2: 'ROMANCE NIGHT', title: 'Last Christmas' },
  { csv: "It's a Wonderful Life", year: 1946, rating: 'PG', date: '2026-12-11', time: '6:30 PM', art: 'wonderful_life', bgpos: 'right center', dateBreak: true, k1: MOVIE_MONTH, k2: 'DOUBLE FEATURE · FIRST SHOW', title: 'It’s a Wonderful Life' },
  { csv: 'The Nightmare Before Christmas', year: 1993, rating: 'PG', date: '2026-12-11', time: '8:55 PM', art: 'nightmare', k1: MOVIE_MONTH, k2: 'DOUBLE FEATURE · SECOND SHOW', title: 'The Nightmare Before Christmas' },
  { csv: 'Elf', year: 2003, rating: 'PG', date: '2026-12-18', time: '7:00 PM', art: 'elf', k1: MARATHON, k2: 'OPENING NIGHT · FIRST SHOW', title: 'Elf' },
  { csv: 'A Christmas Story', year: 1983, rating: 'PG', date: '2026-12-18', time: '8:45 PM', art: 'christmas_story', k1: MARATHON, k2: 'OPENING NIGHT · SECOND SHOW', title: 'A Christmas Story' },
  { csv: 'The Muppet Christmas Carol', year: 1992, rating: 'G', date: '2026-12-19', time: '7:00 PM', art: 'muppet', k1: MARATHON, k2: 'DOUBLE FEATURE · FIRST SHOW', title: 'The Muppet Christmas Carol' },
  { csv: 'How the Grinch Stole Christmas', year: 2000, rating: 'PG', date: '2026-12-19', time: '8:40 PM', art: 'grinch', k1: MARATHON, k2: 'DOUBLE FEATURE · SECOND SHOW', title: 'How the Grinch Stole Christmas' },
  { csv: 'Miracle on 34th Street', year: 1947, rating: 'NR', date: '2026-12-21', time: '6:30 PM', art: 'miracle', k1: MARATHON, k2: 'BEFORE MONDAY NIGHT FOOTBALL', title: 'Miracle on 34th Street' },
  { csv: 'The Santa Clause', year: 1994, rating: 'PG', date: '2026-12-22', time: '7:00 PM', art: 'santa_clause', k1: MARATHON, k2: 'DOUBLE FEATURE · FIRST SHOW', title: 'The Santa Clause' },
  { csv: 'Scrooged', year: 1988, rating: 'PG-13', date: '2026-12-22', time: '8:45 PM', art: 'scrooged', k1: MARATHON, k2: 'DOUBLE FEATURE · SECOND SHOW', title: 'Scrooged' },
  { csv: 'White Christmas', year: 1954, rating: 'NR', date: '2026-12-23', time: '6:45 PM', art: 'white_christmas', k1: MARATHON, k2: 'DOUBLE FEATURE · FIRST SHOW', title: 'White Christmas' },
  { csv: 'Gremlins', year: 1984, rating: 'PG', date: '2026-12-23', time: '9:00 PM', art: 'gremlins', k1: MARATHON, k2: 'DOUBLE FEATURE · SECOND SHOW', title: 'Gremlins' },
  { csv: 'Home Alone', year: 1990, rating: 'PG', date: '2026-12-24', time: '3:45 PM', art: 'home_alone', k1: MARATHON, k2: 'CHRISTMAS EVE · FIRST SHOW', title: 'Home Alone' },
  { csv: 'Home Alone 2: Lost in New York', year: 1992, rating: 'PG', date: '2026-12-24', time: '5:45 PM', art: 'home_alone_2', k1: MARATHON, k2: 'CHRISTMAS EVE · SECOND SHOW', title: 'Home Alone 2', sub: 'Lost in New York' },
  { csv: 'Klaus', year: 2019, rating: 'PG', date: '2026-12-25', time: '1:00 PM', art: 'klaus', k1: MARATHON, k2: 'CHRISTMAS DAY · FIRST SHOW', title: 'Klaus' },
  { csv: 'Arthur Christmas', year: 2011, rating: 'PG', date: '2026-12-25', time: '2:45 PM', art: 'arthur', k1: MARATHON, k2: 'CHRISTMAS DAY · SECOND SHOW', title: 'Arthur Christmas' },
  { csv: "National Lampoon's Christmas Vacation", year: 1989, rating: 'PG-13', date: '2026-12-26', time: '7:00 PM', art: 'christmas_vacation', k1: MARATHON, k2: 'MARATHON FINALE · FIRST SHOW', pre: 'National Lampoon’s', title: 'Christmas Vacation' },
  { csv: 'The Holiday', year: 2006, rating: 'PG-13', date: '2026-12-26', time: '8:45 PM', art: 'holiday', k1: MARATHON, k2: 'MARATHON FINALE · SECOND SHOW', title: 'The Holiday' },
];

// bg = base colour, glow = radial highlight behind the logo
const T = {
  kc:  { name: 'CHIEFS',    logo: 'nfl_kc',  bg: '#b80d2a', glow: '#e8314a' },
  lar: { name: 'RAMS',      logo: 'nfl_lar', bg: '#00267a', glow: '#1d55c4' },
  min: { name: 'VIKINGS',   logo: 'nfl_min', bg: '#3d1d68', glow: '#6b3fa8' },
  ne:  { name: 'PATRIOTS',  logo: 'nfl_ne',  bg: '#001d40', glow: '#1e4b86' },
  sf:  { name: '49ERS',     logo: 'nfl_sf',  bg: '#8f0000', glow: '#cc2a2a' },
  lac: { name: 'CHARGERS',  logo: 'nfl_lac', bg: '#005e99', glow: '#2b9be0' },
  hou: { name: 'TEXANS',    logo: 'nfl_hou', bg: '#061c2c', glow: '#1f4664' },
  phi: { name: 'EAGLES',    logo: 'nfl_phi', bg: '#003b42', glow: '#11707a' },
  bal: { name: 'RAVENS',    logo: 'nfl_bal', bg: '#1d1260', glow: '#4433a6' },
  cin: { name: 'BENGALS',   logo: 'nfl_cin', bg: '#c93b0c', glow: '#ff6a2e' },
  dal: { name: 'COWBOYS',   logo: 'nfl_dal', bg: '#002868', glow: '#2257b3' },
  sea: { name: 'SEAHAWKS',  logo: 'nfl_sea', bg: '#0b2a40', glow: '#2f6a46' },
  pit: { name: 'STEELERS',  logo: 'nfl_pit', bg: '#141414', glow: '#5c4710' },
  jax: { name: 'JAGUARS',   logo: 'nfl_jax', bg: '#00525f', glow: '#11899a' },
  nyg: { name: 'GIANTS',    logo: 'nfl_nyg', bg: '#081a4d', glow: '#24439a' },
  det: { name: 'LIONS',     logo: 'nfl_det', bg: '#005f94', glow: '#2b98d8' },
  buf: { name: 'BILLS',     logo: 'nfl_buf', bg: '#00296f', glow: '#1f5bc2' },
  gb:  { name: 'PACKERS',   logo: 'nfl_gb',  bg: '#1a2e28', glow: '#3e6a4f' },
  den: { name: 'BRONCOS',   logo: 'nfl_den', bg: '#c9400f', glow: '#ff6d33' },
  nyk: { name: 'KNICKS',    logo: 'nba_ny',  bg: '#00508c', glow: '#2a86d1' },
  mia: { name: 'HEAT',      logo: 'nba_mia', bg: '#7a0025', glow: '#b8173f' },
  army:{ name: 'ARMY',      logo: 'ncaa_army', bg: '#151515', glow: '#5b4c22' },
  navy:{ name: 'NAVY',      logo: 'ncaa_navy', bg: '#001a4a', glow: '#20448f' },
  um:  { name: 'MIAMI',     logo: 'ncaa_miami' },
  wf:  { name: 'WAKE FOREST', logo: 'ncaa_wake' },
  uga: { name: 'GEORGIA',   logo: 'ncaa_georgia' },
  tex: { name: 'TEXAS',     logo: 'ncaa_texas' },
};

const TNF = 'THURSDAY NIGHT FOOTBALL', MNF = 'MONDAY NIGHT FOOTBALL', SNF = 'SUNDAY NIGHT FOOTBALL';
// csv = CSV Title (drives the file name), theme = CSV Theme
const games = [
  { csv: 'Chiefs at Rams',      a: 'kc',  h: 'lar', date: '2026-12-03', time: '8:15 PM', k: TNF, theme: '🏈 NFL Thursday Night Football' },
  { csv: 'Texans at Steelers',  a: 'hou', h: 'pit', date: '2026-12-06', time: '8:20 PM', k: SNF, theme: '🏈 NFL Sunday Night Football' },
  { csv: 'Cowboys at Seahawks', a: 'dal', h: 'sea', date: '2026-12-07', time: '8:15 PM', k: MNF, theme: '🏈 NFL Monday Night Football' },
  { csv: 'Vikings at Patriots', a: 'min', h: 'ne',  date: '2026-12-10', time: '8:15 PM', k: TNF, theme: '🏈 NFL Thursday Night Football' },
  { csv: 'Army vs Navy',        a: 'army', h: 'navy', vs: true, date: '2026-12-12', time: '3:00 PM', k: 'THE ARMY–NAVY GAME', sub: 'COLLEGE FOOTBALL · COURTYARD BIG SCREEN', theme: '🏈 Army–Navy Game' },
  { csv: 'Knicks at Heat',      a: 'nyk', h: 'mia', date: '2026-12-12', time: '8:30 PM', k: 'HEAT BASKETBALL', sub: 'SATURDAY PRIMETIME · COURTYARD BIG SCREEN', theme: '🏀 NBA Saturday Primetime' },
  { csv: 'Bills at Packers',    a: 'buf', h: 'gb',  date: '2026-12-13', time: '8:20 PM', k: SNF, theme: '🏈 NFL Sunday Night Football' },
  { csv: 'Steelers at Jaguars', a: 'pit', h: 'jax', date: '2026-12-14', time: '8:15 PM', k: MNF, theme: '🏈 NFL Monday Night Football' },
  { csv: '49ers at Chargers',   a: 'sf',  h: 'lac', date: '2026-12-17', time: '8:15 PM', k: TNF, theme: '🏈 NFL Thursday Night Football', sub: 'AFTER THE JADE HOLIDAY PARTY · COURTYARD BIG SCREEN' },
  { csv: 'Lions at Vikings',    a: 'det', h: 'min', date: '2026-12-20', time: '8:20 PM', k: SNF, theme: '🏈 NFL Sunday Night Football' },
  { csv: 'Patriots at Chiefs',  a: 'ne',  h: 'kc',  date: '2026-12-21', time: '8:15 PM', k: MNF, theme: '🏈 NFL Monday Night Football' },
  { csv: 'Texans at Eagles',    a: 'hou', h: 'phi', date: '2026-12-24', time: '8:15 PM', k: TNF, theme: '🏈 NFL Thursday Night Football', sub: 'CHRISTMAS EVE · COURTYARD BIG SCREEN' },
  { csv: 'Jaguars at Cowboys',  a: 'jax', h: 'dal', date: '2026-12-27', time: '8:20 PM', k: SNF, theme: '🏈 NFL Sunday Night Football' },
  { csv: 'Giants at Lions',     a: 'nyg', h: 'det', date: '2026-12-28', time: '8:15 PM', k: MNF, theme: '🏈 NFL Monday Night Football' },
  { csv: 'Ravens at Bengals',   a: 'bal', h: 'cin', date: '2026-12-31', time: '8:15 PM', k: TNF, theme: '🏈 NFL Thursday Night Football', sub: 'NEW YEAR’S EVE · COURTYARD BIG SCREEN' },
];

const nflSundays = [
  { date: '2026-12-06', rows: [['1:00', 'CHARGERS AT BUCCANEERS'], ['4:05', 'DOLPHINS AT BRONCOS'], ['8:20', 'TEXANS AT STEELERS']] },
  { date: '2026-12-13', rows: [['1:00', 'BUCCANEERS AT RAVENS'], ['1:00', 'BEARS AT DOLPHINS'], ['4:25', 'CHIEFS AT BENGALS'], ['8:20', 'BILLS AT PACKERS']] },
  { date: '2026-12-20', rows: [['1:00', 'SAINTS AT BUCCANEERS'], ['1:00', 'DOLPHINS AT PACKERS'], ['4:25', 'COWBOYS AT RAMS'], ['8:20', 'LIONS AT VIKINGS']] },
  { date: '2026-12-27', rows: [['1:00', 'CHARGERS AT DOLPHINS'], ['4:25', '49ERS AT CHIEFS'], ['8:20', 'JAGUARS AT COWBOYS']], note: 'BUCS AT FALCONS · DAY & TIME TBD' },
];

const mnf = [['2026-12-07', 'COWBOYS AT SEAHAWKS'], ['2026-12-14', 'STEELERS AT JAGUARS'], ['2026-12-21', 'PATRIOTS AT CHIEFS'], ['2026-12-28', 'GIANTS AT LIONS']];
const tnf = [['2026-12-03', 'CHIEFS AT RAMS'], ['2026-12-10', 'VIKINGS AT PATRIOTS'], ['2026-12-17', '49ERS AT CHARGERS'], ['2026-12-24', 'TEXANS AT EAGLES'], ['2026-12-31', 'RAVENS AT BENGALS']];

const college = [
  { date: '2026-12-05', label: 'CHAMPIONSHIP SATURDAY', rows: [['12:00', 'ACC · MIAMI VS WAKE FOREST'], ['4:00', 'SEC · GEORGIA VS TEXAS']] },
  { date: '2026-12-12', label: 'THE ARMY–NAVY GAME', rows: [['3:00', 'ARMY VS NAVY']] },
  { date: '2026-12-19', label: 'PLAYOFF · FIRST ROUND', rows: [['12:00', 'FIRST-ROUND GAME'], ['', 'MATCHUPS SET SUN DEC 6']] },
  { date: '2026-12-30', label: 'PLAYOFF QUARTERFINAL', rows: [['7:30', 'FIESTA BOWL']] },
];

module.exports = { movies, T, games, nflSundays, mnf, tnf, college };
