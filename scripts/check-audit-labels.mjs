/**
 * Every action the server records has a name on the Activity screen (22 Oct: five showed raw,
 * "voucher.sold" among them). Reads both sources; no browser, no server.
 */
import fs from 'node:fs';
import { ok, finish } from './lib/pos.mjs';

console.log('\ncheck-audit-labels\n');
const src = (p) => fs.readFileSync(p, 'utf8');
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith('.ts') ? [`${dir}/${e.name}`] : []);
const recorded = new Set();
for (const file of walk('D:/villy/pos/backend/src/services')) {
  for (const m of src(file).matchAll(/action: '([a-z_]+\.[a-z_]+)'/g)) recorded.add(m[1]);
}
const typed = src('D:/villy/pos/backend/src/services/audit/audit.service.ts').match(/export type AuditAction[\s\S]*?;/)?.[0] ?? '';
for (const m of typed.matchAll(/'([a-z_]+\.[a-z_]+)'/g)) recorded.add(m[1]);
const labels = new Set([...src('D:/villy/pos/frontend/src/pages/Audit.jsx').matchAll(/^\s+'([a-z_]+\.[a-z_]+)':/gm)].map(m => m[1]));
const missing = [...recorded].filter(a => !labels.has(a)).sort();
ok(`every one of the ${recorded.size} recorded actions has a plain name on Activity`, missing.length === 0, missing.join(', '));
finish();
