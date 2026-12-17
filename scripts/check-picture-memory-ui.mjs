/**
 * check-picture-memory-ui (17 Dec) -- "not enough memory" on Android. Item photos from Inventory are up to 3000 px,
 * about 36 MB each once unpacked. The till's lists must hold small copies only.
 *
 *     node scripts/check-picture-memory-ui.mjs      (local stack: vite on 5175, API on 4007)
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, ok, eq, finish, db } from './lib/pos.mjs';

console.log('\ncheck-picture-memory-ui\n');
const run = Math.random().toString(36).slice(2, 7).toUpperCase();
const HOST = 'https://pictures.example.test';
db(`
  const [run, host] = args;
  for (let i = 1; i <= 6; i++) await p.item.create({ data: { clientId: 'dev-shop', code: 'PIC' + i + '-' + run,
    name: 'Photo saree ' + run + ' ' + i, pricePaise: 100000, taxRate: 5, hsn: '5007', cachedQty: 3,
    imageUrl: host + '/' + (i === 6 ? 'missing' : 'p' + i + '-' + run) + '.jpg' } });
  return 1;
`, run, HOST);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, serviceWorkers: 'block' });
const page = await context.newPage();
let photo;
await context.route(`${HOST}/**`, route => route.request().url().includes('missing')
  ? route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' })
  : route.fulfill({ status: 200, contentType: 'image/jpeg', headers: { 'access-control-allow-origin': '*' }, body: photo }));
const decoded = () => page.evaluate(() => [...document.images].reduce((n, i) => n + i.naturalWidth * i.naturalHeight * 4, 0));

try {
  photo = Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 3000; c.height = 3000;
    const g = c.getContext('2d'); g.fillStyle = '#933'; g.fillRect(0, 0, 3000, 3000);
    return c.toDataURL('image/jpeg', 0.8).split(',')[1];
  }), 'base64');

  await signIn(page, 'cashier', '/sell');
  const find = page.getByLabel('Find an item');
  const list = page.getByRole('listbox', { name: 'Matches' });
  const search = async () => {
    await find.fill(`Photo saree ${run}`);
    await list.waitFor({ timeout: 10_000 });
    await page.waitForFunction(() => [...document.querySelectorAll('[role=option] img')]
      .filter(i => i.src.startsWith('data:') && i.complete && i.naturalWidth).length === 5, null, { timeout: 20_000 });
  };
  await search();
  const sizes = await list.locator('img[src^="data:"]').evaluateAll(all => all.map(i => i.naturalWidth));
  eq('five photos are shown as 96 px copies', sizes.join(), '96,96,96,96,96');
  ok('all pictures on screen together unpack to under 2 MB', await decoded() < 2e6, `${await decoded()} bytes`);
  ok('a photo that cannot be fetched is left to the browser', await list.locator(`img[src="${HOST}/missing.jpg"]`).count() === 1);

  let fetched = 0;
  page.on('request', r => { if (r.url().startsWith(HOST) && !r.url().includes('missing')) fetched++; });
  for (let i = 0; i < 15; i++) { await find.fill(''); await search(); }
  eq('15 searches later no photo was opened again', fetched, 0);
  ok('...and it is still under 2 MB', await decoded() < 2e6);
} finally {
  await browser.close();
  db(`const [run] = args; await p.item.updateMany({ where: { clientId: 'dev-shop', code: { endsWith: run } }, data: { active: false } }); return 1;`, run);
}
finish();
