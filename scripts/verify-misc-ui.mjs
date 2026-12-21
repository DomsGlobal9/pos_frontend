/**
 * verify-misc-ui -- the controls no other suite presses, on the real local till with sign-in.
 *
 *     node scripts/verify-misc-ui.mjs [screenshot-folder]
 *
 * Every row under More; Home's tiles; Settings' UPI ID (owner saves and removes; a cashier cannot);
 * the day close for another day and a cashier's view of it; reports for chosen dates; Staff (change
 * a PIN and a role, remove, bring back, a manager's own password opens the till); the "which shop?"
 * choice; closing the camera and a blocked camera; "Try again" on a sale that needs a look.
 */
import fs from 'node:fs';
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, API, call, signIn, db, ok, eq, finish, fits, noRawErrors, eventually, answerAsked, pickDate } from './lib/pos.mjs';

const SHOTS = process.argv[2] ?? null;
const run = Date.now().toString(36);
const KEY = process.env.POS_PLATFORM_KEY ?? /^PLATFORM_SETUP_KEY=(.+)$/m.exec(fs.readFileSync('D:/villy/pos/backend/.env', 'utf8'))?.[1]?.trim();

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const page = await context.newPage();
const answers = answerAsked(page)   // in-app question box, not window.prompt
const text = () => page.locator('body').innerText();
const see = (t, ms = 10_000) => page.getByText(t, { exact: false }).first().waitFor({ timeout: ms }).then(() => true, () => false);
const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }); };

console.log('\nverify-misc-ui\n');
try {
  // ==========================================================================================
  console.log('More and Home');
  // ==========================================================================================
  await signIn(page, 'owner', '/more');
  const rows = [['Bills', '/bills'], ['Payments to check', '/payment-checks'], ['Activity', '/activity'], ['Shift and drawer', '/shift'],
    ['Close the day', '/day-close'], ['Inventory link', '/inventory-link'], ['Reports', '/reports'], ['Waiting to sync', '/sync'],
    ['Settings', '/settings'], ['Devices', '/devices'], ['Staff', '/staff'], ['Connections', '/connections'], ['Go to Sell', '/sell']];
  for (const [name, path] of rows) {
    await page.goto(`${WEB}/more`, { waitUntil: 'networkidle' });
    await page.getByRole('link', { name: new RegExp(`^${name}`) }).first().click();
    await page.waitForURL(new RegExp(`${path}$`));
    ok(`More: "${name}" opens ${path}, with no raw error`, noRawErrors(await text()));
  }
  for (const [name, path] of [['Orders', '/orders'], ['Drawer', '/shift'], ['All bills', '/bills']]) {
    await page.goto(`${WEB}/`, { waitUntil: 'networkidle' });
    await page.locator('main, .shell-content').getByRole('link', { name: new RegExp(`^${name}`) }).first().click();
    await page.waitForURL(new RegExp(`${path}$`));
    ok(`Home: "${name}" opens ${path}`, true);
  }

  // ==========================================================================================
  console.log('\nSettings: the UPI ID');
  // ==========================================================================================
  await page.goto(`${WEB}/settings`, { waitUntil: 'networkidle' });
  await page.getByLabel('UPI ID').fill(`misc${run}@okaxis`);
  await page.getByRole('region', { name: 'UPI payments' }).getByRole('button', { name: 'Save' }).click();
  ok('the owner saves a UPI ID', await see('The payment screen will show a QR'));
  await page.getByRole('button', { name: 'Remove the UPI QR' }).click();
  ok('and removes it', await see('No QR will be shown'));
  eq('removed in the database too', db('return (await p.shopSettings.findUnique({ where: { clientId: "dev-shop" }, select: { upiId: true } })).upiId'), null);
  await signIn(page, 'cashier', '/settings');
  ok('a cashier sees it, cannot change it, and is told why', await page.getByLabel('UPI ID').isDisabled() && await see('Only the owner can change this'));

  // ==========================================================================================
  console.log('\nthe day close and reports, other days');
  // ==========================================================================================
  await page.goto(`${WEB}/day-close`, { waitUntil: 'networkidle' });
  // 13 Oct audit: the whole shop's day, and the drawer's cash in it, is for a manager or the owner.
  ok('a cashier is told the day figures are for a manager or the owner', await see('Only a manager or the owner can see the day'));
  await signIn(page, 'manager', '/day-close');
  const d = new Date(); d.setDate(d.getDate() - 3);
  const past = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  await pickDate(page.getByLabel('Day'), past);
  await page.waitForLoadState('networkidle');
  ok('another day can be picked and read', await see('Net sales') && noRawErrors(await text()));
  await page.goto(`${WEB}/reports`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Choose dates' }).click();
  await pickDate(page.getByLabel('From'), past);
  await pickDate(page.getByLabel('To'), past);
  await page.waitForLoadState('networkidle');
  ok('reports for chosen dates', /sales/i.test(await text()) && noRawErrors(await text()));
  for (const period of ['Yesterday', 'Last 7 days', 'Last 30 days', 'Today']) {
    await page.getByRole('button', { name: period, exact: true }).click();
    await page.waitForLoadState('networkidle');
    ok(`reports: ${period}`, noRawErrors(await text()));
  }

  // ==========================================================================================
  console.log('\nStaff');
  // ==========================================================================================
  await signIn(page, 'owner', '/staff');
  await page.getByRole('button', { name: /Add person/ }).click();
  await page.getByLabel('Name').fill(`Kiran ${run}`);
  await page.getByRole('button', { name: 'Manager', exact: true }).click();
  await page.getByLabel('PIN').fill('7351');
  ok('Staff: the browser does not remember the PIN typed for a person', await page.getByLabel('PIN').getAttribute('autocomplete') === 'off');
  await page.getByLabel('Email').fill(`kiran-${run}@example.test`);
  await page.getByLabel('Password', { exact: true }).fill('kiran-pass-1');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  ok('the owner adds a manager with a password', await see(`Kiran ${run} can now take the till`));
  const row = page.locator(`[data-person="Kiran ${run}"]`);
  ok('listed as a manager who can open the till', /Manager · PIN set · can open the till/.test(await row.innerText()));
  const opened = await (await fetch(`${API}/auth/open`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: `kiran-${run}@example.test`, password: 'kiran-pass-1' }) })).json();
  ok('that manager can open a till with it', !!opened.data?.tillToken);
  await row.getByRole('button', { name: 'Change' }).click();
  await page.getByLabel('New PIN').fill('7352');
  await page.getByRole('button', { name: 'Cashier', exact: true }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  ok('Change: a new PIN and a new role, saved', await see('Saved.') && await eventually(async () => /Cashier/.test(await row.innerText())));
  answers.push(false);
  await row.getByRole('button', { name: 'Remove' }).click();
  ok('Remove, answered no: still there', !/removed/.test(await row.innerText()));
  answers.push(true);
  await row.getByRole('button', { name: 'Remove' }).click();
  ok('Remove, answered yes: removed, kept on the list', await see(`Kiran ${run} removed`) && await row.getByText(/removed/).waitFor({ timeout: 10_000 }).then(() => true, () => false));
  const refused = await (await fetch(`${API}/auth/open`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: `kiran-${run}@example.test`, password: 'kiran-pass-1' }) })).json();
  ok('a removed person cannot open the till', refused.success === false);
  await row.getByRole('button', { name: 'Bring back' }).click();
  ok('Bring back', await see(`Kiran ${run} is back`));
  ok('the owner has no Remove button on themselves', (await page.locator('[data-person="Lakshmi (owner)"]').getByRole('button', { name: 'Remove' }).count()) === 0);
  await shot('staff');

  // ==========================================================================================
  console.log('\nthe "which shop?" choice');
  // ==========================================================================================
  const email = `twoshops-${run}@example.test`;
  for (const [cid, name] of [[`misc-a-${run}`, 'Shop A'], [`misc-b-${run}`, 'Shop B']]) {
    await fetch(`${API}/platform/shops`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-platform-key': KEY },
      body: JSON.stringify({ clientId: cid, shopName: `${name} ${run}`, owner: { name: 'Owner', email, password: 'two-shops-1', pin: '5827' } }) });
  }
  const guest = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await guest.goto(`${WEB}/`, { waitUntil: 'networkidle' });
  await guest.getByLabel('Email or phone').fill(email);
  await guest.getByLabel('Password', { exact: true }).fill('two-shops-1');
  await guest.getByRole('button', { name: 'Open the till' }).click();
  await guest.getByText(/Which one is this till for\?/).waitFor();   // the picker's words since it was reworded
  ok('one person, two shops: asked which', await guest.getByRole('button', { name: `Shop B ${run}` }).isVisible());
  await guest.getByRole('button', { name: `Shop B ${run}` }).click();
  await guest.locator('header').first().getByText(`Shop B ${run}`).waitFor();
  ok('and the till opens for the one chosen', true);
  await guest.close();

  // ==========================================================================================
  console.log('\nthe camera');
  // ==========================================================================================
  const blocked = await browser.newContext({ viewport: { width: 390, height: 844 } });
  // A shop's browser where the camera was refused: the browser answers "not allowed".
  await blocked.addInitScript(() => {
    if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' }));
  });
  const cam = await blocked.newPage();
  await signIn(cam, 'cashier', '/sell');
  await cam.getByRole('button', { name: 'Scan with camera' }).click();
  await cam.getByText(/blocked for this site|No camera could be opened/).first().waitFor({ timeout: 10_000 }).catch(() => {});
  const blockedMsg = await cam.getByRole('dialog', { name: 'Scan with camera' }).innerText().catch(() => '');
  ok('no camera allowed: said plainly, with what to do instead', /blocked for this site|No camera could be opened/.test(blockedMsg), blockedMsg.slice(0, 160));
  await cam.getByRole('dialog', { name: 'Scan with camera' }).getByRole('button', { name: 'Close', exact: true }).click();   // the problem view's one button
  ok('Close closes it, the till still there', (await cam.getByRole('dialog', { name: 'Scan with camera' }).count()) === 0 && await cam.getByLabel('Find an item').isVisible());
  await blocked.close();

  // ==========================================================================================
  console.log('\n"Try again" on a sale that needs a look');
  // ==========================================================================================
  await signIn(page, 'cashier', '/sync');
  const cot = (await call('cashier', 'GET', '/sales/items?q=COT-010')).items.find(i => i.code === 'COT-010');
  const counterId = (await call('cashier', 'GET', '/shop')).counters[0].id;
  await page.evaluate(({ id, counterId }) => {
    const now = new Date().toISOString();
    localStorage.setItem('pos.outbox.v1', JSON.stringify([{
      onceKey: `misc-try-${Date.now()}`, createdAt: now, attempts: 1, state: 'needs_attention', message: 'Rs 1 still to pay.',
      body: { onceKey: `misc-try-${Date.now()}`, counterId, lines: [{ itemId: id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: 100 }], madeOfflineAt: now },
      restore: { lines: [] }, summary: { totalPaise: 100, pieces: 1, first: 'Cotton saree', more: 0, paidBy: ['CASH'] }
    }]));
  }, { id: cot.id, counterId });
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.waitForTimeout(1500);
  const entry = await page.evaluate(() => JSON.parse(localStorage.getItem('pos.outbox.v1'))[0]);
  ok('Try again sends it; refused again, it stays "needs a look" with the server\'s own words', entry.state === 'needs_attention' && entry.attempts === 2 && /still to pay/i.test(entry.message), JSON.stringify(entry).slice(0, 200));
  answers.push(true);
  await page.getByRole('button', { name: 'Remove' }).click();
  ok('and Remove clears it', await see('Everything is sent'));
} catch (e) {
  await page.screenshot({ path: 'C:/Users/HP/AppData/Local/Temp/claude/D--villy-inventory/b0515222-d1e8-4e80-92e0-ce262eaa409d/scratchpad/sweep/misc-fail.png' }).catch(() => {});
  ok('the run finished', false, String(e?.message ?? e).split('\n').slice(0, 3).join(' | '));
} finally {
  await browser.close();
  // The test manager added here is taken off the list, so the local shop does not grow a crowd of them.
  db('return p.user.updateMany({ where: { clientId: "dev-shop", name: { startsWith: "Kiran " } }, data: { status: "SUSPENDED", approvalPinHash: null } })');
  for (const cid of [`misc-a-${run}`, `misc-b-${run}`]) {
    db(`const cid = args[0];
      await p.tillSession.deleteMany({ where: { clientId: cid } }); await p.auditLog.deleteMany({ where: { clientId: cid } });
      await p.userRole.deleteMany({ where: { user: { clientId: cid } } }); await p.user.deleteMany({ where: { clientId: cid } });
      await p.rolePermission.deleteMany({ where: { role: { clientId: cid } } }); await p.role.deleteMany({ where: { clientId: cid } });
      await p.device.deleteMany({ where: { clientId: cid } }); await p.counter.deleteMany({ where: { clientId: cid } });
      return p.shopSettings.deleteMany({ where: { clientId: cid } });`, cid);
  }
}
finish();
