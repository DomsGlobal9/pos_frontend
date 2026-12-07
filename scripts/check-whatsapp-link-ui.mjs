/**
 * check-whatsapp-link-ui (25 Nov): linking the shop's own WhatsApp from POS → Settings, against a stand-in
 * WhatsApp service on 127.0.0.1:18099 (the till's server started with WHATSAPP_SERVICE_URL pointing at it).
 * A QR that refreshes, connected by itself, "Link a different phone" with a confirm, the code route, a cashier
 * linking too (the owner's word), and nothing spilling sideways on a desk or a phone.
 *
 *     node scripts/check-whatsapp-link-ui.mjs [screenshot-folder]
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, ok, finish, fits } from './lib/pos.mjs';
import { startWhatsApp } from './lib/wa-standin.mjs';

const SHOTS = process.argv[2] ?? null;

console.log('\ncheck-whatsapp-link-ui\n');
// 8 Dec: the check starts the stand-in itself; it used to be started by hand, and the check failed when it was not.
const wa = await startWhatsApp();
const links = async () => wa.links();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  if (!(await wa.configured())) throw new Error('The till server has no WhatsApp: start it with WHATSAPP_SERVICE_URL=http://localhost:18099 (see lib/wa-standin.mjs).');
  await wa.set('NOT_LINKED');
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  await signIn(page, 'owner', '/settings');
  const card = page.getByRole('region', { name: 'WhatsApp' });
  await card.waitFor({ timeout: 15_000 });
  ok('Settings shows WhatsApp: not linked', await card.getByText('Not linked', { exact: true }).isVisible());
  ok('...says it can be linked here or in Inventory', await card.getByText('linked here or in Inventory').isVisible());
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/wa-1-not-linked.png` });

  await card.getByRole('button', { name: 'Link your WhatsApp' }).click();
  const qr = card.getByRole('img', { name: /QR to scan/ });
  await qr.waitFor({ timeout: 15_000 });
  ok('Link your WhatsApp: a QR appears, with the steps', await card.getByText('Linked devices').first().isVisible());
  await card.getByText('Being linked', { exact: true }).waitFor({ timeout: 6000 }).catch(() => {});
  ok('...and the label says "Being linked"', await card.getByText('Being linked', { exact: true }).isVisible());
  const first = await qr.getAttribute('src');
  ok('...a real image, passed straight through', /^data:image\/png;base64,/.test(first ?? ''));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/wa-2-qr.png` });
  await fits(page, 'qr panel');
  const n0 = await links();
  await page.waitForTimeout(20_500);
  const second = await qr.getAttribute('src');
  ok('after 18 s a fresh QR replaces it by itself', second && second !== first && (await links()) === n0 + 1, `${n0} -> ${await links()}`);

  // The phone scans: the stand-in says Connected; the screen closes the panel by itself.
  const t0 = Date.now();
  wa.flip('CONNECTED');   // the phone scans: the screen must notice by itself
  await card.getByText(/Connected · ••••4321/).waitFor({ timeout: 8_000 });
  ok('the phone scans: "Connected · ••••4321" by itself, the panel closes', (await card.getByRole('img', { name: /QR to scan/ }).count()) === 0, `${Date.now() - t0} ms`);
  ok('...within about 3 seconds', Date.now() - t0 < 4_000, `${Date.now() - t0} ms`);
  ok('...and says so in a message', await page.getByText(/WhatsApp linked: ••••4321/).isVisible());
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/wa-3-connected.png` });
  const n1 = await links();
  await page.waitForTimeout(20_000);
  ok('once connected, no more QRs are asked for', (await links()) === n1);

  // Link a different phone: asked first, in POS's own box.
  await card.getByRole('button', { name: 'Link a different phone' }).click();
  const ask = page.getByRole('dialog');
  await ask.waitFor({ timeout: 5000 });
  ok('"Link a different phone" asks first, saying Inventory and CRM change too', await ask.getByText(/Inventory and CRM use the same number/).isVisible());
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/wa-4-confirm.png` });
  await ask.getByRole('button', { name: 'Cancel' }).click();
  ok('...Cancel keeps the number', await card.getByText(/Connected · ••••4321/).isVisible());
  await card.getByRole('button', { name: 'Link a different phone' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Unlink and link another' }).click();
  await card.getByRole('img', { name: /QR to scan/ }).waitFor({ timeout: 15_000 });
  ok('...confirmed: unlinked, and a new QR at once', await card.getByText(/Logged out|Being linked/).first().isVisible());

  // The code route.
  await card.getByRole('button', { name: 'Link with a code instead' }).click();
  const phone = card.getByLabel("WhatsApp number of the shop's phone");
  await phone.fill('98765');
  ok('a code: the button waits for a full number', await card.getByRole('button', { name: 'Get the code' }).isDisabled());
  const nc = await links();
  await phone.fill('98765 43210');
  await card.getByRole('button', { name: 'Get the code' }).click();
  await card.getByText('K7P2QX9M').waitFor({ timeout: 10_000 });
  ok('...the 8-letter code, large, with where to enter it', await card.getByText('Link with phone number instead').isVisible());
  await page.waitForTimeout(20_000);
  ok('...and a code is never asked for again by itself', (await links()) === nc + 1, `${nc} -> ${await links()}`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/wa-5-code.png` });
  await card.getByRole('button', { name: 'Cancel' }).click();
  ok('Cancel closes the panel', (await card.getByLabel("WhatsApp number of the shop's phone").count()) === 0);
  await page.close();

  // A cashier links too (the owner's word), on a phone.
  await wa.set('NOT_LINKED');
  const phonePage = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await signIn(phonePage, 'cashier', '/settings');
  const pc = phonePage.getByRole('region', { name: 'WhatsApp' });
  await pc.waitFor({ timeout: 15_000 });
  await pc.getByRole('button', { name: 'Link your WhatsApp' }).click();
  await pc.getByRole('img', { name: /QR to scan/ }).waitFor({ timeout: 15_000 });
  ok('a cashier can link too, on a phone', true);
  await fits(phonePage, 'phone, QR');
  if (SHOTS) await phonePage.screenshot({ path: `${SHOTS}/wa-6-cashier-phone.png`, fullPage: true });
  wa.flip('CONNECTED');   // the phone scans: the screen must notice by itself
  await pc.getByText(/Connected · ••••4321/).waitFor({ timeout: 8_000 });
  ok('...and sees it connect', true);
  await phonePage.close();
} catch (e) {
  ok('the run finished', false, e.stack);
} finally {
  await wa.close();
  await browser.close();
  finish();
}
