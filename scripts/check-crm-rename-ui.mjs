/**
 * check-crm-rename-ui -- renaming a customer the till has linked to CRM, as a cashier does it (19 Nov).
 *
 * The REAL local CRM (4008) is asked first. Here the till's link names a person CRM does not know (a
 * placeholder id: CRM removed or replaced them), so the link is stale: the cashier must see "Saved", the new
 * name must be on the till, and a fresh link must be queued. No error that reads as if the customer on the
 * screen did not exist. Runs on the till's own test shop "pos-crm-e2e" (made by
 * backend/src/scripts/verify-crm-real.ts link); its customers get placeholder CRM ids first and the fresh
 * link is removed straight after, so nothing is sent to CRM. Needs the till's server with the CRM settings.
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, API, db, ok, eq, finish } from './lib/pos.mjs';

const SHOP = 'pos-crm-e2e';
const SHOTS = process.env.SHOTS ?? null;
console.log('\ncheck-crm-rename-ui\n');

const custs = db(`return await p.customer.findMany({ where: { clientId: args[0], deletedAt: null }, select: { id: true, name: true }, orderBy: { createdAt: 'asc' } });`, SHOP);
if (!custs.length) throw new Error('Run backend/src/scripts/verify-crm-real.ts link first.');
const placeholders = () => db(`for (const c of args[1]) await p.crmCustomerLink.upsert({ where: { customerId: c.id }, update: { crmCustomerId: 'crm-placeholder-' + c.id, linkedAt: new Date() }, create: { customerId: c.id, clientId: args[0], crmCustomerId: 'crm-placeholder-' + c.id, linkedAt: new Date() } }); return true;`, SHOP, custs);
placeholders();
db(`await p.inventoryLink.update({ where: { clientId: args[0] }, data: { connected: true, platformClientId: 'crm-identity-test' } }); return true;`, SHOP);
const target = custs[0];

const open = await (await fetch(`${API}/auth/open`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: 'crm-e2e@example.test', password: 'crm-e2e-pass-7391', shopId: SHOP, deviceId: 'crm-rename-ui' }) })).json();
ok('(the test shop\'s owner opens its till)', open.success === true, JSON.stringify(open).slice(0, 160));

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const [w, h, device] of [[390, 800, 'phone'], [1366, 860, 'laptop']]) {
    placeholders();
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await page.goto(`${WEB}/scaleezy-mark.svg`);
    await page.evaluate(d => localStorage.setItem('pos.session.v1', JSON.stringify({ tillToken: d.tillToken, staffToken: d.staffToken, offlineKey: d.offlineKey, shopName: 'POS CRM end-to-end', person: d.person })), open.data);
    await page.goto(`${WEB}/customers/${target.id}`, { waitUntil: 'networkidle' });
    const wanted = `CRM link test A on the ${device}`;
    await page.getByRole('button', { name: /Change name|Add name/ }).click();
    await page.getByRole('dialog').getByRole('textbox').fill(wanted);
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    const saved = await page.getByText('Saved. Their next bills carry it.').first().waitFor({ timeout: 10000 }).then(() => true, () => false);
    // Straight away: the fresh link is not left for the server's link job to send.
    const link = db(`const l = await p.crmCustomerLink.findUnique({ where: { customerId: args[0] } }); await p.crmCustomerLink.deleteMany({ where: { customerId: args[0] } }); return l;`, target.id);
    ok(`${device}: the cashier sees "Saved", not an error about a customer who is right there`, saved, (await page.locator('body').innerText()).slice(0, 200));
    eq(`${device}: ...the new name is on the till`, db(`return (await p.customer.findUnique({ where: { id: args[0] }, select: { name: true } })).name;`, target.id), wanted);
    ok(`${device}: ...and on the screen`, await page.getByRole('heading', { name: wanted }).isVisible());
    ok(`${device}: ...and the stale link was replaced by a fresh one to be made`, !!link && link.crmCustomerId === null, JSON.stringify(link));
    const row = await page.locator('h1 + div').first().boundingBox();
    ok(`${device}: the number and "Change name" sit cleanly, with no stray dot`, !(await page.locator('h1 + div').first().innerText()).includes('·') && !!row, (await page.locator('h1 + div').first().innerText()));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/crm-rename-${device}.png` });
    await page.close();
  }
} finally {
  await browser.close();
  db(`await p.inventoryLink.update({ where: { clientId: args[0] }, data: { connected: false } }); await p.crmCustomerLink.deleteMany({ where: { clientId: args[0] } }); await p.customer.update({ where: { id: args[1] }, data: { name: args[2] } }); return true;`, SHOP, target.id, target.name);
}
finish();
