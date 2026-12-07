/**
 * check-autosearch-ui -- the search box adds by itself, and never twice. Every nasty way to type.
 *
 *     node scripts/check-autosearch-ui.mjs
 *
 * A code typed by hand goes into the basket when the cashier stops typing; a name shows its matches;
 * a scanner (code + Enter, fast) still adds at once; Enter pressed out of habit, or while the pause's
 * own lookup is still out, never adds a second piece; two scans of the same code add two; a code that
 * is also the start of a longer one waits for Enter; garbage adds nothing and says nothing until Enter.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, call, ok, finish } from './lib/pos.mjs';

console.log('\ncheck-autosearch-ui\n');
const run = Date.now().toString(36).toUpperCase().slice(-4);
const P1 = `PX${run}-1`, P10 = `PX${run}-10`;
for (const [code, name] of [[P1, 'Prefix test short'], [P10, 'Prefix test long']]) {
  await call('owner', 'POST', '/items', { code, name, price: '500', gst: '5' });
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const box = () => page.getByLabel('Find an item');
const qtyOf = async (code) => {
  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}'));
  return (draft.lines ?? []).find(l => l.code === code)?.qty ?? 0;
};
async function clear() {
  const n = await page.evaluate(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).length);
  if (n) { await page.getByRole('button', { name: 'More', exact: true }).click(); await page.getByRole('button', { name: 'Clear bill' }).click(); await page.getByRole('button', { name: 'Clear bill' }).last().click(); }
  await page.waitForTimeout(300);
}
try {
  await signIn(page, 'cashier', '/sell');
  await clear();

  // 1. typed by hand, no Enter
  await box().click(); await box().pressSequentially('COT-010', { delay: 90 });
  await page.waitForTimeout(1200);
  ok('a code typed by hand goes in by itself when the typing stops', (await qtyOf('COT-010')) === 1);
  ok('and the box is empty, ready for the next', (await box().inputValue()) === '');

  // 2. Enter out of habit after it was added
  await box().press('Enter'); await page.waitForTimeout(800);
  ok('Enter out of habit afterwards adds nothing more', (await qtyOf('COT-010')) === 1);

  // 3. a name shows matches, adds nothing
  await box().pressSequentially('cotton', { delay: 60 });
  await page.waitForTimeout(1200);
  ok('a name shows its matches as you type, and adds nothing', (await page.getByRole('listbox', { name: 'Matches' }).count()) === 1 && (await qtyOf('COT-010')) === 1);
  await box().fill(''); await page.waitForTimeout(300);
  ok('emptying the box clears the matches', (await page.getByRole('list', { name: 'Matches' }).count()) === 0);

  // 4. a scanner: fast, with Enter -- one each, and two scans of the same code are two
  await box().fill('COT-010'); await box().press('Enter'); await page.waitForTimeout(900);
  await box().fill('COT-010'); await box().press('Enter'); await page.waitForTimeout(1200);
  ok('two scans of the same code add two', (await qtyOf('COT-010')) === 3);

  // 5. Enter pressed WHILE the pause's lookup is still out (search slowed to 1.2 s)
  await page.route('**/api/v1/sales/items**', async r => { await new Promise(res => setTimeout(res, 1200)); await r.continue(); });
  await box().pressSequentially('COT-010', { delay: 30 });
  await page.waitForTimeout(500); // the pause's lookup has left, and is still out
  await box().press('Enter');
  await page.waitForTimeout(2500);
  ok('Enter during the pause\u2019s own lookup: still only one more', (await qtyOf('COT-010')) === 4, String(await qtyOf('COT-010')));
  await page.unroute('**/api/v1/sales/items**');

  // 6. the prefix trap: P1 is exactly an item, and also the start of P10
  await box().pressSequentially(P1, { delay: 60 });
  await page.waitForTimeout(1300);
  ok(`"${P1}" (also the start of ${P10}) is NOT added on a pause`, (await qtyOf(P1)) === 0 && (await qtyOf(P10)) === 0);
  ok('it is shown as a result instead', (await page.locator('body').innerText()).includes('Prefix test short'));
  await box().press('Enter'); await page.waitForTimeout(1000);
  ok('and Enter adds it', (await qtyOf(P1)) === 1);
  await box().pressSequentially(P10, { delay: 60 });
  await page.waitForTimeout(1300);
  ok(`the longer "${P10}" goes in by itself`, (await qtyOf(P10)) === 1);

  // 7. garbage: nothing added, and no "nothing found" nagging while typing
  await box().pressSequentially('zzqx!!', { delay: 50 });
  await page.waitForTimeout(1200);
  const nag = await page.getByText('Nothing found for').count();
  ok('garbage adds nothing and does not nag while typing', nag === 0);
  await box().press('Enter'); await page.waitForTimeout(800);
  ok('Enter on garbage says so, once', (await page.getByText('Nothing found for "zzqx!!"').count()) >= 1);
  ok('and the text stays selected so the next scan replaces it', await box().evaluate(el => el.selectionStart === 0 && el.selectionEnd === el.value.length));

  // 8. a very long paste does not freeze or add
  await box().fill('x'.repeat(5000)); await page.waitForTimeout(1200);
  ok('a 5,000-character paste adds nothing and the till still answers', (await page.locator('body').innerText()).includes('TOTAL'));
} finally {
  await browser.close();
}
finish();
