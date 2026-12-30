'use strict';
// Gestão das outras lojas (Kaiross01/Logzz02/Casa Prática/
// InvistaTop01): origens
// falsas em memória imitando a API genérica (kaiross/logzz) e as
// rotas de negócio do InvistaTop01; espelho em SQL falso.
// Nenhuma chamada real, nenhum token de verdade.
const assert = require('assert');
const { criarGestaoOutrasLojas, LOJAS, slug, slugCurtoCasa,
  juntarMargemCasa, dadosParaOrigemCasaPratica } =
  require('../api/gestao-outras-lojas.cjs');

let passou = 0;
const ok = (nome, cond) => {
  assert(cond, nome); passou++; console.log('ok -', nome);
};

ok('lojas e bindings/secrets', LOJAS.kaiross01.binding === 'API_KAIROSS01' &&
  LOJAS.logzz02.binding === 'API_LOGZZ02' &&
  LOJAS.invistatop01.secret === 'INVISTATOP_ADMIN_TOKEN' &&
  !LOJAS.logzz02.tabelas.includes('settings'));
ok('slug de categoria', slug('Saúde & Ação') === 'saude-acao');
ok('slug curto casa (checkout/prefixo)',
  slugCurtoCasa('aspirador-de-po', 'https://x/checkout?produto=aspirador') === 'aspirador' &&
  slugCurtoCasa('progressiva-vegetal', '') === 'progressiva' &&
  slugCurtoCasa('outro', '') === 'outro');
ok('dados p/ origem casa sem coluna de código',
  !('codigo_produto' in dadosParaOrigemCasaPratica(
    { nome: 'Aspirador', slug: 'aspirador', codigo_produto: 'hash-x' })) &&
  !('codigo_logzz' in dadosParaOrigemCasaPratica(
    { nome: 'Aspirador', codigo_logzz: 'hash-x' })));
ok('margem join por slug curto (afiliado = comissão)',
  (() => { const [p] = juntarMargemCasa(
    [{ slug: 'aspirador-de-po', codigo_slug: 'aspirador',
       nome: 'Aspirador', preco: 139.99 }],
    [{ slug: 'aspirador', produto: 'Aspirador', preco: 139.99,
       comissao: 56, tipo_venda: 'afiliado' }]);
    return p.margem === 56 && Math.abs(p.margem_percentual - 40) < 0.01; })());

// ---- espelho falso ----
const consultas = [];
const espelho = new Map(); // loja|tabela -> Map origem_id -> dados
const sqlFalso = async (env, q, params) => {
  consultas.push({ q, params });
  if (q.includes('group by tabela')) {
    const rows = [];
    for (const [chave, mapa] of espelho) {
      const [loja, tabela] = chave.split('|');
      if (loja === params[0])
        rows.push({ tabela, registros: mapa.size, sincronizado_em: null });
    }
    return rows;
  }
  if (q.startsWith('\ncreate table') || q.includes('create table if not exists'))
    return [];
  if (q.includes('insert into espelho_outras_lojas')) {
    const [loja, tabela, json] = params;
    const chave = loja + '|' + tabela;
    if (!espelho.has(chave)) espelho.set(chave, new Map());
    for (const x of JSON.parse(json))
      espelho.get(chave).set(x.origem_id, x.dados);
    return [];
  }
  if (q.includes('delete from espelho_outras_lojas')) {
    const [loja, tabela, json] = params;
    const vivos = new Set(JSON.parse(json).map((x) => x.origem_id));
    const mapa = espelho.get(loja + '|' + tabela);
    if (mapa) for (const id of [...mapa.keys()])
      if (!vivos.has(id)) mapa.delete(id);
    return [];
  }
  if (q.includes('from espelho_outras_lojas')) {
    const [loja, tabela, busca] = params;
    const mapa = espelho.get(loja + '|' + tabela) || new Map();
    return [...mapa.entries()]
      .filter(([, d]) => !busca ||
        JSON.stringify(d).toLowerCase().includes(busca))
      .map(([origem_id, dados]) => ({ origem_id, dados }));
  }
  return [];
};

// ---- origens falsas ----
function origemGenerica(tabelas, tokenEsperado) {
  const chamadas = [];
  return { chamadas, fetch: async (url, init) => {
    chamadas.push({ url, init });
    const u = new URL(url);
    const resp = (status, dados) => new Response(JSON.stringify(dados),
      { status, headers: { 'Content-Type': 'application/json' } });
    if (init.headers['X-Admin-Token'] !== tokenEsperado)
      return resp(401, { erro: 'token inválido' });
    const m = u.pathname.match(/^\/api\/dados\/([a-z_]+)$/);
    if (!m || !tabelas[m[1]]) return resp(404, { erro: 'tabela?' });
    const linhas = tabelas[m[1]];
    if (init.method === 'GET') {
      const id = u.searchParams.get('id');
      return resp(200, id
        ? linhas.filter((l) => String(l.id) === id) : linhas);
    }
    const casaMatch = (l, match) => Object.entries(match || {})
      .every(([k, v]) => String(l[k]) === String(v));
    const corpo = JSON.parse(init.body);
    if (corpo.acao === 'insert') {
      const linha = Object.assign({ id: 'novo-' + (linhas.length + 1) },
        corpo.dados);
      linhas.push(linha); return resp(200, [linha]);
    }
    if (corpo.acao === 'update') {
      const linha = linhas.find((l) => casaMatch(l, corpo.match));
      if (linha) Object.assign(linha, corpo.dados);
      return resp(200, linha ? [linha] : []);
    }
    if (corpo.acao === 'delete') {
      const i = linhas.findIndex((l) => casaMatch(l, corpo.match));
      if (i >= 0) linhas.splice(i, 1);
      return resp(200, []);
    }
    return resp(400, { erro: 'ação?' });
  } };
}
const kairossTabelas = {
  products: [{ id: 'p1', name: 'Aspirador', price_cents: 13999,
    stock: 5, active: true }],
  categories: [{ id: 'c1', name: 'Casa', slug: 'casa' }],
  coupons: [], orders: [{ id: 'o1', status: 'paid', total_cents: 13999 }],
  requests: [], tickets: [],
};
const logzzTabelas = {
  produtos: [{ id: 1, nome: 'Progressiva Vegetal', preco: 150,
    categoria: 'Beleza', ativo: true }],
  links_afiliado: [], vendas: [{ id: 9, valor: 150, comissao_valor: 67.5 }],
  comissoes: [], configuracao_empresa: [{ id: 1, nome: 'Casa Prática' }],
};
const imoveis = [{ id: 'im1', title: 'Casa (exemplo)', type: 'residential',
  status: 'active', total_value: 500000, token_price: 100,
  total_tokens: 5000, tokens_sold: 10, yield_annual: 12,
  term_months: 60, location: 'SP', description: '', image_url: '' }];
const invistaChamadas = [];
const invistaFetch = async (url, init) => {
  invistaChamadas.push({ url, init });
  const u = new URL(url);
  const resp = (status, dados) => new Response(JSON.stringify(dados),
    { status, headers: { 'Content-Type': 'application/json' } });
  if (init.headers.Authorization !== 'Bearer tok-invista')
    return resp(401, { erro: 'Token inválido' });
  if (u.pathname === '/api/dados/properties') return resp(200, imoveis);
  if (u.pathname === '/api/admin/properties' && init.method === 'POST') {
    const novo = Object.assign({ id: 'im2' }, JSON.parse(init.body));
    imoveis.push(novo); return resp(201, novo);
  }
  const mIm = u.pathname.match(/^\/api\/admin\/properties\/(.+)$/);
  if (mIm && init.method === 'PUT') {
    const im = imoveis.find((x) => x.id === mIm[1]);
    Object.assign(im, JSON.parse(init.body)); return resp(200, im);
  }
  if (mIm && init.method === 'DELETE') {
    const im = imoveis.find((x) => x.id === mIm[1]);
    if (u.searchParams.get('definitivo') === '1')
      imoveis.splice(imoveis.indexOf(im), 1);
    else im.status = 'inactive';
    return resp(200, { success: true, excluido: false });
  }
  if (mIm && init.method === 'GET')
    return resp(200, imoveis.find((x) => x.id === mIm[1]));
  const mLista = u.pathname.match(/^\/api\/admin\/([a-z]+)$/);
  if (mLista && init.method === 'GET') {
    const dados = mLista[1] === 'users'
      ? [{ id: 'u1', name: 'Cliente', email: 'c@exemplo.invalid' }]
      : mLista[1] === 'withdrawals'
        ? [{ id: 'w1', type: 'withdrawal', status: 'pending', amount: -50 }]
        : [];
    return resp(200, { [mLista[1]]: dados, total: dados.length,
      page: 1, pages: 1 });
  }
  const mSaque = u.pathname.match(/^\/api\/admin\/withdrawals\/(.+)$/);
  if (mSaque && init.method === 'PUT')
    return resp(200, { success: true,
      status: JSON.parse(init.body).status });
  return resp(404, { erro: 'rota?' });
};

const casaTabelas = {
  produtos: [{ id: 1, slug: 'aspirador-de-po-portatil',
    nome: 'Aspirador', descricao: 'd', preco: '139.99',
    frete_gratis: true, pagamento: 'na entrega',
    checkout_url: 'https://x/checkout?produto=aspirador',
    ativo: true, ordem: 1 }],
  loja_config: [{ chave: 'nome_loja', valor: 'Casa Prática' },
    { chave: 'api_token', valor: 'nao-pode-vazar' }],
  margem_produtos: [{ id: 1, slug: 'aspirador',
    produto: 'Aspirador', preco: 139.99, comissao: 56,
    tipo_venda: 'afiliado' }],
  pedidos_casa: [{ id: 7, produto_nome: 'Aspirador',
    cliente_nome: 'Cliente Teste', valor: 139.99,
    estado: 'novo' }],
};
// Origem Casa real (v1.7.1): código mora na configurar dela;
// AdminCasa.produtos devolve só o estado sem valor e
// Api.salvarCodigo testa/salva (aqui: aceita código "hash-*").
const codigosCasa = { aspirador: true };
const casaChamadasObjeto = [];
const casaGenerica = origemGenerica(casaTabelas, 'tok-casa');
const casa = { fetch: async (url, init) => {
  const u = new URL(url);
  const resp = (status, dados) => new Response(JSON.stringify(dados),
    { status, headers: { 'Content-Type': 'application/json' } });
  if (u.pathname.startsWith('/api/objeto/')) {
    if (init.headers['X-Admin-Token'] !== 'tok-casa')
      return resp(401, { erro: 'token inválido' });
    const corpo = JSON.parse(init.body || '{}');
    casaChamadasObjeto.push({ rota: u.pathname, corpo });
    if (u.pathname === '/api/objeto/AdminCasa/produtos')
      return resp(200, { ok: true, resultado:
        casaTabelas.produtos.map((p) => Object.assign({}, p, {
          codigo_slug: 'aspirador',
          codigo_configurado: Boolean(codigosCasa.aspirador) })) });
    if (u.pathname === '/api/objeto/Api/salvarCodigo') {
      const aceito = String(corpo.codigo || '').startsWith('hash-');
      if (aceito) codigosCasa[corpo.produto] = true;
      return resp(200, { ok: true, resultado: aceito
        ? { ok: true, aceito: true, salvo: true,
            mensagem: 'Codigo aceito.' }
        : { ok: false, aceito: false, salvo: false,
            mensagem: 'Produto não encontrado.' } });
    }
    return resp(404, { erro: 'objeto?' });
  }
  return casaGenerica.fetch(url, init);
} };
const kaiross = origemGenerica(kairossTabelas, 'tok-kaiross');
const logzz = origemGenerica(logzzTabelas, 'tok-logzz');
const env = { ADMIN_TOKEN: 'adm',
  KAIROSS_ADMIN_TOKEN: 'tok-kaiross', LOGZZ_ADMIN_TOKEN: 'tok-logzz',
  INVISTATOP_ADMIN_TOKEN: 'tok-invista',
  CASAPRATICA_ADMIN_TOKEN: 'tok-casa',
  API_KAIROSS01: kaiross, API_LOGZZ02: logzz,
  API_CASAPRATICA01: casa,
  API_INVISTATOP01: { fetch: invistaFetch } };
const api = criarGestaoOutrasLojas({ sql: sqlFalso });
const req = (metodo, caminho, corpo, token) => new Request(
  'http://localhost' + caminho, { method: metodo,
    headers: token === false ? {} : { 'X-Admin-Token': 'adm' },
    body: corpo === undefined ? undefined : JSON.stringify(corpo) });

(async () => {
  let r = await api.tratar(
    req('GET', '/api/dinka02/gestao-outras/lojas', undefined, false), env);
  ok('sem token Dinka02 401', r.status === 401);

  r = await api.tratar(req('GET', '/api/dinka02/gestao-outras/lojas'), env);
  const lojas = (await r.json()).lojas;
  const metaCasa = lojas.find((l) => l.loja === 'casapratica01');
  ok('lojas lista 4 (Casa Prática leitura pública + assuntos)',
    lojas.length === 4 &&
    lojas.every((l) => l.token_configurado) &&
    metaCasa.leitura_publica &&
    metaCasa.pedidos === 'pedidos_casa' &&
    metaCasa.assuntos.map((a) => a.tabela).join(',') ===
      'produtos,loja_config,margem_produtos,pedidos_casa' &&
    !JSON.stringify(lojas).includes('tok-'));

  // Kaiross: sincronizar + produto/categoria/pedido CRUD na origem.
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/kaiross01/sincronizar', {}), env);
  let d = await r.json();
  ok('kaiross sincronizar espelha products/orders',
    r.status === 200 && d.contagens.products === 1 &&
    d.contagens.orders === 1);
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/kaiross01/produto',
    { id: 'p1', dados: { name: 'Aspirador Pro', price_cents: 14999 } }), env);
  ok('kaiross editar produto escreve na origem', r.status === 200 &&
    kairossTabelas.products[0].name === 'Aspirador Pro');
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/kaiross01/categoria',
    { name: 'Saúde' }), env);
  d = await r.json();
  ok('kaiross categoria nova com slug automático', r.status === 200 &&
    kairossTabelas.categories.some((c) => c.slug === 'saude'));
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/kaiross01/registro/orders',
    { acao: 'update', dados: { status: 'shipped' },
      match: { id: 'o1' } }), env);
  ok('kaiross pedido update na origem', r.status === 200 &&
    kairossTabelas.orders[0].status === 'shipped');
  r = await api.tratar(req('DELETE',
    '/api/dinka02/gestao-outras/kaiross01/produto/p1'), env);
  ok('kaiross excluir produto na origem e espelho', r.status === 200 &&
    kairossTabelas.products.length === 0 &&
    (espelho.get('kaiross01|products') || new Map()).size === 0);

  // Logzz: produto/venda CRUD; categoria é campo (422 claro).
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/logzz02/sincronizar', {}), env);
  d = await r.json();
  ok('logzz sincronizar produtos/vendas', r.status === 200 &&
    d.contagens.produtos === 1 && d.contagens.vendas === 1);
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/logzz02/produto',
    { dados: { nome: 'Aspirador de Pó Portátil', preco: 139.99,
      categoria: 'Casa', ativo: true } }), env);
  ok('logzz criar produto na origem', r.status === 200 &&
    logzzTabelas.produtos.length === 2);
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/logzz02/categoria', { name: 'Casa' }), env);
  d = await r.json();
  ok('logzz categoria 422 explicando campo', r.status === 422 &&
    /campo "categoria"/.test(d.erro));
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/logzz02/registro/settings',
    { acao: 'insert', dados: {} }), env);
  ok('logzz settings fora da gestão (404)', r.status === 404);

  // Invista: imóvel CRUD validado, listas leitura, saque aprova.
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/invistatop01/sincronizar', {}), env);
  d = await r.json();
  ok('invista sincronizar properties/users/withdrawals',
    r.status === 200 && d.contagens.properties === 1 &&
    d.contagens.users === 1 && d.contagens.withdrawals === 1);
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/invistatop01/produto',
    { id: 'im1', dados: { title: 'Casa Nova (exemplo)' } }), env);
  ok('invista editar imóvel via PUT /api/admin/properties', r.status === 200 &&
    imoveis[0].title === 'Casa Nova (exemplo)' &&
    invistaChamadas.some((c) => c.init.method === 'PUT'));
  r = await api.tratar(req('DELETE',
    '/api/dinka02/gestao-outras/invistatop01/produto/im1'), env);
  ok('invista excluir desativa (não apaga)', r.status === 200 &&
    imoveis.length === 1 && imoveis[0].status === 'inactive');
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/invistatop01/registro/investments',
    { acao: 'delete', match: { id: 'x' } }), env);
  ok('invista investments somente leitura 422', r.status === 422);
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/invistatop01/registro/withdrawals',
    { acao: 'update', dados: { status: 'approved' },
      match: { id: 'w1' } }), env);
  ok('invista aprovar saque na origem', r.status === 200);

  // Casa Prática v1.7.0/v1.7.1: absorção do Admin — sincroniza as
  // 4 tabelas, estado do código sem valor + margem join, escrita
  // na origem em cada assunto sem vazar segredo/código.
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/casapratica01/sincronizar', {}), env);
  d = await r.json();
  ok('casa sincronizar produtos/config/margem/pedidos',
    r.status === 200 && d.ok && d.contagens.produtos === 1 &&
    d.contagens.loja_config === 2 &&
    d.contagens.margem_produtos === 1 &&
    d.contagens.pedidos_casa === 1);
  r = await api.tratar(req('GET',
    '/api/dinka02/gestao-outras/casapratica01/tabela/produtos'), env);
  d = await r.json();
  ok('casa produto: Código cadastrado ✓ sem valor + margem join',
    d.registros[0].codigo_configurado === true &&
    d.registros[0].codigo_slug === 'aspirador' &&
    d.registros[0].codigo_produto === '' &&
    d.registros[0].margem === 56 &&
    Math.abs(d.registros[0].margem_percentual - 40) < 0.01 &&
    d.registros[0].preco === 139.99 &&
    !JSON.stringify(d).includes('hash-'));
  r = await api.tratar(req('GET',
    '/api/dinka02/gestao-outras/casapratica01/tabela/loja_config'),
    env);
  d = await r.json();
  ok('casa loja_config sem valor de chave sensível no espelho',
    !JSON.stringify(d).includes('nao-pode-vazar') &&
    d.registros.some((x) => x.chave === 'nome_loja' &&
      x.valor === 'Casa Prática'));
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/casapratica01/produto',
    { id: 1, dados: { nome: 'Aspirador',
        slug: 'aspirador-de-po-portatil', preco: 139.99,
        codigo_produto: 'hash-novo',
        checkout_url: 'https://x/checkout?produto=aspirador',
        ativo: true } }), env);
  d = await r.json();
  ok('casa salvar código via Api.salvarCodigo (não coluna produtos)',
    r.status === 200 && d.codigo_salvo === true &&
    d.codigo_configurado === true &&
    casaChamadasObjeto.some((c) =>
      c.rota === '/api/objeto/Api/salvarCodigo' &&
      c.corpo.produto === 'aspirador' &&
      c.corpo.codigo === 'hash-novo') &&
    !('codigo_produto' in casaTabelas.produtos[0]) &&
    !JSON.stringify(d).includes('hash-novo'));
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/casapratica01/produto',
    { id: 1, dados: { nome: 'NÃO PODE SALVAR',
        slug: 'aspirador-de-po-portatil', preco: 1,
        codigo_produto: 'codigo-errado',
        checkout_url: 'https://x/checkout?produto=aspirador',
        ativo: true } }), env);
  d = await r.json();
  ok('casa código recusado: 422 e produto intacto',
    r.status === 422 && /Nada foi salvo/.test(d.erro) &&
    casaTabelas.produtos[0].nome === 'Aspirador' &&
    Number(casaTabelas.produtos[0].preco) === 139.99);
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/casapratica01/produto',
    { id: 1, dados: { nome: 'Aspirador',
        slug: 'aspirador-de-po-portatil', preco: 139.99,
        codigo_produto: '',
        checkout_url: 'https://x/checkout?produto=aspirador',
        ativo: true } }), env);
  ok('casa código vazio mantém o cadastrado', r.status === 200 &&
    codigosCasa.aspirador === true);
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/casapratica01/registro/loja_config',
    { acao: 'update', dados: { valor: 'Casa Prática Utilidades' },
      match: { chave: 'nome_loja' } }), env);
  ok('casa configurações escrevem na origem (match por chave)',
    r.status === 200 &&
    casaTabelas.loja_config[0].valor ===
      'Casa Prática Utilidades');
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/casapratica01/registro/' +
    'margem_produtos',
    { acao: 'insert', dados: { produto_slug: 'progressiva',
        codigo_produto: 'hash-prog', comissao_percentual: 45,
        comissao_valor: 67.5 } }), env);
  d = await r.json();
  const idMargem = Array.isArray(d.resultado)
    ? d.resultado[0].id : d.resultado.id;
  ok('casa margem nova escreve na origem', r.status === 200 &&
    casaTabelas.margem_produtos.length === 2);
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/casapratica01/registro/' +
    'margem_produtos',
    { acao: 'delete', match: { id: idMargem } }), env);
  ok('casa margem excluir na origem sem resíduo',
    r.status === 200 && casaTabelas.margem_produtos.length === 1);
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/casapratica01/registro/pedidos_casa',
    { acao: 'update', dados: { estado: 'confirmado' },
      match: { id: 7 } }), env);
  ok('casa pedido escreve na origem', r.status === 200 &&
    casaTabelas.pedidos_casa[0].estado === 'confirmado');
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/casapratica01/registro/configurar',
    { acao: 'insert', dados: {} }), env);
  ok('casa configurar (chaves A-F) fora da gestão (404)',
    r.status === 404);

  // Resumo/tabela do espelho e falta de secret.
  r = await api.tratar(req('GET',
    '/api/dinka02/gestao-outras/logzz02/tabela/produtos?busca=progressiva'),
    env);
  d = await r.json();
  ok('tabela do espelho com busca', r.status === 200 && d.total === 1);
  const semSecret = Object.assign({}, env, { LOGZZ_ADMIN_TOKEN: '' });
  r = await api.tratar(req('POST',
    '/api/dinka02/gestao-outras/logzz02/sincronizar', {}), semSecret);
  d = await r.json();
  ok('sem secret 422 nomeando LOGZZ_ADMIN_TOKEN', r.status === 422 &&
    d.erro.includes('LOGZZ_ADMIN_TOKEN'));
  ok('nenhum token de origem no espelho',
    !JSON.stringify(consultas).includes('tok-'));
  ok('nenhum valor de código no espelho',
    !JSON.stringify(consultas).includes('hash-novo'));

  console.log(passou + ' testes gestao-outras verdes');
})().catch((e) => { console.error(e); process.exit(1); });
