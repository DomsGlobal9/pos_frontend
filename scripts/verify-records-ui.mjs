/**
 * verify-records-ui -- the screens that find what already happened, every control, on the real
 * local till: Bills (search, filters, paging, print, return/exchange links), a credit note,
 * Customers (search by name and by number, the card, store credit history, owed), Payments to check
 * (arrived / never arrived), Activity (manager yes, cashier no), Home's tiles, the menu, Not found.
 *
 *     node scripts/verify-records-ui.mjs [screenshot-folder]
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, call, signIn, db, ok, eq, finish, fits, noRawErrors, eventually, answerAsked, utr, choose } from './lib/pos.mjs';

const SHOTS = process.argv[2] ?? null;
const run = Date.now().toString(36);

// ---- what the screens will be asked about, made the way the till makes it ------------------
const shop = await call('cashier', 'GET', '/shop');
const counterId = shop.counters[0].id;
const item = async (code) => (await call('cashier', 'GET', `/sales/items?q=${code}`)).items.find(i => i.code === code);
const cot = await item('COT-010');
const blo = await item('BLO-101');
const phone10 = '95' + String(Date.now()).slice(-8);
const cust = await call('cashier', 'POST', '/customers', { phone: phone10, name: `Meera ${run}` });
const customerId = (cust.customer ?? cust).id;
const sale = (n, lines, payments, extra = {}) => call('cashier', 'POST', '/sales', { onceKey: `rec-ui-${run}-${n}`, counterId, lines, payments, ...extra }).then(r => r.sale);
const ARRIVED_UTR = utr();
const S1 = await sale('s1', [{ itemId: cot.id, qty: 1 }, { itemId: blo.id, qty: 1 }], [{ method: 'UPI', amountPaise: cot.pricePaise + blo.pricePaise, reference: utr() }], { customerId });
const S2 = await sale('s2', [{ itemId: blo.id, qty: 1 }], [{ method: 'CASH', amountPaise: blo.pricePaise }]);
const ret = await call('cashier', 'POST', `/returns/bill/${S1.id}`, {
  onceKey: `rec-ui-${run}-r1`, counterId, lines: [{ saleLineId: S1.lines.find(l => l.unitPricePaise === blo.pricePaise).id, qty: 1 }],
  reason: 'Wrong size', refund: { method: 'STORE_CREDIT' }, approval: { pin: '2468', reason: 'Checked' }
});
const K = await sale('k1', [{ itemId: cot.id, qty: 1 }], [{ method: 'CASH', amountPaise: 50000 }], { kind: 'KEPT', customerId });
const U1 = await sale('u1', [{ itemId: blo.id, qty: 1 }], [{ method: 'UPI', amountPaise: blo.pricePaise, unconfirmed: true }]);
const U2 = await sale('u2', [{ itemId: blo.id, qty: 1 }], [{ method: 'CARD', amountPaise: blo.pricePaise, unconfirmed: true }]);
const rs = (p) => '₹' + (p / 100).toLocaleString('en-IN');

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
// A test browser has no printer: count the print instead of opening a dialog.
await context.addInitScript(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
const page = await context.newPage();
const answers = answerAsked(page)   // in-app question box, not window.prompt
const text = () => page.locator('body').innerText();
const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }); };
const see = (t, ms = 10_000) => page.getByText(t, { exact: false }).first().waitFor({ timeout: ms }).then(() => true, () => false);
const settle = async () => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(400); };

console.log('\nverify-records-ui\n');
try {
  await signIn(page, 'cashier', '/bills');

  // ==========================================================================================
  console.log('Bills');
  // ==========================================================================================
  await page.getByLabel('Find a bill').fill(S1.invoiceNo); await settle();
  eq('found by its invoice number', await page.getByRole('link', { name: new RegExp(S1.invoiceNo.replace(/[/]/g, '\\/')) }).count(), 1);
  await page.getByLabel('Find a bill').fill(`${phone10.slice(0, 5)} ${phone10.slice(5)}`); await settle();
  ok('found by the customer\'s number typed with a space', (await text()).includes(S1.invoiceNo));
  await page.getByLabel('Find a bill').fill(`Meera ${run}`); await settle();
  ok('found by the customer\'s name', (await text()).includes(S1.invoiceNo));
  await page.getByLabel('Find a bill').fill(`Meera ${run} 2`); await settle();
  ok('a name with a stray digit does not match every phone with that digit', await eventually(async () => !(await text()).includes(S2.invoiceNo)));
  await page.getByLabel('Find a bill').fill('');
  await choose(page.getByLabel('When'), 'today'); await settle();
  await choose(page.getByLabel('Paid by'), 'UPI'); await settle();
  ok('Today + UPI: our UPI bill shows, our cash bill does not', await eventually(async () => {
    const upiRows = await page.locator('a[href^="/bills/"]').allInnerTexts();
    return upiRows.some(t => t.includes(S1.invoiceNo)) && !upiRows.some(t => t.includes(S2.invoiceNo));
  }));
  await choose(page.getByLabel('Paid by'), ''); await settle();
  const first = await page.locator('a[href^="/bills/"]').count();
  if (await page.getByRole('button', { name: 'Show older' }).count()) {
    await page.getByRole('button', { name: 'Show older' }).click(); await settle();
    ok('Show older adds the older bills below, keeping the ones already shown', await eventually(async () => (await page.locator('a[href^="/bills/"]').count()) > first
      && (await page.locator('a[href^="/bills/"]').first().innerText()).length > 0));
  } else ok('(one page of bills today -- paging not needed)', first > 0);
  await shot('bills');

  // ==========================================================================================
  console.log('\na bill, its return, its credit note');
  // ==========================================================================================
  await page.goto(`${WEB}/bills/${S1.id}`, { waitUntil: 'networkidle' });
  ok('the bill opens as charged, with who it was for', (await text()).includes(S1.invoiceNo) && (await text()).includes(`Meera ${run}`));
  await page.getByRole('button', { name: /^Print/ }).click();
  await page.waitForTimeout(800);
  ok('Print prints, and is counted', await eventually(async () => (await page.evaluate(() => window.__printed)) === 1
    && db('return (await p.sale.findUnique({ where: { id: args[0] }, select: { printCount: true } })).printCount', S1.id) === 1));
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Print again' }).click();
  await page.waitForTimeout(800);
  ok('the second copy says Print again and is marked DUPLICATE', /DUPLICATE/.test(await text()));
  ok('Return and Exchange are offered', await page.getByRole('link', { name: 'Return', exact: true }).isVisible() && await page.getByRole('link', { name: 'Exchange', exact: true }).isVisible());
  await page.getByRole('link', { name: new RegExp(ret.creditNote.creditNoteNo.replace(/[/]/g, '\\/')) }).click();
  await page.waitForURL(/\/returns\//);
  ok('the credit note opens from the bill', await see(ret.creditNote.creditNoteNo));
  await page.getByRole('button', { name: 'Print' }).click();
  await page.getByRole('link', { name: new RegExp(`Bill ${S1.invoiceNo.replace(/[/]/g, '\\/')}`) }).click();
  await page.waitForURL(new RegExp(`/bills/${S1.id}`));
  ok('and leads back to its bill', true);
  await page.getByRole('link', { name: new RegExp(`Meera ${run}`) }).click();
  await page.waitForURL(/\/customers\//);
  ok('the customer on the bill opens their card', await see(`Store credit`));

  // ==========================================================================================
  console.log('\nCustomers');
  // ==========================================================================================
  ok('the card: store credit from the return, and the credit note it came from', await see(`Store credit: ${rs(blo.pricePaise)}`) && (await text()).includes(ret.creditNote.creditNoteNo), (await text()).slice(0, 400));
  ok('what they owe on kept orders, as a way to the orders', (await text()).includes(`Owes ${rs(cot.pricePaise - 50000)}`));
  await page.getByRole('link', { name: new RegExp(S1.invoiceNo.replace(/[/]/g, '\\/')) }).first().click();
  await page.waitForURL(new RegExp(`/bills/${S1.id}`));
  ok('a recent bill on the card opens the bill', true);
  await page.goto(`${WEB}/customers`, { waitUntil: 'networkidle' });
  await page.getByLabel('Find a customer').fill(`meera ${run}`); await settle();
  ok('found by name, any case', await eventually(async () => (await page.locator('a[href^="/customers/"]').count()) === 1));
  await page.getByLabel('Find a customer').fill(phone10.slice(-6)); await settle();
  ok('found by the end of their number', (await text()).includes(`Meera ${run}`));
  await page.getByLabel('Find a customer').fill(`Meera ${run} 5`); await settle();
  ok('a name with a stray digit finds no one by accident', await eventually(async () => (await page.locator('a[href^="/customers/"]').count()) === 0));
  await shot('customers');

  // ==========================================================================================
  console.log('\nPayments to check');
  // ==========================================================================================
  await page.goto(`${WEB}/payment-checks`, { waitUntil: 'networkidle' });
  ok('both unconfirmed payments are listed', (await text()).includes(U1.invoiceNo) && (await text()).includes(U2.invoiceNo));
  const rowOf = (inv) => page.locator('li', { hasText: inv });
  answers.push(ARRIVED_UTR);
  await rowOf(U1.invoiceNo).getByRole('button', { name: 'It arrived' }).click();
  await page.getByText('Marked as received.').waitFor();
  const p1 = db('return p.payment.findFirst({ where: { saleId: args[0] }, select: { status: true, reference: true } })', U1.id);
  eq('It arrived: collected, with the reference typed', [p1.status, p1.reference], ['COLLECTED', ARRIVED_UTR]);
  answers.push('Not in the bank statement');
  await rowOf(U2.invoiceNo).getByRole('button', { name: 'Never arrived' }).click();
  // A cashier: a manager agrees with their PIN (verify-void-skip-ui covers every branch of this).
  await page.getByLabel('Manager PIN').fill('2468');
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.getByText('Marked as never arrived.').waitFor();
  eq('Never arrived: the payment is voided, kept on record', db('return (await p.payment.findFirst({ where: { saleId: args[0] }, select: { status: true } })).status', U2.id), 'VOID');
  ok('both gone from the list', await eventually(async () => !(await text()).includes(U1.invoiceNo) && !(await text()).includes(U2.invoiceNo)));

  // ==========================================================================================
  console.log('\nActivity, Home, the menu, Not found');
  // ==========================================================================================
  await page.goto(`${WEB}/activity`, { waitUntil: 'networkidle' });
  ok('a cashier is refused the activity log, in words', await see('Only a manager or the owner can see this'), (await text()).slice(0, 300));
  await signIn(page, 'manager', '/activity');
  ok('a manager sees it, with today\'s approval', /Approval given|approval/i.test(await text()));
  await signIn(page, 'cashier', '/');
  for (const [name, path] of [['New sale', '/sell'], ['Find a bill', '/bills']]) {
    await page.goto(`${WEB}/`, { waitUntil: 'networkidle' });
    await page.getByRole('link', { name }).first().click();
    await page.waitForURL(new RegExp(`${path}$`));
    ok(`Home: "${name}" goes to ${path}`, true);
  }
  for (const [name, path] of [['Sell', '/sell'], ['Orders', '/orders'], ['Customers', '/customers'], ['More', '/more'], ['Home', '/']]) {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true }).click();
    await page.waitForURL(new RegExp(`${path === '/' ? '/$' : path + '$'}`));
    ok(`menu: ${name}`, true);
  }
  await page.goto(`${WEB}/no-such-page`, { waitUntil: 'networkidle' });
  ok('a wrong address: "Not found", said kindly, with a way back', (await text()).includes('Not found') && await page.getByRole('link', { name: 'Go to Sell' }).isVisible());

  for (const p of ['/bills', `/bills/${S1.id}`, '/customers', `/customers/${customerId}`, '/payment-checks']) {
    await page.goto(`${WEB}${p}`, { waitUntil: 'networkidle' });
    await fits(page, p);
    ok(`${p}: no raw errors`, noRawErrors(await text()));
  }
} catch (e) {
  await page.screenshot({ path: 'C:/Users/HP/AppData/Local/Temp/claude/D--villy-inventory/b0515222-d1e8-4e80-92e0-ce262eaa409d/scratchpad/sweep/records-fail.png' }).catch(() => {});
  ok('the run finished', false, String(e?.message ?? e).split('\n').slice(0, 3).join(' | '));
} finally {
  await browser.close();
}
finish();
