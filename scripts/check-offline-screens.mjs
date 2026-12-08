/**
 * check-offline-screens -- with the internet off, every screen still opens (17 Nov).
 *
 * Every screen is its own file since this morning. Only six were fetched ahead, and Sync -- the
 * screen a cashier opens when the line is down -- was not one of them; and a screen that could not
 * be fetched made the till reload, which offline is the browser's "no internet" page.
 *
 * Needs the BUILT site (POS_WEB, served by the scratch script serve-like-vercel.cjs):
 *   1. the till opens, sits idle a few seconds, the internet goes: all the screens under More open
 *      -- and none of them crashes for want of its data, or says "No bills yet" when it simply has
 *      not been able to ask (ten crashed, three said that, until lib/query.js)
 *   2. a screen that truly is not on the device yet (its file blocked, no offline cache): the till
 *      says so in its own frame, selling is one press away, nothing reloads into a blank page --
 *      and the screen opens by itself when the internet is back
 *   3. a screen that fails while drawing: the header and nav stay, the person is told, Sell is one
 *      press away, and going to another screen clears it (components/ScreenBoundary.jsx)
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { serveBuilt } from './lib/serve-built.mjs';

console.log('\ncheck-offline-screens\n');
// 8 Dec: builds and serves the site itself (it needed a scratch server started by hand, and on the dev server it
// fails: there the screens are not separate files). Given POS_WEB, it uses that instead.
const site = process.env.POS_WEB ? null : await serveBuilt();
if (site) process.env.POS_WEB = site.url;
const { WEB, signIn, db, ok, eq, finish } = await import('./lib/pos.mjs');   // after POS_WEB: it fixes WEB on import
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const UNDER_MORE = [['/sync', 'Waiting to sync'], ['/reports', 'Reports'], ['/settings', 'Settings'], ['/shift', /Shift/], ['/bills', 'Bills'], ['/items', 'Items'],
  ['/devices', 'Devices'], ['/payment-checks', 'Payments to check'], ['/day-close', 'Close the day'], ['/activity', 'Activity'], ['/staff', 'Staff'], ['/connections', 'Connections']];
// Move inside the app, as a tap on a link does: no page load, so only what is on the device can show.
const go = (page, path) => page.evaluate(p => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate')); }, path);

// ---- 1. idle a moment, then offline: everything opens ---------------------------------------------
{
  const context = await browser.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  await signIn(page, 'owner', '/');
  await page.getByText(/Good (morning|afternoon|evening)/).waitFor();
  await page.waitForTimeout(12_000);                      // the till sitting idle: the screens are fetched now
  await context.setOffline(true);
  await page.evaluate(() => { window.__sameLoad = true; });
  const sale = db(`return (await p.sale.findFirst({ where: { clientId: 'dev-shop' }, orderBy: { createdAt: 'desc' }, select: { id: true } })).id;`);
  const cust = db(`return (await p.customer.findFirst({ where: { clientId: 'dev-shop', deletedAt: null }, select: { id: true } })).id;`);
  const ret = db(`return (await p.return.findFirst({ where: { clientId: 'dev-shop' }, select: { id: true } }))?.id;`);
  const ALL = ['/', '/sell', '/orders', '/customers', '/more', '/inventory-link', '/labels', ...UNDER_MORE.map(u => u[0]),
    `/bills/${sale}`, `/bills/${sale}/return`, `/bills/${sale}/exchange`, `/customers/${cust}`, `/orders/${sale}`, `/returns/${ret}`];
  const missing = [], crashed = [], lied = [];
  for (const path of ALL) {
    await go(page, path);
    const shown = await page.waitForFunction(() => !document.querySelector('.page-loading, .screen-unavailable') && (document.querySelector('.shell-content')?.innerText ?? '').trim().length > 0, null, { timeout: 6000 }).then(() => true, () => false);
    await page.waitForTimeout(700);
    const name = path.replace(/[0-9a-f-]{36}/g, ':id');
    const text = await page.evaluate(() => document.body.innerText);
    if (/Unexpected Application Error|ran into a problem/.test(text) || !(await page.locator('nav').count())) crashed.push(name);
    else if (!shown) missing.push(name);
    // Nothing was asked, so nothing is known: an empty list must not be stated as a fact.
    if (/No bills yet|No customers yet|No orders yet|Nothing parked|No items yet|Nobody has/.test(text)) lied.push(name);
  }
  ok(`internet off: none of the ${ALL.length} screens crashes for want of its data`, crashed.length === 0, crashed.join(', '));
  await go(page, '/devices');
  ok('a screen still waiting on the internet says why, above it, instead of a bare "Loading"', await page.getByText('No internet. This screen fills in by itself when it is back.').waitFor({ timeout: 5000 }).then(() => true, () => false));
  await go(page, '/sell');
  await page.waitForTimeout(600);
  eq('...and the sell screen, which needs nothing from the server, shows no such note', await page.getByText('No internet. This screen fills in by itself').count(), 0);
  ok('...and none says "No bills yet" (or customers, or orders) when it simply could not ask', lied.length === 0, lied.join(', '));
  ok(`internet off after 12 idle seconds: all ${ALL.length} screens open, with no offline cache at all`, missing.length === 0, missing.join(', '));
  eq('...and the till never reloaded to get them', await page.evaluate(() => window.__sameLoad === true), true);
  await context.close();
}

// ---- 2. a screen that is not on the device, offline -----------------------------------------------
{
  const context = await browser.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  // The Reports file never arrives, as if the line dropped before the till had fetched it.
  await page.route(/\/assets\/Reports-[\w-]+\.js/, route => route.abort());
  await signIn(page, 'owner', '/');
  await page.getByText(/Good (morning|afternoon|evening)/).waitFor();
  await page.waitForTimeout(3000);
  await context.setOffline(true);
  await page.evaluate(() => { window.__sameLoad = true; });
  await go(page, '/reports');
  const said = await page.getByRole('heading', { name: 'This screen is not on this till yet' }).waitFor({ timeout: 8000 }).then(() => true, () => false);
  ok('a screen not on the device, offline: the till says so in plain words', said, (await page.locator('body').innerText()).slice(0, 200));
  ok('...inside its own frame, with the nav still there', await page.locator('nav').isVisible() && await page.getByRole('link', { name: 'Go to Sell' }).isVisible());
  eq('...and it did not reload into the browser\'s "no internet" page', await page.evaluate(() => window.__sameLoad === true), true);
  await page.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/screen-unavailable.png` : undefined }).catch(() => {});
  await go(page, '/sell');
  ok('selling is still one press away', await page.getByLabel('Find an item').waitFor({ timeout: 6000 }).then(() => true, () => false));
  await go(page, '/reports');
  await page.getByRole('heading', { name: 'This screen is not on this till yet' }).waitFor();
  // The internet returns.
  await page.unroute(/\/assets\/Reports-[\w-]+\.js/);
  await context.setOffline(false);
  ok('when the internet is back the screen opens by itself', await page.getByRole('heading', { name: 'Reports' }).waitFor({ timeout: 15_000 }).then(() => true, () => false));
  await context.close();
}

// ---- 3. a screen that fails while drawing ----------------------------------------------------------
{
  const context = await browser.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  await signIn(page, 'owner', '/');
  await page.getByText(/Good (morning|afternoon|evening)/).waitFor();
  // The server answers the drawer with something the screen cannot draw.
  await page.route('**/api/v1/shifts/counter/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: { open: 'not a shift' } }) }));
  await go(page, '/shift');
  const told = await page.getByRole('heading', { name: 'This screen ran into a problem' }).waitFor({ timeout: 8000 }).then(() => true, () => false);
  const text = await page.evaluate(() => document.body.innerText);
  ok('a screen that fails while drawing says so in plain words', told, text.slice(0, 160));
  ok('...with no code or "Unexpected Application Error" on the screen', !/Unexpected Application Error|TypeError|Cannot read|undefined/.test(text), text.slice(0, 200));
  ok('...and the header, the nav and a way to Sell are still there', await page.locator('nav').isVisible() && await page.locator('header').first().isVisible() && await page.getByRole('link', { name: 'Go to Sell' }).isVisible());
  await go(page, '/more');
  ok('going to another screen clears it', await page.getByRole('heading', { name: 'More' }).waitFor({ timeout: 6000 }).then(() => true, () => false));
  await page.unroute('**/api/v1/shifts/counter/**');
  await go(page, '/shift');
  await page.getByRole('button', { name: 'Try again' }).click();
  ok('and "Try again" asks the server afresh: once it answers properly, the screen opens', await page.getByRole('heading', { name: /Shift/ }).waitFor({ timeout: 10000 }).then(() => true, () => false));
  await context.close();
}

await browser.close();
await site?.close();
finish();
