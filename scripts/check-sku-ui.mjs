/**
 * check-sku-ui (28 Dec, owner: old stickers must scan on every ScaleEzy app) -- at the till, a scan of the code on a
 * sticker from the shop's old software (the item's SKU) puts the piece in the bill, in any letter case, and with no
 * lookup to wait for (the till's own scan list). A SKU that is also another item's code shows both to pick from.
 * The owner's Items screen shows and edits the SKU. Local till only; the test items are taken off sale at the end.
 *
 *     node scripts/check-sku-ui.mjs
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, call, ok, finish } from './lib/pos.mjs';

console.log('\ncheck-sku-ui\n');
const run = Date.now().toString(36).toUpperCase();
const A = `SKUA-${run}`, B = `SKUB-${run}`, OLD = `OLDST-${run}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
try {
  await call('owner', 'POST', '/items', { code: A, name: `Sticker kurta ${run}`, price: '1299', gst: '5', qty: '5', sku: OLD });
  // B's own code is A's old SKU's twin: a collision the cashier must settle.
  await call('owner', 'POST', '/items', { code: B, name: `Twin kurta ${run}`, price: '999', gst: '5', qty: '5', sku: `${A}` });

  await signIn(page, 'cashier', '/sell');
  const find = page.getByLabel('Find an item');
  const lines = () => page.locator('main').getByText(`Sticker kurta ${run}`);

  // The scan list loads with the till; wait for it to hold the new item before timing a scan.
  await page.waitForResponse(r => r.url().includes('/sales/scan-index') || r.url().includes('/items/scan-index'), { timeout: 15_000 }).catch(() => null);
  await page.reload();
  await find.waitFor();
  await page.waitForTimeout(1500);

  let asked = 0;
  page.on('request', r => { if (/\/items\?|\/items\/search|\bq=/.test(r.url())) asked++; });
  await find.fill(OLD); await find.press('Enter');
  await lines().first().waitFor({ timeout: 5000 });
  ok('scanning the old sticker code puts the piece in the bill', await lines().count() >= 1);
  ok('...from the till\u2019s own scan list, with no search to wait for', asked === 0, `${asked} searches`);

  await find.fill(OLD.toLowerCase()); await find.press('Enter');
  await page.waitForTimeout(1200);
  const body = await page.locator('main').innerText();
  ok('the same code in small letters adds it again', /\b2\b/.test(body) || (await lines().count()) >= 2, body.slice(0, 200));

  await find.fill(A); await find.press('Enter');
  await page.waitForTimeout(2000);
  const picker = await page.locator('body').innerText();
  ok('a code that is one item\u2019s code and another\u2019s SKU: both offered to pick from', picker.includes(`Twin kurta ${run}`) && picker.includes(`Sticker kurta ${run}`), picker.slice(0, 400));

  await page.goto(page.url().replace(/\/sell.*$/, '/items'));
  await signIn(page, 'owner', '/items');
  const search = page.getByPlaceholder('Find by code, name, barcode or SKU');
  await search.fill(OLD);
  await page.getByText(`SKU ${OLD}`).first().waitFor({ timeout: 8000 });
  ok('the owner\u2019s Items list finds it by SKU and shows "SKU …"', true);
  // The row's own Change (the first one on the page is the low-stock level's).
  await page.locator('li', { hasText: `Sticker kurta ${run}` }).getByRole('button', { name: 'Change' }).click();
  await page.waitForTimeout(800);
  const field = page.locator('#f-old-sticker-code-sku-');
  const value = await field.inputValue({ timeout: 5000 }).catch(() => null);
  ok('the item form has the old sticker code field, filled in', value === OLD, `value=${value}; labels: ${(await page.locator('label').allInnerTexts()).join(' | ').slice(0, 300)}`);
} catch (e) {
  ok('the check ran', false, String(e?.message ?? e).slice(0, 300));
} finally {
  for (const [code, name, price] of [[A, `Sticker kurta ${run}`, '1299'], [B, `Twin kurta ${run}`, '999']]) {
    await call('owner', 'POST', '/items', { code, name, price, gst: '5', active: false }).catch(() => null);
  }
  await browser.close();
  finish();
}
