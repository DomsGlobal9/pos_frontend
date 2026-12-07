/**
 * verify-inventory-link-ui -- the owner's Inventory link screen, every control, on the real local
 * till -- against a stand-in for Inventory (scripts/lib/inventory-standin.mjs; see why there).
 *
 *     1. INVENTORY_BASE_URL=http://127.0.0.1:4091 in backend/.env, backend restarted
 *     2. node scripts/verify-inventory-link-ui.mjs [screenshot-folder]
 *     3. INVENTORY_BASE_URL back to empty, backend restarted
 *
 * A cashier sees it and cannot change it; a wrong key, the right key, Refresh items, the
 * when-down choice, a sale sent and applied, a sale Inventory refuses (the queue stops, said in
 * words), "I've fixed it -- try again", Disconnect.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, call, signIn, db, ok, eq, finish, fits, noRawErrors, answerAsked } from './lib/pos.mjs';
import { standIn } from './lib/inventory-standin.mjs';

const SHOTS = process.argv[2] ?? null;
const run = Date.now().toString(36).toUpperCase();
const KEY = `sk_test_${run}_${'x'.repeat(24)}`;
const v = (n, price, stock) => ({ variantCode: `SI-${run}-${n}`, sku: `SI-${run}-${n}`, barcode: null, size: 'Free', colour: 'Teal', pricePaise: price, hsn: '5208', taxRateBps: 500, taxSlabbed: false, priceIsExclusive: false, stock: { available: stock } });
const products = [{ productCode: `SIP-${run}`, title: `Stand-in saree ${run}`, images: [], variants: [v(1, 150000, 20), v(2, 90000, 5)] }];
const { server, state } = await standIn({ port: 4091, key: KEY, products });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const answers = answerAsked(page, { autoConfirm: true })   // in-app question box, not window.prompt
const text = () => page.locator('body').innerText();
const see = (t, ms = 10_000) => page.getByText(t, { exact: false }).first().waitFor({ timeout: ms }).then(() => true, () => false);
const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }); };
const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await page.waitForTimeout(2000); } return false; };
const status = () => call('owner', 'GET', '/inventory-link');

console.log('\nverify-inventory-link-ui  (against a stand-in for Inventory -- see the header)\n');
try {
  const health = await (await fetch('http://localhost:4007/api/v1/health')).json();
  ok('(the backend knows where Inventory is: INVENTORY_BASE_URL is set)', health.data?.mode !== 'standalone', JSON.stringify(health.data));

  // Earlier runs' bills still "being applied" belong to a stand-in that no longer exists: clear them,
  // so this run starts as a shop would -- with nothing outstanding.
  db('return p.inventorySettlement.deleteMany({ where: { clientId: "dev-shop", settledAt: null } })');
  db('return p.inventoryLink.updateMany({ where: { clientId: "dev-shop" }, data: { blockedSequence: null, blockedCode: null, blockedMessage: null, attempts: 0, nextAttemptAt: null } })');

  // ==========================================================================================
  console.log('who may change it');
  // ==========================================================================================
  await signIn(page, 'cashier', '/inventory-link');
  ok('a cashier sees the link and is told only the owner changes it', await see('Only the owner can change the Inventory link.') && (await page.getByLabel('Connection key').count()) === 0);

  // ==========================================================================================
  console.log('\nconnecting');
  // ==========================================================================================
  await signIn(page, 'owner', '/inventory-link');
  const badge = () => page.locator('header').first().innerText();
  ok('not connected yet: the header says "All saved", and does NOT say Inventory is connected', await until(async () => (await badge()).includes('All saved'), 15_000) && !(await badge()).includes('Inventory connected'), await badge());
  await page.getByLabel('Connection key').fill(`${KEY}-wrong`);
  await page.getByRole('button', { name: 'Connect' }).click();
  ok('a wrong key: refused, saying what to do', await see('did not accept that key'));
  ok('...and where to make a new one', (await text()).includes('Settings → Money → POS (billing counter)'));
  await page.getByLabel('Connection key').fill(`${KEY}-website`);
  await page.getByRole('button', { name: 'Connect' }).click();
  ok('a website\'s key: "That is a website key, not a till key" and where to make a till key', await see('That is a website key, not a till key.')
    && (await text()).includes('create a till key'));
  ok('the screen says where the key comes from', (await text()).includes('In Inventory: Settings → Money → POS (billing counter) → Create key.'));
  ok('...and still not connected', (await status()).mode !== 'CONNECTED');
  await page.getByLabel('Connection key').fill(KEY);
  await page.getByRole('button', { name: 'Connect' }).click();
  ok('the right key: connected', await see('Connected.'));
  ok('the screen shows it connected, and which key, by its first characters', await until(async () => (await text()).includes(`${KEY.slice(0, 8)}…`) && /Status\s*Connected/.test(await text()), 15_000));
  ok('the key itself is never shown', !(await text()).includes(KEY));
  ok('connected: the header now says "All saved · Inventory connected", without a reload', await until(async () => (await badge()).includes('All saved · Inventory connected'), 15_000), await badge());

  await page.getByRole('button', { name: 'Check Inventory now' }).click();
  await page.waitForTimeout(2500);
  const items = db('return p.item.findMany({ where: { clientId: "dev-shop", code: { startsWith: args[0] } }, select: { code: true, pricePaise: true, cachedQty: true } })', `SI-${run}`);
  eq('Refresh items: Inventory\'s items are in the till, with price and stock', items.map(i => [i.code, i.pricePaise, i.cachedQty]).sort(), [[`SI-${run}-1`, 150000, 20], [`SI-${run}-2`, 90000, 5]]);

  await page.getByText('Ask the cashier to check the shelf').click();
  await page.waitForTimeout(800);
  eq('the when-down choice is saved', (await status()).whenDown, 'CHECK_SHELF');
  await page.getByText('Keep selling').click();
  await page.waitForTimeout(800);
  eq('and back', (await status()).whenDown, 'SELL');
  await shot('inventory-link-connected');

  // ==========================================================================================
  console.log('\nsales going to Inventory');
  // ==========================================================================================
  const counterId = (await call('cashier', 'GET', '/shop')).counters[0].id;
  const id = (n) => db('return (await p.item.findFirst({ where: { clientId: "dev-shop", code: args[0] }, select: { id: true } })).id', `SI-${run}-${n}`);
  const s1 = (await call('cashier', 'POST', '/sales', { onceKey: `il-ui-${run}-1`, counterId, lines: [{ itemId: id(1), qty: 1 }], payments: [{ method: 'CASH', amountPaise: 150000 }] })).sale;
  ok('a sale is sent and applied by itself (the till\'s own background sending)', await until(async () => {
    const st = await status();
    const mine = db('return p.inventorySettlement.findFirst({ where: { clientId: "dev-shop", invoiceNo: args[0] }, select: { status: true } })', s1.invoiceNo);
    return st.waiting === 0 && mine?.status === 'APPLIED';
  }, 90_000));
  await page.reload({ waitUntil: 'networkidle' });
  ok('the screen: nothing waiting, nothing being applied, a last-sent time', /Waiting to send\s*0/.test(await text()) && /Being applied in Inventory\s*0/.test(await text()) && !(await text()).includes('Nothing yet'));

  state.refuse.add(`SI-${run}-2`);
  const s2 = (await call('cashier', 'POST', '/sales', { onceKey: `il-ui-${run}-2`, counterId, lines: [{ itemId: id(2), qty: 1 }], payments: [{ method: 'CASH', amountPaise: 90000 }] })).sale;
  ok('Inventory refuses a bill: the queue stops at it', await until(async () => (await status()).blocked?.document === s2.invoiceNo, 120_000));
  await page.reload({ waitUntil: 'networkidle' });
  ok('the screen says it stopped, why, and at which bill -- everything after it safe', (await text()).includes('Sending to Inventory has stopped')
    && (await text()).includes('An item on this bill is not in Inventory.') && (await text()).includes(s2.invoiceNo));
  ok('no raw codes on it', noRawErrors(await text()) && !/UNKNOWN_ITEM|REJECTED|422/.test(await text()));
  // Live 8 Oct: the header said "All saved · Inventory connected" all the while the queue was stopped.
  ok('and the header says so on every screen, not "Inventory connected"', await until(async () => (await badge()).includes('Sending to Inventory has stopped'), 15_000), await badge());
  await shot('inventory-link-stopped');

  state.refuse.clear(); // the owner adds the item in Inventory
  await page.getByRole('button', { name: "I've fixed it — try again" }).click();
  ok('try again: said how many went', await see('Sent '));
  ok('and once Inventory applies it, the stop clears', await until(async () => { const st = await status(); return !st.blocked && st.settling === 0 && state.jobs.get(s2.invoiceNo)?.status === 'APPLIED'; }, 90_000));
  await page.reload({ waitUntil: 'networkidle' });
  ok('the screen is clear again', !(await text()).includes('Sending to Inventory has stopped'));
  ok('and the header is back to "Inventory connected"', await until(async () => (await badge()).includes('All saved · Inventory connected'), 15_000), await badge());

  await fits(page, 'the Inventory link screen');
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.getByRole('button', { name: 'Disconnect' }).click();
  ok('Disconnect (after a confirm): the till keeps selling from its own list', await see('Disconnected.') && (await status()).mode === 'DISCONNECTED');
  ok('disconnected: the header is back to plain "All saved"', await until(async () => (await badge()).includes('All saved') && !(await badge()).includes('Inventory connected'), 15_000), await badge());
} catch (e) {
  ok('the run finished', false, String(e?.message ?? e).split('\n').slice(0, 3).join(' | '));
} finally {
  await browser.close();
  server.close();
  await call('owner', 'POST', '/inventory-link/disconnect').catch(() => {});
  db('return p.item.updateMany({ where: { clientId: "dev-shop", code: { startsWith: args[0] } }, data: { active: false } })', `SI-${run}`);
}
finish();
