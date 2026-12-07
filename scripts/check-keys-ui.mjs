/**
 * The till's keys (15 Oct): F2 pay, F3 search, F4 customer, F8 discount, F9 park. Never while a
 * popup is open.
 *
 * 8 Dec: F10 parked bills, F2 on Home for a new sale, Ctrl+P on a bill through the till's own Print (so the copy
 * is counted), and every key printed on its button -- without becoming part of the button's name.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, ok, finish, WEB } from './lib/pos.mjs';

console.log('\ncheck-keys-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const dialog = (name) => page.getByRole('dialog', { name });

try {
  await signIn(page, 'cashier', '/');
  await page.getByRole('link', { name: 'New sale' }).first().waitFor({ timeout: 10_000 });
  ok('Home shows F2 on New sale', (await page.locator('.new-sale .kbd').first().innerText()) === 'F2');
  await page.keyboard.press('F2');
  await page.waitForURL(/\/sell$/, { timeout: 10_000 }).catch(() => {});
  ok('F2 on Home starts a sale', new URL(page.url()).pathname === '/sell');
  const find = page.getByLabel('Find an item');
  await find.fill('COT-011'); await find.press('Enter');
  await page.getByRole('button', { name: 'Remove Cotton saree' }).first().waitFor({ timeout: 10_000 }).catch(() => {});
  await page.locator('body').click({ position: { x: 5, y: 5 } }); // keys work from anywhere, not only the search box

  const pay = page.getByRole('button', { name: 'Take payment', exact: true });
  ok('Take payment keeps its name, and shows F2', (await pay.count()) === 1 && (await pay.locator('.kbd').innerText()) === 'F2');
  for (const [name, key] of [['Discount', 'F8'], ['Park', 'F9']]) {
    const b = page.getByRole('button', { name, exact: true });
    ok(`${name} is beside it with ${key}`, (await b.count()) === 1 && (await b.getAttribute('aria-keyshortcuts')) === key && (await b.locator('.kbd').innerText()) === key);
  }
  ok('the search box shows F3', (await page.locator('form .kbd').first().innerText()) === 'F3');

  await page.keyboard.press('F2');
  ok('F2 opens Take payment', await dialog('Take payment').isVisible().catch(() => false));
  ok('…whose Back and Complete show Esc and Enter',
    (await dialog('Take payment').getByRole('button', { name: 'Back', exact: true }).locator('.kbd').innerText()) === 'Esc' &&
    (await dialog('Take payment').getByRole('button', { name: 'Complete sale', exact: true }).locator('.kbd').innerText()) === 'Enter');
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

  await page.keyboard.press('F10');
  ok('F10 brings up the parked bills', await dialog('Parked bills').isVisible().catch(() => false));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  await page.getByRole('button', { name: 'More', exact: true }).click();
  ok('More lists the keys on a computer', await page.getByText('Keys: F2 pay').isVisible().catch(() => false));
  ok('…and shows F10 on Parked bills', (await page.getByRole('button', { name: 'Parked bills' }).locator('.kbd').innerText()) === 'F10');
  await page.keyboard.press('Escape');

  // Ctrl+P on a bill: through Print, so the copy is counted (the browser's own Ctrl+P printed past the count).
  await page.goto(`${WEB}/bills`, { waitUntil: 'networkidle' });
  await page.locator('[data-bill]').first().click();
  const print = page.getByRole('button', { name: /^Print/ });
  await print.waitFor({ timeout: 10_000 });
  ok('Print shows Ctrl+P', (await print.locator('.kbd').innerText()) === 'Ctrl+P');
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  const counted = page.waitForResponse(r => /\/bills\/[^/]+\/printed$/.test(r.url()) && r.request().method() === 'POST', { timeout: 10_000 }).catch(() => null);
  await page.keyboard.press('Control+P');
  ok('Ctrl+P counts the copy', !!(await counted));
  await page.waitForTimeout(400);
  ok('…and then prints', (await page.evaluate(() => window.__printed)) === 1);
} finally {
  await browser.close();
}
finish();
