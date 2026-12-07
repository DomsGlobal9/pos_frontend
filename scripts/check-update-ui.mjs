/**
 * check-update-ui -- a till left open all day still gets new versions, but never mid-bill.
 *
 *     node scripts/check-update-ui.mjs
 *
 * The dev server has no service worker, so the "new version ready" signal is sent by the test; the
 * check is that the header says so, with a button, and that nothing reloads under an open bill.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, ok, finish, eventually } from './lib/pos.mjs';

console.log('\ncheck-update-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
try {
  await signIn(page, 'cashier', '/sell');
  // A bill in progress.
  await page.getByLabel('Find an item').fill('BLO-101');
  await page.getByLabel('Find an item').press('Enter');
  await eventually(async () => (await page.evaluate(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).length)) > 0, 20_000);
  let reloaded = false;
  page.on('framenavigated', f => { if (f === page.mainFrame()) reloaded = true; });
  await page.evaluate(() => window.dispatchEvent(new Event('pos:update-ready')));
  await page.getByText('A new version is ready. It goes in by itself when the till is free.').waitFor({ timeout: 5000 });
  ok('a new version waiting: the header says so, and that it waits for this bill', true);
  ok('with a button to take it now', await page.getByRole('button', { name: 'Update now' }).isVisible());
  await page.waitForTimeout(11_000);
  ok('nothing reloads under an open bill', !reloaded && (await page.evaluate(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).length)) > 0);
} finally {
  await browser.close();
}
finish();
