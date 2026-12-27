#!/usr/bin/env node
// Publica o Worker "dinka02" (site+API, sem "-api") preservando os
// bindings API_MOTOS03/API_KAIROSS01/API_INVISTATOP01 (fetch entre
// workers.dev da mesma conta dá 404) e os secrets A/B lidos por dentro da
// Configurar do projeto Neon dinka02. Nenhum valor é impresso.
// Uso: node ferramentas/gerar-worker.cjs && node ferramentas/publicar.cjs
//      [--sincronizar]   (sincroniza o catálogo de todas as lojas e
//                         confere os 8 imóveis exemplos do InvistaTop01)
//      [--desligar-api]  (desliga a rota workers.dev do dinka02-api
//                         só depois da verificação verde)
//      [--desligar-invistatop01-api]
//                        (idem p/ o invistatop01-api, só se nenhum
//                         Worker depender dele por service binding e
//                         o catálogo já ler o invistatop01 sem "-api")
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { descriptografar } = require('../api/configurar.cjs');
const { sqlNeon } = require('../api/neon.cjs');
const { CONFIG } = require('../api/dinka02.cjs');

const RAIZ = path.join(__dirname, '..');
const NEON_AJUDANTE = path.join(RAIZ, '..', 'framework-renato',
  'ferramentas', 'neon-conector.py');

function neonApi(metodo, caminho) {
  const r = spawnSync('python3', [NEON_AJUDANTE], {
    input: JSON.stringify({ metodo, caminho }),
    encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
  let saida = null;
  try { saida = JSON.parse(r.stdout); } catch { /* abaixo */ }
  if (!saida || saida.status >= 400)
    throw new Error('Neon HTTP ' + (saida && saida.status));
  return saida.dados;
}
async function uriDinka02() {
  const lista = neonApi('GET', '/projects?limit=100');
  const projeto = (lista.projects || []).find((p) => p.name === 'dinka02');
  if (!projeto) throw new Error('projeto Neon dinka02 não encontrado');
  const branches = neonApi('GET',
    '/projects/' + projeto.id + '/branches').branches || [];
  const branch = branches.find((b) => b.primary) || branches[0];
  const bancos = neonApi('GET', '/projects/' + projeto.id +
    '/branches/' + branch.id + '/databases').databases || [];
  const banco = bancos.find((b) => b.name === 'dinka02') || bancos[0];
  const q = '?branch_id=' + encodeURIComponent(branch.id) +
    '&database_name=' + encodeURIComponent(banco.name) +
    '&role_name=' + encodeURIComponent(banco.owner_name || 'neondb_owner');
  const d = neonApi('GET', '/projects/' + projeto.id + '/connection_uri' + q);
  if (!d.uri) throw new Error('Neon não devolveu connection string');
  return d.uri;
}
async function lerConfigurar(uri) {
  const rows = await sqlNeon({ DATABASE_URL: uri },
    'select chave, valor from configurar', []);
  const mapa = {};
  for (const r of rows)
    if (r.valor) mapa[r.chave] =
      await descriptografar({ DATABASE_URL: uri }, r.valor);
  return mapa;
}
async function cf(conta, token, metodo, caminho, corpo, form) {
  const r = await fetch('https://api.cloudflare.com/client/v4/accounts/' +
    conta + caminho, {
      method: metodo,
      headers: Object.assign({ Authorization: 'Bearer ' + token },
        form ? {} : { 'Content-Type': 'application/json' }),
      body: form || (corpo === undefined ? undefined : JSON.stringify(corpo)),
    });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.success === false)
    throw new Error('Cloudflare ' + metodo + ' ' + caminho + ': ' +
      ((d.errors && d.errors[0] && d.errors[0].message) || ('HTTP ' + r.status)));
  return d;
}

async function principal() {
  const desligarApi = process.argv.includes('--desligar-api');
  const sincronizar = process.argv.includes('--sincronizar');
  const desligarInvistaApi =
    process.argv.includes('--desligar-invistatop01-api');
  const uri = await uriDinka02();
  const cfg = await lerConfigurar(uri);
  for (const nome of ['ADMIN_TOKEN', 'DATABASE_URL',
      'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'])
    if (!cfg[nome]) throw new Error('configurar sem ' + nome);
  const conta = cfg.CLOUDFLARE_ACCOUNT_ID;
  const token = cfg.CLOUDFLARE_API_TOKEN;
  const codigo = fs.readFileSync(path.join(RAIZ, 'worker.js'), 'utf8');

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify({
    main_module: 'worker.js', compatibility_date: '2025-01-01',
    bindings: [
      { type: 'service', name: 'API_MOTOS03', service: 'motos03-api' },
      { type: 'service', name: 'API_KAIROSS01', service: 'kaiross01' },
      { type: 'service', name: 'API_INVISTATOP01', service: 'invistatop01' }],
    keep_bindings: ['secret_text', 'service'] })],
    { type: 'application/json' }));
  form.append('worker.js', new Blob([codigo],
    { type: 'application/javascript+module' }), 'worker.js');
  await cf(conta, token, 'PUT', '/workers/scripts/dinka02', undefined, form);
  for (const nome of ['DATABASE_URL', 'ADMIN_TOKEN'])
    await cf(conta, token, 'PUT', '/workers/scripts/dinka02/secrets',
      { name: nome, text: cfg[nome], type: 'secret_text' });
  await cf(conta, token, 'POST', '/workers/scripts/dinka02/subdomain',
    { enabled: true });
  const sub = await cf(conta, token, 'GET', '/workers/subdomain');
  const url = 'https://dinka02.' + sub.result.subdomain + '.workers.dev';
  console.log('Worker publicado: ' + url);

  // Verificação ao vivo (token só em memória; registros de teste apagados).
  const esperar = async (fn) => {
    let ultimo;
    for (let i = 0; i < 15; i++) {
      try { return await fn(); } catch (e) {
        ultimo = e; await new Promise((res) => setTimeout(res, 3000));
      }
    }
    throw ultimo;
  };
  const health = await esperar(async () => {
    const r = await fetch(url + '/api/health');
    const d = await r.json();
    if (!r.ok || d.database !== 'neon conectado' || d.versao !== CONFIG.versao)
      throw new Error('health ainda não verde: ' + JSON.stringify(d));
    return d;
  });
  console.log('health ao vivo: ' + JSON.stringify(health));
  const cab = { 'Content-Type': 'application/json',
    'X-Admin-Token': cfg.ADMIN_TOKEN };
  const chamar = async (metodo, caminho, corpo) => {
    const r = await fetch(url + caminho, { method: metodo, headers: cab,
      body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    const d = await r.json().catch(() => ({}));
    return { status: r.status, dados: d };
  };
  let r = await chamar('GET', '/api/dinka02/financeiro');
  console.log('financeiro ao vivo: HTTP ' + r.status +
    ' transacoes=' + ((r.dados.transacoes || []).length) +
    ' saldo=' + (r.dados.resumo && r.dados.resumo.saldo));
  const marcador = 'TESTE-GESTAO-' + Date.now();
  r = await chamar('POST', '/api/dinka02/financeiro',
    { descricao: marcador, tipo: 'receita', valor: 1,
      categoria: 'Outros', conta: 'Pix', situacao: 'pendente' });
  const idTransacao = r.dados.transacao && r.dados.transacao.id;
  console.log('criar transação teste: HTTP ' + r.status);
  r = await chamar('POST', '/api/dinka02/importacoes',
    { identificador: marcador, fornecedor: 'Teste', valor_carga: 10,
      impostos: 2, estado: 'em_transito' });
  const idImportacao = r.dados.importacao && r.dados.importacao.id;
  console.log('criar importação teste: HTTP ' + r.status);
  r = await chamar('POST', '/api/dinka02/assistente',
    { pergunta: 'como está o financeiro?' });
  console.log('assistente ao vivo: HTTP ' + r.status + ' — ' +
    String(r.dados.resposta || '').slice(0, 120));
  r = await chamar('GET', '/api/dinka02/backup');
  console.log('backup ao vivo: HTTP ' + r.status + ' contagens=' +
    JSON.stringify(r.dados.contagens));
  if (idTransacao)
    console.log('apagar transação teste: HTTP ' +
      (await chamar('DELETE', '/api/dinka02/financeiro/' + idTransacao)).status);
  if (idImportacao)
    console.log('apagar importação teste: HTTP ' +
      (await chamar('DELETE', '/api/dinka02/importacoes/' + idImportacao)).status);
  r = await chamar('GET', '/api/dinka02/auditoria?limite=5');
  console.log('auditoria ao vivo: HTTP ' + r.status + ' entradas=' +
    ((r.dados.entradas || []).length) + ' recentes=' +
    (r.dados.entradas || []).map((e) => e.acao).join(','));
  const pagina = await (await fetch(url + '/')).text();
  console.log('página contém telas novas: ' +
    ['Financeiro', 'Importações', 'Assistente IA', 'Auditoria']
      .map((t) => t + '=' + pagina.includes(t)).join(' · '));
  const semToken = await fetch(url + '/api/dinka02/financeiro');
  console.log('financeiro sem token (esperado 401): HTTP ' + semToken.status);

  if (sincronizar || desligarInvistaApi) {
    // Catálogo lê o InvistaTop01 sem "-api" (api/catalogo.cjs) e a
    // base do Logzz02 também sem "-api"; sincroniza e confere que
    // os 8 imóveis exemplos entraram no Dinka02.
    r = await chamar('POST', '/api/dinka02/sincronizar', {});
    const fontes = (r.dados && r.dados.fontes) || {};
    console.log('sincronizar catálogo: HTTP ' + r.status + ' ' +
      Object.keys(fontes).map((f) => f + '=' + fontes[f].produtos +
        ' produtos/' + fontes[f].categorias + ' categorias').join(' · ') +
      ' totais=' + JSON.stringify(r.dados.totais) +
      ' erros=' + JSON.stringify(r.dados.erros || r.dados.erro || []));
    if (r.status !== 200 || !fontes.invistatop01 ||
        fontes.invistatop01.produtos !== 8)
      throw new Error('sincronização não trouxe os 8 imóveis exemplos');
    const produtos = await (await fetch(
      url + '/api/dados/produtos?limite=5000')).json();
    const imoveis = produtos.filter((x) => x.fonte === 'invistatop01');
    console.log('imóveis exemplos no Dinka02: ' + imoveis.length +
      ' (' + imoveis.filter((x) => x.ativo).length + ' ativos) — ' +
      imoveis.map((x) => x.nome).join(' | '));
    if (imoveis.length !== 8)
      throw new Error('Dinka02 sem os 8 imóveis exemplos após sincronizar');
    const invHealth = await (await fetch(
      'https://invistatop01.' + sub.result.subdomain +
      '.workers.dev/api/health')).json();
    console.log('invistatop01 health: ' + JSON.stringify(invHealth));
    if (!invHealth.ok || invHealth.database !== 'neon conectado')
      throw new Error('invistatop01 health não verde');
  }

  if (desligarInvistaApi) {
    // Sem nada depender: nenhum Worker pode ter service binding para
    // invistatop01-api (o Dinka02 já lê invistatop01 sem "-api").
    const scripts = (await cf(conta, token, 'GET', '/workers/scripts'))
      .result || [];
    const dependentes = [];
    for (const s of scripts) {
      if (s.id === 'invistatop01-api') continue;
      const cfgScript = await cf(conta, token, 'GET',
        '/workers/scripts/' + s.id + '/settings').catch(() => null);
      const bindings = (cfgScript && cfgScript.result &&
        cfgScript.result.bindings) || [];
      if (bindings.some((b) => b.service === 'invistatop01-api'))
        dependentes.push(s.id);
    }
    console.log('Workers com binding p/ invistatop01-api: ' +
      (dependentes.join(',') || 'nenhum') +
      ' (conferidos ' + scripts.length + ' scripts)');
    if (dependentes.length)
      throw new Error('invistatop01-api ainda tem dependentes: ' +
        dependentes.join(','));
    // Só a rota workers.dev; script e secrets ficam guardados
    // (reversível), igual ao dinka02-api. Nada é apagado.
    await cf(conta, token, 'POST',
      '/workers/scripts/invistatop01-api/subdomain', { enabled: false });
    console.log('rota invistatop01-api desligada (script preservado)');
  }
  if (desligarApi) {
    // Só a rota workers.dev do antigo dinka02-api; script e secrets
    // ficam guardados (reversível), nada é apagado.
    await cf(conta, token, 'POST', '/workers/scripts/dinka02-api/subdomain',
      { enabled: false });
    console.log('rota dinka02-api desligada (script preservado)');
  }
  console.log(JSON.stringify({ url, versao: health.versao }));
}
principal().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
