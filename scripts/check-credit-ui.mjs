/**
 * Credit allowed per customer (15 Oct), through the screens.
 *
 *   - the owner sets it on the customer's page; a cashier sees it but cannot change it
 *   - at the till, adding the customer shows what they owe and the credit left
 *   - within it, a cashier sells on credit with no manager
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, call, db, ok, finish, answerAsked } from './lib/pos.mjs';

console.log('\ncheck-credit-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const answers = answerAsked(page);
const text = () => page.locator('body').innerText();

try {
  const run = Date.now().toString(36);
  const phone = `98${String(Date.now()).slice(-8)}`;
  const counter = db(`return (await p.counter.findFirst({ where: { clientId: 'dev-shop' }, select: { id: true } })).id;`);
  const item = db(`return (await p.item.findFirst({ where: { clientId: 'dev-shop', active: true, pricePaise: { gt: 150000 } }, select: { id: true, pricePaise: true, code: true } }));`);
  const made = await call('owner', 'POST', '/customers', { phone, name: `Credit UI ${run}` });
  const customer = made.customer ?? made;
  // ₹1,000 already owed, from an earlier credit sale the owner made.
  await call('owner', 'POST', '/sales', { onceKey: `cr-ui-${run}`, counterId: counter, customerId: customer.id, payLater: true, lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: item.pricePaise - 100000 }] });

  // ---- the owner sets it -------------------------------------------------------------------
  await signIn(page, 'owner', `/customers/${customer.id}`);
  await page.getByText(/Credit allowed: none/).waitFor();
  ok('a customer starts with no credit allowed: a manager every time', true);
  answers.push('5,000');
  await page.getByRole('button', { name: 'Change', exact: true }).click();
  await page.getByText('Credit allowed: ₹5,000').waitFor({ timeout: 10_000 });
  ok('the owner sets ₹5,000 (typed with a comma), and the page says so', true);
  // 3 Dec: the box's clean-up read /[₹,s]/ -- spaces were kept, so "₹ 7 500" was "not an amount".
  answers.push('₹ 7 500');
  await page.getByRole('button', { name: 'Change', exact: true }).click();
  await page.getByText('Credit allowed: ₹7,500').waitFor({ timeout: 10_000 });
  ok('...and "₹ 7 500", with the sign and a space, is understood too', true);
  answers.push('5000');
  await page.getByRole('button', { name: 'Change', exact: true }).click();
  await page.getByText('Credit allowed: ₹5,000').waitFor({ timeout: 10_000 });

  // ---- a cashier sees it, cannot change it ---------------------------------------------------
  await signIn(page, 'cashier', `/customers/${customer.id}`);
  await page.getByText('Credit allowed: ₹5,000').waitFor();
  ok('a cashier sees it but has no Change', (await page.getByRole('button', { name: 'Change', exact: true }).count()) === 0);

  // ---- at the till ---------------------------------------------------------------------------
  // Their groups come from Inventory's /wallet (16 Oct). This shop is standalone, so the test makes it
  // look connected and answers /wallet as Inventory would.
  await page.route('**/api/v1/shop', async route => {
    const res = await route.fetch(); const json = await res.json();
    if (json?.data) json.data.inventoryConnected = true;
    await route.fulfill({ response: res, json });
  });
  await page.route('**/api/v1/sales/wallet**', route => route.fulfill({ json: { success: true, data: { ok: true, wallet: { customerName: null, customerRef: null, points: null, credit: null, groups: ['VIP', 'Wholesale'] } } } }));
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Add customer' }).click();
  await page.getByLabel('Customer phone number').fill(phone);
  // 25 Nov: no Look up button: the till looks by itself once the number is complete.
  await page.getByRole('button', { name: /^Use / }).click();
  ok('adding them shows what they owe and the credit left',
    await page.getByText('Owes ₹1,000 · ₹4,000 credit left').isVisible().catch(() => false), (await text()).match(/Owes[^\n]*/)?.[0] ?? 'no owes line');
  await page.getByText('VIP', { exact: true }).waitFor({ timeout: 5000 }).catch(() => {});
  ok('and their groups from Inventory, as badges beside the name',
    (await page.getByText('VIP', { exact: true }).count()) === 1 && (await page.getByText('Wholesale', { exact: true }).count()) === 1);
} finally {
  await browser.close();
}
finish();
