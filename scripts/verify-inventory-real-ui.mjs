/**
 * verify-inventory-real-ui -- the owner's Inventory link screen against the REAL Inventory
 * (the Inventory session's local 4006, a throwaway tenant, worker running).
 *
 *   PHASE=A  connect (wrong key, right key), refresh items, a sale applied, a sale of an item
 *            Inventory does not have -> the queue stops, said in words
 *   PHASE=B  (after Inventory adds that item) "I've fixed it -- try again" -> applied; Disconnect
 *
 *     backend/.env INVENTORY_BASE_URL=http://localhost:4006, backend restarted
 *     POS_INV_KEY=sk_...  POS_INV_CODES=a,b,c  POS_INV_LATE=POSUI-LATE-...  PHASE=A|B  node scripts/verify-inventory-real-ui.mjs
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, call, signIn, db, ok, eq, finish, noRawErrors, answerAsked } from './lib/pos.mjs';

const KEY = process.env.POS_INV_KEY;
const CODES = (process.env.POS_INV_CODES ?? '').split(',').filter(Boolean);
const LATE = process.env.POS_INV_LATE;
const PHASE = process.env.PHASE ?? 'A';
const SHOTS = process.argv[2] ?? null;
if (!KEY || CODES.length < 3 || !LATE) throw new Error('Set POS_INV_KEY, POS_INV_CODES (three) and POS_INV_LATE.');

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const answers = answerAsked(page, { autoConfirm: true })   // in-app question box, not window.prompt
const text = () => page.locator('body').innerText();
const see = (t, ms = 20_000) => page.getByText(t, { exact: false }).first().waitFor({ timeout: ms }).then(() => true, () => false);
const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await page.waitForTimeout(3000); } return false; };
const status = () => call('owner', 'GET', '/inventory-link');
const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }); };
const itemId = (code) => db('return (await p.item.findFirst({ where: { clientId: "dev-shop", code: args[0] }, select: { id: true } }))?.id', code);
const settled = (inv) => db('return (await p.inventorySettlement.findFirst({ where: { clientId: "dev-shop", invoiceNo: args[0] }, select: { status: true } }))?.status', inv);

console.log(`\nverify-inventory-real-ui  (the REAL Inventory, phase ${PHASE})\n`);
try {
  const counterId = (await call('cashier', 'GET', '/shop')).counters[0].id;
  if (PHASE === 'A') {
    // Earlier stand-in runs left nothing outstanding (cleared), and the link starts fresh.
    db('return p.inventorySettlement.deleteMany({ where: { clientId: "dev-shop", settledAt: null } })');
    await signIn(page, 'owner', '/inventory-link');
    await page.getByLabel('Connection key').fill(`${KEY}x`);
    await page.getByRole('button', { name: /Connect|Replace key/ }).click();
    ok('a wrong key: the real Inventory refuses it, said plainly', await see('did not accept that key'));
    await page.getByLabel('Connection key').fill(KEY);
    await page.getByRole('button', { name: /Connect|Replace key/ }).click();
    // A till last connected to another Inventory shop is asked "move this till?" first (the sphl lesson); answered yes above.
  ok('the right key: connected to the real Inventory', await see('Connected.', 60_000) && (await status()).mode === 'CONNECTED');

    await page.getByRole('button', { name: 'Check Inventory now' }).click();
    ok('Refresh items: the three test products arrive', await until(async () =>
      db('return p.item.count({ where: { clientId: "dev-shop", code: { in: args[0] } } })', CODES) === 3, 60_000));
    const got = db('return p.item.findMany({ where: { clientId: "dev-shop", code: { in: args[0] } }, orderBy: { code: "asc" }, select: { pricePaise: true, taxRate: true, cachedQty: true } })', CODES);
    // As Inventory's own catalogue says right now (3 Dec: the figures were the 6 Oct tenant's).
    const INV = process.env.POS_INV_URL ?? 'http://localhost:4036/api/v1/pos/v1';
    const cat = await (await fetch(`${INV}/catalogue`, { headers: { 'x-storefront-key': KEY, 'x-pos-units': '1' } })).json();
    const theirs = Object.fromEntries((cat.data?.products ?? []).flatMap(pr => pr.variants ?? []).map(v => [v.variantCode, [v.pricePaise, v.taxRateBps / 100, v.stock?.available ?? null]]));
    eq('prices, GST and stock as Inventory has them', got.map(i => [i.pricePaise, i.taxRate, i.cachedQty]), [...CODES].sort().map(c => theirs[c]));

    const s1 = (await call('cashier', 'POST', '/sales', { onceKey: `inv-real-${Date.now()}-1`, counterId, lines: [{ itemId: itemId(CODES[0]), qty: 1 }], payments: [{ method: 'CASH', amountPaise: db('return (await p.item.findFirst({ where: { clientId: "dev-shop", code: args[0] } })).pricePaise', CODES[0]) }] })).sale;
    ok(`a sale (${s1.invoiceNo}) is sent and APPLIED by the real Inventory`, await until(async () => settled(s1.invoiceNo) === 'APPLIED', 180_000));
    await page.reload({ waitUntil: 'networkidle' });
    ok('the screen: nothing waiting, nothing still being applied', /Waiting to send\s*0/.test(await text()) && /Being applied in Inventory\s*0/.test(await text()));

    // An item the till has and Inventory does not.
    db('return p.item.upsert({ where: { clientId_code: { clientId: "dev-shop", code: args[0] } }, create: { clientId: "dev-shop", code: args[0], name: "Late item", pricePaise: 50000, taxRate: 5 }, update: { active: true } })', LATE);
    const s2 = (await call('cashier', 'POST', '/sales', { onceKey: `inv-real-${Date.now()}-2`, counterId, lines: [{ itemId: itemId(LATE), qty: 1 }], payments: [{ method: 'CASH', amountPaise: 50000 }] })).sale;
    ok(`a bill with an item Inventory does not have (${s2.invoiceNo}): the queue stops at it`, await until(async () => (await status()).blocked?.document === s2.invoiceNo, 240_000));
    await page.reload({ waitUntil: 'networkidle' });
    ok('the screen says it stopped, why, and at which bill', (await text()).includes('Sending to Inventory has stopped') && (await text()).includes('An item on this bill is not in Inventory.') && (await text()).includes(s2.invoiceNo));
    ok('in words only -- no codes', noRawErrors(await text()) && !/UNKNOWN_ITEM|REJECTED|422/.test(await text()));
    await shot('real-inventory-stopped');
    console.log(`\n      NOW: ask Inventory to add ${LATE}, then run PHASE=B\n`);
  } else {
    await signIn(page, 'owner', '/inventory-link');
    const blocked = (await status()).blocked?.document;
    ok('(still stopped at the late bill, waiting for the fix)', !!blocked);
    await page.getByRole('button', { name: "I've fixed it — try again" }).click();
    ok('try again: sent', await see('Sent '));
    ok('the real Inventory applies it now, and the stop clears', await until(async () => { const st = await status(); return !st.blocked && settled(blocked) === 'APPLIED'; }, 240_000));
    await page.reload({ waitUntil: 'networkidle' });
    ok('the screen is clear', !(await text()).includes('Sending to Inventory has stopped'));
    await shot('real-inventory-clear');
    await page.getByRole('button', { name: 'Disconnect' }).click();
    ok('Disconnect', await see('Disconnected.') && (await status()).mode === 'DISCONNECTED');
    db('return p.item.updateMany({ where: { clientId: "dev-shop", code: { in: args[0] } }, data: { active: false } })', [...CODES, LATE]);
  }
} catch (e) {
  ok('the run finished', false, String(e?.message ?? e).split('\n').slice(0, 3).join(' | '));
} finally {
  await browser.close();
}
finish();
