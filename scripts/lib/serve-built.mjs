/**
 * The till as Vercel serves it, for the checks that need the BUILT site (8 Dec) -- the screens split into
 * their own files, which the dev server on 5175 does not do, so going offline there proves nothing.
 *
 * Builds into a temporary folder, serves it on a free local port with vercel.json's own headers and rewrite, and
 * passes /api through to the local server on 4007. It used to be a scratch script started by hand, so the offline
 * check failed whenever it was not running.
 *
 * The build is told VITE_API_BASE=/api/v1 whatever the shell says, so it can only ever talk to the local server
 * through this proxy -- never to a live one.
 *
 *     const site = await serveBuilt();   // { url, close }
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.wasm': 'application/wasm' };

export async function serveBuilt({ apiPort = 4007 } = {}) {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-built-'));
  process.on('exit', () => fs.rmSync(dist, { recursive: true, force: true }));   // even when a check fails part-way
  execFileSync(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'],
    { cwd: ROOT, stdio: 'inherit', env: { ...process.env, VITE_API_BASE: '/api/v1' } });

  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  const headers = Object.fromEntries(vercel.headers[0].headers.map(h => [h.key, h.value]));
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/api/')) {
      const up = http.request({ host: '127.0.0.1', port: apiPort, path: req.url, method: req.method, headers: { ...req.headers, host: `localhost:${apiPort}` } }, r => {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      });
      up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      return req.pipe(up);
    }
    let file = path.join(dist, decodeURIComponent(req.url.split('?')[0]));
    // Anything that is not a real file is the app (vercel.json's rewrite) -- and nothing outside the build is served.
    if (!file.startsWith(dist + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', ...headers });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise(r => {
      server.closeAllConnections?.();
      server.close(() => r());
    })
  };
}
