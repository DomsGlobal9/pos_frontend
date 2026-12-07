/**
 * Standalone basics through the screens (28 Oct), on the real server and database: the owner edits the
 * shop's details in Settings (a cashier sees them, read-only), and the item form groups a design's sizes
 * and takes an item off sale.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, ok, eq, finish, db } from './lib/pos.mjs';

console.log('\ncheck-shop-basics-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const keep = db(`return p.shopSettings.findUnique({ where: { clientId: 'dev-shop' } })`);
const run = Date.now().toString(36).toUpperCase().slice(-5);

try {
  // ---- shop details -----------------------------------------------------------------------------
  await signIn(page, 'owner', '/settings');
  const card = page.getByRole('region', { name: 'Shop details' });
  await card.getByLabel('Shop name').waitFor({ timeout: 8000 });
  ok('Settings opens with the shop details, filled in', (await card.getByLabel('Shop name').inputValue()) === keep.shopName);
  ok('Save waits until something changes', await card.getByRole('button', { name: 'Save' }).isDisabled());
  await card.getByLabel('Shop name').fill(`Lakshmi Silks ${run}`);
  await card.getByLabel('Line at the bottom of the bill').fill('Exchange within 7 days with the bill.');
  await card.getByLabel('GSTIN').fill('36AAPFU0939F1Z1');
  await card.getByRole('button', { name: 'Save' }).click();
  await page.waitForTimeout(1200);
  ok('a wrong GSTIN is refused in words, and nothing is saved', /GSTIN|check/i.test(await page.locator('body').innerText()) && db(`return p.shopSettings.findUnique({ where: { clientId: 'dev-shop' } })`).shopName === keep.shopName);
  await card.getByLabel('GSTIN').fill(keep.gstin ?? '');
  await card.getByRole('button', { name: 'Save' }).click();
  await page.getByText(/Saved\. Bills from now on print these/).waitFor({ timeout: 8000 });
  const saved = db(`return p.shopSettings.findUnique({ where: { clientId: 'dev-shop' } })`);
  eq('saved: the name and footer, the GSTIN as it was', [saved.shopName, saved.receiptFooter, saved.gstin], [`Lakshmi Silks ${run}`, 'Exchange within 7 days with the bill.', keep.gstin]);
  await page.reload({ waitUntil: 'networkidle' });
  ok('after a reload the form shows what was saved', (await page.getByRole('region', { name: 'Shop details' }).getByLabel('Shop name').inputValue()) === `Lakshmi Silks ${run}`);

  await signIn(page, 'cashier', '/settings');
  const cc = page.getByRole('region', { name: 'Shop details' });
  await cc.getByLabel('Shop name').waitFor({ timeout: 8000 });
  ok('a cashier sees the details but cannot change them', await cc.getByLabel('Shop name').isDisabled() && await cc.getByText('Only the owner can change these.').isVisible() && (await cc.getByRole('button', { name: 'Save' }).count()) === 0);

  // ---- item form: group and on sale -------------------------------------------------------------
  await signIn(page, 'owner', '/items');
  const code = `GRP-${run}`;
  await page.getByRole('button', { name: 'Add item' }).click();
  await page.getByLabel('Code', { exact: true }).fill(code);
  await page.getByLabel('Name', { exact: true }).fill(`Kanchi ${run} red`);
  await page.getByLabel('Price', { exact: true }).fill('3200');
  await page.getByLabel('Group').fill(`KANCHI-${run}`);
  await page.getByLabel('On sale').uncheck();
  await page.getByRole('button', { name: 'Save item' }).click();
  await page.getByLabel('Find an item').fill(code);
  const row = page.locator('ul li', { hasText: `Kanchi ${run} red` });
  await row.waitFor({ timeout: 8000 });
  ok('saved with its group and off sale: the list says both', /group KANCHI-/.test(await row.innerText()) && /not on sale/.test(await row.innerText()));
  const item = db(`return p.item.findFirst({ where: { clientId: 'dev-shop', code: args[0] }, select: { variantGroup: true, active: true } })`, code);
  eq('the database agrees', [item?.variantGroup, item?.active], [`KANCHI-${run}`, false]);
  await row.getByRole('button', { name: 'Change' }).click();
  ok('Change opens it with its group, and On sale unticked', (await page.getByLabel('Group').inputValue()) === `KANCHI-${run}` && !(await page.getByLabel('On sale').isChecked()));
  await page.getByLabel('On sale').check();
  await page.getByRole('button', { name: 'Save item' }).click();
  await page.waitForTimeout(1200);
  eq('ticked again: back on sale', db(`return p.item.findFirst({ where: { clientId: 'dev-shop', code: args[0] }, select: { active: true } })`, code)?.active, true);
  db(`return p.item.updateMany({ where: { clientId: 'dev-shop', code: args[0] }, data: { active: false } })`, code);
} catch (error) {
  ok('the run finished', false, error.stack);
} finally {
  db(`return p.shopSettings.update({ where: { clientId: 'dev-shop' }, data: { shopName: args[0].shopName, receiptFooter: args[0].receiptFooter, gstin: args[0].gstin } })`, keep);
  await browser.close();
  finish();
}
