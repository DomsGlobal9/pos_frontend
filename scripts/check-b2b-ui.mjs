/**
 * check-b2b-ui -- a business buyer, on screen: GSTIN and address on the customer page, a mistyped
 * GSTIN refused in words, and the tax invoice made out to them ("Bill to").
 *
 *     node scripts/check-b2b-ui.mjs
 *
 * The customer is put back as it was found.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, call, ok, finish } from './lib/pos.mjs';

console.log('\ncheck-b2b-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const phone = '9876500099';
const { customer } = await call('owner', 'POST', '/customers', { phone, name: 'B2B Check' });
const text = () => page.locator('body').innerText();
try {
  await signIn(page, 'owner', `/customers/${customer.id}`);
  await page.getByRole('button', { name: /Business buyer\? Add GSTIN/ }).click();
  await page.getByLabel('Business name').fill('Lakshmi Boutique');
  await page.getByLabel('GSTIN').fill('27AAPFU0939F1ZW');
  await page.getByLabel(/Address/).fill('4 Market Road\nPune 411001');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('alert').waitFor({ timeout: 8000 });
  ok('a GSTIN with one wrong character is refused, in words', /mistyped character/.test(await page.getByRole('alert').innerText()), await page.getByRole('alert').innerText());

  await page.getByLabel('GSTIN').fill('27aapfu0939f1zv');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByText('GSTIN 27AAPFU0939F1ZV').waitFor({ timeout: 8000 });
  ok('the right one is saved, in capitals, with the address under it', (await text()).includes('Pune 411001') && (await text()).includes('Lakshmi Boutique'));

  // The sell screen's lookup says this is a business, so the cashier knows whom the bill is made out to.
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Add customer' }).click();
  await page.getByLabel('Customer phone number').fill(phone);
  await page.getByLabel('Customer phone number').press('Enter');
  await page.getByText('Business · GSTIN 27AAPFU0939F1ZV').waitFor({ timeout: 8000 });
  ok('looking them up at the till shows they are a business, with the GSTIN', true);

  const shop = await call('owner', 'GET', '/shop');
  const item = (await call('owner', 'GET', '/sales/items?q=COT-010')).items.find(i => i.code === 'COT-010');
  const { sale } = await call('owner', 'POST', '/sales', { onceKey: `ui-b2b-${Date.now()}`, counterId: shop.counters[0].id, customerId: customer.id, lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: item.pricePaise }] });
  await page.goto(`${WEB}/bills/${sale.id}`, { waitUntil: 'networkidle' });
  const bill = await page.locator('.receipt').first().innerText();
  ok('the bill is made out to them: Bill to, name, address, GSTIN', /Bill to\s+Lakshmi Boutique\s+4 Market Road\s+Pune 411001\s+GSTIN 27AAPFU0939F1ZV/.test(bill), bill.slice(0, 600));

  // A credit note against that bill names the same buyer (Rule 53).
  const back = await call('owner', 'POST', `/returns/bill/${sale.id}`, { onceKey: `ui-b2b-ret-${Date.now()}`, counterId: shop.counters[0].id, lines: [{ saleLineId: sale.lines[0].id, qty: 1 }], reason: 'Wrong size', refund: { method: 'CASH' } });
  await page.goto(`${WEB}/returns/${back.creditNote.id}`, { waitUntil: 'networkidle' });
  const note = await page.locator('body').innerText();
  ok('the credit note against it is made out to the same buyer', /Bill to\s+Lakshmi Boutique\s+4 Market Road\s+Pune 411001\s+GSTIN 27AAPFU0939F1ZV/.test(note), note.slice(0, 700));

  // A long Due list (found 7 Oct: the 101st and later were dropped without a word).
  const due = await call('owner', 'GET', '/orders?tab=DUE');
  if (due.length >= 100) {
    await page.goto(`${WEB}/orders`, { waitUntil: 'networkidle' });
    await page.getByRole('tab', { name: /Due|Owed/ }).click();
    await page.getByRole('note').waitFor({ timeout: 8000 });
    ok('a list cut at 100 says so, and how to find the rest', /first 100\. Search by name, number or bill/.test(await page.getByRole('note').innerText()));
  }
} finally {
  await call('owner', 'PATCH', `/customers/${customer.id}`, { gstin: null, address: null, name: 'B2B Check' }).catch(() => {});
  await browser.close();
}
finish();
