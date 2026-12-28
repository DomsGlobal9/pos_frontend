/**
 * check-who-ui (8 Dec) -- "Who's at the till?", redone in the till's own sign-in frame (components/TillGate.jsx).
 * Every case a cashier meets: the names, choosing one, going back, the pad, a keyboard, Delete, a wrong PIN (and the
 * pad not moving under the thumb), the right PIN, closing the till asked first, and every size.
 *
 *     node scripts/check-who-ui.mjs        (local stack: vite on 5175, API on 4007)
 */
import { chromium } from 'file:///D:/villy/api-super-admin/node_modules/playwright/index.mjs';
import { signIn, ok, eq, finish, fits, PEOPLE, pinBoxFacts, PIN_BOX } from './lib/pos.mjs';

console.log('\ncheck-who-ui\n');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const heading = (name) => page.getByRole('heading', { name, exact: true });
const filled = () => page.locator('.who-cell.is-on').count();
const toWho = async () => {
  await page.getByRole('button', { name: 'Sign out', exact: true }).first().click();
  await heading("Who's at the till?").waitFor({ timeout: 10_000 });
};
const person = (name) => page.locator('.who-person').filter({ hasText: name });

try {
  await signIn(page, 'owner', '/');
  await toWho();

  // ---- the names ---------------------------------------------------------------------------------------
  await page.locator('.who-person').first().waitFor({ timeout: 10_000 });   // the list arrives a moment after the heading (28 Dec: a slow computer counted 0)
  ok('signing out leaves the till open at "Who\'s at the till?", with the shop named', /Lakshmi Silks\. Choose your name/.test(await page.locator('main').innerText()));
  const rows = await page.locator('.who-person').count();
  ok('one row per person with a PIN', rows >= 5, `${rows}`);
  eq('each row: initials from letters only ("Lakshmi (owner)" is LA)', await person(PEOPLE.owner.name).locator('.who-initials').innerText(), 'LA');
  eq('...two-word names: first and last ("Dev cashier" is DC)', await person(PEOPLE.cashier.name).locator('.who-initials').innerText(), 'DC');
  ok('...and the role, in words', /Owner/.test(await person(PEOPLE.owner.name).innerText()) && /Cashier/.test(await person(PEOPLE.cashier.name).innerText()));
  ok('a row is found by its person\'s name (screen readers, and every other check)', await page.getByRole('button', { name: new RegExp(PEOPLE.cashier.name) }).count() === 1);
  ok('the receipt panel is beside it, as on Open the till', await page.locator('.af-panel').isVisible());
  ok('Close the till is there, quietly', await page.getByRole('button', { name: 'Close the till on this device' }).isVisible());

  // ---- choosing, and going back ------------------------------------------------------------------------
  await person(PEOPLE.cashier.name).click();
  await heading(`Hi, ${PEOPLE.cashier.name}`).waitFor({ timeout: 5000 });
  ok('choosing a name: "Hi, <name>", with who is typing and where', /Cashier at Lakshmi Silks/.test(await page.locator('.who-me').innerText()));
  eq('the PIN is not a password box, so Chrome offers no saved passwords; dots, not remembered, not copied', await pinBoxFacts(page.getByLabel('PIN', { exact: true })), PIN_BOX);
  eq('no password box anywhere on the PIN step', await page.locator('input[type="password"]').count(), 0);
  eq('four empty PIN boxes', [await page.locator('.who-cell').count(), await filled()], [4, 0]);
  ok('Delete waits until there is something to delete', await page.getByRole('button', { name: 'Delete' }).isDisabled());
  await page.getByRole('button', { name: 'Not you?' }).click();
  ok('Not you? goes back to the names', await heading("Who's at the till?").waitFor({ timeout: 5000 }).then(() => true, () => false));

  // ---- the pad, Delete and a keyboard ------------------------------------------------------------------
  await person(PEOPLE.cashier.name).click();
  await heading(`Hi, ${PEOPLE.cashier.name}`).waitFor();
  await page.getByRole('button', { name: '1', exact: true }).click();
  await page.getByRole('button', { name: '2', exact: true }).click();
  eq('the pad fills a box per digit', await filled(), 2);
  await page.getByRole('button', { name: 'Delete' }).click();
  eq('Delete takes one off', await filled(), 1);
  await page.locator('body').click({ position: { x: 5, y: 5 } });   // focus anywhere: a keyboard still types
  await page.keyboard.press('7');
  eq('a keyboard types into it too, wherever the focus is', await filled(), 2);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  eq('...and Backspace takes them off', await filled(), 0);

  // ---- a wrong PIN -------------------------------------------------------------------------------------
  const padAt = async () => (await page.getByRole('button', { name: '5', exact: true }).boundingBox()).y;
  const before = await padAt();
  for (const d of '0000') await page.getByRole('button', { name: d, exact: true }).click();
  ok('a wrong PIN: said plainly', await page.getByRole('alert').filter({ hasText: 'That PIN is not right' }).waitFor({ timeout: 8000 }).then(() => true, () => false));
  eq('...the boxes empty again for another try', await filled(), 0);
  eq('...and the pad did not move under the thumb', Math.round(await padAt()), Math.round(before));
  ok('...still on the same person', await heading(`Hi, ${PEOPLE.cashier.name}`).isVisible());

  // ---- a scan is not a PIN (after the idle sign-out a cashier often scans before choosing their name) ------
  let tries = 0;
  page.on('request', r => { if (r.url().includes('/auth/switch')) tries++; });
  const scan = async (code) => { await page.keyboard.type(code, { delay: 8 }); await page.keyboard.press('Enter'); await page.waitForTimeout(500); };
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await scan('8901234567890');                         // a shop barcode: thirteen digits
  eq('a scan on the PIN step: no PIN is tried, so it never counts towards a lock-out', tries, 0);
  eq('...the boxes are left empty', await filled(), 0);
  ok('...and the cashier is told to type the PIN first', await page.getByText('That was a scan. Type your PIN first, then scan it.').isVisible());
  eq('...on the same one line: the pad did not move', Math.round(await padAt()), Math.round(before));
  await page.waitForTimeout(400);
  // 21 Dec: a scanner that pauses once, then sends a digit just after the fourth. Timed in the page, so exact.
  await page.evaluate(async () => {
    const key = (k) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    document.activeElement?.blur();
    for (const k of ['8', '9', '0']) { key(k); await wait(10); }
    key('1'); await wait(45); key('2'); await wait(12); key('3');
  });
  await page.waitForTimeout(500);
  eq('a scan with a pause after its fourth digit: still no PIN tried', tries, 0);
  eq('...and the boxes are left empty', await filled(), 0);
  await page.waitForTimeout(400);

  // ---- the right PIN, typed on a keyboard --------------------------------------------------------------
  await page.keyboard.type(PEOPLE.cashier.pin);   // as fast as a keyboard can: four keys are a PIN, not a scan
  ok('the right PIN, even typed at full speed, goes in by itself at the fourth digit: at the till', await page.locator('header').first().getByText(PEOPLE.cashier.name).waitFor({ timeout: 10_000 }).then(() => true, () => false));
  ok('...as that person, and the screen gone', (await heading("Who's at the till?").count()) === 0);

  eq('(the PIN after a scan went in once: the scan was never sent)', tries, 1);

  // ---- a scan on the names, with a name focused: its Enter must not choose that person -------------------
  await toWho();
  await person(PEOPLE.cashier.name).focus();
  await page.keyboard.type('COT-011', { delay: 8 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  ok('a scan on the names does not choose whoever is focused', await heading("Who's at the till?").isVisible() && (await heading(`Hi, ${PEOPLE.cashier.name}`).count()) === 0);
  ok('...and says to choose a name and type the PIN first', await page.getByText('That was a scan. Choose your name and type your PIN first, then scan the piece.').isVisible());
  await page.waitForTimeout(400);
  await person(PEOPLE.cashier.name).click();
  ok('choosing a name afterwards clears that note', await heading(`Hi, ${PEOPLE.cashier.name}`).waitFor().then(async () => (await page.getByText(/That was a scan/).count()) === 0));
  await page.getByRole('button', { name: 'Not you?' }).click();
  await heading("Who's at the till?").waitFor();

  // ---- closing the till is asked first -----------------------------------------------------------------
  await page.getByRole('button', { name: 'Close the till on this device' }).click();
  const ask = page.locator('.ask-panel');
  ok('Close the till asks first, saying an owner must open it again', await ask.getByText('An owner or manager will need to open it again.').waitFor({ timeout: 5000 }).then(() => true, () => false));
  await ask.getByRole('button', { name: /Cancel|Keep|No/ }).first().click();
  ok('...Cancel keeps the till open at the names', await heading("Who's at the till?").isVisible() && (await page.locator('.ask-panel').count()) === 0);

  // ---- every size ----------------------------------------------------------------------------------------
  await fits(page, 'the names');
  await page.setViewportSize({ width: 390, height: 844 });
  await person(PEOPLE.cashier.name).click();
  await heading(`Hi, ${PEOPLE.cashier.name}`).waitFor();
  await fits(page, 'the PIN step');
  await page.setViewportSize({ width: 390, height: 844 });
  const key = await page.getByRole('button', { name: '5', exact: true }).boundingBox();
  ok('on a phone the keys are a thumb wide (56px+ tall)', key.height >= 56, JSON.stringify(key));
  ok('...and the whole pad is on screen without scrolling the page sideways', key.x >= 0 && key.x + key.width <= 390);
} catch (e) {
  ok('the run finished', false, e.stack);
} finally {
  await browser.close();
}
finish();
