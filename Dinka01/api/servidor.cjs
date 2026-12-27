// Dinka01 local (porta 3123) — mesmo site/API da nuvem, banco Neon
// compartilhado. DATABASE_URL/ADMIN_TOKEN vêm do ambiente, nunca do
// código. O servidor SQLite original continua em server/ (legado,
// dados locais antigos); este é o caminho padrão local+nuvem.
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { sqlNeon } = require('./neon.cjs');
const { criarConfigurar, lojaSql } = require('./configurar.cjs');
const { criarDinka01, CONFIG } = require('./dinka01.cjs');
const { criarAcesso } = require('./acesso.cjs');
const { criarBackup } = require('./backup.cjs');
const { montarZip } = require('./zip.cjs');

const RAIZ = path.join(__dirname, '..');
const seed = require(path.join(RAIZ, 'shared', 'seed.js'));
const TIPOS = { '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon' };

function montarManipulador() {
  const configurar = criarConfigurar({
    loja: lojaSql(sqlNeon), workerNome: CONFIG.servico });
  const acesso = criarAcesso({ loja: lojaSql(sqlNeon), configurar });
  const fonteCodigo = {};
  const andar = (dir, base) => {
    for (const nome of fs.readdirSync(dir)) {
      if (['node_modules', '.git', 'data', 'backups'].includes(nome)) continue;
      if (nome === '.env' || nome.endsWith('.zip') || nome.endsWith('.db')) continue;
      const cheio = path.join(dir, nome);
      const rel = base ? base + '/' + nome : nome;
      if (rel === 'worker.js') continue; // gerado
      if (fs.statSync(cheio).isDirectory()) andar(cheio, rel);
      else fonteCodigo[rel] = fs.readFileSync(cheio, 'utf8');
    }
  };
  andar(RAIZ, '');
  const api = criarDinka01({ sqlNeon, seed, acesso,
    criarBackup, montarZip, fonteCodigo });
  return async function tratar(req, env) {
    const caminho = new URL(req.url).pathname;
    let r = await configurar.tratar(req, env);
    if (r) return r;
    r = await api.tratar(req, env);
    if (r) return r;
    // Páginas: / e /index.html exigem sessão; /login.html some logado.
    if (caminho === '/' || caminho === '/index.html' ||
        caminho === '/login.html') {
      const usuario = await api.usuarioDaSessao(req, env).catch(() => null);
      if (caminho !== '/login.html' && !usuario)
        return new Response(null, { status: 302,
          headers: { Location: '/login.html', 'Cache-Control': 'no-store' } });
      if (caminho === '/login.html' && usuario)
        return new Response(null, { status: 302,
          headers: { Location: '/', 'Cache-Control': 'no-store' } });
    }
    const rel = caminho === '/' ? 'index.html' : caminho.replace(/^\/+/, '');
    if (/^(data|server|api|db|test|ferramentas)(\/|$)/.test(rel) ||
        rel === 'worker.js' || rel === 'ecosystem.config.js')
      return new Response('Acesso negado', { status: 403 });
    const completo = path.resolve(RAIZ, rel);
    if (!completo.startsWith(RAIZ + path.sep) || !fs.existsSync(completo) ||
        fs.statSync(completo).isDirectory())
      return new Response('Arquivo não encontrado: ' + rel, { status: 404 });
    return new Response(fs.readFileSync(completo), {
      headers: { 'Content-Type':
        TIPOS[path.extname(completo).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-cache' } });
  };
}

function criarServidor(porta) {
  const tratar = montarManipulador();
  return http.createServer(async (req, res) => {
    const partes = [];
    for await (const p of req) partes.push(p);
    const pedido = new Request('http://localhost:' + (porta || 3123) + req.url, {
      method: req.method, headers: req.headers,
      body: ['GET', 'HEAD'].includes(req.method)
        ? undefined : Buffer.concat(partes) });
    const resposta = await tratar(pedido, process.env);
    res.writeHead(resposta.status, Object.fromEntries(resposta.headers.entries()));
    res.end(Buffer.from(await resposta.arrayBuffer()));
  });
}

if (require.main === module) {
  const porta = Number(process.env.PORT) || 3123;
  criarServidor(porta).listen(porta, () =>
    console.log('Dinka01 ' + CONFIG.versao + ' em http://localhost:' + porta +
      (process.env.DATABASE_URL ? ' (banco Neon)' :
        ' (SEM DATABASE_URL: defina no ambiente para conectar no Neon)')));
}
module.exports = { criarServidor, montarManipulador, CONFIG };
