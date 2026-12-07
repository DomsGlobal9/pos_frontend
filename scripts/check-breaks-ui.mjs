/**
 * check-breaks-ui -- every screen at every device size, looking for breakage (7 Dec, owner: "all device
 * responsiveness, nothing should break"). Phones get the gate (PhoneGate.jsx); tablets, laptops and desktops
 * must show every screen with nothing scrolling sideways, nothing past the edge, no text cut off, nothing too
 * small to tap. It checks geometry only: look at the screenshots too.
 *
 *     (backend on 4007, frontend on 5175)  node scripts/check-breaks-ui.mjs <folder> [sizes like 1366x768,768x1024] [only screens a,b]
 *
 * A line per screen and size; "BREAK" lines list what is wrong, with a screenshot of each in <folder>.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, db } from './lib/pos.mjs';
const out = process.argv[2];
const SIZES = (process.argv[3] ?? '1920x1080,1366x768,1280x800,1180x820,1024x768,820x1180,768x1024').split(',').map(s => s.split('x').map(Number));
const only = process.argv[4] ? process.argv[4].split(',') : null;
const one = (q) => db(q);
const cust = one(`return p.customer.findFirst({ where: { clientId: 'dev-shop', name: { not: null } }, orderBy: { createdAt: 'asc' }, select: { id: true } })`);
const exch = one(`return p.return.findFirst({ where: { clientId: 'dev-shop', exchangeSaleId: { not: null } }, orderBy: { createdAt: 'desc' }, select: { id: true, originalSaleId: true, exchangeSaleId: true } })`);
const kept = one(`return p.sale.findFirst({ where: { clientId: 'dev-shop', kind: 'KEPT', fulfilment: 'WAITING' }, orderBy: { createdAt: 'desc' }, select: { id: true } })`);
const open = one(`return p.sale.findFirst({ where: { clientId: 'dev-shop', kind: 'COMPLETE', returns: { none: {} } }, orderBy: { createdAt: 'desc' }, select: { id: true } })`);
const ROUTES = [
  ['home', '/'], ['sell', '/sell'], ['orders', '/orders'], ['order', `/orders/${kept.id}`], ['customers', '/customers'],
  ['customer', `/customers/${cust.id}`], ['activity', '/activity'], ['more', '/more'], ['bills', '/bills'], ['bill', `/bills/${exch.exchangeSaleId}`],
  ['return', `/bills/${open.id}/return`], ['exchange', `/bills/${open.id}/exchange`], ['credit-note', `/returns/${exch.id}`],
  ['shift', '/shift'], ['day-close', '/day-close'], ['inventory-link', '/inventory-link'], ['reports', '/reports'], ['settings', '/settings'],
  ['devices', '/devices'], ['sync', '/sync'], ['connections', '/connections'], ['staff', '/staff'], ['items', '/items'], ['labels', '/labels'],
  ['payment-checks', '/payment-checks'], ['help', '/help']
];

const inspect = () => {
  const W = innerWidth;
  const sel = (e) => (e.id ? `#${e.id}` : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '') || e.tagName.toLowerCase();
  const path = (e) => { const p = []; for (let x = e; x && p.length < 3 && x !== document.body; x = x.parentElement) p.unshift(sel(x)); return p.join(' > '); };
  const visible = (e) => { const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0 && cs.opacity !== '0'; };
  // Inside something meant to scroll sideways (a chip strip, a wide table's own scroller): not a break.
  const inScroller = (e) => { for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) { const o = getComputedStyle(x).overflowX; if (o === 'auto' || o === 'scroll') return true; } return false; };
  const problems = [];
  if (document.documentElement.scrollWidth > W + 1) problems.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${W})`);
  const all = [...document.querySelectorAll('body *')].filter(e => !['SCRIPT', 'STYLE', 'svg', 'path'].includes(e.tagName));
  let past = 0, clipped = 0, tiny = 0;
  for (const e of all) {
    if (!visible(e)) continue;
    const r = e.getBoundingClientRect();
    if ((r.right > W + 1 || r.left < -1) && !inScroller(e) && getComputedStyle(e).position !== 'fixed' && past < 3) { past++; problems.push(`past the edge: ${path(e)} [${Math.round(r.left)}..${Math.round(r.right)}]`); }
    const cs = getComputedStyle(e);
    const leaf = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (leaf && (cs.overflowX === 'hidden' || cs.overflow === 'hidden') && cs.textOverflow !== 'ellipsis' && e.scrollWidth > e.clientWidth + 2 && clipped < 3) {
      clipped++; problems.push(`text cut off: ${path(e)} "${e.textContent.trim().slice(0, 30)}"`);
    }
    if ((e.tagName === 'BUTTON' || (e.tagName === 'A' && e.className.includes?.('btn'))) && r.height < 30 && W >= 768 && tiny < 3 && !e.closest('.cal')) {
      tiny++; problems.push(`too small to tap: ${path(e)} "${e.textContent.trim().slice(0, 20)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
  }
  return problems;
};

const browser = await chromium.launch({ channel: 'chrome' });
let breaks = 0;
for (const [w, h] of SIZES) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, ...(w < 768 ? { hasTouch: true, isMobile: true } : {}) });
  const page = await context.newPage();
  await signIn(page, 'owner', '/');
  for (const [name, route] of ROUTES) {
    if (only && !only.includes(name)) continue;
    await page.goto(`${WEB}${route}`, { waitUntil: 'networkidle' }).catch(() => {});
    await page.waitForTimeout(500);
    // Look at the screen and at its far end: a break below the fold is still a break.
    let problems = await page.evaluate(inspect);
    await page.evaluate(() => { for (const el of document.querySelectorAll('*')) if (el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY)) el.scrollTop = el.scrollHeight; window.scrollTo(0, document.body.scrollHeight); });
    await page.waitForTimeout(150);
    problems = [...new Set([...problems, ...await page.evaluate(inspect)])];
    const tag = `${name}@${w}x${h}`;
    if (problems.length) { breaks++; console.log(`BREAK ${tag}\n  - ${problems.join('\n  - ')}`); await page.screenshot({ path: `${out}/BREAK-${tag}.png` }); }
    else console.log(`ok    ${tag}`);
  }
  await context.close();
}
await browser.close();
console.log(`\n${breaks} screen/size combinations with a break`);
