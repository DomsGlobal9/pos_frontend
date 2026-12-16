/**
 * check-fabric-details-ui (16 Dec) -- what a fabric is, from Inventory, at the till: typing "kanchi rich pallu" finds
 * the saree, and its match shows the details on ONE line under the name (the words typed first, the rest cut with an
 * ellipsis), with every detail in its tooltip. Nothing of it reaches the bill (owner: the bill stays short).
 *
 *     node scripts/check-fabric-details-ui.mjs        (local stack: vite on 5175, API on 4007)
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, ok, eq, finish, db } from './lib/pos.mjs';

console.log('\ncheck-fabric-details-ui\n');
const run = Math.random().toString(36).slice(2, 7).toUpperCase();
const DETAILS = [
  { label: 'Saree type', value: 'Kanchipuram' },
  { label: 'Weaving', value: 'Korvai' },
  { label: 'Border', value: 'Temple border' },
  { label: 'Pallu', value: 'Rich / grand pallu' },
  { label: 'Zari', value: 'Pure zari' },
  { label: 'Zari colour', value: 'Antique gold' },
  { label: 'Occasion', value: 'Wedding' },
  { label: 'Silk Mark', value: 'SM 0042 1187' }
];
const text = DETAILS.map(d => d.value).join(' | ').toLowerCase();
const ids = db(`
  const [run, details, text] = args;
  const mk = (code, name, extra) => p.item.create({ data: { clientId: 'dev-shop', code: code + '-' + run, name, pricePaise: 1250000, taxRate: 5, hsn: '5007', cachedQty: 2, ...extra } });
  const a = await mk('FAB', 'Silk saree ' + run, { colour: 'Maroon', details, detailsText: text });
  const b = await mk('FAB2', 'Cotton saree ' + run, {});
  return [a.id, b.id];
`, run, DETAILS, text);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const find = () => page.getByLabel('Find an item');
const matches = () => page.getByRole('listbox', { name: 'Matches' });

try {
  await signIn(page, 'cashier', '/sell');
  await find().fill(`rich pallu ${run}`);
  await matches().waitFor({ timeout: 10_000 });
  const row = matches().getByRole('option').filter({ hasText: `Silk saree ${run}` });
  ok('"rich pallu" finds the saree by what it is', await row.count() === 1);
  const line = row.locator('[data-details]');
  const shown = await line.textContent();
  ok('its match says what it is', !!shown && shown.includes('Kanchipuram'));
  ok('...what was typed first: "Rich / grand pallu"', !!shown && shown.startsWith('Rich / grand pallu'));
  eq('...every detail in the tooltip', await line.getAttribute('title'), DETAILS.map(d => `${d.label}: ${d.value}`).join('\n'));
  ok('the other saree, with no details, was not found', await matches().getByText(`Cotton saree ${run}`).count() === 0);

  for (const [w, h, name] of [[390, 844, 'phone'], [768, 1024, 'tablet'], [1366, 900, 'desktop']]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(250);
    const box = await line.evaluate(el => ({ h: el.getBoundingClientRect().height, cut: el.scrollWidth > el.clientWidth, over: document.documentElement.scrollWidth > window.innerWidth }));
    ok(`on a ${name}: one line, never taller`, box.h < 24, `height ${box.h}`);
    ok(`on a ${name}: nothing spills sideways`, !box.over);
    if (name === 'phone') ok('on a phone: a long list is cut, not wrapped', box.cut);
  }
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.screenshot({ path: process.env.SHOT ?? 'fabric-details.png', clip: { x: 0, y: 0, width: 1366, height: 520 } }).catch(() => {});

  await find().fill(`cotton ${run}`);
  await matches().getByText(`Cotton saree ${run}`).waitFor({ timeout: 10_000 });
  ok('a saree with no details shows no extra line', await matches().locator('[data-details]').count() === 0);

  // Sold, the bill says nothing of it.
  await find().fill(`FAB-${run}`); await find().press('Enter');
  await page.getByRole('button', { name: `Remove Silk saree ${run}` }).first().waitFor({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Take payment', exact: true }).click();
  await page.getByRole('button', { name: 'Complete sale', exact: true }).click();
  await page.getByRole('button', { name: /Next sale/ }).waitFor({ timeout: 15_000 });
  const bill = await page.locator('body').innerText();
  ok('the bill shows the saree', bill.includes(`Silk saree ${run}`));
  ok('...and none of its details, nor the Silk Mark number', !/Rich \/ grand pallu|Pure zari|Korvai|SM 0042 1187/.test(bill));
} catch (e) {
  ok('the check ran to the end', false, String(e?.message ?? e).slice(0, 300));
} finally {
  await browser.close();
  db(`await p.item.updateMany({ where: { id: { in: args[0] } }, data: { active: false } }); return 1`, ids);
}
finish();
