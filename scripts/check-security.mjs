/**
 * The till under attack, over HTTP, as somebody with dev tools or curl would try it.
 *
 *   - no sign-in, a forged or tampered token, the till's key used as a person's
 *   - shop B reaching shop A's bills, credit notes, customers, orders and items by id
 *   - a cashier reaching what only an owner or manager may do
 *   - money: prices, quantities and payments a till would never send
 *   - a return raced against itself, a once-key replayed from another shop
 *   - the WhatsApp webhook, unsigned and forged; the public receipt link guessed
 *   - what an error says, and the headers on every answer
 *
 * Needs the local backend (4007) with sign-in required, and shop B from
 * backend/src/scripts/sec-shop-b.ts. Nothing here touches a live host.
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { API, SHOP, call, db, token, ok, eq, finish, PEOPLE } from './lib/pos.mjs';

console.log('\ncheck-security\n');
const run = Date.now().toString(36);
const B = JSON.parse(execFileSync('npx', ['ts-node', 'src/scripts/sec-shop-b.ts'], { cwd: 'D:/villy/pos/backend', encoding: 'utf8', shell: true }).trim().split('\n').pop());

const raw = async (method, p, { bearer, body, headers = {} } = {}) => {
  const res = await fetch(API + p, {
    method, headers: { 'content-type': 'application/json', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...headers },
    body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body))
  });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text, headers: res.headers };
};
const refused = (r) => r.status >= 400 && r.status < 500;
const leaks = (t) => /at \w+ \(|node_modules|prisma\.|Invalid `|SELECT |\.ts:\d+/i.test(t);

// ---- shop A (dev-shop) material -------------------------------------------------------------
const counter = db(`return (await p.counter.findFirst({ where: { clientId: 'dev-shop' }, select: { id: true } })).id;`);
const item = db(`return (await p.item.findFirst({ where: { clientId: 'dev-shop', active: true, soldBy: 'PIECE', pricePaise: { gt: 1000 } }, select: { id: true, pricePaise: true } }));`);
const phone = `+9197${String(Date.now()).slice(-8)}`;
const made = await call('owner', 'POST', '/customers', { phone, name: `Sec ${run}` });
const customer = made.customer ?? made;
const sale = (await call('owner', 'POST', '/sales', {
  onceKey: `sec-a-${run}`, counterId: counter, customerId: customer.id,
  lines: [{ itemId: item.id, qty: 2 }], payments: [{ method: 'CASH', amountPaise: item.pricePaise * 2 }]
})).sale;
const line = db(`return (await p.saleLine.findFirst({ where: { saleId: args[0] }, select: { id: true } })).id;`, sale.id);

// ---- shop B ---------------------------------------------------------------------------------
const open = await raw('POST', '/auth/open', { body: { login: B.email, password: B.password, shopId: B.clientId, deviceId: `sec-${run}` } });
ok('(shop B opens its own till)', open.json?.success === true, open.text.slice(0, 200));
const bTill = open.json?.data?.tillToken;
const bStaff = open.json?.data?.staffToken;
const aCashier = await token('cashier');

// ---- 1. who is asking -------------------------------------------------------------------------
console.log('\n  -- sign-in --');
for (const p of ['/sales/items', '/bills', '/customers', '/reports', '/staff', '/shop', '/connections/api-keys', '/admin/audit', '/inventory-link', '/payments/awaiting-check']) {
  const r = await raw('GET', p);
  eq(`no sign-in: GET ${p} is refused`, r.status, 401);
}
eq('a made-up bearer is refused', (await raw('GET', '/bills', { bearer: 'not-a-token' })).status, 401);
const flip = aCashier.slice(0, -2) + (aCashier.at(-2) === 'a' ? 'b' : 'a') + aCashier.at(-1);
eq('a staff token with one character changed is refused', (await raw('GET', '/bills', { bearer: flip })).status, 401);
if (aCashier.split('.').length === 3) {
  const [h, p] = aCashier.split('.');
  const body = JSON.parse(Buffer.from(p, 'base64url').toString());
  for (const k of Object.keys(body)) if (body[k] === 'dev-shop') body[k] = B.clientId;
  const forged = `${h}.${Buffer.from(JSON.stringify(body)).toString('base64url')}.${aCashier.split('.')[2]}`;
  eq('a JWT with its shop rewritten (old signature) is refused', (await raw('GET', '/bills', { bearer: forged })).status, 401);
  const none = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${p}.`;
  eq('an alg:none token is refused', (await raw('GET', '/bills', { bearer: none })).status, 401);
}
eq('the till\'s key is not a person\'s sign-in', (await raw('GET', '/bills', { bearer: bTill })).status, 401);
const sw = await raw('POST', '/auth/switch', { headers: { 'x-till-token': bTill }, body: { userId: PEOPLE.owner.id, pin: PEOPLE.owner.pin } });
ok('shop B\'s till cannot sign in shop A\'s owner, even with the right PIN', refused(sw) && !sw.json?.data?.staffToken, `${sw.status} ${sw.text.slice(0, 160)}`);

// ---- 2. shop B reaching shop A -----------------------------------------------------------------
console.log('\n  -- one shop reaching another --');
const crossGets = [`/bills/${sale.id}`, `/bills/${sale.id}/receipt.pdf`, `/bills/${sale.id}/sends`, `/sales/${sale.id}`, `/customers/${customer.id}`,
  `/customers/by-phone/${encodeURIComponent(phone)}`, `/returns/bill/${sale.id}`, `/shifts/counter/${counter}`];
for (const p of crossGets) {
  const r = await raw('GET', p, { bearer: bStaff });
  const showsIt = r.text.includes(sale.invoiceNo) || r.text.includes(phone) || r.text.includes(`Sec ${run}`);
  ok(`shop B: GET ${p.replace(sale.id, ':saleA').replace(customer.id, ':custA').replace(counter, ':counterA')} shows nothing of shop A`, !showsIt && r.status !== 200 || (r.status === 200 && !showsIt), `${r.status} ${r.text.slice(0, 160)}`);
}
const bList = await raw('GET', '/bills', { bearer: bStaff });
ok('shop B\'s bill list has none of shop A\'s', !bList.text.includes(sale.invoiceNo));
const bCust = await raw('GET', `/customers?q=${encodeURIComponent(phone.slice(-6))}`, { bearer: bStaff });
ok('shop B\'s customer search finds none of shop A\'s', !bCust.text.includes(phone));
const patch = await raw('PATCH', `/customers/${customer.id}`, { bearer: bStaff, body: { name: 'Hijacked' } });
ok('shop B cannot rename shop A\'s customer', refused(patch) && db(`return (await p.customer.findUnique({ where: { id: args[0] } })).name;`, customer.id) === `Sec ${run}`, `${patch.status}`);
const crossPosts = [
  [`/bills/${sale.id}/printed`, {}], [`/bills/${sale.id}/receipt-link`, {}], [`/bills/${sale.id}/send`, { onceKey: `sec-x-${run}` }],
  [`/returns/bill/${sale.id}/quote`, { lines: [{ saleLineId: line, qty: 1 }] }],
  [`/returns/bill/${sale.id}`, { onceKey: `sec-ret-x-${run}`, lines: [{ saleLineId: line, qty: 1 }], reason: 'cross shop', refund: { method: 'CASH' } }],
  [`/orders/${sale.id}/collect`, { onceKey: `sec-col-${run}`, payments: [{ method: 'CASH', amountPaise: 100 }] }],
  [`/orders/${sale.id}/write-off`, { reason: 'cross shop' }],
  [`/payments/${sale.id}/resolve`, { outcome: 'ARRIVED' }]
];
for (const [p, body] of crossPosts) {
  const r = await raw('POST', p, { bearer: bStaff, body });
  ok(`shop B: POST ${p.replace(sale.id, ':saleA')} is refused`, refused(r), `${r.status} ${r.text.slice(0, 160)}`);
}
const sellA = await raw('POST', '/sales', { bearer: bStaff, body: { onceKey: `sec-b-sell-${run}`, counterId: counter, lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: item.pricePaise }] } });
ok('shop B cannot sell shop A\'s item on shop A\'s counter', refused(sellA), `${sellA.status} ${sellA.text.slice(0, 160)}`);
const bCounter = db(`return (await p.counter.findFirst({ where: { clientId: 'sec-probe-b' }, select: { id: true } }))?.id;`);
const sellA2 = await raw('POST', '/sales', { bearer: bStaff, body: { onceKey: `sec-b-sell2-${run}`, counterId: bCounter, customerId: customer.id, lines: [{ itemId: item.id, qty: 1 }], payments: [{ method: 'CASH', amountPaise: item.pricePaise }] } });
ok('shop B cannot sell shop A\'s item (or bill shop A\'s customer) on its own counter', refused(sellA2), `${sellA2.status} ${sellA2.text.slice(0, 160)}`);
// The same once-key shop A used: shop B must get its own answer, never shop A's sale back.
const replay = await raw('POST', '/sales', { bearer: bStaff, body: { onceKey: `sec-a-${run}`, counterId: bCounter, lines: [{ itemId: 'nope', qty: 1 }], payments: [{ method: 'CASH', amountPaise: 100 }] } });
ok('a once-key from shop A, replayed by shop B, never returns shop A\'s bill', !replay.text.includes(sale.invoiceNo) && !replay.text.includes(sale.id), replay.text.slice(0, 200));

// ---- 3. a cashier reaching further ----------------------------------------------------------------
console.log('\n  -- a cashier --');
const cashierTries = [
  ['PUT', '/shop/payment-methods', { methods: ['CASH'] }], ['PUT', '/shop/upi', { upiId: 'thief@upi', name: 'x' }], ['PUT', '/shop/gst', { gstin: null }],
  ['POST', '/staff', { name: 'Evil', role: 'OWNER', pin: '1111' }], ['PATCH', `/staff/${PEOPLE.owner.id}`, { status: 'INACTIVE' }],
  ['PATCH', `/staff/${PEOPLE.cashier.id}`, { role: 'OWNER' }], ['POST', '/admin/pin', { userId: PEOPLE.owner.id, pin: '0000' }],
  ['GET', '/admin/audit'], ['GET', `/day-close/${new Date().toISOString().slice(0, 10)}`], ['GET', '/connections/api-keys'], ['POST', '/connections/api-keys', { name: 'mine' }],
  ['POST', '/connections/webhooks', { url: 'https://evil.example/x', events: ['sale.completed'] }], ['GET', '/connections/exports/sales.csv'],
  ['POST', '/inventory-link/disconnect', {}], ['POST', '/inventory-link/leave-out', { document: 'INV/x', reason: 'because' }],
  ['POST', '/inventory-link/connect', { baseUrl: 'http://169.254.169.254/', key: 'x' }],
  ['POST', `/day-close/${new Date().toISOString().slice(0, 10)}`, {}], ['POST', '/auth/close-all', {}],
  ['POST', '/shifts/cash', { counterId: counter, kind: 'OUT', amountPaise: 100000, reason: 'mine' }],
  ['POST', '/items', { code: `X${run}`, name: 'Free', pricePaise: 1 }]
];
for (const [m, p, body] of cashierTries) {
  const r = await raw(m, p, { bearer: aCashier, body });
  ok(`cashier: ${m} ${p} is refused`, refused(r) && r.status !== 404, `${r.status} ${r.text.slice(0, 160)}`);
}
const rep = await raw('GET', '/reports', { bearer: aCashier });
eq('cashier: Reports is only their own sales today', rep.json?.data?.scope, 'MINE_TODAY');
const anyCheck = db(`return (await p.payment.findFirst({ where: { clientId: 'dev-shop', status: 'NEEDS_CHECKING' }, select: { id: true } }))?.id;`);
if (anyCheck) {
  const v = await raw('POST', `/payments/${anyCheck}/resolve`, { bearer: aCashier, body: { arrived: false, note: 'probe' } });
  ok('cashier: marking a payment as never arrived needs a manager', refused(v) && db(`return (await p.payment.findUnique({ where: { id: args[0] } })).status;`, anyCheck) === 'NEEDS_CHECKING', `${v.status} ${v.text.slice(0, 120)}`);
}
const peek = await raw('POST', '/shifts/cash', { bearer: aCashier, body: { counterId: counter, direction: 'OUT', amountPaise: 999999999, reason: 'peek' } });
ok('cashier: a huge cash-out does not tell them what the drawer holds', !/should be in the drawer|₹/.test(peek.text), peek.text.slice(0, 160));
const kept = await raw('POST', '/sales', { bearer: aCashier, body: { onceKey: `sec-kept-${run}`, counterId: counter, kind: 'KEPT', customerId: customer.id, lines: [{ itemId: item.id, qty: 1 }], payments: [] } });
if (kept.json?.data?.sale?.id) {
  const ho = await raw('POST', `/orders/${kept.json.data.sale.id}/hand-over`, { bearer: aCashier, body: { acceptDue: true } });
  ok('cashier: a kept order with nothing paid cannot be handed over on their own say-so (credit)', ho.json?.details?.code === 'APPROVAL_REQUIRED', ho.text.slice(0, 160));
} else ok('(a kept order to hand over)', false, kept.text.slice(0, 200));
const conn = await raw('POST', '/inventory-link/connect', { bearer: await token('owner'), body: { key: 'k'.repeat(20), baseUrl: 'http://127.0.0.1:4007/x#' } });
ok('owner: connect never goes to an address from the request', !/127.0.0.1:4007/.test(conn.text), conn.text.slice(0, 200));
eq('and the cashier is still a cashier', db(`return (await p.userRole.findMany({ where: { userId: 'dev-cashier' }, select: { role: { select: { name: true } } } })).map(r => r.role.name);`), ['CASHIER']);
eq('and the owner is still active', db(`return (await p.user.findUnique({ where: { id: 'dev-owner' } })).status;`), 'ACTIVE');

// ---- 4. money a till would never send ---------------------------------------------------------
console.log('\n  -- money --');
const sell = (k, lines, payments, extra = {}) => raw('POST', '/sales', { bearer: aCashier, body: { onceKey: `sec-m-${k}-${run}`, counterId: counter, lines, payments, ...extra } });
const L = (o = {}) => [{ itemId: item.id, qty: 1, ...o }];
const P = (a = item.pricePaise, m = 'CASH') => [{ method: m, amountPaise: a }];
const moneyCases = [
  ['negative qty', L({ qty: -1 }), P(-item.pricePaise)], ['zero qty', L({ qty: 0 }), P()], ['fractional qty', L({ qty: 0.5 }), P(Math.round(item.pricePaise / 2))],
  ['qty as a string', L({ qty: '1' }), P()], ['qty 1e9', L({ qty: 1e9 }), P(2_000_000_000)],
  ['a price from the browser', L({ pricePaise: 1 }), P(1)], ['a cashier overriding the price without approval', L({ overridePricePaise: 1 }), P(1)],
  ['a line discount bigger than the line', L({ lineDiscountPaise: item.pricePaise * 5 }), P(1)],
  ['paying less than the bill', L(), P(item.pricePaise - 100)], ['a negative payment', L(), [{ method: 'CASH', amountPaise: item.pricePaise + 500 }, { method: 'UPI', amountPaise: -500, reference: '123456789012' }]],
  ['a payment in fractions of a paisa', L(), P(item.pricePaise + 0.5)], ['an amount past 2^53', L(), P(2 ** 60)],
  ['card for more than the bill (cash back on a card)', L(), [{ method: 'CARD', amountPaise: item.pricePaise + 100000, cardLast4: '4242', approvalCode: 'AB12C3' }]],
  ['store credit the customer does not have', L(), [{ method: 'CREDIT', amountPaise: item.pricePaise }], { customerId: customer.id }],
  ['a method that does not exist', L(), P(item.pricePaise, 'BITCOIN')], ['EXCHANGE as a payment', L(), P(item.pricePaise, 'EXCHANGE')],
  ['an item id that is not real', [{ itemId: 'x\' OR 1=1 --', qty: 1 }], P()], ['an empty basket', [], P()],
  ['a basket of 10,000 lines', Array.from({ length: 10_000 }, () => ({ itemId: item.id, qty: 1 })), P(item.pricePaise * 10_000)]
];
for (const [name, lines, payments, extra] of moneyCases) {
  const r = await sell(name.replace(/\W+/g, '-').slice(0, 40), lines, payments, extra);
  ok(`refused: ${name}`, refused(r), `${r.status} ${r.text.slice(0, 200)}`);
  ok(`  …and the answer leaks no code or SQL`, !leaks(r.text), r.text.slice(0, 300));
}
const cardOver = await sell('cardover2', L(), [{ method: 'CARD', amountPaise: item.pricePaise, cardLast4: '4242', approvalCode: 'AB12C3' }], { discountPaise: -50000 });
ok('a negative bill discount (to raise the bill) is refused or ignored', refused(cardOver) || db(`return (await p.sale.findFirst({ where: { invoiceNo: args[0] } }))?.totalPaise;`, cardOver.json?.data?.sale?.invoiceNo) === item.pricePaise, cardOver.text.slice(0, 200));

// The price really comes from the database, whatever the body says.
const honest = await sell('honest', [{ itemId: item.id, qty: 1, pricePaise: 1, unitPricePaise: 1, totalPaise: 1 }], P(), { totalPaise: 1, subtotalPaise: 1 });
if (honest.status === 200 || honest.status === 201) eq('extra price fields in the body are ignored: the bill is the tag price', honest.json.data.sale.totalPaise, item.pricePaise);
else ok('extra price fields in the body are refused', refused(honest), honest.text.slice(0, 200));

// ---- 5. returns -------------------------------------------------------------------------------
console.log('\n  -- returns --');
const ret = (k, qty, extra = {}) => raw('POST', `/returns/bill/${sale.id}`, { bearer: aCashier, body: { onceKey: `sec-r-${k}-${run}`, lines: [{ saleLineId: line, qty }], reason: 'security probe', refund: { method: 'CASH' }, counterId: counter, approval: { pin: PEOPLE.manager.pin, reason: 'probe' }, ...extra } });
const more = await ret('more', 3);
ok('returning 3 of a line that sold 2 is refused', refused(more), more.text.slice(0, 200));
const noPin = await raw('POST', `/returns/bill/${sale.id}`, { bearer: aCashier, body: { onceKey: `sec-r-nopin-${run}`, lines: [{ saleLineId: line, qty: 1 }], reason: 'security probe', refund: { method: 'CASH' }, counterId: counter } });
ok('a cashier\'s return without a manager is refused', refused(noPin), noPin.text.slice(0, 200));
const ownPin = await ret('ownpin', 1, { approval: { pin: PEOPLE.cashier.pin, reason: 'me' } });
ok('a cashier cannot approve their own return with their own PIN', refused(ownPin), ownPin.text.slice(0, 200));
// Two returns of 2 each, at the same moment, against a line of 2: one may win, never both.
const race = await Promise.all([ret('race1', 2), ret('race2', 2), ret('race3', 2)]);
const won = race.filter(r => r.status === 200 || r.status === 201).length;
const back = db(`return (await p.returnLine.aggregate({ where: { saleLineId: args[0] }, _sum: { qty: true } }))._sum.qty ?? 0;`, line);
ok('three returns of the whole line at once: at most one goes through', won <= 1, race.map(r => `${r.status} ${r.text.slice(0, 80)}`).join(' | '));
ok('and no more comes back than was sold', back <= 2, `returned ${back} of 2`);
const after = await ret('after', 1);
ok('and once it is all back, another return is refused', refused(after), after.text.slice(0, 160));

// ---- 6. the WhatsApp webhook and the public receipt ---------------------------------------------
console.log('\n  -- doors without a sign-in --');
const ev = JSON.stringify({ id: `evt-${run}`, type: 'message.status', data: { messageId: 'x', status: 'READ' } });
const hook = async (sig) => (await fetch(API + '/whatsapp/events', { method: 'POST', headers: { 'content-type': 'application/json', ...(sig ? { 'x-signature': sig, 'x-whatsapp-signature': sig } : {}) }, body: ev })).status;
const unsigned = await hook();
ok('the WhatsApp webhook: unsigned is refused (or switched off with no secret)', [401, 503].includes(unsigned), String(unsigned));
const forged = await hook(`sha256=${crypto.createHmac('sha256', 'guess').update(ev).digest('hex')}`);
ok('the WhatsApp webhook: a forged signature is refused', [401, 503].includes(forged), String(forged));
const pub = await raw('GET', '/public/receipts/AAAAAAAAAAAAAAAAAAAAAAAA');
ok('a guessed receipt link finds nothing', pub.status === 404 || pub.status === 400, `${pub.status}`);
const pubInj = await raw('GET', `/public/receipts/${encodeURIComponent("' OR '1'='1")}`);
ok('a receipt link with SQL in it finds nothing and says nothing', refused(pubInj) && !leaks(pubInj.text), `${pubInj.status} ${pubInj.text.slice(0, 120)}`);
const link = await call('owner', 'POST', `/bills/${sale.id}/receipt-link`, {});
const tokenOf = String(link?.url ?? link?.link ?? JSON.stringify(link)).match(/[A-Za-z0-9_-]{20,}/)?.[0];
if (tokenOf) {
  const seen = await raw('GET', `/public/receipts/${tokenOf}`);
  ok('a real receipt link shows the bill', seen.status === 200 && seen.text.includes(sale.invoiceNo), `${seen.status}`);
  ok('…but never the customer\'s full phone number', !seen.text.includes(phone.slice(-10)), seen.text.slice(0, 300));
}

// ---- 7. what every answer carries --------------------------------------------------------------------
console.log('\n  -- answers --');
const h = (await raw('GET', '/health')).headers;
ok('helmet headers: nosniff', h.get('x-content-type-options') === 'nosniff');
ok('no X-Powered-By', !h.get('x-powered-by'));
const cors = await fetch(API + '/health', { headers: { origin: 'https://evil.example' } });
ok('CORS does not hand a stranger\'s site the API', cors.headers.get('access-control-allow-origin') !== 'https://evil.example' && cors.headers.get('access-control-allow-origin') !== '*', String(cors.headers.get('access-control-allow-origin')));
const badJson = await raw('POST', '/sales', { bearer: aCashier, body: '{"onceKey": ' });
ok('broken JSON: a plain refusal that blames the request, not the server', badJson.status === 400 && badJson.json?.details?.code === 'BAD_JSON' && !leaks(badJson.text), `${badJson.status} ${badJson.text.slice(0, 200)}`);
const big = await raw('POST', '/customers', { bearer: aCashier, body: { phone, name: 'x'.repeat(2_000_000) } });
ok('a 2 MB body is refused as too large', big.status === 413 && big.json?.details?.code === 'TOO_LARGE', `${big.status}`);
const xss = await raw('POST', '/customers', { bearer: aCashier, body: { phone: `+9196${String(Date.now()).slice(-8)}`, name: '<img src=x onerror=alert(1)>' } });
ok('a customer name with HTML in it is refused or stored as text (React escapes it)', refused(xss) || xss.json?.success, `${xss.status}`);
const csvName = await raw('POST', '/customers', { bearer: aCashier, body: { phone: `+9195${String(Date.now()).slice(-8)}`, name: '=HYPERLINK("http://evil.example","x")' } });
if (csvName.json?.success) {
  const c = csvName.json.data.customer ?? csvName.json.data;
  await call('owner', 'POST', '/sales', { onceKey: `sec-csv-${run}`, counterId: counter, customerId: c.id, lines: L(), payments: P() });
  const res = await fetch(`${API}/connections/exports/sales.csv`, { headers: { authorization: `Bearer ${await token('owner')}` } });
  const csv = await res.text();
  ok('the sales export does not start a cell with = (spreadsheet formula injection)', !/(^|,)"?=HYPERLINK/m.test(csv), csv.split('\n').find(l => l.includes('HYPERLINK'))?.slice(0, 200) ?? 'not in the export');
}

// ---- 8. PIN guessing --------------------------------------------------------------------------------
console.log('\n  -- PIN guessing --');
const victim = await call('owner', 'POST', '/staff', { name: `Sec victim ${run}`, role: 'CASHIER', pin: '5821' }).catch(e => ({ error: String(e) }));
const victimId = victim?.id ?? victim?.user?.id ?? victim?.person?.id;
if (victimId) {
  const tillA = db(`return null;`);
  const { tillToken } = await import('./lib/pos.mjs');
  const t = await tillToken();
  const tries = [];
  for (let i = 0; i < 7; i++) tries.push((await raw('POST', '/auth/switch', { headers: { 'x-till-token': t }, body: { userId: victimId, pin: String(1000 + i) } })).status);
  const right = await raw('POST', '/auth/switch', { headers: { 'x-till-token': t }, body: { userId: victimId, pin: '5821' } });
  ok('after five wrong PINs, even the right PIN is refused (locked)', refused(right), `${tries.join(',')} then ${right.status} ${right.text.slice(0, 120)}`);
  // 28 Dec: retired again. Every run left one behind with a PIN, and every manager approval in the test shop compares
  // against every PIN holder: 15 of them had made approvals slow enough to time out.
  db(`await p.user.update({ where: { id: '${victimId}' }, data: { status: 'SUSPENDED', approvalPinHash: null } }); return null;`);
} else ok('(made a person to guess at)', false, JSON.stringify(victim).slice(0, 200));

finish();
