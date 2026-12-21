/**
 * Shared helpers for the browser suites: the REAL local POS (backend 4007, till 5175) with sign-in
 * required, as production runs. No second backend, no dev-user fallback.
 *
 * People (seeded by seed-dev, test shop "dev-shop"):
 *   owner    dev-owner      PIN 1357   opens the till: owner@example.test / owner-pass-1357
 *   manager  dev-manager    PIN 2468   manager@example.test / manager-pass-2468
 *   manager2 dev-manager-2  PIN 9753
 *   cashier  dev-cashier    PIN 8642
 *   senior   dev-senior     PIN 4455   a cashier WITH a PIN but no right to approve
 *
 * Sign-in is rate-limited (20 a minute) and each person's PIN locks after five wrong tries, so tokens
 * are made once per run and cached. Wrong-PIN tests use a person created for the test, never these.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

// POS_WEB / POS_TEST_BASE: point every suite at another till and server (e.g. the production build).
export const WEB = process.env.POS_WEB ?? 'http://localhost:5175';
export const API = process.env.POS_TEST_BASE ?? 'http://localhost:4007/api/v1';
export const SHOP = 'dev-shop';

/** A UPI reference that looks real (a 12-digit UTR) and is unique: one used twice is now stopped. */
let utrN = 0;
export const utr = () => String(Date.now()).slice(-8) + String(++utrN).padStart(4, '0');

export const PEOPLE = {
  owner: { id: 'dev-owner', name: 'Lakshmi (owner)', pin: '1357' },
  manager: { id: 'dev-manager', name: 'Meena (manager)', pin: '2468' },
  manager2: { id: 'dev-manager-2', name: 'Suresh (manager)', pin: '9753' },
  cashier: { id: 'dev-cashier', name: 'Dev cashier', pin: '8642' },
  senior: { id: 'dev-senior', name: 'Ravi (senior cashier)', pin: '4455' }
};

let till = null;
const tokens = {};
const offlineKeys = {};

export async function tillToken() {
  if (till) return till;
  const r = await fetch(`${API}/auth/open`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ login: 'owner@example.test', password: 'owner-pass-1357', shopId: SHOP, deviceId: `ui-suite-${process.pid}` })
  });
  const j = await r.json();
  if (!j.success) throw new Error(`Could not open the till: ${j.message}`);
  till = j.data.tillToken;
  tokens.owner = j.data.staffToken;
  offlineKeys.owner = j.data.offlineKey;
  return till;
}

export async function token(role = 'cashier') {
  if (tokens[role]) return tokens[role];
  const t = await tillToken();
  if (tokens[role]) return tokens[role];
  const p = PEOPLE[role];
  const r = await fetch(`${API}/auth/switch`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-till-token': t },
    body: JSON.stringify({ userId: p.id, pin: p.pin })
  });
  const j = await r.json();
  if (!j.success) throw new Error(`Could not sign in as ${role}: ${j.message}`);
  tokens[role] = j.data.staffToken;
  offlineKeys[role] = j.data.offlineKey;
  return tokens[role];
}

/** The key a signed-in person stamps their offline sales with (backend: services/auth/maker-stamp.ts). */
export async function offlineKeyOf(role = 'cashier') { await token(role); return offlineKeys[role]; }

/** The API as a person. Throws on a refusal unless `raw` is asked for. */
export async function call(role, method, p, body, { raw = false, headers = {} } = {}) {
  const res = await fetch(API + p, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${await token(role)}`, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const json = await res.json().catch(() => null);
  if (raw) return { status: res.status, json, data: json?.data, code: json?.details?.code };
  if (!json?.success) throw new Error(`${method} ${p} as ${role}: ${res.status} ${json?.message}`);
  return json.data;
}

/**
 * Put a person at the till in this browser page: the session the app keeps, then a fresh load.
 * The page must already be on the till's origin (any path) or `goto` is used first.
 */
export async function signIn(page, role = 'cashier', goTo) {
  const t = await tillToken();
  const s = await token(role);
  // Written from a plain file on the till's origin, where the app is not running: on an app page
  // with nobody signed in, the app itself clears the session and would wipe what is set here.
  const back = page.url().startsWith(WEB) ? page.url() : null;
  await page.goto(`${WEB}/scaleezy-mark.svg`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(({ t, s, k, person }) => {
    localStorage.setItem('pos.session.v1', JSON.stringify({ tillToken: t, staffToken: s, offlineKey: k, shopName: 'Lakshmi Silks', person }));
  }, { t, s, k: offlineKeys[role], person: { id: PEOPLE[role].id, name: PEOPLE[role].name } });
  await page.goto(goTo ? WEB + goTo : back ?? `${WEB}/`, { waitUntil: 'networkidle' });
}

// ---- the database, for counts the screen must not be trusted with --------------------------
const helper = path.join(os.tmpdir(), `pos-ui-db-${process.pid}.cjs`);
fs.writeFileSync(helper, `
const { PrismaClient } = require('D:/villy/pos/backend/node_modules/@prisma/client');
const p = new PrismaClient();
(async () => {
  const fn = new Function('p', 'args', 'return (async () => { ' + process.argv[2] + ' })()');
  const out = await fn(p, JSON.parse(process.argv[3] || '[]'));
  process.stdout.write(JSON.stringify(out ?? null, (k, v) => typeof v === 'bigint' ? v.toString() : v));
  await p.$disconnect();
})().catch(e => { process.stderr.write(String(e)); process.exit(1); });
`);
process.on('exit', () => { try { fs.unlinkSync(helper); } catch {} });
/** Run a few Prisma lines against the local database: db('return p.item.count()'). */
export const db = (body, ...args) => {
  try {
    return JSON.parse(execFileSync('node', [helper, body, JSON.stringify(args)], { cwd: 'D:/villy/pos/backend', encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
  } catch (e) {
    // 8 Dec: check-print-pdf and others "failed" with a page of Prisma text when only the database address was missing.
    if (/Authentication failed|Can't reach database|Environment variable not found: DATABASE_URL/.test(String(e.stderr))) {
      throw new Error('These checks read the local test database: run them with DATABASE_URL set to it (the backend\'s own .env is not it).');
    }
    throw e;
  }
};

// ---- counting -------------------------------------------------------------------------------
export const tally = { passed: 0, failed: 0 };
export const ok = (name, condition, detail = '') => {
  if (condition) { tally.passed++; console.log(`  ok  ${name}`); }
  else { tally.failed++; console.error(`  FAIL  ${name}${detail ? `\n          ${detail}` : ''}`); }
};
export const eq = (name, actual, expected) =>
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
export function finish() {
  console.log(`\n${tally.passed} passed, ${tally.failed} failed\n`);
  process.exit(tally.failed ? 1 : 0);
}

/** No sideways scroll at phone, tablet and desktop widths. */
export async function fits(page, label) {
  for (const [w, h, name] of [[390, 844, 'phone'], [768, 1024, 'tablet'], [1366, 900, 'desktop']]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(200);
    ok(`${label} fits a ${name}`, !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
  }
}

/** No status codes, stack traces or internal words on a screen a shop sees. */
/** A PIN box the browser's password manager leaves alone (21 Dec): not a password box, dots on screen, not remembered, not copied. */
export const pinBoxFacts = (box) => box.evaluate(i => {
  const copy = new ClipboardEvent('copy', { bubbles: true, cancelable: true });
  i.dispatchEvent(copy);
  return { type: i.type, dots: getComputedStyle(i).webkitTextSecurity, remembered: i.autocomplete !== 'off', copies: !copy.defaultPrevented, keys: i.inputMode };
});
export const PIN_BOX = { type: 'text', dots: 'disc', remembered: false, copies: false, keys: 'numeric' };

export const noRawErrors = (t) => !/undefined|NaN|\[object Object\]|Error:|ECONN|Prisma|stack trace|status code|idempotency|outbox|Request failed/i.test(t);

/** Wait until a condition holds (checked every 300 ms), up to `ms`. For a server far away, a fixed
 *  pause is a guess; this waits for the thing itself. Returns whether it came true. */
export async function eventually(fn, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if (await fn()) return true; } catch { /* not yet */ }
    await new Promise(r => setTimeout(r, 300));
  }
  return false;
}

/**
 * Answer the till's own question box (components/Ask.jsx).
 *
 * These suites used to feed window.prompt and window.confirm through Playwright's `dialog` event.
 * The till stopped using native dialogs on 5 Oct -- Chrome's "prevent this page from creating
 * additional dialogs" was silently switching discounts and price changes off mid-shift -- so the
 * questions are now ordinary DOM, and a `dialog` listener never fires.
 *
 * The queue keeps the shape the suites already use: push the answer, then click the thing that
 * asks. A watcher applies it as soon as a panel appears, so no call site had to change.
 *
 *   answers.push('2199')   type it and confirm
 *   answers.push(true)     confirm with nothing typed
 *   answers.push(false)    cancel
 */
export function answerAsked(page, { autoConfirm = false } = {}) {
  const answers = [];
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    /*
     * Three ways a suite says what the answer is, all of which these suites already used with
     * window.confirm, so none of them had to change:
     *   answers.push(x)      a queue, for a run that answers several questions in order
     *   page.__answer = x    a standing answer, for a suite that flips it between two clicks
     *   autoConfirm          yes to everything, for a suite that never cared
     */
    const queued = answers.length > 0;
    const standing = page.__answer !== undefined ? page.__answer : (autoConfirm ? true : undefined);
    if (!queued && standing === undefined) return;
    busy = true;
    try {
      const panel = page.locator('.ask-panel');
      if (await panel.count()) {
        const a = queued ? answers.shift() : standing;
        if (a === false) {
          await panel.getByRole('button', { name: 'Cancel' }).click();
        } else {
          const box = panel.locator('input');
          if (await box.count()) await box.fill(a === undefined || a === true ? '' : String(a));
          await panel.locator('button[type="submit"]').click();
        }
      }
    } catch { /* the panel closed under us, or the page navigated; the next tick retries */ }
    busy = false;
  }, 60);
  // Never hold the process open: a suite that finishes with an unused answer still exits.
  timer.unref();
  return answers;
}

/**
 * The till's own drop-down (components/Select.jsx): a button and a list, not a browser <select>.
 * choose(combo, 'UPI') picks by value; choose(combo, { label: 'Ravi' }) by the words shown.
 */
export async function choose(combo, want) {
  const page = combo.page();
  await combo.click();
  const list = page.locator('.select-list');
  await list.waitFor();
  const option = typeof want === 'object' ? list.getByRole('option', { name: want.label, exact: true }) : list.locator(`[role="option"][data-value="${want}"]`);
  await option.click();
  await list.waitFor({ state: 'detached' });
}
/** What a drop-down or date field holds: the value, as the <select> or <input> it replaced would say. */
export const chosen = field => field.getAttribute('data-value');

/** The till's own date field (components/DateField.jsx): open it, jump to the year and month, press the day. */
export async function pickDate(field, ymd) {
  const page = field.page();
  const [y, m] = ymd.split('-').map(Number);
  await field.click();
  const cal = page.locator('.cal');
  await cal.waitFor();
  await cal.locator('.cal-title').click();
  await cal.locator(`[data-year="${y}"]`).click();
  await cal.locator(`[data-month="${m - 1}"]`).click();
  await cal.locator(`[data-date="${ymd}"]`).click();
  await cal.waitFor({ state: 'detached' });
}
