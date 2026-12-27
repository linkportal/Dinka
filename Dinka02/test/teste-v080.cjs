// Testes v0.8.0 — assistente de credenciais marketplaces, modelos
// de resposta por produto e relatório semanal. Sem banco, sem rede
// (motos03-api falsa via binding), sem enviar/postar nada.
// Rodar: node test/teste-v080.cjs
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const mkt = require('../api/marketplaces.cjs');
const inbox = require('../api/inbox.cjs');
const rel = require('../api/relatorio.cjs');

let passou = 0;
function ok(nome, fn) {
  return Promise.resolve().then(fn).then(() => {
    passou++; console.log('ok -', nome);
  });
}
const ENV = { ADMIN_TOKEN: 'token-teste',
  DATABASE_URL: 'postgres://teste', MOTOS_ADMIN_TOKEN: 'token-motos' };
const req = (metodo, caminho, corpo, token) => new Request(
  'http://localhost' + caminho, { method: metodo,
    headers: { 'Content-Type': 'application/json',
      ...(token === null ? {} : { 'X-Admin-Token': token || ENV.ADMIN_TOKEN }) },
    body: corpo === undefined ? undefined : JSON.stringify(corpo) });

// ---------- fakes ----------
function bancoMarketplaces() {
  const configurar = new Map();
  async function sql(env, query, params) {
    const q = query.replace(/\s+/g, ' ').toLowerCase();
    if (q.startsWith('delete from configurar')) {
      configurar.delete(params[0]); return [];
    }
    if (q.includes('from configurar where chave')) {
      const v = configurar.get(params[0]);
      return v ? [{ valor: v }] : [];
    }
    if (q.startsWith('insert into configurar')) {
      configurar.set(params[0], params[1]); return [];
    }
    if (q.startsWith('update canais')) return [];
    throw new Error('SQL não simulado: ' + q.slice(0, 90));
  }
  return { sql, configurar };
}
function motosFalsa() {
  const chamadas = [];
  const registros = [
    { channel_site_id: 11, canal: 'mercadolivre', nome: 'ML principal',
      is_primary: true, site_id: null, tem_credencial: false,
      estado: 'sem_credencial', falta: ['Access Token...'],
      ultimo_teste: null, somente_leitura: false },
    { channel_site_id: 12, canal: 'bling', nome: 'Bling',
      is_primary: true, site_id: null, tem_credencial: false,
      estado: 'sem_credencial', falta: ['Client ID...'],
      ultimo_teste: null, somente_leitura: false },
    { channel_site_id: 13, canal: 'shopee', nome: 'Shopee',
      is_primary: true, site_id: null, tem_credencial: false,
      estado: 'sem_credencial', falta: ['partner_id...'],
      ultimo_teste: null, somente_leitura: true },
  ];
  const fetch = async (url, init) => {
    chamadas.push({ url, metodo: init.method,
      corpo: init.body ? JSON.parse(init.body) : null,
      token: init.headers['X-Admin-Token'] });
    const json = (status, corpo) => new Response(JSON.stringify(corpo),
      { status, headers: { 'Content-Type': 'application/json' } });
    if (url.endsWith('/api/canais/estado'))
      return json(200, { ok: true, canais: registros });
    if (url.endsWith('/api/canais/credencial'))
      return json(200, { ok: true, estado: 'pronto_para_testar',
        falta: [], mensagem: 'Credencial salva criptografada.' });
    if (url.endsWith('/api/invoke/channel-sync'))
      return json(200, { ok: false, estado: 'erro', falta: [],
        erro: 'token recusado (401) — gere um novo' });
    return json(404, { erro: 'rota falsa' });
  };
  return { fetch, chamadas, registros };
}

const PRODUTOS = [
  { id: 1, nome: 'Aspirador de Pó Portátil', fonte: 'logzz', preco: 139.99,
    comissao: 56, condicao: 'frete grátis, paga na entrega', ativo: true,
    link_checkout: 'https://entrega.logzz.com.br/pay/memgnygdg/oxnro-1-unidade',
    dados: { checkout_conferido_em: '2026-12-27' } },
  { id: 2, nome: 'Progressiva Vegetal Creme', fonte: 'logzz', preco: 150,
    comissao: 67.5, condicao: '1 unidade, frete grátis, paga na entrega',
    ativo: true,
    link_checkout: 'https://entrega.logzz.com.br/pay/memknl6wl/nova-oferta--01-prog-sem-entrega-garantida-1907',
    dados: { checkout_conferido_em: '2026-12-27' } },
  { id: 3, nome: 'OAMERICAN FIT - 60 cápsulas', fonte: 'logzz', preco: null,
    comissao: null, condicao: '', ativo: true, link_checkout: '', dados: {} },
  { id: 4, nome: 'Volt R1', fonte: 'motos03', preco: 29990, comissao: null,
    condicao: '', ativo: true, link_checkout: 'https://e-motos.net.br/produto/100000',
    dados: {} },
];
function bancoInbox() {
  const db = { produtos: JSON.parse(JSON.stringify(PRODUTOS)),
    inbox_modelos: [], inbox_mensagens: [],
    inbox_conversas: [{ id: 7, contato_id: 5, canal: 'whatsapp',
      canal_id: null, estado: 'aberta', nao_lidas: 1, dados: {} }],
    inbox_contatos: [{ id: 5, nome: 'Maria Silva', canal: 'whatsapp',
      telefone: '5511999999999', email: '', dados: {} }],
    canais: [] };
  let seqModelo = 0, seqMsg = 0;
  async function sql(env, query, params) {
    const q = query.replace(/\s+/g, ' ').toLowerCase();
    const p = params || [];
    if (q.includes('from produtos where id'))
      return db.produtos.filter((x) => x.id === p[0]);
    if (q.includes("from produtos where fonte = 'logzz'"))
      return db.produtos.filter((x) => x.fonte === 'logzz' && x.ativo);
    if (q.startsWith('insert into inbox_modelos')) {
      const ex = db.inbox_modelos.find((m) => m.nome === p[0] && m.canal === p[1]);
      if (ex) return q.includes('do nothing') ? [] : [ex];
      const row = { id: ++seqModelo, nome: p[0], canal: p[1], texto: p[2],
        ativo: p[3], dados: p[4] ? JSON.parse(p[4]) : {} };
      db.inbox_modelos.push(row); return [row];
    }
    if (q.includes('from inbox_modelos where id'))
      return db.inbox_modelos.filter((m) => m.id === p[0]);
    if (q.includes('from inbox_conversas where id'))
      return db.inbox_conversas.filter((c) => c.id === p[0]);
    if (q.includes('from inbox_contatos where id'))
      return db.inbox_contatos.filter((c) => c.id === p[0]);
    if (q.includes('from canais where tipo') || q.includes('from canais where id'))
      return [];
    if (q.includes('count(*)::int as total from inbox_mensagens'))
      return [{ total: db.inbox_mensagens.filter((m) => m.texto === p[0]).length }];
    if (q.startsWith('insert into inbox_mensagens')) {
      const row = { id: ++seqMsg, conversa_id: p[0], contato_id: p[1],
        canal: p[2], direcao: p[4], estado: p[5], texto: p[7],
        modelo_id: p[9], dados: JSON.parse(p[10] || '{}') };
      db.inbox_mensagens.push(row); return [row];
    }
    if (q.startsWith('update inbox_conversas')) return [{ id: p[0] }];
    throw new Error('SQL inbox não simulado: ' + q.slice(0, 90));
  }
  return { sql, db };
}

async function principal() {
  // ---------- 1) assistente marketplaces ----------
  await ok('catálogo: 5 canais, onde pegar em todo campo', () => {
    assert.deepStrictEqual(mkt.CANAIS_ASSISTENTE,
      ['mercadolivre', 'nuvemshop', 'bling', 'wix', 'shopee']);
    for (const canal of mkt.CANAIS_ASSISTENTE) {
      const def = mkt.ASSISTENTE[canal];
      assert(def.campos.length >= 2, canal);
      for (const c of def.campos) {
        assert(c.rotulo && c.onde.length >= 2, canal + '/' + c.chave);
      }
    }
    assert.strictEqual(mkt.ASSISTENTE.shopee.somente_leitura, true);
  });
  await ok('camposFaltando: bling exige código OU refresh', () => {
    assert.deepStrictEqual(mkt.camposFaltando('bling', []),
      ['client_id', 'client_secret', 'codigo']);
    assert.deepStrictEqual(
      mkt.camposFaltando('bling', ['client_id', 'client_secret', 'refresh_token']), []);
    assert(mkt.completo('mercadolivre', ['seller_id', 'access_token']));
  });
  await ok('montarCredencial: formato de cada canal p/ motos03-api', () => {
    assert.deepStrictEqual(
      mkt.montarCredencial('mercadolivre', { seller_id: '9', access_token: 'T' }),
      { credencial: 'T', site_id: '9' });
    const sh = mkt.montarCredencial('shopee', { partner_id: '1',
      partner_key: 'K', shop_id: '2', access_token: 'A' });
    assert.strictEqual(sh.site_id, '2');
    assert.strictEqual(sh.credencial.partner_key, 'K');
    const bl = mkt.montarCredencial('bling', { client_id: 'C',
      client_secret: 'S', codigo: 'XYZ' });
    assert.strictEqual(bl.credencial.codigo, 'XYZ');
    assert.strictEqual(bl.site_id, 'C');
  });

  const banco = bancoMarketplaces();
  const motos = motosFalsa();
  const api = mkt.criarMarketplaces({ sql: banco.sql });
  const env = Object.assign({}, ENV, { API_MOTOS03: { fetch: motos.fetch } });

  await ok('estado: real da motos03-api + campos do assistente, sem valor', async () => {
    const r = await api.tratar(req('GET', '/api/dinka02/marketplaces/estado'), env);
    assert.strictEqual(r.status, 200);
    const d = await r.json();
    assert.strictEqual(d.motos_disponivel, true);
    const ml = d.canais.find((c) => c.canal === 'mercadolivre');
    assert.strictEqual(ml.estado_real, 'sem_credencial');
    assert.strictEqual(ml.channel_site_id, 11);
    assert(ml.campos[0].onde.length >= 2);
    // canal sem registro no Motos aparece com a falta exata
    const wix = d.canais.find((c) => c.canal === 'wix');
    assert.strictEqual(wix.estado_real, 'sem_registro');
  });
  await ok('sem token Admin: 401', async () => {
    const r = await api.tratar(
      req('GET', '/api/dinka02/marketplaces/estado', undefined, null), env);
    assert.strictEqual(r.status, 401);
  });
  await ok('salvar campo um por vez: cifrado, valor nunca volta', async () => {
    let r = await api.tratar(req('POST', '/api/dinka02/marketplaces/campo',
      { canal: 'mercadolivre', channel_site_id: 11, campo: 'seller_id',
        valor: '123456' }), env);
    let d = await r.json();
    assert.strictEqual(d.enviado, false);
    assert.deepStrictEqual(d.faltando, ['access_token']);
    assert(!JSON.stringify(d).includes('123456'));
    const guardado = [...banco.configurar.values()].join(' ');
    assert(guardado.includes('enc:v1:'), 'campo cifrado na configurar');
    assert(!guardado.includes('123456'), 'valor em claro na configurar');
    // segundo campo completa e envia para a motos03-api
    r = await api.tratar(req('POST', '/api/dinka02/marketplaces/campo',
      { canal: 'mercadolivre', channel_site_id: 11, campo: 'access_token',
        valor: 'TOKEN-SECRETO-ML' }), env);
    d = await r.json();
    assert.strictEqual(d.enviado, true);
    assert.strictEqual(d.estado_real, 'pronto_para_testar');
    assert(!JSON.stringify(d).includes('TOKEN-SECRETO-ML'));
    const envio = motos.chamadas.find((c) => c.url.endsWith('/api/canais/credencial'));
    assert.strictEqual(envio.corpo.channel_site_id, 11);
    assert.strictEqual(envio.corpo.credencial, 'TOKEN-SECRETO-ML');
    assert.strictEqual(envio.corpo.site_id, '123456');
    assert.strictEqual(envio.token, 'token-motos');
    assert.strictEqual(banco.configurar.size, 0, 'temporário apagado após enviar');
  });
  await ok('bling: link de autorização aparece após Client ID', async () => {
    const r = await api.tratar(req('POST', '/api/dinka02/marketplaces/campo',
      { canal: 'bling', channel_site_id: 12, campo: 'client_id',
        valor: 'meu-client-id' }), env);
    assert.strictEqual((await r.json()).enviado, false);
    const estado = await (await api.tratar(
      req('GET', '/api/dinka02/marketplaces/estado'), env)).json();
    const bling = estado.canais.find((c) => c.canal === 'bling');
    assert(bling.link_autorizacao.includes('client_id=meu-client-id'));
    assert.deepStrictEqual(bling.assistente.campos_salvos, ['client_id']);
  });
  await ok('sem MOTOS_ADMIN_TOKEN: campo guarda cifrado e falta é exata', async () => {
    const envSem = { ADMIN_TOKEN: ENV.ADMIN_TOKEN,
      DATABASE_URL: ENV.DATABASE_URL };
    const r = await api.tratar(req('POST', '/api/dinka02/marketplaces/campo',
      { canal: 'shopee', channel_site_id: 13, campo: 'partner_id',
        valor: '777' }), envSem);
    const d = await r.json();
    assert.strictEqual(d.campo_salvo, 'partner_id');
    const estado = await (await api.tratar(
      req('GET', '/api/dinka02/marketplaces/estado'), envSem)).json();
    assert.strictEqual(estado.motos_disponivel, false);
    assert(estado.falta_motos.join(' ').includes('MOTOS_ADMIN_TOKEN'));
  });
  await ok('testar conexão: resultado real, sem fingir', async () => {
    const r = await api.tratar(req('POST', '/api/dinka02/marketplaces/testar',
      { canal: 'mercadolivre', channel_site_id: 11 }), env);
    const d = await r.json();
    assert.strictEqual(d.ok, false);
    assert.strictEqual(d.estado_real, 'erro');
    assert(d.mensagem.includes('401'));
  });
  await ok('campo inválido/vazio é recusado com motivo', async () => {
    let r = await api.tratar(req('POST', '/api/dinka02/marketplaces/campo',
      { canal: 'wix', campo: 'nada', valor: 'x' }), env);
    assert.strictEqual(r.status, 400);
    r = await api.tratar(req('POST', '/api/dinka02/marketplaces/campo',
      { canal: 'wix', campo: 'api_key', valor: '  ' }), env);
    assert.strictEqual(r.status, 400);
  });

  // ---------- 2) modelos por produto ----------
  await ok('modelos específicos sem promessa irreal e sem preço fixo', () => {
    for (const p of PRODUTOS.slice(0, 2)) {
      const modelos = inbox.modelosDoProduto(p);
      assert.strictEqual(modelos.length, 4);
      for (const m of modelos) {
        assert.deepStrictEqual(inbox.validarRascunho(m.texto, {}), [], m.nome);
        assert(!/R\$\s*\d/.test(m.texto), 'preço fixo no modelo: ' + m.nome);
      }
    }
    assert.strictEqual(inbox.modelosDoProduto(PRODUTOS[3]).length, 4);
  });
  await ok('faltasDoProduto: OAMERICAN sem preço/link não anuncia', () => {
    assert.strictEqual(inbox.faltasDoProduto(PRODUTOS[2]).length, 2);
    assert.deepStrictEqual(inbox.faltasDoProduto(PRODUTOS[0]), []);
  });
  await ok('preencher: preço/link/condição do catálogo', () => {
    const texto = inbox.preencherModeloProduto(
      inbox.modelosDoProduto(PRODUTOS[0])[0].texto,
      { nome: 'Maria Silva' }, PRODUTOS[0]);
    assert(texto.includes('Maria'));
    assert(texto.includes('R$ 139,99'));
    assert(texto.includes('paga na entrega'));
    assert(texto.includes(PRODUTOS[0].link_checkout));
    assert(!texto.includes('{{'));
  });

  const bi = bancoInbox();
  const apiInbox = inbox.criarInbox({ sql: bi.sql });
  await ok('semear Aspirador/Progressiva do catálogo (idempotente)', async () => {
    let r = await apiInbox.tratar(
      req('POST', '/api/inbox/modelos/produto-padrao', {}), ENV);
    let d = await r.json();
    assert.strictEqual(d.total, 8);
    assert.strictEqual(d.criados, 8);
    assert.strictEqual(d.enviados, 0);
    r = await apiInbox.tratar(
      req('POST', '/api/inbox/modelos/produto-padrao', {}), ENV);
    d = await r.json();
    assert.strictEqual(d.criados, 0);
    assert.strictEqual(d.existentes, 8);
  });
  await ok('modelos/produto/:id com prévia conferida e falta exata', async () => {
    let d = await (await apiInbox.tratar(
      req('GET', '/api/inbox/modelos/produto/2'), ENV)).json();
    assert.deepStrictEqual(d.falta, []);
    assert(d.modelos[0].previa.includes('R$ 150,00'));
    d = await (await apiInbox.tratar(
      req('GET', '/api/inbox/modelos/produto/3'), ENV)).json();
    assert.strictEqual(d.falta.length, 2);
    assert(d.aviso.includes('Falta no catálogo'));
  });
  await ok('preview não grava nem envia; variável aberta é apontada', async () => {
    const modelo = bi.db.inbox_modelos[0];
    const d = await (await apiInbox.tratar(
      req('POST', '/api/inbox/modelos/preview',
        { modelo_id: modelo.id, conversa_id: 7 }), ENV)).json();
    assert.strictEqual(d.enviado, false);
    assert(d.previa.includes('Maria'));
    assert(d.previa.includes('R$ 139,99'));
    assert.deepStrictEqual(d.problemas, []);
    assert.strictEqual(bi.db.inbox_mensagens.length, 0);
  });
  await ok('rascunho com modelo+produto: preço do catálogo, aguardando aprovação', async () => {
    const modelo = bi.db.inbox_modelos.find((m) =>
      m.nome.includes('Aspirador') && m.nome.includes('preço'));
    const r = await apiInbox.tratar(
      req('POST', '/api/inbox/conversa/7/rascunho',
        { modelo_id: modelo.id }), ENV);
    assert.strictEqual(r.status, 201);
    const d = await r.json();
    assert.strictEqual(d.enviado, false);
    assert.strictEqual(d.mensagem.estado, 'rascunho');
    assert(d.mensagem.texto.includes('R$ 139,99'));
    assert.strictEqual(d.mensagem.dados.produto_nome,
      'Aspirador de Pó Portátil');
  });
  await ok('rascunho com preço divergente do catálogo é barrado', async () => {
    const r = await apiInbox.tratar(
      req('POST', '/api/inbox/conversa/7/rascunho',
        { produto_id: 1, texto: 'Sai por R$ 99,99 hoje!' }), ENV);
    assert.strictEqual(r.status, 422);
    const d = await r.json();
    assert(d.erro.includes('difere do preço do checkout'));
  });

  // ---------- 3) relatório semanal ----------
  await ok('semana: segunda a domingo da data de referência', () => {
    // 2026-12-27 é domingo; semana começa segunda 2026-12-21.
    assert.deepStrictEqual(rel.semanaDe('2026-12-27'),
      { inicio: '2026-12-21', fim: '2026-12-27',
        fim_exclusivo: '2026-12-28' });
    assert.strictEqual(rel.semanaDe('2026-12-28').inicio, '2026-12-28');
  });
  await ok('relatório: soma só o registrado, cancelado fora, sem inventar', () => {
    const r = rel.montarRelatorio({
      pedidos: [
        { id: 1, fonte: 'motos03', canal: 'loja', estado: 'entregue',
          valor: 1000, comissao: 0, criado_em: '2026-12-22T10:00:00-03:00',
          dados: {} },
        { id: 2, fonte: 'logzz', canal: 'logzz', estado: 'confirmado',
          valor: 139.99, comissao: 56, criado_em: '2026-12-26T10:00:00-03:00',
          dados: {} },
        { id: 3, fonte: 'motos03', canal: 'loja', estado: 'cancelado',
          valor: 500, comissao: 50, criado_em: '2026-12-26T11:00:00-03:00',
          dados: {} },
        { id: 4, fonte: 'motos03', canal: 'loja', estado: 'entregue',
          valor: 9999, comissao: 0, criado_em: '2026-12-20T10:00:00-03:00',
          dados: {} }, // semana anterior: fora
      ],
      publicacoes: [
        { id: 1, estado: 'aguardando_aprovacao',
          criado_em: '2026-12-27T09:00:00-03:00' },
        { id: 2, estado: 'aprovada',
          agendada_para: '2026-12-28T09:00:00-03:00',
          criado_em: '2026-12-27T09:00:00-03:00' }, // agendada p/ outra semana
      ],
      metricas: [
        { canal_nome: 'Facebook', visualizacoes: 100, cliques: 10,
          respostas: 2, pedidos: 1, receita: 139.99,
          registrado_em: '2026-12-26T12:00:00-03:00' },
      ],
      produtos_logzz: PRODUTOS.filter((p) => p.fonte === 'logzz'),
    }, '2026-12-27');
    assert.strictEqual(r.vendas.pedidos_na_semana, 3);
    assert.strictEqual(r.vendas.valor_registrado, 1139.99);
    assert.strictEqual(r.vendas.comissao_registrada, 56);
    assert.strictEqual(r.logzz.pedidos_logzz_registrados_na_semana, 1);
    assert.strictEqual(r.logzz.comissao_logzz_registrada_na_semana, 56);
    assert.strictEqual(r.logzz.comissoes_conhecidas_por_venda.length, 2);
    assert.strictEqual(r.publicacoes.na_semana, 1);
    assert.strictEqual(r.publicacoes.totais_metricas.cliques, 10);
  });
  await ok('relatório sem venda: zero registrado e aviso honesto', () => {
    const r = rel.montarRelatorio({ pedidos: [], publicacoes: [],
      metricas: [], produtos_logzz: PRODUTOS.slice(0, 2) }, '2026-12-27');
    assert.strictEqual(r.vendas.valor_registrado, 0);
    assert(r.vendas.aviso.includes('Nenhuma venda foi inventada'));
    assert(r.logzz.aviso.includes('R$ 0,00'));
    assert.strictEqual(
      r.logzz.comissoes_conhecidas_por_venda[1].comissao_por_venda, 67.5);
  });
  await ok('rota semanal exige Admin e valida inicio', async () => {
    const apiRel = rel.criarRelatorio({ sql: async () => [] });
    let r = await apiRel.tratar(
      req('GET', '/api/dinka02/relatorio/semanal', undefined, null), ENV);
    assert.strictEqual(r.status, 401);
    r = await apiRel.tratar(
      req('GET', '/api/dinka02/relatorio/semanal?inicio=27-12-2026'), ENV);
    assert.strictEqual(r.status, 400);
    r = await apiRel.tratar(
      req('GET', '/api/dinka02/relatorio/semanal?inicio=2026-12-27'), ENV);
    assert.strictEqual(r.status, 200);
    const d = await r.json();
    assert.strictEqual(d.semana.inicio, '2026-12-21');
  });

  // ---------- tela ----------
  await ok('tela: assistente, modelos por produto e relatório presentes', () => {
    const html = fs.readFileSync(
      path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    for (const trecho of ['assistente de credenciais', 'Onde pegar',
        'Salvar este campo cifrado', 'Testar conexão',
        'Modelos de resposta por produto', 'Relatório semanal',
        'Semear modelos Aspirador e Progressiva'])
      assert(html.includes(trecho), 'faltou na tela: ' + trecho);
    assert(!html.includes('token_motos'),
      'tela não pede mais token do Motos03');
  });

  console.log('\n' + passou + ' testes v0.8.0 passaram');
}
principal().catch((e) => { console.error(e); process.exit(1); });
