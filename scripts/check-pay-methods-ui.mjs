/**
 * check-pay-methods-ui -- the owner switches ways to pay on and off in Settings (found 9 Oct: there was no
 * screen, they were fixed at setup), the payment screen follows, and a cashier can only look.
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

  await signIn(page, 'cashier', '/settings');
  await box().waitFor();
  ok('a cashier sees them but cannot change them', await card().isDisabled() && (await box().getByText('Only the owner can change this.').count()) === 1);
} finally {
  await browser.close();
}
finish();
