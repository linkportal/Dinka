#!/usr/bin/env node
// Gera worker.js (arquivo único p/ Cloudflare) embutindo framework +
// orquestrador + rotas Dinka02 + página. Publicar é passo separado
// (ver PUBLICACAO.md): só com banco Neon Dinka02 criado e configurar
// A–F preenchida; secrets DATABASE_URL/ADMIN_TOKEN nunca no código.
'use strict';
const fs = require('fs');
const path = require('path');
const raiz = path.join(__dirname, '..');
const { CONFIG } = require(path.join(raiz, 'api', 'dinka02.cjs'));

function embutir(arquivo, nome, retorno) {
  const codigo = fs.readFileSync(path.join(raiz, 'api', arquivo), 'utf8')
    .replace(/if \(typeof module !== 'undefined'[\s\S]*$/, '');
  return 'const ' + nome + ' = (() => {\n' + codigo +
    '\nreturn ' + retorno + ';\n})();\n';
}

const pagina = fs.readFileSync(path.join(raiz, 'public', 'index.html'), 'utf8');
const worker =
  '// dinka02 Worker ' + CONFIG.versao + ' — gerado por ferramentas/gerar-worker.cjs. Não edite aqui.\n' +
  embutir('neon.cjs', '__neon', '{ sqlNeon }') +
  embutir('configurar.cjs', '__configurar', '{ criarConfigurar, lojaSql }') +
  embutir('acesso.cjs', '__acessoMod', '{ criarAcesso }') +
  embutir('nucleo.cjs', '__nucleo', '{ criarApi }') +
  embutir('generica.cjs', '__generica', '{ criarApiGenerica }') +
  embutir('objetos.cjs', '__objetos', '{ objetos }') +
  embutir('orquestrador.cjs', '__orq',
    '{ REGRAS_CANAL, ESTADOS_PUBLICACAO, TRANSICOES, podeTransitar, transitar, adaptar, validarContencao, montarFila }') +
  embutir('sincronizar.cjs', '__sinc', '{ mapearProdutoMotos, PRODUTOS_LOGZZ_VERIFICADOS }') +
  embutir('catalogo.cjs', '__catalogo', '{ FONTES, SQL_CATEGORIAS, sincronizarCatalogo }') +
  embutir('inbox.cjs', '__inbox', '{ criarInbox }') +
  embutir('calendario.cjs', '__calendario', '{ criarCalendario }') +
  embutir('erp.cjs', '__erp', '{ criarErp }') +
  embutir('gestao.cjs', '__gestao', '{ criarGestao }') +
  embutir('backup.cjs', '__backup', '{ criarBackup }') +
  embutir('contencao.cjs', '__contencao', '{ criarContencao }') +
  embutir('inventario-lojas.cjs', '__inventarioLojas', '{ criarInventarioLojas }') +
  embutir('conta.cjs', '__conta', '{ criarConta }') +
  embutir('marketplaces.cjs', '__marketplaces', '{ criarMarketplaces }') +
  embutir('anuncios-marketplace.cjs', '__anunciosMkt', '{ criarAnunciosMarketplace }') +
  embutir('relatorio.cjs', '__relatorio', '{ criarRelatorio }') +
  embutir('gestao-lojas.cjs', '__gestaoLojas', '{ criarGestaoLojas }') +
  embutir('gestao-outras-lojas.cjs', '__gestaoOutras', '{ criarGestaoOutrasLojas }') +
  embutir('produtos-dia.cjs', '__produtosDia', '{ criarProdutosDia }') +
  embutir('telas-motos.cjs', '__telasMotos', '{ criarTelasMotos }') +
  embutir('dinka02.cjs', '__dinka02', '{ criarDinka02, CONFIG }') +
  'const __config = ' + JSON.stringify(CONFIG) + ';\n' +
  'const __pagina = ' + JSON.stringify(pagina) + ';\n' +
  'const __api = __generica.criarApiGenerica(Object.assign({}, __config, { objetos: __objetos.objetos }), { criarApi: __nucleo.criarApi, criarConfigurar: __configurar.criarConfigurar, lojaSql: __configurar.lojaSql, sqlNeon: __neon.sqlNeon, criarAcesso: __acessoMod.criarAcesso });\n' +
  'const __cfg = __configurar.criarConfigurar({ loja: __configurar.lojaSql(__neon.sqlNeon), workerNome: __config.servico });\n' +
  'const __acesso = __acessoMod.criarAcesso({ loja: __configurar.lojaSql(__neon.sqlNeon), configurar: __cfg });\n' +
  'const __d02 = __dinka02.criarDinka02({ sqlNeon: __neon.sqlNeon, orquestrador: __orq, sincronizar: __sinc, catalogo: __catalogo });\n' +
  'const __inboxApi = __inbox.criarInbox({ sql: __neon.sqlNeon });\n' +
  'const __calApi = __calendario.criarCalendario({ sql: __neon.sqlNeon });\n' +
  'const __erpApi = __erp.criarErp({ sql: __neon.sqlNeon });\n' +
  'const __gestaoApi = __gestao.criarGestao({ sql: __neon.sqlNeon });\n' +
  'const __backupApi = __backup.criarBackup({ sql: __neon.sqlNeon, servico: __config.servico, versao: __config.versao, caminhoBase: "/api/dinka02/backup", exigirAdmin: (req, env) => { if (!env.ADMIN_TOKEN) throw Object.assign(new Error("ADMIN_TOKEN não configurado no servidor; backup desligado"), { status: 503 }); const cab = req.headers.get("x-admin-token") || (req.headers.get("authorization") || "").replace(/^Bearer\\s+/i, ""); if (!cab || cab !== env.ADMIN_TOKEN) throw Object.assign(new Error("Backup exige Admin: em desenvolvimento a tela abre sozinha com acesso direto; em produção, cole o token do Admin (letra A)."), { status: 401 }); }, auditar: async (env, acao, detalhe) => { await __neon.sqlNeon(env, "insert into auditoria (acao, detalhe) values ($1,$2)", [acao, detalhe || ""]); }, codigo: { repo: "linkportal/Dinka", branch: "main" } });\n' +
  'const __contencaoApi = __contencao.criarContencao({ sql: __neon.sqlNeon });\n' +
  'const __inventarioLojasApi = __inventarioLojas.criarInventarioLojas({ sql: __neon.sqlNeon });\n' +
  'const __contaApi = __conta.criarConta({ sql: __neon.sqlNeon, acesso: __acesso });\n' +
  'const __mktApi = __marketplaces.criarMarketplaces({ sql: __neon.sqlNeon });\n' +
  'const __anunciosMktApi = __anunciosMkt.criarAnunciosMarketplace({ sql: __neon.sqlNeon, estadoCanais: (env) => __mktApi.estado(env) });\n' +
  'const __relApi = __relatorio.criarRelatorio({ sql: __neon.sqlNeon });\n' +
  'const __gestaoLojasApi = __gestaoLojas.criarGestaoLojas({ sql: __neon.sqlNeon });\n' +
  'const __gestaoOutrasApi = __gestaoOutras.criarGestaoOutrasLojas({ sql: __neon.sqlNeon, produtosVerificadosCasa: __sinc.PRODUTOS_LOGZZ_VERIFICADOS });\n' +
  'const __produtosDiaApi = __produtosDia.criarProdutosDia({ sql: __neon.sqlNeon });\n' +
  'const __telasMotosApi = __telasMotos.criarTelasMotos({ sql: __neon.sqlNeon });\n' +
  'export default { async fetch(reqOriginal, env) {\n' +
  '  const req = await __acesso.traduzirDesenvolvimento(reqOriginal, env, ["/api/configurar", "/api/modo", "/api/acesso-direto", "/api/dados", "/api/objeto", "/api/dinka02/redefinir-senha", "/api/dinka02/usuarios", "/api/dinka02/trocar-senha"]);\n' +
  '  const caminho = new URL(req.url).pathname;\n' +
  '  if (caminho === "/api/modo" || caminho === "/api/acesso-direto") { const rModo = await __acesso.tratar(req, env, { autenticadoReal: async (r2, env2) => { const u = await __contaApi.usuarioDaSessao(r2, env2).catch(() => null); return Boolean(u && u.perfil === "admin"); } }); if (rModo) return rModo; }\n' +
  '  let r = await __cfg.tratar(req, env); if (r) return r;\n' +
  '  r = await __calApi.tratar(req, env); if (r) return r;\n' +
  '  r = await __erpApi.tratar(req, env); if (r) return r;\n' +
  '  r = await __contencaoApi.tratar(req, env); if (r) return r;\n' +
  '  r = await __inventarioLojasApi.tratar(req, env); if (r) return r;\n' +
  '  r = await __backupApi.tratar(req, env); if (r) return r;\n' +
  '  r = await __gestaoApi.tratar(req, env); if (r) return r;\n' +
  '  r = await __contaApi.tratar(req, env); if (r) return r;\n' +
  '  r = await __mktApi.tratar(req, env); if (r) return r;\n' +
  '  r = await __anunciosMktApi.tratar(req, env); if (r) return r;\n' +
  '  r = await __relApi.tratar(req, env); if (r) return r;\n' +
  '  r = await __gestaoLojasApi.tratar(req, env); if (r) return r;\n' +
  '  r = await __gestaoOutrasApi.tratar(req, env); if (r) return r;\n' +
  '  r = await __produtosDiaApi.tratar(req, env); if (r) return r;\n' +
  '  r = await __telasMotosApi.tratar(req, env); if (r) return r;\n' +
  '  r = await __d02.tratar(req, env); if (r) return r;\n' +
  '  r = await __inboxApi.tratar(req, env); if (r) return r;\n' +
  "  if (caminho.startsWith('/api/')) return __api.tratar(req, env);\n" +
  "  return new Response(__pagina, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });\n" +
  '} };\n';

if (worker.includes('module.exports'))
  throw new Error('worker gerado com module.exports (export sem guarda typeof module)');
fs.writeFileSync(path.join(raiz, 'worker.js'), worker);
console.log('worker.js gerado (' + worker.length + ' bytes), versão ' + CONFIG.versao);
