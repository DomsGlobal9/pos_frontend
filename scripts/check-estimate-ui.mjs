/**
 * check-estimate-ui -- "what would these come to?" on paper, and nothing saved.
 *
 *     node scripts/check-estimate-ui.mjs
 *
 * An estimate prints the basket at the till's own figures, headed so nobody takes it for a bill,
 * with a date it is good until. It is not a sale: no invoice number is used and no bill is made.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, call, ok, finish } from './lib/pos.mjs';

console.log('\ncheck-estimate-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
try {
  const billsBefore = (await call('owner', 'GET', '/bills?limit=1')).bills?.[0]?.invoiceNo ?? null;
  await signIn(page, 'cashier', '/sell');
  const find = page.getByLabel('Find an item');
  await find.fill('COT-010'); await find.press('Enter');
  await page.getByText('COT-010').first().waitFor();
  await page.getByRole('button', { name: 'One more' }).first().click();
  await page.getByText('₹2,598').first().waitFor({ timeout: 5000 });
  const tillTotal = (await page.locator('body').innerText()).match(/TOTAL\s*\n?\s*(₹[\d,]+)/)?.[1];

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Estimate' }).click();
  const sheet = page.locator('.estimate-print');
  await sheet.waitFor();
  const t = await sheet.innerText();
  ok('headed so nobody takes it for a bill', t.includes('ESTIMATE — NOT A BILL'));
  ok('with a date it is good until', /Valid until/.test(t));
  ok('the lines and the till\u2019s own total', t.includes('2 × ₹1,299') && !!tillTotal && t.includes(tillTotal), `${tillTotal} | ${t.slice(0, 200)}`);
  ok('and no invoice number anywhere on it', !/INV\//.test(t));
  const css = await page.locator('style').evaluateAll(ss => ss.map(s => s.textContent).join(' '));
  // The page is measured to the estimate (17 Nov): 80 mm wide, as long as the estimate -- `80mm auto` was invalid CSS.
  ok('it prints on the 80 mm receipt paper, alone', /size: 80mm \d+mm/.test(css) && css.includes('.estimate-print'), css.match(/size:[^;]+/g)?.join(' | '));
  await page.getByRole('button', { name: 'Close' }).click();
  ok('closing it leaves the basket as it was', (await page.locator('body').innerText()).includes(tillTotal ?? '#'));
  const billsAfter = (await call('owner', 'GET', '/bills?limit=1')).bills?.[0]?.invoiceNo ?? null;
  ok('and no bill was made: the newest invoice number is unchanged', billsAfter === billsBefore, `${billsBefore} -> ${billsAfter}`);
} finally {
  await browser.close();
}
finish();
