/**
 * check-cash-limit-ui -- Income-tax 269ST: the payment box will not take ₹2,00,000 or more in cash on one
 * bill, and says why (10 Oct). Said on the device too, so a sale made offline is warned. Sells nothing.
 *
 *     node scripts/check-cash-limit-ui.mjs
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, ok, finish } from './lib/pos.mjs';

console.log('\ncheck-cash-limit-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
const LAW = 'The law (Income Tax, section 269ST) allows under ₹2,00,000 in cash on one bill. Take the rest by UPI or card.';
try {
  await signIn(page, 'cashier', '/sell');
  await page.getByLabel('Find an item').fill('KAN-001');
  await page.getByLabel('Find an item').press('Enter');
  await page.getByRole('button', { name: 'One more' }).first().waitFor();
  for (let i = 0; i < 15; i++) await page.getByRole('button', { name: 'One more' }).first().click(); // 16 × ₹12,999 = ₹2,07,984
  await page.getByRole('button', { name: 'Take payment' }).click();
  const pay = page.getByRole('dialog', { name: 'Take payment' });
  await pay.getByText(LAW).waitFor({ timeout: 5000 }).catch(() => {});
  ok('a ₹2,07,984 bill all in cash: the law is named on the cash row', (await pay.getByText(LAW).count()) === 1);
  ok('and Complete sale waits', await pay.getByRole('button', { name: 'Complete sale' }).isDisabled());
  await pay.getByLabel('Amount for payment 1').fill('199999');
  ok('₹1,99,999 in cash: the warning goes', (await pay.getByText(LAW).count()) === 0);
  await pay.getByLabel('Amount for payment 1').fill('200000');
  ok('₹2,00,000 exactly: back again', (await pay.getByText(LAW).count()) === 1);
  await pay.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Clear bill' }).click();
  await page.getByRole('button', { name: 'Clear bill' }).last().click();
} finally {
  await browser.close();
}
finish();
