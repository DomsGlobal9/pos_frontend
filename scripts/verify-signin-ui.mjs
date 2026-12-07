/**
 * verify-signin-ui -- opening the till, taking turns, staff, closing. Phase 13, in real Chrome.
 *
 *     (frontend on 5175, local database running)
 *     node scripts/verify-signin-ui.mjs [screenshot-folder]
 *
 * Runs against its own backend on 4008 with REQUIRE_SIGN_IN=true -- no dev user, as in production --
 * and a shop set up through the real platform endpoint, exactly as sphl will be.
 */
import { spawn, execSync, execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
// Only for answerAsked: this suite spawns its own server and uses nothing else from the lib.
import { answerAsked } from './lib/pos.mjs';

const WEB = process.env.POS_WEB ?? 'http://localhost:5175';
const API = process.env.POS_TEST_BASE ?? 'http://localhost:4007/api/v1';
const SHOTS = process.argv[2] ?? null;
const run = crypto.randomBytes(4).toString('hex');
const SHOP = `signin-ui-${run}`;
// The real local server's platform key, from its own settings file (local only, never committed).
const KEY = process.env.POS_PLATFORM_KEY ?? /^PLATFORM_SETUP_KEY=(.+)$/m.exec(fs.readFileSync('D:/villy/pos/backend/.env', 'utf8'))?.[1]?.trim();
const EMAIL = `priya-${run}@sphl.test`;

let passed = 0;
let failed = 0;
const ok = (name, condition, detail = '') => {
  if (condition) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.error(`  FAIL  ${name}${detail ? `\n          ${detail}` : ''}`); }
};

const helper = path.join(os.tmpdir(), `pos-signin-db-${Date.now()}.cjs`);
fs.writeFileSync(helper, `
const { PrismaClient } = require('D:/villy/pos/backend/node_modules/@prisma/client');
const p = new PrismaClient();
const [cmd, a, b] = process.argv.slice(2);
(async () => {
  let out;
  if (cmd === 'item') out = await p.item.create({ data: { clientId: a, code: 'UI-' + b, name: 'Sign-in saree', pricePaise: 150000, taxRate: 5, cachedQty: 10 } });
  if (cmd === 'cashierOf') out = (await p.sale.findFirst({ where: { clientId: a, onceKey: b }, select: { cashier: { select: { name: true } } } }))?.cashier?.name ?? null;
  if (cmd === 'cleanup') {
    const cid = a;
    await p.payment.deleteMany({ where: { clientId: cid } });
    await p.saleLine.deleteMany({ where: { sale: { clientId: cid } } });
    await p.webhookEvent.deleteMany({ where: { clientId: cid } });
    await p.sale.deleteMany({ where: { clientId: cid } });
    await p.invoiceSeries.deleteMany({ where: { clientId: cid } });
    await p.item.deleteMany({ where: { clientId: cid } });
    await p.tillSession.deleteMany({ where: { clientId: cid } });
    await p.auditLog.deleteMany({ where: { clientId: cid } });
    await p.userRole.deleteMany({ where: { user: { clientId: cid } } });
    await p.user.deleteMany({ where: { clientId: cid } });
    await p.rolePermission.deleteMany({ where: { role: { clientId: cid } } });
    await p.role.deleteMany({ where: { clientId: cid } });
    await p.device.deleteMany({ where: { clientId: cid } });
    await p.shift.deleteMany({ where: { clientId: cid } });
    await p.counter.deleteMany({ where: { clientId: cid } });
    out = await p.shopSettings.deleteMany({ where: { clientId: cid } });
  }
  process.stdout.write(JSON.stringify(out ?? null));
  await p.$disconnect();
})();
`);
const db = (...args) => JSON.parse(execFileSync('node', [helper, ...args], { cwd: 'D:/villy/pos/backend', encoding: 'utf8' }));

const stop = () => { try { fs.unlinkSync(helper); } catch {} };
process.on('exit', stop);

// The shop, set up the way sphl will be.
const setup = await fetch(`${API}/platform/shops`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-platform-key': KEY },
  body: JSON.stringify({ clientId: SHOP, shopName: 'SPHL (trial)', owner: { name: 'Priya', email: EMAIL, password: 'counter-open-1', pin: '2580' } })
});
const item = db('item', SHOP, run);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const page = await context.newPage();
const answers = answerAsked(page, { autoConfirm: true })   // in-app question box, not window.prompt
const text = () => page.locator('body').innerText();
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const header = () => page.locator('header').first().innerText();

console.log('\nverify-signin-ui\n');
try {
  ok('(the shop was set up through the platform endpoint)', setup.status === 201);

  // ============================================================================================
  console.log('opening the till');
  // ============================================================================================
  await page.goto(`${WEB}/`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Open the till' }).waitFor();
  ok('a device that has not been opened asks for the owner or manager', (await text()).includes('An owner or manager signs in once on this device'));
  await shot('p13-open-till');
  await page.getByLabel('Email or phone').fill(EMAIL);
  await page.getByLabel('Password', { exact: true }).fill('wrong-password');
  await page.getByRole('button', { name: 'Open the till' }).click();
  await page.getByRole('alert').waitFor();
  ok('a wrong password: said plainly, no code', /do not match/.test(await page.getByRole('alert').innerText()));
  await page.getByLabel('Password', { exact: true }).fill('counter-open-1');
  await page.getByRole('button', { name: 'Open the till' }).click();
  await page.locator('header').first().getByText('Priya').waitFor();
  ok('opened: the owner is at the till, named in the header', (await header()).includes('Priya') && (await header()).includes('SPHL (trial)'));
  ok('with a Sign out button', await page.getByRole('button', { name: 'Sign out', exact: true }).isVisible());
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('header').first().getByText('Priya').waitFor();
  ok('a reload keeps the till open and the person in', true);

  // ============================================================================================
  console.log('\nthe owner adds a cashier');
  // ============================================================================================
  await page.goto(`${WEB}/more`, { waitUntil: 'networkidle' });
  await page.getByRole('link', { name: /Staff/ }).click();
  await page.getByRole('button', { name: /Add person/ }).click();
  await page.getByLabel('Name').fill('Ravi');
  await page.getByLabel('PIN').fill('1111');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByText(/harder to guess/).waitFor();
  ok('an easy PIN: refused, in words', true);
  await page.getByLabel('PIN').fill('4826');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByText('Ravi can now take the till with their PIN.').waitFor();
  ok('Ravi added, listed as a cashier with a PIN', /Cashier · PIN set/.test(await page.locator('[data-person="Ravi"]').innerText()));
  await shot('p13-staff');

  // ============================================================================================
  console.log('\nswitching');
  // ============================================================================================
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('heading', { name: "Who's at the till?" }).waitFor();
  await page.getByRole('button', { name: /Ravi/ }).waitFor();
  ok('Switch: the names, not a password screen', (await text()).includes('Ravi') && (await text()).includes('Priya'));
  await page.getByRole('button', { name: /Ravi/ }).click();
  for (const d of '0000') await page.getByRole('button', { name: d, exact: true }).click();
  await page.getByRole('alert').waitFor();
  ok('a wrong PIN on the pad: "That PIN is not right"', /That PIN is not right/.test(await page.getByRole('alert').innerText()));
  await shot('p13-who');
  await page.keyboard.type('4826');
  await page.locator('header').first().getByText('Ravi').waitFor();
  ok('the right PIN from a keyboard: Ravi is at the till', (await header()).includes('Ravi'));

  await page.goto(`${WEB}/staff`, { waitUntil: 'networkidle' });
  ok('a cashier cannot manage staff', (await text()).includes('Only the owner can change who works the till'));
  await page.goto(`${WEB}/connections`, { waitUntil: 'networkidle' });
  ok('nor connections', (await text()).includes('Only the owner can set up connections'));

  // A sale by Ravi carries Ravi.
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  await page.getByLabel('Find an item').fill(`UI-${run}`);
  await page.getByLabel('Find an item').press('Enter');
  await page.getByRole('button', { name: 'Take payment' }).click();
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await page.getByRole('button', { name: 'Next sale' }).waitFor();
  const receipt = await text();
  ok('the bill names Ravi as the cashier', /Ravi/.test(receipt));
  const [tab] = await Promise.all([page.waitForEvent('popup'), page.getByRole('link', { name: 'PDF' }).click()]);
  await tab.waitForURL(/^blob:/, { timeout: 20_000 }).catch(() => {});
  ok('the PDF opens for a signed-in cashier (fetched with the sign-in, not a bare link)', tab.url().startsWith('blob:'), tab.url());
  await tab.close();
  await page.getByRole('button', { name: 'Next sale' }).click();

  // Offline: Ravi's sale waits on the device; Priya takes over; it is sent -- as Ravi.
  await page.getByLabel('Find an item').fill(`UI-${run}`);
  await page.getByLabel('Find an item').press('Enter');
  await page.getByRole('button', { name: 'Take payment' }).click();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await page.getByText('Sale saved on this till').waitFor();
  const onceKey = await page.evaluate(() => JSON.parse(localStorage.getItem('pos.outbox.v1'))[0].onceKey);
  // What is left beside the sale: Ravi's stamp on it, not Ravi's sign-in (17 Nov, audit pos-run-1 #4).
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('pos.outbox.v1'))[0].maker?.proof, null, { timeout: 5000 }).catch(() => {});
  const kept = await page.evaluate(() => { const box = localStorage.getItem('pos.outbox.v1'); const s = JSON.parse(localStorage.getItem('pos.session.v1')); const e = JSON.parse(box)[0];
    return { stamped: /^[0-9a-f]{64}$/.test(e.maker?.proof ?? ''), token: e.token, holdsSignIn: box.includes(s.staffToken), holdsSignature: box.includes(s.staffToken.split('.')[2]), holdsKey: box.includes(s.offlineKey) }; });
  ok('the waiting sale carries Ravi\'s stamp, and not his sign-in, its signature or his offline key', kept.stamped && kept.token === null && !kept.holdsSignIn && !kept.holdsSignature && !kept.holdsKey, JSON.stringify(kept));
  await page.route('**/api/v1/sales', route => route.request().method() === 'POST' ? route.abort() : route.fallback());
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Next sale' }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('button', { name: /Priya/ }).click();
  await page.keyboard.type('2580');
  await page.locator('header').first().getByText('Priya').waitFor();
  const onDevice = await page.evaluate(() => { const sess = JSON.parse(localStorage.getItem('pos.session.v1')); const all = JSON.stringify({ ...localStorage }); return { priyaKey: Boolean(sess.offlineKey), signIns: (all.match(/eyJ[\w-]+[.][\w-]+[.][\w-]{20,}/g) ?? []).length }; });
  ok('after Switch the device holds exactly two sign-ins (the till, and Priya): nothing of Ravi\'s that could sign in', onDevice.priyaKey && onDevice.signIns === 2, JSON.stringify(onDevice));
  await page.unroute('**/api/v1/sales');
  await page.goto(`${WEB}/sync`, { waitUntil: 'networkidle' });
  const sent = await page.getByRole('button', { name: 'Send now' }).count()
    ? (await page.getByRole('button', { name: 'Send now' }).click(), await page.getByText('Everything is sent').waitFor({ timeout: 20_000 }).then(() => true, () => false))
    : await page.getByText('Everything is sent').waitFor({ timeout: 20_000 }).then(() => true, () => false);
  ok('the waiting sale is sent after Priya took over', sent);
  ok('and the bill still names Ravi, who made it', db('cashierOf', SHOP, onceKey) === 'Ravi', db('cashierOf', SHOP, onceKey));

  // A lost tablet: a second device's till, closed from here.
  const other = await (await fetch(`${API}/auth/open`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: EMAIL, password: 'counter-open-1' }) })).json();
  await page.goto(`${WEB}/staff`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Close the till on every device' }).click();
  await page.getByRole('heading', { name: 'Open the till' }).waitFor();
  const lost = await fetch(`${API}/auth/me`, { headers: { authorization: `Bearer ${other.data.staffToken}` } });
  ok('Close the till on every device: the other device is out too, and so is this one', lost.status === 401);
  await page.getByLabel('Email or phone').fill(EMAIL);
  await page.getByLabel('Password', { exact: true }).fill('counter-open-1');
  await page.getByRole('button', { name: 'Open the till' }).click();
  await page.locator('header').first().getByText('Priya').waitFor();

  // ============================================================================================
  console.log('\ntwo tabs of the same till');
  // ============================================================================================
  /*
   * Local storage is shared by every tab of this browser. The store used to read it once and trust
   * its own copy, so a tab whose till was closed an hour ago wrote {} over the till another tab had
   * opened a minute ago -- found on the test shop, 6 Oct, after six sign-outs no close had caused.
   */
  const tab2 = await context.newPage();
  answerAsked(tab2, { autoConfirm: true });
  await tab2.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  await tab2.locator('header').first().getByText('Priya').waitFor();
  ok('a second tab of the same browser is signed in without asking', true);

  // Hold a request in tab 2 that carries the CURRENT token, then close and re-open the till from
  // tab 1 while it waits. When it is let through, the server refuses the old token -- and that
  // refusal is about a till this tab no longer holds, so it must not clear the new one.
  let release;
  const held = new Promise(r => { release = r; });
  await tab2.route('**/api/v1/bills?**', async route => { await held; await route.continue(); });
  const stale = tab2.goto(`${WEB}/bills`, { waitUntil: 'commit' });
  await tab2.waitForTimeout(800);

  await page.goto(`${WEB}/more`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Close the till on this device' }).click();
  await page.getByRole('heading', { name: 'Open the till' }).waitFor();
  await tab2.getByRole('heading', { name: 'Open the till' }).waitFor({ timeout: 5_000 });
  ok('closed in one tab: the other tab shows it at once, without a reload', true);

  await page.getByLabel('Email or phone').fill(EMAIL);
  await page.getByLabel('Password', { exact: true }).fill('counter-open-1');
  await page.getByRole('button', { name: 'Open the till' }).click();
  await page.locator('header').first().getByText('Priya').waitFor();
  await tab2.locator('header').first().getByText('Priya').waitFor({ timeout: 5_000 });
  ok('opened again in one tab: the other tab is in too, without a reload', true);
  const live = await page.evaluate(() => JSON.parse(localStorage.getItem('pos.session.v1')).tillToken);

  release();
  await stale.catch(() => {});
  await tab2.waitForTimeout(1_500);
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('pos.session.v1') ?? '{}').tillToken);
  ok('the old token refused late in tab 2 does not sign the new till out', after === live, `stored ${String(after).slice(0, 12)} vs live ${String(live).slice(0, 12)}`);
  await page.reload({ waitUntil: 'networkidle' });
  ok('and tab 1 survives a reload', await page.locator('header').first().getByText('Priya').waitFor({ timeout: 8_000 }).then(() => true, () => false));
  await tab2.close();

  // ============================================================================================
  console.log('\nclosing the till');
  // ============================================================================================
  await page.goto(`${WEB}/more`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Close the till on this device' }).click();
  await page.getByRole('heading', { name: 'Open the till' }).waitFor();
  ok('Close the till: back to the password screen', true);
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Open the till' }).waitFor();
  ok('and a reload does not bring anyone back', !(await text()).includes('Priya'));

  for (const [w, h, name] of [[390, 844, 'phone'], [768, 1024, 'tablet']]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(200);
    ok(`the open screen fits a ${name}`, !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
  }
  await page.getByLabel('Email or phone').fill(EMAIL);
  await page.getByLabel('Password', { exact: true }).fill('counter-open-1');
  await page.getByRole('button', { name: 'Open the till' }).click();
  await page.locator('header').first().getByText('Priya').waitFor();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('button', { name: /Ravi/ }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  ok('the PIN screen fits a phone', !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
  await shot('p13-who-phone');
} finally {
  await browser.close();
  db('cleanup', SHOP);
}

console.log(`\n${passed} passed, ${failed} failed\n`);
stop();
process.exit(failed ? 1 : 0);
