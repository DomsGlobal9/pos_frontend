/**
 * check-scan-anywhere-ui (8 Dec, owner: "while viewing any page, the scanner pointed at a barcode goes to Sell and
 * adds it -- like DMart's red scanner"). lib/useScanAnywhere.js.
 *
 * A handheld scanner is a keyboard that types a code in a burst and presses Enter, so it is driven here the same
 * way: keys 8 ms apart, then Enter. A person is the same keys 150 ms apart.
 *
 *     node scripts/check-scan-anywhere-ui.mjs        (local stack: vite on 5175, API on 4007)
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, call, ok, eq, finish } from './lib/pos.mjs';

console.log('\ncheck-scan-anywhere-ui\n');
/*
 * The screen settles first. Playwright sends each key only once the page has taken the last, so on a screen still
 * drawing (Reports, filling in) its keys arrive 100 ms apart and stop looking like a scanner. A real scanner's keys
 * carry the moment they were pressed, so a busy screen does not spread them out.
 */
const scan = async (page, code) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(250);
  await page.keyboard.type(code, { delay: 8 });
  await page.keyboard.press('Enter');
};
const byHand = async (page, code) => { await page.keyboard.type(code, { delay: 150 }); await page.keyboard.press('Enter'); };
const at = (page) => new URL(page.url()).pathname;
const basket = (page) => page.evaluate(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).map(l => l.code ?? l.itemCode ?? l.name));
const empty = (page) => page.evaluate(() => localStorage.removeItem('pos.basket.v2'));

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
try {
  await signIn(page, 'cashier', '/');
  await empty(page);
  await page.goto(`${WEB}/`, { waitUntil: 'networkidle' });
  await page.getByRole('link', { name: 'New sale' }).first().waitFor();

  // ---- from Home: Sell opens with the item in ---------------------------------------------------
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await scan(page, 'COT-011');
  await page.waitForURL(/\/sell$/, { timeout: 5000 }).catch(() => {});
  eq('a scan on Home opens Sell', at(page), '/sell');
  ok('...with the scanned item in the bill', await page.getByRole('button', { name: 'Remove Cotton saree' }).first().waitFor({ timeout: 8000 }).then(() => true, () => false));
  const after = (await basket(page)).length;
  eq('...once', after, 1);
  await page.waitForTimeout(300);
  eq('...and the box is clear for the next scan', await page.getByLabel('Find an item').inputValue(), '');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  eq('a reload does not add it again', (await basket(page)).length, 1);

  // ---- a nav link has focus: the scan's Enter must not open it ---------------------------------
  await page.goto(`${WEB}/customers`, { waitUntil: 'networkidle' });
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Orders' }).focus();
  await scan(page, 'COT-011');
  await page.waitForURL(/\/sell$/, { timeout: 5000 }).catch(() => {});
  eq('with the Orders link focused, a scan goes to Sell, not Orders', at(page), '/sell');
  await page.waitForTimeout(800);
  ok('...and adds one more of it', JSON.stringify(await page.evaluate(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).map(l => l.qty))) === '[2]',
    JSON.stringify(await page.evaluate(() => localStorage.getItem('pos.basket.v2'))));
  ok('Back from Sell does not add it again', await (async () => { await page.goBack(); await page.waitForTimeout(600); await page.goForward(); await page.waitForTimeout(800); return JSON.stringify(await page.evaluate(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).map(l => l.qty))) === '[2]'; })());

  // ---- a person typing is not a scan -----------------------------------------------------------
  await page.goto(`${WEB}/`, { waitUntil: 'networkidle' });
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await byHand(page, 'COT-011');
  await page.waitForTimeout(800);
  eq('the same keys typed by a person do nothing', at(page), '/');

  // ---- a box being typed in keeps its scan -----------------------------------------------------
  await page.goto(`${WEB}/customers`, { waitUntil: 'networkidle' });
  const box = page.getByRole('searchbox').or(page.getByRole('textbox')).first();
  await box.click();
  await scan(page, '98765');
  await page.waitForTimeout(800);
  ok('a scan into a box on another screen stays in that box', at(page) === '/customers' && (await box.inputValue()).includes('98765'), `${at(page)} ${await box.inputValue().catch(() => '?')}`);

  // ---- a popup open: kept where it is, and told ------------------------------------------------
  await signIn(page, 'owner', '/reports');   // Reports is the owner's; its date picker is a popup
  await page.getByRole('button', { name: /Choose dates/ }).first().click();
  await page.getByRole('combobox', { name: 'From' }).click();
  const calendar = page.getByRole('dialog', { name: /choose a day/ });
  await calendar.waitFor({ timeout: 5000 });
  const fromBefore = await page.getByRole('combobox', { name: 'From' }).getAttribute('data-value');
  await scan(page, 'COT-011');   // focus is on a day in the calendar: Enter there would pick it
  // The warning, not the exact code: on a busy page Playwright hands keys over slowly, and the first few can arrive as a
  // person typing (seen 16 Dec: 'Scanned -011'). A real scanner's keys carry the time they were pressed.
  ok('with a popup open, the scan does not leave the screen, and says so', await page.getByText(/^Scanned .+\. Close this window first/).waitFor({ timeout: 4000 }).then(() => true, () => false) && at(page) === '/reports', at(page));
  ok('...and its Enter did not pick a day in the popup', await calendar.isVisible() && (await page.getByRole('combobox', { name: 'From' }).getAttribute('data-value')) === fromBefore);
  await page.keyboard.press('Escape');

  // ---- scanners set to send Tab instead of Enter --------------------------------------------------
  await signIn(page, 'cashier', '/bills');
  await empty(page);
  await page.goto(`${WEB}/bills`, { waitUntil: 'networkidle' });
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.waitForTimeout(250);
  await page.keyboard.type('COT-011', { delay: 8 });
  await page.keyboard.press('Tab');
  await page.waitForURL(/\/sell$/, { timeout: 5000 }).catch(() => {});
  ok('a scanner that ends with Tab works too: Sell, with the item in', at(page) === '/sell' && await page.getByRole('button', { name: 'Remove Cotton saree' }).first().waitFor({ timeout: 8000 }).then(() => true, () => false));

  // ---- a code the shop does not have ------------------------------------------------------------------
  await page.goto(`${WEB}/`, { waitUntil: 'networkidle' });
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await scan(page, 'NOPE-40404');
  await page.waitForURL(/\/sell$/, { timeout: 5000 }).catch(() => {});
  ok('an unknown code: Sell says nothing was found, in words', at(page) === '/sell' && await page.getByText('Nothing found for "NOPE-40404"').waitFor({ timeout: 8000 }).then(() => true, () => false));
  ok('...keeps the code in the box, selected, so the next scan replaces it', await page.getByLabel('Find an item').inputValue() === 'NOPE-40404' &&
    await page.getByLabel('Find an item').evaluate(e => document.activeElement === e && e.selectionStart === 0 && e.selectionEnd === e.value.length));
  eq('...and the bill is as it was', (await basket(page)).length, 1);

  // ---- a tablet with a Bluetooth scanner --------------------------------------------------------------
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.goto(`${WEB}/customers`, { waitUntil: 'networkidle' });
  await page.locator('body').click({ position: { x: 400, y: 5 } });
  await scan(page, 'COT-011');
  await page.waitForURL(/\/sell$/, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(800);
  ok('on a tablet too: a scan on Customers sells it', at(page) === '/sell' && JSON.stringify(await page.evaluate(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).map(l => l.qty))) === '[2]');
  await page.setViewportSize({ width: 1366, height: 900 });

  // ---- taking a piece back: the scan goes to the return's own box ------------------------------
  const shop = await call('owner', 'GET', '/shop');
  const item = (await call('owner', 'GET', '/sales/items?q=COT-010')).items.find(i => i.code === 'COT-010');
  const sale = (await call('owner', 'POST', '/sales', { onceKey: `scan-any-${Date.now()}`, counterId: shop.counters[0].id, lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: item.pricePaise }] })).sale;
  await page.goto(`${WEB}/bills/${sale.id}/return`, { waitUntil: 'networkidle' });
  await page.getByLabel('Scan the piece coming back').waitFor();
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await scan(page, 'COT-010');
  await page.waitForTimeout(600);
  ok('on a return, a scan anywhere chooses the piece coming back -- the return is not left for Sell',
    at(page).endsWith('/return') && (await page.getByLabel('Quantity coming back').first().innerText()) === '1', at(page));
} catch (e) {
  ok('the run finished', false, e.stack);
} finally {
  await empty(page).catch(() => {});
  await browser.close();
}
finish();
