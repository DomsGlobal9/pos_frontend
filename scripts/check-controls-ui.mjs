/**
 * check-controls-ui -- no browser drop-down or date picker anywhere, and the till's own ones work
 * (17 Nov, owner: "fix all dropdowns, no native should be there"; "do we need back buttons?").
 *
 *   - every screen, phone and laptop: no <select>, no <input type="date">, no <datalist>, no <details>
 *   - the drop-down: mouse, keyboard (arrows, Enter, Escape, typing a letter), pressing elsewhere,
 *     never off the screen
 *   - the date field: words on the button, days outside the allowed range greyed, a year far back in
 *     four presses, keyboard, Escape gives focus back
 *   - Back on the screens under More and Home: back to where the person came from; opened directly, to More
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { WEB, signIn, ok, eq, finish, choose, chosen, pickDate } from './lib/pos.mjs';

const SHOTS = process.env.SHOTS ?? null;
const shot = async (page, name) => { if (SHOTS) { await page.waitForTimeout(300); await page.screenshot({ path: `${SHOTS}/controls-${name}.png` }); } };
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const inView = (page, sel) => page.locator(sel).evaluate(el => {
  const b = el.getBoundingClientRect();
  return b.left >= 0 && b.top >= 0 && b.right <= document.documentElement.clientWidth + 0.5 && b.bottom <= window.innerHeight + 0.5 && b.width > 0;
});

console.log('\ncheck-controls-ui\n');
const SCREENS = ['/', '/sell', '/orders', '/customers', '/more', '/bills', '/reports', '/activity', '/settings', '/items', '/devices', '/payment-checks',
  '/shift', '/day-close', '/connections', '/staff', '/sync', '/inventory-link', '/labels'];

for (const [w, h, device] of [[360, 780, 'phone'], [1366, 800, 'laptop']]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await signIn(page, 'owner', '/');
  const found = [];
  for (const path of SCREENS) {
    await page.goto(WEB + path);
    await page.locator('.shell-content').waitFor();
    await page.waitForTimeout(700);
    const native = await page.evaluate(() => [...document.querySelectorAll('select, input[type="date"], input[type="time"], input[type="datetime-local"], input[type="month"], datalist, details')].map(e => e.tagName.toLowerCase() + (e.type ? `[${e.type}]` : '')));
    if (native.length) found.push(`${path}: ${native.join(', ')}`);
  }
  ok(`${device}: no browser drop-down or date picker on any of ${SCREENS.length} screens`, found.length === 0, found.join(' | '));

  // ---- the drop-down, on Bills ------------------------------------------------------------------
  await page.goto(WEB + '/bills');
  const paid = page.getByLabel('Paid by');
  await paid.waitFor();
  eq(`${device}: the drop-down says what is chosen`, [await paid.innerText(), await chosen(paid)], ['Any payment', '']);
  await paid.click();
  await page.locator('.select-list').waitFor();
  ok(`${device}: its list opens on the screen, not off it`, await inView(page, '.select-list'));
  eq(`${device}: ...with every choice, the current one ticked`, [await page.locator('.select-option').count(), await page.locator('.select-option[aria-selected="true"]').innerText()], [6, 'Any payment']);
  await shot(page, `${device}-select-open`);
  await page.locator('h1').click({ force: true });
  eq(`${device}: pressing elsewhere closes it and changes nothing`, [await page.locator('.select-list').count(), await chosen(paid)], [0, '']);
  await choose(paid, 'UPI');
  eq(`${device}: a press chooses`, [await paid.innerText(), await chosen(paid)], ['UPI', 'UPI']);

  await paid.focus();
  await page.keyboard.press('ArrowDown');
  await page.locator('.select-list').waitFor();
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  eq(`${device}: keyboard: arrow opens, arrow moves, Enter chooses`, [await chosen(paid), await page.locator('.select-list').count()], ['BANK_TRANSFER', 0]);
  ok(`${device}: ...and the button keeps the focus`, await paid.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Enter'); await page.locator('.select-list').waitFor();
  await page.keyboard.press('c');
  eq(`${device}: typing a letter jumps to the first match`, await page.locator('.select-option.is-active').innerText(), 'Cash');
  await page.keyboard.press('Escape');
  eq(`${device}: Escape closes without choosing`, [await page.locator('.select-list').count(), await chosen(paid)], [0, 'BANK_TRANSFER']);
  await page.keyboard.press('End').catch(() => {});
  await choose(paid, '');

  // ---- the date field, on Reports ----------------------------------------------------------------
  await page.goto(WEB + '/reports');
  await page.getByRole('button', { name: 'Choose dates' }).click();
  const from = page.getByRole('combobox', { name: 'From', exact: true }), to = page.getByRole('combobox', { name: 'To', exact: true });
  await from.waitFor();
  ok(`${device}: a date reads in words, not as 2026-11-17`, /^\d{1,2} [A-Z][a-z]{2} \d{4}$/.test((await to.innerText()).trim()), await to.innerText());
  await to.click();
  await page.locator('.cal').waitFor();
  ok(`${device}: the calendar opens on the screen, not off it`, await inView(page, '.cal'));
  const today = await to.getAttribute('data-value');
  ok(`${device}: ...on the chosen day, which is marked`, (await page.locator('.cal-day.is-on').getAttribute('data-date')) === today);
  ok(`${device}: tomorrow cannot be chosen for a report`, (await page.locator('.cal-day:not(:disabled)').last().getAttribute('data-date')) === today
    && await page.locator('.cal-nav[aria-label="Later month"]').isDisabled());
  await shot(page, `${device}-calendar`);
  await page.keyboard.press('Escape');
  ok(`${device}: Escape closes it and gives the focus back`, (await page.locator('.cal').count()) === 0 && await to.evaluate(el => el === document.activeElement));

  await pickDate(from, '2003-01-01');
  eq(`${device}: a day 23 years back is four presses`, [await chosen(from), (await from.innerText()).trim()], ['2003-01-01', '1 Jan 2003']);
  await to.click();
  await page.locator('.cal').waitFor();
  await page.locator('.cal-title').click();
  await shot(page, `${device}-years`);
  ok(`${device}: the years and months stay on the screen`, await inView(page, '.cal'));
  await page.locator('[data-year="2003"]').click();
  ok(`${device}: for "To", months before "From" are still allowed and none before its year is offered`, (await page.locator('[data-year="2002"]').count()) === 0);
  await page.locator('[data-month="0"]').click();
  ok(`${device}: ...and a day before "From" cannot be chosen`, (await page.locator('.cal-day:not(:disabled)').first().getAttribute('data-date')) === '2003-01-01');
  await page.locator('[data-date="2003-01-03"]').focus();
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Enter');
  eq(`${device}: keyboard: arrows move by a day, Enter chooses`, await chosen(to), '2003-01-02');
  await page.close();
}

// ---- Back --------------------------------------------------------------------------------------
{
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  await signIn(page, 'owner', '/');
  const here = () => new URL(page.url()).pathname;
  const missing = [];
  for (const path of ['/activity', '/bills', '/connections', '/day-close', '/devices', '/inventory-link', '/items', '/payment-checks', '/reports', '/settings', '/shift', '/staff', '/sync']) {
    await page.goto(WEB + path);
    await page.locator('.shell-content').waitFor();
    if (!(await page.getByRole('button', { name: 'Back', exact: true }).first().waitFor({ timeout: 8000 }).then(() => true, () => false))) missing.push(path);
  }
  ok('every screen under More and Home has a Back button', missing.length === 0, missing.join(', '));
  const extra = [];
  for (const path of ['/', '/sell', '/orders', '/customers', '/more']) {
    await page.goto(WEB + path);
    await page.locator('.shell-content').waitFor();
    await page.waitForTimeout(900);
    if (await page.getByRole('button', { name: 'Back', exact: true }).count()) extra.push(path);
  }
  ok('the five main tabs have none (there is nowhere to go back to)', extra.length === 0, extra.join(', '));

  await page.goto(WEB + '/reports');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.waitForURL(WEB + '/more');
  ok('opened directly, Back goes to More', here() === '/more');

  await page.goto(WEB + '/more');
  await page.getByRole('link', { name: /Settings/ }).first().click();
  await page.waitForURL(WEB + '/settings');
  await shot(page, 'back-settings');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.waitForURL(WEB + '/more');
  ok('from More, Back returns to More', here() === '/more');

  await page.goto(WEB + '/');
  await page.getByRole('link', { name: 'All bills' }).click();
  await page.waitForURL(WEB + '/bills');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.waitForURL(WEB + '/');
  ok('from Home, Back returns to Home (where the person came from, not always More)', here() === '/');
  await page.close();
}

await browser.close();
finish();
