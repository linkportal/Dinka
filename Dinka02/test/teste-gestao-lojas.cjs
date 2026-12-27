'use strict';
const assert = require('assert');
const { criarGestaoLojas, TABELAS_MOTOS, limparSensivel } =
  require('../api/gestao-lojas.cjs');

let passou = 0;
const ok = (nome, cond) => { assert(cond, nome); passou++; console.log('ok -', nome); };

ok('limparSensivel remove credencial/token/senha',
  JSON.stringify(limparSensivel({ a: 1, credentials: { api_key: 'x' },
    nested: [{ token: 'y', nome: 'n' }] })) ===
  JSON.stringify({ a: 1, nested: [{ nome: 'n' }] }));
ok('tabelas motos inclui produtos/pedidos/clientes/financeiro',
  ['product_items', 'product_variants', 'product_skus', 'order_headers',
   'contacts', 'purchase_orders', 'finance_transactions', 'channel_sites']
    .every((t) => TABELAS_MOTOS.includes(t)));

const consultas = [];
const sqlFalso = async (env, q, params) => {
  consultas.push({ q, params });
  if (q.includes('group by tabela'))
    return [{ tabela: 'product_items', registros: 2, sincronizado_em: null }];
  return [];
};
let produtoOrigem = { id: 7, name: 'Volt Teste', price: 100, stock: 3,
  status: 'active', store_code: 'moto', media: [{ url: 'https://x/y.jpg' }] };
const chamadasMotos = [];
const env = { ADMIN_TOKEN: 'adm', MOTOS_ADMIN_TOKEN: 'motos',
  API_MOTOS03: { fetch: async (url, init) => {
    chamadasMotos.push({ url, init });
    const caminho = new URL(url).pathname;
    let dados = {};
    if (caminho === '/api/invoke/admin-backup')
      dados = { payload: { tables: { product_items: [produtoOrigem],
        channel_sites: [{ id: 1, credentials: { api_key: 'segredo' } }] } } };
    else if (caminho === '/api/dados/product_items')
      dados = [produtoOrigem];
    else if (caminho.startsWith('/api/dados/')) dados = [];
    else if (caminho === '/api/invoke/manage-products') {
      const corpo = JSON.parse(init.body);
      if (corpo.action === 'update_product')
        produtoOrigem = Object.assign({}, produtoOrigem, corpo.product);
      dados = { ok: true, id: 7 };
    }
    return new Response(JSON.stringify(dados),
      { status: 200, headers: { 'Content-Type': 'application/json' } });
  } } };
const api = criarGestaoLojas({ sql: sqlFalso });
const req = (metodo, caminho, corpo, token) => new Request(
  'http://localhost' + caminho, { method: metodo,
    headers: token === false ? {} : { 'X-Admin-Token': 'adm' },
    body: corpo === undefined ? undefined : JSON.stringify(corpo) });

(async () => {
  let r = await api.tratar(req('GET', '/api/dinka02/gestao-lojas/resumo', undefined, false), env);
  ok('sem token 401', r.status === 401);
  r = await api.tratar(req('POST', '/api/dinka02/gestao-lojas/sincronizar', { parte: 3 }), env);
  const sinc = await r.json();
  ok('sincronizar parte 3 grava espelho', r.status === 200 && sinc.contagens.product_items === 1);
  ok('espelho sem segredo de channel_sites',
    !JSON.stringify(consultas).includes('segredo'));
  r = await api.tratar(req('GET', '/api/dinka02/gestao-lojas/produto/7'), env);
  const det = await r.json();
  ok('detalhe produto com imagem', det.produto.media[0].url.includes('y.jpg'));
  r = await api.tratar(req('POST', '/api/dinka02/gestao-lojas/produto',
    { id: 7, product: { name: 'Volt Teste 2', price: 120, store_code: 'moto' } }), env);
  ok('editar produto escreve na origem', r.status === 200 &&
    produtoOrigem.name === 'Volt Teste 2');
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-lojas/registro/channel_sites',
    { acao: 'update', dados: {}, match: { id: 1 } }), env);
  ok('channel_sites não edita por aqui', r.status === 403);
  console.log(passou + ' testes gestao-lojas verdes');
})().catch((e) => { console.error(e); process.exit(1); });
