'use strict';
// Inventário das 13 lojas (29/12/2026) + Casa Prática controlada:
// registro idempotente sem apagar/duplicar, Facebook em_recurso
// intocado, link do site novo em Canais, produtos legíveis na
// Gestão (reserva verificada enquanto o site não expõe catálogo).
const assert = require('assert');
const { criarInventarioLojas, INVENTARIO13, SITE_CASA_PRATICA } =
  require('../api/inventario-lojas.cjs');
const catalogo = require('../api/catalogo.cjs');
const { criarGestaoOutrasLojas, normalizarProdutoCasaPratica,
  dadosParaOrigemCasaPratica, LOJAS } =
  require('../api/gestao-outras-lojas.cjs');
const sinc = require('../api/sincronizar.cjs');

(async () => {
  assert.strictEqual(INVENTARIO13.length, 13);
  assert.deepStrictEqual(INVENTARIO13.map((l) => l.numero),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  assert.strictEqual(
    INVENTARIO13.filter((l) => l.grupo === 'Motos03').length, 7);
  assert.strictEqual(
    INVENTARIO13.filter((l) => l.grupo === 'Wix').length, 4);
  assert.strictEqual(INVENTARIO13[12].url, SITE_CASA_PRATICA);
  assert(INVENTARIO13[11].papel.includes('fornecedor'));

  // Banco falso com o estado real de 29/12: 5 lojas, canais Casa
  // Prática (Facebook em_recurso), sites Wix antigos sem loja_id.
  const db = { seq: 100,
    lojas: [
      { id: 1, nome: 'Motos03', tipo: 'loja_propria',
        url: 'https://e-motos.net.br', plataforma: 'github-pages',
        estado: 'ativa', observacao: 'antiga', dados: {} },
      { id: 2, nome: 'Kaiross01', tipo: 'loja_propria',
        url: 'https://kaiross01.linkportal.workers.dev',
        plataforma: 'cloudflare', estado: 'ativa',
        observacao: 'antiga', dados: {} },
      { id: 3, nome: 'Logzz02', tipo: 'afiliado',
        url: 'https://linkportal.github.io/logzz/', plataforma: 'logzz',
        estado: 'ativa', observacao: 'antiga', dados: {} },
      { id: 4, nome: 'InvistaTop01', tipo: 'vitrine',
        url: 'https://invista.top', plataforma: 'wix',
        estado: 'ativa', observacao: 'antiga', dados: {} },
      { id: 5, nome: 'Casa Prática', tipo: 'afiliado', url: '',
        plataforma: '', estado: 'em_construcao',
        observacao: 'isolada', dados: {} },
    ],
    canais: [
      { id: 1, nome: 'Casa Prática — Facebook', tipo: 'facebook',
        grupo: 'redes_sociais', loja_id: 5, url: '', papel: 'principal',
        estado: 'em_recurso', observacao: '', dados: {} },
      { id: 4, nome: 'Casa Prática — YouTube', tipo: 'youtube',
        grupo: 'redes_sociais', loja_id: null, url: '',
        papel: 'reserva', estado: 'a_criar', observacao: '', dados: {} },
      { id: 7, nome: 'Logzz', tipo: 'marketplace',
        grupo: 'marketplaces', loja_id: null, url: '',
        papel: 'principal', estado: 'vinculado', observacao: '',
        dados: {} },
      { id: 11, nome: 'invista.top (Wix)', tipo: 'site', grupo: 'sites',
        loja_id: null, url: 'https://invista.top', papel: 'principal',
        estado: 'vinculado', observacao: '', dados: {} },
      { id: 12, nome: 'Site Wix 2 — olxshop', tipo: 'site',
        grupo: 'sites', loja_id: null, url: '', papel: 'principal',
        estado: 'a_cadastrar', observacao: '', dados: {} },
      { id: 13, nome: 'Site Wix 3', tipo: 'site', grupo: 'sites',
        loja_id: null, url: '', papel: 'reserva',
        estado: 'a_cadastrar', observacao: '', dados: {} },
      { id: 14, nome: 'Site Wix 4', tipo: 'site', grupo: 'sites',
        loja_id: null, url: '', papel: 'reserva',
        estado: 'a_cadastrar', observacao: '', dados: {} },
    ],
    espelho: [] };
  const sql = async (env, q, params) => {
    if (q.includes('select * from lojas')) return db.lojas;
    if (q.includes('select * from canais')) return db.canais;
    if (q.includes('insert into lojas')) {
      const l = { id: ++db.seq, nome: params[0], tipo: params[1],
        url: params[2], plataforma: params[3], estado: params[4],
        observacao: params[5], dados: JSON.parse(params[6]) };
      db.lojas.push(l); return [l];
    }
    if (q.includes('update lojas')) {
      const l = db.lojas.find((x) => x.id === params[0]);
      Object.assign(l, { nome: params[1], tipo: params[2],
        url: params[3], plataforma: params[4], estado: params[5],
        observacao: params[6], dados: JSON.parse(params[7]) });
      return [l];
    }
    if (q.includes('insert into canais')) {
      const c = { id: ++db.seq, nome: params[0], tipo: 'site',
        grupo: 'sites', loja_id: params[1], url: params[2],
        papel: 'principal', estado: params[3],
        observacao: params[4], dados: JSON.parse(params[5]) };
      db.canais.push(c); return [c];
    }
    if (q.includes('update canais set nome')) {
      const c = db.canais.find((x) => x.id === params[0]);
      Object.assign(c, { nome: params[1], loja_id: params[2],
        url: params[3], estado: params[4], observacao: params[5],
        dados: JSON.parse(params[6]) });
      return [c];
    }
    if (q.includes('update canais set loja_id')) {
      const c = db.canais.find((x) => x.id === params[0]);
      c.loja_id = params[1]; return [c];
    }
    if (q.includes('create table if not exists espelho')) return [];
    if (q.includes('insert into espelho_outras_lojas')) {
      for (const linha of JSON.parse(params[2])) {
        const i = db.espelho.findIndex((e) => e.loja === params[0] &&
          e.tabela === params[1] && e.origem_id === linha.origem_id);
        const reg = { loja: params[0], tabela: params[1],
          origem_id: linha.origem_id, dados: linha.dados };
        if (i >= 0) db.espelho[i] = reg; else db.espelho.push(reg);
      }
      return [];
    }
    if (q.includes('delete from espelho_outras_lojas')) {
      const ids = JSON.parse(params[2]).map((x) => x.origem_id);
      db.espelho = db.espelho.filter((e) => !(e.loja === params[0] &&
        e.tabela === params[1] && !ids.includes(e.origem_id)));
      return [];
    }
    if (q.includes('insert into sincronizacoes')) return [];
    if (q.includes('from espelho_outras_lojas')) {
      if (q.includes('group by tabela'))
        return [{ tabela: 'produtos',
          registros: db.espelho.filter((e) => e.loja === params[0])
            .length, sincronizado_em: null }];
      return db.espelho.filter((e) => e.loja === params[0] &&
        e.tabela === params[1])
        .map((e) => ({ origem_id: e.origem_id, dados: e.dados }));
    }
    throw new Error('sql? ' + q.slice(0, 70));
  };
  const env = { ADMIN_TOKEN: 't' };
  const req = (m, u, tok = 't') => new Request('http://x' + u,
    { method: m, headers: { 'x-admin-token': tok,
      'content-type': 'application/json' },
      body: m === 'POST' ? '{}' : undefined });

  // Site ainda fora do ar: canal nasce a_criar com o link novo.
  const api = criarInventarioLojas({ sql,
    fetchImpl: async () => ({ status: 404 }) });
  let r = await api.tratar(
    req('POST', '/api/dinka02/inventario-lojas/registrar', ''), env);
  assert.strictEqual(r.status, 401);
  r = await api.tratar(
    req('POST', '/api/dinka02/inventario-lojas/registrar'), env);
  assert.strictEqual(r.status, 200);
  let d = await r.json();
  assert.strictEqual(d.total_inventario, 13);
  assert.strictEqual(d.site_casa_pratica.no_ar, false);
  assert.strictEqual(d.site_casa_pratica.url, SITE_CASA_PRATICA);
  assert.strictEqual(d.facebook_casa_pratica.estado, 'em_recurso');
  // 5 antigas + 7 departamentos + 4 Wix = 16 linhas; 13 no inventário.
  assert.strictEqual(db.lojas.length, 16);
  const casa = db.lojas.find((l) => l.nome === 'Casa Prática');
  assert.strictEqual(casa.id, 5, 'Casa Prática não duplicou');
  assert.strictEqual(casa.url, SITE_CASA_PRATICA);
  assert(casa.observacao.includes('Logzz02'));
  const kaiross = db.lojas.find((l) => l.nome === 'Kaiross01');
  assert.strictEqual(kaiross.id, 2);
  assert(kaiross.observacao.includes('fornecedor'));
  const logzz = db.lojas.find((l) => l.nome === 'Logzz02');
  assert(!logzz.dados.inventario13, 'Logzz02 não conta nas 13');
  assert(logzz.dados.relacao_inventario.includes('Casa Prática'));
  assert.strictEqual(logzz.url,
    'https://logzz02.linkportal.workers.dev/');
  const canalSite = db.canais.find((c) => c.nome === 'Casa Prática — Site');
  assert(canalSite && canalSite.url === SITE_CASA_PRATICA);
  assert.strictEqual(canalSite.estado, 'a_criar');
  assert.strictEqual(String(canalSite.loja_id), '5');
  const fb = db.canais.find((c) => c.tipo === 'facebook');
  assert.strictEqual(fb.estado, 'em_recurso', 'Facebook intocado');
  const yt = db.canais.find((c) => c.id === 4);
  assert.strictEqual(String(yt.loja_id), '5');
  assert.strictEqual(db.canais.find((c) => c.id === 12).url,
    'https://olxshop.net.br');
  assert.strictEqual(db.canais.find((c) => c.id === 13).nome,
    'Wix 3 (vazia)');

  // Rodar de novo (site agora no ar): não duplica, vincula o canal.
  const api2 = criarInventarioLojas({ sql,
    fetchImpl: async () => ({ status: 200 }) });
  r = await api2.tratar(
    req('POST', '/api/dinka02/inventario-lojas/registrar'), env);
  d = await r.json();
  assert.strictEqual(db.lojas.length, 16, 'idempotente: sem duplicar');
  assert.strictEqual(d.site_casa_pratica.no_ar, true);
  assert.strictEqual(d.site_casa_pratica.canal_estado, 'vinculado');
  assert.strictEqual(db.canais.filter((c) =>
    c.nome === 'Casa Prática — Site').length, 1);
  r = await api2.tratar(req('GET', '/api/dinka02/inventario-lojas'), env);
  d = await r.json();
  assert.strictEqual(d.total, 13);
  assert.strictEqual(d.grupos.Motos03.length, 7);
  assert.strictEqual(d.grupos.Wix.length, 4);
  assert.strictEqual(d.relacionados.length, 3);

  // Catálogo: reserva verificada da Casa Prática (2 produtos).
  const reserva = catalogo.produtosCasaPraticaVerificados(
    sinc.PRODUTOS_LOGZZ_VERIFICADOS);
  assert.deepStrictEqual(reserva.map((p) => [p.nome, p.preco]),
    [['Aspirador de Pó Portátil', 139.99],
     ['Progressiva Vegetal Creme', 150]]);
  assert(reserva.every((p) => p.fonte === 'casapratica01' &&
    p.dados.reserva_verificada &&
    p.dados.origem_interna === 'Logzz02'));
  const doSite = catalogo.mapearProdutoCasaPratica(
    { id: 9, name: 'X', price_cents: 1234, category: 'casa' }, false);
  assert.strictEqual(doSite.preco, 12.34);

  // Gestão das Lojas lê os produtos da Casa Prática (site fora do
  // ar neste teste: fetch global não é chamado porque o binding
  // falso responde 404 e cai na reserva verificada).
  const gestao = criarGestaoOutrasLojas({ sql,
    produtosVerificadosCasa: sinc.PRODUTOS_LOGZZ_VERIFICADOS });
  const envGestao = { ADMIN_TOKEN: 't',
    API_CASAPRATICA01: { fetch: async () => new Response('erro',
      { status: 404 }) } };
  r = await gestao.tratar(req('GET',
    '/api/dinka02/gestao-outras/lojas'), envGestao);
  d = await r.json();
  const metaCasa = d.lojas.find((l) => l.loja === 'casapratica01');
  assert(metaCasa && metaCasa.leitura_publica);
  // v1.7.0: absorção do Admin Casa Prática — 4 tabelas/assuntos.
  assert.deepStrictEqual(metaCasa.tabelas,
    ['produtos', 'loja_config', 'margem_produtos', 'pedidos_casa']);
  assert.strictEqual(metaCasa.pedidos, 'pedidos_casa');
  assert.deepStrictEqual(metaCasa.assuntos.map((a) => a.rotulo),
    ['Produtos', 'Configurações', 'Margem', 'Pedidos']);
  r = await gestao.tratar(req('POST',
    '/api/dinka02/gestao-outras/casapratica01/sincronizar'), envGestao);
  assert.strictEqual(r.status, 200);
  d = await r.json();
  assert.strictEqual(d.contagens.produtos, 2);
  // Tabelas novas ainda fora do ar neste teste: falta nomeada em
  // erros, sem travar a sincronização dos produtos.
  assert.strictEqual(d.ok, false);
  assert(d.erros.loja_config && d.erros.margem_produtos &&
    d.erros.pedidos_casa);
  r = await gestao.tratar(req('GET',
    '/api/dinka02/gestao-outras/casapratica01/tabela/produtos'),
    envGestao);
  d = await r.json();
  assert.deepStrictEqual(
    d.registros.map((p) => [p.nome, p.preco]).sort(),
    [['Aspirador de Pó Portátil', 139.99],
     ['Progressiva Vegetal Creme', 150]]);
  // Salvar na origem sem token: falta exata, sem fingir.
  r = await gestao.tratar(new Request(
    'http://x/api/dinka02/gestao-outras/casapratica01/produto',
    { method: 'POST', headers: { 'x-admin-token': 't',
        'content-type': 'application/json' },
      body: JSON.stringify({ dados: { nome: 'Novo', preco: 10 } }) }),
    envGestao);
  assert.strictEqual(r.status, 422);
  d = await r.json();
  assert(d.erro.includes('CASAPRATICA_ADMIN_TOKEN'), d.erro);

  // Site real 0.1.0: schema slug/descricao/frete_gratis/pagamento/
  // checkout_url/ordem preservado no espelho e traduzido na volta.
  assert.strictEqual(LOJAS.casapratica01.neonBanco, 'casapratica01');
  const real = normalizarProdutoCasaPratica({ id: 1,
    slug: 'aspirador-de-po-portatil', nome: 'Aspirador de Pó Portátil',
    descricao: 'd', preco: '139.99', frete_gratis: true,
    pagamento: 'na entrega', checkout_url: 'https://x/pay',
    ativo: true, ordem: 1 }, false);
  assert.strictEqual(real.preco, 139.99);
  assert.strictEqual(real.link_checkout, 'https://x/pay');
  assert.strictEqual(real.condicao, 'frete grátis, paga na entrega');
  assert.strictEqual(real.dados.reserva_verificada, false);
  assert.deepStrictEqual(dadosParaOrigemCasaPratica({
    nome: 'Novo Produto', categoria: 'casa', preco: 10,
    link_checkout: 'https://x/pay', condicao: 'frete grátis, ' +
      'paga na entrega', estoque: 5, comissao: 1, ativo: false,
    dados: { reserva_verificada: true } }),
    { slug: 'novo-produto', nome: 'Novo Produto', preco: 10,
      frete_gratis: true, pagamento: 'na entrega',
      checkout_url: 'https://x/pay', ativo: false,
      categoria: 'casa', comissao: 1 });
  const doSiteReal = catalogo.mapearProdutoCasaPratica({ id: 2,
    slug: 'progressiva-vegetal-creme', nome: 'Progressiva Vegetal Creme',
    preco: '150.00', frete_gratis: true, pagamento: 'na entrega',
    checkout_url: 'https://x/pay2', ativo: true }, false);
  assert.strictEqual(doSiteReal.origem_id, 'progressiva-vegetal-creme');
  assert.strictEqual(doSiteReal.condicao,
    'frete grátis, paga na entrega');
  assert.strictEqual(doSiteReal.dados.reserva_verificada, false);
  assert.strictEqual(reserva[0].origem_id, 'aspirador-de-po-portatil',
    'reserva cai na mesma linha do produto real (slug)');

  console.log('teste-inventario-lojas OK');
})().catch((e) => { console.error(e); process.exit(1); });
