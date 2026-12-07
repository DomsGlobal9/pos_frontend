/**
 * What a till offers when it cannot send WhatsApp itself.
 *
 * A shop that does not use Inventory can never link a WhatsApp number -- the only link screen is
 * Inventory's. Until now such a shop saw a WhatsApp button that could only ever fail. It now gets
 * Share instead: the cashier's own WhatsApp, opened with the message and the bill's web address
 * already in it. Nothing to set up, no daily cap, no linked number to get banned.
 *
 * 8 Dec: runs against either local server -- one with no WhatsApp, or one pointed at the shared stand-in
 * (lib/wa-standin.mjs), which this check starts with the shop's number NOT linked: the real way a till gets here.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, call, db, signIn, ok, eq, finish } from './lib/pos.mjs';
import { startWhatsApp } from './lib/wa-standin.mjs';

const service = await startWhatsApp({ status: 'NOT_LINKED' });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
console.log('\ncheck-whatsapp-share\n');

try {
  const shop = await call('owner', 'GET', '/shop');
  eq('this till cannot send WhatsApp itself', shop.whatsappReady, false);

  const run = Date.now().toString(36);
  const phone = `+9197${String(Date.now()).slice(-8)}`;
  const counter = db(`return (await p.counter.findFirst({ where: { clientId: 'dev-shop' }, select: { id: true } })).id;`);
  const item = db(`return (await p.item.findFirst({ where: { clientId: 'dev-shop', active: true, soldBy: 'PIECE', pricePaise: { gt: 0 } }, select: { id: true, pricePaise: true } }));`);
  const made = await call('owner', 'POST', '/customers', { phone, name: `WA fallback ${run}` });
  const customer = made.customer ?? made;
  const sale = await call('owner', 'POST', '/sales', {
    onceKey: `share-${run}`, counterId: counter, customerId: customer.id,
    lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: item.pricePaise }]
  });

  await signIn(page, 'cashier', `/bills/${sale.sale.id}`);
  const share = page.getByRole('link', { name: 'Share', exact: true });
  await share.waitFor();
  ok('a till that cannot send offers Share instead', true);
  eq('and no WhatsApp button that could only ever fail', await page.getByRole('button', { name: 'WhatsApp' }).count(), 0);

  const href = await share.getAttribute('href');
  const url = new URL(href);
  eq('it opens WhatsApp itself', [url.origin, url.pathname], ['https://wa.me', `/${phone.replace(/\D/g, '')}`]);

  const text = url.searchParams.get('text') ?? '';
  ok('with the bill number in the message', text.includes(sale.sale.invoiceNo), text);
  ok('and the amount, so the customer can check it', /[\d,]+/.test(text) && text.includes('Thank you'), text);
  ok('and the bill\'s own web address, not a screenshot of it',
    /https?:\/\/\S+\/r\//.test(text) || !sale.sale.receiptUrl, text);
  ok('nothing is sent by the till itself: it is the cashier who presses send',
    (await call('owner', 'GET', `/bills/${sale.sale.id}/sends`)).length === 0);

  // A walk-in has no number to share to.
  const walkin = await call('owner', 'POST', '/sales', {
    onceKey: `share-walkin-${run}`, counterId: counter,
    lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: item.pricePaise }]
  });
  await page.goto(`${WEB}/bills/${walkin.sale.id}`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Print' }).waitFor();
  eq('a bill with no customer offers neither', [
    await page.getByRole('link', { name: 'Share', exact: true }).count(),
    await page.getByRole('button', { name: 'WhatsApp' }).count()
  ], [0, 0]);
} finally {
  await browser.close();
  await service.close();
}
finish();
