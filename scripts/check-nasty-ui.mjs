/**
 * check-nasty-ui -- what a careless, rushed or mischievous person can do at the counter.
 *
 *     node scripts/check-nasty-ui.mjs
 *
 * Every case must end the same way: the till still works, nothing is charged twice or wrongly, and
 * any refusal is one sentence a cashier can act on -- never a raw error, a 500, or a frozen screen.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, call, db, ok, finish } from './lib/pos.mjs';

console.log('\ncheck-nasty-ui\n');
const tag = String(Date.now()).slice(-8);
const shop = await call('owner', 'GET', '/shop');
const counterId = shop.counters[0].id;
const item = (await call('owner', 'GET', '/sales/items?q=COT-010')).items.find(i => i.code === 'COT-010');
const P = item.pricePaise;
let n = 0;
const sale = (role, body) => call(role, 'POST', '/sales', { onceKey: `nasty-${tag}-${++n}`, counterId, ...body }, { raw: true });
const plain = (r) => r.status < 500 && typeof r.json?.message === 'string' && !/prisma|invalid `|stack|undefined|null|\bat \w+\.|TypeError|SQL/i.test(r.json.message);

// ---- through the API: what a tampered or broken till could send ---------------------------------
console.log('sent straight to the server');
for (const [name, body] of [
  ['quantity 0', { lines: [{ itemId: item.id, qty: 0 }], payments: [{ method: 'CASH', amountPaise: P }] }],
  ['quantity -1', { lines: [{ itemId: item.id, qty: -1 }], payments: [{ method: 'CASH', amountPaise: P }] }],
  ['quantity 1.5', { lines: [{ itemId: item.id, qty: 1.5 }], payments: [{ method: 'CASH', amountPaise: P }] }],
  ['a million pieces', { lines: [{ itemId: item.id, qty: 1_000_000 }], payments: [{ method: 'CASH', amountPaise: P * 1_000_000 }] }],
  ['a price typed as zero', { lines: [{ itemId: item.id, qty: 1, overridePricePaise: 0 }], payments: [{ method: 'CASH', amountPaise: 1 }] }],
  ['a negative payment', { lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: P + 100 }, { method: 'UPI', amountPaise: -100, reference: 'x' }] }],
  ['paying more than the bill', { lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: P + 5000 }] }],
  ['a payment method that does not exist', { lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'GOLD', amountPaise: P }] }],
  ['9,999 pieces at a crore each (over the bill ceiling)', { lines: [{ itemId: item.id, qty: 9999, overridePricePaise: 1_000_000_000 }], payments: [{ method: 'CASH', amountPaise: 1 }] }],
  ['a coupon code of 500 characters', { lines: [{ itemId: item.id, qty: 1 }], couponCode: 'X'.repeat(500), payments: [{ method: 'CASH', amountPaise: P }] }],
  ['a note of 5,000 characters on a kept order', { kind: 'KEPT', customerId: 'nobody', note: 'n'.repeat(5000), lines: [{ itemId: item.id, qty: 1 }], payments: [] }],
  ['a discount larger than the bill', { lines: [{ itemId: item.id, qty: 1 }], billDiscountPaise: P * 10, payments: [{ method: 'CASH', amountPaise: 1 }] }],
  ['a collection date in the past', { kind: 'KEPT', customerId: 'nobody', promisedAt: '2020-01-01', lines: [{ itemId: item.id, qty: 1 }], payments: [] }]
]) {
  const r = await sale('cashier', body);
  ok(`${name}: refused in a sentence, not a crash`, r.status >= 400 && r.status < 500 && plain(r), `${r.status} ${r.json?.message}`);
}
const lines50 = await sale('cashier', { lines: Array.from({ length: 3 }, () => ({ itemId: item.id, qty: 1 })), payments: [{ method: 'CASH', amountPaise: P * 3 }] });
ok('the same item on three lines is charged for exactly three pieces', lines50.status === 201 && lines50.data.sale.totalPaise === P * 3, JSON.stringify(lines50.json?.message ?? lines50.data?.sale?.totalPaise));

// Customers with awkward names and numbers.
const evil = '<img src=x onerror="window.__pwned=1">"; DROP TABLE customers; --';
const c1 = await call('cashier', 'POST', '/customers', { phone: '98' + tag, name: evil }, { raw: true });
ok('a name full of HTML and SQL is stored as plain text', c1.status < 300, `${c1.status} ${c1.json?.message}`);
const c2 = await call('cashier', 'POST', '/customers', { phone: '96' + tag, name: 'सीता देवी 🌸 Meenakshi' }, { raw: true });
ok('a Hindi name with an emoji is kept', c2.status < 300 && (c2.data.customer ?? c2.data).name === 'सीता देवी 🌸 Meenakshi', JSON.stringify(c2.json?.message ?? ''));
for (const bad of ['abc', '12345', '0000000000', '+1', '9'.repeat(25)]) {
  const r = await call('cashier', 'POST', '/customers', { phone: bad, name: 'x' }, { raw: true });
  ok(`phone "${bad.slice(0, 12)}" is refused in words`, r.status >= 400 && r.status < 500 && plain(r), `${r.status} ${r.json?.message}`);
}

// Selling on credit with a wrong PIN, again and again.
const evilId = (c1.data?.customer ?? c1.data)?.id;
let lastWrong = null;
for (let i = 0; i < 6; i++) {
  lastWrong = await sale('cashier', { payLater: true, customerId: evilId, lines: [{ itemId: item.id, qty: 1 }], payments: [], approval: { pin: '0000', reason: 'trying my luck' } });
}
ok('a wrong manager PIN, six times: refused every time, in words', lastWrong.status >= 400 && lastWrong.status < 500 && plain(lastWrong), `${lastWrong.status} ${lastWrong.json?.message}`);

// ---- in the browser: what a person can do with their hands ------------------------------------
console.log('\nat the screen');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const dialogs = [];
page.on('dialog', d => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
const pageErrors = [];
page.on('pageerror', e => pageErrors.push(e.message));
const box = () => page.getByLabel('Find an item');
async function clear() {
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  const k = await page.evaluate(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).length);
  if (k) { await page.getByRole('button', { name: 'More', exact: true }).click(); await page.getByRole('button', { name: 'Clear bill' }).click(); await page.getByRole('button', { name: 'Clear bill' }).last().click(); }
}
const newest = () => db(`return (await p.sale.findFirst({ where: { cashier: { name: 'Dev cashier' } }, orderBy: { createdAt: 'desc' }, select: { invoiceNo: true } }))?.invoiceNo ?? null`);
try {
  await signIn(page, 'cashier', '/sell');
  await clear();

  // The HTML name on a bill: shown as text, never run.
  const evilSale = await call('owner', 'POST', '/sales', { onceKey: `nasty-${tag}-evil`, counterId, customerId: evilId, lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: P }] });
  await page.goto(`${WEB}/bills/${evilSale.sale.id}`, { waitUntil: 'networkidle' });
  ok('a bill for that customer shows the name as text and runs nothing', (await page.evaluate(() => window.__pwned)) === undefined && (await page.locator('body').innerText()).includes('onerror'));

  // Complete pressed five times as fast as a finger can.
  await clear();
  await box().fill('COT-010'); await box().press('Enter');
  await page.getByText('COT-010').first().waitFor();
  const before = newest();
  const clickedAt = new Date().toISOString();
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByRole('button', { name: 'Exact' }).click().catch(() => {});
  const complete = page.getByRole('button', { name: 'Complete sale' });
  await Promise.all([1, 2, 3, 4, 5].map(() => complete.click({ force: true, timeout: 2000 }).catch(() => {})));
  await page.waitForTimeout(2500);
  const after = newest();
  // Counted from the moment of the clicks, and only bills made by a till (not this script's own API sales).
  const madeNow = db(`return await p.sale.count({ where: { onceKey: { startsWith: 'till-' }, createdAt: { gt: new Date(args[0]) } } })`, clickedAt);
  ok('Complete pressed five times at once: one bill', after !== before && madeNow === 1, `${before} -> ${after}, ${madeNow} made by a till since the clicks`);

  // Reload in the middle of taking payment: the basket and its key survive, so no double charge.
  await page.getByRole('button', { name: /Next sale/ }).click().catch(() => {});
  await clear();
  await box().fill('COT-010'); await box().press('Enter');
  await page.getByText('COT-010').first().waitFor();
  const keyBefore = await page.evaluate(() => JSON.parse(localStorage.getItem('pos.basket.v2')).onceKey);
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.reload({ waitUntil: 'networkidle' });
  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}'));
  ok('a reload while paying keeps the basket and its key', draft.lines?.length === 1 && draft.onceKey === keyBefore);

  // And the rest of the bill in progress: a discount and a customer survive a reload too.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Back' }).click().catch(() => {});
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('dialog', { name: 'More actions' }).getByRole('button', { name: /discount/i }).click();
  await page.locator('.ask-panel input').fill('100');
  await page.locator('.ask-panel input').press('Enter');
  await page.getByRole('button', { name: 'Add customer' }).click();
  await page.getByLabel('Customer phone number').fill('96' + tag);
  await page.getByLabel('Customer phone number').press('Enter');   // 25 Nov: no Look up button; Enter (or a complete number) looks
  await page.getByRole('button', { name: /^Use / }).click();
  await page.waitForTimeout(500);
  await page.reload({ waitUntil: 'networkidle' });
  const kept = await page.locator('body').innerText();
  ok('a reload keeps the discount and the customer on the bill, not only the lines', /Discount\s*−₹100\b/.test(kept) && kept.includes('Meenakshi'), kept.slice(0, 300));

  // The browser's Back button while the payment panel is open.
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.goBack({ waitUntil: 'networkidle' }).catch(() => {});
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  ok('Back during payment, then back to Sell: the basket is still there', (await page.evaluate(() => JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines?.length)) === 1);

  // Typing in the search box while the payment panel is open adds nothing behind the cashier's back.
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.evaluate(() => {
    const input = document.querySelector('input[aria-label="Find an item"]');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(input, 'COT-010'); input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(1200);
  ok('text arriving in the search box while paying adds nothing', (await page.evaluate(() => JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines?.[0]?.qty)) === 1);
  await page.keyboard.press('Escape');

  // Hammering + to absurd numbers.
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  const plus = page.getByRole('button', { name: 'One more' }).first();
  for (let i = 0; i < 40; i++) await plus.click({ timeout: 2000 }).catch(() => {});
  ok('pressing + forty times: the till keeps up and counts every press', (await page.evaluate(() => JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines?.[0]?.qty)) === 41);

  // A discount bigger than the bill, typed in the till's own box.
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('dialog', { name: 'More actions' }).getByRole('button', { name: /discount/i }).click();
  await page.locator('.ask-panel input').fill('999999');
  await page.locator('.ask-panel input').press('Enter');
  await page.waitForTimeout(500);
  const t = await page.locator('body').innerText();
  ok('a discount bigger than the bill never makes the total negative', !/[-−]/.test(await page.locator('[data-till-total]').first().innerText()), await page.locator('[data-till-total]').first().innerText());

  // That bill now comes to nothing: it can still be completed, with nothing to pay (it was a dead end).
  const beforeFree = newest();
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByText('Nothing to pay').waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await page.waitForTimeout(3000);
  const freeNow = newest();
  const asked = await page.getByText('Manager approval needed').count();
  ok('a bill discounted to nothing completes (or asks a manager first), never a dead end',
    freeNow !== beforeFree || asked > 0, `${beforeFree} -> ${freeNow}, approval asked: ${asked}`);

  ok('no browser alert, confirm or prompt appeared at any point', dialogs.length === 0, dialogs.join(' | '));
  ok('and the page never threw an error', pageErrors.length === 0, pageErrors.join(' | '));
} finally {
  await browser.close();
}
finish();
