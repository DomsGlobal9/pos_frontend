/**
 * The owner's Items screen -- how a standalone shop puts something in the till.
 *
 * Until this existed the only way was a spreadsheet, which is a strange thing to ask of someone who
 * wants to sell one saree. The point to prove is not that a form saves: it is that what the owner
 * types can be SOLD immediately, and that a cashier cannot touch the price list.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, call, db, signIn, ok, eq, finish, eventually } from './lib/pos.mjs';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
console.log('\ncheck-items-ui\n');

const run = Date.now().toString(36).slice(-5);
const code = `UI-${run}`;
try {
  db(`await p.inventoryLink.deleteMany({ where: { clientId: 'dev-shop' } }); return null;`);

  await signIn(page, 'owner', '/items');
  await page.getByRole('button', { name: 'Add item' }).waitFor();
  ok('a standalone shop can add an item from the till itself', true);

  await page.getByRole('button', { name: 'Add item' }).click();
  const form = page.getByRole('form', { name: 'Add item' });
  await form.waitFor();
  await page.getByLabel('Code', { exact: true }).fill(code);
  await page.getByLabel('Name', { exact: true }).fill(`Handloom saree ${run}`);
  // Typed the way a person types money, not the way software sends it.
  await page.getByLabel('Price', { exact: true }).fill('1,299.00');
  await page.getByLabel('GST %', { exact: true }).fill('5');
  await page.getByLabel('HSN', { exact: true }).fill('5208');
  await page.getByLabel('How many', { exact: true }).fill('3');
  await page.getByRole('button', { name: 'Save item' }).click();

  ok('it is saved, and said so in words',
    await eventually(async () => /added/i.test(await page.locator('body').innerText()), 20_000),
    (await page.locator('body').innerText()).slice(0, 200));
  ok('and it is on the list with the price it will be sold at',
    await eventually(async () => /₹1,299/.test(await page.locator('body').innerText()), 20_000));

  const saved = db(`return await p.item.findFirst({ where: { clientId: 'dev-shop', code: '${code}' }, select: { pricePaise: true, taxRate: true, hsn: true, cachedQty: true, active: true } });`);
  eq('"1,299.00" was understood as paise, not rupees', saved.pricePaise, 129900);
  eq('with the rate, HSN and count as typed', [saved.taxRate, saved.hsn, saved.cachedQty, saved.active], [5, '5208', 3, true]);

  // THE POINT OF THE SCREEN.
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  await page.getByLabel('Find an item').fill(code);
  await page.keyboard.press('Enter');
  ok('and it can be sold straight away -- no import, no refresh',
    await eventually(async () => (await page.locator('body').innerText()).includes(`Handloom saree ${run}`), 20_000),
    (await page.locator('body').innerText()).slice(0, 300));

  // Correcting a price is the same screen and the same code.
  await page.goto(`${WEB}/items`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Change', exact: true }).first().waitFor();
  await page.getByLabel('Find an item').fill(code);
  await eventually(async () => (await page.getByRole('button', { name: 'Change', exact: true }).count()) === 1, 15_000);
  await page.getByRole('button', { name: 'Change', exact: true }).first().click();
  await page.getByLabel('Price', { exact: true }).fill('1499');
  await page.getByRole('button', { name: 'Save item' }).click();
  ok('typing the same code corrects the price rather than making a second item',
    await eventually(async () => /updated/i.test(await page.locator('body').innerText()), 20_000));
  const after = db(`return await p.item.findMany({ where: { clientId: 'dev-shop', code: '${code}' }, select: { pricePaise: true, hsn: true } });`);
  eq('one item, the new price, and the HSN it was never asked about again', [after.length, after[0].pricePaise, after[0].hsn], [1, 149900, '5208']);

  console.log('\nwho may');
  const refused = await call('cashier', 'GET', '/items', undefined, { raw: true });
  ok('a cashier cannot read or change the price list', refused.status === 403, String(refused.status));

  console.log('\na shop whose items come from Inventory');
  db(`await p.inventoryLink.create({ data: { clientId: 'dev-shop', connected: true, baseUrl: 'http://127.0.0.1:4091/api/v1/pos/v1', keyCipher: '', keyPrefix: 'sk_x', deliveredSequence: 0 } }); return null;`);
  await page.goto(`${WEB}/items`, { waitUntil: 'networkidle' });
  ok('is told where its items come from, instead of a form that could only be refused',
    await eventually(async () => /items come from Inventory/i.test(await page.locator('body').innerText()), 20_000),
    (await page.locator('body').innerText()).slice(0, 300));
  eq('and no Add button at all', await page.getByRole('button', { name: 'Add item' }).count(), 0);
} finally {
  db(`await p.inventoryLink.deleteMany({ where: { clientId: 'dev-shop' } }); await p.item.deleteMany({ where: { clientId: 'dev-shop', code: '${code}' } }); return null;`);
  await browser.close();
}
finish();
