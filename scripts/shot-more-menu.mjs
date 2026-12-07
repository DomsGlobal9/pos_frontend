// One-off: screenshots of the sell screen's More menu at laptop and phone size.
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, eventually } from './lib/pos.mjs';

const out = process.argv[2] ?? '.';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
for (const [name, viewport] of [['laptop', { width: 1366, height: 768 }], ['phone', { width: 390, height: 780 }]]) {
  const page = await browser.newPage({ viewport });
  await signIn(page, 'cashier', '/sell');
  await page.getByLabel('Find an item').fill('COT-010');
  await page.getByLabel('Find an item').press('Enter');
  await eventually(async () => (await page.getByRole('button', { name: 'One more' }).count()) > 0, 20_000);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByText('More for this bill').waitFor();
  await page.screenshot({ path: `${out}/more-${name}.png` });
  const box = await page.getByRole('dialog', { name: 'More actions' }).locator('div').first().boundingBox();
  console.log(name, 'menu box', JSON.stringify(box), 'fits:', box.y >= 0 && box.y + box.height <= viewport.height);
  await page.close();
}
await browser.close();
