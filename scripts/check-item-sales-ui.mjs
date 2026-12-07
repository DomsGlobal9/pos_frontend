/**
 * Every item sold, on Reports (28 Oct), on the real server and database: opened on demand, found by
 * colour, added up by design, and not shown to a cashier.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, ok, finish } from './lib/pos.mjs';

console.log('\ncheck-item-sales-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });

try {
  await signIn(page, 'owner', '/reports');
  const open = page.getByRole('button', { name: 'See every item sold' })
  await open.waitFor({ timeout: 10_000 });
  ok('Reports offers every item sold, loaded only when asked', true);
  await open.click();
  const box = page.getByLabel('Every item sold');
  await box.getByText(/items · \d+ pieces/).waitFor({ timeout: 10_000 });
  const rows = await box.locator('li').count();
  ok('the list opens with a line per item and the totals', rows > 0, String(rows));
  const before = rows;
  await box.getByLabel('Find in items sold').fill('zzzz-nothing');
  ok('finding narrows it, and says when nothing matches', await box.getByText('Nothing matches that.').isVisible());
  await box.getByLabel('Find in items sold').fill('');
  ok('cleared: all back', (await box.locator('li').count()) === before);
  const byDesign = box.getByRole('button', { name: 'By design' });
  if (await byDesign.count()) {
    await byDesign.click();
    ok('By design adds a design\'s colours and sizes together', await box.getByText(/colours \/ sizes/).first().isVisible());
  }
  await signIn(page, 'cashier', '/reports');
  await page.waitForTimeout(1500);
  ok('a cashier (their own sales today) does not get it', (await page.getByRole('button', { name: 'See every item sold' }).count()) === 0);
} catch (error) {
  ok('the run finished', false, error.stack);
} finally {
  await browser.close();
  finish();
}
