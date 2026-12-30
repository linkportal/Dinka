#!/usr/bin/env node
// Publica o Worker "dinka02" (site+API, sem "-api") preservando os
// bindings API_MOTOS03/API_KAIROSS01/API_LOGZZ02/API_INVISTATOP01 e
// API_CASAPRATICA01 quando o Worker casapratica01 já existir na
// conta (fetch entre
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
async function uriProjeto(nomeProjeto, nomeBanco) {
  const lista = neonApi('GET', '/projects?limit=100');
  const projeto = (lista.projects || []).find((p) => p.name === nomeProjeto);
  if (!projeto) throw new Error('projeto Neon ' + nomeProjeto + ' não encontrado');
  const branches = neonApi('GET',
    '/projects/' + projeto.id + '/branches').branches || [];
  const branch = branches.find((b) => b.primary) || branches[0];
  const bancos = neonApi('GET', '/projects/' + projeto.id +
    '/branches/' + branch.id + '/databases').databases || [];
  const banco = bancos.find((b) => b.name === nomeBanco) || bancos[0];
  const q = '?branch_id=' + encodeURIComponent(branch.id) +
    '&database_name=' + encodeURIComponent(banco.name) +
    '&role_name=' + encodeURIComponent(banco.owner_name || 'neondb_owner');
  const d = neonApi('GET', '/projects/' + projeto.id + '/connection_uri' + q);
  if (!d.uri) throw new Error('Neon não devolveu connection string');
  return d.uri;
}
const uriDinka02 = () => uriProjeto('dinka02', 'dinka02');
// Token Admin da motos03 (letra A da configurar do projeto Neon
// motos — tabela com colunas ID/letra/nome/valor/onde,
// motos), lido por dentro para gravar o secret MOTOS_ADMIN_TOKEN do
// Worker dinka02: o assistente de credenciais e a sincronização do
// ERP falam com a motos03 sem o Renato colar token nenhum.
// Valor nunca é impresso.
async function tokenMotos() {
  const lista = neonApi('GET', '/projects?limit=100');
  const projeto = (lista.projects || []).find((p) => p.name === 'motos');
  if (!projeto) return null;
  const branches = neonApi('GET',
    '/projects/' + projeto.id + '/branches').branches || [];
  const branch = branches.find((b) => b.primary) || branches[0];
  const bancos = neonApi('GET', '/projects/' + projeto.id +
    '/branches/' + branch.id + '/databases').databases || [];
  for (const banco of bancos) {
    try {
      const q = '?branch_id=' + encodeURIComponent(branch.id) +
        '&database_name=' + encodeURIComponent(banco.name) +
        '&role_name=' + encodeURIComponent(banco.owner_name || 'neondb_owner');
      const d = neonApi('GET', '/projects/' + projeto.id + '/connection_uri' + q);
      if (!d.uri) continue;
      const rows = await sqlNeon({ DATABASE_URL: d.uri },
        "select valor from configurar where nome = 'ADMIN_TOKEN'", []);
      if (rows.length && rows[0].valor)
        return await descriptografar({ DATABASE_URL: d.uri }, rows[0].valor);
    } catch { /* tenta o próximo banco do projeto */ }
  }
  return null;
}
// Token Admin das outras lojas absorvidas na Gestão das Lojas
// (Kaiross01/Logzz02/InvistaTop01): letra A (ADMIN_TOKEN) da
// configurar (colunas chave/valor) do Neon de cada projeto, lido
// por dentro para gravar o secret *_ADMIN_TOKEN do Worker dinka02,
// igual ao MOTOS_ADMIN_TOKEN. Valor nunca é impresso.
const OUTRAS_LOJAS = [
  { secret: 'KAIROSS_ADMIN_TOKEN', neonProjeto: 'kaiross', neonBanco: 'kaiross' },
  { secret: 'LOGZZ_ADMIN_TOKEN', neonProjeto: 'Logzz', neonBanco: 'neondb' },
  { secret: 'INVISTATOP_ADMIN_TOKEN', neonProjeto: 'invista-top', neonBanco: 'neondb' },
  // Casa Prática (site 0.1.0 no ar): token da configurar do Neon
  // casapratica01 (banco casapratica01), lido por dentro.
  { secret: 'CASAPRATICA_ADMIN_TOKEN', neonProjeto: 'casapratica01', neonBanco: 'casapratica01' },
];
async function tokenOutraLoja(loja) {
  try {
    const uri = await uriProjeto(loja.neonProjeto, loja.neonBanco);
    const cfg = await lerConfigurar(uri);
    return cfg.ADMIN_TOKEN || null;
  } catch { return null; }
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

  // Binding da Casa Prática só entra se o Worker casapratica01 já
  // existir na conta (binding p/ serviço inexistente derruba a
  // publicação); republicar depois que ele existir liga a leitura
  // interna do site. Sem binding, a leitura usa o endereço público
  // e a reserva verificada.
  const bindings = [
    { type: 'service', name: 'API_MOTOS03', service: 'motos03' },
    { type: 'service', name: 'API_KAIROSS01', service: 'kaiross01' },
    { type: 'service', name: 'API_LOGZZ02', service: 'logzz02' },
    { type: 'service', name: 'API_INVISTATOP01', service: 'invistatop01' }];
  try {
    const scripts = (await cf(conta, token, 'GET', '/workers/scripts'))
      .result || [];
    if (scripts.some((s) => s.id === 'casapratica01')) {
      bindings.push({ type: 'service', name: 'API_CASAPRATICA01',
        service: 'casapratica01' });
      console.log('binding API_CASAPRATICA01 incluído ' +
        '(Worker casapratica01 existe na conta)');
    } else {
      console.log('AVISO: Worker casapratica01 ainda não existe na ' +
        'conta; binding API_CASAPRATICA01 fora desta publicação ' +
        '(leitura da Casa Prática pela reserva verificada)');
    }
  } catch (e) {
    console.log('AVISO: não consegui listar Workers p/ o binding ' +
      'da Casa Prática (' + e.message + '); publicando sem ele');
  }
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify({
    main_module: 'worker.js', compatibility_date: '2025-01-01',
    bindings,
    keep_bindings: ['secret_text', 'service'] })],
    { type: 'application/json' }));
  form.append('worker.js', new Blob([codigo],
    { type: 'application/javascript+module' }), 'worker.js');
  await cf(conta, token, 'PUT', '/workers/scripts/dinka02', undefined, form);
  for (const nome of ['DATABASE_URL', 'ADMIN_TOKEN'])
    await cf(conta, token, 'PUT', '/workers/scripts/dinka02/secrets',
      { name: nome, text: cfg[nome], type: 'secret_text' });
  const motosToken = await tokenMotos();
  if (motosToken) {
    await cf(conta, token, 'PUT', '/workers/scripts/dinka02/secrets',
      { name: 'MOTOS_ADMIN_TOKEN', text: motosToken, type: 'secret_text' });
    console.log('secret MOTOS_ADMIN_TOKEN gravado (valor não exibido)');
  } else {
    console.log('AVISO: token Admin do Motos03 não encontrado na ' +
      'configurar do Neon motos; assistente de marketplaces vai ' +
      'mostrar essa falta exata');
  }
  for (const loja of OUTRAS_LOJAS) {
    const tokenLoja = await tokenOutraLoja(loja);
    if (tokenLoja) {
      await cf(conta, token, 'PUT', '/workers/scripts/dinka02/secrets',
        { name: loja.secret, text: tokenLoja, type: 'secret_text' });
      console.log('secret ' + loja.secret + ' gravado (valor não exibido)');
    } else {
      console.log('AVISO: token Admin de ' + loja.neonProjeto +
        ' não encontrado na configurar do Neon; Gestão das Lojas ' +
        'vai mostrar essa falta exata (' + loja.secret + ')');
    }
  }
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
  // v0.9.0: backup completo padrão Motos03 (framework api/backup.cjs).
  // Só contagens no log; dado pessoal do export nunca é impresso.
  r = await chamar('GET', '/api/dinka02/backup/diagnose');
  console.log('backup diagnose ao vivo: HTTP ' + r.status +
    ' tabelas=' + r.dados.total_tabelas +
    ' registros=' + r.dados.total_registros +
    ' vencido=' + r.dados.vencido +
    ' fora=' + JSON.stringify(r.dados.fora_do_backup) +
    ' contagens=' + JSON.stringify(r.dados.contagens));
  if (r.status !== 200 || !(r.dados.total_tabelas >= 25) ||
      !r.dados.contagens || r.dados.contagens.inbox_contatos === undefined ||
      r.dados.contagens.configurar !== undefined ||
      r.dados.contagens.sessoes !== undefined)
    throw new Error('backup diagnose incompleto: ' +
      JSON.stringify(r.dados.contagens));
  r = await chamar('GET', '/api/dinka02/backup/export');
  const exportTexto = JSON.stringify(r.dados);
  console.log('backup export ao vivo: HTTP ' + r.status +
    ' tabelas=' + r.dados.total_tabelas +
    ' registros=' + r.dados.total_registros +
    ' sem_configurar=' + !r.dados.tabelas.configurar +
    ' sem_sessoes=' + !r.dados.tabelas.sessoes +
    ' sem_senha_hash=' + !exportTexto.includes('senha_hash'));
  if (r.status !== 200 || r.dados.tabelas.configurar ||
      r.dados.tabelas.sessoes || exportTexto.includes('senha_hash') ||
      !Array.isArray(r.dados.tabelas.inbox_contatos))
    throw new Error('backup export incompleto ou com credencial');
  const semTokenBackup = await fetch(url + '/api/dinka02/backup/diagnose');
  console.log('backup sem token (esperado 401): HTTP ' +
    semTokenBackup.status);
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
  // Absorção final do Dinka01 (v0.6.0): marca pública, usuários/login
  // protegidos e CRUD manual criado/lido/apagado (sem criar usuário nem
  // senha — isso é do Renato, com o token Admin).
  const marca = await (await fetch(url + '/api/dinka02/marca')).json();
  console.log('marca pública: ' + JSON.stringify(marca.marca));
  const semTokenUsuarios = await fetch(url + '/api/dinka02/usuarios');
  console.log('usuários sem token (esperado 401): HTTP ' +
    semTokenUsuarios.status);
  const loginErrado = await fetch(url + '/api/dinka02/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'ninguem@exemplo.invalid',
      senha: 'senha-errada-123' }) });
  console.log('login inválido (esperado 401): HTTP ' + loginErrado.status);
  r = await chamar('GET', '/api/dinka02/usuarios');
  console.log('usuários ao vivo: HTTP ' + r.status + ' total=' +
    r.dados.total + ' (hash exposto=' +
    JSON.stringify(r.dados).includes('pbkdf2') + ')');
  const marcadorManual = 'TESTE-MANUAL-' + Date.now();
  const criadosManual = [];
  for (const [recurso, corpoTeste] of [
      ['vendas', { cliente_nome: marcadorManual, valor: 1, canal: 'teste' }],
      ['compras', { fornecedor: marcadorManual, quantidade: 1,
        custo_unitario: 1, estado: 'pedida' }],
      ['categorias', { nome: marcadorManual }],
      ['contatos', { nome: marcadorManual }]]) {
    r = await chamar('POST', '/api/dinka02/manual/' + recurso, corpoTeste);
    const registro = r.dados.venda || r.dados.compra ||
      r.dados.categoria || r.dados.contato;
    console.log('criar manual ' + recurso + ': HTTP ' + r.status +
      ' id=' + (registro && registro.id));
    if (registro && registro.id) criadosManual.push([recurso, registro.id]);
  }
  r = await chamar('GET', '/api/dinka02/manual/vendas');
  console.log('vendas ao vivo: HTTP ' + r.status + ' manuais=' +
    r.dados.manuais + ' total_manual=' + r.dados.total_manual);
  r = await chamar('GET', '/api/dinka02/atalhos');
  console.log('atalhos ao vivo: HTTP ' + r.status + ' ' +
    JSON.stringify(r.dados.atalhos));
  r = await chamar('POST', '/api/dinka02/notificacoes',
    { texto: marcadorManual, icone: 'teste' });
  const idNotificacao = r.dados.notificacao && r.dados.notificacao.id;
  console.log('criar notificação teste: HTTP ' + r.status);
  if (idNotificacao) {
    console.log('marcar notificação lida: HTTP ' +
      (await chamar('POST', '/api/dinka02/notificacoes/' + idNotificacao +
        '/lida', {})).status);
    console.log('apagar notificação teste: HTTP ' +
      (await chamar('DELETE', '/api/dinka02/notificacoes/' +
        idNotificacao)).status);
  }
  for (const [recurso, id] of criadosManual)
    console.log('apagar manual ' + recurso + ': HTTP ' +
      (await chamar('DELETE', '/api/dinka02/manual/' + recurso + '/' +
        id)).status);
  const pagina = await (await fetch(url + '/')).text();
  console.log('página contém telas novas: ' +
    ['Financeiro', 'Importações', 'Assistente IA', 'Auditoria',
     'Backup — banco e código', 'Baixar código (.zip do GitHub)',
     'Vendas e Compras (manual)', 'Marca, Usuários e Atalhos']
      .map((t) => t + '=' + pagina.includes(t)).join(' · '));
  // v0.8.0: assistente marketplaces (estado real), modelos por
  // produto semeados do catálogo e relatório semanal.
  r = await chamar('GET', '/api/dinka02/marketplaces/estado');
  console.log('marketplaces estado ao vivo: HTTP ' + r.status +
    ' motos_disponivel=' + r.dados.motos_disponivel + ' canais=' +
    (r.dados.canais || []).map((c) => c.canal + ':' + c.estado_real +
      (c.channel_site_id ? '#' + c.channel_site_id : '')).join(' '));
  r = await chamar('POST', '/api/inbox/modelos/produto-padrao', {});
  console.log('modelos por produto ao vivo: HTTP ' + r.status +
    ' criados=' + r.dados.criados + ' existentes=' + r.dados.existentes +
    ' produtos=' + JSON.stringify(r.dados.produtos));
  r = await chamar('GET', '/api/dinka02/relatorio/semanal');
  console.log('relatório semanal ao vivo: HTTP ' + r.status + ' ' +
    (r.dados.semana && r.dados.semana.rotulo) +
    ' pedidos=' + (r.dados.vendas && r.dados.vendas.pedidos_na_semana) +
    ' valor=' + (r.dados.vendas && r.dados.vendas.valor_registrado) +
    ' comissao_logzz_registrada=' +
    (r.dados.logzz && r.dados.logzz.comissao_logzz_registrada_na_semana) +
    ' comissoes_conhecidas=' +
    JSON.stringify((r.dados.logzz &&
      r.dados.logzz.comissoes_conhecidas_por_venda || [])
      .map((c) => c.produto + '=' + c.comissao_por_venda)));
  const semTokenRel = await fetch(url + '/api/dinka02/relatorio/semanal');
  console.log('relatório sem token (esperado 401): HTTP ' + semTokenRel.status);
  const semTokenMkt = await fetch(url + '/api/dinka02/marketplaces/estado');
  console.log('marketplaces sem token (esperado 401): HTTP ' + semTokenMkt.status);
  r = await chamar('GET', '/api/dinka02/gestao-outras/lojas');
  console.log('gestão outras lojas ao vivo: HTTP ' + r.status + ' ' +
    (r.dados.lojas || []).map((l) => l.loja +
      ':binding=' + l.binding_presente +
      '/token=' + l.token_configurado).join(' '));
  // v1.6.0: inventário das 13 lojas (idempotente) + Casa Prática
  // controlada com site casapratica01 nos Canais/Contenção.
  r = await chamar('POST', '/api/dinka02/inventario-lojas/registrar', {});
  console.log('inventário 13 lojas ao vivo: HTTP ' + r.status +
    ' total=' + r.dados.total_inventario +
    ' site_casa=' + JSON.stringify(r.dados.site_casa_pratica) +
    ' facebook=' + JSON.stringify(r.dados.facebook_casa_pratica));
  if (r.status !== 200 || r.dados.total_inventario !== 13 ||
      !r.dados.site_casa_pratica ||
      r.dados.site_casa_pratica.url !==
        'https://casapratica01.linkportal.workers.dev/')
    throw new Error('inventário das 13 lojas não registrou');
  r = await chamar('GET', '/api/dinka02/inventario-lojas');
  console.log('inventário grupos: ' +
    Object.entries(r.dados.grupos || {}).map(([g, ls]) =>
      g + '=' + ls.length).join(' ') +
    ' relacionados=' + (r.dados.relacionados || [])
      .map((l) => l.nome).join(','));
  if (r.dados.total !== 13 || !r.dados.grupos ||
      (r.dados.grupos.Motos03 || []).length !== 7 ||
      (r.dados.grupos.Wix || []).length !== 4)
    throw new Error('inventário agrupado incompleto');
  r = await chamar('POST',
    '/api/dinka02/gestao-outras/casapratica01/sincronizar', {});
  console.log('gestão Casa Prática sincronizar: HTTP ' + r.status +
    ' ' + JSON.stringify(r.dados.contagens || r.dados.erro) +
    ' erros=' + JSON.stringify(r.dados.erros || {}));
  if (r.status !== 200 || !(r.dados.contagens.produtos >= 1))
    throw new Error('Gestão não leu produtos da Casa Prática');
  // v1.7.0 absorção do Admin Casa Prática: as 4 tabelas da origem
  // (casapratica01 0.7.0) sincronizam; falta nomeada reprova aqui
  // (depois de registrar contagens/colunas de cada uma no log).
  const contagensCasaAntes = Object.assign({}, r.dados.contagens);
  for (const t of ['loja_config', 'margem_produtos',
      'pedidos_casa']) {
    const rt = await chamar('GET',
      '/api/dinka02/gestao-outras/casapratica01/tabela/' + t);
    const regs = rt.dados.registros || [];
    // Só contagem e nomes de colunas no log (pedido tem dado
    // pessoal; valor de configuração não é impresso).
    console.log('tabela Casa Prática ' + t + ': HTTP ' + rt.status +
      ' registros=' + regs.length + ' colunas=' +
      JSON.stringify(regs.length ? Object.keys(regs[0]) : []));
    if (rt.status !== 200)
      throw new Error('Gestão não leu ' + t + ' da Casa Prática');
  }
  // Falta de tabela na origem não impede provar a escrita nas
  // demais; fica registrada e reprova no fim da seção Casa.
  const errosCasaSync = r.dados.erros || {};
  if (Object.keys(errosCasaSync).length)
    console.log('AVISO: sincronização Casa Prática parcial: ' +
      JSON.stringify(errosCasaSync));
  r = await chamar('GET',
    '/api/dinka02/gestao-outras/casapratica01/tabela/produtos');
  const produtosCasa = r.dados.registros || [];
  console.log('produtos Casa Prática na Gestão: ' +
    produtosCasa.map((p) => p.nome + '=R$' + p.preco +
      (p.dados && p.dados.reserva_verificada ? ' (reserva)' : ''))
      .join(' | '));
  // Site no ar: Gestão lê a origem real (binding), não a reserva.
  if (produtosCasa.length < 2 ||
      produtosCasa.some((p) => p.dados &&
        p.dados.reserva_verificada) ||
      !produtosCasa.some((p) => /Aspirador/.test(p.nome) &&
        Number(p.preco) === 139.99) ||
      !produtosCasa.some((p) => /Progressiva/.test(p.nome) &&
        Number(p.preco) === 150))
    throw new Error('Gestão Casa Prática não leu a origem real: ' +
      JSON.stringify(produtosCasa.map((p) => [p.nome, p.preco,
        p.dados && p.dados.reserva_verificada])));
  r = await chamar('GET', '/api/dinka02/gestao-outras/lojas');
  const metaCasa = (r.dados.lojas || [])
    .find((l) => l.loja === 'casapratica01');
  console.log('Casa Prática binding/token: binding=' +
    (metaCasa && metaCasa.binding_presente) + ' token=' +
    (metaCasa && metaCasa.token_configurado));
  if (!metaCasa || !metaCasa.binding_presente ||
      !metaCasa.token_configurado)
    throw new Error('binding API_CASAPRATICA01 ou secret ' +
      'CASAPRATICA_ADMIN_TOKEN ausente no Worker dinka02');
  if (!metaCasa.assuntos ||
      metaCasa.assuntos.map((a) => a.rotulo).join(',') !==
        'Produtos,Configurações,Margem,Pedidos' ||
      metaCasa.pedidos !== 'pedidos_casa')
    throw new Error('assuntos Casa Prática ausentes na Gestão: ' +
      JSON.stringify(metaCasa.assuntos));
  console.log('assuntos Casa Prática: ' +
    metaCasa.assuntos.map((a) => a.rotulo + '=' + a.tabela)
      .join(' · ') + ' códigos (estado, sem valor)=' +
    produtosCasa.map((x) => x.nome + ' (' + x.codigo_slug + '):' +
      (x.codigo_configurado === true ? 'cadastrado ✓'
        : x.codigo_configurado === false ? 'falta cadastrar'
        : 'estado indisponível') +
      ' margem=' + (x.margem == null ? 'a levantar/sem'
        : 'R$' + x.margem + ' (' + x.margem_percentual + '%)'))
      .join(' | '));
  // v1.7.1: os 3 produtos reais com código cadastrado na origem
  // (configurar do casapratica01, via AdminCasa.produtos) e margem
  // join presente nos afiliados; valor do código nunca aparece.
  if (produtosCasa.length !== 3 ||
      produtosCasa.some((x) => x.codigo_configurado !== true ||
        x.codigo_produto))
    throw new Error('códigos Casa Prática não estão os 3 ' +
      'cadastrados (estado sem valor): ' +
      JSON.stringify(produtosCasa.map((x) => [x.nome,
        x.codigo_slug, x.codigo_configurado])));
  const afiliadosCasa = produtosCasa.filter((x) =>
    ['aspirador', 'progressiva'].includes(x.codigo_slug));
  if (afiliadosCasa.length !== 2 ||
      afiliadosCasa.some((x) => !(Number(x.margem) > 0)))
    throw new Error('margem join Casa Prática ausente nos ' +
      'afiliados: ' + JSON.stringify(afiliadosCasa.map(
        (x) => [x.nome, x.margem, x.margem_percentual])));
  // Salvar na origem sem resíduo (escrita reversível): cria produto
  // inativo SEM código (código real não se testa com valor falso
  // em produto real; salvar código é coberto em teste unitário),
  // edita, cria/apaga margem dele, regrava uma configuração com o
  // MESMO valor (escrita provada, nada muda) e confere que sumiu
  // da Gestão e da vitrine. Pedidos: só sincroniza/lê aqui (não
  // inventa pedido falso na loja real; escrita coberta em teste).
  const slugTeste = 'teste-dinka02-' + Date.now();
  const codigoTeste = 'teste-dinka02-' + Date.now();
  let idTesteCasa = null;
  let idMargemTeste = null;
  try {
    r = await chamar('POST',
      '/api/dinka02/gestao-outras/casapratica01/produto',
      { dados: { nome: 'TESTE DINKA02 (apagar)', slug: slugTeste,
          descricao: 'registro de teste da publicação',
          preco: 1, frete_gratis: true, pagamento: 'na entrega',
          checkout_url: 'https://casapratica01.linkportal' +
            '.workers.dev/', ativo: false, ordem: 999 } });
    idTesteCasa = r.dados.id;
    console.log('criar produto teste Casa Prática: HTTP ' + r.status +
      ' id=' + idTesteCasa);
    if (r.status !== 200 || !idTesteCasa)
      throw new Error('criar na origem Casa Prática falhou: ' +
        JSON.stringify(r.dados));
    r = await chamar('POST',
      '/api/dinka02/gestao-outras/casapratica01/produto',
      { id: idTesteCasa, dados: { nome: 'TESTE DINKA02 editado',
          slug: slugTeste, preco: 2, ativo: false } });
    console.log('editar produto teste Casa Prática: HTTP ' + r.status);
    if (r.status !== 200)
      throw new Error('editar na origem Casa Prática falhou: ' +
        JSON.stringify(r.dados));
    r = await chamar('GET', '/api/dinka02/gestao-outras/' +
      'casapratica01/produto/' + idTesteCasa);
    console.log('ler produto teste editado: HTTP ' + r.status + ' ' +
      (r.dados.registro && r.dados.registro.nome) + ' R$' +
      (r.dados.registro && r.dados.registro.preco));
    if (!r.dados.registro ||
        r.dados.registro.nome !== 'TESTE DINKA02 editado' ||
        Number(r.dados.registro.preco) !== 2)
      throw new Error('edição na origem Casa Prática não ' +
        'persistiu: ' + JSON.stringify(r.dados.registro &&
          { nome: r.dados.registro.nome,
            preco: r.dados.registro.preco }));
    console.log('estado do código do produto teste: ' +
      'codigo_configurado=' + r.dados.registro.codigo_configurado +
      ' codigo_slug=' + r.dados.registro.codigo_slug +
      ' (esperado false: produto de teste sem código; código ' +
      'real mora na configurar da origem, sem valor aqui)');
    if (r.dados.registro.codigo_configurado !== false ||
        r.dados.registro.codigo_produto)
      throw new Error('produto teste deveria estar sem código ' +
        'cadastrado e sem valor de código: ' +
        JSON.stringify({ estado:
          r.dados.registro.codigo_configurado,
          slug: r.dados.registro.codigo_slug }));
    // Margem do produto de teste: cria, lê no espelho, apaga no
    // finally (antes do produto, por eventual chave estrangeira).
    r = await chamar('POST', '/api/dinka02/gestao-outras/' +
      'casapratica01/registro/margem_produtos',
      { acao: 'insert', dados: { slug: slugTeste,
          produto: 'TESTE DINKA02', preco: 2, comissao: 0.02,
          custo_fornecedor: 1, tipo_venda: 'afiliado',
          observacao: 'teste publicação ' + codigoTeste } });
    const margemCriada = Array.isArray(r.dados.resultado)
      ? r.dados.resultado[0] : r.dados.resultado;
    idMargemTeste = margemCriada && margemCriada.id;
    console.log('criar margem teste Casa Prática: HTTP ' + r.status +
      ' id=' + idMargemTeste);
    if (r.status !== 200 || !idMargemTeste)
      throw new Error('criar margem na origem falhou: ' +
        JSON.stringify(r.dados));
    r = await chamar('GET', '/api/dinka02/gestao-outras/' +
      'casapratica01/tabela/margem_produtos?busca=' + slugTeste);
    if (!(r.dados.registros || []).some((x) =>
        String(x.id) === String(idMargemTeste)))
      throw new Error('margem teste não apareceu no espelho');
    // Configurações: regrava a primeira linha legível com o mesmo
    // valor (update na origem sem mudar nada do Renato).
    r = await chamar('GET', '/api/dinka02/gestao-outras/' +
      'casapratica01/tabela/loja_config');
    const cfgCasa = (r.dados.registros || [])
      .find((x) => x.valor !== undefined || x.value !== undefined) ||
      (r.dados.registros || [])[0];
    if (cfgCasa) {
      const dadosCfg = Object.assign({}, cfgCasa);
      const identCfg = dadosCfg.id != null
        ? { id: dadosCfg.id }
        : dadosCfg.chave ? { chave: dadosCfg.chave }
        : { key: dadosCfg.key };
      delete dadosCfg.id; delete dadosCfg.criado_em;
      delete dadosCfg.atualizado_em; delete dadosCfg.created_at;
      delete dadosCfg.updated_at; delete dadosCfg.valor_oculto;
      r = await chamar('POST', '/api/dinka02/gestao-outras/' +
        'casapratica01/registro/loja_config',
        { acao: 'update', dados: dadosCfg, match: identCfg });
      console.log('regravar configuração Casa Prática (mesmo ' +
        'valor): HTTP ' + r.status);
      if (r.status !== 200)
        throw new Error('escrever loja_config na origem falhou: ' +
          JSON.stringify(r.dados));
    } else {
      console.log('loja_config vazia na origem: escrita de ' +
        'configuração coberta em teste, sem inventar linha');
    }
  } finally {
    if (idMargemTeste) {
      const delM = await chamar('POST', '/api/dinka02/gestao-' +
        'outras/casapratica01/registro/margem_produtos',
        { acao: 'delete', match: { id: idMargemTeste } });
      console.log('apagar margem teste Casa Prática: HTTP ' +
        delM.status);
    }
    if (idTesteCasa) {
      const del = await chamar('DELETE', '/api/dinka02/gestao-outras/' +
        'casapratica01/produto/' + idTesteCasa);
      console.log('apagar produto teste Casa Prática: HTTP ' +
        del.status);
    }
  }
  r = await chamar('POST',
    '/api/dinka02/gestao-outras/casapratica01/sincronizar', {});
  const contagensCasaDepois = r.dados.contagens || {};
  r = await chamar('GET',
    '/api/dinka02/gestao-outras/casapratica01/tabela/produtos');
  const casaDepois = r.dados.registros || [];
  console.log('Casa Prática depois do teste: ' + casaDepois.length +
    ' produtos (' + casaDepois.map((p) => p.nome).join(' | ') +
    ') contagens=' + JSON.stringify(contagensCasaDepois));
  if (casaDepois.length !== produtosCasa.length ||
      casaDepois.some((p) => /TESTE DINKA02/.test(p.nome)) ||
      contagensCasaDepois.margem_produtos !==
        contagensCasaAntes.margem_produtos ||
      contagensCasaDepois.loja_config !==
        contagensCasaAntes.loja_config ||
      contagensCasaDepois.pedidos_casa !==
        contagensCasaAntes.pedidos_casa)
    throw new Error('resíduo do teste na Casa Prática: antes=' +
      JSON.stringify(contagensCasaAntes) + ' depois=' +
      JSON.stringify(contagensCasaDepois));
  // Catálogo unificado também lê o site real (reserva sai).
  r = await chamar('POST', '/api/dinka02/sincronizar', {});
  const fonteCasa = r.dados.fontes && r.dados.fontes.casapratica01;
  console.log('catálogo unificado Casa Prática: HTTP ' + r.status +
    ' produtos=' + (fonteCasa && fonteCasa.produtos) +
    ' erros=' + JSON.stringify(r.dados.erros || []));
  const catalogoCasa = await (await fetch(
    url + '/api/dados/produtos?limite=5000')).json();
  const casaCatalogo = (Array.isArray(catalogoCasa)
    ? catalogoCasa : []).filter((x) => x.fonte === 'casapratica01');
  console.log('fonte casapratica01 no catálogo: ' +
    casaCatalogo.map((x) => x.nome + '=R$' + x.preco +
      (x.dados && x.dados.reserva_verificada ? ' (reserva)' : ''))
      .join(' | '));
  if (!fonteCasa || fonteCasa.produtos !== produtosCasa.length ||
      casaCatalogo.length !== produtosCasa.length ||
      casaCatalogo.some((x) => x.dados &&
        x.dados.reserva_verificada))
    throw new Error('catálogo unificado Casa Prática não é o real');
  if (Object.keys(errosCasaSync).length)
    throw new Error('tabela(s) da Casa Prática não sincronizaram ' +
      '(origem casapratica01): ' + JSON.stringify(errosCasaSync));
  r = await chamar('GET', '/api/contencao');
  const canalSiteCasa = (r.dados.canais || []).find((c) =>
    c.tipo === 'site' &&
    String(c.nome).toLowerCase().startsWith('casa prática'));
  const canalFbCasa = (r.dados.canais || []).find((c) =>
    c.tipo === 'facebook' &&
    String(c.nome).toLowerCase().startsWith('casa prática'));
  console.log('contenção site Casa Prática: ' +
    JSON.stringify(canalSiteCasa && { nome: canalSiteCasa.nome,
      url: canalSiteCasa.url, estado: canalSiteCasa.estado,
      loja_id: canalSiteCasa.loja_id }) +
    ' facebook_estado=' + (canalFbCasa && canalFbCasa.estado));
  if (!canalSiteCasa ||
      canalSiteCasa.url !==
        'https://casapratica01.linkportal.workers.dev/')
    throw new Error('canal do site da Casa Prática sem o link novo');
  if (canalSiteCasa.estado !== 'vinculado')
    throw new Error('canal Casa Prática — Site não vinculou: ' +
      canalSiteCasa.estado);
  if (!canalFbCasa || canalFbCasa.estado !== 'em_recurso')
    throw new Error('Facebook Casa Prática deveria seguir ' +
      'em_recurso, está: ' + (canalFbCasa && canalFbCasa.estado));
  console.log('página contém inventário v1.6.0: ' +
    ['inventário das 13', 'Casa Prática — Site',
     'casapratica01.linkportal.workers.dev',
     'Registrar/atualizar o inventário']
      .map((x) => x + '=' + pagina.includes(x)).join(' · '));
  if (!pagina.includes('inventário das 13'))
    throw new Error('página sem inventário das 13 lojas');
  // v1.2.0 uso diário: dashboard de indicadores e produtos com
  // busca/filtro/alertas (só leitura na verificação; massa/duplicar/
  // importar não rodam aqui para não deixar lixo no catálogo).
  r = await chamar('GET', '/api/dinka02/dashboard');
  console.log('dashboard ao vivo: HTTP ' + r.status +
    ' produtos=' + (r.dados.produtos && r.dados.produtos.total) +
    ' ativos=' + (r.dados.produtos && r.dados.produtos.ativos) +
    ' sem_estoque=' + (r.dados.produtos && r.dados.produtos.sem_estoque) +
    ' estoque_baixo=' + (r.dados.produtos && r.dados.produtos.estoque_baixo) +
    ' pedidos_abertos=' + (r.dados.pedidos && r.dados.pedidos.abertos) +
    ' aguardando_aprovacao=' +
    (r.dados.publicacoes && r.dados.publicacoes.aguardando));
  if (r.status !== 200 || !r.dados.produtos ||
      !(r.dados.produtos.total > 0))
    throw new Error('dashboard v1.2.0 sem indicadores');
  r = await chamar('GET',
    '/api/dinka02/produtos-dia?estoque=alerta&ordenar=estoque-asc&limite=5');
  console.log('produtos-dia alerta ao vivo: HTTP ' + r.status +
    ' em_alerta=' + r.dados.total +
    ' catalogo=' + r.dados.total_catalogo +
    ' fontes=' + JSON.stringify(r.dados.fontes));
  if (r.status !== 200 || !r.dados.alertas)
    throw new Error('produtos-dia v1.2.0 sem alertas');
  const semTokenDia = await fetch(url + '/api/dinka02/dashboard');
  console.log('dashboard sem token (esperado 401): HTTP ' +
    semTokenDia.status);
  console.log('página contém uso diário v1.2.0: ' +
    ['Atalhos rápidos', 'Edição em massa', 'Exportar CSV (filtrados)',
     'Estoque em alerta', 'gl-massa-aplicar', 'glo-massa-aplicar']
      .map((x) => x + '=' + pagina.includes(x)).join(' · '));
  // v1.4.0: menus (submenu por assunto + Meus atalhos no topo),
  // resumo honesto de credenciais e contadores da fila de anúncios.
  // Só leitura, exceto regravar os atalhos com a MESMA lista lida
  // (ida e volta sem mudar nada do Renato).
  r = await chamar('GET', '/api/dinka02/marketplaces/estado');
  console.log('credenciais resumo ao vivo: HTTP ' + r.status + ' ' +
    (r.dados.resumo && r.dados.resumo.texto) + ' proximo=' +
    (r.dados.resumo && r.dados.resumo.proximo_passo &&
      r.dados.resumo.proximo_passo.texto));
  if (r.status !== 200 || !r.dados.resumo ||
      typeof r.dados.resumo.conectados !== 'number')
    throw new Error('marketplaces/estado sem resumo v1.4.0');
  r = await chamar('GET', '/api/dinka02/anuncios');
  console.log('anúncios fila ao vivo: HTTP ' + r.status +
    ' total=' + (r.dados.resumo && r.dados.resumo.total) +
    ' aguardando=' + (r.dados.resumo &&
      r.dados.resumo.aguardando_aprovacao) +
    ' prontos_sem_credencial=' + (r.dados.resumo &&
      r.dados.resumo.prontos_sem_credencial) +
    ' canais=' + (r.dados.canais || []).map((c) =>
      c.canal + ':' + c.estado_real).join(' '));
  if (r.status !== 200 || !r.dados.resumo ||
      r.dados.resumo.com_erro_validacao === undefined)
    throw new Error('anúncios sem contadores v1.4.0');
  r = await chamar('GET', '/api/dinka02/atalhos');
  const atalhosAntes = r.dados.atalhos || [];
  const telasAtalhos = r.dados.telas || [];
  r = await chamar('PUT', '/api/dinka02/atalhos',
    { atalhos: atalhosAntes });
  console.log('atalhos ao vivo: telas=' + telasAtalhos.length +
    ' atuais=' + JSON.stringify(atalhosAntes) +
    ' regravar mesma lista HTTP ' + r.status);
  if (telasAtalhos.length !== 31 || r.status !== 200)
    throw new Error('atalhos v1.5.0 não aceitam todas as telas');
  console.log('página contém menus v1.4.0: ' +
    ['Meus atalhos', 'Lojas e Marketplaces',
     'Publicações e Atendimento', 'menu-busca', 'atalhos-topo',
     'Próximo passo', 'Conferir a fila inteira']
      .map((x) => x + '=' + pagina.includes(x)).join(' · '));
  if (!pagina.includes('Meus atalhos') ||
      !pagina.includes('MENU_GRUPOS'))
    throw new Error('página sem menus v1.4.0');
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
