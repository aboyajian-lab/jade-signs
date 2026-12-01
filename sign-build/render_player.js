// Render the live player pages at real December moments (venue time via ?at=) for the review.
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const OUT = require('path').join(__dirname, 'review', 'player');
fs.mkdirSync(OUT, { recursive: true });
const B = process.argv[2] || 'http://localhost:8100/';
const CASES = [
  ['p01_dec03_noon_screen',        'screen.html?at=2026-12-03T12:00', 1920, 1080, [5000, 18000]],
  ['p02_dec03_noon_countdown',     'main.html?at=2026-12-03T12:00&demo=countdown', 1920, 1080, [5000]],
  ['p03_dec03_noon_countdown_side','banner.html?at=2026-12-03T12:00&demo=countdown', 442, 1080, [5000]],
  ['p04_dec03_gametime',           'main.html?at=2026-12-03T20:30&demo=countdown', 1920, 1080, [5000]],
  ['p05_dec05_1pm_screen',         'screen.html?at=2026-12-05T13:00', 1920, 1080, [5000]],
  ['p06_dec06_10am_screen',        'screen.html?at=2026-12-06T10:00', 1920, 1080, [5000]],
  ['p07_dec17_noon_party',         'main.html?at=2026-12-17T12:00&demo=countdown', 1920, 1080, [5000]],
  ['p08_dec17_noon_party_side',    'banner.html?at=2026-12-17T12:00&demo=countdown', 442, 1080, [5000]],
  ['p09_dec25_3pm_countdown',      'main.html?at=2026-12-25T15:00&demo=countdown', 1920, 1080, [5000]],
  ['p10_dec01_3pm_screen',         'screen.html?at=2026-12-01T15:00', 1920, 1080, [5000, 18000]],
  ['p11_dec31_11pm_screen',        'screen.html?at=2026-12-31T23:00', 1920, 1080, [7000]]
];
(async () => {
  for (const [name, q, w, h, waits] of CASES) {
    const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
      args: ['--no-sandbox', '--disable-gpu', '--font-render-hinting=none', '--force-color-profile=srgb'] });
    const page = await browser.newPage();
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    await page.goto(B + q, { waitUntil: 'networkidle2', timeout: 60000 }).catch(e => errs.push('goto ' + e.message));
    let t0 = 0;
    for (let i = 0; i < waits.length; i++) {
      await new Promise(r => setTimeout(r, waits[i] - t0)); t0 = waits[i];
      const f = OUT + '/' + name + (waits.length > 1 ? '_' + (i + 1) : '') + '.png';
      await page.screenshot({ path: f });
      const info = await page.evaluate(() => {
        const t = s => { const e = document.querySelector(s); return e ? e.textContent.trim().replace(/\s+/g, ' ') : null; };
        return { cdk: t('.cdk'), cdt: t('.cdt'), when: t('.cdwhen'), chip: [...document.querySelectorAll('.chip.on')].map(c => c.textContent.trim().replace(/\s+/g, ' ')),
                 imgs: [...document.querySelectorAll('.pane img')].filter(i => getComputedStyle(i.closest('.layer1,.layer2') || i).opacity !== '0').map(i => i.getAttribute('src')).slice(0, 4) };
      });
      console.log(name, i + 1, JSON.stringify(info), errs.length ? 'ERR ' + errs.join(' | ') : '');
    }
    await browser.close();
  }
})();
