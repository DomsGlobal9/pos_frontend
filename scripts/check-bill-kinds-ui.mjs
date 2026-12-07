/**
 * check-bill-kinds-ui -- what a bill IS on screen: tax invoice, Bill of Supply, receipt.
 *
 *     node scripts/check-bill-kinds-ui.mjs
 *
 * The owner sets the shop's GST registration on Settings; each bill then carries the heading its
 * registration demands, a Bill of Supply its composition declaration and no tax lines, a receipt no
 * GSTIN -- and a bill keeps what it was issued as after the shop changes. Put back as it was found.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, call, ok, finish } from './lib/pos.mjs';

console.log('\ncheck-bill-kinds-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const body = () => page.locator('.receipt').first().innerText();
const before = (await call('owner', 'GET', '/shop')).shop.gstRegistration ?? 'REGULAR';
const sell = async (tag) => {
  const shop = await call('owner', 'GET', '/shop');
  const item = (await call('owner', 'GET', '/sales/items?q=COT-010')).items.find(i => i.code === 'COT-010');
  return (await call('owner', 'POST', '/sales', { onceKey: `ui-kind-${tag}-${Date.now()}`, counterId: shop.counters[0].id, lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: item.pricePaise }] })).sale;
};
try {
  await signIn(page, 'owner', '/settings');
  const radio = (name) => page.getByRole('radio', { name });

  await radio('GST registered').click(); await page.waitForTimeout(800);
  const tax = await sell('reg');
  await radio('Composition').click();
  await page.getByText('Bills from now on follow it').waitFor({ timeout: 8000 });
  ok('the owner sets Composition on Settings', (await radio('Composition').getAttribute('aria-checked')) === 'true');
  const bos = await sell('bos');

  await page.goto(`${WEB}/bills/${bos.id}`, { waitUntil: 'networkidle' });
  const b = await body();
  ok('a composition bill is headed BILL OF SUPPLY', b.includes('BILL OF SUPPLY'));
  ok('with the composition declaration', b.includes('Composition taxable person, not eligible to collect tax on supplies.'));
  ok('and no tax lines', !b.includes('CGST') && !b.includes('SGST'));

  await page.goto(`${WEB}/bills/${tax.id}`, { waitUntil: 'networkidle' });
  const t = await body();
  ok('the bill made before the change is still a TAX INVOICE with its tax', t.includes('TAX INVOICE') && t.includes('CGST'));

  await page.goto(`${WEB}/settings`, { waitUntil: 'networkidle' });
  await radio('Not registered').click(); await page.waitForTimeout(800);
  const rec = await sell('rec');
  await page.goto(`${WEB}/bills/${rec.id}`, { waitUntil: 'networkidle' });
  const r = await body();
  ok('an unregistered shop prints RECEIPT, with no GSTIN and no tax', r.includes('RECEIPT') && !r.includes('GSTIN') && !r.includes('CGST'));

  await signIn(page, 'cashier', '/settings');
  ok('a cashier sees the choice but cannot change it', await radio('GST registered').isDisabled());
} finally {
  await call('owner', 'PUT', '/shop/gst', { registration: before }).catch(() => {});
  await browser.close();
}
finish();
