/* Servidor HTTP + arquivos estáticos + API. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const auth = require('./auth');
const api = require('./api');

auth.ensureAdmin();

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT) || 3123;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function redirect(res, location) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
}

function serveFile(req, res, pathname) {
  let rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  if (!rel || rel.endsWith('/')) rel += 'index.html';
  if (/^(data|server)(\/|\\)/.test(rel)) {
    res.writeHead(403); return res.end('Acesso negado');
  }

  const full = path.resolve(ROOT, rel);
  if (!full.startsWith(ROOT + path.sep)) {
    res.writeHead(403); return res.end('Acesso negado');
  }

  fs.readFile(full, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Arquivo não encontrado: ' + rel);
    }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(full).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(content);
  });
}

const server = http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch (e) { res.writeHead(400); return res.end('URL inválida'); }

  if (pathname.startsWith('/api/')) {
    let user = null;
    try { user = auth.currentUser(req); } catch (e) { /* sem sessão */ }
    return api.handle(req, res, pathname, user);
  }

  const user = auth.currentUser(req);
  if (pathname === '/' || pathname === '/index.html') {
    if (!user) return redirect(res, '/login.html');
  }
  if (pathname === '/login.html' && user) return redirect(res, '/');

  return serveFile(req, res, pathname);
});

server.listen(PORT, () => {
  console.log(`[DINKA01] Sistema disponível em http://localhost:${PORT}`);
  console.log(`[DINKA01] Banco: ${path.join(ROOT, 'data', 'nexo.db')}`);
});
