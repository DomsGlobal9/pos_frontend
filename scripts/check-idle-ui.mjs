/**
 * check-idle-ui -- a till left alone goes back to the name-and-PIN screen after 10 minutes (found 9 Oct:
 * the live till sat signed in as the owner, and a turn lasts 12 hours). Never mid-bill, never while someone
 * is using it. The page's clock is fast-forwarded, so this takes seconds.
 *
 *     node scripts/check-idle-ui.mjs
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, ok, finish, eventually, call } from './lib/pos.mjs';

console.log('\ncheck-idle-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const asking = (page) => page.getByRole('heading', { name: "Who's at the till?" }).isVisible();
const start = async (role) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.clock.install();
  await signIn(page, role, '/sell');
  await page.getByLabel('Find an item').waitFor();
  return page;
};
const lines = (page) => page.evaluate(() => (JSON.parse(localStorage.getItem('pos.basket.v2') ?? '{}').lines ?? []).length);
try {
  let page = await start('manager');
  await page.clock.fastForward('09:00');
  ok('9 minutes alone: still signed in', !(await asking(page)));
  await page.clock.fastForward('02:00');
  await eventually(() => asking(page), 5_000).catch(() => {});
  ok('11 minutes alone, nothing on the bill: back to name and PIN', await asking(page));
  ok('and it says why', (await page.getByText('Signed out after 10 minutes with nothing happening.').count()) === 1);
  await page.close();

  page = await start('cashier');
  await page.getByLabel('Find an item').fill('COT-011');
  await page.getByLabel('Find an item').press('Enter');
  await eventually(async () => (await lines(page)) > 0, 20_000);
  await page.clock.fastForward('30:00');
  ok('30 minutes with a saree on the bill: never signed out mid-sale', !(await asking(page)) && (await lines(page)) > 0);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Clear bill' }).click();
  await page.getByRole('button', { name: 'Clear bill' }).last().click();

  for (let i = 0; i < 4; i++) {
    await page.clock.fastForward('06:00');
    await page.getByLabel('Find an item').press('Shift');
  }
  ok('24 minutes, a key every 6: still signed in', !(await asking(page)));
  await page.close();

  // 12 Nov: the owner chooses how long (Settings -> Sign out when idle).
  const setIdle = (m) => call('owner', 'PUT', '/shop/idle-sign-out', { minutes: m });
  try {
    await setIdle(60);
    page = await start('manager');
    await page.clock.fastForward('30:00');
    ok('the owner chose 1 hour: 30 minutes alone, still signed in', !(await asking(page)));
    await page.clock.fastForward('31:00');
    await eventually(() => asking(page), 5_000).catch(() => {});
    ok('and after an hour, back to name and PIN, saying so', await asking(page) && (await page.getByText('Signed out after 1 hour with nothing happening.').count()) === 1);
    await page.close();

    await setIdle(0);
    page = await start('manager');
    await page.clock.fastForward('05:00:00');
    ok('the owner chose never: five hours alone, still signed in', !(await asking(page)));
    await page.close();

    const refused = await call('owner', 'PUT', '/shop/idle-sign-out', { minutes: 9999 }, { raw: true });
    ok('a time off the list is refused', refused.status === 400 && refused.code === 'BAD_IDLE', JSON.stringify(refused.json));
    const cashier = await call('cashier', 'PUT', '/shop/idle-sign-out', { minutes: 0 }, { raw: true });
    ok('and only the owner may change it', cashier.status === 403);
  } finally {
    await setIdle(10);
  }
} finally {
  await browser.close();
}
finish();
