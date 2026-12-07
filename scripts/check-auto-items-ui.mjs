/**
 * check-auto-items-ui (25 Nov, owner: "everything should load automatically"): the Inventory link
 * screen says items come in by themselves, with a quiet "Check Inventory now" rather than a big
 * refresh button, on a desk and on a phone.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, call, ok, finish, fits } from './lib/pos.mjs';

const SHOTS = process.argv[2] ?? null;
console.log('\ncheck-auto-items-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  // The screen only: the till's answer is given here as a linked shop's, so this runs whatever the
  // local test shop is linked to. The real link is covered by the Inventory suites.
  const real = await call('owner', 'GET', '/inventory-link');
  const linked = { ...real, mode: 'CONNECTED', keyPrefix: 'sk_live_ab12', inventoryShop: 'Test shop', waiting: 0, settling: 0,
    lastDeliveredAt: new Date().toISOString(), catalogueSyncedAt: new Date().toISOString(), pushes: { on: true, lastAt: new Date().toISOString() },
    erasures: { checkedAt: new Date().toISOString(), forgotten: 0 }, warnings: [] };
  const connected = true;
  for (const [name, vp] of [['desk', { width: 1366, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const page = await browser.newPage({ viewport: vp });
    await page.route(u => u.pathname.endsWith('/api/v1/inventory-link'), r => r.request().method() === 'GET'
      ? r.fulfill({ json: { success: true, data: linked } }) : r.continue());
    await page.route(u => u.pathname.endsWith('/api/v1/inventory-link/sync-catalogue'), r => r.fulfill({ json: { success: true, data: { added: 0, updated: 0, switchedOff: 0 } } }));
    await signIn(page, 'owner', '/inventory-link');
    await page.getByRole('heading').first().waitFor({ timeout: 10_000 });
    if (!connected) { ok(`${name}: shop not linked to Inventory here, nothing to show`, true); await page.close(); continue; }
    const btn = page.getByRole('button', { name: 'Check Inventory now' });
    await btn.waitFor({ timeout: 10_000 });
    ok(`${name}: says items come in by themselves`, await page.getByText('Items, prices and stock come in from Inventory by themselves').isVisible());
    ok(`${name}: no big "Refresh items" button any more`, (await page.getByRole('button', { name: 'Refresh items from Inventory' }).count()) === 0);
    const bg = await btn.evaluate(el => getComputedStyle(el).backgroundColor);
    ok(`${name}: the check button is quiet, not the green primary`, !/rgb\(2[0-9], 7[0-9], 3[0-9]\)/.test(bg), bg);
    await fits(page, name);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/auto-items-${name}.png`, fullPage: true });
    await btn.click();
    const said = await page.getByText('Up to date. Nothing new in Inventory.').first().waitFor({ timeout: 20_000 }).then(() => true, () => false);
    ok(`${name}: pressing it still works and says what happened`, said);
    await page.close();
  }
} catch (e) { ok('the run finished', false, e.stack); }
finally { await browser.close(); finish(); }
