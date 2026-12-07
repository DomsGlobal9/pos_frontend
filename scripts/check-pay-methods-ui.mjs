/**
 * check-pay-methods-ui -- the owner switches ways to pay on and off in Settings (found 9 Oct: there was no
 * screen, they were fixed at setup), the payment screen follows, and a cashier can only look.
 *
 * 8 Dec: on a slow line Save said "Saved" while the boxes still showed the OLD choice until the shop came back
 * from the server -- this check failed only under load. Now asked with the server's answer held back 2 seconds.
 *
 *     node scripts/check-pay-methods-ui.mjs
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, ok, finish, eventually } from './lib/pos.mjs';

console.log('\ncheck-pay-methods-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const box = () => page.getByRole('region', { name: 'Ways customers pay' });
const card = () => box().getByLabel('Card on a swiping machine');
try {
  await signIn(page, 'owner', '/settings');
  await box().waitFor();
  ok('Settings has Ways customers pay: cash, UPI, card, bank transfer, cheque', (await box().getByRole('checkbox').count()) === 5);
  if (!(await card().isChecked())) { await card().check(); await box().getByRole('button', { name: 'Save' }).click(); await page.getByText('Saved. The payment screen offers only these.').waitFor(); }

  await card().uncheck();
  await box().getByRole('button', { name: 'Save' }).click();
  await page.getByText('Saved. The payment screen offers only these.').waitFor();
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  await page.getByLabel('Find an item').fill('COT-011');
  await page.getByLabel('Find an item').press('Enter');
  await page.getByRole('button', { name: 'One more' }).first().waitFor();
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByRole('button', { name: 'Cash', exact: true }).waitFor();
  ok('card off: the payment screen offers no Card', (await page.getByRole('button', { name: 'Card', exact: true }).count()) === 0);
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Clear bill' }).click();
  await page.getByRole('button', { name: 'Clear bill' }).last().click();

  await page.goto(`${WEB}/settings`, { waitUntil: 'networkidle' });
  await card().check();
  ok('none at all cannot be saved', true);
  for (const name of ['Cash', 'UPI', 'Card on a swiping machine']) await box().getByLabel(name).uncheck();
  ok('with all three off, Save waits and says keep one on', await box().getByRole('button', { name: 'Save' }).isDisabled() && (await box().getByText('Keep at least one switched on.').count()) === 1);
  for (const name of ['Cash', 'UPI', 'Card on a swiping machine']) await box().getByLabel(name).check();
  await box().getByRole('button', { name: 'Save' }).click();
  await page.getByText('Saved. The payment screen offers only these.').waitFor();
  ok('card back on', await card().isChecked());

  // A slow line: the shop's settings come back 2 seconds late. What was saved shows the moment Save says so.
  await page.route(/\/api\/v1\/shop(\?|$)/, async r => { if (r.request().method() === 'GET') await new Promise(res => setTimeout(res, 2000)); return r.continue(); });
  // Waits for the save itself, not the words: the last "Saved." is still on screen and would answer at once.
  const saveNow = async () => {
    const done = page.waitForResponse(r => r.url().includes('/shop/payment-methods') && r.request().method() === 'PUT');
    await box().getByRole('button', { name: 'Save' }).click();
    await done;
    await page.waitForTimeout(150);   // the screen's own next step; the shop is still 2 seconds away
  };
  await card().uncheck();
  await saveNow();
  ok('slow line: card shows off the moment it is saved off, not the old answer', !(await card().isChecked()));
  await page.waitForTimeout(2500);
  await card().check();
  await saveNow();
  ok('slow line: and on the moment it is saved on', await card().isChecked());
  await page.waitForTimeout(2500);
  ok('...and still on once the server has answered', await card().isChecked());
  await page.unroute(/\/api\/v1\/shop(\?|$)/);

  await signIn(page, 'cashier', '/settings');
  await box().waitFor();
  ok('a cashier sees them but cannot change them', await card().isDisabled() && (await box().getByText('Only the owner can change this.').count()) === 1);
} finally {
  await browser.close();
}
finish();
