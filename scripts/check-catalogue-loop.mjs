/**
 * Does the till's item list keep itself in step, with nobody pressing anything?
 *
 * Until the background pass existed, the shelf count the sell screen shows only moved when a
 * manager pressed "Refresh items from Inventory". This connects a stand-in Inventory, changes the
 * stock behind the till's back, and waits -- without ever calling syncCatalogue again.
 *
 *     backend started with INVENTORY_BASE_URL=http://127.0.0.1:4092 (the server only ever uses its own
 *     Inventory address, never one sent with a request), then: node scripts/check-catalogue-loop.mjs
 */
import { standIn } from './lib/inventory-standin.mjs';
import { call, db } from './lib/pos.mjs';

const KEY = 'sk_looptest_0123456789abcdefghijklmnop';
const CODE = 'LOOPTEST-1';
const product = (available) => ({
  productCode: 'LOOPTEST', title: 'Loop test saree', images: [],
  variants: [{ variantCode: CODE, sku: CODE, barcode: '8901234599991', size: 'Free', colour: 'Red',
    pricePaise: 100000, hsn: '5208', taxRateBps: 500, taxSlabbed: false, priceIsExclusive: false,
    stock: { available }, eligible: true }]
});

/*
 * One variant Inventory cannot sell as it stands -- priced before GST -- so the manual refresh
 * records a problem for the owner. The background pass must leave that alone.
 */
const troubled = {
  productCode: 'LOOPTEST-X', title: 'Priced before GST', images: [],
  variants: [{ variantCode: 'LOOPTEST-X1', sku: 'LOOPTEST-X1', barcode: '8901234599992', size: 'Free', colour: 'Blue',
    pricePaise: 200000, hsn: '5208', taxRateBps: 500, taxSlabbed: false, priceIsExclusive: true,
    stock: { available: 5 }, eligible: true }]
};
const products = [product(50), troubled];
const { server } = await standIn({ port: 4092, key: KEY, products });

console.log('\ncatalogue-loop-check\n');
await call('owner', 'POST', '/inventory-link/connect', { key: KEY, baseUrl: 'http://127.0.0.1:4092/api/v1/pos/v1' });
await call('owner', 'POST', '/inventory-link/sync-catalogue', {});          // the one manual refresh
const qty = () => db(`const i = await p.item.findFirst({ where: { clientId: 'dev-shop', code: '${CODE}' }, select: { cachedQty: true } }); return i?.cachedQty ?? null;`);
console.log(`  after the manual refresh, the till says: ${qty()}`);

products[0] = product(7);   // the stand-in holds this array by reference
console.log('  Inventory now says 7; nobody presses Refresh');

const deadline = Date.now() + 230_000;   // the real interval is 3 minutes
let after = null;
while (Date.now() < deadline) {
  await new Promise(r => setTimeout(r, 4000));
  after = qty();
  if (after === 7) break;
}
/*
 * The background pass must NOT wipe the owner's problem list. It is incremental, so on a quiet
 * shop it sees nothing and finds no problems -- and writing that empty list back erased the items
 * an owner had been told to go and fix, 38 seconds after they appeared (seen on sphl, 6 Oct).
 */
const problemsAfter = db(`const l = await p.inventoryLink.findUnique({ where: { clientId: 'dev-shop' }, select: { catalogueProblems: true } }); return l?.catalogueProblems ?? null;`);
const keptProblems = Array.isArray(problemsAfter) && problemsAfter.length > 0;
console.log(`  the owner's problem list after the background pass: ${JSON.stringify(problemsAfter)}`);

const ok = after === 7 && keptProblems;
console.log(`  the till now says:        ${after}`);
console.log(`
${ok ? 'PASS' : 'FAIL'} -- stock followed on its own: ${after === 7}; the owner's problem list survived: ${keptProblems}
`);
/*
 * Put the link row back as it was. Disconnect leaves the address behind, so without this the next
 * suite to run tries to connect to this stand-in's port, which has gone -- which is exactly how
 * verify-inventory-link-ui and verify-void-skip-ui failed on 5 Oct, with nothing wrong in either.
 */
await call('owner', 'POST', '/inventory-link/disconnect', {}).catch(() => {});
db(`await p.inventoryLink.deleteMany({ where: { clientId: 'dev-shop' } }); return null;`);
server.close();
process.exit(ok ? 0 : 1);
