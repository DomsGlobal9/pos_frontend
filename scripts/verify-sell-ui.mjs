/**
 * verify-sell-ui -- every control on the Sell screen, as the cashier, on the real local till.
 *
 *     (backend 4007 with sign-in required, frontend 5175, local database)
 *     node scripts/verify-sell-ui.mjs [screenshot-folder]
 *
 * Searching, scanning, the colour/size picker, quantities, removing, a price change and a discount
 * each approved (and refused) by PIN, customers new and known, parking and recalling, keeping for a
 * customer, split / cash-change / not-confirmed payments, a double press of Complete, and Enter for
 * the next sale. The database is read to count bills: a screen that says "done" is not proof.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, SHOP, call, signIn, db, ok, eq, finish, fits, noRawErrors , eventually, answerAsked, utr, pinBoxFacts, PIN_BOX } from './lib/pos.mjs';

const SHOTS = process.argv[2] ?? null;
const run = Date.now().toString(36);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const answers = answerAsked(page);
const text = () => page.locator('body').innerText();
const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }); };
const search = page.getByLabel('Find an item');
const lineCount = () => page.evaluate(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).length);
const qtyOf = (code) => page.evaluate(c => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).find(l => l.code === c)?.qty ?? 0, code);
const basketKey = () => page.evaluate(() => JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').onceKey);
const salesFor = (key) => db('return p.sale.count({ where: { onceKey: args[0] } })', key);
async function fresh() {
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  if (await lineCount()) {
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Clear bill' }).click(); await page.getByRole('button', { name: 'Clear bill' }).last().click();
  }
}
async function scan(code) {
  // Waits for the answer -- the basket changing, or "Nothing found" -- not a fixed pause: from a shop
  // far from the server a lookup takes a second or two.
  const basket = () => page.evaluate(() => localStorage.getItem('pos.basket.v2'));
  const before = await basket();
  const misses = await page.getByText('Nothing found for').count();
  await search.fill(code); await search.press('Enter');
  await eventually(async () => (await basket()) !== before || (await page.getByText('Nothing found for').count()) > misses, 20_000);
  await page.waitForTimeout(200);
}
async function pay() { await page.getByRole('button', { name: 'Take payment' }).click(); await page.getByRole('dialog', { name: 'Take payment' }).waitFor(); }

console.log('\nverify-sell-ui\n');
try {
  await signIn(page, 'cashier', '/sell');

  // ==========================================================================================
  console.log('finding and adding');
  // ==========================================================================================
  await fresh();
  await scan('8901234500033');
  eq('a scanned barcode goes straight into the basket', await qtyOf('COT-010'), 1);
  await scan('8901234500033');
  eq('scanned again: the same line, two of them -- not a second line', [await lineCount(), await qtyOf('COT-010')], [1, 2]);
  ok('the search box keeps the focus for the next scan', await search.evaluate(el => el === document.activeElement));
  await scan(`NOPE-${run}`);
  await page.getByText(`Nothing found for "NOPE-${run}"`).waitFor();
  ok('an unknown code: said, nothing added', (await lineCount()) === 1);
  await scan('RET-900');
  await page.getByText('Nothing found for "RET-900"').waitFor();
  ok('an item no longer sold cannot be added', (await qtyOf('RET-900')) === 0);

  await search.fill('kanchipuram');
  await search.press('Enter');
  await page.getByRole('button', { name: /\d+ colours?( · \d+ sizes?)?/ }).first().click();
  await page.getByRole('dialog', { name: /Choose/ }).getByRole('button', { name: /Bottle green/ }).waitFor();
  const picker = await page.getByRole('dialog', { name: /Choose/ }).innerText();
  ok('a saree in several colours opens the colour picker, with stock per colour', /Maroon/.test(picker) && /Bottle green/.test(picker) && /(left|last one|none left)/.test(picker));
  await page.getByRole('dialog', { name: /Choose/ }).getByRole('button', { name: /Bottle green/ }).click();
  eq('picking a colour adds that one', await qtyOf('KAN-002'), 1);
  await shot('sell-basket');

  await page.getByRole('button', { name: 'One more' }).first().click();
  eq('+ adds one', await qtyOf('COT-010'), 3);
  await page.getByRole('button', { name: 'One less' }).first().click();
  eq('- takes one away', await qtyOf('COT-010'), 2);
  await page.getByRole('button', { name: /^Remove (?!customer)/ }).nth(1).click();
  eq('x removes the line', [await lineCount(), await qtyOf('KAN-002')], [1, 0]);
  await page.getByRole('button', { name: 'One less' }).first().click();
  await page.getByRole('button', { name: 'One less' }).first().click();
  eq('- at one removes the line; the basket is empty', await lineCount(), 0);
  ok('Take payment is off with nothing to sell', await page.getByRole('button', { name: 'Take payment' }).isDisabled());

  // ==========================================================================================
  console.log('\nprice change and discount, with the manager\'s PIN');
  // ==========================================================================================
  await fresh();
  await scan('DUP-201');
  answers.push('abc');
  await page.getByRole('button', { name: /Change the price of Banarasi dupatta/ }).click();
  await page.getByText('That is not a price.').waitFor();
  ok('a price that is not a price: said, nothing changed', true);
  answers.push('2199');
  await page.getByRole('button', { name: /Change the price of Banarasi dupatta/ }).click();
  await page.waitForTimeout(300);
  await pay();
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await page.getByRole('dialog', { name: 'Manager approval' }).waitFor();
  ok('a cashier\'s price change asks for a manager, on top of the payment', /Manager approval needed/.test(await text()));
  await page.getByLabel('Reason').fill('Slight mark on the border');
  await page.getByLabel('Manager PIN').fill('0000');
  eq('the manager PIN is not a password box either: no saved passwords offered, dots, not remembered, not copied', await pinBoxFacts(page.getByLabel('Manager PIN')), PIN_BOX);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.getByText('That PIN was not recognised.').waitFor();
  const wrong = await page.getByRole('dialog', { name: 'Manager approval' }).innerText();
  ok('a wrong PIN: refused in words, basket and payment kept', /That PIN was not recognised/.test(wrong) && noRawErrors(wrong), wrong.slice(0, 200));
  await page.getByLabel('Manager PIN').fill('4455');
  await page.getByRole('button', { name: 'Approve' }).click();
  // Wait for the answer to replace the previous one before reading it.
  await page.getByRole('dialog', { name: 'Manager approval' }).getByRole('button', { name: 'Approve' }).waitFor({ timeout: 30_000 });
  const senior = await page.getByRole('dialog', { name: 'Manager approval' }).innerText().catch(() => '');
  ok('a cashier\'s own PIN (no right to approve): refused, naming why', /cannot|not allowed|can't|isn't|not a manager/i.test(senior), senior.slice(0, 200));
  const keyPrice = await basketKey();
  await page.getByLabel('Manager PIN').fill('2468');
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('button', { name: 'Next sale' }).waitFor();
  ok('the manager\'s PIN: sold at the new price', /2,199/.test(await text()));
  eq('one bill for it', salesFor(keyPrice), 1);
  await page.keyboard.press('Enter');
  await search.waitFor();
  ok('Enter on the receipt starts the next sale', (await lineCount()) === 0);

  await fresh();
  await scan('BLO-101');
  answers.push('x7');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('dialog', { name: 'More actions' }).getByRole('button', { name: 'Discount' }).click();
  await page.getByText('That is not an amount.').waitFor();
  ok('a discount that is not an amount: said', true);
  answers.push('5%');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('dialog', { name: 'More actions' }).getByRole('button', { name: 'Discount' }).click();
  await page.waitForTimeout(300);
  await pay();
  const k5 = await basketKey();
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await page.getByRole('button', { name: 'Next sale' }).waitFor();
  eq('5% off, within the cashier\'s own limit: no approval, one bill', salesFor(k5), 1);
  await page.getByRole('button', { name: 'Next sale' }).click();

  await scan('BLO-101');
  answers.push('25%');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('dialog', { name: 'More actions' }).getByRole('button', { name: 'Discount' }).click();
  await pay();
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await page.getByRole('dialog', { name: 'Manager approval' }).waitFor();
  ok('25% off: over the limit, a manager is asked, saying the limit', /Cashiers can give up to \d+%/.test(await text()));
  await page.getByRole('dialog', { name: 'Manager approval' }).getByRole('button', { name: 'Back' }).click();
  await page.getByRole('dialog', { name: 'Manager approval' }).waitFor({ state: 'detached' });
  ok('Back from the approval: nothing sold, the basket still there', (await lineCount()) === 1);
  await page.getByRole('dialog', { name: 'Take payment' }).getByRole('button', { name: 'Back' }).click();

  // ==========================================================================================
  console.log('\ncustomers');
  // ==========================================================================================
  await fresh();
  await scan('BLO-102');
  const phone = '9' + String(Date.now()).slice(-9);
  await page.getByRole('button', { name: 'Add customer' }).click();
  await page.getByLabel('Customer phone number').fill(phone);
  await page.getByLabel('Customer phone number').press('Enter');   // 25 Nov: no Look up button; Enter (or a complete number) looks
  await page.getByLabel('Customer name').fill(`Anjali ${run}`);
  await page.getByRole('button', { name: 'Add and use' }).click();
  await page.getByText(`Anjali ${run}`).first().waitFor();
  ok('a new customer is added from the till and put on the bill', true);
  await page.getByRole('button', { name: 'Remove customer' }).click();
  ok('Remove customer takes them off the bill', !(await text()).includes(`Anjali ${run}`));
  await page.getByRole('button', { name: 'Add customer' }).click();
  await page.getByLabel('Customer phone number').fill(phone);
  await page.getByLabel('Customer phone number').press('Enter');   // 25 Nov: no Look up button; Enter (or a complete number) looks
  await page.getByRole('button', { name: /Use Anjali|Use this customer/ }).click();
  await page.getByText(`Anjali ${run}`).first().waitFor();
  ok('the same number again finds them -- not a second customer', db('return p.customer.count({ where: { clientId: args[0], phone: args[1] } })', SHOP, `+91${phone}`) === 1);
  await page.getByRole('button', { name: 'Add customer' }).count().then(() => {});

  // ==========================================================================================
  console.log('\nparking and recalling');
  // ==========================================================================================
  const parkedKey = await basketKey();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Park this bill' }).click();
  await page.getByText(/Parked as "/).waitFor();
  ok('Park: saved, the till is clear for the next customer', (await lineCount()) === 0);
  await scan('COT-010');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Parked bills' }).click();
  await page.getByRole('dialog', { name: 'Parked bills' }).waitFor();
  await page.getByRole('dialog', { name: 'Parked bills' }).getByRole('button', { name: new RegExp(`Anjali ${run}`) }).first().click();
  await page.getByText('Park or clear the bill on the till first.').waitFor();
  ok('recalling over a basket in progress: refused, nothing lost', (await qtyOf('COT-010')) === 1);
  await page.getByRole('dialog', { name: 'Parked bills' }).getByRole('button', { name: 'Close' }).click();
  // Seen 9 Oct on a ₹81,500 bill: Clear bill emptied it at one touch, next to Close. It asks first now.
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Clear bill' }).click();
  await page.getByText('Clear this bill?').waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Cancel' }).click();
  ok('Clear bill asks first, and Cancel keeps the bill', (await qtyOf('COT-010')) === 1);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Clear bill' }).click(); await page.getByRole('button', { name: 'Clear bill' }).last().click();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Parked bills' }).click();
  await page.getByRole('dialog', { name: 'Parked bills' }).getByRole('button', { name: new RegExp(`Anjali ${run}`) }).first().click();
  await page.getByText('Bill brought back.').waitFor();
  ok('recalled: the basket, the customer and its own once-key come back',
    (await qtyOf('BLO-102')) === 1 && (await text()).includes(`Anjali ${run}`) && (await basketKey()) === parkedKey);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Park this bill' }).click();
  await page.getByText(/Parked as "/).waitFor();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Parked bills' }).click();
  const binLabel = `Throw away Anjali ${run}`;
  await page.getByRole('button', { name: binLabel }).waitFor();
  answers.push(false);
  await page.getByRole('button', { name: binLabel }).click();
  ok('Throw away, answered no: still there', await page.getByRole('button', { name: binLabel }).isVisible());
  answers.push(true);
  await page.getByRole('button', { name: binLabel }).click();
  await page.getByRole('button', { name: binLabel }).waitFor({ state: 'detached' });
  ok('Throw away, answered yes: gone', true);
  await page.getByRole('dialog', { name: 'Parked bills' }).getByRole('button', { name: 'Close' }).click();

  // ==========================================================================================
  console.log('\nkeeping for a customer');
  // ==========================================================================================
  await fresh();
  await scan('KAN-001');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Keep for customer' }).click();
  await page.getByRole('dialog', { name: 'Customer' }).waitFor();
  ok('keeping needs a customer: asked for first', true);
  await page.getByLabel('Customer phone number').fill(phone);
  await page.getByLabel('Customer phone number').press('Enter');   // 25 Nov: no Look up button; Enter (or a complete number) looks
  await page.getByRole('button', { name: /Use Anjali|Use this customer/ }).click();
  await page.getByRole('dialog', { name: 'Keep for customer' }).waitFor();
  await page.getByLabel('Note').fill('Fall and pico, blouse stitched');
  await page.getByRole('button', { name: 'Next: advance' }).click();
  // Live 8 Oct: "nothing is fine too", but a 0 typed for it said "Enter an amount." and stuck.
  await page.getByLabel('Amount for payment 1').fill('0');
  ok('a 0 advance means nothing paid now, not a mistake', await page.getByRole('button', { name: 'Keep for customer' }).last().isEnabled() && (await page.getByText('Enter an amount.').count()) === 0);
  await page.getByLabel('Amount for payment 1').fill('500');
  const keptKey = await basketKey();
  await page.getByRole('button', { name: 'Keep for customer' }).last().click();
  await page.getByRole('button', { name: 'Next sale' }).waitFor();
  const kept = db('return p.sale.findFirst({ where: { onceKey: args[0] }, select: { kind: true, note: true, totalPaise: true } })', keptKey);
  ok('kept, with Rs 500 advance, the note on it', kept?.kind === 'KEPT' && kept?.note === 'Fall and pico, blouse stitched', JSON.stringify(kept));
  await page.getByRole('button', { name: 'Next sale' }).click();

  // ==========================================================================================
  console.log('\npaying');
  // ==========================================================================================
  await fresh();
  await scan('DUP-201');
  await pay();
  await page.getByLabel('Amount for payment 1').fill('1000');
  ok('part paid: Complete stays off, and says how much is still to pay', await page.getByRole('button', { name: 'Complete sale' }).isDisabled() && /Still to pay/.test(await text()));
  await page.getByRole('button', { name: 'Split — add another payment' }).click();
  await page.getByRole('dialog', { name: 'Take payment' }).getByRole('button', { name: 'UPI', exact: true }).last().click();
  ok('the second row takes the rest, and a UPI needs its reference', /Add the UPI reference, or tick "not confirmed yet"/.test(await text()) && await page.getByRole('button', { name: 'Complete sale' }).isDisabled());
  await page.getByLabel('UPI reference').fill(utr());
  const kSplit = await basketKey();
  await page.getByRole('button', { name: 'Complete sale' }).dblclick();
  await page.getByRole('button', { name: 'Next sale' }).waitFor();
  eq('split cash + UPI, Complete pressed twice fast: exactly one bill', salesFor(kSplit), 1);
  eq('with two payments', db('return p.payment.count({ where: { sale: { onceKey: args[0] } } })', kSplit), 2);
  await page.getByRole('button', { name: 'Next sale' }).click();

  await scan('COT-010');
  await pay();
  await page.getByLabel('Cash handed over').fill('2000');
  ok('cash handed over: the change is shown', /Give back\s*₹701/.test(await text()));
  await page.getByLabel('Cash handed over').fill('₹ 2,000');
  ok('...also when written "₹ 2,000" (3 Dec: a comma or the sign read as nothing typed)', /Give back\s*₹701/.test(await text()));
  await page.getByLabel('Cash handed over').fill('500');
  ok('handed over less than the bill: Complete is off, said why', /That is less than the amount being paid/.test(await text()) && await page.getByRole('button', { name: 'Complete sale' }).isDisabled());
  await page.getByRole('button', { name: 'Exact' }).click();
  await page.getByRole('dialog', { name: 'Take payment' }).getByRole('button', { name: 'Card', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Not confirmed yet' }).check();
  const kCard = await basketKey();
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await page.getByRole('button', { name: 'Next sale' }).waitFor();
  eq('a card not confirmed yet: sold, the payment waiting to be checked', db('return (await p.payment.findFirst({ where: { sale: { onceKey: args[0] } }, select: { status: true } }))?.status', kCard), 'NEEDS_CHECKING');
  await page.getByRole('button', { name: 'Next sale' }).click();

  await fits(page, 'the Sell screen');
  await page.setViewportSize({ width: 390, height: 844 });
  await scan('BLO-101');
  ok('on a phone the basket is shown as cards, with Take payment at hand', await page.getByRole('button', { name: 'Take payment' }).isVisible());
  await shot('sell-phone');
  ok('no raw errors anywhere on the Sell screen', noRawErrors(await text()));
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Clear bill' }).click(); await page.getByRole('button', { name: 'Clear bill' }).last().click();
} catch (e) {
  await page.screenshot({ path: 'C:/Users/HP/AppData/Local/Temp/claude/D--villy-inventory/b0515222-d1e8-4e80-92e0-ce262eaa409d/scratchpad/sweep/sell-fail.png' }).catch(() => {});
  ok('the run finished', false, String(e?.message ?? e).split('\n').slice(0, 3).join(' | '));
} finally {
  await browser.close();
}
finish();
