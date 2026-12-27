#!/usr/bin/env node
// Gera worker.js (arquivo único p/ Cloudflare Worker "dinka01"):
// site fiel ao Dinka01 local (index/login/css/js/shared) + API Neon +
// Configurar A–F. Secrets DATABASE_URL/ADMIN_TOKEN nunca no código.
'use strict';
const fs = require('fs');
const path = require('path');
const raiz = path.join(__dirname, '..');
const { CONFIG } = require(path.join(raiz, 'api', 'dinka01.cjs'));

function embutir(arquivo, nome, retorno) {
  const codigo = fs.readFileSync(path.join(raiz, 'api', arquivo), 'utf8')
    .replace(/if \(typeof module !== 'undefined'[\s\S]*$/, '');
  return 'const ' + nome + ' = (() => {\n' + codigo +
    '\nreturn ' + retorno + ';\n})();\n';
}
const ESTATICOS = ['index.html', 'login.html', 'css/style.css',
  'shared/seed.js', 'js/config.js', 'js/store.js', 'js/ui.js',
  'js/views/dashboard.js', 'js/views/products.js', 'js/views/categories.js',
  'js/views/contacts.js', 'js/views/inbox.js', 'js/views/sales.js',
  'js/views/purchases.js', 'js/views/channels.js',
  'js/views/marketplaces.js', 'js/views/imports.js', 'js/views/finance.js',
  'js/views/ai.js', 'js/views/settings.js', 'js/views/audit.js',
  'js/views/configurar.js', 'js/app.js', 'js/login.js', 'js/olhinho.js'];
const arquivos = {};
for (const rel of ESTATICOS)
  arquivos[rel] = fs.readFileSync(path.join(raiz, rel), 'utf8');
// Fonte completa p/ o backup do código (.zip) na nuvem: sem .env,
// sem dados/backups, sem o worker.js gerado.
const fonteCodigo = {};
(function andar(dir, base) {
  for (const nome of fs.readdirSync(dir)) {
    if (['node_modules', '.git', 'data', 'backups'].includes(nome)) continue;
    if (nome === '.env' || nome.endsWith('.zip') || nome.endsWith('.db')) continue;
    const cheio = path.join(dir, nome);
    const rel = base ? base + '/' + nome : nome;
    if (rel === 'worker.js') continue;
    if (fs.statSync(cheio).isDirectory()) andar(cheio, rel);
    else fonteCodigo[rel] = fs.readFileSync(cheio, 'utf8');
  }
})(raiz, '');
const seedCodigo = fs.readFileSync(path.join(raiz, 'shared', 'seed.js'), 'utf8');

const worker =
  '// dinka01 Worker ' + CONFIG.versao +
  ' — gerado por ferramentas/gerar-worker.cjs. Não edite aqui.\n' +
  embutir('neon.cjs', '__neon', '{ sqlNeon }') +
  embutir('configurar.cjs', '__configurar', '{ criarConfigurar, lojaSql }') +
  embutir('acesso.cjs', '__acessoMod', '{ criarAcesso }') +
  embutir('backup.cjs', '__backup', '{ criarBackup, BACKUP_EXCLUIR }') +
  embutir('zip.cjs', '__zip', '{ montarZip }') +
  embutir('dinka01.cjs', '__dinka01', '{ criarDinka01, CONFIG }') +
  'const __seed = (() => { const module = { exports: {} }; ' +
  'const window = {}; ' + seedCodigo +
  '\nreturn module.exports && Object.keys(module.exports).length ' +
  '? module.exports : window.App.seed; })();\n' +
  'const __arquivos = ' + JSON.stringify(arquivos) + ';\n' +
  'const __cfg = __configurar.criarConfigurar({ loja: __configurar.lojaSql(__neon.sqlNeon), workerNome: __dinka01.CONFIG.servico });\n' +
  'const __acesso = __acessoMod.criarAcesso({ loja: __configurar.lojaSql(__neon.sqlNeon), configurar: __cfg });\n' +
  'const __fonte = ' + JSON.stringify(fonteCodigo) + ';\n' +
  'const __api = __dinka01.criarDinka01({ sqlNeon: __neon.sqlNeon, seed: __seed, acesso: __acesso, criarBackup: __backup.criarBackup, montarZip: __zip.montarZip, fonteCodigo: __fonte });\n' +
  'const __tipos = { html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8" };\n' +
  'export default { async fetch(req, env) {\n' +
  '  const caminho = new URL(req.url).pathname;\n' +
  '  let r = await __cfg.tratar(req, env); if (r) return r;\n' +
  '  r = await __api.tratar(req, env); if (r) return r;\n' +
  '  if (caminho.startsWith("/api/")) return new Response(JSON.stringify({ error: "Rota não encontrada: " + caminho }), { status: 404, headers: { "Content-Type": "application/json; charset=utf-8" } });\n' +
  '  if (caminho === "/" || caminho === "/index.html" || caminho === "/login.html") {\n' +
  '    const usuario = await __api.usuarioDaSessao(req, env).catch(() => null);\n' +
  '    if (caminho !== "/login.html" && !usuario) return new Response(null, { status: 302, headers: { Location: "/login.html", "Cache-Control": "no-store" } });\n' +
  '    if (caminho === "/login.html" && usuario) return new Response(null, { status: 302, headers: { Location: "/", "Cache-Control": "no-store" } });\n' +
  '  }\n' +
  '  const rel = caminho === "/" ? "index.html" : caminho.replace(/^\\/+/, "");\n' +
  '  const conteudo = __arquivos[rel];\n' +
  '  if (conteudo === undefined) return new Response("Arquivo não encontrado: " + rel, { status: 404 });\n' +
  '  const ext = rel.split(".").pop();\n' +
  '  return new Response(conteudo, { headers: { "Content-Type": __tipos[ext] || "application/octet-stream", "Cache-Control": "no-cache" } });\n' +
  '} };\n';

fs.writeFileSync(path.join(raiz, 'worker.js'), worker);
console.log('worker.js gerado (' + worker.length + ' bytes), versão ' +
  CONFIG.versao + ', ' + ESTATICOS.length + ' arquivos do site');
