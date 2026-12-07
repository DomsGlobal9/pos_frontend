/**
 * check-site-headers -- the till's own site, served with the security headers from vercel.json
 * (17 Nov: the live site sent none, so any page could put the till in a frame, and there was no
 * content policy at all).
 *
 * Needs the BUILT site served like Vercel serves it (scratch script serve-like-vercel.cjs reads the
 * same vercel.json), on POS_WEB. With the headers on:
 *   - every screen still draws, and the browser reports no policy violation on any of them
 *   - the sell-to-bill flow, the PDF, the drop-down, the calendar, the help pages and labels all work
 *   - a script a page did not ship does not run; another site cannot frame the till
 */
import fs from 'node:fs';
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, call, db, ok, eq, finish } from './lib/pos.mjs';

console.log('\ncheck-site-headers\n');
const want = Object.fromEntries(JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')).headers[0].headers.map(h => [h.key.toLowerCase(), h.value]));
const head = await fetch(WEB + '/bills');
const got = Object.fromEntries(Object.keys(want).map(k => [k, head.headers.get(k)]));
eq('(the site under test sends exactly the headers in vercel.json)', got, want);
ok('the policy allows scripts from the till itself only', /script-src 'self'(;|$)/.test(want['content-security-policy']));
ok('no other site may frame the till', /frame-ancestors 'none'/.test(want['content-security-policy']) && want['x-frame-options'] === 'DENY');

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
const page = await context.newPage();
const violations = [];
await page.exposeFunction('__cspSeen', v => violations.push(v));
await page.addInitScript(() => {
  document.addEventListener('securitypolicyviolation', e => window.__cspSeen(`${location.pathname}: ${e.violatedDirective} blocked ${e.blockedURI || 'inline'} ${(e.sample || '').slice(0, 60)}`));
});
const consoleErrors = [];
page.on('console', m => { if (m.type() === 'error' && /Content Security Policy|Refused to|Permissions policy/i.test(m.text())) consoleErrors.push(m.text().slice(0, 160)); });
page.on('pageerror', e => consoleErrors.push(`page error: ${String(e).slice(0, 160)}`));

await signIn(page, 'owner', '/');
const SCREENS = ['/', '/sell', '/orders', '/customers', '/more', '/bills', '/reports', '/activity', '/settings', '/items', '/devices', '/payment-checks',
  '/shift', '/day-close', '/connections', '/staff', '/sync', '/inventory-link', '/labels', '/help'];
const blank = [];
for (const path of SCREENS) {
  await page.goto(WEB + path);
  await page.waitForTimeout(900);
  // Something of the screen itself is drawn (a short screen like Labels is a title and one word).
  const drawn = await page.evaluate(() => (document.querySelector('.shell-content, .hp-root, main') ?? document.body).querySelectorAll('h1, h2, button, a, input').length);
  if (drawn < 2) blank.push(path);
}
ok(`all ${SCREENS.length} screens draw with the headers on`, blank.length === 0, blank.join(', '));
ok('the till is still styled (its stylesheet and inline styles are allowed)', await page.evaluate(() => getComputedStyle(document.body).backgroundColor !== 'rgba(0, 0, 0, 0)'));
ok('...in its own typeface (the stylesheet of the font is allowed through)', await page.evaluate(async () => { await document.fonts.ready; return [...document.styleSheets].some(s => (s.href || '').includes('fonts.googleapis.com')) || getComputedStyle(document.body).fontFamily.includes('Inter'); }));
ok('the service worker registered (offline still works)', await page.evaluate(async () => Boolean(await navigator.serviceWorker?.getRegistration())).catch(() => false));

// A sale, its bill, the PDF, a drop-down, the calendar, a help page, a label.
const counter = db(`return (await p.counter.findFirst({ where: { clientId: 'dev-shop', active: true }, select: { id: true } })).id;`);
const item = db(`return (await p.item.findFirst({ where: { clientId: 'dev-shop', active: true, soldBy: 'PIECE', pricePaise: { gt: 1000 } }, select: { id: true, pricePaise: true } }));`);
const sale = (await call('owner', 'POST', '/sales', { onceKey: `csp-${Date.now().toString(36)}`, counterId: counter, lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: item.pricePaise }] })).sale;
await page.goto(`${WEB}/bills/${sale.id}`);
await page.getByText(sale.invoiceNo).first().waitFor();
ok('a bill draws, with its QR code (an image made in the page)', await page.locator('.receipt img, .receipt canvas, .receipt svg').first().isVisible().catch(() => false));
const popup = page.waitForEvent('popup', { timeout: 15000 }).catch(() => null);
await page.getByRole('link', { name: /PDF/ }).first().click();
const pdf = await popup;
await pdf?.waitForURL(/^blob:/, { timeout: 15000 }).catch(() => {});
ok('the PDF opens in its own tab', Boolean(pdf) && /^blob:/.test(pdf.url()), pdf?.url() ?? 'no tab');
await pdf?.close();

await page.goto(WEB + '/bills');
await page.getByLabel('Paid by').click();
ok('the drop-down\'s list opens', await page.locator('.select-list').isVisible());
await page.keyboard.press('Escape');
await page.goto(WEB + '/day-close');
await page.getByRole('combobox', { name: 'Day', exact: true }).click();
ok('the calendar opens', await page.locator('.cal').isVisible());
await page.keyboard.press('Escape');
await page.goto(WEB + '/help');
await page.locator('a[href^="/help/"]').first().click();
await page.waitForTimeout(900);
ok('a help page draws its text', (await page.locator('.hp-root').innerText()).length > 200);

// What the policy is for: a script the till did not ship must not run.
const ran = await page.evaluate(async () => {
  window.__x = 0;
  const s = document.createElement('script'); s.textContent = 'window.__x = 1'; document.head.appendChild(s);
  const img = document.createElement('img'); img.setAttribute('onerror', 'window.__x = 2'); img.src = 'data:image/png;base64,AAAA'; document.body.appendChild(img);
  await new Promise(r => setTimeout(r, 400));
  let evalRan = false; try { evalRan = (0, eval)('1 + 1') === 2; } catch {}
  return { x: window.__x, evalRan };
});
eq('an injected inline script, an onerror handler and eval do not run', ran, { x: 0, evalRan: false });
const expected = violations.filter(v => /script-src/.test(v)).length;
// The script and the handler are reported; eval is simply refused (it throws), with no report.
ok('...and the browser reported the script and the handler as blocked', expected >= 2, violations.join(' | '));
const unexpected = violations.filter(v => !/script-src/.test(v));
ok('no screen or flow of the till\'s own broke the policy', unexpected.length === 0 && consoleErrors.filter(e => !/script|eval/i.test(e)).length === 0, [...unexpected, ...consoleErrors.filter(e => !/script|eval/i.test(e))].slice(0, 6).join(' | '));

// Another site trying to frame the till.
const other = await context.newPage();
await other.setContent(`<iframe id="f" src="${WEB}/" style="width:600px;height:400px"></iframe>`);
await other.waitForTimeout(1500);
const framed = await other.frames().find(f => f !== other.mainFrame())?.evaluate(() => document.getElementById('root')?.children.length ?? 0).catch(() => 0);
eq('another site cannot put the till in a frame', framed ?? 0, 0);

await browser.close();
finish();
