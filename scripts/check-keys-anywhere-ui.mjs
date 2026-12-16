/**
 * check-keys-anywhere-ui (16 Dec, owner: "when I am in another page why shortcuts are not working") -- Sell's keys
 * on every till screen: pressed on Customers, Orders, Bills or Home they open Sell and do the same there, with the
 * bill the cashier left on Sell still in it. Never behind a popup, never on Help, never twice.
 *
 *     node scripts/check-keys-anywhere-ui.mjs        (local stack: vite on 5175, API on 4007)
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, ok, finish, WEB } from './lib/pos.mjs';

console.log('\ncheck-keys-anywhere-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const dialog = (name) => page.getByRole('dialog', { name });
const at = () => new URL(page.url()).pathname;
const go = async (path) => { await page.goto(`${WEB}${path}`, { waitUntil: 'networkidle' }); await page.locator('body').click({ position: { x: 5, y: 5 } }); };
const press = async (key) => { await page.keyboard.press(key); await page.waitForTimeout(700); };
const find = () => page.getByLabel('Find an item');
const shut = async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(300); };

try {
  await signIn(page, 'cashier', '/');
  await page.getByRole('link', { name: 'New sale' }).first().waitFor({ timeout: 10_000 });
  await press('F2');
  ok('F2 on Home opens Sell, once', at() === '/sell' && !(await dialog('Take payment').isVisible().catch(() => false)));

  await go('/customers');
  await press('F3');
  ok('F3 on Customers: Sell, with the cursor in the search box', at() === '/sell' && await find().evaluate(e => document.activeElement === e));

  // A bill in progress, then away to another screen: the keys act on that bill.
  await find().fill('COT-011'); await find().press('Enter');
  await page.getByRole('button', { name: 'Remove Cotton saree' }).first().waitFor({ timeout: 10_000 });

  await go('/orders');
  await press('F8');
  ok('F8 on Orders: Sell, asking for a discount', at() === '/sell' && await page.locator('.ask-panel').getByText('Money off the whole bill').isVisible().catch(() => false));
  ok('...on the bill that was left there', await page.getByRole('button', { name: 'Remove Cotton saree' }).first().isVisible().catch(() => false));
  await shut();

  await go('/bills');
  await press('F4');
  ok('F4 on Bills: Sell, asking for the customer', at() === '/sell' && await page.getByLabel('Customer phone number').isVisible().catch(() => false));
  await shut();

  await go('/customers');
  await press('F2');
  ok('F2 on Customers: Sell, taking the payment', at() === '/sell' && await dialog('Take payment').isVisible().catch(() => false));
  await shut();

  await go('/');
  await press('F9');
  await page.getByText(/Parked/i).first().waitFor({ timeout: 10_000 }).catch(() => {});
  ok('F9 on Home: the bill is parked', at() === '/sell' && /0 lines/.test(await page.locator('body').innerText()));

  await go('/orders');
  await press('F10');
  ok('F10 on Orders: the parked bills', at() === '/sell' && await dialog('Parked bills').isVisible().catch(() => false));
  await shut();

  // Never behind a popup on another screen (a popup put on the page, as every popup here is role=dialog).
  await go('/customers');
  await page.evaluate(() => { const d = document.createElement('div'); d.setAttribute('role', 'dialog'); d.id = 'pop'; document.body.appendChild(d); });
  await press('F2');
  ok('with a popup open on another screen, F2 stays put', at() === '/customers');
  await page.evaluate(() => document.getElementById('pop')?.remove());

  // Help keeps its own keys.
  await go('/help');
  await press('F2');
  ok('on Help, F2 does not leave Help', at().startsWith('/help'));

  // An ordinary key on another screen is just typing.
  await go('/customers');
  await press('KeyA');
  ok('other keys on another screen do nothing of the till\'s', at() === '/customers');
} catch (e) {
  ok('the check ran to the end', false, String(e?.message ?? e).slice(0, 300));
} finally {
  await browser.close();
}
finish();
