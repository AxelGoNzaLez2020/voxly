// Sirve esta carpeta en http://127.0.0.1:5500 para ver la página con todas sus animaciones.
// Abierta con doble clic (file://) el navegador bloquea los scripts de las animaciones; servida así
// funciona igual que en el hosting. Solo escucha en esta computadora (127.0.0.1) y solo entrega
// archivos de esta carpeta, nunca carpetas ocultas como .taste-skill. No hace falta subirlo al hosting.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';

const ROOT = dirname(fileURLToPath(import.meta.url));
const HOST = '127.0.0.1';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp4': 'video/mp4',
  '.webm': 'video/webm', '.txt': 'text/plain; charset=utf-8',
};

const fail = (res, code) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(String(code)); };

const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405);
  let path;
  try { path = decodeURIComponent(new URL(req.url, `http://${HOST}`).pathname); } catch { return fail(res, 400); }
  if (/[\\:\x00-\x1f]/.test(path)) return fail(res, 400);
  if (path.endsWith('/')) path += 'index.html';
  const parts = path.split('/').filter(Boolean);
  if (parts.some((p) => p.startsWith('.'))) return fail(res, 404);   // ni "..", ni carpetas ocultas
  const file = join(ROOT, ...parts);
  if (!file.startsWith(ROOT + sep)) return fail(res, 404);
  try {
    const st = await stat(file);
    if (st.isDirectory()) { res.writeHead(301, { Location: `${path}/` }); return res.end(); }
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    fail(res, 404);
  }
});

// el primer puerto libre desde el 5500
let port = 5500;
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE' && port < 5520) { port += 1; server.listen(port, HOST); return; }
  console.error(`No se pudo abrir el servidor: ${e.message}`);
  process.exit(1);
});
server.on('listening', () => {
  const url = `http://${HOST}:${port}/`;
  console.log(`La página de Voxly está en ${url}`);
  console.log('Para apagarla, cerrá esta ventana (o Ctrl+C).');
  if (process.env.VOXLY_NO_ABRIR) return;
  const open = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(open);
});
server.listen(port, HOST);
