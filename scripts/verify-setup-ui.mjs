/**
 * verify-setup-ui -- "Set up a new shop" (/setup, four steps), on the real local till, then the people it made
 * actually getting in.
 *
 * The page needs no sign-in and shows no menus; a wrong key, a missing owner password, an easy PIN,
 * two people with one PIN are each refused in words and make nothing; a cashier row asks for a PIN
 * only. Then a shop with an owner, a manager and a cashier: the card for the owner (no PIN or
 * password on it), everyone in the database with the right role, the same shop again refused. Then
 * the manager opens the till with the email and password typed here, and the cashier gets in with
 * a PIN.
 *
 *     node scripts/verify-setup-ui.mjs [screenshot-folder]
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';

const SHOTS = process.argv[2] ?? null;
const WEB = process.env.POS_WEB ?? 'http://localhost:5175';
const run = crypto.randomBytes(4).toString('hex');
const SHOP = `setup-ui-${run}`;
const KEY = process.env.POS_PLATFORM_KEY ?? /^PLATFORM_SETUP_KEY=(.+)$/m.exec(fs.readFileSync('D:/villy/pos/backend/.env', 'utf8'))?.[1]?.trim();
const OWNER = `owner-${run}@setup.test`;
const MAILS = process.env.DEV_MAIL_FILE ?? '';
const MANAGER = `meena-${run}@setup.test`;
const OWNER_PW = `open-${run}-owner`;
const MANAGER_PW = `open-${run}-meena`;

let passed = 0;
let failed = 0;
const ok = (name, condition, detail = '') => {
  if (condition) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.error(`  FAIL  ${name}${detail ? `\n          ${detail}` : ''}`); }
};
const eq = (name, actual, expected) => ok(name, JSON.stringify(actual) === JSON.stringify(expected), `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);

const helper = path.join(os.tmpdir(), `pos-setup-db-${Date.now()}.cjs`);
fs.writeFileSync(helper, `
const { PrismaClient } = require('D:/villy/pos/backend/node_modules/@prisma/client');
const p = new PrismaClient();
const [cmd, a] = process.argv.slice(2);
(async () => {
  let out;
  if (cmd === 'shop') out = await p.shopSettings.findUnique({ where: { clientId: a }, select: { shopName: true, address: true, gstin: true } });
  if (cmd === 'counters') out = await p.counter.findMany({ where: { clientId: a }, select: { name: true } });
  if (cmd === 'people') out = (await p.user.findMany({ where: { clientId: a }, orderBy: { name: 'asc' },
    select: { name: true, email: true, passwordHash: true, approvalPinHash: true, roles: { select: { role: { select: { name: true, permissions: { select: { permission: { select: { key: true } } } } } } } } } }))
    .map(u => ({ name: u.name, email: u.email, password: !!u.passwordHash, pin: !!u.approvalPinHash, role: u.roles[0]?.role.name,
      mayVoid: (u.roles[0]?.role.permissions ?? []).some(x => x.permission.key === 'payment:void') }));
  if (cmd === 'count') out = await p.shopSettings.count({ where: { clientId: a } });
  if (cmd === 'cleanup') {
    const cid = a;
    await p.tillSession.deleteMany({ where: { clientId: cid } });
    await p.auditLog.deleteMany({ where: { clientId: cid } });
    await p.device.deleteMany({ where: { clientId: cid } });
    await p.userRole.deleteMany({ where: { user: { clientId: cid } } });
    await p.user.deleteMany({ where: { clientId: cid } });
    await p.rolePermission.deleteMany({ where: { role: { clientId: cid } } });
    await p.role.deleteMany({ where: { clientId: cid } });
    await p.counter.deleteMany({ where: { clientId: cid } });
    out = await p.shopSettings.deleteMany({ where: { clientId: cid } });
  }
  process.stdout.write(JSON.stringify(out ?? null));
  await p.$disconnect();
})();
`);
const db = (...args) => JSON.parse(execFileSync('node', [helper, ...args], { cwd: 'D:/villy/pos/backend', encoding: 'utf8' }));
process.on('exit', () => { try { fs.unlinkSync(helper); } catch {} });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const text = () => page.locator('body').innerText();
const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }); };
const alert = async () => (await page.getByRole('alert').waitFor({ timeout: 30_000 }).then(() => page.getByRole('alert').innerText(), () => ''));
const heading = () => page.getByRole('heading', { level: 1 }).innerText();
const on = async (h) => page.getByRole('heading', { level: 1, name: h }).waitFor({ timeout: 15_000 }).then(() => true, () => false);
const see = (t) => page.getByText(t, { exact: false }).first().waitFor({ timeout: 10_000 }).then(() => true, () => false);
const next = () => page.getByRole('button', { name: /^(Next|Skip — no staff)/ }).click();
const fitsPhone = async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  const fit = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  await page.setViewportSize({ width: 1366, height: 900 });
  return fit;
};

/** Shop and owner, correctly. Staff only when asked. Ends on the Check step. */
async function fillAll({ staff = false } = {}) {
  await page.getByLabel('Shop id').fill(SHOP);
  await page.getByLabel('Name on the bill').fill('Setup Silks');
  await page.getByLabel('Address').fill('12 Temple Street, Chirala');
  await next();
  await page.getByLabel('Owner name').fill('Priya');
  await page.getByLabel('Owner email or phone').fill(OWNER);
  await next();
  if (!staff) await next();
}

console.log('\nverify-setup-ui\n');
try {
  // ============================================================================================
  console.log('the page');
  // ============================================================================================
  await page.goto(`${WEB}/setup`, { waitUntil: 'networkidle' });
  ok('opens on step 1, "The shop", with no sign-in', await on('The shop') && (await text()).includes('Step 1 of 4'));
  ok('says who it is for', (await text()).includes('For ScaleEzy staff only'));
  ok('no till menus on it', (await page.getByRole('navigation').count()) === 0 && (await page.getByRole('button', { name: 'Sign out', exact: true }).count()) === 0);
  ok('the four steps are shown, later ones not yet reachable', await page.getByRole('button', { name: 'Check' }).isDisabled() && await page.getByRole('button', { name: 'Owner' }).isDisabled());

  // ============================================================================================
  console.log('\nstep 1, the shop');
  // ============================================================================================
  await next();
  ok('Next with nothing typed: stays, and says what each box needs', await on('The shop')
    && (await text()).includes('Letters, numbers, - and _ only') && (await text()).includes('The name customers see on the bill.'));
  await page.getByLabel('Shop id').fill(SHOP);
  await page.getByLabel('Name on the bill').fill('Setup Silks');
  await page.getByLabel('GSTIN').fill('12345');
  await next();
  ok('a GSTIN of the wrong shape: said, and stays', await on('The shop') && (await text()).includes('15 characters, starting with the 2-digit state code.'));
  await page.getByLabel('GSTIN').fill('');
  await page.getByLabel('Address').fill('12 Temple Street, Chirala');
  ok('step 1 fits a phone', await fitsPhone());
  await shot('setup-1-shop');
  await next();

  // ============================================================================================
  console.log('\nstep 2, the owner');
  // ============================================================================================
  ok('Next: step 2, "The owner"', await on('The owner') && (await text()).includes('Step 2 of 4'));
  await next();
  ok('Next with nothing typed: every box says what it needs', await on('The owner')
    && (await text()).includes('Their name, as the shop calls them.')
    && (await text()).includes('An email or a 10-digit mobile number.'));
  // 25 Nov (owner): nobody at ScaleEzy types the owner's password or PIN -- the owner chooses both from a link.
  ok('no owner password or PIN is asked for here', (await page.getByLabel('Owner password', { exact: true }).count()) === 0 && (await page.getByLabel('Owner PIN').count()) === 0);
  ok('...it says the owner gets a sign-in link and chooses their own', (await text()).includes('one-time sign-in link') && (await text()).includes('chooses their own password and PIN'));
  await page.getByLabel('Owner name').fill('Priya');
  await page.getByLabel('Owner email or phone').fill('12345');
  await next();
  ok('a bad phone: said', (await text()).includes('A 10-digit mobile number, or an email.'));
  await page.getByLabel('Owner email or phone').fill(OWNER);
  ok('step 2 fits a phone', await fitsPhone());
  await shot('setup-2-owner');
  await page.getByRole('button', { name: 'Back' }).click();
  ok('Back: step 1, with what was typed still there', await on('The shop') && (await page.getByLabel('Shop id').inputValue()) === SHOP);
  await page.getByRole('button', { name: 'Owner' }).click();
  ok('the step dots go straight to a step already reached', await on('The owner') && (await page.getByLabel('Owner name').inputValue()) === 'Priya');
  await next();

  // ============================================================================================
  console.log('\nstep 3, staff');
  // ============================================================================================
  ok('step 3, "Staff": optional, with a Skip', await on('Staff') && (await text()).includes('No staff added yet.') && (await page.getByRole('button', { name: /Skip — no staff/ }).count()) === 1);
  await page.getByRole('button', { name: 'Add a person' }).click();
  await page.getByLabel('Person 1 name').fill('Meena');
  await page.getByRole('group', { name: 'Person 1 role' }).getByRole('button', { name: 'Manager' }).click();
  eq('the role is three buttons; Manager now chosen', await page.getByRole('group', { name: 'Person 1 role' }).getByRole('button', { name: 'Manager' }).getAttribute('aria-pressed'), 'true');
  await page.getByLabel('Person 1 PIN').fill('2580');
  await page.getByLabel('Person 1 opens the till').check();
  await page.getByLabel('Person 1 email or phone').fill(OWNER);
  await page.getByLabel('Person 1 password', { exact: true }).fill('short');
  await next();
  // 25 Nov: the owner chooses their PIN later, from the welcome link (where a taken PIN is refused, below).
  ok('the staff step stays on Staff while something is wrong', await on('Staff'));
  ok('the owner\'s email again: said', (await text()).includes('Already used by the owner.'));
  ok('a short password: said', (await text()).includes('At least 8 characters.'));
  await page.getByLabel('Person 1 PIN').fill('3691');
  await page.getByLabel('Person 1 email or phone').fill(MANAGER);
  await page.getByLabel('Person 1 password', { exact: true }).fill(MANAGER_PW);

  await page.getByRole('button', { name: 'Add a person' }).click();
  await page.getByLabel('Person 2 name').fill('Ravi');
  await page.getByLabel('Person 2 PIN').fill('4826');
  ok('a cashier: no "opens the till", a PIN only', (await page.getByLabel('Person 2 opens the till').count()) === 0 && (await page.getByLabel('Person 2 password', { exact: true }).count()) === 0);
  await page.getByRole('button', { name: 'Add a person' }).click();
  await page.getByLabel('Person 3 name').fill('Extra');
  await page.getByRole('button', { name: 'Remove Person 3' }).click();
  ok('Remove: that person is gone', (await page.getByLabel('Person 3 name').count()) === 0);
  ok('step 3 fits a phone', await fitsPhone());
  await shot('setup-3-staff');
  await next();

  // ============================================================================================
  console.log('\nstep 4, check and create');
  // ============================================================================================
  ok('step 4, "Check and create"', await on('Check and create'));
  const check = await text();
  ok('the shop as it will be: name, id, Counter 1, address', ['Setup Silks', `Shop id ${SHOP}`, 'Counter 1', '12 Temple Street, Chirala'].every(t => check.includes(t)));
  ok('the people as they will be: who opens the till, who is PIN only', /Priya\s*Owner\s*opens the till with/.test(check) && /Meena\s*Manager\s*opens the till with/.test(check) && /Ravi\s*Cashier\s*PIN only/.test(check), check);
  ok('no PIN and no password on it', !['2580', '3691', '4826', OWNER_PW, MANAGER_PW].some(x => check.includes(x)));
  ok('"Create the shop" is off until the setup key is typed', await page.getByRole('button', { name: 'Create the shop' }).isDisabled());
  await page.getByRole('button', { name: 'Change shop' }).click();
  ok('Change shop: back on step 1', await on('The shop'));
  await page.getByRole('button', { name: 'Check' }).click();
  ok('...and straight back to Check', await on('Check and create'));
  ok('step 4 fits a phone', await fitsPhone());
  await shot('setup-4-check');

  await page.getByLabel('ScaleEzy setup key').fill(`${KEY}-wrong`);
  await page.getByRole('button', { name: 'Create the shop' }).click();
  eq('a wrong setup key: said on this step', await alert(), 'That setup key is not right.');
  ok('...and nothing made', db('count', SHOP) === 0 && await on('Check and create'));
  await page.getByLabel('ScaleEzy setup key').fill(KEY);
  await page.getByLabel('ScaleEzy setup key').press('Enter');
  await page.getByRole('heading', { name: 'Setup Silks is ready' }).waitFor({ timeout: 60_000 });

  // ============================================================================================
  console.log('\nthe card for the owner');
  // ============================================================================================
  const card = await text();
  ok('the till address and the owner\'s login', card.includes(new URL(WEB).origin) && card.includes(OWNER));
  ok('the first steps: the sign-in link, open the till, PIN, staff, items, UPI, and Inventory as the other way', ['sign-in link', 'Open the till', 'type your PIN', 'More → Staff', 'More → Items', 'UPI ID', 'Inventory link'].every(t => card.includes(t)));
  ok('the owner\'s sign-in link: emailed, said so, and offered to copy (on screen only)', card.includes(`Emailed to ${OWNER}`) && await page.getByRole('button', { name: 'Copy link' }).isVisible());
  ok('who can use the till', /Priya\s*Owner\s*opens the till with/.test(card) && /Meena\s*Manager\s*opens the till with/.test(card) && /Ravi\s*Cashier\s*PIN only/.test(card), card);
  ok('no PIN and no password anywhere on it', !['2580', '3691', '4826', OWNER_PW, MANAGER_PW].some(x => card.includes(x)));
  ok('the card fits a phone', await fitsPhone());
  await shot('setup-ready');

  eq('the shop, with its name and address', db('shop', SHOP), { shopName: 'Setup Silks', address: '12 Temple Street, Chirala', gstin: null });
  eq('one counter', db('counters', SHOP), [{ name: 'Counter 1' }]);
  eq('three people, each with the right role; the owner has no password or PIN yet (the link sets them)',
    db('people', SHOP).map(p => [p.name, p.role, p.pin, p.password, p.email]),
    [['Meena', 'MANAGER', true, true, MANAGER], ['Priya', 'OWNER', false, false, OWNER], ['Ravi', 'CASHIER', true, false, null]]);

  // ---- the welcome email, the link, and "You're all set" ----
  const mails = () => fs.existsSync(MAILS) ? fs.readFileSync(MAILS, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(m => m.to === OWNER) : [];
  const welcomeMail = mails().find(m => m.kind === 'welcome');
  ok('the welcome email went to the owner, with the link and the first steps', !!welcomeMail && /\/welcome#/.test(welcomeMail.text) && welcomeMail.text.includes('More -> Items'), welcomeMail?.subject);
  const link = /https?:\/\/\S+\/welcome#\S+/.exec(welcomeMail?.text ?? '')?.[0];
  const owner = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await owner.goto(link.replace(/^https?:\/\/[^/]+/, new URL(WEB).origin), { waitUntil: 'load' });
  await owner.locator('#new-password').waitFor({ timeout: 15000 });
  await owner.locator('#new-password').fill(OWNER_PW);
  await owner.locator('#again-password').fill(OWNER_PW);
  // A PIN a member of staff already has is refused (each person's own).
  await owner.locator('#new-pin').fill('4826');
  await owner.getByRole('form', { name: 'Set up your sign-in' }).locator('button[type=submit]').click();
  ok('the owner cannot take a PIN a member of staff already has', await owner.getByText('Someone at your shop already uses that PIN').waitFor({ timeout: 10000 }).then(() => true, () => false));
  await owner.locator('#new-pin').fill('2580');
  await owner.getByRole('form', { name: 'Set up your sign-in' }).locator('button[type=submit]').click();
  // Chosen: the welcome page opens the till straight away (no second sign-in).
  const setOk = await owner.waitForURL(u => !u.pathname.startsWith('/welcome'), { timeout: 20000 }).then(() => true, () => false);
  ok('the owner opens the link, chooses a password and PIN, and is taken straight into the till', setOk);
  await owner.close();
  const allSet = await (async () => { for (let i = 0; i < 20; i++) { const m = mails().find(x => x.kind === 'all-set'); if (m) return m; await new Promise(r => setTimeout(r, 500)); } return null; })();
  ok('"You\'re all set" comes by email: where to sign in, how to start', !!allSet && allSet.text.includes(OWNER) && allSet.text.includes('More -> Items'), allSet?.subject);
  eq('...and now the owner has a password and a PIN', db('people', SHOP).filter(p => p.name === 'Priya').map(p => [p.pin, p.password]), [[true, true]]);
  ok('the manager may mark a payment never arrived; the cashier may not', (() => { const p = db('people', SHOP); return p.find(x => x.name === 'Meena').mayVoid && !p.find(x => x.name === 'Ravi').mayVoid; })());

  await page.getByRole('button', { name: 'Set up another shop' }).click();
  ok('Set up another shop: a fresh step 1', await on('The shop') && (await page.getByLabel('Shop id').inputValue()) === '');
  await fillAll();
  await page.getByLabel('ScaleEzy setup key').fill(KEY);
  await page.getByRole('button', { name: 'Create the shop' }).click();
  eq('the same shop again: refused', await alert(), 'That shop is already set up in the POS.');
  ok('...and taken back to the step it is about: the shop', await on('The shop'));
  eq('...still three people', db('people', SHOP).length, 3);

  // ============================================================================================
  console.log('\nthe people it made, getting in');
  // ============================================================================================
  const till = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  await till.goto(`${WEB}/`, { waitUntil: 'networkidle' });
  await till.getByRole('heading', { name: 'Open the till' }).waitFor();
  await till.getByLabel('Email or phone').fill(MANAGER);
  await till.getByLabel('Password', { exact: true }).fill(MANAGER_PW);
  await till.getByRole('button', { name: 'Open the till' }).click();
  await till.locator('header').first().getByText('Meena').waitFor({ timeout: 30_000 });
  ok('the manager opens the till with the email and password typed on the setup page', (await till.locator('header').first().innerText()).includes('Setup Silks'));
  await till.getByRole('button', { name: 'Sign out', exact: true }).click();
  await till.getByRole('button', { name: /Ravi/ }).waitFor();
  const names = [];
  for (const n of ['Priya', 'Meena', 'Ravi']) names.push(await till.getByRole('button', { name: new RegExp(n) }).count());
  eq('Switch lists all three', names, [1, 1, 1]);
  await till.getByRole('button', { name: /Ravi/ }).click();
  await till.keyboard.type('4826');
  await till.locator('header').first().getByText('Ravi').waitFor({ timeout: 30_000 });
  ok('the cashier gets in with the PIN typed on the setup page', true);
  await till.goto(`${WEB}/staff`, { waitUntil: 'networkidle' });
  ok('and, being a cashier, cannot manage staff', (await till.locator('body').innerText()).includes('Only the owner can change who works the till'));
  await till.close();

  // ============================================================================================
  console.log('\na standalone shop: the owner adds a product and sells it');
  // ============================================================================================
  const shopTill = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  await shopTill.goto(`${WEB}/`, { waitUntil: 'networkidle' });
  await shopTill.getByLabel('Email or phone').fill(OWNER);
  await shopTill.getByLabel('Password', { exact: true }).fill(OWNER_PW);
  await shopTill.getByRole('button', { name: 'Open the till' }).click();
  await shopTill.getByRole('button', { name: /Priya/ }).click({ timeout: 30_000 }).catch(() => {});
  if (await shopTill.getByText("Who's at the till?").count()) { await shopTill.getByRole('button', { name: /Priya/ }).click(); await shopTill.keyboard.type('2580'); }
  await shopTill.locator('header').first().getByText('Priya').waitFor({ timeout: 30_000 });
  ok('the owner opens the till with the password chosen from the link', true);
  await shopTill.goto(`${WEB}/items`, { waitUntil: 'networkidle' });
  await shopTill.getByRole('button', { name: /Add item/ }).click();
  const code = 'FIRST-' + run.toUpperCase();
  await shopTill.getByLabel(/^Code/).first().fill(code);
  await shopTill.getByLabel(/^Name/).first().fill('First cotton saree');
  await shopTill.getByLabel(/^Price/).first().fill('1499');
  const gst = shopTill.getByLabel(/GST/).first();
  if (await gst.evaluate(el => el.tagName === 'INPUT')) await gst.fill('5'); else { await gst.click(); await shopTill.getByRole('option', { name: /^5/ }).first().click().catch(() => {}); }
  await shopTill.getByRole('button', { name: /^Save|^Add$/ }).first().click();
  const listed = await shopTill.getByText('First cotton saree').first().waitFor({ timeout: 10000 }).then(() => true, () => false);
  ok('a standalone shop adds its first product in POS (More -> Items)', listed);
  await shopTill.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  await shopTill.getByLabel('Find an item').fill(code);
  await shopTill.getByLabel('Find an item').press('Enter');
  const inBasket = await shopTill.getByText('First cotton saree').first().waitFor({ timeout: 10000 }).then(() => true, () => false);
  ok('...and it scans straight into a bill', inBasket);
  await shopTill.close();
} catch (e) {
  ok('the run finished', false, String(e?.message ?? e).split('\n').slice(0, 3).join(' | '));
} finally {
  await browser.close();
  db('cleanup', SHOP);
}

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
