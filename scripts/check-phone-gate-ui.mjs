/**
 * check-phone-gate-ui -- the POS does not run on phones (7 Dec 2026, owner: "it shouldnt work, did u seen anywhere
 * billing from mobile"). A phone may open the first page and the sign-in (17 Dec, later); past that it sees only "open the POS on the counter
 * computer or tablet". The server refuses its PIN. Only a customer's receipt link still opens there
 * (17 Dec: the guide and setup too are closed; 21 Dec, owner: the links to choose a password open, and stop there). Tablets and narrow computer windows are never taken for phones. Bills made offline on a phone are not
 * stranded: the till stays open, with a notice, until they are sent.
 *
 *   node scripts/check-phone-gate-ui.mjs      (local backend 4007, site 5175)
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, call, signIn, ok, eq, finish, db } from './lib/pos.mjs';

console.log('\ncheck-phone-gate-ui\n');
const BLOCK = 'Open the POS on the counter computer or tablet';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36' };
const wide = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

// A real bill, for its customer link.
const shop = await call('cashier', 'GET', '/shop');
const silk = (await call('cashier', 'GET', '/sales/items?q=KAN-001')).items[0];
const sale = (await call('cashier', 'POST', '/sales', {
  onceKey: `gate-${Date.now()}`, counterId: shop.counters[0].id, lines: [{ itemId: silk.id, qty: 1 }],
  payments: [{ method: 'CASH', amountPaise: silk.pricePaise }]
})).sale;
const link = await call('cashier', 'POST', `/bills/${sale.id}/receipt-link`);
const token = link.token ?? String(link.url ?? '').split('/r/')[1];

try {
  console.log('a phone');
  const ctx = await browser.newContext(phone);
  const p = await ctx.newPage();
  await p.goto(`${WEB}/`, { waitUntil: 'networkidle' });
  ok('the first page opens, with its sign-in', await p.locator('input[type="password"]').first().isVisible() && (await p.getByRole('heading', { name: BLOCK }).count()) === 0);
  ok('...and fits the phone', !(await wide(p)));
  await p.locator('input[type="email"], input[autocomplete="username"]').first().fill('owner@example.test');
  await p.locator('input[type="password"]').first().fill('owner-pass-1357');
  await p.locator('input[type="password"]').first().press('Enter');
  await p.getByRole('heading', { name: BLOCK }).waitFor({ timeout: 15_000 });
  ok('signed in on a phone: the till does not open', (await p.getByLabel('Find an item').count()) === 0);
  for (const path of ['/sell', '/more', '/settings']) {
    await p.goto(`${WEB}${path}`, { waitUntil: 'networkidle' });
    ok(`signed in: ${path} does not open on a phone`, await p.getByRole('heading', { name: BLOCK }).isVisible());
  }
  await p.getByRole('button', { name: 'Sign out' }).click();
  await p.getByRole('button', { name: /Dev cashier/ }).click();
  for (const digit of '8642') await p.locator('.who-key', { hasText: digit }).click();
  await p.getByText(/This POS does not run on phones\. Bill on/).waitFor({ timeout: 15_000 });
  ok('after the PIN, a phone is told it cannot', (await p.getByLabel('Find an item').count()) === 0);
  await p.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/phone-pin.png` : 'NUL' }).catch(() => {});
  ok('the PIN screen fits the phone', !(await wide(p)));
  await p.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/phone-gate.png` : 'NUL' }).catch(() => {});

  ok('a customer\'s bill link still opens on the phone', !!token, JSON.stringify(link));
  await p.goto(`${WEB}/r/${token}`, { waitUntil: 'networkidle' });
  ok('...showing the bill, not the notice', (await p.locator('body').innerText()).includes(sale.invoiceNo) && (await p.getByRole('heading', { name: BLOCK }).count()) === 0);
  // Not a single other screen (17 Dec, owner).
  for (const path of ['/help', '/help/start/cashier', '/setup']) {
    await p.goto(`${WEB}${path}`, { waitUntil: 'networkidle' });
    ok(`${path.split('?')[0]} does not open on a phone`, await p.getByRole('heading', { name: BLOCK }).isVisible());
  }
  for (const path of ['/welcome', '/reset']) {
    await p.goto(`${WEB}${path}#not-a-real-one`, { waitUntil: 'networkidle' });
    ok(`${path}: the link's own page opens, and a bad link is refused there`, await p.getByRole('heading', { name: /This link cannot be used/ }).isVisible() && (await p.getByRole('heading', { name: BLOCK }).count()) === 0);
    ok(`${path}: fits the phone`, !(await wide(p)));
  }
  await ctx.close();

  console.log('\na phone pretending to be a computer');
  for (const [label, opts] of [
    ['"desktop site" on a phone', { viewport: { width: 980, height: 2000 }, screen: { width: 980, height: 2180 }, hasTouch: true, isMobile: true }],
    ['a phone lying down, desktop site', { viewport: { width: 2000, height: 980 }, screen: { width: 2180, height: 980 }, hasTouch: true, isMobile: true }]
  ]) {
    const c = await browser.newContext(opts);
    const page = await c.newPage();
    for (const path of ['/help', '/setup']) {
      await page.goto(`${WEB}${path}`, { waitUntil: 'networkidle' });
      ok(`${label}: ${path} does not open`, await page.getByRole('heading', { name: BLOCK }).isVisible());
    }
    await c.close();
  }

  console.log('\na big phone, whose screen is as wide as a small tablet');
  {
    const c = await browser.newContext({ viewport: { width: 700, height: 1100 }, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36' });
    const page = await c.newPage();
    for (const path of ['/help', '/setup']) {
      await page.goto(`${WEB}${path}`, { waitUntil: 'networkidle' });
      ok(`big phone: ${path} does not open`, await page.getByRole('heading', { name: BLOCK }).isVisible());
    }
    await c.close();
  }

  console.log('\nnever a tablet or a computer');
  for (const [label, opts] of [
    ['a 7-inch tablet', { viewport: { width: 600, height: 960 }, hasTouch: true, isMobile: true }],
    ['a tablet lying down', { viewport: { width: 1280, height: 800 }, hasTouch: true, isMobile: true }],
    ['a computer with a narrow window', { viewport: { width: 360, height: 780 } }]
  ]) {
    const c = await browser.newContext(opts);
    const page = await c.newPage();
    await signIn(page, 'cashier', '/sell');
    ok(`${label} bills as before`, await page.getByLabel('Find an item').isVisible() && (await page.getByRole('heading', { name: BLOCK }).count()) === 0);
    await c.close();
  }

  console.log('\na phone that still holds offline bills');
  const held = await browser.newContext(phone);
  await held.addInitScript(() => {
    localStorage.setItem('pos.outbox.v1', JSON.stringify([{ onceKey: 'gate-held-1', state: 'waiting', createdAt: new Date().toISOString(), body: {}, summary: { totalPaise: 100 } }]));
  });
  const h = await held.newPage();
  await signIn(h, 'cashier', '/');
  ok('it is not shut out while a bill made there is unsent', (await h.getByRole('heading', { name: BLOCK }).count()) === 0);
  ok('...and is told why, and what to do', await h.getByText(/This POS no longer runs on phones\. 1 bill made here is still/).isVisible());
  await held.close();
  // Its pretend unsent bill was reported by the device's check-in: taken back, or the day close counts it.
  db(`await p.device.updateMany({ where: { clientId: 'dev-shop' }, data: { pendingCount: 0 } }); return 1;`);
} catch (error) {
  ok('the run finished', false, error.stack);
} finally {
  await browser.close();
  finish();
}
