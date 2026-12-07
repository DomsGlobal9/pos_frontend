/**
 * check-large-bill-ui -- GST rule 46 on the till: a tax invoice of Rs 50,000 or more to a customer
 * without a GSTIN names them and gives their address. Asked for before payment, never blocking.
 *
 *     node scripts/check-large-bill-ui.mjs
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, ok, finish, eventually } from './lib/pos.mjs';

console.log('\ncheck-large-bill-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const notice = () => page.getByText("GST rules ask for the customer's name and address on this bill.");
const lines = () => page.evaluate(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).length);
try {
  await signIn(page, 'cashier', '/sell');
  await page.getByLabel('Find an item').fill('COT-010');
  await page.getByLabel('Find an item').press('Enter');
  await eventually(async () => (await lines()) > 0, 20_000);
  ok('one saree: no notice', (await notice().count()) === 0);

  // Fifty sarees -- a bridal order -- set the way a cashier would leave it: in the saved basket.
  await page.evaluate(() => {
    const b = JSON.parse(localStorage.getItem('pos.basket.v2'));
    b.lines[0].qty = 50;
    localStorage.setItem('pos.basket.v2', JSON.stringify(b));
  });
  await page.reload({ waitUntil: 'networkidle' });
  await notice().waitFor({ timeout: 8000 });
  ok('Rs 50,000 or more: the till asks for the customer\'s name and address', true);
  ok('and it never stops Take payment', await page.getByRole('button', { name: 'Take payment' }).isEnabled());

  await page.getByRole('note').getByRole('button', { name: 'Add customer' }).click();
  await page.getByLabel('Customer phone number').fill('9' + String(Date.now()).slice(-9));
  await page.getByLabel('Customer phone number').press('Enter');
  await page.getByLabel('Customer address').waitFor({ timeout: 8000 });
  ok('a new customer is asked for an address on this bill', true);
  await page.getByLabel('Customer name').fill('Meena Rao');
  await page.getByLabel('Customer address').fill('12 Temple Street\nMadurai 625001');
  await page.getByRole('button', { name: 'Add and use' }).click();
  await eventually(async () => (await notice().count()) === 0, 8000);
  ok('with them given, the notice goes', true);

  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByRole('dialog', { name: 'Take payment' }).waitFor();
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await page.getByRole('button', { name: 'Next sale' }).waitFor({ timeout: 15_000 });
  const bill = await page.locator('.receipt').first().innerText();
  ok('the bill is made out to them, with the state', /Bill to\s+Meena Rao\s+12 Temple Street\s+Madurai 625001\s+State Tamil Nadu \(33\)/.test(bill), bill.slice(0, 500));

  // A customer the shop already knows, with a name but no address: filled in at the counter.
  const known = '8' + String(Date.now()).slice(-9);
  await page.getByRole('button', { name: 'Next sale' }).click();
  await page.getByRole('button', { name: 'Add customer' }).first().click();
  await page.getByLabel('Customer phone number').fill(known);
  await page.getByLabel('Customer phone number').press('Enter');
  await page.getByLabel('Customer name').fill('Ravi Kumar');
  await page.getByRole('button', { name: 'Add and use' }).click();
  await eventually(async () => (await page.getByText('Ravi Kumar').count()) > 0, 8000);
  await page.getByLabel('Find an item').fill('COT-010');
  await page.getByLabel('Find an item').press('Enter');
  await eventually(async () => (await lines()) > 0, 20_000);
  await page.evaluate(() => {
    const b = JSON.parse(localStorage.getItem('pos.basket.v2'));
    b.lines[0].qty = 50;
    localStorage.setItem('pos.basket.v2', JSON.stringify(b));
  });
  await page.reload({ waitUntil: 'networkidle' });
  await notice().waitFor({ timeout: 8000 });
  ok('a known customer with no address: still asked', true);
  await page.getByRole('note').getByRole('button', { name: 'Add them' }).click();
  await page.getByLabel('Customer phone number').fill(known);
  await page.getByLabel('Customer phone number').press('Enter');
  await page.getByLabel('Customer address').waitFor({ timeout: 8000 });
  ok('only the missing address is asked for', (await page.getByLabel('Customer name').count()) === 0);
  await page.getByLabel('Customer address').fill('7 Mill Road\nCoimbatore 641001');
  await page.getByRole('button', { name: 'Save and use' }).click();
  await eventually(async () => (await notice().count()) === 0, 8000);
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await page.getByRole('button', { name: 'Next sale' }).waitFor({ timeout: 15_000 });
  const bill2 = await page.locator('.receipt').first().innerText();
  ok('the tax invoice gives the taxable value and each tax with its rate (Rule 46)',
    /Taxable value/.test(bill2) && /CGST \d+(\.\d+)?%/.test(bill2) && /SGST \d+(\.\d+)?%/.test(bill2) && /GST \d+(\.\d+)?%/.test(bill2), bill2);
  ok('their bill carries the address just given', /Bill to\s+Ravi Kumar\s+7 Mill Road\s+Coimbatore 641001\s+State/.test(bill2), bill2.slice(0, 500));
} finally {
  await browser.close();
}
finish();
