/**
 * verify-void-skip-ui -- two decisions of 30 Sep, every branch, on the real local till.
 *
 *   NEVER ARRIVED needs a manager and a reason. A cashier gets the manager-PIN sheet (reason carried
 *   over); a wrong PIN, a PIN without the right, Back, and a cancelled or empty reason all leave the
 *   payment untouched. A manager does it alone, still with a reason. Both answers are in the log.
 *
 *   LEAVE A BILL OUT OF INVENTORY: owner only, a typed reason, the bills behind it go, kept on the
 *   screen as "left out", in the log. A return against the left-out bill says why Inventory refuses
 *   it. A stale screen cannot leave out a different bill; a key problem cannot be "left out".
 *
 *     1. INVENTORY_BASE_URL=http://127.0.0.1:4091 in backend/.env, backend restarted
 *     2. node scripts/verify-void-skip-ui.mjs [screenshot-folder]
 *     3. INVENTORY_BASE_URL back to empty, backend restarted
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, call, signIn, db, ok, eq, finish, fits, noRawErrors, eventually, answerAsked, utr } from './lib/pos.mjs';
import { standIn } from './lib/inventory-standin.mjs';
const UTR_A = utr(), UTR_P = utr(), UTR_K = utr(), UTR_F = utr(), UTR_G = utr();

const SHOTS = process.argv[2] ?? null;
const run = Date.now().toString(36).toUpperCase();
const KEY = `sk_test_${run}_${'x'.repeat(24)}`;
const v = (n, price, stock) => ({ variantCode: `VS-${run}-${n}`, sku: `VS-${run}-${n}`, barcode: null, size: 'Free', colour: 'Teal', pricePaise: price, hsn: '5208', taxRateBps: 500, taxSlabbed: false, priceIsExclusive: false, stock: { available: stock } });
const products = [{ productCode: `VSP-${run}`, title: `Void-skip saree ${run}`, images: [], variants: [v(1, 120000, 30), v(2, 80000, 30)] }];
const { server, state } = await standIn({ port: 4091, key: KEY, products });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const answers = answerAsked(page)   // in-app question box, not window.prompt
const text = () => page.locator('body').innerText();
const see = (t, ms = 20_000) => page.getByText(t, { exact: false }).first().waitFor({ timeout: ms }).then(() => true, () => false);
const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }); };
const status = () => call('owner', 'GET', '/inventory-link');
const rs = (p) => '₹' + (p / 100).toLocaleString('en-IN');
const payOf = (saleId) => db('return p.payment.findFirst({ where: { saleId: args[0] }, select: { status: true, checkedNote: true, checkedById: true } })', saleId);
const lastAudit = (action, subject) => db('return p.auditLog.findFirst({ where: { clientId: "dev-shop", action: args[0], subject: args[1] }, orderBy: { createdAt: "desc" }, select: { actorId: true, detail: true } })', action, subject);

console.log('\nverify-void-skip-ui\n');
try {
  const counterId = (await call('cashier', 'GET', '/shop')).counters[0].id;
  const blo = db('return p.item.findFirst({ where: { clientId: "dev-shop", code: "BLO-101" }, select: { id: true, pricePaise: true } })');
  const upiSale = (n) => call('cashier', 'POST', '/sales', { onceKey: `vs-${run}-${n}`, counterId, lines: [{ itemId: blo.id, qty: 1 }], payments: [{ method: 'UPI', amountPaise: blo.pricePaise, unconfirmed: true }] }).then(r => r.sale);
  const U1 = await upiSale('u1'); const U2 = await upiSale('u2'); const U3 = await upiSale('u3');
  const pay = (s) => db('return (await p.payment.findFirst({ where: { saleId: args[0] }, select: { id: true } })).id', s.id);

  // ==========================================================================================
  console.log('never arrived -- the server');
  // ==========================================================================================
  let r = await call('cashier', 'POST', `/payments/${pay(U1)}/resolve`, { arrived: false, note: 'Not in the bank' }, { raw: true });
  eq('a cashier alone: refused, a manager is needed (403 APPROVAL_REQUIRED, PAYMENT_VOID)', [r.status, r.code, r.json?.details?.kind], [403, 'APPROVAL_REQUIRED', 'PAYMENT_VOID']);
  ok('...said in words, with the amount', /A manager needs to agree that this ₹[\d,]+ UPI payment never arrived\./.test(r.json?.message ?? ''), r.json?.message);
  r = await call('manager', 'POST', `/payments/${pay(U1)}/resolve`, { arrived: false }, { raw: true });
  eq('a manager with no reason: refused (400 REASON_REQUIRED)', [r.status, r.code], [400, 'REASON_REQUIRED']);
  r = await call('cashier', 'POST', `/payments/${pay(U1)}/resolve`, { arrived: false, approval: { pin: '4455', reason: 'Not in the bank' } }, { raw: true });
  eq('a cashier with a senior cashier\'s PIN (a PIN, but no right): refused', [r.status, r.code], [403, 'NOT_PERMITTED']);
  eq('after all three, the payment is still being checked', payOf(U1.id).status, 'NEEDS_CHECKING');

  // ==========================================================================================
  console.log('\nnever arrived -- a cashier at the screen');
  // ==========================================================================================
  await signIn(page, 'cashier', '/payment-checks');
  const rowOf = (inv) => page.locator('li', { hasText: inv });
  await rowOf(U1.invoiceNo).waitFor();
  answers.push(false);
  await rowOf(U1.invoiceNo).getByRole('button', { name: 'Never arrived' }).click();
  await page.waitForTimeout(500);
  ok('the reason box cancelled: nothing changes, no PIN asked', payOf(U1.id).status === 'NEEDS_CHECKING' && (await page.getByLabel('Manager PIN').count()) === 0);
  answers.push('ab');
  await rowOf(U1.invoiceNo).getByRole('button', { name: 'Never arrived' }).click();
  ok('a reason of two letters: "Write why, in a few words." and nothing changes', await see('Write why, in a few words.') && payOf(U1.id).status === 'NEEDS_CHECKING');

  answers.push('Not in the bank statement for today');
  await rowOf(U1.invoiceNo).getByRole('button', { name: 'Never arrived' }).click();
  ok('a real reason: the manager approval sheet opens', await page.getByLabel('Manager PIN').waitFor({ timeout: 20_000 }).then(() => true, () => false));
  ok('it says exactly what is being agreed to', (await text()).includes(`Marking the ${rs(blo.pricePaise)} UPI payment on ${U1.invoiceNo} as never arrived. The customer will owe it again.`));
  eq('the reason already typed is carried over', await page.getByLabel('Reason').inputValue(), 'Not in the bank statement for today');
  await shot('void-approval');
  await page.getByLabel('Manager PIN').fill('0000');
  await page.getByRole('button', { name: 'Approve' }).click();
  ok('a wrong PIN: "That PIN was not recognised." and still being checked', await see('That PIN was not recognised.') && payOf(U1.id).status === 'NEEDS_CHECKING');
  await page.getByRole('button', { name: 'Back', exact: true }).last().click();
  ok('Back: the sheet closes, the payment still on the list', (await page.getByLabel('Manager PIN').count()) === 0 && (await rowOf(U1.invoiceNo).count()) === 1);

  answers.push('Not in the bank statement for today');
  await rowOf(U1.invoiceNo).getByRole('button', { name: 'Never arrived' }).click();
  await page.getByLabel('Manager PIN').fill('2468');
  await page.getByRole('button', { name: 'Approve' }).click();
  ok('the manager\'s PIN: "Marked as never arrived."', await see('Marked as never arrived.'));
  const p1 = payOf(U1.id);
  eq('the payment: voided, with the reason on it', [p1.status, p1.checkedNote], ['VOID', 'Not in the bank statement for today']);
  const a1 = db('return p.approval.findFirst({ where: { clientId: "dev-shop", kind: "PAYMENT_VOID" }, orderBy: { createdAt: "desc" }, select: { requestedById: true, approvedById: true, reason: true } })');
  eq('an approval: asked by the cashier, agreed by the manager, with the reason', [a1.requestedById, a1.approvedById, a1.reason], ['dev-cashier', 'dev-manager', 'Not in the bank statement for today']);
  const l1 = lastAudit('payment.resolved', U1.invoiceNo);
  eq('the activity log: never arrived, the amount, the reason, who agreed', [l1.actorId, l1.detail.outcome, l1.detail.amountPaise, l1.detail.reason, l1.detail.approvedBy],
    ['dev-cashier', 'NEVER_ARRIVED', blo.pricePaise, 'Not in the bank statement for today', 'Meena (manager)']);
  ok('it leaves the list', await eventually(async () => (await rowOf(U1.invoiceNo).count()) === 0));
  const owed = db('return p.sale.findUnique({ where: { id: args[0] }, select: { status: true } })', U1.id);
  eq("and the bill now shows money owed", owed.status, "BALANCE_DUE");
  ok('no raw errors on the screen', noRawErrors(await text()));

  // ==========================================================================================
  console.log('\nnever arrived -- a manager at the screen');
  // ==========================================================================================
  await signIn(page, 'manager', '/payment-checks');
  await rowOf(U2.invoiceNo).waitFor();
  answers.push('Customer\'s bank reversed it');
  await rowOf(U2.invoiceNo).getByRole('button', { name: 'Never arrived' }).click();
  ok('a manager: done at once, no PIN asked', await see('Marked as never arrived.') && (await page.getByLabel('Manager PIN').count()) === 0);
  const l2 = lastAudit('payment.resolved', U2.invoiceNo);
  eq('in the log as the manager, with the reason, no second approver', [l2.actorId, l2.detail.reason, l2.detail.approvedBy ?? null], ['dev-manager', 'Customer\'s bank reversed it', null]);
  answers.push(UTR_A);
  await rowOf(U3.invoiceNo).getByRole('button', { name: 'It arrived' }).click();
  ok('It arrived: still one click and a reference', await see('Marked as received.'));
  const l3 = lastAudit('payment.resolved', U3.invoiceNo);
  eq('...and now in the log too, with the reference', [l3.detail.outcome, l3.detail.reference], ['ARRIVED', UTR_A]);
  r = await call('manager', 'POST', `/payments/${pay(U3)}/resolve`, { arrived: false, note: 'Changed my mind' }, { raw: true });
  eq('a confirmed payment cannot then be voided here (409)', [r.status, r.code], [409, 'ALREADY_RESOLVED']);
  await page.goto(`${WEB}/activity`, { waitUntil: 'networkidle' });
  ok('the Activity screen lists them as "Payment checked"', await see('Payment checked'));

  // ==========================================================================================
  console.log('\nleave a bill out of Inventory -- setting up a stop');
  // ==========================================================================================
  const health = await (await fetch('http://localhost:4007/api/v1/health')).json();
  ok('(the backend knows where Inventory is: INVENTORY_BASE_URL is set)', health.data?.mode !== 'standalone', JSON.stringify(health.data));
  db('return p.inventorySettlement.deleteMany({ where: { clientId: "dev-shop", settledAt: null } })');
  db('return p.inventoryLink.deleteMany({ where: { clientId: "dev-shop" } })');
  await call('owner', 'POST', '/inventory-link/connect', { key: KEY });
  await call('owner', 'POST', '/inventory-link/sync-catalogue', {});
  const id = (n) => db('return (await p.item.findFirst({ where: { clientId: "dev-shop", code: args[0] }, select: { id: true } })).id', `VS-${run}-${n}`);
  const phone = '93' + String(Date.now()).slice(-8);
  const cust = await call('cashier', 'POST', '/customers', { phone, name: `Kavya ${run}` });
  const customerId = (cust.customer ?? cust).id;
  const sell = (n, item, price) => call('cashier', 'POST', '/sales', { onceKey: `vs-${run}-${n}`, counterId, customerId, lines: [{ itemId: id(item), qty: 1 }], payments: [{ method: 'CASH', amountPaise: price }] }).then(r => r.sale);

  state.refuse.add(`VS-${run}-2`);
  const B = await sell('b', 2, 80000);
  ok('Inventory refuses a bill: the queue stops at it', await eventually(async () => (await status()).blocked?.document === B.invoiceNo, 120_000));
  const C = await sell('c', 1, 120000);
  const D = await sell('d', 1, 120000);
  ok('two more bills wait behind it', (await status()).waiting >= 2);

  // ==========================================================================================
  console.log('\nwho may leave a bill out');
  // ==========================================================================================
  const leaveBtn = () => page.getByRole('button', { name: "It can't be fixed — leave this bill out of Inventory" });
  await signIn(page, 'cashier', '/inventory-link');
  await see('Sending to Inventory has stopped');
  ok('a cashier sees the stop, but no way to leave it out', (await leaveBtn().count()) === 0);
  await signIn(page, 'manager', '/inventory-link');
  await see('Sending to Inventory has stopped');
  ok('a manager neither -- owner only', (await leaveBtn().count()) === 0);
  r = await call('manager', 'POST', '/inventory-link/leave-out', { document: B.invoiceNo, reason: 'Trying it as a manager' }, { raw: true });
  eq('...and the server refuses a manager too (403)', r.status, 403);

  // ==========================================================================================
  console.log('\nthe owner leaves it out');
  // ==========================================================================================
  await signIn(page, 'owner', '/inventory-link');
  await leaveBtn().waitFor();
  ok('the owner: "I\'ve fixed it" first, and the way out beside it', (await page.getByRole('button', { name: "I've fixed it — try again" }).count()) === 1 && (await leaveBtn().count()) === 1);
  await leaveBtn().click();
  ok('it asks first, naming the bill', await see(`Leave ${B.invoiceNo} out of Inventory?`));
  ok('and says what it means for stock', (await text()).includes("The items on this bill stay counted in Inventory's stock"));
  await page.getByLabel('Why leave it out').fill('too short');
  ok('a reason under a sentence: "Leave it out" stays off', await page.getByRole('button', { name: 'Leave it out' }).isDisabled());
  await fits(page, 'the leave-out box');
  await page.setViewportSize({ width: 1366, height: 900 });
  await shot('leave-out-form');
  await page.getByRole('button', { name: 'Back', exact: true }).last().click();
  ok('Back: closed, nothing left out, still stopped', (await page.getByLabel('Why leave it out').count()) === 0 && (await status()).blocked?.document === B.invoiceNo);

  r = await call('owner', 'POST', '/inventory-link/leave-out', { document: C.invoiceNo, reason: 'The wrong bill, from an old screen' }, { raw: true });
  eq('naming a different bill than the one stopped (a stale screen): refused, nothing moves', [r.status, r.code, (await status()).blocked?.document], [409, 'STOP_CHANGED', B.invoiceNo]);

  const WHY = 'The saree was deleted in Inventory by mistake and cannot be restored';
  await leaveBtn().click();
  await page.getByLabel('Why leave it out').fill(WHY);
  await page.getByRole('button', { name: 'Leave it out' }).click();
  ok('Leave it out: said, with how many waiting bills went', await see('Left out.', 120_000) && /Left out\. \d+ waiting bills sent\./.test(await text()));
  ok('the bills behind it reach Inventory and are applied', await eventually(async () => state.jobs.get(C.invoiceNo)?.status === 'APPLIED' && state.jobs.get(D.invoiceNo)?.status === 'APPLIED', 90_000));
  ok('the stop is gone', await eventually(async () => !(await status()).blocked));
  await page.reload({ waitUntil: 'networkidle' });
  ok('the screen: no stop, and a "Left out of Inventory" list', await eventually(async () => !(await text()).includes('Sending to Inventory has stopped') && /left out of inventory/i.test(await text())));
  const row = page.locator('li', { hasText: B.invoiceNo });
  const rowText = await row.innerText();
  ok('the left-out row: the bill, the reason, who, and that Inventory has not been told yet',
    rowText.includes(WHY) && rowText.includes('Lakshmi (owner)') && rowText.includes('Inventory not told yet'), rowText);
  ok('...and what Inventory had said, in words', rowText.includes('An item on this bill is not in Inventory.'));
  ok('Inventory never applied the left-out bill', state.jobs.get(B.invoiceNo)?.status !== 'APPLIED');
  const skip = db('return p.inventorySkip.findFirst({ where: { clientId: "dev-shop", document: args[0] }, select: { reason: true, skippedById: true, refusedCode: true, reportedAt: true } })', B.invoiceNo);
  eq('kept on record: reason, who, Inventory\'s code, not yet reported', [skip.reason, skip.skippedById, skip.refusedCode, skip.reportedAt], [WHY, 'dev-owner', 'UNKNOWN_ITEM', null]);
  const l4 = lastAudit('inventory.skipped', B.invoiceNo);
  eq('in the activity log, with the reason', [l4.actorId, l4.detail.reason], ['dev-owner', WHY]);
  ok('no raw codes on the screen', noRawErrors(await text()) && !/UNKNOWN_ITEM|REJECTED|STOP_CHANGED/.test(await text()));
  await shot('left-out');
  r = await call('owner', 'POST', '/inventory-link/leave-out', { document: B.invoiceNo, reason: 'Pressing it a second time' }, { raw: true });
  eq('nothing stopped now: leaving out again is refused (409 NOT_BLOCKED)', [r.status, r.code], [409, 'NOT_BLOCKED']);

  // ==========================================================================================
  console.log('\na return against the left-out bill');
  // ==========================================================================================
  const ret = await call('owner', 'POST', `/returns/bill/${B.id}`, {
    onceKey: `vs-${run}-ret`, counterId, lines: [{ saleLineId: B.lines[0].id, qty: 1 }], reason: 'Wrong colour', refund: { method: 'STORE_CREDIT' }
  });
  const cn = ret.creditNote?.creditNoteNo;
  ok('Inventory has no record of the original: the queue stops at the credit note', await eventually(async () => (await status()).blocked?.document === cn, 120_000));
  await page.reload({ waitUntil: 'networkidle' });
  ok('the screen says why, in words: the original was left out', (await text()).includes(`This is against ${B.invoiceNo}, which was left out of Inventory, so Inventory has no record of it.`));
  await leaveBtn().click();
  await page.getByLabel('Why leave it out').fill(`Return on ${B.invoiceNo}, which Inventory never had`);
  await page.getByRole('button', { name: 'Leave it out' }).click();
  ok('left out too: the queue moves on', await see('Left out.', 120_000) && await eventually(async () => !(await status()).blocked));

  // ==========================================================================================
  console.log('\na stop that is about the key, not a bill');
  // ==========================================================================================
  const E = await sell('e', 2, 80000);
  ok('(another refused bill)', await eventually(async () => (await status()).blocked?.document === E.invoiceNo, 120_000));
  db('return p.inventoryLink.update({ where: { clientId: "dev-shop" }, data: { blockedCode: "KEY_REFUSED", blockedMessage: "Inventory no longer accepts this till\'s key. Connect again with a new key from Inventory." } })');
  eq('a key problem: "leave out" is not offered', (await status()).blocked?.mayLeaveOut, false);
  await page.reload({ waitUntil: 'networkidle' });
  ok('...and not on the screen', await see('Sending to Inventory has stopped') && (await leaveBtn().count()) === 0);
  r = await call('owner', 'POST', '/inventory-link/leave-out', { document: E.invoiceNo, reason: 'Trying to skip a key problem' }, { raw: true });
  eq('...and refused by the server (409 NOT_A_BILL)', [r.status, r.code], [409, 'NOT_A_BILL']);
  state.refuse.clear();
  await call('owner', 'POST', '/inventory-link/retry', {});
  ok('fixed and tried again: that bill is applied normally, nothing left out', await eventually(async () => state.jobs.get(E.invoiceNo)?.status === 'APPLIED' && !(await status()).blocked, 90_000)
    && !db('return p.inventorySkip.findFirst({ where: { clientId: "dev-shop", document: args[0] } })', E.invoiceNo));

  await page.goto(`${WEB}/activity`, { waitUntil: 'networkidle' });
  ok('the Activity screen lists "Bill left out of Inventory"', await see('Bill left out of Inventory'));

  // ==========================================================================================
  console.log('\nmoney after the bill, told to Inventory (payment.updated)');
  // ==========================================================================================
  const sentFor = (inv) => state.seen.filter(b => b.kind === 'payment.updated' && b.invoiceNo === inv);
  const saleSent = (inv) => state.seen.find(b => b.kind === 'sale.completed' && b.invoiceNo === inv);
  const applied = (doc) => state.jobs.get(doc)?.status === 'APPLIED' && Date.now() >= (state.jobs.get(doc)?.readyAt ?? 0);
  const upiLater = (n, item, price, extra = {}) => call('cashier', 'POST', '/sales', { onceKey: `vs-${run}-${n}`, counterId, customerId, lines: [{ itemId: id(item), qty: 1 }], payments: [{ method: 'UPI', amountPaise: price, unconfirmed: true }], ...extra }).then(r => r.sale);

  const P = await upiLater('p', 1, 120000);
  ok('(a bill with its UPI still being checked reaches Inventory with no money on it)', await eventually(async () => applied(P.invoiceNo) && (saleSent(P.invoiceNo)?.payments ?? []).length === 0, 90_000));
  await signIn(page, 'manager', '/payment-checks');
  await rowOf(P.invoiceNo).waitFor();
  answers.push(UTR_P);
  await rowOf(P.invoiceNo).getByRole('button', { name: 'It arrived' }).click();
  ok('It arrived (on the screen)', await see('Marked as received.'));
  ok('Inventory is told the money came in: once, UPI, the amount, the reference', await eventually(async () => {
    const got = sentFor(P.invoiceNo);
    return got.length === 1 && got[0].payments.length === 1 && got[0].payments[0].method === 'UPI'
      && got[0].payments[0].amountPaise === 120000 && got[0].payments[0].reference === UTR_P;
  }, 90_000), JSON.stringify(sentFor(P.invoiceNo)));
  const keyP = sentFor(P.invoiceNo)[0]?.idempotencyKey ?? '';
  ok('with a key of its own for this collection', keyP.startsWith(`${P.invoiceNo}:pay:`) && keyP.length > P.invoiceNo.length + 5, keyP);
  ok('Inventory applies it, and the till sees it applied (looked up by that key)', await eventually(async () => applied(keyP)
    && db('return (await p.inventorySettlement.findFirst({ where: { clientId: "dev-shop", invoiceNo: args[0] }, select: { status: true } }))?.status', keyP) === 'APPLIED', 90_000));

  const Q = await upiLater('q', 1, 120000);
  await eventually(async () => applied(Q.invoiceNo), 90_000);
  await call('manager', 'POST', `/payments/${pay(Q)}/resolve`, { arrived: false, note: 'Not in the bank statement' });
  const R = await call('cashier', 'POST', '/sales', { onceKey: `vs-${run}-r`, counterId, lines: [{ itemId: id(1), qty: 1 }], payments: [{ method: 'CASH', amountPaise: 120000 }] }).then(x => x.sale);
  await eventually(async () => applied(R.invoiceNo), 90_000);
  eq('Never arrived: Inventory is told nothing (that money was never in its books)', sentFor(Q.invoiceNo).length, 0);

  const K = await call('cashier', 'POST', '/sales', { onceKey: `vs-${run}-k`, counterId, customerId, kind: 'KEPT', lines: [{ itemId: id(1), qty: 1 }], payments: [{ method: 'CASH', amountPaise: 50000 }] }).then(x => x.sale);
  ok('(a kept order goes with its advance)', await eventually(async () => applied(K.invoiceNo), 90_000) && JSON.stringify(saleSent(K.invoiceNo)?.payments) === JSON.stringify([{ method: 'CASH', amountPaise: 50000 }]));
  await call('cashier', 'POST', `/orders/${K.id}/collect`, { onceKey: `vs-${run}-kc`, counterId, payments: [{ method: 'UPI', amountPaise: 70000, reference: UTR_K }] });
  const again = await call('cashier', 'POST', `/orders/${K.id}/collect`, { onceKey: `vs-${run}-kc`, counterId, payments: [{ method: 'UPI', amountPaise: 70000, reference: UTR_K }] });
  ok('(the same collection pressed twice is recorded once)', again.replayed === true);
  ok('the balance collected later: Inventory is told once, UPI, the balance', await eventually(async () => {
    const got = sentFor(K.invoiceNo);
    return got.length === 1 && got[0].payments[0].amountPaise === 70000 && got[0].payments[0].method === 'UPI' && applied(got[0].idempotencyKey);
  }, 90_000), JSON.stringify(sentFor(K.invoiceNo)));
  const T = await call('cashier', 'POST', '/sales', { onceKey: `vs-${run}-t`, counterId, lines: [{ itemId: id(1), qty: 1 }], payments: [{ method: 'CASH', amountPaise: 120000 }] }).then(x => x.sale);
  await eventually(async () => applied(T.invoiceNo), 90_000);
  eq('...and still once, after the queue moved on (the double press sent nothing)', sentFor(K.invoiceNo).length, 1);
  ok('two collections on one order would have two different keys (one per collection)', sentFor(P.invoiceNo)[0].idempotencyKey !== sentFor(K.invoiceNo)[0].idempotencyKey);

  // Confirmed while Inventory is still applying the bill: the money must wait for the bill, or
  // Inventory settles it as UNKNOWN_ORDER and the queue stops.
  state.applyAfterMs = 40_000;
  const F = await upiLater('f', 1, 120000);
  ok('(Inventory takes the bill in, but is slow to apply it)', await eventually(async () => !!saleSent(F.invoiceNo), 60_000) && !applied(F.invoiceNo));
  await call('manager', 'POST', `/payments/${pay(F)}/resolve`, { arrived: true, reference: UTR_F });
  state.applyAfterMs = 0;
  ok('confirmed at once: the money waits, then arrives after the bill is applied, and is applied too', await eventually(async () => {
    const got = sentFor(F.invoiceNo);
    return got.length === 1 && applied(got[0].idempotencyKey);
  }, 180_000), JSON.stringify(state.jobs.get(sentFor(F.invoiceNo)[0]?.idempotencyKey)));
  ok('nothing stopped on the way', !(await status()).blocked);

  // Money on a bill that was left out: Inventory has no such order.
  state.refuse.add(`VS-${run}-2`);
  const G = await upiLater('g', 2, 80000);
  ok('(a bill Inventory refuses)', await eventually(async () => (await status()).blocked?.document === G.invoiceNo, 120_000));
  await call('owner', 'POST', '/inventory-link/leave-out', { document: G.invoiceNo, reason: 'The item was deleted in Inventory for good' });
  state.refuse.clear();
  await call('manager', 'POST', `/payments/${pay(G)}/resolve`, { arrived: true, reference: UTR_G });
  ok('its money arriving later stops the queue: Inventory has no such bill', await eventually(async () => (await status()).blocked?.document === G.invoiceNo, 120_000));
  await signIn(page, 'owner', '/inventory-link');
  ok('the screen says why: the bill was left out', await see(`This is against ${G.invoiceNo}, which was left out of Inventory, so Inventory has no record of it.`));
  await leaveBtn().click();
  await page.getByLabel('Why leave it out').fill(`Payment on ${G.invoiceNo}, which Inventory never had`);
  await page.getByRole('button', { name: 'Leave it out' }).click();
  ok('left out too, and the queue moves on', await see('Left out.', 120_000) && await eventually(async () => !(await status()).blocked));
} catch (e) {
  ok('the run finished', false, String(e?.message ?? e).split('\n').slice(0, 3).join(' | '));
} finally {
  await browser.close();
  server.close();
  await call('owner', 'POST', '/inventory-link/disconnect').catch(() => {});
  db('return p.item.updateMany({ where: { clientId: "dev-shop", code: { startsWith: args[0] } }, data: { active: false } })', `VS-${run}`);
}
finish();
