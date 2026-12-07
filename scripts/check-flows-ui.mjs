/**
 * check-flows-ui -- the flows no other suite drove by hand (10 Oct, "test every flow by UI"):
 *   A  selling at a different price: a manager's PIN, and the bill carries the new price
 *   B  a bank transfer sale: waits under Payments to check, "It arrived" counts it
 *   C  a cheque that bounces: "It bounced", a reason, and the bill is owed again
 *   D  a return on a bill whose cheque has not cleared: held, said in words, with the way out
 *   E  Income Tax 269ST on a later instalment: the Orders screen refuses ₹2,00,000+ cash on one bill
 * The demo shop's ways to pay are put back as they were at the end.
 *
 *     node scripts/check-flows-ui.mjs
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, ok, finish, eventually, call, db, answerAsked, PEOPLE } from './lib/pos.mjs';

console.log('\ncheck-flows-ui\n');
const run = String(Date.now()).slice(-6);
const methodsBefore = db(`return (await p.shopSettings.findUnique({ where: { clientId: 'dev-shop' } })).enabledPaymentMethods`);
const upiBefore = db(`return (await p.shopSettings.findUnique({ where: { clientId: 'dev-shop' } })).upiId`);
db(`return p.shopSettings.update({ where: { clientId: 'dev-shop' }, data: { enabledPaymentMethods: ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CHEQUE'], upiId: 'lakshmisilks@okhdfcbank' } })`);
const payment = (ref) => db(`return p.payment.findFirst({ where: { reference: args[0] }, select: { id: true, status: true, saleId: true } })`, ref);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const answers = answerAsked(page);
const made = [];

async function sell(code) {
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  await page.getByLabel('Find an item').fill(code);
  await page.getByLabel('Find an item').press('Enter');
  await page.getByRole('button', { name: 'One more' }).first().waitFor();
}
const pay = () => page.getByRole('dialog', { name: 'Take payment' });

try {
  // ======================================================================================
  console.log('A  selling at a different price');
  // ======================================================================================
  await signIn(page, 'cashier', '/sell');
  await sell('COT-011');
  answers.push('700');
  await page.getByRole('button', { name: /^Change the price of/ }).first().click();
  await page.getByText('was ₹849').first().waitFor({ timeout: 5000 });
  ok('the cashier types ₹700 and the line says so', true);
  await page.getByRole('button', { name: 'Take payment' }).click();
  await pay().getByRole('button', { name: 'Complete sale' }).click();
  const appr = page.getByRole('dialog', { name: 'Manager approval' });
  await appr.waitFor({ timeout: 10_000 });
  ok('a cashier changing a price is asked for a manager', true);
  await appr.getByLabel('Reason').fill('Old stock, a small mark on the pallu');
  await appr.getByLabel('Manager PIN').fill(PEOPLE.manager.pin);
  await appr.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('button', { name: 'Next sale' }).waitFor({ timeout: 15_000 });
  await eventually(() => db(`return p.sale.count({ where: { clientId: 'dev-shop', totalPaise: 70000, createdAt: { gt: new Date(Date.now() - 60000) } } })`) > 0, 10_000);
  const priced = db(`const s = await p.sale.findFirst({ where: { clientId: 'dev-shop' }, orderBy: { createdAt: 'desc' }, include: { lines: true } }); return { total: s.totalPaise, unit: s.lines[0].unitPricePaise, id: s.id }`);
  ok('approved: the bill is ₹700, the line at ₹700', priced.total === 70000 && priced.unit === 70000, JSON.stringify(priced));
  made.push(priced.id);

  // ======================================================================================
  console.log('\nB  a bank transfer sale');
  // ======================================================================================
  const utr = `HDFCN${run}${run}`;
  await sell('COT-011');
  await page.getByRole('button', { name: 'Take payment' }).click();
  await pay().getByRole('button', { name: 'Bank transfer', exact: true }).click();
  ok('Bank transfer asks for a UTR and says it counts when it arrives',
    (await pay().getByLabel('Bank transfer UTR').count()) === 1 && (await pay().getByText(/Counted when it arrives/).count()) === 1);
  await pay().getByLabel('Bank transfer UTR').fill(utr.toLowerCase());
  ok('the UTR is put in capitals as it is typed', (await pay().getByLabel('Bank transfer UTR').inputValue()) === utr);
  await pay().getByRole('button', { name: 'Complete sale' }).click();
  await page.getByRole('button', { name: 'Next sale' }).waitFor({ timeout: 15_000 });
  ok('saved; the receipt says it is being checked', (await page.getByText('Bank transfer').count()) > 0 && (await page.getByText(/being checked/).count()) > 0);
  made.push(payment(utr).saleId);
  await page.goto(`${WEB}/payment-checks`, { waitUntil: 'networkidle' });
  const bRow = page.getByRole('listitem').filter({ hasText: utr });
  ok('it waits under Payments to check, as Bank transfer, with It arrived', (await bRow.getByText('Bank transfer').count()) > 0 && (await bRow.getByRole('button', { name: 'It arrived' }).count()) === 1);
  await bRow.getByRole('button', { name: 'It arrived' }).click();
  ok('It arrived: counted as money', await eventually(() => payment(utr).status === 'COLLECTED', 10_000));

  // ======================================================================================
  console.log('\nC  a cheque that bounces');
  // ======================================================================================
  const bounceRef = `${run} / SBI`;
  await sell('COT-011');
  await page.getByRole('button', { name: 'Take payment' }).click();
  await pay().getByRole('button', { name: 'Cheque', exact: true }).click();
  await pay().getByLabel('Cheque number').fill(run);
  await pay().getByLabel('Cheque bank').fill('SBI');
  await pay().getByRole('button', { name: 'Complete sale' }).click();
  await page.getByRole('button', { name: 'Next sale' }).waitFor({ timeout: 15_000 });
  const bounced = payment(bounceRef);
  made.push(bounced.saleId);
  await signIn(page, 'owner', '/payment-checks');
  const cRow = page.getByRole('listitem').filter({ hasText: bounceRef });
  await cRow.waitFor();
  answers.push('Bounced, insufficient funds');
  await cRow.getByRole('button', { name: 'It bounced' }).click();
  ok('It bounced, with a reason: not money', await eventually(() => payment(bounceRef).status === 'VOID', 10_000));
  const owed = db(`return p.sale.findUnique({ where: { id: args[0] }, select: { status: true } })`, bounced.saleId);
  ok('and the bill is owed again', owed.status === 'BALANCE_DUE', JSON.stringify(owed));
  await page.goto(`${WEB}/orders`, { waitUntil: 'networkidle' });
  await page.getByRole('tab', { name: 'Due' }).click();
  await page.waitForLoadState('networkidle');
  const invoiceNo = db(`return (await p.sale.findUnique({ where: { id: args[0] } })).invoiceNo`, bounced.saleId);
  await page.getByLabel('Find an order').fill(invoiceNo);
  ok('it shows under Orders → Due, to be chased', await eventually(async () => (await page.getByText('₹849 due').count()) > 0, 10_000));

  // ======================================================================================
  console.log('\nD  a return on a bill whose cheque has not cleared');
  // ======================================================================================
  const counterId = db(`return (await p.counter.findFirst({ where: { clientId: 'dev-shop' } })).id`);
  const cot = db(`return p.item.findFirst({ where: { clientId: 'dev-shop', code: 'COT-011' }, select: { id: true, pricePaise: true } })`);
  const waiting = (await call('cashier', 'POST', '/sales', { onceKey: `flows-${run}-d`, counterId, lines: [{ itemId: cot.id, qty: 1 }],
    payments: [{ method: 'CHEQUE', amountPaise: cot.pricePaise, reference: `${String(Number(run) + 1).padStart(6, '0').slice(-6)} / HDFC` }] })).sale;
  made.push(waiting.id);
  await page.goto(`${WEB}/bills/${waiting.id}/return`, { waitUntil: 'networkidle' });
  await page.getByText(/still being checked/).first().waitFor({ timeout: 10_000 });
  ok('held: "a payment on this bill is still being checked", with Open Payment checks',
    (await page.getByRole('link', { name: 'Open Payment checks' }).count()) === 1 && (await page.getByRole('button', { name: 'Record return' }).count()) === 0);

  // ======================================================================================
  console.log('\nE  Income Tax 269ST on a later instalment');
  // ======================================================================================
  const kan = db(`return p.item.findFirst({ where: { clientId: 'dev-shop', code: 'KAN-001' }, select: { id: true, pricePaise: true } })`);
  const cust = await call('cashier', 'POST', '/customers', { phone: '95' + String(Date.now()).slice(-8), name: `Bride ${run}` });
  const bridal = (await call('cashier', 'POST', '/sales', { onceKey: `flows-${run}-e`, counterId, kind: 'KEPT', customerId: (cust.customer ?? cust).id,
    lines: [{ itemId: kan.id, qty: 20 }], payments: [{ method: 'CASH', amountPaise: 15_000_000 }] })).sale;
  made.push(bridal.id);
  await page.goto(`${WEB}/orders/${bridal.id}`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Take payment' }).click();
  // Collecting a balance offers the shop's own ways to pay and its UPI QR, as at the counter (live, 12 Oct).
  ok('collecting offers the shop\'s ways to pay, cheque included', (await pay().getByRole('button', { name: 'Cheque', exact: true }).count()) === 1);
  await pay().getByRole('button', { name: 'UPI', exact: true }).click();
  ok('and UPI shows the shop\'s QR for the balance', await eventually(async () => (await pay().getByText(/Scan to pay/).count()) > 0, 5000));
  await pay().getByRole('button', { name: 'Cash', exact: true }).click();
  await pay().getByLabel('Amount for payment 1').fill('60000');
  await pay().getByRole('button', { name: 'Take payment' }).click();
  await page.getByText(/269ST/).first().waitFor({ timeout: 10_000 }).catch(() => {});
  ok('₹60,000 cash on a bill that took ₹1,50,000 in cash: refused, naming the law and ₹49,999',
    (await page.getByText(/269ST.*at most ₹49,999 in cash/).count()) > 0);
  ok('and nothing was taken', db(`return p.payment.count({ where: { saleId: args[0] } })`, bridal.id) === 1);
  await pay().getByLabel('Amount for payment 1').fill('49999');
  await pay().getByRole('button', { name: 'Take payment' }).click();
  ok('₹49,999 is taken', await eventually(() => db(`return p.payment.count({ where: { saleId: args[0] } })`, bridal.id) === 2, 10_000));
} catch (e) {
  await page.screenshot({ path: 'C:/Users/HP/AppData/Local/Temp/claude/D--villy-pos/b3ae137d-3fe4-4eaf-814a-1ecb7f93a856/scratchpad/flows-fail.png' }).catch(() => {});
  throw e;
} finally {
  db(`return p.shopSettings.update({ where: { clientId: 'dev-shop' }, data: { enabledPaymentMethods: args[0], upiId: args[1] } })`, methodsBefore, upiBefore);
  // Out of the demo shop's Due and Waiting lists, which other suites read.
  const ids = made.filter(Boolean);
  if (ids.length) db(`return p.sale.updateMany({ where: { id: { in: args[0] } }, data: { status: 'COMPLETED' } })`, ids);
  await browser.close();
}
finish();
