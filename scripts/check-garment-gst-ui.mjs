/**
 * check-garment-gst-ui (16 Dec) -- GST on readymade clothes, as a cashier and an owner see it: the discount box says
 * how a discount changes the rate when the bill has clothes (and not otherwise); Items says "5% or 18% GST by price"
 * for a garment and its own rate for anything else; a kurta at Rs 2,800 is charged 18% and its bill says why in
 * Inventory's words. Caught 16 Dec evening: the server dropped the rule before it reached the till, so none of this
 * showed although the money was right.
 *
 *     node scripts/check-garment-gst-ui.mjs        (local stack: vite on 5175, API on 4007)
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, ok, finish, db, noRawErrors } from './lib/pos.mjs';

console.log('\ncheck-garment-gst-ui\n');
const HOW = 'Clothes: 5% if one piece is ₹2,500 or less before GST, 18% above. A discount can lower the rate. Sarees and cloth: always 5%.'
const run = Math.random().toString(36).slice(2, 7).toUpperCase();
const before = db(`return p.shopSettings.findUnique({ where: { clientId: 'dev-shop' }, select: { gstRegistration: true, gstin: true } })`);
const ids = db(`
  const [run] = args;
  await p.shopSettings.update({ where: { clientId: 'dev-shop' }, data: { gstRegistration: 'REGULAR', gstin: (await p.shopSettings.findUnique({ where: { clientId: 'dev-shop' } })).gstin ?? '29ABCDE1234F1Z5' } });
  const mk = (code, name, price, extra) => p.item.create({ data: { clientId: 'dev-shop', code: code + '-' + run, name: name + ' ' + run, pricePaise: price, taxRate: 18, hsn: '6211', cachedQty: 5, ...extra } });
  const slab = { taxSlabbed: true, taxLowRate: 5, taxHighRate: 18, taxThresholdPaise: 250000 };
  return [(await mk('KUR', 'Kurta', 280000, slab)).id, (await mk('BAG', 'Bag', 90000, {})).id];
`, run);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const find = () => page.getByLabel('Find an item');
const add = async (code, name) => {
  await find().fill(`${code}-${run}`); await find().press('Enter');
  await page.getByRole('button', { name: `Remove ${name} ${run}` }).first().waitFor({ timeout: 10_000 });
};
const discountBox = async () => {
  await page.getByRole('button', { name: 'Discount', exact: true }).click();
  const box = page.locator('.ask-panel');
  await box.waitFor({ timeout: 10_000 });
  const text = await box.innerText();
  await page.keyboard.press('Escape');
  await box.waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => {});
  return text;
};

try {
  await signIn(page, 'owner', '/sell');

  await add('BAG', 'Bag');
  ok('a bill with no clothes: the discount box says nothing about clothes', !(await discountBox()).includes('Clothes:'));

  await add('KUR', 'Kurta');
  const said = await discountBox();
  ok('a bill with a kurta: the discount box says how the rate works', said.includes(HOW), said.slice(0, 300));

  await page.getByRole('button', { name: 'Take payment', exact: true }).click();
  await page.getByRole('button', { name: 'Complete sale', exact: true }).click();
  await page.getByRole('button', { name: /Next sale/ }).waitFor({ timeout: 15_000 });
  const bill = await page.locator('body').innerText();
  ok('the Rs 2,800 kurta is charged 18%', /GST 18%/.test(bill));
  ok('...and the bill says why, in Inventory\'s words', bill.includes('priced between ₹2,625 and ₹2,950 including GST, so 18% was charged'));
  ok('...with no raw errors on the screen', noRawErrors(bill));

  await page.goto(`${WEB}/items`, { waitUntil: 'networkidle' });
  const search = page.getByRole('searchbox').or(page.getByPlaceholder(/search|find/i)).first();
  await search.fill(run);
  await page.getByText(`Kurta ${run}`).waitFor({ timeout: 10_000 });
  const rowOf = (name) => page.locator('li, tr, .card-list > *').filter({ hasText: `${name} ${run}` }).last();
  ok('Items: the kurta is "5% or 18% GST by price"', (await rowOf('Kurta').innerText()).includes('5% or 18% GST by price'));
  ok('Items: the bag keeps its one rate', (await rowOf('Bag').innerText()).includes('18% GST') && !(await rowOf('Bag').innerText()).includes('by price'));
} catch (e) {
  ok('the check ran to the end', false, String(e?.message ?? e).slice(0, 300));
} finally {
  await browser.close();
  db(`await p.item.updateMany({ where: { id: { in: args[0] } }, data: { active: false } }); await p.shopSettings.update({ where: { clientId: 'dev-shop' }, data: args[1] }); return 1`, ids, before);
}
finish();
