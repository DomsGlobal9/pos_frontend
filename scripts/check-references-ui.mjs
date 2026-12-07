/**
 * check-references-ui -- PLAN-payments Step 1 on the real till: what a UPI or card reference looks
 * like, and one payment shown for two bills.
 *
 *     node scripts/check-references-ui.mjs
 *
 * A cashier types a made-up UPI reference (refused before Complete), then the same real UTR on a
 * second bill (the manager sheet says which bill already has it; Back keeps everything as typed), and
 * a card slip in its two boxes.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, db, ok, eq, finish, eventually, utr } from './lib/pos.mjs';

console.log('\ncheck-references-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const text = () => page.locator('body').innerText();
const search = page.getByLabel('Find an item');
const dialog = () => page.getByRole('dialog', { name: 'Take payment' });
const basketKey = () => page.evaluate(() => JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').onceKey);
async function scan(code) {
  const basket = () => page.evaluate(() => localStorage.getItem('pos.basket.v2'));
  const before = await basket();
  await search.fill(code); await search.press('Enter');
  await eventually(async () => (await basket()) !== before, 20_000);
  await page.waitForTimeout(200);
}
async function sellWith(fillPayment) {
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  await scan('BLO-101');
  await page.getByRole('button', { name: 'Take payment' }).click();
  await dialog().waitFor();
  await fillPayment();
}
const complete = page.getByRole('button', { name: 'Complete sale' });

try {
  await signIn(page, 'cashier', '/sell');

  // A made-up UPI reference never reaches the server.
  const real = utr();
  await sellWith(async () => {
    await dialog().getByRole('button', { name: 'UPI', exact: true }).click();
    await page.getByLabel('UPI reference').fill('12345');
  });
  ok('a UPI reference that is not 12 digits: said, and Complete stays off', /12-digit UTR/.test(await text()) && await complete.isDisabled());
  await page.getByLabel('UPI reference').fill('abc-def');
  eq('letters cannot even be typed into it', await page.getByLabel('UPI reference').inputValue(), '');
  await page.getByLabel('UPI reference').fill(real.slice(0, 4) + ' ' + real.slice(4, 8) + ' ' + real.slice(8));
  ok('the UTR typed with spaces, as apps show it, is fine', await complete.isEnabled());
  const k1 = await basketKey();
  await complete.click();
  await page.getByRole('button', { name: 'Next sale' }).waitFor();
  const first = db('return p.sale.findFirst({ where: { onceKey: args[0] }, select: { invoiceNo: true, payments: { select: { reference: true } } } })', k1);
  eq('saved as the 12 digits', first.payments[0].reference, real);

  // The same UTR on the next bill: one screenshot shown twice.
  await sellWith(async () => {
    await dialog().getByRole('button', { name: 'UPI', exact: true }).click();
    await page.getByLabel('UPI reference').fill(real);
  });
  const k2 = await basketKey();
  await complete.click();
  await page.getByRole('dialog').filter({ hasText: 'already on bill' }).waitFor({ timeout: 10_000 });
  ok('the manager sheet says which bill already has it, and to check the number first',
    (await text()).includes(`already on bill ${first.invoiceNo}`) && /go Back and check it with the customer/.test(await text()));
  await page.getByRole('button', { name: 'Back' }).last().click();
  eq('Back: nothing was sold', db('return p.sale.count({ where: { onceKey: args[0] } })', k2), 0);
  ok('and the payment is still there as typed, to correct', (await page.getByLabel('UPI reference').inputValue()) === real);
  await page.getByLabel('UPI reference').fill(utr());
  await complete.click();
  await page.getByRole('button', { name: 'Next sale' }).waitFor();
  eq('with the customer\'s real UTR it sells', db('return p.sale.count({ where: { onceKey: args[0] } })', k2), 1);

  // A card slip in its two boxes (an approval code unique to this run, or a rerun is a duplicate).
  const code = 'Q' + String(Date.now()).slice(-5);
  await sellWith(async () => {
    await dialog().getByRole('button', { name: 'Card', exact: true }).click();
    await page.getByLabel('Card last 4 digits').fill('43a21');
    await page.getByLabel('Card approval code').fill(code.toLowerCase().slice(0, 3) + '-' + code.slice(3) + 'x');
  });
  eq('the boxes keep only what can be on a slip', [await page.getByLabel('Card last 4 digits').inputValue(), await page.getByLabel('Card approval code').inputValue()], ['4321', code]);
  const k3 = await basketKey();
  await complete.click();
  await page.getByRole('button', { name: 'Next sale' }).waitFor();
  eq('the card is saved as last 4 / approval code', db('return (await p.payment.findFirst({ where: { sale: { onceKey: args[0] } }, select: { reference: true } })).reference', k3), `4321/${code}`);
} finally {
  await browser.close();
}
finish();
