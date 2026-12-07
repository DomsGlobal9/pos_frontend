/**
 * The card machine flow END TO END (24 Oct): real till, real server, real database. Only the machine's
 * company is a stand-in (backend/src/scripts/dev-card-standin.ts, the customer played on :4095).
 *
 *   backend:  npx ts-node --transpile-only src/scripts/dev-card-standin.ts
 *   till:     npx vite --port 5175 --strictPort
 *   then:     node scripts/check-card-flow-e2e.mjs
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, ok, eq, finish, db } from './lib/pos.mjs';

const STAND = 'http://127.0.0.1:4095';
const stand = async (path) => (await fetch(STAND + path, { method: path === '/state' ? 'GET' : 'POST' })).json();
const newest = async () => (await stand('/state')).at(-1);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const lastCard = () => db(`return p.payment.findFirst({ where: { clientId: 'dev-shop', method: 'CARD' }, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, reference: true, cardRequestId: true, amountPaise: true, checkedNote: true, sale: { select: { invoiceNo: true } } } })`);

console.log('\ncheck-card-flow-e2e\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
page.on('dialog', d => d.accept());

const basket = async () => {
  await page.goto('http://localhost:5175/sell', { waitUntil: 'networkidle' });
  if (await page.getByRole('button', { name: /^Remove / }).count() === 0) {
    const find = page.getByLabel('Find an item');
    await find.fill('COT-011'); await find.press('Enter');
    await page.getByRole('button', { name: /^Remove / }).first().waitFor({ timeout: 10_000 });
  }
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByRole('button', { name: 'Card', exact: true }).click();
};
const sendBtn = () => page.getByRole('button', { name: /^Send ₹.* to the card machine$/ });

try {
  db(`return p.cardMachine.deleteMany({ where: { clientId: 'dev-shop' } })`);

  // ---- 1. the owner sets the machine up ---------------------------------------------------------
  await signIn(page, 'owner', '/settings');
  const region = page.getByRole('region', { name: 'Card machines' });
  await region.getByRole('button', { name: 'Add a card machine' }).click();
  await region.getByLabel('Name').fill('Counter 1 Pine Labs');
  await region.getByLabel('Merchant ID').fill('26838');
  await region.getByLabel('Security token').fill('uat-token-b08c5fde');
  await region.getByLabel('Store ID').fill('1217807');
  await region.getByLabel('Client ID (the terminal)').fill('318462');
  await region.getByRole('button', { name: 'Save' }).click();
  await region.getByText('Pine Labs (Cloud) · test system').waitFor({ timeout: 8000 });
  const saved = db(`return p.cardMachine.findFirst({ where: { clientId: 'dev-shop' } })`);
  ok('1. saved in the database, on the test system, the token locked (not as typed)', saved?.testMode === true && !saved.configCipher.includes('uat-token'), JSON.stringify(saved)?.slice(0, 200));

  // ---- 2. a sale: send, the customer taps, it completes by itself -------------------------------
  await signIn(page, 'cashier', '/sell');
  await basket();
  await sendBtn().click();
  await page.getByText(/Waiting for the customer's card/).waitFor({ timeout: 8000 });
  const t1 = await newest();
  ok('2. the amount reached the machine (Pine Labs UAT, paise, card only)', t1?.provider === 'PINE' && t1.amountPaise > 0 && t1.body.AllowedPaymentMode === '1' && t1.body.SecurityToken === 'uat-token-b08c5fde', JSON.stringify(t1?.body));
  await stand(`/tap?ref=${t1.ref}`);
  // Approved completes the sale at once; the database is what counts.
  let p1 = null;
  for (let i = 0; i < 30 && p1?.reference !== `5664/${t1.ref.slice(-6)}`; i++) { await sleep(500); p1 = lastCard(); }
  eq('   the sale saved itself: collected, the slip\'s reference from the machine, for the amount sent',
    [p1?.status, p1?.reference, p1?.amountPaise], ['COLLECTED', `5664/${t1.ref.slice(-6)}`, t1.amountPaise]);
  ok('   the bill is shown with its number', await page.getByText(p1?.sale?.invoiceNo ?? '###').first().isVisible({ timeout: 8000 }).catch(() => false), p1?.sale?.invoiceNo);

  // ---- 3. Complete before the card: kept to check, then settled by itself ----------------------
  await basket();
  await sendBtn().click();
  await page.getByText(/Waiting for the customer's card/).waitFor({ timeout: 8000 });
  const t3 = await newest();
  await page.getByLabel('Not confirmed yet').check();
  await page.getByRole('button', { name: 'Complete sale' }).click();
  let p3 = null;
  for (let i = 0; i < 20 && !(p3 && p3.cardRequestId && p3.id !== p1.id); i++) { await sleep(500); p3 = lastCard(); }
  eq('3. completed before the card went through: saved, to check, linked to the machine', [p3?.status, p3?.reference], ['NEEDS_CHECKING', null]);
  await stand(`/tap?ref=${t3.ref}`);
  let settled = null;
  for (let i = 0; i < 50; i++) { await sleep(1000); settled = db(`return p.payment.findUnique({ where: { id: args[0] }, select: { status: true, reference: true, checkedNote: true } })`, p3.id); if (settled?.status === 'COLLECTED') break; }
  eq('   the customer taps after: the server\'s sweep marks it paid by itself',
    [settled?.status, settled?.reference, settled?.checkedNote], ['COLLECTED', `5664/${t3.ref.slice(-6)}`, 'Confirmed by the card machine']);

  // ---- 4. declined ------------------------------------------------------------------------------
  await basket();
  await sendBtn().click();
  await page.getByText(/Waiting for the customer's card/).waitFor({ timeout: 8000 });
  await stand('/decline');
  await page.getByText(/TXN DECLINED/).waitFor({ timeout: 8000 });
  ok('4. declined: the till says what the machine said, and offers Send again and the slip', await sendBtn().isVisible() && await page.getByLabel('Card last 4 digits').isVisible());

  // ---- 5. wrong amount approved -----------------------------------------------------------------
  await sendBtn().click();
  await page.getByText(/Waiting for the customer's card/).waitFor({ timeout: 8000 });
  const t5 = await newest();
  await stand(`/tap?ref=${t5.ref}&paid=${t5.amountPaise - 100}`);
  await page.getByText(/not counted/).waitFor({ timeout: 8000 });
  ok('5. approved for a different amount: not counted, Complete stays shut', await page.getByRole('button', { name: 'Complete sale' }).isDisabled());

  // ---- 6. cancel on the machine -----------------------------------------------------------------
  await page.getByRole('button', { name: 'Cancel on the machine' }).click();
  await sendBtn().waitFor({ timeout: 8000 });
  await sendBtn().click();
  await page.getByText(/Waiting for the customer's card/).waitFor({ timeout: 8000 });
  const t6 = await newest();
  await page.getByRole('button', { name: 'Cancel on the machine' }).click();
  await sendBtn().waitFor({ timeout: 8000 });
  eq('6. Cancel on the machine: taken off the machine', (await stand('/state')).find(t => t.ref === t6.ref)?.state, 'CANCELLED');

  // ---- 7. Back while the customer has already paid: kept, never asked twice ---------------------
  await sendBtn().click();
  await page.getByText(/Waiting for the customer's card/).waitFor({ timeout: 8000 });
  const t7 = await newest();
  // Tapped, and Back pressed before the till's next look: the cancel finds it approved.
  await stand(`/tap?ref=${t7.ref}`);
  await page.getByRole('button', { name: 'Back' }).click();
  let p7 = null;
  for (let i = 0; i < 20; i++) { await sleep(500); p7 = lastCard(); if (p7?.reference === `5664/${t7.ref.slice(-6)}`) break; }
  ok('7. Back after the customer paid: the payment is kept and the sale saved, not lost', p7?.status === 'COLLECTED' && p7.reference === `5664/${t7.ref.slice(-6)}`, JSON.stringify(p7));

  // ---- 8. the provider not answering ------------------------------------------------------------
  await stand('/down?on=1');
  await basket();
  await sendBtn().click();
  await page.getByText(/could not be reached.*Type the slip/).waitFor({ timeout: 15_000 });
  ok('8. Pine Labs down: the till says so and the slip can be typed', await page.getByLabel('Card last 4 digits').isVisible());
  await stand('/down?on=0');
  const slip = String(Date.now()).slice(-6);
  await page.getByLabel('Card last 4 digits').fill('9876');
  await page.getByLabel('Card approval code').fill(slip);
  await page.getByRole('button', { name: 'Complete sale' }).click();
  let p8 = null;
  for (let i = 0; i < 20; i++) { await sleep(500); p8 = lastCard(); if (p8?.reference === `9876/${slip}`) break; }
  eq('   the typed slip completes the sale as always', [p8?.status, p8?.reference, p8?.cardRequestId], ['COLLECTED', `9876/${slip}`, null]);

  // ---- 9. switched off -------------------------------------------------------------------------
  await signIn(page, 'owner', '/settings');
  await page.getByRole('region', { name: 'Card machines' }).getByRole('button', { name: 'Switch off' }).click();
  await page.getByText('· off').waitFor({ timeout: 8000 });
  await signIn(page, 'cashier', '/sell');
  await basket();
  await page.waitForTimeout(1500);
  ok('9. switched off by the owner: the till offers only the slip', (await sendBtn().count()) === 0 && await page.getByLabel('Card last 4 digits').isVisible());
} catch (error) {
  ok('the run finished', false, error.stack);
} finally {
  await browser.close();
  finish();
}
