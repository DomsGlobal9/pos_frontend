/**
 * Live (12 Nov, owner: "everything in a blink, without refresh"): a change made elsewhere in the shop
 * shows on an open screen within a couple of seconds, with no reload and no timer.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { API, signIn, call, token, ok, finish } from './lib/pos.mjs';

console.log('\ncheck-live-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });

try {
  // The stream itself: opens, and carries a message when something changes.
  const ctl = new AbortController();
  const res = await fetch(`${API}/live`, { headers: { Authorization: `Bearer ${await token('owner')}` }, signal: ctl.signal });
  ok('GET /live opens as an event stream', res.ok && /text\/event-stream/.test(res.headers.get('content-type') ?? ''), `${res.status} ${res.headers.get('content-type')}`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  const heard = (async () => { let all = ''; for (;;) { const { value, done } = await reader.read(); if (done) return all; all += value; if (all.includes('data: ')) return all; } })();
  const unsigned = await fetch(`${API}/live`);
  ok('and not without a sign-in', unsigned.status === 401, String(unsigned.status));

  // 3 Dec, live on sphl: a POST that only ASKS (a return's price, a heartbeat) said "something changed",
  // every screen refetched -- the price check too -- and the return screen looped, "Record return" flicking
  // off under the cashier's finger. Asking must be silent; a real change below must still be heard.
  {
    const quiet = new AbortController();
    const q = await fetch(`${API}/live`, { headers: { Authorization: `Bearer ${await token('owner')}` }, signal: quiet.signal });
    const qr = q.body.pipeThrough(new TextDecoderStream()).getReader();
    let said = '';
    const listening = (async () => { try { for (;;) { const { value, done } = await qr.read(); if (done) return; said += value; } } catch { /* stopped */ } })();
    const bills = await call('owner', 'GET', '/bills');
    const bill = (bills.bills ?? bills.items ?? bills).find?.(b => b.status === 'COMPLETED') ?? null;
    const detail = bill ? await call('owner', 'GET', `/bills/${bill.id}`) : null;
    const line = detail?.lines?.find(l => (l.qty - (l.returnedQty ?? 0)) > 0);
    if (line) await call('owner', 'POST', `/returns/bill/${bill.id}/quote`, { lines: [{ saleLineId: line.id, qty: 1 }] }, { raw: true });
    await call('owner', 'POST', '/devices/heartbeat', { deviceId: 'live-quiet-check', pendingCount: 0 }, { raw: true });
    await new Promise(r => setTimeout(r, 3000));
    quiet.abort(); await listening;
    ok('asking (a return\'s price, a heartbeat) tells no screen to refetch', !said.includes('data: '), said.slice(0, 160));
  }

  await signIn(page, 'owner', '/customers');
  // Off in automated browsers unless asked (lib/live.js); then a plain load, as networkidle never comes.
  await page.evaluate(() => localStorage.setItem('pos.live', 'on'));
  await page.reload({ waitUntil: 'load' });
  await page.getByText('Customers', { exact: true }).first().waitFor({ timeout: 10_000 });
  await page.waitForTimeout(1500);

  const name = `Live ${Date.now().toString().slice(-6)}`;
  const t0 = Date.now();
  await call('cashier', 'POST', '/customers', { phone: `9${String(Date.now()).slice(-9)}`, name });
  const msg = await Promise.race([heard, new Promise(r => setTimeout(() => r(''), 5000))]);
  ok('a change at another till reaches the stream', /"topics":\[[^\]]*"customers"/.test(msg), msg.slice(0, 120));
  ctl.abort();

  const shown = await page.getByText(name).waitFor({ timeout: 5000 }).then(() => true, () => false);
  const took = Date.now() - t0;
  ok('and the open Customers screen shows the new customer by itself, no reload', shown, `${took} ms`);
  ok('within about two seconds (the old timer was none on this screen)', shown && took < 2500, `${took} ms`);

  // 25 Nov (owner: "it should refresh automatically"): a SETTING changed elsewhere -- here the shop's
  // name, which the header holds for the whole day -- used to show only after a reload.
  const before = (await call('owner', 'GET', '/shop')).shop?.shopName;
  ok('the shop has a name to put back', Boolean(before));
  const renamed = `Live shop ${Date.now().toString().slice(-5)}`;
  const t1 = Date.now();
  await call('owner', 'PUT', '/shop/details', { shopName: renamed });
  const header = await page.locator('header').getByText(renamed).waitFor({ timeout: 5000 }).then(() => true, () => false);
  ok('a setting changed at another screen (the shop name) shows in the open header, no reload', header, `${Date.now() - t1} ms`);
  if (before) await call('owner', 'PUT', '/shop/details', { shopName: before });
  ok('and changing it back shows too', await page.locator('header').getByText(before, { exact: true }).waitFor({ timeout: 5000 }).then(() => true, () => false));

  // The case the old wiring missed: the Staff list was refetched by nothing. Rename a cashier
  // elsewhere; the open Staff screen shows it by itself. Then the name goes back.
  await page.goto(page.url().replace(/\/customers.*$/, '/staff'), { waitUntil: 'load' });
  const people = await call('owner', 'GET', '/staff');
  const someone = (Array.isArray(people) ? people : people.people ?? []).find(x => /cashier/i.test(JSON.stringify(x.roles ?? x.role ?? '')));
  ok('a cashier to rename', Boolean(someone), JSON.stringify(people).slice(0, 160));
  await page.getByText(someone.name, { exact: true }).first().waitFor({ timeout: 10_000 });
  await page.waitForTimeout(1500);
  const newName = `Live staff ${Date.now().toString().slice(-5)}`;
  const t2 = Date.now();
  try {
    await call('owner', 'PATCH', `/staff/${someone.id}`, { name: newName });
    const seen = await page.getByText(newName).first().waitFor({ timeout: 5000 }).then(() => true, () => false);
    ok('a staff change made elsewhere shows on the open Staff screen, no reload', seen, `${Date.now() - t2} ms`);
  } finally {
    await call('owner', 'PATCH', `/staff/${someone.id}`, { name: someone.name });
  }
  ok('and the name is put back', await page.getByText(someone.name, { exact: true }).first().waitFor({ timeout: 5000 }).then(() => true, () => false));
} catch (error) {
  ok('the run finished', false, error.stack);
} finally {
  await browser.close();
  finish();
}
