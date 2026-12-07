/**
 * A stand-in WhatsApp service for the browser checks (8 Dec) -- one for all of them, started by the check itself.
 *
 * Before, every WhatsApp check wanted a different till server: check-whatsapp-ui its own service on 4093,
 * check-whatsapp-link-ui one started by hand on 18099, check-whatsapp-share and verify-phase10-ui a server with no
 * WhatsApp at all. No one server could pass them all, so some always failed. Now the local server is started once
 * pointing here, and each check says which shop it needs:
 *
 *     WHATSAPP_SERVICE_URL=http://localhost:18099  WHATSAPP_MODULE_KEY=standin-module-key-0123456789abcdef
 *
 *   linked ('CONNECTED')     the till sends bills itself: the WhatsApp button
 *   not linked ('NOT_LINKED') the till cannot: Share, the cashier's own WhatsApp
 *
 * A server started with no WhatsApp at all is a not-linked shop too, so the Share checks pass there as well.
 * Local only, on 127.0.0.1, with a dummy key: it never reaches the real service.
 */
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import QRCode from 'qrcode';
import { call } from './pos.mjs';

export const WA_PORT = 18099;
export const WA_KEY = 'standin-module-key-0123456789abcdef';

export async function startWhatsApp({ status = 'NOT_LINKED' } = {}) {
  // seen: every message the till handed over. stop: numbers that replied STOP. delivery: what a sent message becomes.
  const wa = { status, links: 0, seen: [], stop: new Set(), delivery: 'DELIVERED' };
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const send = (s, b) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
    if (req.headers['x-module-key'] !== WA_KEY) return send(401, { error: { code: 'UNAUTHORISED', message: 'bad key' } });
    const url = req.url ?? '';
    const body = (() => { try { return JSON.parse(raw || '{}'); } catch { return {}; } })();

    // The shop's linked number: what Settings shows, and what decides WhatsApp button or Share.
    if (req.method === 'GET' && /^\/v1\/accounts\/client\/[^/]+$/.test(url)) {
      const on = wa.status === 'CONNECTED';
      return send(200, { status: wa.status, phone: on ? '••••4321' : null, linkedAt: on ? '2026-10-01T10:00:00Z' : null, lastSeenAt: on ? new Date().toISOString() : null });
    }
    if (req.method === 'POST' && url.endsWith('/link')) {
      wa.links++;
      if (wa.status === 'CONNECTED') return send(200, { status: wa.status });
      wa.status = 'LINKING';
      await new Promise(r => setTimeout(r, 800));
      return send(200, body.method === 'code'
        ? { status: wa.status, pairingCode: 'K7P2QX9M' }
        : { status: wa.status, qr: await QRCode.toDataURL(`scaleezy-standin-${wa.links}-${Date.now()}`, { margin: 1, width: 264 }) });
    }
    if (req.method === 'POST' && url.endsWith('/disconnect')) { wa.status = 'LOGGED_OUT'; return send(200, { status: wa.status, phone: null }); }

    if (req.method === 'POST' && url === '/v1/messages') {
      if (wa.stop.has(body.to)) return send(422, { error: { code: 'OPTED_OUT', message: 'This person replied STOP, so the shop cannot message them.' } });
      wa.seen.push(body);
      return send(202, { id: randomUUID(), status: 'QUEUED' });
    }
    const m = /^\/v1\/messages\/([\w-]+)$/.exec(url);
    if (req.method === 'GET' && m) return send(200, { id: m[1], status: wa.delivery, failReason: wa.delivery === 'FAILED' ? 'That number is not on WhatsApp.' : null });
    send(404, { error: { code: 'NOT_FOUND', message: 'no' } });
  });
  await new Promise((resolve, reject) => {
    server.once('error', e => reject(e.code === 'EADDRINUSE'
      ? new Error(`Something is already on ${WA_PORT} (an old WhatsApp stand-in?). Stop it: the checks start their own.`)
      : e));
    server.listen(WA_PORT, '127.0.0.1', resolve);
  });

  /*
   * The till asks the service about the shop at most once a minute, so a state flipped here would show a minute late.
   * Asking with ?fresh=1 (as the owner's Settings screen does while linking) makes it ask now.
   */
  const refresh = () => call('owner', 'GET', '/shop/whatsapp?fresh=1');
  await refresh();
  return {
    wa,
    links: () => wa.links,
    /** Flip the shop's link, and have the till know at once. */
    set: async (s) => { wa.status = s; await refresh(); },
    /** Flip it without telling the till -- the screen has to notice by itself (Settings polls while linking). */
    flip: (s) => { wa.status = s; },
    /** Whether the till server was started pointing at a WhatsApp service at all. */
    configured: async () => (await refresh()).configured === true,
    close: () => new Promise(r => { server.closeAllConnections?.(); server.close(() => r()); })
  };
}
