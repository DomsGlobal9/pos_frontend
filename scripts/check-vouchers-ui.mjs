/**
 * Gift vouchers at the till (16 Oct), through the screens: sell one (amount, buyer, payment, slip),
 * then spend one on a bill (code typed any way, checked, amount filled, the sale names it).
 *
 * The shop here is standalone, so the test makes it look connected and answers /vouchers the way
 * Inventory does (PLAN-gift-vouchers.md); the sale itself is caught on its way out and read.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, ok, eq, finish } from './lib/pos.mjs';

console.log('\ncheck-vouchers-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const CODE = 'GV-7KQ2-9XMA';
const sold = []; const checks = []; let sale = null;
let usable = 500000; let status = 'ACTIVE';
// The shop's switch and limits, as /shop carries them from Inventory's catalogue (19 Oct).
let rules = { enabled: true, minPaise: 50000, maxPaise: 5000000 };

try {
  await page.route('**/api/v1/shop', async route => {
    const res = await route.fetch(); const json = await res.json();
    if (json?.data) { json.data.inventoryConnected = true; if (json.data.shop) json.data.shop.giftVouchers = rules; }
    await route.fulfill({ response: res, json });
  });
  await page.route('**/api/v1/vouchers', async route => {
    const body = route.request().postDataJSON(); sold.push(body);
    await route.fulfill({ json: { success: true, data: { code: CODE, amountPaise: body.amountPaise, expiresAt: '2027-10-16T00:00:00.000Z', buyerName: body.buyer?.name ?? null, payments: body.payments, changePaise: 0 } } });
  });
  await page.route('**/api/v1/vouchers/*', async route => {
    checks.push(route.request().url());
    const bill = Number(new URL(route.request().url()).searchParams.get('billPaise') ?? 0);
    await route.fulfill({ json: { success: true, data: status === 'ACTIVE'
      ? { code: CODE, status, balancePaise: usable, usablePaise: Math.min(usable, bill || usable), expiresAt: '2027-10-16T00:00:00.000Z', buyerName: 'Priya', buyerPhone: null, reason: null }
      : { code: CODE, status, balancePaise: 0, usablePaise: 0, expiresAt: null, buyerName: null, buyerPhone: null, reason: 'This voucher expired on 1 Oct 2026.' } } });
  });
  await page.route('**/api/v1/sales', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    sale = route.request().postDataJSON();
    await route.fulfill({ status: 400, json: { success: false, message: 'Stopped by the test.' } });
  });

  // ---- selling one ----------------------------------------------------------------------------
  await signIn(page, 'cashier', '/sell');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Sell a gift voucher' }).click();
  await page.getByLabel('Voucher amount').fill('100');
  ok('below the shop\'s smallest voucher: said before any money is taken',
    await page.getByText('A voucher here is at least ₹500.').isVisible() && await page.getByRole('dialog', { name: 'Gift voucher' }).getByRole('button', { name: /^Take/ }).isDisabled());
  await page.getByLabel('Voucher amount').fill('5,000');
  await page.getByLabel('Buyer name').fill('Priya Rao');
  await page.getByRole('button', { name: 'Take ₹5,000' }).click();
  ok('the payment box offers cash, UPI and card only -- never points, credit or a voucher',
    (await page.getByRole('button', { name: 'Gift voucher', exact: true }).count()) === 0 && (await page.getByRole('button', { name: 'Points' }).count()) === 0);
  await page.getByRole('button', { name: 'Cash', exact: true }).click();
  await page.getByRole('button', { name: 'Sell voucher ₹5,000' }).click();
  await page.getByText(CODE).first().waitFor({ timeout: 10_000 });
  ok('sold: the slip shows the code, the amount, who it is from and how long it is good for',
    /GIFT VOUCHER/.test(await page.locator('.voucher-slip').innerText()) && /₹5,000/.test(await page.locator('.voucher-slip').innerText()) && /From Priya Rao/.test(await page.locator('.voucher-slip').innerText()) && /Valid till/.test(await page.locator('.voucher-slip').innerText()));
  ok('with a QR of the code to scan when it is spent', (await page.locator('.voucher-slip img').count()) === 1);
  eq('the till sent: its own key, ₹5,000, the cash, and the buyer',
    [sold[0]?.onceKey?.startsWith('voucher-'), sold[0]?.amountPaise, sold[0]?.payments?.[0]?.method, sold[0]?.payments?.[0]?.amountPaise, sold[0]?.buyer?.name], [true, 500000, 'CASH', 500000, 'Priya Rao']);
  await page.getByRole('button', { name: 'Done' }).click();

  // ---- spending one ---------------------------------------------------------------------------
  const find = page.getByLabel('Find an item');
  await find.fill('COT-011'); await find.press('Enter');
  await page.getByRole('button', { name: /^Remove / }).first().waitFor({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByRole('button', { name: 'Gift voucher', exact: true }).click();
  ok('Complete waits for the code to be checked', await page.getByRole('button', { name: 'Complete sale' }).isDisabled());
  await page.getByLabel('Gift voucher code').fill('gv 7kq2 9xma');
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await page.getByText(/on it, from Priya/).waitFor({ timeout: 5000 });
  ok('checked: what is on it, whose it was, and till when', /valid till 16 Oct 2027/.test(await page.locator('[role="dialog"]').innerText()));
  ok('Inventory was asked with the bill amount', /billPaise=\d+/.test(checks.at(-1) ?? ''), checks.at(-1));
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await page.waitForTimeout(1500);
  const vp = sale?.payments?.find(p => p.method === 'VOUCHER');
  ok('the sale names the voucher by its code, as Inventory wrote it', vp && vp.reference === CODE && vp.amountPaise > 0, JSON.stringify(sale?.payments));
  await page.keyboard.press('Escape');

  // ---- a voucher that cannot be used ------------------------------------------------------------
  status = 'EXPIRED';
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByRole('button', { name: 'Gift voucher', exact: true }).click();
  await page.getByLabel('Gift voucher code').fill(CODE);
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await page.getByText(/expired on/).first().waitFor({ timeout: 5000 });
  ok('an expired voucher: Inventory\'s reason, and no sale with it', await page.getByRole('button', { name: 'Complete sale' }).isDisabled());
  // ---- switched off in Inventory: not offered at all --------------------------------------------
  await page.keyboard.press('Escape');
  rules = { enabled: false, minPaise: 50000, maxPaise: 5000000 };
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'More', exact: true }).click();
  ok('vouchers switched off for the shop: no "Sell a gift voucher" to take money for', (await page.getByRole('button', { name: 'Sell a gift voucher' }).count()) === 0);
} finally {
  await browser.close();
}
finish();
