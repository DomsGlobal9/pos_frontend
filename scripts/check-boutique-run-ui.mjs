/**
 * check-boutique-run-ui (25 Nov, owner: "nothing should depend on other modules"): a shop the Boutique app runs
 * has no Inventory login, so no screen may send it to Inventory to get a job done. The till's own answer is
 * given here as a connected, boutique-run shop's (the real switch is covered by the backend suites).
 *
 *     node scripts/check-boutique-run-ui.mjs [screenshot-folder]
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, call, ok, finish, fits } from './lib/pos.mjs';

const SHOTS = process.argv[2] ?? null;
console.log('\ncheck-boutique-run-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const realShop = await call('owner', 'GET', '/shop');
  const realLink = await call('owner', 'GET', '/inventory-link');
  const shop = { ...realShop, inventoryConnected: true, boutiqueRun: true, shop: { ...realShop.shop, logoUrl: null } };
  const link = { ...realLink, mode: 'CONNECTED', keyPrefix: 'sk_live_ab12', inventoryShop: 'Swathy Reddy Boutique', waiting: 0, settling: 0, warnings: [],
    deploymentHasInventory: true, mayManage: true, pushes: { on: true, lastAt: new Date().toISOString() }, catalogueSyncedAt: new Date().toISOString() };
  const items = { fromInventory: true, items: [], total: 0 };

  for (const [name, vp] of [['desk', { width: 1366, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const page = await browser.newPage({ viewport: vp });
    await page.route(u => u.pathname.endsWith('/api/v1/shop'), r => r.request().method() === 'GET' ? r.fulfill({ json: { success: true, data: shop } }) : r.continue());
    await page.route(u => u.pathname.endsWith('/api/v1/inventory-link'), r => r.request().method() === 'GET' ? r.fulfill({ json: { success: true, data: link } }) : r.continue());
    await page.route(u => u.pathname.endsWith('/api/v1/items') && !u.search.includes('q='), r => r.fulfill({ json: { success: true, data: items } }));

    await signIn(page, 'owner', '/inventory-link');
    await page.getByRole('heading').first().waitFor({ timeout: 10_000 });
    const note = page.getByText('looked after by the Boutique app');
    await note.waitFor({ timeout: 10_000 });
    ok(`${name}: Inventory link says the Boutique app looks after it, and who to ask`, await page.getByText('ask your Boutique admin to switch POS on again').isVisible());
    ok(`${name}: ...and no key box to paste into`, (await page.getByLabel('Connection key').count()) === 0);
    await fits(page, `${name} inventory link`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/btq-${name}-link.png`, fullPage: true });

    await page.goto(page.url().replace(/\/inventory-link.*$/, '/items'), { waitUntil: 'load' });
    await page.getByText('the Boutique app').first().waitFor({ timeout: 10_000 });
    ok(`${name}: Items says the items come from the Boutique app, not Inventory`, !(await page.getByText("items come from Inventory").count()));
    ok(`${name}: ...and offers barcode labels here`, await page.getByRole('link', { name: 'Print barcode labels' }).isVisible());

    await page.getByRole('link', { name: 'Print barcode labels' }).click();
    await page.getByRole('heading', { name: 'Labels' }).first().waitFor({ timeout: 10_000 });
    ok(`${name}: Labels open for a connected shop (no "print them in Inventory")`, !(await page.getByText('printed in Inventory').count()));
    await fits(page, `${name} labels`);

    await page.goto(page.url().replace(/\/labels.*$/, '/settings'), { waitUntil: 'load' });
    const logo = page.getByRole('region', { name: 'Logo on the bill' });
    await logo.waitFor({ timeout: 10_000 });
    ok(`${name}: no logo in Inventory: the owner can choose one here`, await logo.getByText('Choose a picture').isVisible() && await logo.getByText('Inventory has no logo for this shop').isVisible());
    ok(`${name}: ...not "comes from Inventory"`, !(await logo.getByText('Comes from Inventory').count()));
    await fits(page, `${name} settings`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/btq-${name}-settings.png`, fullPage: false });
    await page.close();
  }
} catch (e) {
  ok('the run finished', false, e.stack);
} finally {
  await browser.close();
  finish();
}
