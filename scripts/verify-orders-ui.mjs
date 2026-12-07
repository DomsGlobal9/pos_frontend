/**
 * verify-orders-ui -- kept orders, every control, as the cashier on the real local till.
 *
 *     node scripts/verify-orders-ui.mjs [screenshot-folder]
 *
 * The list's tabs and search; an order's balance taken in part (too much refused), marked ready,
 * handed over with money still owed (the warning answered no, then yes), the rest collected after;
 * a fully paid order handed over with no question; a double press recording the money once.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, call, signIn, db, ok, eq, finish, fits, noRawErrors , eventually, answerAsked, utr, PEOPLE } from './lib/pos.mjs';

const SHOTS = process.argv[2] ?? null;
const run = Date.now().toString(36);

const shop = await call('cashier', 'GET', '/shop');
const counterId = shop.counters[0].id;
const item = async (code) => (await call('cashier', 'GET', `/sales/items?q=${code}`)).items.find(i => i.code === code);
const kan = await item('KAN-001');
const blo = await item('BLO-101');
const c = await call('cashier', 'POST', '/customers', { phone: '96' + String(Date.now()).slice(-8), name: `Revathi ${run}` });
const customerId = (c.customer ?? c).id;
const A = (await call('cashier', 'POST', '/sales', {
  onceKey: `ord-ui-${run}-a`, counterId, kind: 'KEPT', customerId, note: 'Blouse to be stitched',
  lines: [{ itemId: kan.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: 100000 }]
})).sale;
const B = (await call('cashier', 'POST', '/sales', {
  onceKey: `ord-ui-${run}-b`, counterId, kind: 'KEPT', customerId,
  lines: [{ itemId: blo.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: blo.pricePaise }]
})).sale;
const owedA = kan.pricePaise - 100000;
const rs = (p) => '₹' + (p / 100).toLocaleString('en-IN');
const payments = (id) => db('return p.payment.count({ where: { saleId: args[0] } })', id);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const answers = answerAsked(page)   // in-app question box, not window.prompt
const text = () => page.locator('body').innerText();
const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }); };

console.log('\nverify-orders-ui\n');
try {
  await signIn(page, 'cashier', '/orders');

  // ==========================================================================================
  console.log('the list');
  // ==========================================================================================
  await page.getByLabel('Find an order').fill(`Revathi ${run}`);
  await page.getByText(`${rs(owedA)} due`).first().waitFor();
  ok('found by customer name, with what is owed', true);
  await page.getByRole('tab', { name: 'Waiting' }).click(); await page.waitForLoadState('networkidle'); await page.waitForTimeout(300);
  ok('Waiting lists it', (await text()).includes(`Revathi ${run}`));
  await page.getByRole('tab', { name: 'Due' }).click(); await page.waitForLoadState('networkidle'); await page.waitForTimeout(300);
  ok('Due lists the one that owes, not the paid one', await eventually(async () => (await page.getByRole('link', { name: new RegExp(`Revathi ${run}`) }).count()) === 1));
  await page.getByLabel('Find an order').fill(A.invoiceNo);
  await page.waitForLoadState('networkidle');
  await page.getByRole('tab', { name: 'All' }).click(); await page.waitForLoadState('networkidle'); await page.waitForTimeout(300);
  ok('found by invoice number', await eventually(async () => (await page.getByRole('link', { name: new RegExp(`Revathi ${run}`) }).count()) === 1));
  await page.getByLabel('Find an order').fill(`zz-nobody-${run}`);
  await page.getByText('No orders match that.').waitFor();
  ok('a search that matches nothing says so', true);

  // ==========================================================================================
  console.log('\nan order that owes');
  // ==========================================================================================
  await page.goto(`${WEB}/orders/${A.id}`, { waitUntil: 'networkidle' });
  ok('the order: who, what needs doing, still owed', (await text()).includes('Blouse to be stitched') && (await text()).includes(rs(owedA)));
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByLabel('Amount for payment 1').fill(String(owedA / 100 + 500));
  ok('more than is owed: refused before it is sent ("Over by")', /Over by/.test(await text()) && await page.getByRole('dialog', { name: 'Take payment' }).getByRole('button', { name: 'Take payment' }).isDisabled());
  await page.getByLabel('Amount for payment 1').fill('5000');
  await page.getByRole('dialog', { name: 'Take payment' }).getByRole('button', { name: 'Take payment' }).dblclick();
  await page.getByText('Payment taken.').waitFor();
  eq('Rs 5,000 taken, pressed twice: one payment recorded', payments(A.id), 2);
  await page.getByText(rs(owedA - 500000)).first().waitFor();
  ok('still owed goes down by it', true);
  await shot('order-owing');

  await page.getByRole('button', { name: 'Mark ready' }).click();
  await page.getByText('Marked ready.').waitFor();
  ok('Mark ready: said, and it now reads "Ready to collect"', await eventually(async () => (await text()).includes('Ready to collect')));

  answers.push(false);
  await page.getByRole('button', { name: 'Hand over' }).click();
  await page.waitForTimeout(800);
  ok('Hand over with money owed, answered no: not handed over', db('return (await p.sale.findUnique({ where: { id: args[0] }, select: { handedOverAt: true } })).handedOverAt', A.id) === null);
  answers.push(true);
  await page.getByRole('button', { name: 'Hand over' }).click();
  // 13 Oct audit: goods out with money owed is credit, so a cashier is asked for a manager.
  const handAppr = page.getByRole('dialog', { name: 'Manager approval' });
  await handAppr.waitFor({ timeout: 10_000 });
  ok('Hand over with money owed: a cashier is asked for a manager, as for credit at the counter', true);
  await handAppr.getByLabel('Reason').fill('Regular customer, pays Saturday');
  await handAppr.getByLabel('Manager PIN').fill(PEOPLE.manager.pin);
  await handAppr.getByRole('button', { name: 'Approve' }).click();
  await page.getByText('Handed over with money still owed.').waitFor();
  ok('answered yes: handed over, the amount owed recorded on it', await eventually(async () => (await text()).includes(`Handed over with ${rs(owedA - 500000)} still owed.`)));
  await page.getByRole('button', { name: 'Take payment' }).click();
  const dlg = page.getByRole('dialog', { name: 'Take payment' });
  await dlg.getByRole('button', { name: 'UPI', exact: true }).click();
  await dlg.getByLabel('UPI reference').fill(utr());
  await dlg.getByRole('button', { name: 'Take payment' }).click();
  await page.getByText('Paid in full', { exact: true }).waitFor();
  ok('the rest collected after hand-over: paid in full', true);
  eq('three payments in all', payments(A.id), 3);

  // ==========================================================================================
  console.log('\na paid order');
  // ==========================================================================================
  await page.goto(`${WEB}/orders/${B.id}`, { waitUntil: 'networkidle' });
  ok('fully paid: no Take payment', (await page.getByRole('button', { name: 'Take payment' }).count()) === 0 && (await text()).includes('Paid in full'));
  await page.getByRole('button', { name: 'Hand over' }).click();
  await page.getByText('Handed over.').waitFor();
  ok('handed over with no question asked', true);
  await page.goto(`${WEB}/orders`, { waitUntil: 'networkidle' });
  await page.getByRole('tab', { name: 'Complete' }).click(); await page.waitForLoadState('networkidle'); await page.waitForTimeout(300);
  await page.getByLabel('Find an order').fill(`Revathi ${run}`);
  await page.waitForTimeout(800);
  eq('Complete lists both: handed over and paid', await page.getByRole('link', { name: new RegExp(`Revathi ${run}`) }).count(), 2);

  await fits(page, 'the Orders list');
  await page.goto(`${WEB}/orders/${A.id}`, { waitUntil: 'networkidle' });
  await fits(page, 'an order');
  ok('no raw errors on the order screens', noRawErrors(await text()));
} catch (e) {
  ok('the run finished', false, String(e?.message ?? e).split('\n').slice(0, 3).join(' | '));
} finally {
  await browser.close();
}
finish();
