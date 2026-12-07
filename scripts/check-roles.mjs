/**
 * check-roles -- who may do what, asked of the server as each person (17 Nov, owner: "test the roles
 * and permissions").
 *
 * The intended policy (ROLE_PERMISSIONS, shop-setup.service.ts):
 *   OWNER    everything
 *   MANAGER  everything but settings, integrations and cost
 *   CASHIER  selling; anything else asks a manager's PIN (an approval) or is refused
 *
 * Only what is safe to ask is asked. A permitted read is read; a permitted change is made with the
 * value it already has. Anything that would really change the shop (close every till, close the day,
 * make a key, add staff) is asked ONLY as people who must be refused -- a refusal changes nothing.
 *
 *     node scripts/check-roles.mjs        (local stack; API on 4007)
 */
import { call, db, ok, finish } from './lib/pos.mjs';

console.log('\ncheck-roles\n');
const ALL = ['owner', 'manager', 'cashier', 'senior'];
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const counter = db(`return (await p.counter.findFirst({ where: { clientId: 'dev-shop', active: true, name: 'Counter 1' }, select: { id: true } })).id;`);
const order = db(`return (await p.sale.findFirst({ where: { clientId: 'dev-shop', kind: 'KEPT', status: 'BALANCE_DUE', fulfilment: 'HANDED_OVER' }, orderBy: { createdAt: 'desc' }, select: { id: true } }))?.id ?? null;`);
const customer = db(`return (await p.customer.findFirst({ where: { clientId: 'dev-shop' }, orderBy: { createdAt: 'desc' }, select: { id: true, creditLimitPaise: true } }));`);

const allowed = (r) => r.status >= 200 && r.status < 300;
const refused = (r) => r.status === 403 || r.status === 401;
const asksManager = (r) => r.code === 'APPROVAL_REQUIRED';
const show = (r) => `${r.status} ${r.code ?? ''} ${r.json?.message ?? ''}`.trim();

/** Read gates: who sees it, who is refused. */
async function readGate(name, path, may) {
  for (const who of ALL) {
    const r = await call(who, 'GET', path, undefined, { raw: true });
    if (may.includes(who)) ok(`${name}: ${who} may`, allowed(r), show(r));
    else ok(`${name}: ${who} is refused`, refused(r), show(r));
  }
}
/** Change gates asked only of those who must be refused (a refusal changes nothing). */
async function mustRefuse(name, method, path, body, whoList) {
  for (const who of whoList) {
    const r = await call(who, method, path, body, { raw: true });
    ok(`${name}: ${who} is refused`, refused(r) || asksManager(r), show(r));
  }
}

try {
  // ------------------------------------------------------------------------- who is who
  console.log('who is who');
  for (const who of ALL) {
    const me = await call(who, 'GET', '/auth/me', undefined, { raw: true });
    console.log(`  ${who.padEnd(8)} ${JSON.stringify(me.data?.roles ?? me.data?.person?.roles ?? me.data)}`.slice(0, 160));
  }

  // ------------------------------------------------------------------------- owner only
  console.log('\nowner only: settings and integrations');
  await readGate('staff list', '/staff', ['owner']);
  await readGate('API keys', '/connections/api-keys', ['owner']);
  await readGate('webhooks', '/connections/webhooks', ['owner']);
  await readGate('item list (owner tools)', '/items', ['owner']);
  {
    const shop = await call('owner', 'GET', '/shop');
    const minutes = shop.shop?.idleSignOutMinutes ?? 60;
    for (const who of ALL) {
      const r = await call(who, 'PUT', '/shop/idle-sign-out', { minutes }, { raw: true });
      if (who === 'owner') ok('sign-out-when-idle: owner may (same value)', allowed(r), show(r));
      else ok(`sign-out-when-idle: ${who} is refused`, refused(r), show(r));
    }
  }
  await mustRefuse('add staff', 'POST', '/staff', { name: 'Role test', role: 'CASHIER', pin: '9137' }, ['manager', 'cashier', 'senior']);
  await mustRefuse('make an API key', 'POST', '/connections/api-keys', { name: 'Role test', scopes: ['sales:read'] }, ['manager', 'cashier', 'senior']);
  await mustRefuse('set a manager PIN', 'POST', '/admin/pin', { userId: 'dev-cashier', pin: '9137' }, ['manager', 'cashier', 'senior']);
  await mustRefuse('disconnect Inventory', 'POST', '/inventory-link/disconnect', {}, ['manager', 'cashier', 'senior']);
  await mustRefuse('change shop details', 'PUT', '/shop/details', { shopName: 'Role test' }, ['manager', 'cashier', 'senior']);
  await mustRefuse('add an item', 'POST', '/items', { code: 'ROLE-1', name: 'Role test', price: 1, gst: 5 }, ['manager', 'cashier', 'senior']);

  // ------------------------------------------------------------------------- owner and manager
  console.log('\nowner and manager: reports, the day, the drawer');
  await readGate('item-wise report', `/reports/items?from=${today}&to=${today}`, ['owner', 'manager']);
  await readGate('accountant export', `/connections/exports/sales.csv?from=${today}&to=${today}`, ['owner', 'manager']);
  await readGate('day close figures', `/day-close/${today}`, ['owner', 'manager']);
  await readGate('activity log', '/admin/audit', ['owner', 'manager']);
  await mustRefuse('close the day', 'POST', `/day-close/${today}`, { note: 'role test' }, ['cashier', 'senior']);
  await mustRefuse('close every till', 'POST', '/auth/close-all', {}, ['cashier', 'senior']);
  {
    // A drawer to look at: open a shift on the local test shop's counter if none is open.
    const now = await call('owner', 'GET', `/shifts/counter/${counter}`, undefined, { raw: true });
    if (!now.data?.open) await call('owner', 'POST', '/shifts', { counterId: counter, openingCashPaise: 0 }, { raw: true });
    for (const who of ALL) {
      const r = await call(who, 'GET', '/reports', undefined, { raw: true });
      const limited = r.data?.scope === 'MINE_TODAY';
      if (who === 'owner' || who === 'manager') ok(`reports: ${who} sees the whole shop`, allowed(r) && !limited, show(r));
      else ok(`reports: ${who} sees only their own sales today`, allowed(r) && limited, `${show(r)} limited=${r.data?.limited} scope=${r.data?.scope}`);
    }
    for (const who of ALL) {
      const r = await call(who, 'GET', `/shifts/counter/${counter}`, undefined, { raw: true });
      const sees = r.data?.open?.figures != null;
      if (!r.data?.open) { console.log(`  (no open shift on the counter -- drawer figures not checked for ${who})`); continue; }
      if (who === 'owner' || who === 'manager') ok(`drawer's expected cash: ${who} sees it`, sees, show(r));
      else ok(`drawer's expected cash: ${who} does not`, !sees, show(r));
    }
  }

  // ------------------------------------------------------------------------- cashier asks a manager
  console.log('\ncashier: these ask for a manager');
  await mustRefuse('cash out of the drawer', 'POST', '/shifts/cash', { counterId: counter, direction: 'OUT', amountPaise: 100, reason: 'role test', onceKey: `roles-cash-${Date.now()}` }, ['cashier', 'senior']);
  if (order) await mustRefuse('write off what an order owes', 'POST', `/orders/${order}/write-off`, { reason: 'role test', onceKey: `roles-wo-${Date.now()}` }, ['cashier', 'senior']);
  if (customer) {
    await mustRefuse('change a customer\'s credit allowed', 'PATCH', `/customers/${customer.id}`, { creditLimitPaise: (customer.creditLimitPaise ?? 0) + 100 }, ['cashier', 'senior']);
  }

  // ------------------------------------------------------------------------- a forged or missing pass
  console.log('\nno pass, or a forged one');
  {
    const API = process.env.POS_TEST_BASE ?? 'http://localhost:4007/api/v1';
    const forged = await fetch(`${API}/staff`, { headers: { authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJkZXYtb3duZXIifQ.forged' } });
    ok('a forged sign-in is refused', forged.status === 401, String(forged.status));
    const none = await fetch(`${API}/public/receipts/0000000000000000/pdf`);
    ok('a guessed public bill link finds nothing', none.status === 404, String(none.status));
  }
} catch (e) {
  ok('the run finished', false, e.message);
}
finish();
