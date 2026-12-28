/**
 * check-till-hints-ui (16 Dec, owner: "translate the till hints too") -- the till's short explanations follow the
 * Help Center's language; headings and buttons stay English; English by default; every hint has all four languages.
 *
 *     node scripts/check-till-hints-ui.mjs        (vite on 5175, API on 4007)
 */
import fs from 'fs';
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, ok, finish } from './lib/pos.mjs';

console.log('\ncheck-till-hints-ui\n');
const src = 'D:/villy/pos/frontend/src/';
const maps = {};
for (const l of ['hi', 'te', 'ta', 'kn']) maps[l] = (await import(`file:///${src}lib/hints/${l}.js`)).default;

// Every literal hint on these screens has a sentence in every language.
const literals = [];
for (const [file, re] of [['components/TillMore.jsx', /hint="([^"]+)"/g], ['pages/Connections.jsx', /hint="([^"]+)"/g],
  ['pages/Items.jsx', /hint="([^"]+)"/g], ['pages/More.jsx', /hint: '([^']+)'/g]]) {
  for (const m of fs.readFileSync(src + file, 'utf8').matchAll(re)) literals.push(m[1]);
}
for (const l of Object.keys(maps)) {
  const missing = literals.filter(t => !maps[l][t]);
  ok(`${l}: all ${literals.length} hints translated`, literals.length > 25 && missing.length === 0, missing.join(' | '));
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const say = (lang) => page.evaluate((l) => { localStorage.setItem('scaleezy_help_lang', l); window.dispatchEvent(new CustomEvent('scaleezy:help-lang', { detail: l })); }, lang);
const body = () => page.locator('body').innerText();
const EN = 'Find a sale, open it, print it again';
try {
  await signIn(page, 'owner', '/more');
  await say('en');
  await page.getByText(EN).waitFor({ timeout: 10_000 });
  ok('English by default', true);
  for (const l of ['hi', 'te', 'ta', 'kn']) {
    await say(l);
    await page.getByText(maps[l][EN]).waitFor({ timeout: 5000 }).catch(() => {});
    const t = await body();
    ok(`${l}: More's hints change at once`, t.includes(maps[l][EN]) && !t.includes(EN));
    ok(`${l}: the names stay English`, t.includes('Payments to check') && t.includes('Reports'));
  }
  // The buttons on More itself (16 Dec).
  const btn = (l) => page.locator(`.lang-row [data-lang="${l}"]`);
  ok('More has the five language buttons', (await page.locator('.lang-row [data-lang]').count()) === 5);
  await btn('te').click(); await page.getByText(maps.te[EN]).waitFor({ timeout: 5000 }).catch(() => {});
  ok('pressing తెలుగు changes the hints', (await body()).includes(maps.te[EN]) && (await btn('te').getAttribute('aria-checked')) === 'true');
  ok('...with the gliding bead and the write-in', (await page.locator('.lang-bead.glide').count()) === 1 && (await page.locator('.more-tiles .hint-ink').count()) > 0);
  ok('...and the sign-out explanation too', (await body()).includes(maps.te['The till stays open; the next person picks their name and enters their PIN.']));
  await page.reload({ waitUntil: 'networkidle' });
  ok('a reload keeps it, and the Help Center shares it', (await btn('te').getAttribute('aria-checked')) === 'true' && (await page.evaluate(() => localStorage.getItem('scaleezy_help_lang'))) === 'te');
  for (const [w, h, name] of [[390, 844, 'phone'], [768, 1024, 'tablet']]) {
    await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(250);
    ok(`More on a ${name}: nothing spills sideways`, !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
  }
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.setViewportSize({ width: 1366, height: 900 });
  await btn('kn').click();
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  await page.getByLabel('Find an item').fill('COT-011'); await page.getByLabel('Find an item').press('Enter');
  await page.getByRole('button', { name: 'Remove Cotton saree' }).first().waitFor({ timeout: 10_000 });
  await page.getByRole('button', { name: 'More', exact: true }).click();
  const menu = page.getByRole('dialog', { name: 'More actions' });
  await menu.getByText(maps.kn['Put it aside and bill the next customer.']).waitFor({ timeout: 5000 }).catch(() => {});
  ok('the More menu at the till too, after a reload', (await menu.innerText()).includes(maps.kn['Put it aside and bill the next customer.']) && (await menu.innerText()).includes('Park this bill'));
  for (const [w, h, name] of [[390, 844, 'phone'], [768, 1024, 'tablet']]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(250);
    ok(`on a ${name}: nothing spills sideways`, !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
  }
  await say('en');
} catch (e) {
  ok('the check ran to the end', false, String(e?.message ?? e).slice(0, 300));
} finally {
  await browser.close();
}
finish();
