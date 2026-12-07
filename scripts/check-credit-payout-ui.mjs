/**
 * check-credit-payout-ui -- a manager pays store credit out in money from the customer card (3 Dec).
 * A shop with no Inventory (dev-shop): the till's own ledger. A cashier does not get the button.
 *
 *   node scripts/check-credit-payout-ui.mjs      (local backend 4007, site 5175)
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, call, db, signIn, ok, eq, finish, answerAsked } from './lib/pos.mjs';

console.log('\ncheck-credit-payout-ui\n');
const run = Date.now().toString(36);
const customer = await call('owner', 'POST', '/customers', { phone: `97${String(Date.now()).slice(-8)}`, name: `Payout ${run}` });
const id = customer.customer?.id ?? customer.id;
// Rs 500 of credit, written as a return would: the balance and its ledger row.
db(`await p.customer.update({ where: { id: args[0] }, data: { storeCreditPaise: 50000 } }); await p.storeCreditEntry.create({ data: { clientId: 'dev-shop', customerId: args[0], amountPaise: 50000, balanceAfterPaise: 50000 } }); return true;`, id);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 860 } });
answerAsked(page, { autoConfirm: true });
try {
  await signIn(page, 'cashier', `/customers/${id}`);
  await page.getByText(/Store credit: ₹500/).waitFor({ timeout: 10_000 });
  eq('a cashier sees the credit but no "Pay out in money"', await page.getByRole('button', { name: 'Pay out in money' }).count(), 0);

  await signIn(page, 'owner', `/customers/${id}`);
  await page.getByRole('button', { name: 'Pay out in money' }).click();
  const amount = page.getByLabel('Amount to pay out');
  eq('it offers the whole balance', await amount.inputValue(), '500');
  await amount.fill('₹ 200');
  await page.getByRole('group', { name: 'Pay out in' }).getByRole('button', { name: 'UPI' }).click();
  ok('UPI asks for the reference first', await page.getByText('Add the UPI reference of the money sent.').isVisible());
  await page.getByLabel('UPI reference').fill('123456789012');
  await page.getByRole('button', { name: 'Pay out ₹200' }).click();
  await page.getByText(/Paid out ₹200\. Store credit left: ₹300\./).waitFor({ timeout: 10_000 });
  ok('paid out: said so, with what is left', true);
  await page.getByText(/Store credit: ₹300/).waitFor({ timeout: 10_000 });
  ok('the card shows ₹300 and the line "Paid out in UPI"', (await page.locator('body').innerText()).includes('Paid out in UPI'));
  eq('the till\'s record agrees', db('return (await p.customer.findUnique({ where: { id: args[0] } })).storeCreditPaise;', id), 30000);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  ok('nothing runs off a phone', !wide);
} catch (error) {
  ok('the run finished', false, error.stack);
} finally {
  await browser.close();
  finish();
}
