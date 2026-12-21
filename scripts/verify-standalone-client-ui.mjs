/**
 * verify-standalone-client-ui -- a new client with POS only (no Inventory, no CRM), from being set up to closing the
 * first day, all by clicks on the real local till (21 Dec, owner: "test a standalone client, everything").
 *
 * Set up on /setup; the owner's email and link; a till with nothing to sell says what to do; items typed, brought in from
 * Excel (a bad sheet first), a design in colours and sizes; labels; shop details, GST, UPI; a manager and a cashier; the
 * drawer; then a day: cash with change, UPI, split with card, a discount, a bigger one with the manager's PIN, a new
 * customer, a parked bill, goods kept with an advance and handed over, a return, an exchange. Every figure is worked out
 * here on its own and compared with the bills, the stock, the drawer, the day close, the reports and the accountant's sheet.
 *
 *     POS_PLATFORM_KEY=... DEV_MAIL_FILE=... DATABASE_URL=<the local test database>
 *       node scripts/verify-standalone-client-ui.mjs [screenshot-folder]        KEEP=1 leaves the shop
 */
import fs from 'node:fs';
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, db, ok, eq, finish, utr, noRawErrors, answerAsked, eventually } from './lib/pos.mjs';

const SHOTS = process.argv[2] ?? null;
const run = Date.now().toString(36), SHOP = `standalone-${run}`;
const OWNER = `owner-${run}@standalone.test`, PW = `test-pass-${run}`, PIN = { Anjali: '4826', Meena: '7391', Ravi: '6284' };
const CUST = `9${String(Date.now()).slice(-9)}`;
/** The last character of a GSTIN is a check digit. */
const gstin = f => { const C = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'; let t = 0; [...f].forEach((c, i) => { const v = C.indexOf(c) * (i % 2 ? 2 : 1); t += Math.floor(v / 36) + (v % 36); }); return f + C[(36 - (t % 36)) % 36]; };
const rs = n => `₹${n.toLocaleString('en-IN')}`;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
const p = await ctx.newPage();
const answers = answerAsked(p);
const broke = [];
p.on('pageerror', e => broke.push(e.message));
p.on('response', r => { if (r.status() >= 500) broke.push(`${r.status()} ${r.url()}`); });
const text = () => p.locator('body').innerText();
const shot = async n => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }); };
const go = async path => { await p.goto(WEB + path, { waitUntil: 'load' }); await p.locator('header').first().waitFor({ timeout: 20_000 }); };
const see = (t, ms = 12_000) => p.getByText(t, { exact: false }).first().waitFor({ timeout: ms }).then(() => true, () => false);
const btn = (name, exact = false) => p.getByRole('button', { name, exact });
const lines = () => p.evaluate(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).reduce((n, l) => n + l.qty, 0));
const next = () => btn(/^(Next|Skip — no staff)/).click();
const stock = code => db('return (await p.item.findFirst({ where: { clientId: args[0], code: args[1] }, select: { cachedQty: true } }))?.cachedQty', SHOP, code);
const lastBill = () => db('return p.sale.findFirst({ where: { clientId: args[0] }, orderBy: { createdAt: "desc" }, select: { id: true, invoiceNo: true, totalPaise: true, status: true, payments: { select: { method: true, amountPaise: true } } } })', SHOP);

async function person(name) {
  if ((await p.locator('header').first().innerText()).split('\n').includes(name)) return;
  await btn('Sign out', true).click();
  await btn(new RegExp(name)).first().click();
  for (const d of PIN[name]) await p.locator('.who-key', { hasText: new RegExp(`^${d}$`) }).click();
  await p.locator('header').first().getByText(name, { exact: true }).waitFor({ timeout: 15_000 });
}
async function scan(code) {
  const before = await lines();
  await p.getByLabel('Find an item').fill(code); await p.getByLabel('Find an item').press('Enter');
  await eventually(async () => (await lines()) > before, 10_000);
}
async function pay(rows) {
  await btn('Take payment').click();
  const box = p.getByRole('dialog', { name: 'Take payment' }); await box.waitFor();
  for (const [i, r] of rows.entries()) {
    if (i > 0) await box.getByRole('button', { name: /^Split/ }).click();
    if (r.amount) await box.getByLabel(`Amount for payment ${i + 1}`).fill(String(r.amount));
    await box.getByRole('group').nth(i).getByRole('button', { name: r.method }).click();
    if (r.method === 'UPI') await box.getByLabel('UPI reference').last().fill(utr());
    if (r.method === 'Card') { await box.getByLabel('Card last 4 digits').fill('4242'); const ap = box.getByLabel('Card approval code'); if (await ap.count()) await ap.fill('123456'); }
    if (r.tendered) await box.getByLabel(/Cash handed over/).fill(String(r.tendered));
  }
  return box;
}
async function complete(box, manager) {
  await box.locator('button[type=submit]').click();
  if (manager) await approve(manager);
  await btn(/^Next sale/).waitFor({ timeout: 20_000 });
  const b = lastBill();
  return { ...b, total: b.totalPaise / 100, screen: await text() };
}
async function approve(why) {
  const a = p.getByRole('dialog', { name: 'Manager approval' }); await a.waitFor({ timeout: 15_000 });
  const reason = a.getByLabel('Reason'); if (await reason.count() && !(await reason.inputValue())) await reason.fill(why);
  await a.getByLabel('Manager PIN').fill(PIN.Meena); await a.locator('button[type=submit]').click();
}
const done = () => btn(/^Next sale/).click();

console.log('\nverify-standalone-client-ui\n');
try {
  console.log('setting up the client');
  await p.goto(`${WEB}/setup`, { waitUntil: 'load' });
  await p.getByLabel('Shop id').fill(SHOP); await p.getByLabel('Name on the bill').fill('Anjali Cottons'); await p.getByLabel('Address').fill('4-12 Bazaar Street, Chirala 523155'); await next();
  await p.getByLabel('Owner name').fill('Anjali'); await p.getByLabel('Owner email or phone').fill(OWNER); await next(); await next();
  await p.getByLabel('ScaleEzy setup key').fill(process.env.POS_PLATFORM_KEY); await btn('Create the shop').click();
  ok('the shop is made', await p.getByRole('heading', { name: 'Anjali Cottons is ready' }).waitFor({ timeout: 60_000 }).then(() => true, () => false));
  ok('the owner\'s card says computer or tablet, never a phone to bill on', !/tablet or phone/.test(await text()));
  const mail = fs.readFileSync(process.env.DEV_MAIL_FILE, 'utf8').trim().split('\n').map(l => JSON.parse(l)).find(m => m.to === OWNER);
  ok('the owner is emailed a link, and told the till opens on the shop\'s computer or tablet', /\/welcome#/.test(mail?.text ?? '') && /shop's computer or tablet/.test(mail.text) && !/tablet or phone/.test(mail.text), mail?.text);
  // Too many tries from one computer, or no internet: the link is not to blame, and must not be called dead.
  await p.route('**/auth/welcome/info', r => r.fulfill({ status: 429, json: { success: false, message: 'Too many tries from this device. Wait a few minutes and try again.' } }));
  await p.goto(/https?:\/\/\S+\/welcome#\S+/.exec(mail.text)[0].replace(/^https?:\/\/[^/]+/, WEB));
  ok('told to wait: the page says the link still works, not that it cannot be used', await see('The link still works.') && !/cannot be used/.test(await text())); await shot('sa-0-wait');
  await p.unroute('**/auth/welcome/info'); await btn('Try again').click();
  await p.locator('#new-password').fill(PW); await p.locator('#again-password').fill(PW); await p.locator('#new-pin').fill(PIN.Anjali);
  await p.getByRole('form', { name: 'Set up your sign-in' }).locator('button[type=submit]').click();
  await p.waitForURL(u => !u.pathname.startsWith('/welcome'), { timeout: 20_000 });
  ok('password and PIN chosen: straight into the till', await p.locator('header').first().getByText('Anjali Cottons').waitFor({ timeout: 20_000 }).then(() => true, () => false));

  console.log('\nan empty shop');
  await go('/sell');
  ok('Sell says there is nothing to sell yet, and what to do', await see('Nothing to sell yet.') && await p.getByRole('link', { name: 'Add an item' }).isVisible() && await p.getByRole('link', { name: 'Import from Excel' }).isVisible());
  await shot('sa-1-empty');
  await go('/orders'); await see('No orders yet');
  ok('Orders does not speak of an Inventory this shop does not have', !/Inventory/.test(await text()));

  console.log('\nproducts');
  await go('/sell'); await p.getByRole('link', { name: 'Add an item' }).click();
  const form = p.getByRole('form', { name: 'Add item' });
  ok('"Add an item" opens the form itself', await form.waitFor({ timeout: 10_000 }).then(() => true, () => false));
  for (const [f, v] of [['Code', 'KUR-001'], ['Name', 'Cotton kurta'], ['Price', '799'], ['GST %', '5'], ['HSN', '6211'], ['Barcode', '8901234500101'], ['How many', '10']]) await form.getByLabel(f, { exact: true }).fill(v);
  await btn('Save item').click();
  ok('a product typed in is listed with its price and count', await see('Cotton kurta added.') && await see('10 left'));
  await shot('sa-2-items');
  await go('/connections');
  const sheet = rows => ({ name: 'stock.csv', mimeType: 'text/csv', buffer: Buffer.from('\uFEFFcode,name,price,gst,hsn,barcode,qty,colour,size,group\r\n' + rows.join('\r\n') + '\r\n') });
  const dup = ['Red,M', 'Red,L', 'Blue,M', 'Blue,L'].map((v, i) => `DUP-${i + 1},Silk dupatta,450,5,6214,,5,${v},DUP-10`);
  await p.getByLabel('Item file').setInputFiles(sheet([...dup, 'SAR-010,Kanchi saree,,5,5007,,3,Maroon,Free,']));
  await p.locator('[data-import-check]').waitFor({ timeout: 20_000 });
  const bad = await p.locator('[data-import-check]').innerText();
  ok('a sheet with a missing price: says which row, and offers no import', /SAR-010|row 6|Row 6/i.test(bad) && (await btn(/^Import \d/).count()) === 0, bad);
  await shot('sa-3-import-bad');
  await p.getByLabel('Item file').setInputFiles(sheet([...dup, 'SAR-010,Kanchi saree,2499,5,5007,,3,Maroon,Free,']));
  await btn('Import 5 items').click();
  ok('the corrected sheet: five items in', await see('5 items saved.') && db('return p.item.count({ where: { clientId: args[0], active: true } })', SHOP) === 6);
  await go('/labels'); await p.getByLabel('Find an item to label').fill('kurta');
  await btn('Add Cotton kurta to the labels').click();
  ok('a barcode label can be made for it', await p.getByLabel(/^Barcode 8901234500101/).first().waitFor({ timeout: 8000 }).then(() => true, () => false));

  console.log('\nsettings and staff');
  await go('/settings');
  const shopBox = p.getByRole('region', { name: 'Shop details' });
  await shopBox.getByLabel('Phone').fill('9440012345'); await shopBox.getByLabel('Line at the bottom of the bill').fill('Exchange in 7 days with this bill.');
  await shopBox.getByRole('button', { name: 'Save', exact: true }).click();
  ok('shop details saved', await eventually(() => db('return (await p.shopSettings.findUnique({ where: { clientId: args[0] } })).receiptFooter', SHOP) === 'Exchange in 7 days with this bill.', 8000));
  const upi = p.getByRole('region', { name: 'UPI payments' });
  await upi.getByLabel('UPI ID').fill('anjalicottons@okhdfcbank'); await upi.getByRole('button', { name: 'Save', exact: true }).click();
  ok('UPI ID saved', await eventually(() => db('return (await p.shopSettings.findUnique({ where: { clientId: args[0] } })).upiId', SHOP) === 'anjalicottons@okhdfcbank', 8000));
  await go('/staff');
  for (const [name, role] of [['Meena', 'Manager'], ['Ravi', 'Cashier']]) {
    await btn('Add person').click();
    const f = p.getByRole('form', { name: 'Add person' });
    await f.getByLabel('Name', { exact: true }).fill(name); await f.getByRole('button', { name: role, exact: true }).click(); await f.getByLabel('PIN', { exact: true }).fill(PIN[name]);
    await f.getByRole('button', { name: 'Add', exact: true }).click(); await f.waitFor({ state: 'detached', timeout: 10_000 });
  }
  eq('a manager and a cashier added', db('return (await p.user.findMany({ where: { clientId: args[0] }, orderBy: { name: "asc" }, select: { name: true } })).map(u => u.name)', SHOP), ['Anjali', 'Meena', 'Ravi']);

  console.log('\nthe day: the cashier opens the drawer');
  await person('Ravi');
  await go('/shift'); await p.getByLabel('Opening cash').fill('1000'); await btn('Open shift', true).click();
  ok('the drawer is open with ₹1,000', await see('Float counted in'));
  await go('/items');
  ok('a cashier cannot change the products', /Only the owner/.test(await text()) || await see('Only the owner'));

  console.log('\nselling');
  await go('/sell');
  let cash = 1000, sales = 0, returns = 0;
  await scan('8901234500101'); await scan('8901234500101');
  let box = await pay([{ method: 'Cash', tendered: 2000 }]);
  let b1 = await complete(box);
  eq('two by barcode, cash ₹2,000 given', b1.total, 1598); ok('the change is said: ₹402', b1.screen.includes('₹402'));
  ok('the bill is the shop\'s own: name, address, phone, its last line', ['Anjali Cottons', '4-12 Bazaar Street', '9440012345', 'Exchange in 7 days'].every(t => b1.screen.includes(t)));
  ok('a shop with no GSTIN: a plain bill, no GST on it, nothing technical', !/GSTIN|CGST|TAX INVOICE/i.test(b1.screen) && noRawErrors(b1.screen), b1.screen.slice(0, 1500));
  await shot('sa-4-bill'); cash += 1598; sales += 1598; await done();

  await scan('SAR-010');
  const pbox = await pay([{ method: 'UPI' }]);
  ok('UPI shows a QR to the shop\'s own UPI ID, for the exact amount', await pbox.locator('img, svg, canvas').first().isVisible() && /₹2,499/.test(await pbox.innerText()));
  await shot('sa-5-upi'); eq('a saree by UPI', (await complete(pbox)).total, 2499); sales += 2499; await done();

  await p.getByLabel('Find an item').fill('dupatta');
  const row = p.locator('#item-matches button').first(); await row.waitFor({ timeout: 10_000 });
  ok('one row for the design: 2 colours, 2 sizes', /2 colours · 2 sizes/.test(await row.innerText()), await row.innerText());
  await row.click(); await p.getByRole('dialog', { name: /Choose Silk dupatta/ }).getByRole('button', { name: /Red.*M/ }).first().click();
  await scan('KUR-001');
  eq('dupatta and kurta, ₹500 cash and the rest by card', (await complete(await pay([{ method: 'Cash', amount: 500 }, { method: 'Card', amount: 749 }]))).total, 1249); cash += 500; sales += 1249; await done();

  await scan('KUR-001'); answers.push('10%'); await p.keyboard.press('F8'); await p.waitForTimeout(600);
  const b4 = await complete(await pay([{ method: 'Cash' }]));
  eq('10% off by the cashier alone', b4.total, 719); cash += 719; sales += 719; await done();
  await scan('KUR-001'); answers.push('20%'); await p.keyboard.press('F8'); await p.waitForTimeout(600);
  const b5 = await complete(await pay([{ method: 'Cash' }]), 'Regular customer');
  eq('20% off: with the manager\'s PIN', b5.total, 639); cash += 639; sales += 639; await done();

  await scan('DUP-1'); await p.keyboard.press('F9'); await p.waitForTimeout(500);
  if (await p.locator('.ask-panel').count()) await p.locator('.ask-panel button[type=submit]').click();
  ok('a bill parked: the till is free', await eventually(async () => (await lines()) === 0, 8000));
  await p.keyboard.press('F10'); await p.getByRole('dialog', { name: 'Parked bills' }).getByRole('button').nth(1).click();
  ok('and taken back', await eventually(async () => (await lines()) === 1, 8000));
  await btn('Add customer').click(); await p.getByLabel('Customer phone number').fill(CUST); await p.getByLabel('Customer name').waitFor({ timeout: 10_000 });
  const sheetText = await p.getByRole('dialog', { name: 'Customer' }).innerText();
  ok('a new customer: no word of Inventory', !/Inventory/.test(sheetText), sheetText);
  await p.getByLabel('Customer name').fill('Lakshmi'); await btn('Add and use').click(); await p.getByLabel('Customer phone number').waitFor({ state: 'detached' });
  const b7 = await complete(await pay([{ method: 'Cash' }]));
  eq('sold to a new customer', b7.total, 450); cash += 450; sales += 450; await done();

  console.log('\ngoods kept, with an advance');
  await scan('SAR-010'); await btn('Add customer').click(); await p.getByLabel('Customer phone number').fill(CUST); await btn(/^Use /).click(); await p.getByLabel('Customer phone number').waitFor({ state: 'detached' });
  await btn('More', true).click(); await p.getByRole('dialog', { name: 'More actions' }).getByRole('button', { name: /Keep for/ }).click();
  await p.getByRole('dialog', { name: 'Keep for customer' }).getByLabel('Note').fill('Fall and pico'); await btn('Next: advance').click();
  box = p.getByRole('dialog', { name: 'Take payment' }); await box.waitFor(); await box.getByLabel('Amount for payment 1').fill('1000'); await box.getByRole('group').first().getByRole('button', { name: 'Cash' }).click();
  const kept = await complete(box); eq('₹2,499 saree kept, ₹1,000 now', [kept.total, kept.payments[0].amountPaise], [2499, 100000]); cash += 1000; sales += 2499; await done();
  await go(`/orders/${kept.id}`); await btn('Mark ready').click(); await see('Marked ready.');
  await btn('Take payment', true).click(); box = p.getByRole('dialog', { name: 'Take payment' }); await box.waitFor(); await box.getByRole('button', { name: 'UPI' }).first().click(); await box.getByLabel('UPI reference').fill(utr()); await box.locator('button[type=submit]').click();
  await box.waitFor({ state: 'detached', timeout: 15_000 }); await btn('Hand over').click();
  ok('the rest by UPI, and handed over', await eventually(() => db('const s = await p.sale.findUnique({ where: { id: args[0] } }); return s.fulfilment + " " + s.status', kept.id) === 'HANDED_OVER COMPLETED', 10_000), db('const s = await p.sale.findUnique({ where: { id: args[0] } }); return s.fulfilment + " " + s.status', kept.id));

  console.log('\ncoming back');
  await go(`/bills/${b1.id}/return`); await p.getByLabel('Scan the piece coming back').fill('8901234500101'); await btn('Add', true).click(); await btn('Wrong size').click();
  await btn('Cash', true).click(); await btn('Record return').click(); await approve('Wrong size');
  await p.waitForURL(/\/returns\//, { timeout: 20_000 }); await see('Credit note');
  ok('one kurta back for cash: a credit note', /CN\//.test(await text()) && (await text()).includes('₹799')); await shot('sa-6-credit-note'); cash -= 799; returns += 799;
  await go(`/bills/${b7.id}/exchange`); await p.getByLabel('Scan the piece coming back').fill('DUP-1'); await btn('Add', true).click(); await btn('Changed mind').click();
  const want = p.getByPlaceholder(/Scan|code or name/i).last(); await want.fill('KUR-001'); await want.press('Enter');
  await btn('Take ₹349').click();
  box = p.getByRole('dialog', { name: 'Take payment' }); if (await box.waitFor({ timeout: 6000 }).then(() => true, () => false)) { await box.getByRole('button', { name: 'Cash' }).first().click(); await box.locator('button[type=submit]').click(); }
  if (await p.getByRole('dialog', { name: 'Manager approval' }).waitFor({ timeout: 5000 }).then(() => true, () => false)) await approve('Changed mind');
  ok('a dupatta for a kurta: ₹349 more', await eventually(() => db('return p.return.count({ where: { clientId: args[0], exchangeSaleId: { not: null } } })', SHOP) === 1, 15_000)); cash += 349; sales += 799; returns += 450;

  console.log('\nstock, worked out here and compared');
  eq('kurta 10 - 2 - 1 - 1 - 1 + 1 - 1', stock('KUR-001'), 5); eq('saree 3 - 1 - 1', stock('SAR-010'), 1); eq('red M dupatta 5 - 1 - 1 + 1', stock('DUP-1'), 4); eq('the other three untouched', [stock('DUP-2'), stock('DUP-3'), stock('DUP-4')], [5, 5, 5]);

  console.log('\nthe drawer and the day');
  await go('/shift'); await btn('Cash out').click(); let d = p.getByRole('dialog', { name: 'Cash out' }); await d.getByLabel('Amount').fill('200'); await d.getByLabel('What for').fill('Tea and auto'); await d.getByRole('button', { name: 'Record' }).click();
  if (await p.getByRole('dialog', { name: 'Manager approval' }).waitFor({ timeout: 4000 }).then(() => true, () => false)) await approve('Tea and auto');
  await d.waitFor({ state: 'detached', timeout: 10_000 }); cash -= 200;
  await p.waitForTimeout(1200); await btn('Close shift').click(); d = p.getByRole('dialog', { name: 'Close shift' }); await d.getByLabel('Counted cash').fill(String(cash)); await d.getByRole('button', { name: 'Close shift' }).click();
  const closed = p.getByRole('dialog', { name: 'Shift closed' });
  ok(`the drawer is exactly ${rs(cash)}, to the rupee`, await closed.waitFor({ timeout: 15_000 }).then(async () => /match|exact|nothing over|No difference|₹0/i.test(await closed.innerText()), () => false), await text().then(t => t.slice(-700)));
  await shot('sa-7-shift-closed'); await btn('Done').click();
  await person('Anjali'); await go('/day-close'); await see('Net sales');
  const day = await text();
  ok(`the day: ${rs(sales)} sold, ${rs(returns)} back`, new RegExp(`Net sales\\s+${rs(sales)}\\s`).test(day) && new RegExp(`Returns \\(2\\)\\s+${rs(returns)}`).test(day) && day.includes(rs(cash)), day.slice(0, 900));
  ok('...and no GST line for a shop with no GSTIN', !/GST/.test(day)); await shot('sa-8-day');
  await btn('Close the day', true).click(); if (await p.locator('.ask-panel').waitFor({ timeout: 3000 }).then(() => true, () => false)) await p.locator('.ask-panel button[type=submit]').click();
  ok('the day is closed', await eventually(() => db('return p.dayClose.count({ where: { clientId: args[0] } })', SHOP) === 1, 10_000));

  console.log('\nwhat the owner sees afterwards');
  await go('/reports'); await see('By cashier'); await p.waitForTimeout(800); const rep = await text();
  ok('Reports: the same sales, what is left after returns, eight bills', rep.includes(rs(sales)) && rep.includes(`${rs(sales - returns)} after ${rs(returns)} of returns`) && /Bills\s+8/.test(rep), rep.slice(0, 900)); ok('no GST for a shop with no GSTIN', !/CGST/.test(rep)); await shot('sa-9-reports');
  await go('/items'); ok('the saree shows as running low', await btn(/^Low \(1\)/).or(p.getByRole('radio', { name: 'Low (1)' })).first().waitFor({ timeout: 8000 }).then(() => true, () => false));
  await go('/activity'); await see('Manager approved'); const act = await text(); ok('Activity has the approvals, by name', /Meena approved/.test(act) && noRawErrors(act)); ok('no action shows as a raw code', !/\b[a-z]+[._][a-z_]+\b/.test((act.split('newest first.')[1] ?? '').replace(/stock\.csv/g, '')), (act.match(/\b[a-z]+[._][a-z_]+\b/g) ?? []).join());
  await go('/connections'); const [file] = await Promise.all([p.waitForEvent('download', { timeout: 20_000 }), btn('Download CSV').click()]);
  const csv = fs.readFileSync(await file.path(), 'utf8'); ok('the accountant\'s sheet has all eight bills and both credit notes', (csv.match(/INV\//g) ?? []).length >= 8 && (csv.match(/CN\//g) ?? []).length >= 2, csv.slice(0, 600));

  console.log('\ntomorrow morning');
  await go('/more'); answers.push(true); await btn('Close the till on this device').click(); await p.getByRole('heading', { name: 'Open the till' }).waitFor({ timeout: 10_000 });
  await p.getByLabel('Email or phone').fill(OWNER); await p.getByLabel('Password', { exact: true }).fill(PW); await btn('Open the till').click();
  ok('the owner opens the till again with email and password', await p.locator('header').first().getByText('Anjali Cottons').waitFor({ timeout: 20_000 }).then(() => true, () => false));

  console.log('\nlater: the shop registers for GST');
  await go('/settings');
  const det = p.getByRole('region', { name: 'Shop details' });
  await det.getByLabel('GSTIN').fill('37AABCU9603R1ZV'); await det.getByRole('button', { name: 'Save', exact: true }).click(); await p.waitForTimeout(900);
  const wrong = await text(), saved = () => db('return (await p.shopSettings.findUnique({ where: { clientId: args[0] } })).gstin', SHOP);
  if (!saved()) { ok('a GSTIN with a wrong last character is refused in words', /mistyped|check|not right|15/i.test(wrong), wrong.slice(0, 400)); }
  const good = gstin('37AABCU9603R1Z');
  await det.getByLabel('GSTIN').fill(good); await det.getByRole('button', { name: 'Save', exact: true }).click();
  ok('the GSTIN is saved', await eventually(() => saved() === good, 8000));
  await go('/sell'); await scan('KUR-001');
  const g = await complete(await pay([{ method: 'Cash' }]));
  ok('from now on a tax invoice: GSTIN, CGST and SGST, the price unchanged', g.total === 799 && /TAX INVOICE/i.test(g.screen) && g.screen.includes(good) && /CGST/.test(g.screen) && /SGST/.test(g.screen), g.screen.slice(0, 1500)); await shot('sa-10-tax-invoice'); await done();
  await go('/reports'); await see('By cashier'); ok('and Reports has the GST table now', /CGST/.test(await text()));

  console.log('\nthe last piece');
  await go('/sell'); await scan('SAR-010'); await p.getByRole('button', { name: 'One more' }).click(); await p.waitForTimeout(500);
  const over = await text(); await shot('sa-11-last-piece');
  const s2 = await complete(await pay([{ method: 'Cash' }]));
  ok('two sold where the count says one: the sale goes through (the shop may have miscounted)', s2.total === 4998, over.slice(0, 700));
  ok('and the count goes below nothing, to be corrected, never hidden', stock('SAR-010') === -1, String(stock('SAR-010'))); await done();
  await go('/items'); await p.getByRole('radio', { name: /Out of stock \(1\)/ }).click(); await p.waitForTimeout(700);
  await btn('Stock', true).first().click(); const sp = p.getByRole('region', { name: /Stock for Kanchi saree/ });
  await sp.getByRole('radio', { name: /Count/i }).click(); await sp.getByLabel('Pieces').fill('4'); await sp.getByRole('button', { name: 'Save', exact: true }).click();
  ok('counted again: 4', await eventually(() => stock('SAR-010') === 4, 8000), String(stock('SAR-010')));

  console.log('\na forgotten password');
  await go('/more'); answers.push(true); await btn('Close the till on this device').click(); await btn(/Forgot your password/).click();
  await p.getByLabel(/Email/).first().fill(OWNER); await p.locator('button[type=submit]').first().click();
  const mails = () => fs.readFileSync(process.env.DEV_MAIL_FILE, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(m => m.to === OWNER && m.kind === 'reset');
  ok('a link comes by email', await eventually(() => mails().length > 0, 12_000), (await text()).slice(-400));
  await p.goto(/https?:\/\/\S+\/reset#\S+/.exec(mails().at(-1).text)[0].replace(/^https?:\/\/[^/]+/, WEB));
  await p.locator('#new-password').fill(`${PW}-2`); await p.locator('#again-password').fill(`${PW}-2`); await p.locator('form button[type=submit]').click();
  ok('a new password, and in again', await p.locator('header').first().getByText('Anjali Cottons').waitFor({ timeout: 15_000 }).then(() => true, async () => {
    await p.goto(`${WEB}/`); await p.getByLabel('Email or phone').fill(OWNER); await p.getByLabel('Password', { exact: true }).fill(`${PW}-2`); await btn('Open the till').click();
    return p.locator('header').first().getByText('Anjali Cottons').waitFor({ timeout: 15_000 }).then(() => true, () => false); }));

  console.log('\na second client, whose owner has a phone number and no email');
  let q = await (await browser.newContext({ viewport: { width: 1366, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] })).newPage();
  await q.goto(`${WEB}/setup`, { waitUntil: 'load' }); const qn = () => q.getByRole('button', { name: /^(Next|Skip — no staff)/ }).click();
  await q.getByLabel('Shop id').fill(`${SHOP}-b`); await q.getByLabel('Name on the bill').fill('Bhavani Sarees'); await qn();
  const ph = `8${String(Date.now()).slice(-9)}`; await q.getByLabel('Owner name').fill('Bhavani'); await q.getByLabel('Owner email or phone').fill(ph); await qn(); await qn();
  await q.getByLabel('ScaleEzy setup key').fill(process.env.POS_PLATFORM_KEY); await q.getByRole('button', { name: 'Create the shop' }).click(); await q.getByRole('heading', { name: 'Bhavani Sarees is ready' }).waitFor({ timeout: 60_000 });
  ok('no email: the link is there to copy or send on WhatsApp', await q.getByRole('link', { name: 'Send on WhatsApp' }).isVisible() && await q.getByRole('button', { name: 'Copy link' }).isVisible());
  if (SHOTS) await q.screenshot({ path: `${SHOTS}/sa-12-phone-owner.png`, fullPage: true });
  await q.getByRole('button', { name: 'Copy link' }).click(); const l2 = await q.evaluate(() => navigator.clipboard.readText());
  // The link came on WhatsApp, so it is opened on the owner's phone (21 Dec, owner: it should open there).
  const mob = await (await browser.newContext({ viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36' })).newPage();
  await mob.goto(l2.replace(/^https?:\/\/[^/]+/, WEB)); await mob.locator('#new-password').waitFor({ timeout: 15_000 });
  if (SHOTS) await mob.screenshot({ path: `${SHOTS}/sa-13-phone-link.png` });
  await mob.locator('#new-password').fill(PW); await mob.locator('#again-password').fill(PW); await mob.locator('#new-pin').fill('5937'); await mob.locator('form button[type=submit]').click();
  await mob.getByText('all set').first().waitFor({ timeout: 15_000 }); const mt = await mob.locator('body').innerText();
  ok('on their phone the link opens, sets the password and PIN, and says to open the till at the shop', /computer or tablet/.test(mt) && mt.includes(ph) && noRawErrors(mt), mt);
  if (SHOTS) await mob.screenshot({ path: `${SHOTS}/sa-14-phone-done.png` });
  ok('the phone is not signed in, and nothing is wider than it', await mob.evaluate(() => !localStorage.getItem('pos.session.v1') && document.documentElement.scrollWidth <= window.innerWidth) && db('return p.tillSession.count({ where: { clientId: args[0] } })', `${SHOP}-b`) === 0);
  await mob.goto(`${WEB}/sell`, { waitUntil: 'load' }); await mob.waitForTimeout(800); ok('and still no till on it', (await mob.getByLabel('Find an item').count()) === 0); await mob.close();
  await q.goto(`${WEB}/`, { waitUntil: 'load' }); await q.getByLabel('Email or phone').fill(ph); await q.getByLabel('Password', { exact: true }).fill(PW); await q.getByRole('button', { name: 'Open the till' }).click();
  ok('on the computer they open the till with that number and password', await q.locator('header').first().getByText('Bhavani Sarees').waitFor({ timeout: 20_000 }).then(() => true, () => false));
  await q.goto(`${WEB}/items`, { waitUntil: 'load' }); await q.getByText('No items yet').waitFor({ timeout: 10_000 });
  ok('and sees nothing of the other shop: no items, no bills', !/Cotton kurta/.test(await q.locator('body').innerText()) && db('return p.sale.count({ where: { clientId: args[0] } })', `${SHOP}-b`) === 0);
  await q.close();

  eq('nothing broke on any screen', broke, []);
} catch (error) {
  await shot('sa-fail'); ok('the run finished', false, `${String(error.stack).slice(0, 700)}\n${(await text().catch(() => '')).slice(0, 900)}`);
} finally {
  await browser.close();
  if (!process.env.KEEP) for (const shop of [SHOP, `${SHOP}-b`]) db(`const c = args[0]; const t = await p.$queryRawUnsafe("SELECT table_name FROM information_schema.columns WHERE table_schema='public' AND column_name='client_id'");
    await p.$transaction(async x => { await x.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      for (const q of ["DELETE FROM user_roles WHERE user_id IN (SELECT id FROM users WHERE client_id = $1)", "DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE client_id = $1)"]) await x.$executeRawUnsafe(q, c);
      for (const { table_name } of t) await x.$executeRawUnsafe('DELETE FROM "' + table_name + '" WHERE client_id = $1', c); }); return true;`, shop);
}
finish();
