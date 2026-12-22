/**
 * check-whatsapp-by-itself-ui (22 Dec) -- everything that should go on WhatsApp by itself, and the gaps the night the
 * WhatsApp service moved (21 Dec) showed up:
 *
 *   1  a bill kept on the till while the line was down goes when it reaches the server
 *   2  the shop's number logged out: the cashier is told at once, nothing is sent
 *   3  a return's credit note goes by itself, and an exchange's new bill too; a reload sends nothing more
 *   4  Bills: "Only bills not sent on WhatsApp" lists the ones that did not go
 *   5  a message WhatsApp took and later could not deliver is a line on Activity
 *
 *     node scripts/check-whatsapp-by-itself-ui.mjs      (local stack; the till server started with
 *       WHATSAPP_SERVICE_URL=http://localhost:18099 WHATSAPP_MODULE_KEY=standin-module-key-0123456789abcdef)
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, call, db, signIn, ok, eq, finish, eventually } from './lib/pos.mjs';
import { startWhatsApp } from './lib/wa-standin.mjs';

const service = await startWhatsApp({ status: 'CONNECTED' });
const wa = service.wa;
if (!(await service.configured())) { await service.close(); throw new Error('The till server has no WhatsApp: start it with WHATSAPP_SERVICE_URL=http://localhost:18099 (see lib/wa-standin.mjs).'); }

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const page = await context.newPage();
const text = () => page.locator('body').innerText();
const toasts = () => page.locator('[role="status"]').allInnerTexts().then(t => t.join(' | '));
const said = (re, ms = 20_000) => eventually(async () => re.test(await toasts()), ms);
const seenFor = (ref) => wa.seen.filter(m => m.reference === ref);
console.log('\ncheck-whatsapp-by-itself-ui\n');

const run = Date.now().toString(36);
const phone = `+9197${String(Date.now()).slice(-8)}`;
const counterId = (await call('cashier', 'GET', '/shop')).counters[0].id;
const cotton = (await call('cashier', 'GET', '/sales/items?q=COT-010')).items.find(i => i.code === 'COT-010');
const made = await call('owner', 'POST', '/customers', { phone, name: `By itself ${run}` });
const customer = made.customer ?? made;
const autoBefore = db(`return (await p.shopSettings.findUnique({ where: { clientId: 'dev-shop' }, select: { autoSendBill: true } })).autoSendBill;`);
db(`await p.shopSettings.update({ where: { clientId: 'dev-shop' }, data: { autoSendBill: true } }); return 1;`);
// A shift on the counter, as a cashier needs to sell.
let shift = await call('cashier', 'GET', `/shifts/counter/${counterId}`);
if (shift.open && shift.open.openedById !== 'dev-cashier') {
  const asOwner = await call('owner', 'GET', `/shifts/counter/${counterId}`);
  await call('owner', 'POST', `/shifts/${asOwner.open.id}/close`, { countedCashPaise: asOwner.open.figures.expectedPaise, note: 'Closed by check-whatsapp-by-itself-ui, to open its own' });
  shift = await call('cashier', 'GET', `/shifts/counter/${counterId}`);
}
if (!shift.open) await call('cashier', 'POST', '/shifts', { counterId, openingCashPaise: 500000 });

/** A sale rung up on the till for our customer, up to the Complete button. */
async function ringUp() {
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Add customer' }).click();
  await page.getByLabel('Customer phone number').fill(phone.slice(-10));
  await page.getByLabel('Customer phone number').press('Enter');
  await page.getByRole('button', { name: /^Use By$/ }).click();
  await page.getByText(`By itself ${run}`).first().waitFor();
  await page.getByLabel('Find an item').fill('COT-010');
  await page.getByLabel('Find an item').press('Enter');
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByRole('button', { name: 'Complete sale' }).waitFor();
}
const lastBill = () => db(`return (await p.sale.findFirst({ where: { clientId: 'dev-shop', customerId: args[0] }, orderBy: { createdAt: 'desc' }, select: { id: true, invoiceNo: true } }));`, customer.id);

try {
  await signIn(page, 'cashier', '/sell');

  // ---- the ordinary sale, for comparison ---------------------------------------------------------------
  await ringUp();
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await page.getByRole('button', { name: 'Next sale' }).waitFor();
  const ordinary = lastBill();
  ok('(an ordinary sale goes by itself, as since 20 Dec)', await eventually(async () => seenFor(ordinary.invoiceNo).length === 1), JSON.stringify(wa.seen.map(m => m.reference)));

  // ---- 1  a bill kept on the till while the line was down ----------------------------------------------
  console.log('\n1  kept on the till while the line was down');
  await ringUp();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await page.getByText('Sale saved on this till').waitFor();
  const before = wa.seen.length;
  await page.getByRole('button', { name: 'Next sale' }).click();
  await context.setOffline(false);
  ok('the line is back: the bill reaches the server', await eventually(async () => lastBill().id !== ordinary.id, 40_000));
  const kept = lastBill();
  ok('and then goes on WhatsApp by itself, to the customer', await eventually(async () => seenFor(kept.invoiceNo).length === 1, 30_000), JSON.stringify(wa.seen.slice(before).map(m => m.reference)));
  eq('...from the shop\'s number, as a bill', [seenFor(kept.invoiceNo)[0]?.kind, seenFor(kept.invoiceNo)[0]?.to], ['C2', phone]);
  ok('the cashier is told it went', await said(new RegExp(`${kept.invoiceNo.replace(/\//g, '\\/')} sent to ••••\\d{4} on WhatsApp`)), await toasts());
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  eq('a reload sends nothing more', seenFor(kept.invoiceNo).length, 1);

  // ---- 2  the shop's number logged out ------------------------------------------------------------------
  console.log('\n2  the shop\'s number logged out');
  await service.set('LOGGED_OUT');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  await page.reload({ waitUntil: 'networkidle' });
  await ringUp();
  const seenBeforeDrop = wa.seen.length;
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await page.getByRole('button', { name: 'Next sale' }).waitFor();
  const dropped = lastBill();
  ok('right after the sale: a pop-up says WhatsApp is logged out and this bill was not sent',
    await said(/WhatsApp is logged out, so this bill was not sent\. Share it from this screen, and ask the owner to link WhatsApp again in Settings\./), await toasts());
  eq('nothing was handed to WhatsApp', wa.seen.length, seenBeforeDrop);
  ok('and the Share button is there instead', await page.getByRole('link', { name: /Share/ }).first().isVisible());
  await page.getByRole('button', { name: 'Next sale' }).click();
  await service.set('CONNECTED');
  await page.reload({ waitUntil: 'networkidle' });

  // ---- 3  a return, and an exchange --------------------------------------------------------------------
  console.log('\n3  returns and exchanges');
  const forReturn = (await call('cashier', 'POST', '/sales', { onceKey: `bi-ret-${run}`, counterId, customerId: customer.id, lines: [{ itemId: cotton.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: cotton.pricePaise }] })).sale;
  await page.goto(`${WEB}/bills/${forReturn.id}/return`, { waitUntil: 'networkidle' });
  const tag = page.getByLabel('Scan the piece coming back');
  await tag.fill('COT-010'); await tag.press('Enter');
  await page.getByRole('button', { name: 'Changed mind' }).click();
  await page.getByRole('button', { name: 'Store credit' }).click();
  await page.getByRole('button', { name: 'Record return' }).click();
  await page.getByText('Manager approval needed').waitFor();
  await page.getByLabel('Reason', { exact: true }).last().fill('Changed her mind');
  await page.getByLabel('Manager PIN').fill('2468');
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.waitForURL(/\/returns\//);
  await page.getByText('CREDIT NOTE', { exact: true }).waitFor();
  const noteId = page.url().split('/returns/')[1];
  const cnNo = db(`return (await p.return.findUnique({ where: { id: args[0] }, select: { creditNoteNo: true } })).creditNoteNo;`, noteId);
  ok('a return: the credit note goes on WhatsApp by itself', await eventually(async () => seenFor(cnNo).length === 1), JSON.stringify(wa.seen.slice(-3).map(m => m.reference)));
  eq('...as a credit note (C5), to the customer', [seenFor(cnNo)[0]?.kind, seenFor(cnNo)[0]?.to], ['C5', phone]);
  ok('the cashier is told', await said(/Credit note sent on WhatsApp to ••••\d{4}\./), await toasts());
  ok('and the note shows it was sent', await eventually(async () => /WhatsApp to ••••\d{4}/.test(await text())));
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByText('CREDIT NOTE', { exact: true }).waitFor();
  await page.waitForTimeout(1500);
  eq('opened again (a reload): nothing more is sent', seenFor(cnNo).length, 1);

  const forExchange = (await call('cashier', 'POST', '/sales', { onceKey: `bi-exc-${run}`, counterId, customerId: customer.id, lines: [{ itemId: cotton.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: cotton.pricePaise }] })).sale;
  await page.goto(`${WEB}/bills/${forExchange.id}`, { waitUntil: 'networkidle' });
  await page.getByRole('link', { name: 'Exchange' }).click();
  await page.getByRole('heading', { name: 'Coming back' }).waitFor();
  await page.getByRole('button', { name: /One more/ }).first().click();
  await page.getByRole('button', { name: 'Wrong size' }).click();
  await page.getByLabel('Find the replacement').fill('COT-010');
  await page.getByLabel('Find the replacement').press('Enter');
  await page.getByRole('button', { name: 'Record exchange' }).waitFor();
  await page.getByRole('button', { name: 'Record exchange' }).click();
  await page.getByText('Manager approval needed').waitFor();
  await page.getByLabel('Reason', { exact: true }).last().fill('Size exchange');
  await page.getByLabel('Manager PIN').fill('2468');
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.waitForURL(/\/returns\//);
  await page.getByText('CREDIT NOTE', { exact: true }).waitFor();
  const exc = db(`const r = await p.return.findUnique({ where: { id: args[0] }, select: { creditNoteNo: true, exchangeSale: { select: { invoiceNo: true } } } }); return { cn: r.creditNoteNo, bill: r.exchangeSale?.invoiceNo };`, page.url().split('/returns/')[1]);
  ok('an exchange: its credit note goes by itself', await eventually(async () => seenFor(exc.cn).length === 1));
  ok('and so does the new bill (it never had an after-sale screen)', await eventually(async () => seenFor(exc.bill).length === 1), JSON.stringify({ exc, seen: wa.seen.slice(-3).map(m => m.reference) }));
  ok('the cashier is told about the new bill too', await said(new RegExp(`${String(exc.bill).replace(/\//g, '\\/')} sent on WhatsApp to`)), await toasts());

  // ---- 4  Bills: the ones that did not go ---------------------------------------------------------------
  console.log('\n4  Bills: only bills not sent on WhatsApp');
  await page.goto(`${WEB}/bills`, { waitUntil: 'networkidle' });
  await page.getByLabel('Find a bill').fill(`By itself ${run}`);
  await page.waitForTimeout(800);
  const all = await page.locator('[data-bill]').allInnerTexts();
  await page.getByLabel('Only bills not sent on WhatsApp').check();
  await eventually(async () => (await page.locator('[data-bill]').count()) < all.length);
  const notSent = (await page.locator('[data-bill]').allInnerTexts()).join(' | ');
  ok('the bill made while WhatsApp was logged out is listed', notSent.includes(dropped.invoiceNo), notSent);
  ok('the ones that went are not', ![ordinary.invoiceNo, kept.invoiceNo, exc.bill].some(n => notSent.includes(n)), notSent);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.getByLabel('Only bills not sent on WhatsApp').uncheck();

  // ---- 5  taken by WhatsApp, then not delivered ---------------------------------------------------------
  console.log('\n5  taken, then not delivered');
  wa.delivery = 'FAILED';
  await page.goto(`${WEB}/bills/${ordinary.id}`, { waitUntil: 'networkidle' });
  ok('(the bill hears from WhatsApp that it did not arrive)', await eventually(async () => /not sent/i.test(await text()), 30_000));
  wa.delivery = 'DELIVERED';
  await signIn(page, 'owner', '/activity');
  const row = page.locator('.act-row').filter({ hasText: ordinary.invoiceNo }).filter({ hasText: 'did not reach' });
  ok('Activity: "Bill did not reach the customer", by WhatsApp, with the reason', await eventually(async () => (await row.count()) === 1 && /WhatsApp/.test(await row.innerText()) && /not on WhatsApp/.test(await row.innerText()), 10_000),
    (await page.locator('.act-row').first().innerText().catch(() => '')).slice(0, 200));
  await page.reload({ waitUntil: 'networkidle' });
  await page.goto(`${WEB}/bills/${ordinary.id}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  eq('written once, however often the bill is opened', db(`return p.auditLog.count({ where: { clientId: 'dev-shop', action: 'receipt.failed', subject: args[0] } });`, ordinary.invoiceNo), 1);
} finally {
  db(`await p.shopSettings.update({ where: { clientId: 'dev-shop' }, data: { autoSendBill: args[0] } }); return 1;`, autoBefore);
  await browser.close();
  await service.close();
}
finish();
