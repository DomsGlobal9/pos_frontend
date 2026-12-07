/**
 * Card machines at the till (24 Oct), through the screens: the card row sends the amount to the machine,
 * waits, and fills itself when approved; Back cancels it on the machine; with no machine set up the slip
 * is typed as before. And the owner's Settings section.
 *
 * The provider is answered here, the way the server answers after asking Pine Labs; the sale itself is
 * caught on its way out and read.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, ok, eq, finish } from './lib/pos.mjs';

console.log('\ncheck-card-machine-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const MACHINE = { id: 'm-1', name: 'Counter 1 Pine Labs', provider: 'PINELABS_CLOUD', providerName: 'Pine Labs (Cloud)', testMode: true, label: 'Store ID 1217807 · Client ID (the terminal) 318462', counterId: null, active: true };
const PROVIDERS = [
  { key: 'PINELABS_CLOUD', name: 'Pine Labs (Cloud)', fields: [{ key: 'merchantId', label: 'Merchant ID', secret: false }, { key: 'securityToken', label: 'Security token', secret: true }, { key: 'storeId', label: 'Store ID', secret: false }, { key: 'clientId', label: 'Client ID (the terminal)', secret: false }] },
  { key: 'RAZORPAY_POS', name: 'Razorpay POS', fields: [{ key: 'username', label: 'Username', secret: false }, { key: 'appKey', label: 'App key', secret: true }, { key: 'deviceId', label: 'Device ID (serial|ezetap_android)', secret: false }] }
];
let machines = [MACHINE];
let status = 'WAITING';
const started = []; const cancels = []; const added = []; let sale = null;

try {
  await page.route('**/api/v1/card-machines?**', r => r.fulfill({ json: { success: true, data: { machines, providers: PROVIDERS } } }));
  await page.route('**/api/v1/card-machines', async r => {
    if (r.request().method() === 'POST') { added.push(r.request().postDataJSON()); machines = [...machines, { ...MACHINE, id: 'm-2', name: 'Counter 2' }]; return r.fulfill({ json: { success: true, data: machines.at(-1) } }); }
    return r.fulfill({ json: { success: true, data: { machines, providers: PROVIDERS } } });
  });
  await page.route('**/api/v1/card-machines/requests', async r => {
    started.push(r.request().postDataJSON());
    await r.fulfill({ json: { success: true, data: { ok: true, requestId: `req-${started.length}`, amountPaise: started.at(-1).amountPaise, status: 'WAITING', last4: null, approvalCode: null, detail: null, testMode: true } } });
  });
  await page.route('**/api/v1/card-machines/requests/*/cancel', async r => {
    cancels.push(r.request().url());
    await r.fulfill({ json: { success: true, data: { requestId: 'x', status: 'CANCELLED', detail: 'Cancelled on the machine.' } } });
  });
  await page.route('**/api/v1/card-machines/requests/req-*', async r => {
    if (r.request().method() !== 'GET') return r.fallback();
    const id = r.request().url().split('/').pop();
    await r.fulfill({ json: { success: true, data: status === 'APPROVED'
      ? { requestId: id, amountPaise: started.at(-1).amountPaise, status, last4: '5664', approvalCode: '849035', detail: null, testMode: true }
      : { requestId: id, amountPaise: started.at(-1).amountPaise, status, last4: null, approvalCode: null, detail: null, testMode: true } } });
  });
  await page.route('**/api/v1/sales', async r => {
    if (r.request().method() !== 'POST') return r.continue();
    sale = r.request().postDataJSON();
    await r.fulfill({ status: 400, json: { success: false, message: 'Stopped by the test.' } });
  });

  const basket = async () => {
    const find = page.getByLabel('Find an item');
    await find.fill('COT-011'); await find.press('Enter');
    await page.getByRole('button', { name: /^Remove / }).first().waitFor({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Take payment' }).click();
    await page.getByRole('button', { name: 'Card', exact: true }).click();
  };

  // ---- the machine approves --------------------------------------------------------------------
  await signIn(page, 'cashier', '/sell');
  await basket();
  const send = page.getByRole('button', { name: /^Send ₹.* to the card machine$/ });
  await send.waitFor({ timeout: 5000 });
  ok('the card row offers the shop\'s machine', await send.isVisible());
  ok('and says it is on the test system', await page.getByText('is on its test system').isVisible());
  ok('typing the slip is still there before sending', await page.getByLabel('Card last 4 digits').isVisible());
  await send.click();
  await page.getByText(/Waiting for the customer's card on Counter 1 Pine Labs/).waitFor({ timeout: 5000 });
  eq('the amount went to that machine, with a key of its own', [started[0]?.machineId, started[0]?.amountPaise > 0, (started[0]?.idempotencyKey ?? '').length >= 8], ['m-1', true, true]);
  ok('while waiting, nothing to type and Complete waits', (await page.getByLabel('Card last 4 digits').count()) === 0 && await page.getByRole('button', { name: 'Complete sale' }).isDisabled());
  status = 'APPROVED';
  await page.getByText(/Approved ✓/).waitFor({ timeout: 6000 });
  await page.waitForTimeout(1500);
  const cp = sale?.payments?.find(p => p.method === 'CARD');
  ok('approved: the sale completes by itself, sending only the request — the server asks the machine',
    !!cp && cp.cardRequestId === 'req-1' && !('cardLast4' in cp) && !('approvalCode' in cp), JSON.stringify(sale?.payments));

  // ---- the cashier takes another way -----------------------------------------------------------
  await page.goto(page.url());
  status = 'WAITING'; sale = null;
  await basket();
  await page.getByRole('button', { name: /^Send ₹.* to the card machine$/ }).click();
  await page.getByRole('button', { name: 'Cancel on the machine' }).waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Cancel on the machine' }).click();
  await page.getByRole('button', { name: /^Send ₹.* to the card machine$/ }).waitFor({ timeout: 5000 });
  ok('Cancel on the machine takes the amount off it, and the slip can be typed again', cancels.length === 1 && await page.getByLabel('Card last 4 digits').isVisible());
  await page.getByRole('button', { name: /^Send ₹.* to the card machine$/ }).click();
  await page.getByRole('button', { name: 'Cancel on the machine' }).waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Back' }).click();
  await page.waitForTimeout(800);
  ok('Back with an amount on the machine cancels it there first', cancels.length === 2, String(cancels.length));

  // ---- no machine: as before -------------------------------------------------------------------
  machines = [];
  await page.goto(page.url());
  await basket();
  await page.waitForTimeout(800);
  ok('a shop with no machine set up sees the slip fields only', (await page.getByRole('button', { name: /to the card machine$/ }).count()) === 0 && await page.getByLabel('Card last 4 digits').isVisible());
  machines = [MACHINE];

  // ---- settings --------------------------------------------------------------------------------
  await signIn(page, 'cashier', '/settings');
  await page.getByRole('region', { name: 'Card machines' }).waitFor({ timeout: 8000 });
  ok('a cashier sees the section but cannot set one up', await page.getByText('Only the owner can set up card machines.').isVisible() && (await page.getByRole('button', { name: 'Add a card machine' }).count()) === 0);
  await signIn(page, 'owner', '/settings');
  const region = page.getByRole('region', { name: 'Card machines' });
  await region.getByText('Counter 1 Pine Labs').waitFor({ timeout: 8000 });
  ok('the owner sees the machine, its company, test system and its ids', /Pine Labs \(Cloud\) · test system/.test(await region.innerText()) && /Store ID 1217807/.test(await region.innerText()));
  await region.getByRole('button', { name: 'Add a card machine' }).click();
  await region.getByLabel('Name').fill('Counter 2');
  ok('the security token is typed hidden', (await region.getByLabel('Security token').getAttribute('type')) === 'password');
  await region.getByLabel('Merchant ID').fill('26838');
  await region.getByLabel('Security token').fill('t0k3n');
  await region.getByLabel('Store ID').fill('1217807');
  await region.getByLabel('Client ID (the terminal)').fill('318463');
  await region.getByRole('button', { name: 'Save' }).click();
  await region.getByText('Counter 2').waitFor({ timeout: 5000 });
  eq('saved: on the test system first, with the ids typed', [added[0]?.provider, added[0]?.testMode, added[0]?.config?.clientId], ['PINELABS_CLOUD', true, '318463']);
} catch (error) {
  ok('the run finished', false, error.stack);
} finally {
  await browser.close();
  finish();
}
