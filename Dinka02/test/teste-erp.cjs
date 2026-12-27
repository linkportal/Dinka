// Testes do ERP/CRM do Dinka02 — sem banco, sem rede.
// SQL falso em memória (simula as consultas do api/erp.cjs, no estilo
// de test/teste-catalogo.cjs / teste-inbox.cjs).
// Rodar: node test/teste-erp.cjs
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const erp = require('../api/erp.cjs');

let passou = 0;
function ok(nome, fn) {
  return Promise.resolve().then(fn).then(() => { passou++; console.log('ok -', nome); });
}

// ---------- banco falso em memória ----------
function criarBancoFalso() {
  const db = {
    lojas: [{ id: 1, nome: 'Motos03' }],
    pedidos: [], compras: [],
    produtos: [
      { id: 10, nome: 'Volt R1', categoria: 'Urbana', preco: 29990,
        fonte: 'motos03', origem_id: '100000', ativo: true,
        dados: { stock: 1 } },
      { id: 11, nome: 'S8 Peak', categoria: 'Fat-Bikes', preco: 17058.33,
        fonte: 'motos03', origem_id: '100231', ativo: true,
        dados: { stock: 20 } },
      { id: 12, nome: 'Suporte Magnético', categoria: 'Automotivo',
        preco: 39.9, fonte: 'kaiross01', origem_id: 'abc', ativo: true,
        dados: { stock: 0 } },
      { id: 13, nome: 'Sem estoque conhecido', categoria: '', preco: null,
        fonte: 'logzz', origem_id: 'x', ativo: true, dados: {} },
    ],
    inbox_contatos: [
      { id: 1, nome: 'Ana', canal: 'whatsapp', origem: 'manual',
        identificador_externo: '5511999999999', criado_em: '2026-12-20T00:00:00Z' },
    ],
    inbox_conversas: [
      { id: 1, contato_id: 1, canal: 'whatsapp', estado: 'aberta',
        ultima_mensagem_em: '2026-12-26T10:00:00Z' },
    ],
  };
  const seq = { pedidos: 0, compras: 0, inbox_contatos: 1 };
  const copia = (r) => JSON.parse(JSON.stringify(r));
  const json = (v) => (typeof v === 'string' ? JSON.parse(v || '{}') : (v || {}));

  async function sql(env, query, params) {
    const q = query.replace(/\s+/g, ' ').toLowerCase();
    const p = params || [];

    if (q.includes('create table if not exists compras')) return []; // DDL
    if (q.includes("from lojas where nome = 'motos03'")) return copia(db.lojas);

    // --- sincronização: contatos (select/insert/update) ---
    if (q.includes('from inbox_contatos') && q.includes('identificador_externo = $1')) {
      return db.inbox_contatos
        .filter((c) => c.canal === 'motos' && c.identificador_externo === p[0])
        .map(copia);
    }
    if (q.startsWith('insert into inbox_contatos')) {
      const row = { id: ++seq.inbox_contatos, nome: p[0], canal: 'motos',
        identificador_externo: p[1], origem: 'motos', dados: json(p[2]),
        criado_em: '2026-12-27T00:00:00Z' };
      db.inbox_contatos.push(row);
      return [{ id: row.id }];
    }
    if (q.startsWith('update inbox_contatos set nome')) {
      const row = db.inbox_contatos.find((c) => c.id === p[0]);
      if (row) row.nome = p[1];
      return row ? [{ id: row.id }] : [];
    }

    // --- sincronização: upserts idempotentes fonte+origem_id ---
    if (q.startsWith('insert into pedidos')) {
      assert(q.includes('on conflict (fonte, origem_id)'), 'upsert pedidos');
      const [loja_id, canal, valor, comissao, estado, fonte, origem_id, dados] = p;
      const ex = db.pedidos.find((x) => x.fonte === fonte && x.origem_id === origem_id);
      if (ex) {
        Object.assign(ex, { canal, valor, comissao, estado,
          dados: Object.assign({}, ex.dados, json(dados)) });
        return [{ id: ex.id }];
      }
      const row = { id: ++seq.pedidos, loja_id, cliente_id: null,
        produto_id: null, canal, valor, comissao, estado, fonte,
        origem_id, dados: json(dados), criado_em: '2026-12-27T00:00:00Z' };
      db.pedidos.push(row);
      return [{ id: row.id }];
    }
    if (q.startsWith('insert into compras')) {
      assert(q.includes('on conflict (fonte, origem_id)'), 'upsert compras');
      const [fonte, origem_id, fornecedor, estado, valor, prevista_em,
        recebida_em, dados] = p;
      const ex = db.compras.find((x) => x.fonte === fonte && x.origem_id === origem_id);
      if (ex) {
        Object.assign(ex, { fornecedor, estado, valor, prevista_em,
          recebida_em, dados: Object.assign({}, ex.dados, json(dados)) });
        return [{ id: ex.id }];
      }
      const row = { id: ++seq.compras, fonte, origem_id, fornecedor,
        estado, valor, prevista_em, recebida_em, dados: json(dados),
        criado_em: '2026-12-27T00:00:00Z' };
      db.compras.push(row);
      return [{ id: row.id }];
    }

    // --- resumo (antes das listas: group by) ---
    if (q.includes('from pedidos group by estado')) {
      const mapa = {};
      for (const x of db.pedidos) {
        mapa[x.estado] = mapa[x.estado] ||
          { estado: x.estado, total: 0, valor: 0, comissao: 0 };
        mapa[x.estado].total++;
        mapa[x.estado].valor += x.valor || 0;
        mapa[x.estado].comissao += x.comissao || 0;
      }
      return Object.values(mapa);
    }
    if (q.includes('from compras group by estado')) {
      const mapa = {};
      for (const x of db.compras) {
        mapa[x.estado] = mapa[x.estado] || { estado: x.estado, total: 0, valor: 0 };
        mapa[x.estado].total++;
        mapa[x.estado].valor += x.valor || 0;
      }
      return Object.values(mapa);
    }
    if (q.includes('as com_estoque')) {
      const com = db.produtos.filter((x) => x.ativo !== false &&
        x.dados && typeof x.dados.stock === 'number');
      return [{ com_estoque: com.length,
        estoque_baixo: com.filter((x) => x.dados.stock <= p[0]).length,
        sem_estoque: com.filter((x) => x.dados.stock <= 0).length }];
    }

    // --- funil ---
    if (q.includes('from inbox_contatos order by id')) return copia(db.inbox_contatos);
    if (q.includes('from inbox_conversas')) return copia(db.inbox_conversas);
    if (q.includes('select estado, valor, dados from pedidos')) {
      return db.pedidos.map((x) => ({ estado: x.estado, valor: x.valor,
        dados: copia(x.dados) }));
    }

    // --- pedidos: detalhe e lista ---
    if (q.includes('from pedidos p')) {
      const comLoja = (x) => Object.assign(copia(x), {
        loja_nome: x.loja_id === 1 ? 'Motos03' : null,
        cliente_nome_cadastro: null, produto_nome: null });
      if (q.includes('where p.id = $1')) {
        return db.pedidos.filter((x) => x.id === p[0]).map(comLoja);
      }
      let i = 0, estado = '', fonte = '', busca = '';
      if (q.includes('p.estado =')) estado = p[i++];
      if (q.includes('p.fonte =')) fonte = p[i++];
      if (q.includes("dados->>'cliente_nome' ilike")) { busca = String(p[i]).replace(/%/g, '').toLowerCase(); i += 2; }
      const limite = p[i++], desloc = p[i++];
      return db.pedidos
        .filter((x) => (!estado || x.estado === estado) &&
          (!fonte || x.fonte === fonte) &&
          (!busca || [x.dados.cliente_nome, x.dados.numero, x.origem_id, x.canal]
            .some((v) => String(v || '').toLowerCase().includes(busca)) ||
            String(x.id) === busca))
        .sort((a, b) => b.id - a.id).slice(desloc, desloc + limite)
        .map(comLoja);
    }

    // --- compras: lista ---
    if (q.includes('from compras')) {
      let i = 0, estado = '', fonte = '', busca = '';
      if (q.includes('estado =')) estado = p[i++];
      if (q.includes('fonte =')) fonte = p[i++];
      if (q.includes('fornecedor ilike')) busca = String(p[i++]).replace(/%/g, '').toLowerCase();
      const limite = p[i++], desloc = p[i++];
      return db.compras
        .filter((x) => (!estado || x.estado === estado) &&
          (!fonte || x.fonte === fonte) &&
          (!busca || [x.fornecedor, x.dados.numero, x.origem_id]
            .some((v) => String(v || '').toLowerCase().includes(busca))))
        .sort((a, b) => b.id - a.id).slice(desloc, desloc + limite)
        .map(copia);
    }

    // --- estoque ---
    if (q.includes('from produtos')) {
      let i = 0, busca = '', fonte = '';
      if (q.includes('nome ilike')) busca = String(p[i++]).replace(/%/g, '').toLowerCase();
      if (q.includes('fonte =')) fonte = p[i++];
      const limite = p[i++];
      return db.produtos
        .filter((x) => x.dados && typeof x.dados.stock === 'number' &&
          (q.includes('incluir') || x.ativo !== false) &&
          (!busca || x.nome.toLowerCase().includes(busca) ||
            x.categoria.toLowerCase().includes(busca)) &&
          (!fonte || x.fonte === fonte))
        .sort((a, b) => a.dados.stock - b.dados.stock).slice(0, limite)
        .map((x) => ({ id: x.id, nome: x.nome, categoria: x.categoria,
          preco: x.preco, fonte: x.fonte, origem_id: x.origem_id,
          ativo: x.ativo, estoque: x.dados.stock, estoque_minimo: null }));
    }

    throw new Error('SQL falso não conhece a consulta: ' + q.slice(0, 120));
  }
  return { db, sql };
}

const ENV = { ADMIN_TOKEN: 'token-teste' };
function req(caminho, opcoes) {
  const o = opcoes || {};
  const headers = Object.assign({}, o.semToken ? {} :
    { 'x-admin-token': 'token-teste' }, o.headers || {});
  if (o.corpo !== undefined) headers['Content-Type'] = 'application/json';
  return new Request('http://localhost' + caminho, {
    method: o.metodo || 'GET', headers,
    body: o.corpo !== undefined ? JSON.stringify(o.corpo) : o.corpoBruto,
  });
}

// Fixtures no formato order_headers/purchase_orders (campos em inglês,
// como nas outras tabelas da motos03-api) + dado pessoal que NÃO pode
// ser copiado.
const PEDIDOS_MOTOS = [
  { id: 501, number: 'PED-501', status: 'delivered', total: '29990.00',
    customer_id: 77, customer_name: 'Bruno Cliente',
    customer_phone: '5511888888888', customer_email: 'bruno@exemplo.com',
    channel: 'loja', created_at: '2026-12-20T12:00:00Z',
    items: [{ product_id: 100000, name: 'Volt R1', quantity: 1, price: 29990 }] },
  { id: 502, number: 'PED-502', status: 'pending', total: 17058.33,
    customer_id: 78, customer_name: 'Carla Cliente', channel: 'loja',
    items: [{ product_id: 100231, name: 'S8 Peak', quantity: 1, price: 17058.33 }] },
  { status: 'pending', total: 10 }, // sem id: ignorado, não grava
];
const COMPRAS_MOTOS = [
  { id: 900, number: 'OC-900', status: 'received', total: '20000',
    supplier_id: 5, supplier_name: 'Fornecedor Alfa',
    expected_date: '2026-12-22', received_at: '2026-12-23T09:00:00Z',
    items: [{ name: 'Volt R1', quantity: 1, price: 20000 }] },
  { id: 901, status: 'ordered', total: 5000, supplier_name: 'Fornecedor Beta' },
];
const CONTATOS_MOTOS = [
  { id: 77, name: 'Bruno Cliente', phone: '5511888888888', email: 'bruno@exemplo.com' },
  { id: 78, name: 'Carla Cliente' },
  { name: 'Sem id' },
];

(async () => {
  await ok('mapearPedidoMotos: estado/valor/cliente, sem dado pessoal', () => {
    const p = erp.mapearPedidoMotos(PEDIDOS_MOTOS[0]);
    assert.strictEqual(p.fonte, 'motos03');
    assert.strictEqual(p.origem_id, '501');
    assert.strictEqual(p.estado, 'entregue');
    assert.strictEqual(p.valor, 29990);
    assert.strictEqual(p.dados.cliente_nome, 'Bruno Cliente');
    assert.strictEqual(p.dados.cliente_origem_id, '77');
    assert.strictEqual(p.dados.itens[0].nome, 'Volt R1');
    const tudo = JSON.stringify(p);
    assert(!tudo.includes('5511888888888'), 'telefone não pode ser copiado');
    assert(!tudo.includes('bruno@exemplo.com'), 'e-mail não pode ser copiado');
    assert.strictEqual(erp.mapearPedidoMotos({ id: 1, status: 'shipped' }).estado, 'enviado');
    assert.strictEqual(erp.mapearPedidoMotos({ id: 1, status: 'cancelled' }).estado, 'cancelado');
    assert.strictEqual(erp.mapearPedidoMotos({ id: 1, status: '???' }).estado, 'novo');
    assert.strictEqual(erp.mapearPedidoMotos({ id: 1, status: 'Pago' }).estado, 'confirmado');
  });

  await ok('mapearCompraMotos: fornecedor/estado/datas', () => {
    const c = erp.mapearCompraMotos(COMPRAS_MOTOS[0]);
    assert.strictEqual(c.origem_id, '900');
    assert.strictEqual(c.fornecedor, 'Fornecedor Alfa');
    assert.strictEqual(c.estado, 'recebida');
    assert.strictEqual(c.valor, 20000);
    assert.strictEqual(c.prevista_em, '2026-12-22');
    assert.strictEqual(erp.mapearCompraMotos(COMPRAS_MOTOS[1]).estado, 'pedida');
    assert.strictEqual(erp.mapearCompraMotos({ id: 2, status: 'partial' }).estado, 'parcial');
  });

  await ok('etapaFunil: novo/contato/pedido/cliente; cancelado não promove', () => {
    assert.strictEqual(erp.etapaFunil({}, [], []), 'novo');
    assert.strictEqual(erp.etapaFunil({}, [{ estado: 'aberta' }], []), 'contato');
    assert.strictEqual(erp.etapaFunil({}, [], [{ estado: 'novo' }]), 'pedido');
    assert.strictEqual(erp.etapaFunil({}, [{ estado: 'aberta' }],
      [{ estado: 'enviado' }]), 'pedido');
    assert.strictEqual(erp.etapaFunil({}, [], [{ estado: 'entregue' }]), 'cliente');
    assert.strictEqual(erp.etapaFunil({}, [{ estado: 'aberta' }],
      [{ estado: 'cancelado' }]), 'contato');
    assert.strictEqual(erp.etapaFunil({ conversas: 2, pedidos: [{ estado: 'entregue' }] }),
      'cliente');
  });

  await ok('db/erp.sql e SQL_ERP: idempotente, sem duplicar pedidos', () => {
    const ddl = fs.readFileSync(path.join(__dirname, '..', 'db', 'erp.sql'), 'utf8');
    for (const trecho of ['alter table pedidos add column if not exists fonte',
      'alter table pedidos add column if not exists origem_id',
      'create table if not exists compras', 'unique (fonte, origem_id)',
      'pedidos_fonte_origem_idx']) {
      assert(ddl.includes(trecho), 'erp.sql: ' + trecho);
      assert(erp.SQL_ERP.includes(trecho.replace('add column if not exists fonte',
        'add column if not exists fonte')), 'SQL_ERP: ' + trecho);
    }
    assert(!/drop table|delete from/i.test(ddl), 'DDL nunca apaga');
  });

  const banco = criarBancoFalso();
  const api = erp.criarErp({ sql: banco.sql });

  await ok('rota fora do ERP devolve null; sem token 401; sem ADMIN_TOKEN 503', async () => {
    assert.strictEqual(await api.tratar(req('/api/outra-coisa'), ENV), null);
    const r401 = await api.tratar(req('/api/dinka02/erp/pedidos', { semToken: true }), ENV);
    assert.strictEqual(r401.status, 401);
    assert((await r401.json()).erro.includes('Token Admin'));
    const rBearer = await api.tratar(req('/api/dinka02/erp/pedidos',
      { semToken: true, headers: { Authorization: 'Bearer token-teste' } }), ENV);
    assert.strictEqual(rBearer.status, 200);
    const r503 = await api.tratar(req('/api/dinka02/erp/pedidos'), {});
    assert.strictEqual(r503.status, 503);
  });

  await ok('sincronizar-motos com corpo: grava e rodar 2x não duplica', async () => {
    const corpo = { pedidos: PEDIDOS_MOTOS, compras: COMPRAS_MOTOS,
      contatos: CONTATOS_MOTOS };
    const r1 = await api.tratar(req('/api/dinka02/erp/sincronizar-motos',
      { metodo: 'POST', corpo }), ENV);
    assert.strictEqual(r1.status, 200, await r1.clone().text());
    const j1 = await r1.json();
    assert.strictEqual(j1.modo, 'corpo');
    assert.deepStrictEqual(j1.pedidos, { recebidos: 3, gravados: 2, ignorados: 1 });
    assert.deepStrictEqual(j1.compras, { recebidos: 2, gravados: 2, ignorados: 0 });
    assert.deepStrictEqual(j1.contatos, { recebidos: 3, gravados: 2, novos: 2, ignorados: 1 });
    assert.strictEqual(banco.db.pedidos.length, 2);
    assert.strictEqual(banco.db.compras.length, 2);
    // Pedido ligado ao contato sincronizado; contato sem telefone/e-mail.
    const bruno = banco.db.inbox_contatos.find((c) => c.identificador_externo === 'motos:77');
    assert(bruno && bruno.nome === 'Bruno Cliente');
    assert(!JSON.stringify(bruno).includes('5511888888888'));
    assert.strictEqual(banco.db.pedidos[0].dados.contato_id, bruno.id);

    const r2 = await api.tratar(req('/api/dinka02/erp/sincronizar-motos',
      { metodo: 'POST', corpo }), ENV);
    const j2 = await r2.json();
    assert.strictEqual(j2.contatos.novos, 0);
    assert.strictEqual(banco.db.pedidos.length, 2, '2ª rodada não duplica pedido');
    assert.strictEqual(banco.db.compras.length, 2, '2ª rodada não duplica compra');
    assert.strictEqual(banco.db.inbox_contatos.length, 3, '2ª rodada não duplica contato');
  });

  await ok('pedidos: lista com filtro estado/busca e detalhe; 404', async () => {
    const lista = await (await api.tratar(
      req('/api/dinka02/erp/pedidos?estado=entregue'), ENV)).json();
    assert.strictEqual(lista.total, 1);
    assert.strictEqual(lista.pedidos[0].origem_id, '501');
    assert.strictEqual(lista.pedidos[0].loja_nome, 'Motos03');
    const busca = await (await api.tratar(
      req('/api/dinka02/erp/pedidos?busca=carla'), ENV)).json();
    assert.strictEqual(busca.total, 1);
    assert.strictEqual(busca.pedidos[0].dados.cliente_nome, 'Carla Cliente');
    const detalhe = await (await api.tratar(
      req('/api/dinka02/erp/pedidos/' + lista.pedidos[0].id), ENV)).json();
    assert.strictEqual(detalhe.pedido.dados.numero, 'PED-501');
    const r404 = await api.tratar(req('/api/dinka02/erp/pedidos/9999'), ENV);
    assert.strictEqual(r404.status, 404);
    assert((await r404.json()).erro.includes('não encontrado'));
    const r400 = await api.tratar(req('/api/dinka02/erp/pedidos?estado=xpto'), ENV);
    assert.strictEqual(r400.status, 400);
  });

  await ok('estoque: dados.stock com alerta baixo/sem estoque', async () => {
    const j = await (await api.tratar(req('/api/dinka02/erp/estoque'), ENV)).json();
    assert.strictEqual(j.total, 3, 'produto sem stock fica fora');
    assert.strictEqual(j.sem_estoque, 1);
    assert.strictEqual(j.estoque_baixo, 1);
    assert.strictEqual(j.itens[0].alerta, 'sem_estoque');
    assert.strictEqual(j.itens.find((i) => i.nome === 'Volt R1').alerta, 'estoque_baixo');
    assert.strictEqual(j.itens.find((i) => i.nome === 'S8 Peak').alerta, null);
    const j0 = await (await api.tratar(
      req('/api/dinka02/erp/estoque?limite_baixo=0'), ENV)).json();
    assert.strictEqual(j0.estoque_baixo, 0);
  });

  await ok('compras e resumo: contagens/valores por estado', async () => {
    const compras = await (await api.tratar(
      req('/api/dinka02/erp/compras?busca=alfa'), ENV)).json();
    assert.strictEqual(compras.total, 1);
    assert.strictEqual(compras.compras[0].estado, 'recebida');
    const resumo = await (await api.tratar(
      req('/api/dinka02/erp/resumo'), ENV)).json();
    assert.strictEqual(resumo.totais.pedidos, 2);
    assert.strictEqual(resumo.totais.pedidos_abertos, 1);
    assert.strictEqual(resumo.totais.valor_pedidos, 29990 + 17058.33);
    assert.strictEqual(resumo.totais.compras, 2);
    assert.strictEqual(resumo.totais.valor_compras, 25000);
    assert.strictEqual(resumo.estoque.sem_estoque, 1);
    assert(resumo.pedidos_por_estado.some((r) => r.estado === 'entregue' && r.total === 1));
  });

  await ok('funil: Ana contato, Bruno cliente, Carla pedido', async () => {
    const j = await (await api.tratar(req('/api/dinka02/crm/funil'), ENV)).json();
    assert.strictEqual(j.total_contatos, 3);
    assert.deepStrictEqual(j.contagens,
      { novo: 0, contato: 1, pedido: 1, cliente: 1 });
    assert.strictEqual(j.etapas.contato[0].nome, 'Ana');
    assert.strictEqual(j.etapas.cliente[0].nome, 'Bruno Cliente');
    assert.strictEqual(j.etapas.cliente[0].valor_pedidos, 29990);
    assert.strictEqual(j.etapas.pedido[0].nome, 'Carla Cliente');
    const r401 = await api.tratar(req('/api/dinka02/crm/funil', { semToken: true }), ENV);
    assert.strictEqual(r401.status, 401);
  });

  await ok('sincronizar sem corpo e sem binding/token: 422 dizendo o que falta', async () => {
    const r = await api.tratar(req('/api/dinka02/erp/sincronizar-motos',
      { metodo: 'POST', corpo: {} }), ENV);
    assert.strictEqual(r.status, 422);
    const { erro } = await r.json();
    assert(erro.includes('MOTOS_ADMIN_TOKEN'), erro);
    assert(erro.includes('API_MOTOS03'), erro);
    // Só um dos dois também é 422, nomeando só o que falta.
    const r2 = await api.tratar(req('/api/dinka02/erp/sincronizar-motos',
      { metodo: 'POST', corpo: {} }),
      { ADMIN_TOKEN: 'token-teste', MOTOS_ADMIN_TOKEN: 'x' });
    assert.strictEqual(r2.status, 422);
    const erro2 = (await r2.json()).erro;
    assert(erro2.includes('API_MOTOS03') && !erro2.includes('MOTOS_ADMIN_TOKEN (secret'), erro2);
  });

  await ok('sincronizar sem corpo com binding: busca order_headers/purchase_orders', async () => {
    const chamadas = [];
    const env = { ADMIN_TOKEN: 'token-teste', MOTOS_ADMIN_TOKEN: 'token-motos',
      API_MOTOS03: { fetch: async (url, opcoes) => {
        chamadas.push({ url, token: opcoes.headers['x-admin-token'] });
        const dados = url.endsWith('order_headers') ? PEDIDOS_MOTOS.slice(0, 2)
          : COMPRAS_MOTOS;
        return { ok: true, status: 200, text: async () => JSON.stringify(dados) };
      } } };
    const r = await api.tratar(req('/api/dinka02/erp/sincronizar-motos',
      { metodo: 'POST' }), env);
    assert.strictEqual(r.status, 200, await r.clone().text());
    const j = await r.json();
    assert.strictEqual(j.modo, 'binding');
    assert.strictEqual(j.pedidos.gravados, 2);
    assert.strictEqual(chamadas.length, 2);
    assert(chamadas.every((c) => c.token === 'token-motos'));
    assert(chamadas.some((c) => c.url.endsWith('/api/dados/order_headers')));
    assert(chamadas.some((c) => c.url.endsWith('/api/dados/purchase_orders')));
    assert.strictEqual(banco.db.pedidos.length, 2, 'binding também é idempotente');
  });

  console.log('\n' + passou + ' testes passaram.');
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
