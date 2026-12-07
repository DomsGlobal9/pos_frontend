/**
 * check-salesperson-ui -- who served the customer, for incentives (owner's go-ahead, 8 Oct): picked
 * once per bill from the staff, optional, kept through a reload and a park, printed on the bill,
 * and gone on the next sale.
 *
 *     node scripts/check-salesperson-ui.mjs
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, ok, finish, eventually, PEOPLE, choose, chosen } from './lib/pos.mjs';

console.log('\ncheck-salesperson-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const lines = () => page.evaluate(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).length);
const servedBy = () => page.getByLabel('Served by');
try {
  await signIn(page, 'cashier', '/sell');
  await page.getByLabel('Find an item').fill('COT-010');
  await page.getByLabel('Find an item').press('Enter');
  await eventually(async () => (await lines()) > 0, 20_000);
  await servedBy().waitFor({ timeout: 8000 });
  ok('nobody is chosen until someone is', (await chosen(servedBy())) === '');
  ok('and Take payment never waits for one', await page.getByRole('button', { name: 'Take payment' }).isEnabled());

  const who = PEOPLE.senior;
  await choose(servedBy(), who.id);
  await page.reload({ waitUntil: 'networkidle' });
  await servedBy().waitFor({ timeout: 8000 });
  ok('kept through a reload, with the basket', (await chosen(servedBy())) === who.id);

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Park this bill' }).click();
  const parked = (await page.getByText(/Parked as "/).first().innerText()).match(/"(.+)"/)?.[1];
  await eventually(async () => (await chosen(servedBy())) === '', 8000);
  ok('parking clears it for the next customer', true);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Parked bills' }).click();
  await page.getByRole('dialog', { name: 'Parked bills' }).getByRole('button', { name: parked }).first().click();
  await eventually(async () => (await chosen(servedBy())) === who.id, 8000);
  ok('and a recalled bill brings its salesperson back', true);

  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await page.getByRole('button', { name: 'Next sale' }).waitFor({ timeout: 15_000 });
  const bill = await page.locator('.receipt').first().innerText();
  ok('the bill says who served', bill.includes(`Served by\n${who.name}`) || new RegExp(`Served by\\s+${who.name.replace(/[()]/g, '\\$&')}`).test(bill), bill.slice(0, 400));
  await page.getByRole('button', { name: 'Next sale' }).click();
  await servedBy().waitFor({ timeout: 8000 });
  ok('the next sale starts with nobody chosen', (await chosen(servedBy())) === '');

  // The owner's side: today's sales by salesperson, for paying incentives.
  await signIn(page, 'manager', '/reports');
  await page.getByText('By salesperson').waitFor({ timeout: 15_000 });
  const card = await page.getByText('By salesperson').locator('xpath=ancestor::section[1]|ancestor::div[2]').first().innerText();
  ok('a manager sees sales by salesperson, before GST too', card.includes(who.name) && /before GST/.test(card), card.slice(0, 400));
} finally {
  await browser.close();
}
finish();
