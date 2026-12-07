/**
 * check-code128 -- the label barcodes, decoded by an independent reader.
 *
 *     node scripts/check-code128.mjs
 *
 * Our encoder (src/lib/code128.js) is written from the standard's table. The proof that every bar is
 * right is zxing's own Code 128 READER -- the one the camera scanner uses -- decoding what we drew.
 * A single wrong width anywhere and it throws, or returns different text.
 */
import { createRequire } from 'node:module';
import { code128Widths, code128Svg, encodable } from '../src/lib/code128.js';

const require = createRequire(import.meta.url);
const { Code128Reader, BitArray, BarcodeFormat } = require('@zxing/library');

let passed = 0, failed = 0;
const ok = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ok  ${name}`); } else { failed++; console.error(`  FAIL  ${name}${detail ? `\n          ${detail}` : ''}`); } };

/** Draw the bars into one row of pixels, quiet zones included, and let zxing read it. */
function decode(text, scale = 3) {
  const widths = code128Widths(text);
  const bits = [];
  for (let q = 0; q < 10 * scale; q++) bits.push(false);
  widths.forEach((w, i) => { for (let k = 0; k < w * scale; k++) bits.push(i % 2 === 0); });
  for (let q = 0; q < 10 * scale; q++) bits.push(false);
  const row = new BitArray(bits.length);
  bits.forEach((b, i) => { if (b) row.set(i); });
  const result = new Code128Reader().decodeRow(0, row, new Map());
  return { text: result.getText(), format: result.getBarcodeFormat() };
}

console.log('\ncheck-code128\n');
const cases = [
  'COT-010', 'KAN-001', 'E2EV-1791196721613-0', '8901234500033', 'A', 'Hello World 123',
  'Silk saree / Maroon (Free Size)', '~!@#$%^&*()_+{}|:"<>?', 'x'.repeat(40)
];
for (const c of cases) {
  try {
    const r = decode(c);
    ok(`"${c.length > 30 ? c.slice(0, 27) + '...' : c}" reads back exactly`, r.text === c && r.format === BarcodeFormat.CODE_128, JSON.stringify(r));
  } catch (e) {
    ok(`"${c}" reads back exactly`, false, e?.constructor?.name ?? String(e));
  }
}
ok('a different text gives different bars', code128Widths('COT-010').join() !== code128Widths('COT-011').join());
ok('the module count is right: 11 per symbol, 13 for the stop', code128Widths('COT-010').reduce((a, b) => a + b, 0) === 11 * (1 + 7 + 1) + 13);
ok('the SVG carries one rect per bar, plus the white ground', (code128Svg('COT-010').match(/<rect /g) ?? []).length === code128Widths('COT-010').length / 2 + 1 + 0.5 || (code128Svg('COT-010').match(/<rect /g) ?? []).length === Math.ceil(code128Widths('COT-010').length / 2) + 1);
ok('text set B cannot hold is refused, not drawn wrong', !encodable('साड़ी') && !encodable('') && encodable('COT-010'));
let threw = false; try { code128Widths('₹100'); } catch { threw = true; }
ok('and the encoder says so in words', threw);

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
