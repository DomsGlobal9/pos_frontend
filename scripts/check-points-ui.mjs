/**
 * check-points-ui -- points and store credit on the payment screen, as the cashier sees them. §10.
 *
 *     node scripts/check-points-ui.mjs
 *
 * Inventory's wallet is MOCKED at the network edge (/sales/wallet), because this checks the till:
 * that it reads the wallet only when a customer is on the bill and money is about to be taken,
 * offers Points with what can be used, keeps the amount in whole point steps and within what is
 * usable, sends the points count with the payment, and -- when the wallet cannot be read -- says so
 * in one line and offers neither points nor Inventory's credit. The server's half is
 * verify-inventory-link (stand-in) and verify-inventory-e2e (live).
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, ok, finish, utr } from './lib/pos.mjs';

console.log('\ncheck-points-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const text = () => page.locator('body').innerText();
try {
  await page.route('**/api/v1/shop', async route => {
    const res = await route.fetch(); const json = await res.json();
    json.data.inventoryConnected = true;
    await route.fulfill({ response: res, json });
  });
  await page.route('**/api/v1/sales/quote', route => route.fulfill({ json: { success: true, data: { ok: false, reason: 'not in this test' } } }));
  const walletAsks = [];
  let walletAnswer = { ok: true, wallet: { customerName: 'Lakshmi', customerRef: '+91 98•••77', reason: null,
    points: { balance: 1000, pointValuePaise: 100, minRedeemPoints: 100, maxRedeemPercent: 50, usablePoints: 649, usablePaise: 64900, reason: null },
    credit: { balancePaise: 30000, usablePaise: 30000 } } };
  await page.route('**/api/v1/sales/wallet**', route => { walletAsks.push(route.request().url()); return route.fulfill({ json: { success: true, data: walletAnswer } }); });

  await signIn(page, 'cashier', '/sell');
  const find = page.getByLabel('Find an item');
  await find.fill('COT-010'); await find.press('Enter');
  await page.getByText('COT-010').first().waitFor();

  // No customer: the wallet is never asked.
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.waitForTimeout(600);
  ok('a walk-in: the wallet is not even asked, and Points is not offered', walletAsks.length === 0 && (await page.getByRole('button', { name: 'Points' }).count()) === 0);
  await page.getByRole('button', { name: 'Back' }).click();

  // A customer: asked once, when money is about to be taken.
  await page.getByRole('button', { name: 'Add customer' }).click();
  // A new number every run, so the sheet always offers "Add and use" rather than a found customer.
  await page.getByLabel('Customer phone number').fill('97' + String(Date.now()).slice(-8));
  await page.getByLabel('Customer phone number').press('Enter');   // 25 Nov: no Look up button; Enter (or a complete number) looks
  await page.getByLabel('Customer name').fill('Lakshmi');
  await page.getByRole('button', { name: 'Add and use' }).click();
  await page.getByRole('button', { name: 'Remove customer' }).waitFor({ timeout: 5000 });
  // 16 Oct: one read when they are added, for their groups (the VIP badge) -- with no bill amount.
  await page.waitForTimeout(600);
  ok('adding the customer reads the wallet once, for their groups only (no amount)', walletAsks.length === 1 && /billPaise=0\b/.test(walletAsks[0]), walletAsks.join(' | '));
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByRole('button', { name: 'Points' }).waitFor({ timeout: 5000 });
  ok('taking payment reads the wallet, with the bill\'s amount', walletAsks.length === 2 && /billPaise=129900/.test(walletAsks[1]), walletAsks.join(' | '));

  await page.getByRole('button', { name: 'Points' }).first().click();
  ok('the points row names whose they are, how many, and what can be used on this bill', (await text()).includes('Lakshmi has 1000 points; up to ₹649 on this bill') && (await text()).includes('Check the name'));
  const amount = page.getByLabel('Amount for payment 1');
  // Found live 7 Oct: switching a full-bill row to Points kept ₹2,700 against ₹666 usable.
  ok('switching the full-bill row to Points brings it down to what can be used', (await amount.inputValue()) === '649', await amount.inputValue());
  await amount.fill('700');
  ok('more than is usable is stopped before Complete', (await text()).includes('Only ₹649 in points can be used on this bill.'));
  await amount.fill('500.50');
  ok('points come in whole steps', (await text()).includes('Points come in steps of ₹1.'));
  await amount.fill('500');
  await page.getByRole('button', { name: /Split/ }).click();
  await page.waitForTimeout(300);

  // Complete: the payment carries the points count; the server holds them in Inventory.
  let sent = null;
  await page.route('**/api/v1/sales', async route => { sent = route.request().postDataJSON(); await route.fulfill({ status: 400, json: { success: false, message: 'Stopped by the test.' } }); });
  const second = page.getByLabel('Amount for payment 2');
  await second.fill('799');
  const ref = page.getByLabel('UPI reference');
  if (await ref.count()) await ref.first().fill(utr());
  if (await page.getByLabel('Card last 4 digits').count()) { await page.getByLabel('Card last 4 digits').fill('4321'); await page.getByLabel('Card approval code').fill('AB12C3'); }
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await page.waitForTimeout(1200);
  const pts = sent?.payments?.find(p => p.method === 'POINTS');
  ok('the sale sends POINTS with the count and its worth, and no hold of its own', pts && pts.points === 500 && pts.amountPaise === 50000 && !('holdId' in pts), JSON.stringify(sent?.payments));
  await page.unroute('**/api/v1/sales');
  await page.getByRole('button', { name: 'Back' }).click();

  // Inventory unreachable: one line, no points, and no Inventory credit either.
  walletAnswer = { ok: false, reason: 'Points and store credit can\'t be used right now. Take the rest another way.' };
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByText('can\'t be used right now').waitFor({ timeout: 5000 });
  ok('no wallet: one plain line, and neither Points nor Store credit offered',
    (await page.getByRole('button', { name: 'Points' }).count()) === 0 && (await page.getByRole('button', { name: 'Store credit' }).count()) === 0);
} finally {
  await browser.close();
}
finish();
