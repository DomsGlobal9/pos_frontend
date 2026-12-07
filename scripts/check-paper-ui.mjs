/**
 * The paper a device prints on (POS-DEV-002), on every printout -- not only the bill.
 *
 * 14 Oct: a till set to 58 mm printed credit notes and estimates 80 mm wide (the totals ran off the
 * paper), and the bill itself kept the width it had when the till loaded.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, db, call, ok, finish } from './lib/pos.mjs';

console.log('\ncheck-paper-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const sale = db(`return (await p.sale.findFirst({ where: { clientId: 'dev-shop', status: 'COMPLETED' }, orderBy: { createdAt: 'desc' }, select: { id: true } })).id`);
const note = db(`return (await p.return.findFirst({ where: { clientId: 'dev-shop' }, orderBy: { createdAt: 'desc' }, select: { id: true } })).id`);
const mm = (px) => Math.round(px * 25.4 / 96);

try {
  await signIn(page, 'owner', `/bills/${sale}`);
  for (const width of [80, 58]) {
    // A manager sets this device's paper (the Devices screen's call); the till hears it on check-in.
    const device = await page.evaluate(() => JSON.parse(localStorage.getItem('pos.device.v1')).id);
    await call('owner', 'PATCH', `/devices/${device}`, { paperWidthMm: width });
    await page.evaluate((w) => {
      const d = JSON.parse(localStorage.getItem('pos.device.v1') ?? '{}');
      localStorage.setItem('pos.device.v1', JSON.stringify({ ...d, paperWidthMm: w }));
    }, width);
    for (const [what, path] of [['bill', `/bills/${sale}`], ['credit note', `/returns/${note}`]]) {
      await page.goto(`${WEB}${path}`, { waitUntil: 'networkidle' });
      await page.locator('.receipt').first().waitFor();
      await page.emulateMedia({ media: 'print' });
      const got = mm(await page.locator('.receipt').first().evaluate(e => e.getBoundingClientRect().width));
      ok(`a ${width} mm device prints the ${what} ${width} mm wide`, got === width, `${got} mm`);
      const spill = await page.locator('.receipt').first().evaluate(e => {
        const edge = e.getBoundingClientRect().right + 1;
        return [...e.querySelectorAll('*')].filter(x => x.getBoundingClientRect().right > edge).map(x => x.textContent.trim().slice(0, 30)).slice(0, 3);
      });
      ok(`  …and nothing on it runs off the paper`, spill.length === 0, JSON.stringify(spill));
      await page.emulateMedia({ media: 'screen' });
    }
  }
} finally {
  await browser.close();
}
finish();
