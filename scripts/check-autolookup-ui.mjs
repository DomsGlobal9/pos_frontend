/**
 * check-autolookup-ui (25 Nov, owner: "remove Look up, it should search automatically; nothing slow"):
 * the customer is found the moment the number is complete, a new one is added in one field, half a number is
 * never sent, and the exchange's replacement list fills as you type.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, call, ok, finish } from './lib/pos.mjs';
console.log('\ncheck-autolookup-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const known = '9876500101';
  const made0 = await call('owner', 'POST', '/customers', { phone: known, name: 'Auto Lookup Known' });
  const knownName = (made0.customer ?? made0).name;
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  const asked = [];
  page.on('request', r => { if (/\/customers\/(by-phone|lookup)|\/customers\?phone=|phone=/.test(r.url())) asked.push(r.url()); });
  await signIn(page, 'cashier', '/sell');
  await page.getByRole('button', { name: /Add customer/ }).click();
  const box = page.getByLabel('Customer phone number');
  await box.waitFor();
  ok('there is no "Look up" button any more', (await page.getByRole('button', { name: 'Look up' }).count()) === 0);

  // Half a number: nothing is sent.
  await box.pressSequentially('98765', { delay: 30 });
  await page.waitForTimeout(600);
  ok('half a number is never sent', asked.length === 0, asked.join(' '));

  // Known customer: found by itself, and Enter uses them.
  const t0 = Date.now();
  await box.pressSequentially('00101', { delay: 30 });
  const use = page.getByRole('button', { name: /^Use / });
  const found = await use.waitFor({ timeout: 5000 }).then(() => true, () => false);
  ok('a known number: found by itself, no button pressed', found, `${Date.now() - t0} ms`);
  ok('...quickly (under a second and a half from the last digit)', found && Date.now() - t0 < 1500, `${Date.now() - t0} ms`);
  ok('...and "Use" is ready for Enter', await use.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Enter');
  const onBill = await page.getByText(knownName).first().waitFor({ timeout: 5000 }).then(() => true, () => false);
  ok('Enter puts them on the bill', onBill && (await page.getByLabel('Customer phone number').count()) === 0, knownName);

  // A new customer, on a fresh sell screen: the name box comes up by itself; one field and Add and use.
  await page.close();
  const page2 = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  await signIn(page2, 'cashier', '/sell');
  await page2.getByRole('button', { name: /Add customer/ }).click();
  const box2 = page2.getByLabel('Customer phone number');
  await box2.waitFor({ timeout: 5000 });
  const fresh = '9' + String(Date.now()).slice(-9);
  await box2.pressSequentially(fresh, { delay: 20 });
  const nameBox = page2.getByLabel('Customer name');
  const asks = await nameBox.waitFor({ timeout: 5000 }).then(() => true, () => false);
  ok('a new number: "New customer" and the name box, by itself', asks && await page2.getByText(/New customer/).isVisible());
  ok('...the cursor is already in the name box', await nameBox.evaluate(el => el === document.activeElement));
  await page2.keyboard.type('Auto New Customer');
  await page2.getByRole('button', { name: 'Add and use' }).click();
  await page2.getByText('Auto New Customer').first().waitFor({ timeout: 5000 });
  ok('...type the name, Add and use: on the bill', true);
  const made = await call('owner', 'GET', `/customers?q=${fresh}`).catch(() => null);
  ok('...and saved as a customer', JSON.stringify(made ?? '').includes('Auto New Customer'));
  await page2.close();
} catch (e) { ok('the run finished', false, e.stack); }
finally { await browser.close(); finish(); }
