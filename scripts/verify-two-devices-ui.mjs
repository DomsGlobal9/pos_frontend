/**
 * verify-two-devices-ui -- the worst cases between two counters, on the real local till.
 *
 *     node scripts/verify-two-devices-ui.mjs [screenshot-folder]
 *
 * Two browsers at once: the same parked bill recalled from both; two sales completed at the same
 * moment; the last of an order's balance collected from both; a person removed while billing; the
 * till closed from another device. Each must end with the right money, one record, and a screen that
 * says what happened in words.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, API, call, signIn, db, ok, eq, finish, noRawErrors, answerAsked } from './lib/pos.mjs';

const run = Date.now().toString(36);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const A = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
const B = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
// Both tills answer their own question box (components/Ask.jsx) rather than window.confirm.
for (const p of [A, B]) answerAsked(p, { autoConfirm: true });
const see = (page, t, ms = 10_000) => page.getByText(t, { exact: false }).first().waitFor({ timeout: ms }).then(() => true, () => false);
async function scan(page, code) { await page.getByLabel('Find an item').fill(code); await page.getByLabel('Find an item').press('Enter'); await page.waitForTimeout(500); }
async function clearTill(page) {
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  const n = await page.evaluate(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).length);
  if (n) { await page.getByRole('button', { name: 'More', exact: true }).click(); await page.getByRole('button', { name: 'Clear bill' }).click(); await page.getByRole('button', { name: 'Clear bill' }).last().click(); }
}
const basketKey = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').onceKey);

console.log('\nverify-two-devices-ui\n');
try {
  await signIn(A, 'cashier', '/sell');
  await signIn(B, 'senior', '/sell');

  // ==========================================================================================
  console.log('the same parked bill, recalled from two counters');
  // ==========================================================================================
  await clearTill(A); await clearTill(B);
  const c = await call('cashier', 'POST', '/customers', { phone: '93' + String(Date.now()).slice(-8), name: `Twin ${run}` });
  await scan(A, 'BLO-101');
  await A.getByRole('button', { name: 'Add customer' }).click();
  await A.getByLabel('Customer phone number').fill((c.customer ?? c).phone.slice(-10));
  await A.getByLabel('Customer phone number').press('Enter');   // 25 Nov: no Look up button
  await A.getByRole('button', { name: /Use Twin|Use this customer/ }).click();
  await A.getByRole('button', { name: 'More', exact: true }).click();
  await A.getByRole('button', { name: 'Park this bill' }).click();
  await see(A, 'Parked as');
  for (const p of [A, B]) {
    await p.getByRole('button', { name: 'More', exact: true }).click();
    await p.getByRole('button', { name: 'Parked bills' }).click();
    await p.getByRole('dialog', { name: 'Parked bills' }).getByRole('button', { name: new RegExp(`Twin ${run}`) }).first().waitFor();
  }
  ok('the other counter sees the bill parked a moment ago (no stale list)', true);
  await Promise.all([A, B].map(p => p.getByRole('dialog', { name: 'Parked bills' }).getByRole('button', { name: new RegExp(`Twin ${run}`) }).first().click()));
  await A.waitForTimeout(1500);
  const got = await Promise.all([A, B].map(p => p.evaluate(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).length)));
  eq('recalled from both at once: exactly one counter has it', got.filter(n => n === 1).length, 1);
  const loser = got[0] === 1 ? B : A;
  ok('the other is told, in words, that someone else took it', await see(loser, 'Someone else has already taken that bill back.'));
  await clearTill(A); await clearTill(B);

  // ==========================================================================================
  console.log('\ntwo sales completed at the same moment');
  // ==========================================================================================
  for (const p of [A, B]) { await scan(p, 'COT-010'); await p.getByRole('button', { name: 'Take payment' }).click(); }
  const keys = await Promise.all([A, B].map(basketKey));
  await Promise.all([A, B].map(p => p.getByRole('button', { name: 'Complete sale' }).click()));
  await Promise.all([A, B].map(p => p.getByRole('button', { name: 'Next sale' }).waitFor()));
  const invs = keys.map(k => db('return (await p.sale.findFirst({ where: { onceKey: args[0] }, select: { invoiceNo: true } }))?.invoiceNo', k));
  const nums = invs.map(i => Number(/(\d+)$/.exec(i)[1])).sort((a, b) => a - b);
  ok('both sold, two different numbers, next to each other -- no clash, no gap', nums.length === 2 && nums[1] === nums[0] + 1, invs.join(' / '));
  for (const p of [A, B]) await p.getByRole('button', { name: 'Next sale' }).click();

  // ==========================================================================================
  console.log('\nthe last of a balance, taken at two counters');
  // ==========================================================================================
  const counterId = (await call('cashier', 'GET', '/shop')).counters[0].id;
  const blo = (await call('cashier', 'GET', '/sales/items?q=BLO-101')).items.find(i => i.code === 'BLO-101');
  const kept = (await call('cashier', 'POST', '/sales', {
    onceKey: `two-${run}-k`, counterId, kind: 'KEPT', customerId: (c.customer ?? c).id,
    lines: [{ itemId: blo.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: 10000 }]
  })).sale;
  const owed = blo.pricePaise - 10000;
  for (const p of [A, B]) {
    await p.goto(`${WEB}/orders/${kept.id}`, { waitUntil: 'networkidle' });
    await p.getByRole('button', { name: 'Take payment' }).click();
    await p.getByLabel('Amount for payment 1').fill(String(owed / 100));
  }
  await Promise.all([A, B].map(p => p.getByRole('dialog', { name: 'Take payment' }).getByRole('button', { name: 'Take payment' }).click()));
  await A.waitForTimeout(2500);
  const paid = db('return (await p.payment.aggregate({ where: { saleId: args[0], status: "COLLECTED" }, _sum: { amountPaise: true } }))._sum.amountPaise', kept.id);
  eq('both pressed together: the order is paid exactly once, never more than owed', paid, blo.pricePaise);
  const msgs = await Promise.all([A, B].map(p => p.locator('body').innerText()));
  ok('the counter that lost is told why, in words', msgs.some(m => /Nothing is owed on this order|more than is owed|already/i.test(m)) && msgs.every(noRawErrors));

  // ==========================================================================================
  console.log('\na person removed while billing');
  // ==========================================================================================
  const temp = await call('owner', 'POST', '/staff', { name: `Temp ${run}`, role: 'CASHIER', pin: '3917' });
  const t = await (await fetch(`${API}/auth/open`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: 'manager@example.test', password: 'manager-pass-2468' }) })).json();
  const sw = await (await fetch(`${API}/auth/switch`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-till-token': t.data.tillToken }, body: JSON.stringify({ userId: temp.id, pin: '3917' }) })).json();
  const C = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await C.goto(`${WEB}/scaleezy-mark.svg`);
  await C.evaluate(({ till, staff }) => localStorage.setItem('pos.session.v1', JSON.stringify({ tillToken: till, staffToken: staff, person: { name: 'Temp' } })), { till: t.data.tillToken, staff: sw.data.staffToken });
  await C.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  await scan(C, 'BLO-101');
  ok('(the temporary cashier is billing on a phone)', (await C.locator('header').first().innerText()).includes(`Temp ${run}`));
  await call('owner', 'PATCH', `/staff/${temp.id}`, { active: false });
  await C.getByRole('button', { name: 'Take payment' }).click();
  await C.getByRole('button', { name: 'Complete sale' }).click();
  ok('removed mid-sale: the next press asks who is at the till -- no sale made in their name', await see(C, "Who's at the till?"));
  eq('and nothing was sold', db('return p.sale.count({ where: { cashierId: args[0] } })', temp.id), 0);
  ok('the basket is still on the device for whoever takes over', (await C.evaluate(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).length)) === 1);

  // ==========================================================================================
  console.log('\nthe till closed from another device');
  // ==========================================================================================
  await fetch(`${API}/auth/close`, { method: 'POST', headers: { 'x-till-token': t.data.tillToken } });
  await C.reload({ waitUntil: 'networkidle' });
  ok('closed elsewhere: this device shows "Open the till" at once', await see(C, 'Open the till'));
  ok('no raw errors on any of the three screens', noRawErrors(await A.locator('body').innerText()) && noRawErrors(await B.locator('body').innerText()) && noRawErrors(await C.locator('body').innerText()));
  await call('owner', 'PATCH', `/staff/${temp.id}`, { active: false }).catch(() => {});
} catch (e) {
  ok('the run finished', false, String(e?.message ?? e).split('\n').slice(0, 3).join(' | '));
} finally {
  await browser.close();
}
finish();
