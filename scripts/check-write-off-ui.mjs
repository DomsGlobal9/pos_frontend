/**
 * check-write-off-ui -- udhaar that will never be paid (owner's go-ahead, 8 Oct): a cashier writes it
 * off with a reason and a manager's PIN; the order leaves Due, the bill says BALANCE WRITTEN OFF and
 * never "paid", and the list says written off.
 *
 *     node scripts/check-write-off-ui.mjs
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, ok, finish, call } from './lib/pos.mjs';

console.log('\ncheck-write-off-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const text = () => page.locator('body').innerText();
try {
  // A credit sale the owner made: one saree home, nothing paid.
  const shop = await call('owner', 'GET', '/shop');
  const item = (await call('owner', 'GET', '/sales/items?q=COT-010')).items.find(i => i.code === 'COT-010');
  const { customer } = await call('owner', 'POST', '/customers', { phone: '7' + String(Date.now()).slice(-9), name: 'Write-off Check' });
  const { sale } = await call('owner', 'POST', '/sales', { onceKey: `ui-wo-${Date.now()}`, counterId: shop.counters[0].id, customerId: customer.id, kind: 'KEPT', payLater: true, lines: [{ itemId: item.id, qty: 1 }], payments: [] });
  const owed = sale.owedPaise;

  await signIn(page, 'cashier', `/orders/${sale.id}`);
  await page.getByRole('button', { name: 'Write off' }).waitFor({ timeout: 10_000 });
  ok('a credit order that went home unpaid offers Write off', true);
  await page.getByRole('button', { name: 'Write off' }).click();
  const go = page.getByRole('button', { name: /^Write off ₹/ });
  ok('it needs a reason first', await go.isDisabled());
  await page.getByLabel('Why it is written off').fill('Moved away, not reachable');
  await go.click();
  await page.getByLabel('Manager PIN').waitFor({ timeout: 8000 });
  ok('a cashier is asked for a manager, in words', /Writing off ₹[\d,]+ owed on INV/.test(await text()));
  ok('the manager is not asked again for the cashier\'s reason', (await page.getByLabel('Reason', { exact: true }).last().inputValue()) === 'Moved away, not reachable');
  await page.getByLabel('Reason', { exact: true }).last().fill('Six months, no answer');
  await page.getByLabel('Manager PIN').fill('2468');
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.getByText('Written off.').waitFor({ timeout: 10_000 });
  await page.getByText('BALANCE WRITTEN OFF').waitFor({ timeout: 10_000 }).catch(() => {});

  const after = await text();
  ok('the order says written off, not paid in full', after.includes('Written off') && !after.includes('Paid in full') && !after.includes('since paid') && after.includes('written off.'));
  ok('the bill says BALANCE WRITTEN OFF, never as money paid', /BALANCE WRITTEN OFF/.test(after) && !/CREDIT PAID IN FULL/.test(after));
  ok('and Take payment is gone', (await page.getByRole('button', { name: 'Take payment' }).count()) === 0);

  // The customer turns up and pays after all.
  await page.getByRole('button', { name: 'They paid after all' }).click();
  await page.getByRole('button', { name: 'Exact' }).click();
  await page.getByRole('button', { name: 'Take payment' }).last().click();
  await page.getByText('CREDIT PAID IN FULL').first().waitFor({ timeout: 10_000 });
  ok('paid after all: the bill says CREDIT PAID IN FULL, the write-off gone', !(await text()).includes('BALANCE WRITTEN OFF'));
  await page.getByRole('button', { name: 'They paid after all' }).waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  ok('and nothing more can be taken', (await page.getByRole('button', { name: 'They paid after all' }).count()) === 0);

  await page.goto(`${WEB}/orders`, { waitUntil: 'networkidle' });
  await page.getByText(sale.invoiceNo).first().waitFor({ timeout: 10_000 });
  const row = await page.getByText(sale.invoiceNo).locator('xpath=ancestor::a[1]').innerText();
  ok('the list says Paid now -- the money came in', /\bPaid\b/.test(row) && !/written off/.test(row), row);

} finally {
  await browser.close();
}
finish();
