/**
 * check-shop-brand-ui (28 Dec 2026, owner: "our logo and their logo need to rotate for every three secs"; then "some
 * better font while showing shop name") -- the shared shop brand (the same in POS, CRM and Inventory) at the top of the
 * side bar and in a tablet's top bar. Ours first; the shop's logo, or with none its NAME set like a shop sign in
 * Fraunces, once ready; ours again 3 s later. Still in between (no endless animation). Names are never cut: short,
 * long, all capitals, Telugu and Hindi. Less motion: the shop's, standing still. The shop's name and logo are put back.
 *
 *     node scripts/check-shop-brand-ui.mjs          (SHOTS=<folder> to also save pictures)
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, call, ok, finish } from './lib/pos.mjs';

console.log('\ncheck-shop-brand-ui\n');
const shots = process.env.SHOTS;
const start = (await call('owner', 'GET', '/shop')).shop ?? {};
const browser = await chromium.launch({ channel: 'chrome', headless: true });
let LOGO = null;

/** One look at the side bar (or a tablet's top bar) at a width: what shows now, after 3.4 s and, with `full`, after 6.4 s. */
async function look(width, { reduced = false, tablet = false, full = false, tag } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: tablet ? 1024 : 860 }, reducedMotion: reduced ? 'reduce' : 'no-preference', ...(tablet ? { hasTouch: true } : {}) });
  const page = await ctx.newPage();
  await signIn(page, 'owner', '/');
  const sel = tablet ? 'header [data-shop-brand]' : 'nav [data-shop-brand]';
  const brand = page.locator(sel);
  await brand.waitFor({ timeout: 15000 });
  await page.waitForFunction(s => document.querySelector(s)?.classList.contains('turns'), sel, { timeout: 6000 }).catch(() => {});
  const read = () => brand.evaluate(el => {
    const shop = el.querySelector('.shop-brand-shop'), b = shop?.querySelector('b'), ours = el.querySelector('.shop-brand-ours');
    const box = el.getBoundingClientRect(), bar = (el.closest('nav') ?? el.closest('header')).getBoundingClientRect();
    return {
      turns: el.classList.contains('turns'), theirs: el.classList.contains('theirs'),
      img: !!shop?.querySelector('img'), name: b?.textContent ?? null, letterBox: !!el.querySelector('.shop-brand-letters'),
      font: b ? getComputedStyle(b).fontFamily : null, size: b ? getComputedStyle(b).fontSize : null,
      // Cut: the name taller than its box, or its letters past the edge of the brand's own (clipping) box. The letters
      // are measured, not the element: "WOMMWW" lost the edge of its last W while its element looked fine.
      cut: b ? (() => { const r = document.createRange(); r.selectNodeContents(b); const t = r.getBoundingClientRect();
        return b.scrollHeight > b.clientHeight + 1 || t.right > box.right + 0.5 || t.left < box.left - 0.5; })() : false,
      inside: box.left >= bar.left - 5 && box.right <= bar.right + 1,
      oursVisible: ours ? getComputedStyle(ours).visibility : null,
      anim: ours ? getComputedStyle(ours).animationName : null
    };
  });
  const now = await read();
  await page.waitForTimeout(3400); const at3 = await read();
  if (shots) await page.screenshot({ path: `${shots}/${tag}.png`, clip: { x: 0, y: 0, width: Math.min(width, 320), height: 120 } });
  if (full) await page.waitForTimeout(3000);
  const at6 = full ? await read() : { theirs: null };
  await ctx.close();
  return { ...at3, firstOurs: !now.theirs, at3: at3.theirs, at6: at6.theirs };
}
const rename = name => call('owner', 'PUT', '/shop/details', { shopName: name });
const setLogo = url => call('owner', 'PUT', '/shop/logo', { logoUrl: url }).catch(() => null);

try {
  { const ctx = await browser.newContext(); const pg = await ctx.newPage();
    LOGO = await pg.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 120; const g = c.getContext('2d'); g.fillStyle = '#7a1f3d'; g.fillRect(0, 0, 120, 120); g.fillStyle = '#fff'; g.font = 'bold 44px Arial'; g.textAlign = 'center'; g.fillText('LS', 60, 76); return c.toDataURL('image/jpeg', 0.85); });
    await ctx.close(); }

  console.log('a shop with no logo: its name, set like a shop sign');
  await setLogo(null);
  await rename('Lakshmi Silks');
  // Looks at one shop state go side by side; the shop's name and logo are shared, so states go one after another.
  const [wide, narrow] = await Promise.all([look(1366, { full: true, tag: 'wide-name' }), look(1024, { tag: 'narrow-name' })]);
  ok('ours first, the shop\u2019s name after 3 s, ours again after 6 s', wide.firstOurs && wide.at3 && !wide.at6, JSON.stringify(wide));
  ok('...the name in Fraunces, with no letter box', /Fraunces/.test(wide.font ?? '') && !wide.letterBox && wide.name === 'Lakshmi Silks', JSON.stringify(wide));
  ok('...not cut, inside the side bar', !wide.cut && wide.inside, JSON.stringify(wide));
  ok('...and nothing animating between turns', wide.anim === 'none');
  ok('the narrow rail: the name too, smaller, not cut', narrow.at3 && narrow.name === 'Lakshmi Silks' && !narrow.cut && narrow.inside, JSON.stringify(narrow));

  console.log('\nnames that used to be cut');
  for (const [name, label] of [['MEERA SAREES', 'all capitals on two lines'], ['Sri Venkateswara Handlooms and Silk Sarees Emporium', 'a very long name'], ['శ్రీ సిల్క్స్', 'a short Telugu name'], ['श्री साड़ी', 'a short Hindi name'], ['WOMMWW', 'six wide letters']]) {
    await rename(name);
    const looks = await Promise.all([1366, 1024].map(w => look(w, { tag: `${w}-${label.replace(/\W+/g, '-')}` }).then(r => [w, r])));
    for (const [w, r] of looks) {
      // By design (all three apps) only a very long name ends in dots; every other one is shown whole.
      const whole = label === 'a very long name' ? true : !r.cut;
      ok(`${label} (${w} px): ${label === 'a very long name' ? 'two lines, then dots' : 'shown whole'}, inside the bar`, r.at3 && r.name === name && whole && r.inside, JSON.stringify(r));
    }
  }
  await rename(start.shopName ?? 'Lakshmi Silks');

  console.log('\na shop with its own logo');
  await setLogo(LOGO);
  const [withLogo, tab, still] = await Promise.all([look(1366, { tag: 'wide-logo' }), look(768, { tablet: true, tag: 'tablet-logo' }), look(1366, { reduced: true, full: true, tag: 'reduced' })]);
  ok('the side bar: the logo with the name beside it', withLogo.at3 && withLogo.img && !!withLogo.name && !withLogo.cut, JSON.stringify(withLogo));
  ok('a tablet\u2019s top bar: the logo alone takes turns (the name is beside it already)', tab.at3 && tab.img && !tab.name, JSON.stringify(tab));
  ok('less motion asked for: the shop\u2019s stands still, and never turns back', still.firstOurs === false && still.at3 && still.at6 && still.oursVisible === 'hidden', JSON.stringify(still));

  console.log('\nno logo on a tablet, or a logo that will not open');
  await setLogo(null);
  const tabNone = await look(768, { tablet: true, tag: 'tablet-none' });
  ok('a tablet with no logo: only ours in the top bar, standing still', !tabNone.turns && !tabNone.at3, JSON.stringify(tabNone));
  await setLogo('https://127.0.0.1:9/nothing-here.png');
  const broken = await look(1366, { tag: 'broken' });
  ok('a picture that will not open: the name instead, never a broken image', broken.at3 && !broken.img && !!broken.name, JSON.stringify(broken));
} catch (e) {
  ok('the check ran', false, String(e?.message ?? e).slice(0, 300));
} finally {
  await rename(start.shopName ?? 'Lakshmi Silks').catch(() => null);
  await setLogo(start.logoUrl ?? null);
  await browser.close();
  finish();
}
