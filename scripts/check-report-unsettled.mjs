/**
 * Does the report say what happened to money that is neither in the drawer nor written off?
 *
 * "How it was paid" counts only COLLECTED, which is right. On its own it read as a fault: an owner
 * saw "Net sales Rs 24,499" beside "Nothing taken" and reasonably thought the day's takings had
 * gone (live till, 5 Oct). This sells one piece on an unconfirmed UPI and reads the report back.
 */
import { call, db } from './lib/pos.mjs';

const run = Date.now().toString(36);
console.log('\ncheck-report-unsettled\n');

const item = db(`return (await p.item.findFirst({ where: { clientId: 'dev-shop', active: true, pricePaise: { gt: 0 }, soldBy: 'PIECE' }, select: { id: true, pricePaise: true, name: true } })) ?? null;`);
const counter = db(`return (await p.counter.findFirst({ where: { clientId: 'dev-shop' }, select: { id: true } })).id;`);

const sale = await call('owner', 'POST', '/sales', {
  onceKey: `report-unsettled-${run}`, counterId: counter,
  lines: [{ itemId: item.id, qty: 1 }],
  payments: [{ method: 'UPI', amountPaise: item.pricePaise, unconfirmed: true }]
});
console.log(`  sold ${item.name} for ${item.pricePaise} paise on an unconfirmed UPI (${sale.sale.invoiceNo})`);

const report = await call('owner', 'GET', '/reports?range=today');
const checked = report.beingChecked ?? null;
console.log(`  report.beingChecked: ${JSON.stringify(checked)}`);
console.log(`  report.neverArrived: ${JSON.stringify(report.neverArrived ?? null)}`);
console.log(`  report.paidIn:       ${JSON.stringify(report.paidIn)}`);

const ok = checked && checked.amountPaise >= item.pricePaise && checked.count >= 1;
console.log(`\n${ok ? 'PASS' : 'FAIL'} -- the report ${ok ? 'names the money still being checked' : 'does NOT account for the unconfirmed money'}\n`);
process.exit(ok ? 0 : 1);
