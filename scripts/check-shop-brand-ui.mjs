/**
 * check-shop-brand-ui (28 Dec 2026, owner: "our logo and their logo need to rotate for every three secs"; then "some
 * better font while showing shop name") -- the shared shop brand (the same in POS, CRM and Inventory) at the top of the
 * side bar and in a tablet's top bar. Ours first; then the shop's logo, or with none its NAME set like a shop sign in
 * Fraunces; ours again 3 s later, with nothing running in between. No part of a letter is ever cut, in any script.
 * Less motion: the shop's, standing still.
 *
 * Each page is handed its own shop name and logo (the /shop answer is changed on its way in), so the looks go side by
 * side and the test shop itself is never renamed.
 *
 *     node scripts/check-shop-brand-ui.mjs          (SHOTS=<folder> to also save pictures)
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, call, ok, finish } from './lib/pos.mjs';

console.log('\ncheck-shop-brand-ui\n');
const shots = process.env.SHOTS;
await call('owner', 'GET', '/shop');   // signs in once; the pages below share it (six at the same instant trip the sign-in guard)
const browser = await chromium.launch({ channel: 'chrome', headless: true });

/** A till at a width, with this shop name and logo. */
async function till(width, { name = 'Lakshmi Silks', logo = null, reduced = false } = {}) {
  const tablet = width < 1024;
  const ctx = await browser.newContext({ viewport: { width, height: tablet ? 1024 : 860 }, reducedMotion: reduced ? 'reduce' : 'no-preference', hasTouch: tablet });
  const page = await ctx.newPage();
  await page.route(u => u.pathname.endsWith('/api/v1/shop'), async route => {
    const res = await route.fetch(); const json = await res.json();
    if (json?.data?.shop) Object.assign(json.data.shop, { shopName: name, logoUrl: logo });
    await route.fulfill({ response: res, json });
  });
  await signIn(page, 'owner', '/');
  const brand = page.locator(tablet ? 'header [data-shop-brand]' : 'nav [data-shop-brand]');
  await brand.waitFor({ timeout: 15000 });
  const read = () => brand.evaluate(el => {
    const shop = el.querySelector('.shop-brand-shop'), b = shop?.querySelector('b'), ours = el.querySelector('.shop-brand-ours');
    const box = el.getBoundingClientRect(), bar = (el.closest('nav') ?? el.closest('header')).getBoundingClientRect();
    return {
      turns: el.classList.contains('turns'), theirs: el.classList.contains('theirs'), img: !!shop?.querySelector('img'),
      kind: shop?.className ?? null, name: b?.textContent ?? null, font: b ? getComputedStyle(b).fontFamily : null, size: b ? getComputedStyle(b).fontSize : null,
      inside: box.left >= bar.left - 5 && box.right <= bar.right + 1, ours: getComputedStyle(ours).visibility,
      moving: el.getAnimations({ subtree: true }).length
    };
  });
  return { page, brand, read, close: () => ctx.close() };
}

/** What shows at first, after 3 s and after 6 s, counted from the moment it starts to turn. */
async function turning(width, options) {
  const t = await till(width, options);
  await t.page.waitForFunction(() => document.querySelector('nav [data-shop-brand].turns, header [data-shop-brand].turns'), null, { timeout: 8000 }).catch(() => {});
  const first = await t.read(); await t.page.waitForTimeout(3700);
  const second = await t.read(); await t.page.waitForTimeout(3000);
  const third = await t.read(); await t.close();
  return { first, second, third };
}

/** The same picture with and without clipping: any part of a letter that is cut makes the two differ. */
async function whole(width, name) {
  const t = await till(width, { name, reduced: true });
  await t.page.waitForFunction(n => document.querySelector('nav [data-shop-brand].theirs .shop-brand-shop b')?.textContent === n, name, { timeout: 15000 });
  await t.page.evaluate(() => document.fonts.ready); await t.page.waitForTimeout(250);
  const r = await t.brand.boundingBox();
  const clip = { x: Math.max(0, r.x - 10), y: Math.max(0, r.y - 12), width: r.width + 20, height: r.height + 24 };
  const as = await t.page.screenshot({ clip });
  if (shots) await t.page.screenshot({ path: `${shots}/${width}-${[...name].map(c => c.codePointAt(0).toString(36)).join('').slice(0, 24)}.png`, clip: { x: 0, y: 0, width: 230, height: 90 } });
  await t.page.addStyleTag({ content: '[data-shop-brand], [data-shop-brand] * { overflow: visible !important; }' });
  const free = await t.page.screenshot({ clip });
  const f = await t.read(); await t.close();
  return { same: as.equals(free), f };
}

/** A few at a time, so the computer is not swamped and the 3-second turns stay true. */
async function some(jobs, atOnce = 4) {
  const out = []; let next = 0;
  await Promise.all(Array.from({ length: atOnce }, async () => { while (next < jobs.length) { const i = next++; out[i] = await jobs[i](); } }));
  return out;
}
const J = JSON.stringify;

try {
  const pg = await (await browser.newContext()).newPage();
  const [SQUARE, WIDE] = await pg.evaluate(() => [[120, 120], [360, 120]].map(([w, h]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#7a1f3d'; g.fillRect(0, 0, w, h); return c.toDataURL('image/jpeg', 0.85); }));
  await pg.context().close();

  const [name, narrow, square, wide, tablet, tabletNone, still, broken, long, narrowSquare, narrowLong, narrowOne] = await some([
    () => turning(1366, {}), () => turning(1024, {}), () => turning(1366, { logo: SQUARE }), () => turning(1366, { logo: WIDE }),
    () => turning(768, { logo: SQUARE }), () => turning(768, {}), () => turning(1366, { logo: SQUARE, reduced: true }),
    () => turning(1366, { logo: 'https://127.0.0.1:9/nothing-here.png' }), () => turning(1366, { name: 'Sri Venkateswara Handlooms and Silk Sarees Emporium' }),
    () => turning(1024, { logo: SQUARE }), () => turning(1024, { name: 'Sri Venkateswara Handlooms and Silk Sarees Emporium' }), () => turning(1024, { name: 'WOMMWW' })
  ], 6);
  const swaps = x => !x.first.theirs && x.second.theirs && !x.third.theirs;
  ok('no logo: ours first, the shop\u2019s name after 3 s, ours again after 6 s', swaps(name) && name.second.name === 'Lakshmi Silks', J(name));
  ok('...in Fraunces, inside the side bar', /^Fraunces/.test(name.second.font ?? '') && name.second.inside, J(name.second));
  ok('...with nothing running between two turns', name.first.moving === 0 && name.second.moving === 0 && name.third.moving === 0, J(name));
  ok('the narrow rail does the same', swaps(narrow) && narrow.second.name === 'Lakshmi Silks' && narrow.second.inside, J(narrow.second));
  ok('a square logo: with the name beside it', swaps(square) && square.second.img && square.second.name === 'Lakshmi Silks' && square.second.inside, J(square.second));
  ok('a wide logo: alone', swaps(wide) && wide.second.img && wide.second.name === null && wide.second.inside, J(wide.second));
  ok('a tablet\u2019s top bar: the logo alone (the name is beside it already)', swaps(tablet) && tablet.second.img && tablet.second.name === null, J(tablet.second));
  ok('a tablet with no logo: only ours, standing still', [tabletNone.first, tabletNone.second, tabletNone.third].every(s => !s.turns && !s.theirs), J(tabletNone));
  ok('less motion asked for: the shop\u2019s stands still, and never turns back', [still.first, still.second, still.third].every(s => s.theirs && s.ours === 'hidden'), J(still));
  ok('a logo that will not open: the name instead, never a broken picture', swaps(broken) && !broken.second.img && broken.second.name === 'Lakshmi Silks', J(broken.second));
  ok('a very long name: two lines, then dots, inside the side bar', swaps(long) && long.second.inside, J(long.second));

  ok('the narrow rail, a square logo: alone, no room for the name', swaps(narrowSquare) && narrowSquare.second.img && narrowSquare.second.name === null && narrowSquare.second.inside, J(narrowSquare.second));
  const oursOnly = x => [x.first, x.second, x.third].every(s => !s.turns && !s.theirs && s.ours === 'visible');
  ok('the narrow rail, a name that cannot fit whole: only ours, never "Laksh / mi..."', oursOnly(narrowLong) && oursOnly(narrowOne), J([narrowLong, narrowOne]));

  console.log('\nno part of a letter is cut');
  const NAMES = [['MEERA SAREES', 'all capitals'], ['WOMMWW', 'six wide letters'], ['SPHL', 'four letters'], ['Lakshmi Silks', 'two words'],
    ['శ్రీ సిల్క్స్', 'Telugu, short'], ['శ్రీ లక్ష్మీ సిల్క్స్', 'Telugu, three words'], ['श्री साड़ी', 'Hindi'], ['ಶ್ರೀ ರೇಷ್ಮೆ ಸೀರೆಗಳು', 'Kannada'], ['ஸ்ரீ பட்டு', 'Tamil']];
  // WOMMWW has no place in the narrow rail (above).
  const cases = NAMES.flatMap(([n, label]) => [1366, 1024].map(w => ({ n, label, w }))).filter(c => !(c.w === 1024 && c.n === 'WOMMWW'));
  const got = await some(cases.map(c => () => whole(c.w, c.n)), 6);
  got.forEach((g, i) => ok(`${cases[i].label} (${cases[i].w} px)`, g.same && g.f.inside, J(g.f)));
} catch (e) {
  ok('the check ran', false, String(e?.message ?? e).slice(0, 300));
} finally {
  await browser.close();
  finish();
}
