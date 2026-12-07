/**
 * check-labels-ui -- barcode labels for new stock, and the barcode as RENDERED on the label.
 *
 *     node scripts/check-labels-ui.mjs
 *
 * Picks an item, asks for three labels, and reads back what the page drew: the name, the code, the
 * MRP line, the paper size the print rule asks for -- and the barcode, decoded from the SVG actually
 * on the label by zxing's own Code 128 reader, the one the camera scanner uses.
 */
import { createRequire } from 'node:module';
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, call, ok, finish } from './lib/pos.mjs';

const require = createRequire(import.meta.url);
const { Code128Reader, BitArray } = require('@zxing/library');

console.log('\ncheck-labels-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
// The label carries the item's own barcode when it has one, else its code -- whichever a scan looks up.
const cot = (await call('owner', 'GET', '/sales/items?q=COT-010')).items.find(i => i.code === 'COT-010');
const expected = cot.barcode || cot.code;
try {
  await signIn(page, 'owner', '/items'); // the item list, and so labels, are the owner's
  await page.getByRole('link', { name: 'Print barcode labels' }).click();
  await page.getByLabel('Find an item to label').fill('COT-010');
  await page.getByRole('button', { name: /^Add / }).first().click();
  await page.getByLabel(/How many labels for/).fill('3');
  await page.waitForTimeout(300);
  ok('three labels on the sheet', (await page.locator('.label-sheet .label').count()) === 3);
  const t = await page.locator('.label-sheet .label').first().innerText();
  ok('each names the item, what its barcode says, and the MRP inclusive of all taxes', t.includes(cot.name) && t.includes(expected) && /MRP ₹1,299/.test(t) && t.includes('incl. of all taxes'), t.split(String.fromCharCode(10)).join(' | '));
  ok('the print button says how many', (await page.getByRole('button', { name: 'Print 3 labels' }).count()) === 1);

  // Decode what was DRAWN: the rects on the first label, back into a row of pixels, read by zxing.
  const rects = await page.locator('.label-sheet .label').first().locator('svg g rect').evaluateAll(rs => rs.map(r => [Number(r.getAttribute('x')), Number(r.getAttribute('width'))]));
  const total = await page.locator('.label-sheet .label').first().locator('svg').evaluate(s => Number(s.getAttribute('viewBox').split(' ')[2]));
  const row = new BitArray(total * 3);
  for (const [x, w] of rects) for (let k = x * 3; k < (x + w) * 3; k++) row.set(k);
  let read = null;
  try { read = new Code128Reader().decodeRow(0, row, new Map()).getText(); } catch (e) { read = `unreadable: ${e?.constructor?.name}`; }
  ok(`the barcode drawn on the label scans as ${expected} -- the item's own barcode, which the till looks up`, read === expected, read);
  const box = await page.locator('.label-sheet .label').first().locator('svg').boundingBox();
  ok('and it fills its strip rather than a default 300 x 150 box', box && box.height < 60 && box.width > 100, JSON.stringify(box));

  const css = await page.locator('style').evaluateAll(ss => ss.map(s => s.textContent).join(' '));
  ok('a label roll prints at 50 x 25 mm', css.includes('size: 50mm 25mm'));
  await page.getByRole('radio', { name: /A4 sheet/ }).click();
  const css2 = await page.locator('style').evaluateAll(ss => ss.map(s => s.textContent).join(' '));
  ok('A4 label paper: three across, A4 page', css2.includes('size: A4') && (await page.locator('.label-sheet').getAttribute('data-layout')) === 'A4');

  // 25 Nov (owner: nothing may depend on another module): a shop connected to Inventory prints its labels
  // here too -- a boutique-run shop has no Inventory login.
  await page.route('**/api/v1/shop', async route => {
    const res = await route.fetch(); const json = await res.json();
    json.data.inventoryConnected = true;
    await route.fulfill({ response: res, json });
  });
  await page.goto(page.url().replace(/\/labels.*$/, '/labels'), { waitUntil: 'networkidle' });
  const told = await page.locator('body').innerText();
  ok('a connected shop prints its labels here too, not sent to Inventory',
    !told.includes('printed in Inventory') && (await page.getByLabel('Find an item to label').count()) === 1);
  await page.getByLabel('Find an item to label').fill('COT-010');
  await page.getByRole('button', { name: /^Add / }).first().click();
  ok('...and adding an item draws its label with the shop\'s name (no crash)',
    await page.locator('.label-sheet .label').first().isVisible().catch(() => false) && !(await page.getByText('This screen ran into a problem').count()));
} finally {
  await browser.close();
}
finish();
