/**
 * Consent is ticked at the counter (12 Nov, owner), for a new customer AND for one the till already
 * knows: on the real local server and database. Real clicks, so a tick that does not reach the server
 * shows up here.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, call, ok, finish } from './lib/pos.mjs';

console.log('\ncheck-consent-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const phone = () => `9${String(Date.now()).slice(-9)}`;
const consentOf = async (p) => (await call('cashier', 'GET', `/customers/by-phone/${p}`))?.marketingConsent;
const openBox = async (p) => {
  // A fresh basket each time: the one before still has its customer on it.
  await page.evaluate(() => localStorage.removeItem('pos.basket.v2'));
  await page.goto(`${WEB}/sell`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Add customer' }).click();
  await page.getByLabel('Customer phone number').fill(p);
  // 25 Nov: no Look up button: the till looks by itself once the number is complete.
};
const tick = () => page.getByRole('checkbox', { name: /Happy to receive offers/ });

try {
  await signIn(page, 'cashier', '/sell');

  const fresh = phone();
  await openBox(fresh);
  await page.getByLabel('Customer name').fill('Consent New');
  await tick().check();
  await page.getByRole('button', { name: 'Add and use' }).click();
  await page.getByRole('button', { name: 'Add customer' }).waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {});
  ok('a new customer ticked at the counter is saved as agreed', await consentOf(fresh) === true);

  const known = phone();
  await call('cashier', 'POST', '/customers', { phone: known, name: 'Consent Known' });
  ok('a known customer starts not agreed', await consentOf(known) === false);
  await openBox(known);
  ok('the counter box offers the tick for a known customer who has not agreed', await tick().waitFor({ timeout: 10_000 }).then(() => true, () => false));
  await page.getByRole('button', { name: /^Use / }).click();
  await page.waitForTimeout(800);
  ok('used without the tick: nothing changes', await consentOf(known) === false);

  await openBox(known);
  await tick().check();
  await page.getByRole('button', { name: /^Use / }).click();
  await page.waitForTimeout(1200);
  ok('ticked and used: now agreed', await consentOf(known) === true);
  ok('and the bill has them', await page.getByText('Consent Known').first().isVisible());

  await openBox(known);
  await page.getByRole('button', { name: /^Use / }).waitFor({ timeout: 10_000 });
  ok('once agreed, the tick is not offered again', (await tick().count()) === 0);

  // 21 Dec (#3): what Inventory says of her offers consent, passed on with the number lookup.
  let said = null
  let slow = 0
  await page.route('**/customers/by-phone/*/offers', async route => {
    if (slow) await new Promise(r => setTimeout(r, slow))
    await route.fulfill({ json: { success: true, data: said } }).catch(() => {})
  })
  const inv = phone();
  await call('cashier', 'POST', '/customers', { phone: inv, name: 'Consent Inventory' });
  said = { agreed: true, stopped: false }
  await openBox(inv);
  await page.getByText('Already agreed.').waitFor({ timeout: 10_000 });
  ok('Inventory has her agreed: the box shows ticked, and is not for the cashier to change', await tick().isChecked() && await tick().isDisabled());
  await page.getByRole('button', { name: /^Use / }).click();
  await page.waitForTimeout(800);
  ok('using her without a tick does not copy that yes into this till', await consentOf(inv) === false);
  said = { agreed: false, stopped: true }
  await openBox(inv);
  await page.getByText(/asked for no messages/).waitFor({ timeout: 10_000 });
  ok('she replied STOP: no box, and the cashier is told', (await tick().count()) === 0 && await page.getByText(/asked for no messages/).isVisible());
  said = null
  await openBox(inv);
  await page.getByRole('button', { name: /^Use / }).waitFor({ timeout: 10_000 });
  ok('Inventory says nothing: the box is as it always was', await tick().isEnabled() && !(await tick().isChecked()));

  // A slow Inventory never holds up a known customer.
  slow = 6000
  const began = Date.now();
  await openBox(inv);
  await page.getByRole('button', { name: /^Use / }).waitFor({ timeout: 10_000 });
  const took = Date.now() - began;
  ok('a slow Inventory: the customer is ready to use at once', took < 5000, `${took} ms`);
  slow = 0

  // A tick made for one number must not follow the cashier to the next, least of all to a STOP.
  await openBox(inv);
  await tick().check();
  said = { agreed: false, stopped: true }
  const next = phone();
  await call('cashier', 'POST', '/customers', { phone: next, name: 'Consent Next' });
  await page.getByLabel('Customer phone number').fill(next);
  await page.getByText(/asked for no messages/).waitFor({ timeout: 10_000 });
  await page.getByRole('button', { name: /^Use / }).click();
  await page.waitForTimeout(800);
  ok('a tick for one number is never sent for the next', await consentOf(next) === false && await consentOf(inv) === false);
} catch (error) {
  ok('the run finished', false, error.stack);
} finally {
  await browser.close();
  finish();
}
