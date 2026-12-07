/**
 * check-upi-qr-ui -- PLAN-payments Step 2 on the real till: UPI that confirms itself.
 *
 *     node scripts/check-upi-qr-ui.mjs
 *
 * There is no Razorpay here, so the till's three QR answers (/sales/upi-qr ...) are played by the
 * test in the browser; everything else is the real till and server. The server, asked at Complete,
 * cannot reach any Razorpay either -- so it saves the bill with the payment left to check, which is
 * exactly what it must do when Inventory is slow.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, db, ok, eq, finish, eventually } from './lib/pos.mjs';

console.log('\ncheck-upi-qr-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const text = () => page.locator('body').innerText();
const search = page.getByLabel('Find an item');
const dialog = () => page.getByRole('dialog', { name: 'Take payment' });
const basketKey = () => page.evaluate(() => JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').onceKey);

// The shop: connected, with self-confirming UPI switched on (in real life, by the owner in Inventory).
await page.route('**/api/v1/shop', async route => {
  const res = await route.fetch(); const json = await res.json();
  json.data.inventoryConnected = true; json.data.shop.upiQrEnabled = true;
  await route.fulfill({ response: res, json });
});
// Razorpay through Inventory, played here.
let qrState = 'WAITING';
let closeSays = null; // what closing answers when it differs from polling: the race
let made = 0;
let refuse = null;
let sentSale = null;
await page.route('**/api/v1/sales/upi-qr**', async route => {
  const req = route.request();
  const url = req.url();
  if (req.method() === 'POST' && /\/upi-qr$/.test(url)) {
    made++;
    if (refuse) return route.fulfill({ json: { success: true, data: { ok: false, reason: refuse } } });
    const { amountPaise } = req.postDataJSON();
    return route.fulfill({ json: { success: true, data: { ok: true, qrId: `qr_test_${made}`, imageUrl: 'https://rzp.example/qr.png', amountPaise, expiresAt: null } } });
  }
  if (/\/close$/.test(url)) {
    const st = closeSays ?? qrState;
    return route.fulfill({ json: { success: true, data: { status: st === 'PAID' ? 'PAID' : 'CLOSED', ...(st === 'PAID' ? { utr: '598765432101', paidPaise: 44900 } : {}) } } });
  }
  return route.fulfill({ json: { success: true, data: qrState === 'PAID' ? { status: 'PAID', utr: '598765432101', paidPaise: 44900, paymentId: 'pay_x' } : { status: qrState } } });
});
page.on('request', r => { if (r.method() === 'POST' && /\/api\/v1\/sales$/.test(r.url())) sentSale = r.postDataJSON(); });

async function scan(code) {
  const basket = () => page.evaluate(() => localStorage.getItem('pos.basket.v2'));
  const before = await basket();
  await search.fill(code); await search.press('Enter');
  await eventually(async () => (await basket()) !== before, 20_000);
}
async function toPay() {
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  await scan('BLO-101');
  await page.getByRole('button', { name: 'Take payment' }).click();
  await dialog().waitFor();
  await dialog().getByRole('button', { name: 'UPI', exact: true }).click();
}

try {
  await signIn(page, 'cashier', '/sell');

  // 1. Shown, waiting, then paid: the sale completes by itself.
  await toPay();
  const show = page.getByRole('button', { name: /Show Razorpay QR for/ });
  ok('UPI offers the Razorpay QR that confirms itself', await show.isVisible());
  await show.click();
  await page.getByRole('img', { name: /UPI QR for/ }).waitFor();
  ok('the QR is up, and the screen says it is waiting -- nothing to type', /Waiting for the customer to pay/.test(await text()) && (await page.getByLabel('UPI reference').count()) === 0);
  ok('Complete waits for the payment', await page.getByRole('button', { name: 'Complete sale' }).isDisabled());
  const k1 = await basketKey();
  qrState = 'PAID';
  await page.getByRole('button', { name: 'Next sale' }).waitFor({ timeout: 15_000 });
  ok('the moment it is paid, the sale completes by itself', true);
  const upi = sentSale?.payments?.find(p => p.method === 'UPI');
  ok('and the till sends only the QR -- the server asks Razorpay what was paid', upi?.qrId === 'qr_test_1' && !('reference' in upi), JSON.stringify(sentSale?.payments));
  eq('this server cannot reach Razorpay, so the bill is saved and the payment left to check, never refused',
    db('return (await p.payment.findFirst({ where: { sale: { onceKey: args[0] } }, select: { status: true, qrId: true } }))', k1), { status: 'NEEDS_CHECKING', qrId: 'qr_test_1' });

  // 2. Leaving while the QR is up, at the very moment it is paid: the panel stays.
  qrState = 'WAITING';
  await toPay();
  await page.getByRole('button', { name: /Show Razorpay QR for/ }).click();
  await page.getByRole('img', { name: /UPI QR for/ }).waitFor();
  closeSays = 'PAID'; // paid in the very second the cashier leaves; the poll has not seen it yet
  const k2 = await basketKey();
  await dialog().getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Next sale' }).waitFor({ timeout: 15_000 });
  eq('Back just as the customer pays: the bill completes with that payment, never left without one',
    db('return p.sale.count({ where: { onceKey: args[0] } })', k2), 1);
  closeSays = null;

  // 3. Not available: one line, and the shop's own QR and typed UTR as before.
  qrState = 'WAITING';
  refuse = 'Razorpay has not switched on QR Codes for this shop\'s account yet. Use the shop\'s own UPI QR.';
  await toPay();
  await page.getByRole('button', { name: /Show Razorpay QR for/ }).click();
  await page.getByText('has not switched on QR Codes').waitFor();
  ok('not available: said in one line, and the typed UTR is still there to use', (await page.getByLabel('UPI reference').count()) === 1);
} finally {
  await browser.close();
}
finish();
