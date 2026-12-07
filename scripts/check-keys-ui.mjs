/**
 * The till's keys (15 Oct): F2 pay, F3 search, F4 customer, F8 discount, F9 park. Never while a
 * popup is open.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, ok, finish } from './lib/pos.mjs';

console.log('\ncheck-keys-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const dialog = (name) => page.getByRole('dialog', { name });

try {
  await signIn(page, 'cashier', '/sell');
  const find = page.getByLabel('Find an item');
  await find.fill('COT-011'); await find.press('Enter');
  await page.getByRole('button', { name: 'Remove Cotton saree' }).first().waitFor({ timeout: 10_000 }).catch(() => {});
  await page.locator('body').click({ position: { x: 5, y: 5 } }); // keys work from anywhere, not only the search box

  await page.keyboard.press('F2');
  ok('F2 opens Take payment', await dialog('Take payment').isVisible().catch(() => false));
  await page.keyboard.press('F8');
  ok('…and with it open, F8 does not open a discount behind it', (await page.locator('.ask-panel').count()) === 0);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  await page.keyboard.press('F8');
  ok('F8 asks for a discount', await page.locator('.ask-panel').getByText('Money off the whole bill').isVisible().catch(() => false));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  await page.keyboard.press('F4');
  ok('F4 asks for the customer', await page.getByLabel('Customer phone number').isVisible().catch(() => false));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('F3');
  ok('F3 puts the cursor in the search box', await find.evaluate(e => document.activeElement === e));

  await page.keyboard.press('F9');
  await page.getByText(/Parked/i).first().waitFor({ timeout: 10_000 }).catch(() => {});
  ok('F9 parks the bill: the basket is empty', /0 lines/.test(await page.locator('body').innerText()));

  await page.getByRole('button', { name: 'More', exact: true }).click();
  ok('More lists the keys on a computer', await page.getByText('Keys: F2 pay').isVisible().catch(() => false));
} finally {
  await browser.close();
}
finish();
