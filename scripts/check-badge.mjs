/**
 * check-badge -- the header on a shop that is NOT connected to Inventory, on a server that knows an
 * Inventory address (exactly sphl on the live site, 1 Oct). It must say "All saved" and must not say
 * Inventory is connected.
 *
 *     POS_WEB=... POS_TEST_BASE=... node scripts/check-badge.mjs
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { API, call, signIn, ok, finish, eventually } from './lib/pos.mjs';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
try {
  const health = await (await fetch(`${API}/health`)).json();
  ok('(the server knows an Inventory address)', health.data?.mode === 'with-inventory', JSON.stringify(health.data));
  const link = await call('owner', 'GET', '/inventory-link');
  ok('(this shop is not connected)', link.mode !== 'CONNECTED', link.mode);
  const shop = await call('cashier', 'GET', '/shop');
  ok('the server says so: inventoryConnected is false', shop.inventoryConnected === false, String(shop.inventoryConnected));
  await signIn(page, 'cashier', '/sell');
  const header = () => page.locator('header').first().innerText();
  ok('the header says "All saved"', await eventually(async () => (await header()).includes('All saved')), await header());
  ok('and does NOT say Inventory is connected', !(await header()).includes('Inventory connected'), await header());
} finally {
  await browser.close();
}
finish();
