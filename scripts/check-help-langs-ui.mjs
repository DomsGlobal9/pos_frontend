/**
 * check-help-langs-ui (16 Dec, owner: "all how it works also should be in all langs" + "creative animation while
 * changing from lang to lang") -- the Help Center's language row: five languages, one bead gliding to the one
 * picked, the page writing itself in (a fade with reduced motion), the choice kept (scaleezy_help_lang, the same key
 * as Inventory) and followed by other tabs, English with a note where a page is not translated, and nothing spilling
 * sideways on a phone or tablet. Back and forth quickly ends on the last one picked.
 *
 *     node scripts/check-help-langs-ui.mjs        (vite on 5175)
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, ok, eq, finish } from './lib/pos.mjs';

console.log('\ncheck-help-langs-ui\n');
const PAGE = '/help/start/cashier';
const TITLES = { en: 'Your day as a cashier', hi: 'कैशियर के रूप में आपका दिन', te: 'క్యాషియర్‌గా మీ రోజు', ta: 'காசாளராக உங்கள் நாள்', kn: 'ಕ್ಯಾಷಿಯರ್ ಆಗಿ ನಿಮ್ಮ ದಿನ' };
const NAMES = { en: 'English', hi: 'हिन्दी', te: 'తెలుగు', ta: 'தமிழ்', kn: 'ಕನ್ನಡ' };

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const page = await ctx.newPage();
const title = () => page.locator('h1.hp-title').innerText();
const pick = async (code) => { await page.locator(`.hp-langs [data-lang="${code}"]`).click(); await page.waitForTimeout(450); };
const beadX = () => page.locator('.hp-bead').evaluate(el => new DOMMatrix(getComputedStyle(el).transform).m41);

try {
  await page.goto(`${WEB}${PAGE}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.removeItem('scaleezy_help_lang'));
  await page.reload({ waitUntil: 'networkidle' });
  const buttons = await page.locator('.hp-langs [data-lang]').allInnerTexts();
  eq('five languages, each in its own script', buttons, Object.values(NAMES));
  ok('opens in English, with no write-in on opening', (await title()) === TITLES.en && (await page.locator('.hp-ink').count()) === 0);

  const x0 = await beadX();
  await page.locator('.hp-langs [data-lang="te"]').click();
  await page.waitForTimeout(60);
  ok('the bead glides (300 ms), not jumps', await page.locator('.hp-bead.glide').count() === 1
    && (await page.locator('.hp-bead').evaluate(el => getComputedStyle(el).transitionDuration)).includes('0.3s'));
  ok('...and the words write themselves in', await page.locator('.hp-ink').count() === 1
    && (await page.locator('.hp-ink h1').evaluate(el => getComputedStyle(el).animationName)) === 'hp-ink');
  await page.waitForTimeout(500);
  ok('Telugu: the page is in Telugu', (await title()) === TITLES.te);
  ok('...list bullets still show after the change (the write-in leaves 24px left of each line)',
    (await page.locator('.hp-ink .hp-body li').first().evaluate(el => getComputedStyle(el).clipPath)).replace(/0%/g, '0px') === 'inset(0px 0px 0px -24px)');
  ok('...the bead is on Telugu', (await beadX()) > x0);
  ok('...screen names stay English', (await page.locator('.hp-body').innerText()).includes('Take payment'));
  eq('the choice is kept, in the key Inventory uses', await page.evaluate(() => localStorage.getItem('scaleezy_help_lang')), 'te');

  for (const code of ['hi', 'ta', 'kn']) { await pick(code); ok(`${NAMES[code]}: the page is in it`, (await title()) === TITLES[code]); }

  // Back and forth quickly: it ends on the last one picked.
  for (const code of ['en', 'hi', 'te', 'kn', 'ta', 'hi']) await page.locator(`.hp-langs [data-lang="${code}"]`).click();
  await page.waitForTimeout(600);
  ok('clicked quickly back and forth: ends on the last picked', (await title()) === TITLES.hi
    && (await page.locator('.hp-langs [aria-checked="true"]').getAttribute('data-lang')) === 'hi');

  await page.reload({ waitUntil: 'networkidle' });
  ok('a reload keeps Hindi', (await title()) === TITLES.hi);

  // Another tab follows.
  const other = await ctx.newPage();
  await other.goto(`${WEB}${PAGE}`, { waitUntil: 'networkidle' });
  await pick('kn');
  await other.waitForTimeout(800);
  ok('another open tab follows the change', (await other.locator('h1.hp-title').innerText()) === TITLES.kn);
  await other.close();

  // Every page is translated now (16 Dec): a page reached by its address is in the language chosen, with no note.
  await page.goto(`${WEB}/help/reports/sales-by-salesperson`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  ok('another page is in the chosen language too, with no "not translated" note', !/Sales by salesperson/.test(await title()) && (await page.locator('.hp-untranslated').count()) === 0, await title());

  // Phone and tablet: the row scrolls inside itself, the page never sideways.
  await page.goto(`${WEB}${PAGE}`, { waitUntil: 'networkidle' });
  for (const [w, h, name] of [[390, 844, 'phone'], [768, 1024, 'tablet']]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(250);
    ok(`on a ${name}: nothing spills sideways`, !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
    await pick('te'); await pick('kn');
    ok(`on a ${name}: switching works`, (await title()) === TITLES.kn);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: process.env.SHOT ?? 'help-langs-phone.png' }).catch(() => {});

  // Reduced motion: no glide, a short fade only.
  const calm = await browser.newContext({ viewport: { width: 1366, height: 900 }, reducedMotion: 'reduce' });
  const cp = await calm.newPage();
  await cp.goto(`${WEB}${PAGE}`, { waitUntil: 'networkidle' });
  await cp.locator('.hp-langs [data-lang="ta"]').click();
  await cp.waitForTimeout(40);
  ok('reduced motion: no glide', (await cp.locator('.hp-bead').evaluate(el => getComputedStyle(el).transitionDuration)) === '0s');
  ok('reduced motion: a fade, not the write-in', (await cp.locator('.hp-ink h1').evaluate(el => getComputedStyle(el).animationName)) === 'hp-fade');
  await calm.close();
} catch (e) {
  ok('the check ran to the end', false, String(e?.message ?? e).slice(0, 300));
} finally {
  await browser.close();
}
finish();
