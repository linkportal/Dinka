// Testes do catálogo multi-loja — sem banco, sem rede.
// Fixtures resumidas de respostas reais conferidas em 27/12/2026:
// motos03 85 itens/45 categorias, kaiross01 /api/products 12,
// invistatop01 /api/properties 8 imóveis exemplos (fixture é só formato).
// Rodar: node test/teste-catalogo.cjs
'use strict';
const assert = require('assert');
const cat = require('../api/catalogo.cjs');
const sinc = require('../api/sincronizar.cjs');

let passou = 0;
function ok(nome, fn) {
  return Promise.resolve().then(fn).then(() => { passou++; console.log('ok -', nome); });
}

// Fixtures reais (resumidas)
const MOTOS_CATS = [
  { id: '133', name: 'Fat-Bikes', brand: 'moto', store_code: 'bike', sort_order: 1, channel_id: null },
  { id: '100', name: 'Urbana', brand: 'moto', store_code: 'bike', sort_order: 1, channel_id: null },
  { id: '166', name: 'Casas', brand: 'imoveis', store_code: 'imoveis', sort_order: 1, channel_id: null },
];
const MOTOS_ITENS = [
  { id: '100231', name: 'S8 Peak 3000W Dual Motor Electric Bike', brand: 'moto',
    category_id: '133', status: 'active', price: '17058.33',
    discount_enabled: false, discount_price: null, stock: 20, store_code: 'bike' },
  { id: '100000', name: 'Volt R1', brand: 'moto', category_id: '100',
    status: 'active', price: '32994', discount_enabled: true,
    discount_price: '29990', stock: 1, store_code: 'moto' },
  { id: '100066', name: 'teste', brand: 'moto', category_id: '999',
    status: 'draft', price: '1', discount_enabled: true,
    discount_price: '0.5', stock: 1000, store_code: 'moto' },
];
const KAIROSS = [
  { id: '4926bba2-59f4-4113-a4a7-e8755e40d35d', name: 'Suporte Magnético de Celular',
    category: 'Automotivo', sub: 'Acessórios internos', price: 39.9,
    oldPrice: 69.9, stock: 500, origin: 'nacional', tag: 'mais-vendido',
    sales: 1105, active: true },
  { id: '3f8878fa-67fb-434d-8bd1-c6c16ac163ed', name: 'Tênis Runner Air Flex',
    category: 'Calçados, roupas e bolsas', sub: 'Moda fitness', price: 219.9,
    oldPrice: 329.9, stock: 57, origin: 'nacional', tag: 'mais-vendido',
    sales: 903, active: true },
];
// Formato real da rota /api/properties (ao vivo: 8 imóveis exemplos).
const INVISTA = [
  { id: 'fixture-formato', title: 'Imóvel (fixture de formato)', location: '—',
    type: 'Apartamento', total_value: 500000, token_price: 1000,
    total_tokens: 500, tokens_sold: 10, tokens_available: 490,
    yield_annual: 12, status: 'active' },
];

function respostaJson(dados, status) {
  return { ok: !status || status < 400, status: status || 200,
    text: async () => JSON.stringify(dados) };
}
function fetchMock(rotas, chamadas) {
  return async (url) => {
    if (chamadas) chamadas.push(url);
    if (!(url in rotas)) return respostaJson({ erro: 'sem rota' }, 404);
    const r = rotas[url];
    return typeof r === 'function' ? r(url) : respostaJson(r);
  };
}
function sqlMock(chamadas) {
  // Assinatura do projeto: sql(env, texto, params)
  return async (env, texto, params) => {
    chamadas.push({ texto, params });
    if (texto.includes('from lojas')) {
      return [{ id: 1, nome: 'Motos03' }, { id: 2, nome: 'Kaiross01' },
        { id: 3, nome: 'Logzz02' }, { id: 4, nome: 'InvistaTop01' },
        { id: 5, nome: 'Casa Prática' }];
    }
    return [];
  };
}
const ROTAS_OK = {
  [cat.FONTES.motos03.produtosUrl]: MOTOS_ITENS,
  [cat.FONTES.motos03.categoriasUrl]: MOTOS_CATS,
  [cat.FONTES.kaiross01.produtosUrl]: KAIROSS,
  [cat.FONTES.invistatop01.produtosUrl]: INVISTA,
};

(async () => {
  await ok('FONTES: URLs reais das lojas, Logzz sem catálogo público, Casa Prática com reserva verificada', () => {
    assert.strictEqual(cat.FONTES.motos03.produtosUrl,
      'https://motos03.linkportal.workers.dev/api/dados/product_items');
    assert.strictEqual(cat.FONTES.kaiross01.produtosUrl,
      'https://kaiross01.linkportal.workers.dev/api/products');
    assert.strictEqual(cat.FONTES.invistatop01.produtosUrl,
      'https://invistatop01.linkportal.workers.dev/api/properties');
    assert.strictEqual(cat.FONTES.invistatop01.base,
      'https://invistatop01.linkportal.workers.dev');
    assert.strictEqual(cat.FONTES.logzz.base,
      'https://logzz02.linkportal.workers.dev');
    assert.strictEqual(cat.FONTES.logzz.produtosUrl, null);
    assert.strictEqual(cat.FONTES.motos03.binding, 'API_MOTOS03');
    assert.strictEqual(cat.FONTES.kaiross01.binding, 'API_KAIROSS01');
    assert.strictEqual(cat.FONTES.invistatop01.binding, 'API_INVISTATOP01');
    assert.strictEqual(cat.FONTES.casapratica01.base,
      'https://casapratica01.linkportal.workers.dev');
    assert.strictEqual(cat.FONTES.casapratica01.binding,
      'API_CASAPRATICA01');
  });

  await ok('SQL_CATEGORIAS: tabela nova com unique fonte+origem_id', () => {
    for (const trecho of ['create table if not exists categorias', 'fonte',
      'origem_id', 'nome', 'departamento', 'loja_id', 'ativo', 'dados',
      'unique (fonte, origem_id)'])
      assert(cat.SQL_CATEGORIAS.includes(trecho), trecho);
  });

  await ok('motos: categoria com departamento=store_code; produto com desconto', () => {
    const c = cat.mapearCategoriaMotos(MOTOS_CATS[0]);
    assert.strictEqual(c.nome, 'Fat-Bikes');
    assert.strictEqual(c.departamento, 'bike');
    const porId = {}; MOTOS_CATS.forEach((x) => { porId[x.id] = cat.mapearCategoriaMotos(x); });
    const p = cat.mapearProdutoMotos(MOTOS_ITENS[1], porId);
    assert.strictEqual(p.preco, 29990);
    assert.strictEqual(p.preco_original, 32994);
    assert.strictEqual(p.categoria, 'Urbana');
    assert.strictEqual(p.dados.departamento, 'bike');
    // Mesmo resultado do mapeador já existente em sincronizar.cjs.
    const antigo = sinc.mapearProdutoMotos(MOTOS_ITENS[1], { '100': 'Urbana' });
    assert.strictEqual(p.preco, antigo.preco);
    assert.strictEqual(p.link_checkout, antigo.link_checkout);
    const draft = cat.mapearProdutoMotos(MOTOS_ITENS[2], porId);
    assert.strictEqual(draft.ativo, false);
  });

  await ok('kaiross: oldPrice vira preco_original; categoria slug sem acento', () => {
    const p = cat.mapearProdutoKaiross(KAIROSS[0]);
    assert.strictEqual(p.preco, 39.9);
    assert.strictEqual(p.preco_original, 69.9);
    assert.strictEqual(p.fonte, 'kaiross01');
    const c = cat.mapearCategoriaKaiross('Calçados, roupas e bolsas', ['Moda fitness']);
    assert.strictEqual(c.origem_id, 'calcados-roupas-e-bolsas');
    assert.deepStrictEqual(c.dados.subcategorias, ['Moda fitness']);
  });

  await ok('logzz: só verificados; Progressiva R$150/comissão 67,50', () => {
    const [a, pr, oa, mac] = sinc.PRODUTOS_LOGZZ_VERIFICADOS.map(cat.mapearProdutoLogzz);
    assert.strictEqual(a.preco, 139.99);
    assert.strictEqual(a.comissao, 56);
    assert.strictEqual(pr.preco, 150);
    assert.strictEqual(pr.comissao, 67.50);
    assert.ok(pr.link_checkout.includes('entrega.logzz.com.br/pay/memknl6wl/'));
    assert.strictEqual(pr.dados.ofertas_alternativas.length, 2);
    assert.strictEqual(oa.preco, null); assert.strictEqual(mac.ativo, false);
    assert.strictEqual(cat.mapearCategoriaLogzz(a).nome, 'casa');
  });

  await ok('invista: preço promovido é a cota, total vai em dados', () => {
    const p = cat.mapearProdutoInvista(INVISTA[0]);
    assert.strictEqual(p.preco, 1000);
    assert.strictEqual(p.dados.total_value, 500000);
    assert.strictEqual(p.categoria, 'Apartamento');
    assert.strictEqual(cat.mapearCategoriaInvista(INVISTA[0]).departamento, 'imóveis');
  });

  await ok('sync completo: contagens por loja/categoria e upserts idempotentes', async () => {
    const chamadasSql = [];
    const r = await cat.sincronizarCatalogo({
      sql: sqlMock(chamadasSql), fetchImpl: fetchMock(ROTAS_OK), env: {},
      produtosLogzz: sinc.PRODUTOS_LOGZZ_VERIFICADOS,
    });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.strictEqual(r.fontes.motos03.produtos, 3);
    assert.strictEqual(r.fontes.motos03.produtos_ativos, 2);
    assert.strictEqual(r.fontes.motos03.categorias, 3);
    assert.strictEqual(r.fontes.motos03.por_categoria['Fat-Bikes'], 1);
    assert.strictEqual(r.fontes.kaiross01.produtos, 2);
    assert.strictEqual(r.fontes.kaiross01.categorias, 2);
    assert.strictEqual(r.fontes.logzz.produtos, 4);
    assert.strictEqual(r.fontes.logzz.categorias, 4); // casa, beleza, saúde, moda
    assert.strictEqual(r.fontes.invistatop01.produtos, 1);
    // Casa Prática: site sem catálogo no mock -> reserva verificada
    // (Aspirador + Progressiva), categorias casa/beleza.
    assert.strictEqual(r.fontes.casapratica01.produtos, 2);
    assert.strictEqual(r.fontes.casapratica01.categorias, 2);
    assert.strictEqual(r.totais.produtos, 12);
    assert.strictEqual(r.totais.categorias, 12);
    // DDL + upserts EM LOTE com on conflict (rodar de novo não
    // duplica; lote evita o limite de subrequests do Worker).
    assert(chamadasSql[0].texto.includes('create table if not exists categorias'));
    const ups = chamadasSql.filter((c) => c.texto.includes('insert into'));
    assert.strictEqual(ups.length, 10); // 5 fontes x categorias/produtos
    assert(ups.every((c) => c.texto.includes('on conflict (fonte, origem_id)')));
    assert(ups.every((c) => c.texto.includes('jsonb_to_recordset')));
    const linhasLote = ups.reduce(
      (s, c) => s + JSON.parse(c.params[0]).length, 0);
    assert.strictEqual(linhasLote, 24);
    // loja_id resolvido pelo nome da loja.
    const prodMotos = ups.find((c) => c.texto.includes('insert into produtos') &&
      JSON.parse(c.params[0])[0].fonte === 'motos03');
    assert.strictEqual(JSON.parse(prodMotos.params[0])[0].loja_id, 1);
    // Segunda rodada: mesmas contagens.
    const r2 = await cat.sincronizarCatalogo({
      sql: sqlMock([]), fetchImpl: fetchMock(ROTAS_OK), env: {},
      produtosLogzz: sinc.PRODUTOS_LOGZZ_VERIFICADOS,
    });
    assert.deepStrictEqual(r2.totais, r.totais);
  });

  await ok('sync: erro numa fonte não derruba as outras', async () => {
    const rotas = Object.assign({}, ROTAS_OK, {
      [cat.FONTES.kaiross01.produtosUrl]: () => respostaJson({ erro: 'x' }, 500),
      [cat.FONTES.invistatop01.produtosUrl]: [], // fonte vazia não derruba as outras
    });
    const r = await cat.sincronizarCatalogo({
      sql: sqlMock([]), fetchImpl: fetchMock(rotas), env: {},
      produtosLogzz: sinc.PRODUTOS_LOGZZ_VERIFICADOS,
    });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.erros.length, 1);
    assert.strictEqual(r.erros[0].fonte, 'kaiross01');
    assert.strictEqual(r.fontes.motos03.produtos, 3);
    assert.strictEqual(r.fontes.logzz.produtos, 4);
    assert.strictEqual(r.fontes.invistatop01.produtos, 0);
    assert.strictEqual(r.fontes.invistatop01.categorias, 0);
  });

  await ok('sync: HTML no lugar de JSON vira erro claro da fonte', async () => {
    const rotas = Object.assign({}, ROTAS_OK, {
      [cat.FONTES.kaiross01.produtosUrl]: () => ({
        ok: true, status: 200, text: async () => '<!doctype html><html>Admin</html>' }),
    });
    const r = await cat.sincronizarCatalogo({
      sql: sqlMock([]), fetchImpl: fetchMock(rotas), env: {}, fontes: ['kaiross01'],
    });
    assert(r.erros[0].erro.includes('não-JSON'), r.erros[0].erro);
  });

  await ok('sync: service binding API_MOTOS03 tem preferência no Motos03', async () => {
    const viaFetch = [];
    const viaBinding = [];
    const env = { API_MOTOS03: { fetch: async (url) => {
      viaBinding.push(url);
      return respostaJson(url.endsWith('product_items') ? MOTOS_ITENS : MOTOS_CATS);
    } } };
    const r = await cat.sincronizarCatalogo({
      sql: sqlMock([]), fetchImpl: fetchMock(ROTAS_OK, viaFetch), env,
      produtosLogzz: sinc.PRODUTOS_LOGZZ_VERIFICADOS,
    });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.strictEqual(viaBinding.length, 2);
    assert(!viaFetch.some((u) => u.includes('motos03.linkportal')), viaFetch.join(','));
  });

  console.log('\n' + passou + ' testes passaram.');
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
