/**
 * check-sign-out-ui (25 Nov, owner: "there is no sign-out button"): Sign out in the header on every screen size,
 * and More -> Sign out with both ways explained. Signing out leaves the till open at "Who's at the till?".
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, ok, finish, fits } from './lib/pos.mjs';
const SHOTS = process.argv[2] ?? null;
console.log('\ncheck-sign-out-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const [name, opts] of [['desk', { viewport: { width: 1366, height: 900 } }], ['narrow desk', { viewport: { width: 1024, height: 768 } }], ['small tablet', { viewport: { width: 600, height: 960 }, hasTouch: true, isMobile: true }]]) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    await signIn(page, 'cashier', '/more');
    // 25 Nov: its own place -- the foot of the side bar on a computer, the top bar's corner on a phone; never beside the name.
    const small = opts.viewport.width < 768; // the compact layout: phones are gone (7 Dec), small tablets keep it
    const where = small ? page.locator('header') : page.getByRole('navigation', { name: 'Main' });
    const head = where.getByRole('button', { name: /^Sign out/ });
    await head.waitFor({ timeout: 15000 });
    ok(`${name}: Sign out has its own place (${small ? 'top bar corner' : 'foot of the side bar'})`, await head.isVisible());
    const nameBox = await page.locator('header').getByText(/cashier/i).first().boundingBox();
    const btnBox = await head.boundingBox();
    ok(`${name}: ...well apart from the person's name`, !nameBox || !btnBox || Math.abs(btnBox.x - (nameBox.x + nameBox.width)) > 40, JSON.stringify({ nameBox, btnBox }));
    if (!small) ok(`${name}: ...with the words "Sign out"`, (await head.innerText()).includes('Sign out'));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/signout-${name.replace(' ', '-')}-nav.png` });
    const sec = page.getByRole('region', { name: 'Sign out' });
    await sec.waitFor({ timeout: 10000 });
    ok(`${name}: More has a Sign out section with both ways, each explained`, await sec.getByRole('button', { name: /^Sign out/ }).isVisible() && await sec.getByRole('button', { name: 'Close the till on this device' }).isVisible() && await sec.getByText('The till stays open').isVisible());
    await fits(page, `${name} more`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/signout-${name}.png`, fullPage: true });
    await sec.getByRole('button', { name: /^Sign out/ }).click();
    await page.getByText("Who's at the till?").waitFor({ timeout: 10000 });
    ok(`${name}: signing out leaves the till open at "Who's at the till?"`, true);
    await ctx.close();
  }
} catch (e) { ok('the run finished', false, e.stack); }
finally { await browser.close(); finish(); }
