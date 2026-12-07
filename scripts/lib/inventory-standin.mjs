/**
 * A local stand-in for Inventory's POS link, answering exactly as the agreed contract does
 * (INVENTORY-CONTRACT.md, async /events since 27 Sep). Used ONLY while the real Inventory cannot be
 * reached from a test: its local server writes to the shared production database, and the user has
 * paused test tenants there until the POS has its own database. The real run is still owed.
 *
 *   GET  /api/v1/pos/v1/catalogue            products, one page
 *   POST /api/v1/pos/v1/events               202 ACCEPTED + reference (sales and returns)
 *   GET  /api/v1/pos/v1/events/status        QUEUED -> APPLIED, or REJECTED (UNKNOWN_ITEM)
 *   GET  /api/v1/pos/v1/stock                available per code
 *
 * `refuse` holds item codes to reject; a resend after it is lifted is taken afresh, as Inventory
 * re-opens a REJECTED event on resend.
 */
import http from 'node:http';
import { randomUUID } from 'node:crypto';

export function standIn({ port, key, products }) {
  // applyAfterMs: how long a taken-in event stays QUEUED before its ending shows (Inventory's worker).
  const state = { refuse: new Set(), jobs: new Map(), seen: [], skipped: new Set(), applyAfterMs: 0 };
  const ending = (job) => (job && Date.now() >= (job.readyAt ?? 0) ? job.status : job ? 'QUEUED' : null);
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', c => (raw += c));
    req.on('end', () => {
      const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
      // Inventory, 30 Sep: /pos/v1 takes till keys only; a website's key is refused with 403 and this text.
      if (req.headers['x-storefront-key'] === `${key}-website`) {
        return send(403, { success: false, message: 'This key is for a website, not a till. Create a till key in Inventory: Settings, POS (billing counter).' });
      }
      if (req.headers['x-storefront-key'] !== key) return send(401, { success: false, message: 'Bad key' });
      const url = new URL(req.url ?? '/', 'http://x');
      const path = url.pathname.replace(/^\/api\/v1\/pos\/v1/, '');
      if (req.method === 'GET' && path === '/catalogue') {
        return send(200, { success: true, data: { products, hasMore: false, nextCursor: 'c1' } });
      }
      if (req.method === 'GET' && path === '/stock') {
        const codes = (url.searchParams.get('codes') ?? '').split(',');
        const all = products.flatMap(p => p.variants);
        return send(200, { success: true, data: all.filter(v => codes.includes(v.variantCode)).map(v => ({ variantCode: v.variantCode, quantity: v.stock.available, reserved: 0, available: v.stock.available })) });
      }
      if (req.method === 'POST' && path === '/events') {
        const body = JSON.parse(raw || '{}');
        state.seen.push(body);
        /*
         * document.skipped (Inventory 7edd681, live 5 Oct): the owner left a bill out of Inventory
         * and this records the gap. Synchronous, never 202, nothing to poll, and nothing moves --
         * no stock, no order, no money. A repeat is ALREADY_APPLIED. It is deliberately NOT returned
         * by /events/status: asking after that document still gives the real bill's state, so a
         * till can never read a left-out bill as applied.
         */
        if (body.kind === 'document.skipped') {
          const fault =
            !String(body.document ?? '').trim() ? 'Say which bill was left out, in "document".'
            : !['sale.completed', 'sale.returned', 'sale.exchanged', 'payment.updated'].includes(String(body.eventType ?? '')) ? 'Unknown "eventType".'
            : String(body.reason ?? '').trim().length < 10 ? 'Say why it was left out, in a sentence, in "reason".'
            : null;
          if (fault) return send(422, { success: false, data: { answer: 'BAD_PAYLOAD', detail: fault } });
          const again = state.skipped.has(body.document);
          state.skipped.add(body.document);
          return send(200, { success: true, data: { answer: again ? 'ALREADY_APPLIED' : 'APPLIED' } });
        }
        // payment.updated (Inventory a265668): keyed and looked up by its idempotencyKey; refused at
        // once without one; UNKNOWN_ORDER when the bill itself was never applied.
        if (body.kind === 'payment.updated' && (!body.idempotencyKey || !body.invoiceNo || !(body.payments ?? []).length)) {
          return send(422, { success: false, data: { answer: 'BAD_PAYLOAD', detail: 'idempotencyKey, invoiceNo and payments are required.' } });
        }
        const doc = body.kind === 'payment.updated' ? body.idempotencyKey : body.kind === 'sale.returned' ? body.creditNoteNo : body.invoiceNo;
        const bad = (body.lines ?? []).map(l => l.itemCode).find(c => state.refuse.has(c));
        // A return against a bill Inventory never applied: it has no record of the original.
        const parent = body.againstInvoiceNo ?? (body.kind === 'payment.updated' ? body.invoiceNo : null);
        const orphan = parent && ending(state.jobs.get(parent)) !== 'APPLIED';
        const job = state.jobs.get(doc);
        if (job && ending(job) === 'APPLIED') return send(200, { success: true, data: { answer: 'ALREADY_APPLIED' } });
        const fresh = orphan
          ? { reference: randomUUID(), status: 'REJECTED', settledAt: new Date().toISOString(), answer: 'UNKNOWN_ORDER', detail: `No order ${parent}.` }
          : { reference: randomUUID(), status: bad ? 'REJECTED' : 'APPLIED', settledAt: new Date().toISOString(),
              answer: bad ? 'UNKNOWN_ITEM' : 'APPLIED', detail: bad ? `Not in this shop's catalogue: ${bad}.` : null };
        fresh.readyAt = Date.now() + state.applyAfterMs;
        state.jobs.set(doc, fresh);
        return send(202, { success: true, data: { answer: 'ACCEPTED', reference: fresh.reference } });
      }
      if (req.method === 'GET' && path === '/events/status') {
        const job = state.jobs.get(url.searchParams.get('invoiceNo') ?? '');
        if (!job) return send(404, { success: false, data: { answer: 'UNKNOWN_ORDER' } });
        if (ending(job) === 'QUEUED') return send(200, { success: true, data: { reference: job.reference, status: 'QUEUED', settledAt: null } });
        return send(200, { success: true, data: { reference: job.reference, status: job.status, answer: job.answer, detail: job.detail, warnings: [], settledAt: job.settledAt } });
      }
      send(404, { success: false, message: 'Not found' });
    });
  });
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve({ server, state })));
}
