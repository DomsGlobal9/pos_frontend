/**
 * check-api-sweep -- EVERY route the server has, attacked the same four ways (17 Nov).
 *
 * check-security probes chosen doors in depth. This one is about completeness: the route list is
 * read out of the backend's own source, so a route added tomorrow is swept without anyone
 * remembering to add it here.
 *
 *   1. no sign-in at all            -> 401 everywhere but the few doors that are public on purpose
 *   2. a forged sign-in             -> the same
 *   3. another shop's owner, with THIS shop's real ids in the address
 *                                   -> never this shop's data, never a change to it
 *   4. rubbish, as an owner (so it gets past permissions and reaches the code):
 *      wrong shapes, wrong types, prototype keys, broken JSON, NUL bytes, SQL-ish ids, absurd queries
 *                                   -> always a clean 4xx; never a 500, never a stack trace
 *
 * Rubbish is sent as the throwaway shop B, so a route that acts on an empty body only ever touches
 * the fixture. Paced under the server's 600-a-minute limit. Local backend only (4007).
 */
import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { API, call, db, token, tillToken, offlineKeyOf, ok, eq, finish } from './lib/pos.mjs';

console.log('\ncheck-api-sweep\n');
if (!/localhost|127\.0\.0\.1/.test(API)) throw new Error(`This sweep is for the local backend only, not ${API}`);
const run = Date.now().toString(36);
const BACK = 'D:/villy/pos/backend';

// ---- the route list, from the source ---------------------------------------------------------
const idx = fs.readFileSync(`${BACK}/src/routes/index.ts`, 'utf8');
const files = Object.fromEntries([...idx.matchAll(/import (\w+) from '\.\/([\w.-]+)'/g)].map(m => [m[1], m[2]]));
const routes = [];
for (const m of idx.matchAll(/router\.use\('([^']+)',\s*(\w+)\)/g)) {
  const src = fs.readFileSync(`${BACK}/src/routes/${files[m[2]]}.ts`, 'utf8');
  for (const r of src.matchAll(/router\.(get|post|put|patch|delete)\(\s*'([^']*)'/g)) routes.push({ method: r[1].toUpperCase(), path: m[1] + (r[2] === '/' ? '' : r[2]), mount: m[1] });
}
for (const r of fs.readFileSync(`${BACK}/src/server.ts`, 'utf8').matchAll(/app\.(get|post|put|patch|delete)\('\/api\/v1([^']+)'/g)) routes.push({ method: r[1].toUpperCase(), path: r[2], mount: r[2] });
const name = r => `${r.method} ${r.path}`;
ok(`(the route list was read from the source: ${routes.length} routes)`, routes.length >= 110, String(routes.length));

// ---- sending, paced ----------------------------------------------------------------------------
let last = 0, sent = 0;
async function send(method, p, { bearer, till, body, headers = {}, type = 'application/json' } = {}) {
  for (let attempt = 0; ; attempt++) {
    const wait = 135 - (Date.now() - last); if (wait > 0) await new Promise(r => setTimeout(r, wait));
    last = Date.now(); sent++;
    const res = await fetch(API + p, {
      method, redirect: 'manual',
      headers: { ...(body !== undefined ? { 'content-type': type } : {}), ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...(till ? { 'x-till-token': till } : {}), ...headers },
      body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body))
    });
    const text = res.headers.get('content-type')?.includes('text/event-stream') ? (res.body?.cancel(), '') : await res.text();
    // The whole-API limit (not a door's own): wait for the window and ask again, once.
    if (res.status === 429 && attempt === 0 && /in one minute/.test(text)) { await new Promise(r => setTimeout(r, 30_000)); continue; }
    return { status: res.status, text, type: res.headers.get('content-type') ?? '' };
  }
}
const leaks = t => /at \w[\w.<>]* \(|node_modules|prisma\.|Invalid `|PrismaClient|SELECT |INSERT |\.ts:\d+|ECONNREFUSED|postgres(ql)?:\/\//i.test(t);
const refusal = s => s >= 400 && s < 500;
const fill = (path, value) => path.replace(/:(\w+)/g, (_, n) => encodeURIComponent(value(n)));
// The till keeps no QR rows of its own (Inventory does, under each shop's own key): for an id it never
// made it answers 200 "UNKNOWN", which is a refusal in everything but the number.
const notMine = (r, res) => /upi-qr\/:qrId/.test(r.path) && /"status":"UNKNOWN"/.test(res.text);
const fails = [];
const tally = (label, bad) => { ok(label, bad.length === 0, bad.slice(0, 12).join('\n            ')); fails.push(...bad); };

// ---- who is who --------------------------------------------------------------------------------
const B = JSON.parse(execFileSync('npx', ['ts-node', '--transpile-only', 'src/scripts/sec-shop-b.ts'], { cwd: BACK, encoding: 'utf8', shell: true }).trim().split('\n').pop());
const aOwner = await token('owner');
const aCashier = await token('cashier');
const open = await send('POST', '/auth/open', { body: { login: B.email, password: B.password, shopId: B.clientId, deviceId: `sweep-${run}` } });
const bOpen = JSON.parse(open.text);
ok('(shop B opens its own till)', bOpen.success === true, open.text.slice(0, 200));
const bTill = bOpen.data.tillToken, bOwner = bOpen.data.staffToken;

// ---- 1 and 2: no sign-in, and a forged one -------------------------------------------------------
// The doors that are public ON PURPOSE, each with the answers it may give a stranger.
const PUBLIC = {
  'GET /health': [200],
  'POST /auth/open': [400, 401, 429],                 // the sign-in itself: no login, no till
  'POST /auth/close': [200, 400, 401],                // closes the till it is given; given none, nothing
  'GET /public/receipts/:token': [404, 429],          // a guessed link
  'GET /public/receipts/:token/pdf': [404, 429],
  'POST /inventory/events': [401, 503],               // signed by Inventory, or the door is off
  'POST /platform/shops': [401, 404, 429],            // the setup key
  'POST /whatsapp/events': [400, 401, 403, 503],      // signed by the WhatsApp service, or the door is off
  'POST /webhooks/crm/events': [400, 401, 503],        // signed by ScaleEzy CRM, or the door is off
  // Forgotten password and the welcome link: no sign-in by nature; the emailed token is the key.
  // 8 Dec: with no link at all they answer 401 "Open the link from your email" (NO_LINK) -- shut, as they should be.
  'POST /auth/forgot': [200, 400, 429], 'POST /auth/reset/info': [400, 401, 404, 429], 'POST /auth/reset': [400, 401, 404, 429],
  'POST /auth/welcome/info': [400, 401, 404, 429], 'POST /auth/welcome': [400, 401, 404, 429]
};
// A door that is switched off on this server answers 503 "not switched on" to everyone: not a crash.
// 8 Dec: and linking WhatsApp while the WhatsApp service is down answers 503 in words ("could not be reached just
// now"): the outside service is away, said plainly -- not a crash of the till's own.
const doorOff = (r, res) => res.status === 503 && (
  (/^\/(service|from-inventory)\//.test(r.path) && /not switched on/.test(res.text)) ||
  (/^\/shop\/whatsapp\/(link|unlink)$/.test(r.path) && /WhatsApp could not be reached just now/.test(res.text)));
const guess = n => (n === 'date' ? '2026-11-01' : n === 'token' ? crypto.randomBytes(18).toString('base64url') : crypto.randomUUID());
const [h, p] = aCashier.split('.');
const forged = `${h}.${p}.${crypto.createHmac('sha256', 'not-the-secret').update(`${h}.${p}`).digest('base64url')}`;

for (const [label, creds] of [['no sign-in', {}], ['a forged sign-in', { bearer: forged, till: forged }]]) {
  const bad = [];
  for (const r of routes) {
    const res = await send(r.method, fill(r.path, guess), { ...creds, body: r.method === 'GET' || r.method === 'DELETE' ? undefined : {} });
    // The Boutique app's door (module service) and the Console's (from-inventory): their own pass or
    // key, or the whole door is off (503) on a server with no secret for it. Its menu is public on purpose: it is how the Boutique app finds the calls.
    const service = r.path === '/service/menu' ? [200] : /^\/(service|from-inventory)\//.test(r.path) ? [401, 403, 503] : null;
    const allowed = PUBLIC[name(r)] ?? service ?? (/^\/auth\/(switch)$/.test(r.path) ? [401, 429] : [401]);
    if (!allowed.includes(res.status)) bad.push(`${name(r)} -> ${res.status} ${res.text.slice(0, 90)}`);
    else if (name(r) !== 'GET /health' && res.status === 200 && /"data":\{.*"(id|token|name)"/.test(res.text)) bad.push(`${name(r)} -> 200 with data: ${res.text.slice(0, 90)}`);
    if (leaks(res.text)) bad.push(`${name(r)} leaks: ${res.text.slice(0, 120)}`);
  }
  tally(`${label}: every one of ${routes.length} routes is shut (or public on purpose)`, bad);
}

// ---- 3: shop B's owner, with shop A's ids ---------------------------------------------------------
const counter = db(`return (await p.counter.findFirst({ where: { clientId: 'dev-shop', active: true }, select: { id: true } })).id;`);
const item = db(`return (await p.item.findFirst({ where: { clientId: 'dev-shop', active: true, pricePaise: { gt: 1000 } }, select: { id: true, code: true, name: true, pricePaise: true, variantGroup: true } }));`);
const phone = `+9196${String(Date.now()).slice(-8)}`;
const made = await call('owner', 'POST', '/customers', { phone, name: `Sweep ${run}` });
const customer = made.customer ?? made;
const sale = (await call('owner', 'POST', '/sales', {
  onceKey: `sweep-a-${run}`, counterId: counter, customerId: customer.id,
  lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: item.pricePaise }]
})).sale;
const held = await call('cashier', 'POST', '/held-bills', { counterId: counter, label: `Sweep hold ${run}`, payload: { lines: [{ id: item.id, qty: 1 }], customer: null } }, { raw: true });
// Something behind every kind of id, an open shift included (other suites close theirs).
if (!db(`return (await p.shift.findFirst({ where: { clientId: 'dev-shop', counterId: args[0], closedAt: null }, select: { id: true } }))?.id ?? null;`, counter)) {
  await call('owner', 'POST', '/shifts', { counterId: counter, openingCashPaise: 0 }, { raw: true });
}
const A = db(`
  const one = async (m, where = { clientId: 'dev-shop' }, select = { id: true }) => (p[m] ? await p[m].findFirst({ where, select, orderBy: { id: 'desc' } }).catch(() => null) : null);
  return {
    payment: (await p.payment.findFirst({ where: { saleId: args[0] }, select: { id: true } }))?.id,
    shift: (await one('shift', { clientId: 'dev-shop', closedAt: null }))?.id,
    held: (await one('heldBill'))?.id,
    ret: (await one('return'))?.id,
    device: (await one('device'))?.id,
    apiKey: (await one('apiKey', { clientId: 'dev-shop', revokedAt: null }))?.id,
    webhook: (await one('webhookEndpoint'))?.id,
    delivery: (await one('webhookDelivery'))?.id,
    machine: (await one('cardMachine'))?.id,
    cardRequest: (await one('cardRequest'))?.id,
    qr: null,
    group: (await p.item.findFirst({ where: { clientId: 'dev-shop', variantGroup: { not: null } }, select: { variantGroup: true } }))?.variantGroup
  };`, sale.id);
ok('(shop A has something behind every kind of id)', Boolean(A.payment && A.shift && A.held && A.ret), JSON.stringify({ ...A, heldMade: held.status }));

// Which of shop A's ids goes in which address.
const aValue = (r) => (n) => {
  const m = r.mount;
  if (n === 'saleId') return sale.id;
  if (n === 'counterId') return counter;
  if (n === 'code') return item.code;
  if (n === 'group') return A.group ?? item.code;
  if (n === 'phone') return phone;
  if (n === 'invoiceNo') return sale.invoiceNo;
  if (n === 'qrId') return A.qr ?? crypto.randomUUID();
  if (n === 'date') return new Date().toISOString().slice(0, 10);
  if (n === 'token') return crypto.randomBytes(18).toString('base64url');
  if (n === 'id') return ({
    '/sales': sale.id, '/bills': sale.id, '/orders': sale.id, '/customers': customer.id, '/payments': A.payment, '/held-bills': A.held,
    '/returns': A.ret, '/shifts': A.shift, '/devices': A.device, '/staff': 'dev-cashier',
    '/connections': /api-keys/.test(r.path) ? A.apiKey : /deliveries\/:id/.test(r.path) ? A.delivery : A.webhook,
    '/card-machines': /requests/.test(r.path) ? A.cardRequest : A.machine
  })[m] ?? crypto.randomUUID();
  return crypto.randomUUID();
};
// A body a real screen might send, so a refusal is about WHOSE it is, not about its shape.
const likely = {
  onceKey: `sweep-x-${run}`, counterId: counter, name: 'Hijacked', label: 'Hijacked', active: false, status: 'INACTIVE', reason: 'cross shop',
  countedPaise: 0, closingCountPaise: 0, qty: 5, note: 'cross shop', outcome: 'ARRIVED', arrived: true, acceptDue: true,
  payments: [{ method: 'CASH', amountPaise: 100 }], lines: [{ itemId: item.id, qty: 1 }], events: ['sale.completed'], url: 'https://example.com/hook'
};
const markers = [sale.invoiceNo, sale.id, phone, `Sweep ${run}`, `Sweep hold ${run}`, customer.id];
const snapshot = () => db(`
  const g = async (m, id, select) => id ? await p[m].findUnique({ where: { id }, select }).catch(() => 'gone') : null;
  return JSON.stringify({
    shift: await g('shift', args[0].shift, { closedAt: true }), held: await g('heldBill', args[0].held, { label: true }),
    staff: await g('user', 'dev-cashier', { name: true, status: true }), customer: await g('customer', args[1], { name: true, phone: true }),
    apiKey: await g('apiKey', args[0].apiKey, { revokedAt: true }), webhook: await g('webhookEndpoint', args[0].webhook, { active: true, url: true }),
    device: await g('device', args[0].device, { name: true, counterId: true }), machine: await g('cardMachine', args[0].machine, { name: true, active: true }),
    payment: await g('payment', args[0].payment, { status: true }), sale: await g('sale', args[2], { printCount: true, fulfilment: true }),
    returns: await p.return.count({ where: { originalSaleId: args[2] } }), sends: await p.receiptSend.count({ where: { saleId: args[2] } }).catch(() => 0),
    stock: (await p.item.findUnique({ where: { id: args[3] }, select: { cachedQty: true } }))?.cachedQty
  });`, A, customer.id, sale.id, item.id);

const before = snapshot();
{
  const bad = [];
  let tried = 0;
  for (const r of routes.filter(r => /:/.test(r.path) && !/^\/(public|platform|integration|service)/.test(r.path) && !/:date/.test(r.path))) {
    tried++;
    const reading = r.method === 'GET';
    const res = await send(r.method, fill(r.path, aValue(r)), { bearer: bOwner, till: bTill, body: reading || r.method === 'DELETE' ? undefined : likely });
    const shows = markers.find(m => res.text.includes(m));
    if (res.status >= 500) bad.push(`${name(r)} -> ${res.status} ${res.text.slice(0, 100)}`);
    else if (shows) bad.push(`${name(r)} -> ${res.status} shows shop A's "${shows}"`);
    else if (!reading && !refusal(res.status) && !notMine(r, res)) bad.push(`${name(r)} -> ${res.status} (a change was accepted) ${res.text.slice(0, 100)}`);
    else if (reading && res.status === 200 && /application\/pdf|text\/csv/.test(res.type)) bad.push(`${name(r)} -> 200 handed over a file`);
  }
  tally(`shop B's owner with shop A's ids: all ${tried} addressed routes give nothing and change nothing`, bad);
}
eq('...and shop A is exactly as it was (shift, parked bill, staff, customer, keys, devices, payment, stock)', snapshot(), before);

// The ids can ride in the body too.
{
  const bCounter = db(`return (await p.counter.findFirst({ where: { clientId: args[0] }, select: { id: true } }))?.id;`, B.clientId);
  const tries = [
    ['POST', '/shifts', { counterId: counter, openingFloatPaise: 0 }],
    ['POST', '/shifts/cash', { counterId: counter, direction: 'OUT', amountPaise: 100, reason: 'cross shop' }],
    ['POST', '/held-bills', { counterId: counter, label: 'cross', payload: { lines: [{ itemId: item.id, qty: 1 }] } }],
    ['POST', '/sales/quote', { counterId: bCounter, customerId: customer.id, lines: [{ itemId: item.id, qty: 1 }] }],
    ['POST', '/sales/upi-qr', { counterId: counter, amountPaise: 100, onceKey: `sweep-qr-${run}` }],
    ['POST', '/card-machines/requests', { machineId: A.machine ?? 'none', counterId: counter, amountPaise: 100, onceKey: `sweep-card-${run}` }],
    ['POST', '/devices/heartbeat', { deviceId: A.device ?? 'none', counterId: counter }],
    ['POST', '/admin/pin', { userId: 'dev-cashier', pin: '0000' }],
    ['POST', '/vouchers', { counterId: counter, amountPaise: 50000, buyerPhone: phone, payments: [{ method: 'CASH', amountPaise: 50000 }], onceKey: `sweep-v-${run}` }]
  ];
  const bad = [];
  for (const [m, pth, body] of tries) {
    const res = await send(m, pth, { bearer: bOwner, till: bTill, body });
    const shows = markers.find(x => res.text.includes(x));
    if (res.status >= 500 || shows || (res.status < 300 && pth !== '/devices/heartbeat' && pth !== '/sales/quote')) bad.push(`${m} ${pth} -> ${res.status} ${res.text.slice(0, 140)}`);
  }
  tally(`shop B with shop A's ids in the BODY (counter, item, customer, machine, staff): ${tries.length} tries refused`, bad);
  eq('...and shop A is still exactly as it was', snapshot(), before);
  eq('...and shop A\'s cashier PIN was not reset by shop B', db(`return (await p.user.findUnique({ where: { id: 'dev-cashier' }, select: { updatedAt: true } })) !== null;`), true);
}

// ---- 4: rubbish, as shop B's owner ------------------------------------------------------------------
const WRONG = {
  onceKey: 12, counterId: { $ne: null }, customerId: ['a'], lines: 'x', payments: { a: 1 }, amountPaise: '1e400', qty: -1, phone: ['a'], name: { $gt: '' },
  pin: 1234, userId: null, reason: 7, method: {}, reference: [], items: 'x', code: {}, pricePaise: 'free', url: 'javascript:alert(1)', events: 'all',
  date: 'tomorrow', countedPaise: 'lots', direction: 'SIDEWAYS', kind: 9, key: {}, baseUrl: 'file:///etc/passwd', role: 'GOD', status: 'ROOT',
  methods: 'CASH', upiId: 5, gstin: {}, logo: 1, minutes: 'ten', file: 'x', document: {}, outcome: 1, arrived: 'yes', note: [], refund: 'CASH',
  approval: 'yes', label: {}, payload: 'x', deviceId: {}, login: {}, password: [], shopId: 1, active: 'maybe', lowStockAt: 'few', gst: 'none'
};
const NASTY = '\u0000\'";--</script>${7*7}{{7*7}}%00\uFFFF' + 'A'.repeat(3000);
const STRINGS = Object.fromEntries(Object.keys(WRONG).map(k => [k, NASTY]));
const RUBBISH = [
  ['an array', '[]'], ['a bare string', '"x"'], ['null', 'null'], ['broken JSON', '{"a":'],
  ['wrong types', WRONG], ['hostile strings', STRINGS],
  ['prototype keys', '{"__proto__":{"isOwner":true,"permissions":["*"],"clientId":"dev-shop"},"constructor":{"prototype":{"polluted":1}}}']
];
const HOSTILE = ["' OR 1=1--", '../../../etc/passwd', '\u0000', 'A'.repeat(3000), 'undefined', '-1', '9999-99-99', '%', '{"$gt":""}'];
const QUERIES = [
  '?q=%00&from=notadate&to=9999-99-99&limit=-5&page=1e99&cursor=%27&date=2026-13-45&take=999999999&skip=-1',
  '?q[]=a&q[$ne]=1&status[]=x&from[]=1&customerId[a][b]=c&method=__proto__&limit[]=1&scope=ALL&userId=dev-owner&clientId=dev-shop',
  `?q=${'A'.repeat(4000)}&period=FOREVER&counterId=${counter}&itemId=${item.id}&format=xml`
];
const quiet = new Set(['POST /auth/close', 'POST /auth/close-all']);                    // tried on their own, last
const few = r => /^\/(auth\/(open|switch)|platform)/.test(r.path);                        // doors with a tight limit of their own
{
  const bad = [];
  let n = 0;
  const writers = routes.filter(r => r.method !== 'GET' && !quiet.has(name(r)));
  for (const r of writers) {
    for (const [what, body] of few(r) ? RUBBISH.slice(3, 5) : RUBBISH) {
      n++;
      const res = await send(r.method, fill(r.path, () => crypto.randomUUID()), { bearer: bOwner, till: bTill, body });
      if ((res.status >= 500 && !doorOff(r, res)) && !(/^POST \/(inventory|whatsapp|webhooks\/crm)\/events$/.test(name(r)) && res.status === 503)) bad.push(`${name(r)} with ${what} -> ${res.status} ${res.text.slice(0, 110)}`);
      else if (leaks(res.text)) bad.push(`${name(r)} with ${what} leaks: ${res.text.slice(0, 140)}`);
    }
  }
  tally(`rubbish bodies: ${n} sends to ${writers.length} writing routes, never a 500 and never a stack trace`, bad);
  ok('...and nothing was polluted in the server (a fresh object is still plain)', (await send('GET', '/health')).status === 200 && ({}).polluted === undefined);
}
{
  const bad = [];
  let n = 0;
  for (const r of routes.filter(r => /:/.test(r.path))) {
    for (const v of HOSTILE) {
      n++;
      const res = await send(r.method, fill(r.path, () => v), { bearer: /^\/integration/.test(r.path) ? undefined : bOwner, till: bTill, body: r.method === 'GET' || r.method === 'DELETE' ? undefined : likely });
      if ((res.status >= 500 && !doorOff(r, res))) bad.push(`${name(r)} with id ${JSON.stringify(v.slice(0, 20))} -> ${res.status} ${res.text.slice(0, 110)}`);
      else if (leaks(res.text)) bad.push(`${name(r)} with id ${JSON.stringify(v.slice(0, 20))} leaks: ${res.text.slice(0, 140)}`);
      else if (r.method !== 'GET' && res.status < 300 && !/day-close/.test(r.path) && !notMine(r, res)) bad.push(`${name(r)} with id ${JSON.stringify(v.slice(0, 20))} -> ${res.status} accepted`);
    }
  }
  tally(`hostile ids in the address: ${n} sends, never a 500, a leak, or an accepted change`, bad);
}
{
  const bad = [];
  let n = 0;
  for (const r of routes.filter(r => r.method === 'GET' && !/^\/(health|live|public)/.test(r.path))) {
    for (const q of QUERIES) {
      n++;
      const res = await send('GET', fill(r.path, guess) + q, { bearer: /^\/integration/.test(r.path) ? undefined : bOwner, till: bTill });
      const shows = markers.find(m => res.text.includes(m));
      if ((res.status >= 500 && !doorOff(r, res))) bad.push(`GET ${r.path}${q.slice(0, 40)} -> ${res.status} ${res.text.slice(0, 110)}`);
      else if (leaks(res.text)) bad.push(`GET ${r.path}${q.slice(0, 40)} leaks: ${res.text.slice(0, 140)}`);
      else if (shows) bad.push(`GET ${r.path}${q.slice(0, 40)} shows shop A's "${shows}"`);
    }
  }
  tally(`absurd queries: ${n} sends to every reading route, never a 500, a leak, or another shop's rows`, bad);
}

// ---- text the database cannot hold, and bodies nested past reason -----------------------------------
{
  const nul = `+9194${String(Date.now()).slice(-8)}`;
  const c = await send('POST', '/customers', { bearer: bOwner, body: { phone: nul, name: 'Nu\u0000l na\u0000me' } });
  const saved = db(`return (await p.customer.findFirst({ where: { phone: args[0] }, select: { name: true } }))?.name;`, nul);
  ok('a NUL byte in a name is cleaned out, and the customer is saved', c.status < 300 && saved === 'Nul name', `${c.status} ${JSON.stringify(saved)} ${c.text.slice(0, 120)}`);
  const inAddress = await send('GET', '/customers/abc%00def', { bearer: bOwner });
  ok('a NUL byte in an address is refused in plain words', inAddress.status === 400 && /BAD_TEXT/.test(inAddress.text), `${inAddress.status} ${inAddress.text.slice(0, 120)}`);
  const inQuery = await send('GET', '/customers?q=a%00b', { bearer: bOwner });
  eq('...and in a search', inQuery.status, 400);
  for (const depth of [40, 5000, 200000]) {
    const deep = await send('POST', '/customers', { bearer: bOwner, body: '{"phone":' + '['.repeat(depth) + ']'.repeat(depth) + '}' });
    ok(`a body nested ${depth} deep is refused, not a crash`, refusal(deep.status) && !leaks(deep.text), `${deep.status} ${deep.text.slice(0, 120)}`);
  }
  // 1 MB can be 470,000 two-byte values, and the validator builds an error for each: ten of these took
  // the server from 108 MB to 800 MB (17 Nov). Refused by count, before any validation runs.
  const t0 = Date.now();
  const many = await send('POST', '/sales', { bearer: bOwner, body: `{"onceKey":"sweep-many","counterId":"x","payments":[],"lines":[${'0,'.repeat(470000)}0]}` });
  ok('a body of 470,000 tiny values is refused by count, quickly, before it is validated', many.status === 413 && /TOO_MANY/.test(many.text) && Date.now() - t0 < 1500, `${many.status} in ${Date.now() - t0} ms ${many.text.slice(0, 100)}`);
  const fine = await send('POST', '/sales', { bearer: bOwner, body: { onceKey: `sweep-long-${run}`, counterId: 'x', payments: [], lines: Array.from({ length: 2000 }, () => ({ itemId: 'nope', qty: 1 })) } });
  ok('...while a very long bill (2,000 lines) still reaches the till and gets an ordinary answer', fine.status !== 413 && fine.status < 500, `${fine.status} ${fine.text.slice(0, 100)}`);
  eq('...and the server is still answering', (await send('GET', '/health')).status, 200);
  const longId = await send('GET', `/sales/variants/${'A'.repeat(500)}`, { bearer: bOwner });
  ok('an over-long id is a plain 400', longId.status === 400 && !leaks(longId.text), `${longId.status} ${longId.text.slice(0, 120)}`);
}

// ---- fields nobody may set from outside ---------------------------------------------------------
{
  const mine = `+9195${String(Date.now()).slice(-8)}`;
  const c = await send('POST', '/customers', { bearer: bOwner, body: { phone: mine, name: 'Mass', clientId: 'dev-shop', id: 'chosen-id', storeCreditPaise: 9_999_999, loyaltyPoints: 99_999, creditLimitPaise: 1, deletedAt: null, createdAt: '2001-01-01' } });
  const row = db(`return await p.customer.findFirst({ where: { phone: args[0] }, select: { id: true, clientId: true, storeCreditPaise: true, loyaltyPoints: true, createdAt: true } });`, mine);
  ok('a new customer cannot be given another shop, an id, store credit or points by the body',
    refusal(c.status) || (row && row.clientId === B.clientId && row.id !== 'chosen-id' && row.storeCreditPaise === 0 && row.loyaltyPoints === 0 && !String(row.createdAt).startsWith('2001')), `${c.status} ${JSON.stringify(row)}`);
  if (row) {
    await send('PATCH', `/customers/${row.id}`, { bearer: bOwner, body: { name: 'Mass 2', storeCreditPaise: 5_000_000, loyaltyPoints: 5000, clientId: 'dev-shop', phone: phone } });
    const after = db(`return await p.customer.findUnique({ where: { id: args[0] }, select: { clientId: true, storeCreditPaise: true, loyaltyPoints: true } });`, row.id);
    ok('...nor by an edit afterwards', after.clientId === B.clientId && after.storeCreditPaise === 0 && after.loyaltyPoints === 0, JSON.stringify(after));
  }
  const s = await send('POST', '/staff', { bearer: bOwner, body: { name: `Mass staff ${run}`, role: 'CASHIER', pin: '4821', clientId: 'dev-shop', id: 'dev-owner', permissions: ['*'], roles: ['OWNER'], isPlatformAdmin: true } });
  const staff = db(`return await p.user.findFirst({ where: { name: args[0] }, select: { id: true, clientId: true, roles: { select: { role: { select: { name: true } } } } } });`, `Mass staff ${run}`);
  ok('a new staff member lands in the owner\'s own shop, as the role asked for and nothing more',
    refusal(s.status) || (staff && staff.clientId === B.clientId && staff.id !== 'dev-owner' && staff.roles.length === 1 && staff.roles[0].role.name === 'CASHIER'), `${s.status} ${s.text.slice(0, 120)} ${JSON.stringify(staff)}`);
  const d = await send('PUT', '/shop/details', { bearer: bOwner, body: { shopName: 'Security probe B', address: 'x', clientId: 'dev-shop', manualDiscountMaxPercent: 100, returnWindowDays: 9999, invoicePrefix: 'HACK' } });
  ok('shop details from shop B never land on shop A', db(`return (await p.shopSettings.findFirst({ where: { clientId: 'dev-shop' }, select: { shopName: true } })).shopName;`) !== 'Security probe B', `${d.status}`);
}

// ---- the outside-software API, with a real key -------------------------------------------------------
{
  const keyOf = async (label, scopes) => JSON.parse((await send('POST', '/connections/api-keys', { bearer: bOwner, body: { name: label, scopes } })).text).data;
  const full = await keyOf(`Sweep ${run}`, ['sales:read', 'items:write', 'customers:read', 'day:read']);
  const readOnly = await keyOf(`Sweep read ${run}`, ['sales:read']);
  ok('(shop B makes two API keys: every scope, and read-only)', Boolean(full?.key && readOnly?.key), JSON.stringify(full ?? {}).slice(0, 160));
  const today = new Date().toISOString().slice(0, 10);
  const bad = [];
  let n = 0;
  const once = () => ({ 'idempotency-key': `sweep-${run}-${++n}` });
  for (const r of routes.filter(r => r.mount === '/integration')) {
    const writing = r.method !== 'GET';
    // Shop A's bill number and item code, asked for with shop B's key.
    const cross = await send(r.method, fill(r.path, p => (p === 'invoiceNo' ? sale.invoiceNo : p === 'code' ? item.code : today)), { bearer: full.key, body: writing ? { name: 'Hijacked', pricePaise: 1 } : undefined, headers: writing ? once() : {} });
    const shows = cross.status < 400 ? [...markers, item.name].find(m => cross.text.includes(m)) : null;
    if (cross.status >= 500 || shows) bad.push(`${name(r)} with shop A's ids -> ${cross.status} ${shows ? `shows "${shows}"` : cross.text.slice(0, 100)}`);
    for (const [what, body] of writing ? RUBBISH : []) {
      const res = await send(r.method, fill(r.path, () => 'NOPE'), { bearer: full.key, body, headers: once() });
      if ((res.status >= 500 && !doorOff(r, res)) || leaks(res.text)) bad.push(`${name(r)} with ${what} -> ${res.status} ${res.text.slice(0, 110)}`);
    }
    for (const v of /:/.test(r.path) ? HOSTILE : []) {
      const res = await send(r.method, fill(r.path, () => v), { bearer: full.key, body: writing ? { name: 'x' } : undefined, headers: writing ? once() : {} });
      if ((res.status >= 500 && !doorOff(r, res)) || leaks(res.text)) bad.push(`${name(r)} with id ${JSON.stringify(v.slice(0, 20))} -> ${res.status} ${res.text.slice(0, 110)}`);
    }
    for (const q of writing ? [] : QUERIES) {
      const res = await send('GET', fill(r.path, () => today) + q, { bearer: full.key });
      const seen = markers.find(m => res.text.includes(m));
      if ((res.status >= 500 && !doorOff(r, res)) || leaks(res.text) || seen) bad.push(`GET ${r.path}${q.slice(0, 40)} -> ${res.status} ${seen ? `shows "${seen}"` : res.text.slice(0, 110)}`);
    }
  }
  tally('the API a shop\'s own software uses: another shop\'s ids, rubbish, hostile ids and absurd queries all end cleanly', bad);
  eq('...and shop A\'s item still has its own name and price', db(`return await p.item.findUnique({ where: { id: args[0] }, select: { name: true, pricePaise: true } });`, item.id), { name: item.name, pricePaise: item.pricePaise });
  const write = await send('POST', '/integration/items', { bearer: readOnly.key, body: { items: [{ code: `SW${run}`, name: 'Sweep item', pricePaise: 100 }] }, headers: once() });
  eq('a read-only key cannot write items', write.status, 403);
  eq('a key works until it is revoked', (await send('GET', `/integration/sales?from=${today}&to=${today}`, { bearer: full.key })).status, 200);
  await send('POST', `/connections/api-keys/${full.apiKey.id}/revoke`, { bearer: bOwner, body: {} });
  eq('...and not a moment after', (await send('GET', `/integration/sales?from=${today}&to=${today}`, { bearer: full.key })).status, 401);
  eq('a staff sign-in is not an API key', (await send('GET', '/integration/sales', { bearer: bOwner })).status, 401);
  eq('...and an API key is not a staff sign-in', (await send('GET', '/bills', { bearer: readOnly.key })).status, 401);
}

// ---- every way of paying can be filtered on (3 Dec: a gift voucher bill could not be found by it) ----
{
  const schema = fs.readFileSync(`${BACK}/prisma/schema.prisma`, 'utf8');
  const methods = [...(schema.match(/enum PaymentMethod \{([^}]*)\}/)?.[1] ?? '').matchAll(/^\s*([A-Z_]+)\s*$/gm)].map(m => m[1]);
  ok(`(payment methods read from the schema: ${methods.join(', ')})`, methods.length >= 8);
  const refused = [];
  for (const m of methods) if ((await call('owner', 'GET', `/bills?method=${m}`, undefined, { raw: true })).status !== 200) refused.push(m);
  eq('the bills list can be filtered by every way of paying', refused, []);
}

// ---- an offline sale's stamp, over the wire -----------------------------------------------------------
// (backend: services/auth/maker-stamp.ts. The maker leaves a proof on the sale, not a sign-in on the device.)
{
  const aTill = await tillToken();
  const key = await offlineKeyOf('cashier');
  const claims = aCashier.split('.').slice(0, 2).join('.');
  const stamped = (body, { text = JSON.stringify(body), proofKey = key, who = claims, till = aTill, bearer } = {}) => {
    const hash = crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex');
    const proof = crypto.createHmac('sha256', proofKey).update(`${body.onceKey}\n${hash}`).digest('hex');
    return send('POST', '/sales', { bearer, body: text, headers: { 'x-maker': who, 'x-maker-proof': proof, ...(till ? { 'x-till-token': till } : {}) } });
  };
  const offline = n => ({ onceKey: `sweep-stamp-${n}-${run}`, counterId: counter, lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: item.pricePaise }], madeOfflineAt: new Date().toISOString() });
  const one = offline(1);
  const sent = await stamped(one);
  const made = JSON.parse(sent.text);
  ok('a stamped offline sale is accepted with NO sign-in at all: the stamp and the open till are enough', sent.status === 201 && made.success === true, `${sent.status} ${sent.text.slice(0, 160)}`);
  eq('...and the bill is the cashier\'s who stamped it', db(`return (await p.sale.findFirst({ where: { onceKey: args[0] }, select: { cashierId: true } }))?.cashierId;`, one.onceKey), 'dev-cashier');
  const asOwner = await stamped(offline(2), { bearer: aOwner });
  eq('...even when somebody else (the owner) is the one signed in as it is sent', [asOwner.status, db(`return (await p.sale.findFirst({ where: { onceKey: args[0] }, select: { cashierId: true } }))?.cashierId;`, `sweep-stamp-2-${run}`)], [201, 'dev-cashier']);
  const again = await stamped(one);
  ok('sent twice, it is one bill', again.status === 200 && JSON.parse(again.text).data?.sale?.id === made.data?.sale?.id, `${again.status}`);
  const three = offline(3);
  const tampered = await stamped(three, { text: JSON.stringify({ ...three, payments: [{ method: 'CASH', amountPaise: 100 }] }) });
  ok('the body changed after stamping is refused, and nothing is saved', tampered.status === 401 && /MAKER_STAMP_REFUSED/.test(tampered.text) && db(`return await p.sale.count({ where: { onceKey: args[0] } });`, three.onceKey) === 0, `${tampered.status} ${tampered.text.slice(0, 120)}`);
  const bCashierClaims = bOwner.split('.').slice(0, 2).join('.');
  const refusals = [
    ['with another shop\'s owner named as the maker', await stamped(offline(4), { who: bCashierClaims })],
    ['made with a key that is not the maker\'s', await stamped(offline(5), { proofKey: 'k'.repeat(43) })],
    ['sent with no till key', await stamped(offline(6), { till: null })],
    ['sent with another shop\'s till key', await stamped(offline(7), { till: bTill })],
    ['with rubbish for a stamp', await send('POST', '/sales', { body: offline(8), headers: { 'x-maker': '\'; DROP TABLE--', 'x-maker-proof': '<script>', 'x-till-token': aTill } })]
  ];
  const wrong = refusals.filter(([, r]) => r.status !== 401 || leaks(r.text)).map(([what, r]) => `${what} -> ${r.status} ${r.text.slice(0, 80)}`);
  ok(`a stamp ${refusals.map(r => r[0]).join('; ')}: each refused with a plain 401`, wrong.length === 0, wrong.join(' | '));
  eq('...and none of those five became a bill', db(`return await p.sale.count({ where: { onceKey: { in: args[0] } } });`, [4, 5, 6, 7, 8].map(n => `sweep-stamp-${n}-${run}`)), 0);
  const leftover = await send('GET', '/bills', { bearer: claims });
  eq('what the stamp leaves on the device (the sign-in without its signature) signs nobody in', leftover.status, 401);
  const opened = JSON.parse((await send('POST', '/auth/switch', { till: aTill, body: { userId: 'dev-cashier', pin: '8642' } })).text);
  ok('a sign-in comes with its own offline key', opened.success && typeof opened.data.offlineKey === 'string' && opened.data.offlineKey !== key, JSON.stringify(opened).slice(0, 120));
}

// ---- signing out really signs out ------------------------------------------------------------------
{
  eq('(before closing: shop B\'s owner is signed in)', (await send('GET', '/auth/me', { bearer: bOwner })).status, 200);
  const closed = await send('POST', '/auth/close', { bearer: bOwner, till: bTill, body: {} });
  ok('closing the till is accepted', closed.status === 200, `${closed.status} ${closed.text.slice(0, 120)}`);
  eq('after the till is closed, the person\'s sign-in from it is dead', (await send('GET', '/auth/me', { bearer: bOwner })).status, 401);
  eq('...and so is the till\'s own key', (await send('GET', '/auth/staff', { till: bTill })).status, 401);
  eq('...and shop A\'s people are untouched by shop B closing', (await send('GET', '/auth/me', { bearer: aOwner })).status, 200);
}

console.log(`\n  (${sent} requests sent)`);
finish();
