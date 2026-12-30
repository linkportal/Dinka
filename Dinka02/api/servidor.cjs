// Dinka02 local: site + Admin + API num servidor Node sem dependências.
// Rodar: node api/servidor.cjs   (porta 3412; DATABASE_URL/ADMIN_TOKEN
// vêm do ambiente — nunca do código, nunca do chat)
// Sem DATABASE_URL o site abre em modo demonstração (dados de exemplo
// na tela, nada gravado, nada postado).
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { criarApiGenerica } = require('./generica.cjs');
const { objetos } = require('./objetos.cjs');
const { criarConfigurar, lojaSql } = require('./configurar.cjs');
const { sqlNeon } = require('./neon.cjs');
const orquestrador = require('./orquestrador.cjs');
const sincronizar = require('./sincronizar.cjs');
const catalogo = require('./catalogo.cjs');
const { criarInbox } = require('./inbox.cjs');
const { criarCalendario } = require('./calendario.cjs');
const { criarErp } = require('./erp.cjs');
const { criarGestao } = require('./gestao.cjs');
const { criarConta } = require('./conta.cjs');
const { criarMarketplaces } = require('./marketplaces.cjs');
const { criarAnunciosMarketplace } =
  require('./anuncios-marketplace.cjs');
const { criarRelatorio } = require('./relatorio.cjs');
const { criarGestaoLojas } = require('./gestao-lojas.cjs');
const { criarGestaoOutrasLojas } = require('./gestao-outras-lojas.cjs');
const { criarProdutosDia } = require('./produtos-dia.cjs');
const { criarTelasMotos } = require('./telas-motos.cjs');
const { criarDinka02, CONFIG } = require('./dinka02.cjs');
const { criarAcesso } = require('./acesso.cjs');
const { criarBackup } = require('./backup.cjs');
const { criarContencao } = require('./contencao.cjs');
const { criarInventarioLojas } = require('./inventario-lojas.cjs');

// Backup padrão Motos03 (framework api/backup.cjs): todas as tabelas
// de dados menos configurar/credenciais, restaurar por id sem apagar,
// diagnose de contagens, aviso de 7 dias e zip do código no GitHub.
// Acesso direto de desenvolvimento vale (passe traduzido por dentro);
// produção ligada exige token Admin de verdade.
function exigirAdminBackup(req, env) {
  if (!env.ADMIN_TOKEN)
    throw Object.assign(new Error(
      'ADMIN_TOKEN não configurado no servidor; backup desligado'),
      { status: 503 });
  const cab = req.headers.get('x-admin-token') ||
    (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!cab || cab !== env.ADMIN_TOKEN)
    throw Object.assign(new Error(
      'Backup exige Admin: em desenvolvimento a tela abre sozinha com ' +
      'acesso direto; em produção, cole o token do Admin (letra A).'),
      { status: 401 });
}
async function auditarBackup(env, acao, detalhe) {
  await sqlNeon(env, 'insert into auditoria (acao, detalhe) values ($1,$2)',
    [acao, detalhe || '']);
}

const pagina = fs.readFileSync(
  path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const config = Object.assign({}, CONFIG, { paginas: { index: pagina, admin: pagina } });

function montarManipulador() {
  const configurar = criarConfigurar({ loja: lojaSql(sqlNeon), workerNome: config.servico });
  const acesso = criarAcesso({ loja: lojaSql(sqlNeon), configurar });
  const api = criarApiGenerica(Object.assign({}, config, { objetos }));
  const dinka02 = criarDinka02({ sqlNeon, orquestrador, sincronizar, catalogo });
  const inbox = criarInbox({ sql: sqlNeon });
  const calendario = criarCalendario({ sql: sqlNeon });
  const erp = criarErp({ sql: sqlNeon });
  const gestao = criarGestao({ sql: sqlNeon });
  const conta = criarConta({ sql: sqlNeon, acesso });
  const marketplaces = criarMarketplaces({ sql: sqlNeon });
  const anunciosMarketplace = criarAnunciosMarketplace(
    { sql: sqlNeon, estadoCanais: (env) => marketplaces.estado(env) });
  const relatorio = criarRelatorio({ sql: sqlNeon });
  const gestaoLojas = criarGestaoLojas({ sql: sqlNeon });
  const gestaoOutras = criarGestaoOutrasLojas({ sql: sqlNeon,
    produtosVerificadosCasa: sincronizar.PRODUTOS_LOGZZ_VERIFICADOS });
  const produtosDia = criarProdutosDia({ sql: sqlNeon });
  const telasMotos = criarTelasMotos({ sql: sqlNeon });
  const contencao = criarContencao({ sql: sqlNeon });
  const inventarioLojas = criarInventarioLojas({ sql: sqlNeon });
  const backup = criarBackup({ sql: sqlNeon, servico: config.servico,
    versao: config.versao, caminhoBase: '/api/dinka02/backup',
    exigirAdmin: exigirAdminBackup, auditar: auditarBackup,
    codigo: { repo: 'linkportal/Dinka', branch: 'main' } });
  return async function tratar(reqOriginal, env) {
    // Passe de desenvolvimento vira Admin por dentro nos módulos
    // token-only; rotas sensíveis nunca são traduzidas (acesso.cjs).
    const req = await acesso.traduzirDesenvolvimento(reqOriginal, env,
      ['/api/configurar', '/api/modo', '/api/acesso-direto', '/api/dados',
       '/api/objeto', '/api/dinka02/redefinir-senha',
       '/api/dinka02/usuarios', '/api/dinka02/trocar-senha']);
    const caminho = new URL(req.url).pathname;
    if (caminho === '/api/modo' || caminho === '/api/acesso-direto') {
      const rModo = await acesso.tratar(req, env, {
        autenticadoReal: async (r2, env2) => {
          const u = await conta.usuarioDaSessao(r2, env2).catch(() => null);
          return Boolean(u && u.perfil === 'admin');
        } });
      if (rModo) return rModo;
    }
    let r = await configurar.tratar(req, env);
    if (r) return r;
    r = await calendario.tratar(req, env);
    if (r) return r;
    r = await erp.tratar(req, env);
    if (r) return r;
    r = await contencao.tratar(req, env); if (r) return r;
    r = await inventarioLojas.tratar(req, env); if (r) return r;
    r = await backup.tratar(req, env);
    if (r) return r;
    r = await gestao.tratar(req, env);
    if (r) return r;
    r = await conta.tratar(req, env);
    if (r) return r;
    r = await marketplaces.tratar(req, env);
    if (r) return r;
    r = await anunciosMarketplace.tratar(req, env);
    if (r) return r;
    r = await relatorio.tratar(req, env);
    if (r) return r;
    r = await gestaoLojas.tratar(req, env);
    if (r) return r;
    r = await gestaoOutras.tratar(req, env);
    if (r) return r;
    r = await produtosDia.tratar(req, env);
    if (r) return r;
    r = await telasMotos.tratar(req, env);
    if (r) return r;
    r = await dinka02.tratar(req, env);
    if (r) return r;
    r = await inbox.tratar(req, env);
    if (r) return r;
    if (caminho.startsWith('/api/')) return api.tratar(req, env);
    return new Response(pagina, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  };
}

function criarServidor(porta) {
  const tratar = montarManipulador();
  return http.createServer(async (req, res) => {
    const partes = [];
    for await (const p of req) partes.push(p);
    const pedido = new Request('http://localhost:' + (porta || 3412) + req.url, {
      method: req.method, headers: req.headers,
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(partes),
    });
    const resposta = await tratar(pedido, process.env);
    res.writeHead(resposta.status, Object.fromEntries(resposta.headers.entries()));
    res.end(Buffer.from(await resposta.arrayBuffer()));
  });
}

if (require.main === module) {
  const porta = process.env.PORT || 3412;
  criarServidor(porta).listen(porta, () =>
    console.log('Dinka02 ' + config.versao + ' em http://localhost:' + porta +
      ' — Admin em /admin' +
      (process.env.DATABASE_URL ? ' (banco Neon)' : ' (demonstração, sem banco)')));
}
module.exports = { criarServidor, montarManipulador, config };
