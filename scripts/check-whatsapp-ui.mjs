/**
 * The WhatsApp receipt, through the screen a cashier actually uses.
 *
 * verify-receipts proves the service end thoroughly, but against the till's own functions. The UI
 * suite only ever saw the "not set up" case, because the shared dev backend has no WhatsApp service
 * behind it. This stands one up and drives the button: the press, the words a cashier reads, and
 * the chip on the bill afterwards -- including the one that matters most, a send that FAILED after
 * it was accepted, which is invisible unless the bill shows it.
 *
 * Needs the backend started pointing at the shared stand-in, which this check starts itself (8 Dec; it
 * used to need its own server on 4093, so it could not pass beside the other WhatsApp checks):
 *   WHATSAPP_SERVICE_URL=http://localhost:18099  WHATSAPP_MODULE_KEY=standin-module-key-0123456789abcdef
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, call, db, signIn, ok, eq, finish, eventually } from './lib/pos.mjs';
import { startWhatsApp } from './lib/wa-standin.mjs';

// The shop's number is linked: the till sends bills itself. wa.delivery is what a sent message becomes.
const service = await startWhatsApp({ status: 'CONNECTED' });
const wa = service.wa;
if (!(await service.configured())) { await service.close(); throw new Error('The till server has no WhatsApp: start it with WHATSAPP_SERVICE_URL=http://localhost:18099 (see lib/wa-standin.mjs).'); }

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
console.log('\ncheck-whatsapp-ui\n');

try {
  const health = await (await fetch('http://localhost:4007/api/v1/health')).json();
  ok('(the backend is up)', health.data?.ok === true, JSON.stringify(health.data));

  const run = Date.now().toString(36);
  const phone = `+9198${String(Date.now()).slice(-8)}`;
  const counter = db(`return (await p.counter.findFirst({ where: { clientId: 'dev-shop' }, select: { id: true } })).id;`);
  const item = db(`return (await p.item.findFirst({ where: { clientId: 'dev-shop', active: true, soldBy: 'PIECE', pricePaise: { gt: 0 } }, select: { id: true, pricePaise: true } }));`);
  const made = await call('owner', 'POST', '/customers', { phone, name: `WA check ${run}` });
  const customer = made.customer ?? made;   // the endpoint answers { customer, created }
  const sale = await call('owner', 'POST', '/sales', {
    onceKey: `wa-ui-${run}`, counterId: counter, customerId: customer.id,
    lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: item.pricePaise }]
  });

  await signIn(page, 'cashier', `/bills/${sale.sale.id}`);
  await page.getByRole('button', { name: 'WhatsApp' }).waitFor();

  // ---- the ordinary press ----------------------------------------------------------------
  await page.getByRole('button', { name: 'WhatsApp' }).click();
  ok('the cashier is told it went, and to which number (masked)',
    await eventually(async () => /Sent to ••••\d{4} on WhatsApp/.test(await page.locator('body').innerText()), 20_000),
    (await page.locator('body').innerText()).slice(0, 200));
  eq('one press, one message', wa.seen.length, 1);
  eq('to the bill\'s own customer', wa.seen[0]?.to, phone);
  ok('the full number is never shown on screen', !(await page.locator('body').innerText()).includes(phone));
  ok('the bill shows it was sent', await eventually(async () => /WhatsApp to ••••\d{4}/.test(await page.locator('body').innerText()), 20_000));
  // 13 Oct, live: "delivered" never became "read" on an open screen. Now it does, with no reload.
  await eventually(async () => /WhatsApp to ••••\d{4} · delivered/.test(await page.locator('body').innerText()), 20_000);
  wa.delivery = 'READ';
  ok('delivered turns to read on the open bill, with no reload',
    await eventually(async () => /WhatsApp to ••••\d{4} · read/.test(await page.locator('body').innerText()), 25_000),
    (await page.locator('body').innerText()).match(/WhatsApp to[^\n]*/g)?.join(' | '));
  wa.delivery = 'DELIVERED';

  /*
   * A send the service ACCEPTED and then could not deliver -- the number is not on WhatsApp, say.
   * The press succeeds and the cashier is told it went; the bad news arrives later from the
   * service, and the bill is the only place that can carry it. That is the whole reason these
   * chips are on this screen.
   *
   * It starts from a FRESH press, because a DELIVERED row is never asked about again -- rightly,
   * since delivered does not become failed. The real path is accepted, then failed.
   */
  wa.delivery = 'FAILED';
  await page.getByRole('button', { name: 'WhatsApp' }).click();
  await eventually(async () => /Sent to/.test(await page.locator('body').innerText()), 20_000);
  await page.reload({ waitUntil: 'networkidle' });
  const chips = async () => (await page.locator('body').innerText()).match(/WhatsApp to[^\n]*/g)?.join(' | ') ?? 'no chips';
  // "not sent", not "FAILED": the chips say what happened, not what the service called it.
  ok('a send that failed after it was accepted turns up on the bill, not just in a log',
    await eventually(async () => /not sent/i.test(await chips()), 25_000), await chips());
  ok('and it never shows a raw status code to a shopkeeper',
    !/FAILED|EXPIRED|QUEUED/.test(await chips()), await chips());
  ok('and it says why, for the person who has to do something about it',
    await eventually(async () => (await page.locator('[title*="not on WhatsApp"]').count()) > 0, 20_000), await chips());
  wa.delivery = 'DELIVERED';

  // ---- the customer who replied STOP ------------------------------------------------------
  wa.stop.add(phone);
  await page.getByRole('button', { name: 'WhatsApp' }).click();
  ok('a person who replied STOP: the service\'s own sentence reaches the cashier',
    await eventually(async () => /replied STOP/.test(await page.locator('body').innerText()), 20_000),
    (await page.locator('body').innerText()).slice(0, 200));
  ok('and the bill is still there, unchanged', (await page.locator('body').innerText()).includes(sale.sale.invoiceNo));
  wa.stop.clear();

  // ---- Activity tells a failed send from a sent one (21 Dec: both said "Bill sent to the customer") ----
  // One row of each other kind is written straight in: the page reads the kind and the outcome from the row.
  const kinds = [['CREDIT_NOTE', 'Credit note sent to the customer', 'Credit note not sent'],
    ['GIFT_VOUCHER', 'Gift voucher sent to the buyer', 'Gift voucher not sent'],
    ['ORDER_READY', 'Customer told the order is ready', 'Order message not sent']];
  db(`await p.auditLog.createMany({ data: ${JSON.stringify(kinds.flatMap(([document]) => ['QUEUED', 'FAILED'].map(status => ({
    clientId: 'dev-shop', action: 'receipt.sent', actorName: 'WA check', subject: `${document}-${status}-${run}`, detail: { channel: 'WHATSAPP', document, status }
  }))))} }); return 1;`);
  await signIn(page, 'owner', '/activity');
  const rows = page.locator('.act-row');
  await rows.first().waitFor();
  const saying = async (subject) => (await rows.filter({ hasText: subject }).locator('b').allInnerTexts());
  // Newest first: the STOP press was refused, the two before it were taken by WhatsApp.
  eq('Activity: the refused press says "Bill not sent", the others "Bill sent to the customer"',
    (await saying(sale.sale.invoiceNo)).filter(t => /^Bill (not )?sent/.test(t)).join(' | '),
    'Bill not sent | Bill sent to the customer | Bill sent to the customer');
  for (const [document, sent, notSent] of kinds) {
    eq(`Activity names a ${document} that went`, (await saying(`${document}-QUEUED-${run}`)).join(), sent);
    eq(`Activity names a ${document} that did not go`, (await saying(`${document}-FAILED-${run}`)).join(), notSent);
  }
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  db(`await p.auditLog.deleteMany({ where: { clientId: 'dev-shop', actorName: 'WA check', subject: { endsWith: '-${run}' } } }); return 1;`);

  // ---- a walk-in has no number -------------------------------------------------------------
  const walkin = await call('owner', 'POST', '/sales', {
    onceKey: `wa-ui-walkin-${run}`, counterId: counter,
    lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: item.pricePaise }]
  });
  await page.goto(`${WEB}/bills/${walkin.sale.id}`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Print' }).waitFor();
  eq('a bill with no customer offers no WhatsApp button at all', await page.getByRole('button', { name: 'WhatsApp' }).count(), 0);

  // ---- Settings -> WhatsApp, and bills that go by themselves (12 Oct) --------------------------
  await signIn(page, 'owner', '/settings');
  const box = page.getByRole('region', { name: 'WhatsApp' });
  await box.waitFor();
  // 25 Nov: the number can be linked here too (Settings -> WhatsApp), so the card says "linked here or in Inventory".
  await box.getByText(/Connected · ••••4321/).waitFor({ timeout: 10000 }).catch(() => {});
  ok('Settings says what the till sends from: the shop\'s number, connected',
    /Connected · ••••4321/.test(await box.innerText()) && /linked here or in Inventory/.test(await box.innerText()), (await box.innerText()).slice(0, 200));
  // 20 Dec (owner): bills go by themselves after a sale, with a switch to turn it off.
  ok('a switch to send each bill by itself, on by default', (await box.getByRole('checkbox').count()) === 1 && await box.getByRole('checkbox').isChecked());
} finally {
  await browser.close();
  await service.close();
}
finish();
