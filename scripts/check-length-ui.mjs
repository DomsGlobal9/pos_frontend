/**
 * Selling cloth by the metre at the till (16 Nov), with real clicks: picking cloth asks how much, the
 * quick lengths and a typed one (taken to the nearest step), the bill line in metres, − / + by one cut,
 * and the bill saved in centimetres.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, db, ok, eq, finish, eventually } from './lib/pos.mjs';

console.log('\ncheck-length-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const run = Date.now().toString(36).slice(-5).toUpperCase();
const code = `SILK-${run}`;
// Rs 450 a metre is 450 paise a centimetre; cut in 25 cm steps; 22.75 m in stock.
db(`await p.item.create({ data: { clientId: 'dev-shop', code: args[0], name: 'Maroon raw silk ' + args[0], pricePaise: 450, taxRate: 5, hsn: '5007', soldBy: 'METRE', unitFactor: 100, minCut: 25, cachedQty: 2275, cachedQtyAt: new Date() } });`, code);
const basketText = () => page.locator('main').innerText();

try {
  await signIn(page, 'cashier', '/sell');
  await page.getByLabel('Find an item').fill(code);
  await page.getByLabel('Find an item').press('Enter');
  const sheet = page.getByRole('dialog', { name: /How much/ });
  await sheet.waitFor({ timeout: 10_000 });
  ok('picking cloth asks how much', true);
  ok('it shows the price a metre, the cut and what is left in metres',
    /₹450 \/ m · cut in steps of 0\.25 m · 22\.75 m left/.test(await sheet.innerText()), (await sheet.innerText()).slice(0, 200));

  await sheet.getByRole('button', { name: 'Add 2.50 m' }).click();
  await eventually(async () => /2\.50 m/.test(await basketText()), 5000);
  ok('one tap on 2.50 m: the line reads 2.50 m at ₹450 / m, ₹1,125', /2\.50 m/.test(await basketText()) && /₹450 \/ m/.test(await basketText()) && /₹1,125/.test(await basketText()));

  await page.getByRole('button', { name: 'One more' }).first().click();
  await eventually(async () => /2\.75 m/.test(await basketText()), 5000);
  ok('+ adds one cut: 2.75 m', /2\.75 m/.test(await basketText()));
  await page.getByRole('button', { name: 'One less' }).first().click();
  await page.getByRole('button', { name: 'One less' }).first().click();
  await eventually(async () => /2\.25 m/.test(await basketText()), 5000);
  ok('− takes one cut off: 2.25 m', /2\.25 m/.test(await basketText()));

  // A typed length goes to the nearest step, and says so.
  await page.getByLabel('Find an item').fill(code);
  await page.getByLabel('Find an item').press('Enter');
  await sheet.waitFor();
  await sheet.getByLabel('Length in m').fill('1.3');
  ok('a typed 1.3 m is taken to 1.25 m, said out loud', /1\.25 m: cut in steps of 0\.25 m/.test(await sheet.innerText()), await sheet.innerText());
  await sheet.getByRole('button', { name: 'Add 1.25 m' }).click();
  await eventually(async () => /3\.50 m/.test(await basketText()), 5000);
  ok('added to the same line: 2.25 m + 1.25 m = 3.50 m', /3\.50 m/.test(await basketText()));

  ok('the bill counts a length as one item, not 350', /1 line · 1 item\b/.test(await basketText()), (await basketText()).match(/\d+ lines? · \d+ items?/)?.[0]);

  // The basket the till keeps holds centimetres, which is what the bill and Inventory take.
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []);
  const line = saved.find(l => l.code === code);
  eq('kept as 350 cm with its unit', [line?.qty, line?.unit?.soldBy, line?.unit?.minCut], [350, 'METRE', 25]);

  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByRole('button', { name: 'Cash', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await page.getByRole('button', { name: 'Next sale' }).waitFor({ timeout: 15_000 });
  const receipt = await page.locator('body').innerText();
  ok('the receipt says 3.50 m × ₹450 / m', /3\.50 m × ₹450 \/ m/.test(receipt), receipt.split('\n').filter(l => / m /.test(l)).join(' | '));
  const billed = db(`return (await p.saleLine.findFirst({ where: { item: { code: args[0] } }, orderBy: { id: 'desc' }, select: { qty: true, unitPricePaise: true, lineTotalPaise: true, soldBy: true } }));`, code);
  eq('the bill holds 350 cm × 450 = ₹1,575, sold by the metre', [billed?.qty, billed?.unitPricePaise, billed?.lineTotalPaise, billed?.soldBy], [350, 450, 157500, 'METRE']);
} catch (error) {
  ok('the run finished', false, error.stack);
} finally {
  await browser.close();
  finish();
}
