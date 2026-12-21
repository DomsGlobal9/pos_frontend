/**
 * verify-real-inventory-customers -- a phone typed at the till, against the REAL Inventory (21 Dec, #1 and #3).
 *
 * Inventory's session runs its own backend and worker on a LOCAL database, with a throwaway shop, and gives a key
 * file and a JSON of what is in it. Never its live address: anything but localhost is refused below.
 *
 *   INV_URL=http://localhost:4006  INV_KEY_FILE=...  INV_CODE=<item code>
 *   INV_AGREED="phone|name"  INV_STOPPED="phone|name"  INV_NEVER="phone|name"
 *     node scripts/verify-real-inventory-customers.mjs [screenshot-folder]
 *
 * The local server must run with INVENTORY_BASE_URL=http://localhost:4096: it reaches Inventory through a relay in here, so "Inventory is away" is one switch and needs nothing stopped.
 * dev-shop is connected for the run and put back after: link, settlements, Inventory's items, the customers' consent.
 */
import http from 'node:http';
import fs from 'node:fs';
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, call, db, ok, eq, finish, eventually, noRawErrors } from './lib/pos.mjs';

const up = new URL(process.env.INV_URL ?? 'http://localhost:4006');
if (!['localhost', '127.0.0.1'].includes(up.hostname)) throw new Error('Only a local Inventory.');
const key = fs.readFileSync(process.env.INV_KEY_FILE, 'utf8').trim();
const person = v => { const [phone, name] = String(process.env[v]).split('|'); return { phone: phone.replace(/\D/g, '').slice(-10), name }; };
const agreed = person('INV_AGREED'), stopped = person('INV_STOPPED'), never = person('INV_NEVER');
const code = process.env.INV_CODE;
const SHOTS = process.argv[2] ?? null;
const RELAY = 4096;

let away = false;
const seen = [];
const relay = http.createServer((req, res) => {
  if (away) { req.socket.destroy(); return; }
  const bits = [];
  req.on('data', b => bits.push(b)).on('end', () => {
    const body = Buffer.concat(bits);
    const out = http.request({ host: up.hostname, port: up.port, method: req.method, path: req.url, headers: { ...req.headers, host: up.host } }, r => {
      const back = [];
      r.on('data', b => back.push(b)).on('end', () => {
        const text = Buffer.concat(back);
        seen.push({ method: req.method, url: req.url, status: r.statusCode, sent: body.toString(), got: text.toString() });
        res.writeHead(r.statusCode, r.headers); res.end(text);
      });
    });
    out.on('error', () => req.socket.destroy());
    out.end(body);
  });
});
await new Promise((yes, no) => relay.on('error', no).listen(RELAY, '127.0.0.1', yes));

const wallet = async (phone) => (await (await fetch(`${up.origin}/api/v1/pos/v1/wallet?customerRef=${encodeURIComponent(`+91${phone}`)}&billPaise=0`, { headers: { 'x-storefront-key': key } })).json()).data;
const ours = (phone) => db('return p.customer.findFirst({ where: { clientId: "dev-shop", phone: "+91" + args[0] }, select: { id: true, name: true, marketingConsent: true } })', phone);
const settled = (inv) => db('return p.inventorySettlement.findFirst({ where: { clientId: "dev-shop", invoiceNo: args[0] }, select: { status: true, detail: true } })', inv);
const fresh = () => `9${String(Date.now()).slice(-9)}`;

console.log('\nverify-real-inventory-customers\n');
const people = [agreed, stopped, never];
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
const text = () => page.locator('body').innerText();
const box = () => page.getByRole('checkbox', { name: /Happy to receive offers/ });
const bills = {};

async function type(phone) {
  await page.evaluate(() => localStorage.removeItem('pos.basket.v2'));
  await page.goto(`${WEB}/sell`, { waitUntil: 'load' });
  const find = page.getByLabel('Find an item');
  await find.fill(code); await find.press('Enter');
  await page.waitForFunction(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).length === 1, null, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Add customer' }).click();
  await page.getByLabel('Customer phone number').fill(phone);
  const from = Date.now();
  await page.getByRole('button', { name: /^(Add and use|Use )/ }).waitFor({ timeout: 15_000 });
  return Date.now() - from;
}
async function sell(who) {
  await page.getByRole('button', { name: /^(Add and use|Use )/ }).click();
  await page.getByLabel('Customer phone number').waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByRole('dialog', { name: 'Take payment' }).waitFor();
  const from = Date.now();
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await page.getByRole('button', { name: 'Next sale' }).waitFor({ timeout: 30_000 });
  const inv = (await text()).match(/INV\/[\d-]+\/\d+/)?.[0];
  bills[who] = inv;
  return { inv, ms: Date.now() - from };
}
const applied = (inv) => eventually(async () => settled(inv)?.status === 'APPLIED', 90_000);
const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/real-${n}.png` }); };

// Inventory's items already on the test shop: a full refresh of another shop's list would switch them off.
const wereOn = db('return p.item.findMany({ where: { clientId: "dev-shop", inventoryVariantId: { not: null }, active: true }, select: { id: true } }).then(r => r.map(x => x.id))');
// Connecting also copies the shop's name, GST, limits and vouchers from Inventory. Kept as they were, or every later check fails.
const shopWas = db('return p.$queryRawUnsafe(`SELECT row_to_json(s) AS row FROM shop_settings s WHERE client_id = \'dev-shop\'`).then(r => r[0].row)');
const COPIED = ['shop_name', 'address', 'phone', 'gstin', 'logo_url', 'receipt_footer', 'gst_registration', 'upi_qr_enabled', 'gift_vouchers', 'return_window_days', 'return_staff_max_paise', 'manual_discount_max_percent'];
let had = [];
try {
  // Somebody the till has already met would not be "known only in Inventory".
  had = people.map(p => ours(p.phone)).filter(Boolean);
  eq('the till has not met any of the three', had, []);
  const before = await Promise.all(people.map(p => wallet(p.phone)));
  eq('Inventory: agreed, stopped, never asked', before.map(w => w.offers), [{ agreed: true, stopped: false }, { agreed: false, stopped: true }, { agreed: false, stopped: false }]);

  await call('owner', 'POST', '/inventory-link/connect', { key });
  await call('owner', 'POST', '/inventory-link/sync-catalogue', {}).catch(() => {});
  ok('connected, and Inventory\'s item is on the till', await eventually(async () => !!db('return p.item.findFirst({ where: { clientId: "dev-shop", code: args[0], active: true }, select: { id: true } })', code), 60_000));
  await signIn(page, 'cashier', '/sell');

  console.log('\n1. known in Inventory, agreed');
  await type(agreed.phone);
  await page.getByText('Already agreed.').waitFor({ timeout: 10_000 });
  eq('the name is Inventory\'s', await page.getByLabel('Customer name').inputValue(), agreed.name);
  ok('the box is ticked and fixed', await box().isChecked() && await box().isDisabled());
  await shot('1-agreed');
  let s = await sell('agreed');
  ok('the bill reaches Inventory and is applied', await applied(s.inv), JSON.stringify(settled(s.inv)));
  eq('the till kept no yes of its own', ours(agreed.phone)?.marketingConsent, false);
  eq('Inventory still has: agreed', (await wallet(agreed.phone)).offers, { agreed: true, stopped: false });

  console.log('\n2. known in Inventory, replied STOP');
  await type(stopped.phone);
  await page.getByText(/asked for no messages/).waitFor({ timeout: 10_000 });
  eq('the name is Inventory\'s', await page.getByLabel('Customer name').inputValue(), stopped.name);
  eq('no box', await box().count(), 0);
  await shot('2-stopped');
  s = await sell('stopped');
  ok('the bill is applied', await applied(s.inv), JSON.stringify(settled(s.inv)));
  eq('Inventory still has: STOP', (await wallet(stopped.phone)).offers, { agreed: false, stopped: true });

  console.log('\n3. known in Inventory, never asked');
  await type(never.phone);
  eq('the name is Inventory\'s', await page.getByLabel('Customer name').inputValue(), never.name);
  ok('the box is there, empty, and works', await box().isEnabled() && !(await box().isChecked()));
  await box().check();
  await shot('3-never');
  s = await sell('never');
  ok('the bill is applied', await applied(s.inv), JSON.stringify(settled(s.inv)));
  ok('Inventory now has: agreed', await eventually(async () => (await wallet(never.phone)).offers?.agreed === true, 30_000), JSON.stringify((await wallet(never.phone)).offers));

  console.log('\n4. nobody knows this phone');
  const unknown = fresh();
  eq('Inventory does not know it', [(await wallet(unknown)).customerName, (await wallet(unknown)).offers], [null, null]);
  await type(unknown);
  eq('no name is filled in', await page.getByLabel('Customer name').inputValue(), '');
  await page.getByLabel('Customer name').fill('Till New Person');
  s = await sell('unknown');
  ok('the bill is applied', await applied(s.inv), JSON.stringify(settled(s.inv)));
  eq('Inventory has them now, by the name typed here', (await wallet(unknown)).customerName, 'Till New Person');
  eq('one customer on the till', db('return p.customer.count({ where: { clientId: "dev-shop", phone: "+91" + args[0] } })', unknown), 1);

  console.log('\n5. Inventory away');
  away = true;
  const offline = fresh();
  const waited = await type(offline);
  ok('a new phone is answered in good time', waited < 4000, `${waited} ms`);
  await page.getByLabel('Customer name').fill('Sold While Away');
  s = await sell('away');
  ok('the sale completes', !!s.inv && s.ms < 15_000, `${s.ms} ms`);
  ok('nothing technical on the screen', noRawErrors(await text()));
  await shot('5-away');
  ok('not in Inventory yet', settled(s.inv)?.status !== 'APPLIED');
  away = false;
  await call('owner', 'POST', '/inventory-link/retry', {}).catch(() => {});
  ok('back again: the bill goes by itself and is applied', await applied(s.inv), JSON.stringify(settled(s.inv)));
  eq('with its customer', (await wallet(offline)).customerName, 'Sold While Away');

  console.log(`\nfor Inventory to read on its side: ${JSON.stringify({ bills, unknown, offline })}`);
} catch (error) {
  ok('the run finished', false, `${error.stack}\n${(await text().catch(() => '')).slice(0, 900)}`);
} finally {
  away = false;
  const bad = seen.filter(r => r.status >= 400);
  if (bad.length) console.log('\nrefusals from Inventory:', JSON.stringify(bad.slice(0, 5), null, 1).slice(0, 4000));
  await call('owner', 'POST', '/inventory-link/disconnect', {}).catch(() => {});
  db(`await p.inventorySettlement.deleteMany({ where: { clientId: 'dev-shop' } });
      await p.inventoryLink.deleteMany({ where: { clientId: 'dev-shop' } });
      return p.item.updateMany({ where: { clientId: 'dev-shop', code: args[0] }, data: { active: false } }).then(() => p.item.updateMany({ where: { id: { in: args[1] } }, data: { active: true } })).then(r => r.count)`, code, wereOn);
  db(`return p.$executeRawUnsafe('UPDATE shop_settings s SET ' + args[1].map(c => c + ' = r.' + c).join(', ') + ' FROM json_populate_record(NULL::shop_settings, $1::json) r WHERE s.client_id = \\'dev-shop\\'', JSON.stringify(args[0]))`, shopWas, COPIED);
  const shopNow = db('return p.$queryRawUnsafe(`SELECT row_to_json(s) AS row FROM shop_settings s WHERE client_id = \'dev-shop\'`).then(r => r[0].row)');
  eq('the test shop is put back as it was', COPIED.map(c => shopNow[c]), COPIED.map(c => shopWas[c]));
  await browser.close();
  relay.close(); relay.closeAllConnections?.();
}
finish();
