/**
 * check-close-one-till-ui (29 Dec) -- a lost tablet: the owner closes the till on it from Settings -> Devices, and the
 * other counters carry on. Real till, real server.
 *
 *     node scripts/check-close-one-till-ui.mjs [folder for pictures]
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { randomUUID } from 'node:crypto';
import { WEB, API, call, signIn, ok, eq, finish, db } from './lib/pos.mjs';

const pics = process.argv[2];
const lostId = `check-lost-${randomUUID()}`, name = `Lost tablet ${Date.now().toString(36)}`;
const post = (path, body, headers = {}) => fetch(API + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));

const browser = await chromium.launch({ channel: 'chrome', headless: true });
console.log('\ncheck-close-one-till-ui\n');
try {
  // The lost tablet: a till really opened on it, by password, in a browser of its own.
  const lost = await (await browser.newContext({ viewport: { width: 1024, height: 768 } })).newPage();
  const opened = (await post('/auth/open', { login: 'owner@example.test', password: 'owner-pass-1357', shopId: 'dev-shop', deviceId: lostId })).data;
  const as = { authorization: `Bearer ${opened.staffToken}` };
  await post('/devices/heartbeat', { deviceId: lostId, name, pending: { count: 2, oldestAt: new Date().toISOString() } }, as);

  const owner = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
  await signIn(owner, 'owner', '/devices');
  const card = owner.locator('li').filter({ hasText: name });
  await card.waitFor();
  const close = card.getByRole('button', { name: `Close the till on ${name}` });
  ok('the lost tablet has a Close this till button', await close.isVisible());
  const mine = owner.locator('li').filter({ hasText: 'This device' });
  eq('this device has none: it closes from More', await mine.getByRole('button', { name: /Close the till/ }).count(), 0);
  if (pics) await card.screenshot({ path: `${pics}/card.png` });

  await close.click();
  const box = owner.getByRole('dialog');
  const words = await box.innerText();
  ok('it asks first, and names the device', words.includes(`Close the till on ${name}?`), words);
  ok('and warns about the 2 bills still on it', /2 bills made without internet/.test(words), words);
  if (pics) await owner.screenshot({ path: `${pics}/ask.png` });
  await box.getByRole('button', { name: 'Cancel' }).click();
  eq('Cancel closes nothing', (await fetch(`${API}/auth/me`, { headers: as })).status, 200);

  // The screen of the lost tablet, signed in with its own keys, watching as it is closed.
  // Twice: with the live line, as a real tablet has it, and without (a dropped line), when the minute's check-in tells it.
  // And one that is offline when it is closed, back online later.
  const noLine = await (await browser.newContext({ viewport: { width: 1024, height: 768 } })).newPage();
  const away = await (await browser.newContext({ viewport: { width: 1024, height: 768 } })).newPage();
  for (const [page, live] of [[lost, 'on'], [noLine, 'off'], [away, 'on']]) {
    await page.goto(`${WEB}/scaleezy-mark.svg`);
    await page.evaluate(([o, id, live]) => {
      localStorage.setItem('pos.live', live);
      localStorage.setItem('pos.device.v1', JSON.stringify({ id, name: 'Lost tablet' }));
      localStorage.setItem('pos.session.v1', JSON.stringify({ tillToken: o.tillToken, staffToken: o.staffToken, offlineKey: o.offlineKey, shopName: o.shop.name, person: o.person }));
    }, [opened, lostId, live]);
    await page.goto(`${WEB}/sell`);
  }
  for (const page of [lost, noLine, away]) await page.getByLabel('Find an item').waitFor({ timeout: 15_000 });
  ok('the lost tablet is on the selling screen', true);
  await away.context().setOffline(true);

  await close.click();
  const t0 = Date.now();
  await box.getByRole('button', { name: 'Close this till' }).click();
  ok('the owner is told it is closed', await owner.getByText(`The till on ${name} is closed.`).waitFor({ timeout: 8_000 }).then(() => true, () => false));
  ok('its button is gone', await close.waitFor({ state: 'detached', timeout: 8_000 }).then(() => true, () => false));
  const signsOut = async (page, ms) => (await page.getByLabel('Find an item').waitFor({ state: 'detached', timeout: ms }).then(() => true, () => false)) ? (Date.now() - t0) / 1000 : null;
  const slowly = signsOut(noLine, 75_000);
  const fast = await signsOut(lost, 10_000);
  ok(`the lost tablet's own screen signs out by itself, at once (${fast} s)`, fast !== null && fast < 8);
  ok('one that is offline cannot know yet', await away.getByLabel('Find an item').isVisible());
  await away.context().setOffline(false);
  ok('and signs out once it is online again', await signsOut(away, 65_000) !== null);
  const slow = await slowly;
  ok(`without the live line it signs out within about a minute (${slow} s)`, slow !== null && slow < 66);
  if (pics) await lost.screenshot({ path: `${pics}/lost.png` });
  eq('its keys no longer work', (await post('/sales', {}, as)).status, 401);
  await owner.goto(`${WEB}/sell`);
  ok('the other counter carries on', await owner.getByLabel('Find an item').waitFor({ timeout: 10_000 }).then(() => true, () => false));

  // A cashier sees the list, and no button to close anyone.
  const again = (await post('/auth/open', { login: 'owner@example.test', password: 'owner-pass-1357', shopId: 'dev-shop', deviceId: lostId })).data;
  const cashier = await (await browser.newContext({ viewport: { width: 1024, height: 768 } })).newPage();
  await signIn(cashier, 'cashier', '/devices');
  await cashier.waitForTimeout(1500);
  eq('a cashier has no such button', await cashier.getByRole('button', { name: /Close the till on/ }).count(), 0);
  await post('/auth/close', {}, { 'x-till-token': again.tillToken });

  // Long names and small screens: the two buttons stay inside the card.
  for (const width of [1366, 1024, 768]) {
    await owner.setViewportSize({ width, height: 900 });
    await owner.goto(`${WEB}/devices`, { waitUntil: 'networkidle' });
    eq(`nothing sticks out at ${width} px`, await owner.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
  }
} finally {
  db('await p.tillSession.deleteMany({ where: { deviceId: args[0] } }); await p.device.deleteMany({ where: { id: args[0] } });', lostId);
  await browser.close();
}
finish();
