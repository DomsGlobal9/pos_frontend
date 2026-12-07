/**
 * check-refund-limit-ui -- the cashier's refund limit, through the screens (3 Dec).
 *
 * The owner sets "Most a cashier refunds without a manager" (Settings -> Shop details, or Inventory's
 * "A salesperson may pay back up to" for a connected shop). The cashier's return screen says, as the
 * return changes, whether they can do it alone or a manager will be needed. Empty: a manager every time.
 *
 *   node scripts/check-refund-limit-ui.mjs        (local backend 4007 and the site on 5175)
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, call, db, signIn, ok, eq, finish } from './lib/pos.mjs';

console.log('\ncheck-refund-limit-ui\n');
const run = Date.now().toString(36);
const before = db(`return (await p.shopSettings.findUnique({ where: { clientId: 'dev-shop' }, select: { returnStaffMaxPaise: true } }))?.returnStaffMaxPaise ?? null;`);
const item = db(`return await p.item.findFirst({ where: { clientId: 'dev-shop', active: true, soldBy: 'PIECE', pricePaise: { gt: 100000, lt: 200000 } }, select: { id: true, name: true, pricePaise: true } });`);
const counter = db(`return (await p.counter.findFirst({ where: { clientId: 'dev-shop' }, select: { id: true } })).id;`);
const limit = item.pricePaise + 50000;   // one piece is under it, two are over
const rs = (paise) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 860 } });
const text = () => page.locator('body').innerText();
try {
  db(`return p.shopSettings.update({ where: { clientId: 'dev-shop' }, data: { returnStaffMaxPaise: args[0] } })`, limit);
  const bill = (await call('owner', 'POST', '/sales', { onceKey: `refund-limit-${run}`, counterId: counter, lines: [{ itemId: item.id, qty: 2 }], payments: [{ method: 'CASH', amountPaise: 2 * item.pricePaise }] })).sale;

  await signIn(page, 'cashier', `/bills/${bill.id}/return`);
  await page.getByRole('heading', { name: 'Coming back' }).waitFor();
  ok(`nothing chosen yet: "You can refund up to ${rs(limit)} on your own."`, (await text()).includes(`You can refund up to ${rs(limit)} on your own.`), (await text()).slice(0, 300));
  await page.getByRole('button', { name: /^One more / }).first().click();
  await page.waitForTimeout(900);
  ok(`one piece back (${rs(item.pricePaise)}): still on their own`, (await text()).includes(`You can refund up to ${rs(limit)} on your own.`));
  await page.getByRole('button', { name: /^One more / }).first().click();
  const over = await page.getByText(`Over ${rs(limit)}: a manager will need to approve it.`).waitFor({ timeout: 8000 }).then(() => true, () => false);
  ok(`both back (${rs(2 * item.pricePaise)}): "a manager will need to approve it"`, over, (await text()).slice(0, 300));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/refund-limit-return.png` });

  // Empty: a manager every time, said before anything is chosen.
  db(`return p.shopSettings.update({ where: { clientId: 'dev-shop' }, data: { returnStaffMaxPaise: null } })`);
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Coming back' }).waitFor();
  ok('no limit set: "A manager will need to approve it" from the start', (await text()).includes('A manager will need to approve it.') && !(await text()).includes('on your own'));

  // The owner's box (a shop without Inventory).
  db(`return p.shopSettings.update({ where: { clientId: 'dev-shop' }, data: { returnStaffMaxPaise: args[0] } })`, limit);
  await signIn(page, 'owner', '/settings');
  const box = page.getByLabel('Most a cashier refunds without a manager (₹; empty = a manager every time)');
  await box.waitFor();
  eq('the owner sees the limit in rupees', await box.inputValue(), String(limit / 100));
  if (process.env.SHOTS) { await box.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOTS}/refund-limit-settings.png` }); }
  await box.fill('₹ 1,500');
  await page.getByRole('region', { name: 'Shop details' }).getByRole('button', { name: 'Save' }).click();
  await page.getByText(/^Saved\./).first().waitFor({ timeout: 8000 });
  eq('...types "₹ 1,500", and it is kept as ₹1,500', db(`return (await p.shopSettings.findUnique({ where: { clientId: 'dev-shop' } })).returnStaffMaxPaise;`), 150000);
  await box.fill('');
  await page.getByRole('region', { name: 'Shop details' }).getByRole('button', { name: 'Save' }).click();
  await page.waitForTimeout(1500);
  eq('...and emptied, a manager every time again', db(`return (await p.shopSettings.findUnique({ where: { clientId: 'dev-shop' } })).returnStaffMaxPaise;`), null);
} catch (error) {
  ok('the run finished', false, error.stack);
} finally {
  db(`return p.shopSettings.update({ where: { clientId: 'dev-shop' }, data: { returnStaffMaxPaise: args[0] } })`, before);
  await browser.close();
  finish();
}
