/**
 * check-suggest-ui -- suggest as you type, in the three boxes a cashier searches (7 Dec 2026, owner via Inventory:
 * "even entering half a number, it should suggest"). The rule every module shares (lib/suggest.js):
 * 2 letters or 4 digits, at most 8 under the box, arrow keys + Enter, Escape closes, "Nothing matches 'x'".
 *
 *   node scripts/check-suggest-ui.mjs      (local backend 4007, site 5175)
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, call, signIn, ok, eq, finish } from './lib/pos.mjs';

console.log('\ncheck-suggest-ui\n');
const run = Date.now().toString(36).slice(-5).toUpperCase();
// Ten items sharing a word, so the list has more than eight to cap.
for (let i = 0; i < 10; i++) {
  await call('owner', 'POST', '/items', { code: `SG${run}-${i}`, name: `Suggest${run} saree ${i}`, price: String(500 + i), gst: '5', qty: '5' });
}
const digits = '9' + String(Date.now()).slice(-9);
const made = await call('owner', 'POST', '/customers', { phone: digits, name: `Suggest ${run}` });
const customer = made.customer ?? made;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
const items = page.getByRole('listbox', { name: 'Matches' });
try {
  await signIn(page, 'cashier', '/sell');
  const box = page.getByLabel('Find an item');

  console.log('the item box');
  await box.fill(`suggest${run.toLowerCase()}`);
  await items.waitFor({ timeout: 10_000 });
  eq('ten match: eight are shown', await items.getByRole('option').count(), 8);
  ok('...and it says more match', await page.getByText('2 more match. Type more of the name or code to narrow it.').isVisible());
  await box.press('ArrowDown');
  await box.press('ArrowDown');
  eq('arrow keys move through them', await items.getByRole('option', { selected: true }).count(), 1);
  await box.press('Enter');
  await page.getByText(`Suggest${run} saree 1`).first().waitFor({ timeout: 10_000 });
  ok('Enter adds the one the arrows are on', await page.getByRole('cell', { name: new RegExp(`Suggest${run} saree 1`) }).count() > 0
    || (await page.locator('body').innerText()).includes(`Suggest${run} saree 1`));
  await box.fill(`suggest${run.toLowerCase()}`);
  await items.waitFor({ timeout: 10_000 });
  await box.press('Escape');
  eq('Escape closes the list', await items.count(), 0);
  await box.fill('zq');
  await page.getByText("Nothing matches 'zq'").waitFor({ timeout: 10_000 });
  ok("nothing found: one plain line, Nothing matches 'zq'", true);
  await box.fill('');

  console.log('\nthe customer box');
  await page.getByRole('button', { name: 'Add customer' }).click();
  const phone = page.getByLabel('Customer phone number');
  const people = page.getByRole('listbox', { name: 'Matching customers' });
  await phone.fill(digits.slice(3, 6));
  await page.waitForTimeout(700);
  eq('three digits: nothing yet', await people.count(), 0);
  await phone.fill(digits.slice(3, 8));
  await people.waitFor({ timeout: 10_000 });
  ok('five digits from the middle of the number suggest them', (await people.innerText()).includes(`Suggest ${run}`));
  ok('...saying what it is', (await people.innerText()).includes('Customer'));
  await phone.press('ArrowDown');
  await phone.press('Enter');
  await page.getByRole('button', { name: `Use Suggest` }).waitFor({ timeout: 10_000 });
  ok('Enter picks them, as finding the full number would', true);
  await page.getByRole('button', { name: `Use Suggest` }).click();
  await page.getByText(`Suggest ${run}`).first().waitFor({ timeout: 10_000 });
  ok('...and they are on the bill', true);

  console.log('\nfinding a bill for a return');
  const sale = (await call('cashier', 'POST', '/sales', {
    onceKey: `sg-${run}`, counterId: (await call('cashier', 'GET', '/shop')).counters[0].id, customerId: customer.id,
    lines: [{ itemId: (await call('cashier', 'GET', `/sales/items?q=SG${run}-3`)).items[0].id, qty: 1 }],
    payments: [{ method: 'CASH', amountPaise: 50300 }]
  })).sale;
  await page.goto(`${WEB}/bills`, { waitUntil: 'networkidle' });
  const find = page.getByLabel('Find a bill');
  await find.fill(digits.slice(4, 9));
  await page.getByText(sale.invoiceNo).waitFor({ timeout: 10_000 });
  ok('part of the customer\'s number finds their bill', true);
  await find.press('ArrowDown');
  ok('arrow down walks into the bills', await page.evaluate(() => document.activeElement?.hasAttribute('data-bill')));
  await page.keyboard.press('Escape');
  ok('Escape comes back to the box', await find.evaluate(el => el === document.activeElement));
  await find.fill('zzzq');
  await page.getByText("Nothing matches 'zzzq'").waitFor({ timeout: 10_000 });
  ok("no bill: Nothing matches 'zzzq'", true);
  ok('nothing runs off the screen', !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));

  // ---- on a 7-inch tablet, by touch alone (phones do not run the POS since 7 Dec; tablets bill by tap) --------
  console.log('\non a 7-inch tablet, by touch alone');
  const phoneCtx = await browser.newContext({ viewport: { width: 600, height: 960 }, hasTouch: true, isMobile: true });
  const mob = await phoneCtx.newPage();
  const wide = () => mob.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  await signIn(mob, 'cashier', '/sell');
  await mob.getByLabel('Find an item').tap();
  await mob.getByLabel('Find an item').fill(`suggest${run.toLowerCase()}`);
  const mobItems = mob.getByRole('listbox', { name: 'Matches' });
  await mobItems.waitFor({ timeout: 10_000 });
  ok('item suggestions fit a 600px tablet', !(await wide()));
  await mobItems.getByRole('option').nth(4).getByRole('button').tap();
  await mob.getByText(`Suggest${run} saree 4`).first().waitFor({ timeout: 10_000 });
  ok('a tap on a suggestion adds it to the bill', true);

  await mob.getByRole('button', { name: 'Add customer' }).tap();
  await mob.getByLabel('Customer phone number').fill(digits.slice(2, 7));
  const mobPeople = mob.getByRole('listbox', { name: 'Matching customers' });
  await mobPeople.waitFor({ timeout: 10_000 });
  ok('customer suggestions fit the tablet', !(await wide()));
  await mobPeople.getByRole('button', { name: new RegExp(`Suggest ${run}`) }).tap();
  await mob.getByRole('button', { name: /^Use Suggest/ }).tap();
  await mob.getByText(`Suggest ${run}`).first().waitFor({ timeout: 10_000 });
  ok('a tap picks the customer and a tap puts them on the bill', (await mob.getByLabel('Customer phone number').count()) === 0);

  await mob.goto(`${WEB}/bills`, { waitUntil: 'networkidle' });
  await mob.getByLabel('Find a bill').fill(digits.slice(4, 9));
  await mob.getByText(sale.invoiceNo).waitFor({ timeout: 10_000 });
  ok('bill search fits the tablet', !(await wide()));
  await mob.getByText(sale.invoiceNo).first().tap();
  await mob.waitForURL(/\/bills\/[0-9a-f-]+/, { timeout: 10_000 });
  ok('a tap on the bill opens it, ready for a return', true);
  await phoneCtx.close();
  // A narrow computer window (no touch) is not a phone: the layout still holds at 320px.
  const narrow = await browser.newPage({ viewport: { width: 320, height: 700 } });
  await signIn(narrow, 'cashier', '/bills');
  const mobNarrow = narrow;
  await mobNarrow.goto(`${WEB}/bills`, { waitUntil: 'networkidle' });
  await mobNarrow.getByLabel('Find a bill').fill('zzzq');
  await mobNarrow.getByText("Nothing matches 'zzzq'").waitFor({ timeout: 10_000 });
  ok("a 320px window: the Nothing matches line fits", !(await mobNarrow.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
  await narrow.close();
} catch (error) {
  ok('the run finished', false, error.stack);
} finally {
  await browser.close();
  finish();
}
