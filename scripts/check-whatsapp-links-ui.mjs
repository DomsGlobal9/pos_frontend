/**
 * check-whatsapp-links-ui -- every WhatsApp message the till offers, to the right number, saying
 * the right thing, and never where there is nobody to send to.
 *
 *     node scripts/check-whatsapp-links-ui.mjs
 *
 * Kept order ready, money due on a credit sale, a credit note, an estimate -- each opens wa.me for
 * the customer's own number with the words ready. A walk-in's bill offers nothing.
 *
 * 8 Dec: these are the links a till offers when it cannot send itself, so the shop's number is NOT linked
 * (lib/wa-standin.mjs). With it linked, a credit note offers the tracked Send instead (check-whatsapp-ui).
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, call, ok, finish } from './lib/pos.mjs';
import { startWhatsApp } from './lib/wa-standin.mjs';

console.log('\ncheck-whatsapp-links-ui\n');
const service = await startWhatsApp({ status: 'NOT_LINKED' });
const tail = String(Date.now()).slice(-8);
const phone = '97' + tail;
const created = await call('owner', 'POST', '/customers', { phone, name: 'Meera Wa' });
const customer = created.customer ?? created;
const shop = await call('owner', 'GET', '/shop');
const counterId = shop.counters[0].id;
const item = (await call('owner', 'GET', '/sales/items?q=COT-010')).items.find(i => i.code === 'COT-010');
const key = (n) => `wa-${tail}-${n}`;
const linkOf = async (page, name) => {
  const a = page.getByRole('link', { name });
  if (!(await a.count())) return null;
  const u = new URL(await a.first().getAttribute('href'));
  return { to: u.pathname.slice(1), text: u.searchParams.get('text') ?? '' };
};

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
try {
  await signIn(page, 'owner', '/');

  // A kept order, ready to collect, with money still to pay.
  const kept = (await call('owner', 'POST', '/sales', { onceKey: key('kept'), counterId, kind: 'KEPT', customerId: customer.id, lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: 29900 }] })).sale;
  await call('owner', 'POST', `/orders/${kept.id}/ready`);
  await page.goto(`${WEB}/orders/${kept.id}`, { waitUntil: 'networkidle' });
  const ready = await linkOf(page, 'Tell them it is ready on WhatsApp');
  ok('a ready order: WhatsApp to the customer\u2019s own number', ready?.to === `91${phone}`, JSON.stringify(ready));
  ok('saying it is ready, which bill, and what is still to pay', ready && ready.text.includes('is ready to collect') && ready.text.includes(kept.invoiceNo) && ready.text.includes('₹1,000'), ready?.text);

  // A credit sale handed over with nothing paid.
  const credit = (await call('owner', 'POST', '/sales', { onceKey: key('credit'), counterId, payLater: true, customerId: customer.id, lines: [{ itemId: item.id, qty: 1 }], payments: [] })).sale;
  await page.goto(`${WEB}/orders/${credit.id}`, { waitUntil: 'networkidle' });
  const due = await linkOf(page, 'Remind them on WhatsApp what is due');
  ok('money due: a polite reminder with the amount and the bill', due && due.to === `91${phone}` && due.text.includes('₹1,299') && due.text.includes(credit.invoiceNo) && due.text.includes('reminder'), JSON.stringify(due));

  // A credit note given as store credit.
  const paid = (await call('owner', 'POST', '/sales', { onceKey: key('paid'), counterId, customerId: customer.id, lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: item.pricePaise }] })).sale;
  const ret = await call('owner', 'POST', `/returns/bill/${paid.id}`, { onceKey: key('ret'), counterId, lines: [{ saleLineId: paid.lines[0].id, qty: 1 }], reason: 'Wrong size', refund: { method: 'STORE_CREDIT' } });
  await page.goto(`${WEB}/returns/${ret.creditNote.id}`, { waitUntil: 'networkidle' });
  const cn = await linkOf(page, 'Share on WhatsApp');
  ok('a credit note can be sent: its number, the bill, the credit now held', cn && cn.to === `91${phone}` && cn.text.includes(ret.creditNote.creditNoteNo) && cn.text.includes(paid.invoiceNo) && cn.text.includes('Store credit now'), JSON.stringify(cn));
  const cnLines = (cn?.text ?? '').split('\n');
  ok('laid out like the shop WhatsApp\'s own message: the shop first, a line each, rupees with paise (3 Dec)',
    /^\*.+\*$/.test(cnLines[0]) && cnLines[1] === `Credit note ${ret.creditNote.creditNoteNo}` && cnLines.includes(`Against invoice ${paid.invoiceNo}`) &&
    cnLines.some(l => /^Amount returned: ₹[\d,]+\.\d\d \(₹[\d,]+\.\d\d store credit\)$/.test(l)) && cnLines.at(-1) === 'Thank you for shopping with us.', cn?.text);

  // A walk-in: nobody to send to, so nothing offered.
  const walkin = (await call('owner', 'POST', '/sales', { onceKey: key('walkin'), counterId, lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: item.pricePaise }] })).sale;
  await page.goto(`${WEB}/bills/${walkin.id}`, { waitUntil: 'networkidle' });
  ok('a walk-in\u2019s bill offers no WhatsApp at all', (await page.getByRole('link', { name: /Share|WhatsApp/ }).count()) === 0 && (await page.getByRole('button', { name: 'WhatsApp' }).count()) === 0);

  // An estimate for a customer on the till.
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  const n = await page.evaluate(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).length);
  if (n) { await page.getByRole('button', { name: 'More', exact: true }).click(); await page.getByRole('button', { name: 'Clear bill' }).click(); await page.getByRole('button', { name: 'Clear bill' }).last().click(); }
  await page.getByLabel('Find an item').fill('COT-010'); await page.getByLabel('Find an item').press('Enter');
  await page.getByRole('button', { name: 'Add customer' }).click();
  await page.getByLabel('Customer phone number').fill(phone);
  await page.getByLabel('Customer phone number').press('Enter');   // 25 Nov: no Look up button; Enter (or a complete number) looks
  await page.getByRole('button', { name: /^Use / }).click();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Estimate' }).click();
  const est = await linkOf(page, 'WhatsApp');
  ok('an estimate can be sent: the lines, the total, and that it is not a bill', est && est.to === `91${phone}` && est.text.includes('Estimate, valid until') && est.text.includes('This is an estimate, not a bill.') && est.text.includes('₹1,299'), JSON.stringify(est));
  const estLines = (est?.text ?? '').split('\n');
  ok('laid out like the other messages: the shop first, then each line, the total with paise (3 Dec)',
    /^\*.+\*$/.test(estLines[0]) && estLines.some(l => /: ₹[\d,]+\.\d\d$/.test(l)) && estLines.some(l => /^Estimated total: ₹[\d,]+\.\d\d \(incl\. all taxes\)$/.test(l)), est?.text);
} finally {
  await browser.close();
  await service.close();
}
finish();
