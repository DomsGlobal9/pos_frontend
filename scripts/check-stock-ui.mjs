/**
 * A standalone shop's stock book through the Items screen (28 Oct), on the real server and database:
 * a parcel received, pieces damaged, the shelf counted, the book showing who and why, the low and
 * out-of-stock lists, and a cashier kept out.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, ok, eq, finish, db, choose } from './lib/pos.mjs';

console.log('\ncheck-stock-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
// The screens ask in their own box; a browser pop-up anywhere is a fault (3 Dec: Items used window.prompt).
const nativeDialogs = [];
page.on('dialog', d => { nativeDialogs.push(d.message()); d.dismiss().catch(() => {}); });
const run = Date.now().toString(36).toUpperCase().slice(-5);
const code = `STKUI-${run}`;
const name = `Stock UI saree ${run}`;
const qty = () => db(`return p.item.findFirst({ where: { clientId: 'dev-shop', code: args[0] }, select: { cachedQty: true } })`, code)?.cachedQty;

try {
  await signIn(page, 'owner', '/items');
  await page.getByRole('button', { name: 'Add item' }).click();
  await page.getByLabel('Code', { exact: true }).fill(code);
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Price', { exact: true }).fill('2400');
  await page.getByLabel('How many').fill('3');
  await page.getByRole('button', { name: 'Save item' }).click();
  await page.getByLabel('Find an item').fill(code);
  const row = page.locator('li', { hasText: name });
  await row.getByText('3 left').waitFor({ timeout: 8000 });

  // ---- received ---------------------------------------------------------------------------------
  await row.getByRole('button', { name: 'Stock' }).click();
  const panel = page.getByRole('region', { name: `Stock for ${name}` });
  await panel.getByText('Starting count').waitFor({ timeout: 8000 });
  ok('the stock book opens with the starting count', true);
  await panel.getByLabel('Pieces').fill('12');
  ok('received: says what the count will be', await panel.getByText('after this, 15').isVisible());
  await panel.getByLabel('Note').fill('Kanchi Silks bill 4471');
  await panel.getByRole('button', { name: 'Save' }).click();
  await row.getByText('15 left').waitFor({ timeout: 8000 });
  eq('12 received: the item shows 15 left, the database agrees', qty(), 15);
  ok('the book shows +12, the note, and 3 → 15', await panel.getByText('+12').isVisible() && await panel.getByText(/Kanchi Silks bill 4471/).isVisible() && await panel.getByText(/3 → 15/).isVisible());

  // ---- damaged ----------------------------------------------------------------------------------
  await panel.getByRole('radio', { name: 'Damaged / lost / found' }).click();
  ok('damaged: says the pieces are taken off', await panel.getByText('These pieces are taken off the count.').isVisible());
  await panel.getByLabel('Pieces').fill('2');
  await panel.getByRole('button', { name: 'Save' }).click();
  await row.getByText('13 left').waitFor({ timeout: 8000 });
  ok('2 damaged: 13 left, the book says Damaged and -2', await panel.getByText('-2').isVisible() && await panel.getByText(/Adjusted · Damaged/).isVisible());
  await choose(panel.getByLabel('Why'), 'OTHER');
  await panel.getByLabel('Pieces').fill('1');
  ok('"other" waits for a few words before it can be saved', await panel.getByRole('button', { name: 'Save' }).isDisabled());

  // ---- counted ----------------------------------------------------------------------------------
  await panel.getByRole('radio', { name: 'Counted' }).click();
  await panel.getByLabel('Pieces').fill('4');
  ok('counted 4: says it is 9 fewer than the till has', await panel.getByText('That is 9 fewer than the till has (13).').isVisible());
  await panel.getByRole('button', { name: 'Save' }).click();
  await row.getByText('4 left').waitFor({ timeout: 8000 });
  eq('the count is set to 4', qty(), 4);

  // ---- low and out ------------------------------------------------------------------------------
  await page.getByLabel('Find an item').fill('');
  const askLow = async (answer) => {
    await page.getByText(/Low means \d+ or fewer/).getByRole('button', { name: 'Change' }).click();
    const box = page.getByRole('textbox', { name: 'When is an item running low?' });
    await box.waitFor({ timeout: 8000 });
    await box.fill(answer);
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  };
  await askLow('two');
  await page.getByText('Type a whole number, like 2.').waitFor({ timeout: 8000 });
  ok('the low-stock level is asked in the till\'s own box, and "two" is refused in words', true);
  await askLow('5');
  await page.getByText('Low means 5 or fewer.').waitFor({ timeout: 8000 });
  eq('no browser pop-up on the way', nativeDialogs, []);
  await page.getByRole('radio', { name: /^Low \(/ }).click();
  await page.locator('ul li', { hasText: name }).waitFor({ timeout: 8000 });
  ok('with "low" at 5, the item with 4 left is on the Low list', true);
  await page.getByRole('radio', { name: /^Out of stock/ }).click();
  await page.waitForTimeout(800);
  ok('and not on the Out of stock list', (await page.locator('ul li', { hasText: name }).count()) === 0);
  db(`return p.shopSettings.update({ where: { clientId: 'dev-shop' }, data: { lowStockAt: 2 } })`);

  // ---- a cashier --------------------------------------------------------------------------------
  await signIn(page, 'cashier', '/items');
  await page.waitForTimeout(1200);
  ok('a cashier does not get the item list or its stock', (await page.getByRole('button', { name: 'Stock' }).count()) === 0 && /owner/.test(await page.locator('body').innerText()));

  db(`return p.item.updateMany({ where: { clientId: 'dev-shop', code: args[0] }, data: { active: false } })`, code);
} catch (error) {
  ok('the run finished', false, error.stack);
} finally {
  await browser.close();
  finish();
}
