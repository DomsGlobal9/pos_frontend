/**
 * check-help -- the till's guide holds together: every page in sections.js exists and has a title and
 * summary, every /help link points at a real page (and #part at a real heading), and every till screen's
 * "?" opens a page about it. Inventory's rule, kept here: 0 broken.
 *
 *     node scripts/check-help.mjs
 */
import fs from 'fs';
import path from 'path';
import { ok, finish } from './lib/pos.mjs';

const root = 'src/help';
const { SECTIONS } = await import(`file:///${path.resolve(root, 'sections.js').replace(/\\/g, '/')}`);
const slug = (t) => String(t).toLowerCase().replace(/<[^>]+>/g, '').replace(/&[a-z]+;/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

const pages = {};
for (const s of SECTIONS) for (const p of s.pages) {
  const file = path.join(root, 'content', s.id, `${p}.md`);
  if (!fs.existsSync(file)) { ok(`${s.id}/${p}.md exists`, false); continue; }
  const raw = fs.readFileSync(file, 'utf8');
  const fm = Object.fromEntries((raw.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '').split(/\r?\n/).map(l => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]));
  const body = raw.replace(/^---[\s\S]*?---/, '');
  const ids = new Set([...body.matchAll(/^##+ (?:\d+\. )?(.+)$/gm)].map(m => slug(m[1])));
  pages[`/help/${s.id}/${p}`] = { fm, body, ids, file };
}
console.log(`\ncheck-help: ${Object.keys(pages).length} pages\n`);

let broken = [];
for (const [where, pg] of Object.entries(pages)) {
  if (!pg.fm.title || !pg.fm.summary) broken.push(`${where}: no title or summary`);
  if (/ -- /.test(pg.body + pg.fm.summary)) broken.push(`${where}: a "--" where a dash belongs`);
  // Every picture a page shows is there (a missing one is a broken page).
  for (const m of pg.body.matchAll(/!\[[^\]]*\]\(([^)\s]+\.webp)/g)) {
    const [, section, slugName] = where.split('/').slice(1);
    if (!fs.existsSync(path.join(root, 'images', section, slugName, m[1]))) broken.push(`${where}: picture ${m[1]} -- not in images/${section}/${slugName}`);
  }
  for (const m of pg.body.matchAll(/\]\((\/help\/[^)#\s]+)(?:#([^)\s]+))?\)/g)) {
    const target = pages[m[1]];
    if (!target) broken.push(`${where}: link to ${m[1]} -- no such page`);
    else if (m[2] && !target.ids.has(m[2])) broken.push(`${where}: link to ${m[1]}#${m[2]} -- no such part`);
  }
}
ok('every page has a title and summary, and every link and #part resolves -- 0 broken', broken.length === 0, broken.join('\n          '));

// Every screen of the till opens a page with its "?" (the longest `app:` that matches, as library.js does).
const apps = Object.entries(pages).filter(([, p]) => p.fm.app).map(([where, p]) => ({ where, app: p.fm.app }));
const forRoute = (pathname) => {
  let best = null;
  for (const a of apps) {
    const pattern = new RegExp('^' + a.app.split('?')[0].replace(/:[^/]+/g, '[^/]+').replace(/\//g, '\\/') + '(\\/|$)');
    if (pattern.test(pathname) && (!best || a.app.length > best.app.length)) best = a;
  }
  return best?.where ?? null;
};
const SCREENS = {
  '/': '/help/start/find-your-way', '/sell': '/help/selling/make-a-bill', '/orders': '/help/orders/kept-orders',
  '/orders/abc': '/help/orders/collect-what-is-owed', '/customers': '/help/selling/customers', '/customers/abc': '/help/selling/customers',
  '/bills': '/help/gst/bills-and-reprints', '/bills/abc': '/help/gst/bills-and-reprints', '/bills/abc/return': '/help/returns/return',
  '/bills/abc/exchange': '/help/returns/exchange', '/payment-checks': '/help/payments/payments-to-check', '/shift': '/help/day/shift-and-drawer',
  '/day-close': '/help/day/close-the-day', '/reports': '/help/reports/reports', '/connections': '/help/reports/accountant-export',
  '/staff': '/help/setup/staff-and-pins', '/settings': '/help/setup/settings', '/devices': '/help/setup/devices', '/items': '/help/setup/items-and-stock',
  '/sync': '/help/behind/when-the-internet-drops', '/inventory-link': '/help/behind/inventory-link'
};
const wrong = Object.entries(SCREENS).filter(([screen, want]) => forRoute(screen) !== want).map(([s, w]) => `${s} opens ${forRoute(s)}, not ${w}`);
ok('the "?" on every till screen opens the page about that screen', wrong.length === 0, wrong.join('\n          '));
finish();
