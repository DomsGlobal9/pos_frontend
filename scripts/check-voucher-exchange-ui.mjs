/**
 * check-voucher-exchange-ui -- an exchange of a gift-voucher-paid bill for something cheaper (3 Dec): the voucher
 * part goes back onto the voucher by itself, and the rest the chosen way -- the same as a return. Inventory
 * (98d034f) records an exchange's voucher + money split exactly as sent.
 *
 * dev-shop has no Inventory, so it cannot sell a voucher. The bill is a real cash bill; only the one figure
 * "this much of the bill was paid by voucher" is set in the bill's return info on its way to the screen.
 *
 *   node scripts/check-voucher-exchange-ui.mjs      (local backend 4007, site 5175)
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, call, signIn, ok, eq, finish } from './lib/pos.mjs';

console.log('\ncheck-voucher-exchange-ui\n');
const run = Date.now().toString(36);
const shop = await call('cashier', 'GET', '/shop');
const item = async (code) => (await call('cashier', 'GET', `/sales/items?q=${code}`)).items.find(i => i.code === code);
const silk = await item('KAN-001');
const cotton = await item('COT-010');
const bill = (await call('cashier', 'POST', '/sales', {
  onceKey: `vx-ui-${run}`, counterId: shop.counters[0].id, lines: [{ itemId: silk.id, qty: 1 }],
  payments: [{ method: 'CASH', amountPaise: silk.pricePaise }]
})).sale;
const back = silk.pricePaise - cotton.pricePaise;
const rupees = (p) => `₹${(p / 100).toLocaleString('en-IN')}`;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 860 } });
let paidByVoucher = 0;
const sent = [];
await page.route(`**/api/v1/returns/bill/${bill.id}`, async route => {
  if (route.request().method() !== 'GET') return route.continue();
  const response = await route.fetch();
  const body = await response.json();
  const methods = (body.data.refundMethods ?? []).filter(m => m !== 'VOUCHER');
  await route.fulfill({ response, json: { ...body, data: { ...body.data, voucherRefundablePaise: paidByVoucher, refundMethods: paidByVoucher > 0 ? [...methods, 'VOUCHER'] : methods } } });
});
await page.route(`**/api/v1/returns/bill/${bill.id}/exchange`, async route => {
  sent.push(route.request().postDataJSON());
  await route.fulfill({ status: 409, json: { error: { message: 'Caught by the test.' } } });
});

async function openExchange() {
  await page.goto(`${WEB}/bills/${bill.id}`, { waitUntil: 'networkidle' });
  await page.getByRole('link', { name: 'Exchange' }).click();
  await page.getByRole('heading', { name: 'Coming back' }).waitFor();
  await page.getByRole('button', { name: /One more Kanchipuram/ }).click();
  await page.getByRole('button', { name: 'Wrong size' }).click();
  await page.getByLabel('Find the replacement').fill('COT-010');
  await page.getByLabel('Find the replacement').press('Enter');
  await page.getByText(`Give back ${rupees(back)} as`).waitFor({ timeout: 10_000 });
}

try {
  await signIn(page, 'owner');

  console.log('the whole bill paid by voucher');
  paidByVoucher = silk.pricePaise;
  await openExchange();
  await page.getByRole('group', { name: 'Refund method' }).getByRole('button', { name: 'Back onto the gift voucher' }).click();
  ok(`it says ${rupees(back)} goes back onto the gift voucher`,
    await page.getByText(`${rupees(back)} goes back onto the gift voucher that paid this bill`).isVisible());
  const record = page.getByRole('button', { name: /Record exchange|Complete exchange/ });
  ok('and the exchange can be recorded', await record.isEnabled());
  await record.click();
  await page.waitForTimeout(800);
  eq('what is sent: back onto the voucher', sent[0]?.refund?.method, 'VOUCHER');

  console.log('\nonly Rs 100 of the bill paid by voucher');
  paidByVoucher = 10000;
  await openExchange();
  await page.getByRole('group', { name: 'Refund method' }).getByRole('button', { name: 'Cash' }).click();
  const said = await page.locator('body').innerText();
  ok(`Rs 100 onto the voucher by itself, the other ${rupees(back - 10000)} in cash: both said before the button`,
    said.includes('₹100 goes back onto the gift voucher') && said.includes(`The other ${rupees(back - 10000)}: cash.`), said.slice(0, 600));
  ok('no refusal: the split is fine now', !/cannot do that yet/.test(said));
  const record2 = page.getByRole('button', { name: /Record exchange|Complete exchange/ });
  ok('and the exchange can be recorded', await record2.isEnabled());
  await record2.click();
  await page.waitForTimeout(800);
  eq('what is sent: cash for the rest (the till puts the voucher part back itself)', sent[1]?.refund?.method, 'CASH');
  ok('nothing runs off a phone', !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
} catch (error) {
  ok('the run finished', false, error.stack);
} finally {
  await browser.close();
  finish();
}
