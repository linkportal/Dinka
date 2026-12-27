// Testes dos anúncios nos marketplaces — sem banco, sem rede,
// sem publicar nada (motos03 falsa). Rodar: node test/teste-anuncios.cjs
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const an = require('../api/anuncios-marketplace.cjs');
const mkt = require('../api/marketplaces.cjs');

let passou = 0;
function ok(nome, fn) {
  return Promise.resolve().then(fn).then(() => {
    passou++; console.log('ok -', nome);
  });
}
const ENV = { ADMIN_TOKEN: 'token-admin-teste',
  MOTOS_ADMIN_TOKEN: 'token-motos-teste',
  DATABASE_URL: 'postgres://teste' };
const req = (metodo, caminho, corpo, token) => new Request(
  'http://localhost' + caminho, { method: metodo,
    headers: { 'Content-Type': 'application/json',
      ...(token === null ? {} : { 'X-Admin-Token': token || ENV.ADMIN_TOKEN }) },
    body: corpo === undefined ? undefined : JSON.stringify(corpo) });
const chamar = async (api, metodo, caminho, corpo, token) => {
  const r = await api.tratar(req(metodo, caminho, corpo, token), ENV);
  return { status: r.status, dados: await r.json() };
};

// Produto do espelho como o catálogo grava (sem imagem/descrição).
const PRODUTOS = [
  { id: 1, nome: 'Aspirador de Pó Portátil', categoria: 'casa',
    preco: 139.99, fonte: 'logzz', origem_id: '5611', ativo: true,
    link_checkout: 'https://entrega.logzz.com.br/pay/memgnygdg/oxnro-1-unidade',
    condicao: 'frete grátis, paga na entrega', dados: {} },
  { id: 2, nome: 'Volt R1', categoria: 'Urbana', preco: 29990,
    fonte: 'motos03', origem_id: '100000', ativo: true,
    link_checkout: 'https://e-motos.net.br/produto/100000',
    condicao: '', dados: { stock: 1, reference: 'VOLT-R1' } },
  { id: 3, nome: 'OAMERICAN FIT - 60 cápsulas', categoria: 'saúde',
    preco: null, fonte: 'logzz', origem_id: '2548', ativo: true,
    link_checkout: '', condicao: '', dados: {} },
];
function bancoFalso() {
  const db = { produtos: JSON.parse(JSON.stringify(PRODUTOS)),
    anuncios: [], seq: 0 };
  async function sql(env, query, params) {
    const q = query.replace(/\s+/g, ' ').trim().toLowerCase();
    const p = params || [];
    if (q.startsWith('create table') || q.startsWith('create index') ||
        q.startsWith('insert into auditoria')) return [];
    if (q.includes('from produtos where id'))
      return db.produtos.filter((x) => x.id === p[0])
        .map((x) => JSON.parse(JSON.stringify(x)));
    if (q.includes('from produtos where ativo'))
      return db.produtos.filter((x) => x.ativo)
        .map((x) => JSON.parse(JSON.stringify(x)));
    if (q.startsWith('select a.*'))
      return db.anuncios.map((a) => {
        const prod = db.produtos.find((x) => x.id === a.produto_id);
        return Object.assign(JSON.parse(JSON.stringify(a)),
          { produto_nome_atual: prod && prod.nome,
            produto_fonte: prod && prod.fonte });
      });
    if (q.includes('from anuncios_marketplace where produto_id'))
      return db.anuncios.filter((a) =>
        a.produto_id === p[0] && a.canal === p[1])
        .map((a) => JSON.parse(JSON.stringify(a)));
    if (q.includes('from anuncios_marketplace where id'))
      return db.anuncios.filter((a) => a.id === p[0])
        .map((a) => JSON.parse(JSON.stringify(a)));
    if (q.startsWith('insert into anuncios_marketplace')) {
      const row = { id: ++db.seq, produto_id: p[0], canal: p[1],
        channel_site_id: p[2], titulo: p[3], descricao: p[4],
        preco: p[5], preco_origem: p[6], estoque: p[7],
        categoria: p[8], categoria_canal: p[9], sku: p[10],
        imagens: JSON.parse(p[11]), estado: p[12],
        validacao: JSON.parse(p[13]), falta: JSON.parse(p[14]),
        dados: JSON.parse(p[15]), aprovado_em: null, aprovado_por: '',
        enviado_em: null, anuncio_externo_id: '', url_externa: '',
        ultimo_erro: '' };
      db.anuncios.push(row);
      return [JSON.parse(JSON.stringify(row))];
    }
    if (q.startsWith('update anuncios_marketplace')) {
      const row = db.anuncios.find((a) => a.id === p[0]);
      if (!row) return [];
      Object.assign(row, { channel_site_id: p[1], titulo: p[2],
        descricao: p[3], preco: p[4], preco_origem: p[5],
        estoque: p[6], categoria: p[7], categoria_canal: p[8],
        sku: p[9], imagens: JSON.parse(p[10]), estado: p[11],
        validacao: JSON.parse(p[12]), falta: JSON.parse(p[13]),
        aprovado_em: p[14], aprovado_por: p[15], enviado_em: p[16],
        anuncio_externo_id: p[17], url_externa: p[18],
        ultimo_erro: p[19], dados: JSON.parse(p[20]) });
      return [JSON.parse(JSON.stringify(row))];
    }
    if (q.startsWith('delete from anuncios_marketplace')) {
      const i = db.anuncios.findIndex((a) => a.id === p[0]);
      if (i < 0) return [];
      db.anuncios.splice(i, 1);
      return [{ id: p[0] }];
    }
    throw new Error('SQL não simulado: ' + q.slice(0, 90));
  }
  return { sql, db };
}
// Estado das credenciais como o assistente devolve: 0 conectadas.
function estadoSemCredencial() {
  return { ok: true, motos_disponivel: true, canais:
    an.CANAIS_ANUNCIO.map((canal, i) => ({
      canal, nome: mkt.ASSISTENTE[canal].nome,
      somente_leitura: mkt.ASSISTENTE[canal].somente_leitura,
      campos: mkt.ASSISTENTE[canal].campos,
      channel_site_id: 11 + i, is_primary: true,
      tem_credencial: false, estado_real: 'sem_credencial',
      falta: ['Credencial de ' + canal + ' ainda não cadastrada.'],
      assistente: { campos_salvos: [],
        faltando: mkt.camposFaltando(canal, []), completo: false } })) };
}
function montarApi(opcoes) {
  const banco = bancoFalso();
  const chamadasMotos = [];
  const api = an.criarAnunciosMarketplace({
    sql: banco.sql,
    estadoCanais: (opcoes && opcoes.estadoCanais) ||
      (async () => estadoSemCredencial()),
    fetchImpl: async (url, init) => {
      chamadasMotos.push({ url, corpo: JSON.parse(init.body) });
      const r = (opcoes && opcoes.respostaMotos) ||
        { status: 200, corpo: { ok: true, anuncio_id: 'MLB123',
          url: 'https://exemplo.invalid/anuncio/MLB123' } };
      return new Response(JSON.stringify(r.corpo),
        { status: r.status,
          headers: { 'Content-Type': 'application/json' } });
    } });
  return { api, banco, chamadasMotos };
}
const AJUSTES_OK = { estoque: 5, categoria_canal: 'MLB1574',
  imagens: 'https://exemplo.invalid/foto1.jpg',
  descricao: 'Aspirador portátil para carro e casa.' };

(async () => {
  await ok('regras: 5 canais, Shopee somente leitura, estados da fila', () => {
    assert.deepStrictEqual(an.CANAIS_ANUNCIO,
      ['mercadolivre', 'nuvemshop', 'bling', 'wix', 'shopee']);
    assert.strictEqual(an.REGRAS_CANAIS.shopee.somente_leitura, true);
    assert.deepStrictEqual(an.ESTADOS_ANUNCIO, ['rascunho',
      'aguardando_aprovacao', 'aprovado', 'pronto_sem_credencial',
      'enviado', 'erro']);
    for (const trecho of ['create table if not exists anuncios_marketplace',
        'unique (produto_id, canal)', 'pronto_sem_credencial',
        'aguardando_aprovacao'])
      assert(an.SQL_ANUNCIOS.includes(trecho), trecho);
    const dbSql = fs.readFileSync(path.join(__dirname, '..',
      'db', 'anuncios-marketplace.sql'), 'utf8');
    assert(dbSql.includes('anuncios_marketplace'));
  });

  await ok('validar: preço igual origem, estoque, imagem, categoria ML, Shopee', () => {
    const prod = PRODUTOS[0];
    const base = an.prepararAnuncio(prod, 'mercadolivre', AJUSTES_OK);
    assert.strictEqual(base.preco, 139.99);
    assert.strictEqual(an.validarAnuncio(base, prod).ok, true,
      JSON.stringify(an.validarAnuncio(base, prod).erros));
    const semNada = an.validarAnuncio(
      an.prepararAnuncio(prod, 'mercadolivre', {}), prod);
    const campos = semNada.erros.map((e) => e.campo);
    assert(campos.includes('estoque') && campos.includes('imagens') &&
      campos.includes('categoria_canal'), campos.join(','));
    const precoErrado = an.validarAnuncio(
      Object.assign({}, base, { preco: 129.99 }), prod);
    assert(precoErrado.erros.some((e) => e.campo === 'preco' &&
      e.mensagem.includes('igual ao de origem')));
    const shopee = an.validarAnuncio(
      an.prepararAnuncio(prod, 'shopee', AJUSTES_OK), prod);
    assert(shopee.erros.some((e) => e.mensagem.includes('somente leitura')));
    const semPreco = an.validarAnuncio(
      an.prepararAnuncio(PRODUTOS[2], 'nuvemshop', AJUSTES_OK),
      PRODUTOS[2]);
    assert(semPreco.erros.some((e) => e.campo === 'preco' &&
      e.mensagem.includes('sem preço verificado')));
    const tituloLongo = an.validarAnuncio(Object.assign({}, base,
      { titulo: 'x'.repeat(61) }), prod);
    assert(tituloLongo.erros.some((e) => e.campo === 'titulo'));
    const bling = an.validarAnuncio(
      an.prepararAnuncio(PRODUTOS[1], 'bling', {}), PRODUTOS[1]);
    assert.strictEqual(bling.ok, true, JSON.stringify(bling.erros));
  });

  await ok('faltaCredencial: exata por canal, conectado libera, Shopee nunca', () => {
    const estado = estadoSemCredencial();
    for (const reg of estado.canais) {
      const falta = an.faltaCredencial(reg.canal, reg, []);
      assert(falta.length >= 1, reg.canal);
      if (reg.canal !== 'shopee')
        assert(falta.some((f) => f.includes('assistente')), reg.canal);
    }
    const ml = estado.canais[0];
    assert(an.faltaCredencial('mercadolivre', ml, [])
      .some((f) => f.includes('Access Token')));
    assert.deepStrictEqual(an.faltaCredencial('mercadolivre',
      Object.assign({}, ml, { tem_credencial: true,
        estado_real: 'conectado', falta: [] }), []), []);
    assert(an.faltaCredencial('shopee',
      Object.assign({}, estado.canais[4], { tem_credencial: true,
        estado_real: 'conectado' }), [])
      .some((f) => f.includes('somente leitura')));
    assert(an.faltaCredencial('wix', null, ['sem token motos'])
      .length >= 3);
  });

  await ok('rotas exigem Admin (401 sem token)', async () => {
    const { api } = montarApi();
    const r = await chamar(api, 'GET', '/api/dinka02/anuncios',
      undefined, null);
    assert.strictEqual(r.status, 401);
  });

  await ok('fluxo completo sem credencial: pronto e falta exata, nada enviado', async () => {
    const { api, chamadasMotos } = montarApi();
    const prep = await chamar(api, 'POST',
      '/api/dinka02/anuncios/preparar',
      { produto_id: 1, canais: ['mercadolivre', 'nuvemshop', 'shopee'],
        ajustes: AJUSTES_OK });
    assert.strictEqual(prep.status, 201, JSON.stringify(prep.dados));
    assert.strictEqual(prep.dados.anuncios.length, 3);
    const ml = prep.dados.anuncios.find((a) => a.canal === 'mercadolivre');
    const shopee = prep.dados.anuncios.find((a) => a.canal === 'shopee');
    assert.strictEqual(ml.estado, 'rascunho');
    assert.strictEqual(ml.validacao.ok, true);
    assert(ml.falta_credencial.some((f) => f.includes('Access Token')));
    assert.strictEqual(shopee.validacao.ok, false);

    // Shopee não vai para aprovação (somente leitura).
    const shopeeFila = await chamar(api, 'POST',
      '/api/dinka02/anuncios/' + shopee.id + '/enviar-aprovacao', {});
    assert.strictEqual(shopeeFila.status, 422);
    assert(shopeeFila.dados.erro.includes('somente leitura'));

    // Enviar sem aprovar é barrado.
    const direto = await chamar(api, 'POST',
      '/api/dinka02/anuncios/' + ml.id + '/enviar', {});
    assert.strictEqual(direto.status, 409);

    const fila = await chamar(api, 'POST',
      '/api/dinka02/anuncios/' + ml.id + '/enviar-aprovacao', {});
    assert.strictEqual(fila.dados.anuncio.estado, 'aguardando_aprovacao');
    const aprov = await chamar(api, 'POST',
      '/api/dinka02/anuncios/' + ml.id + '/aprovar',
      { aprovado_por: 'Renato' });
    assert.strictEqual(aprov.dados.anuncio.estado, 'pronto_sem_credencial');
    assert(aprov.dados.anuncio.aprovado_em);
    assert(aprov.dados.mensagem.includes('SEM credencial'));
    assert(aprov.dados.falta.some((f) => f.includes('Seller ID')));

    const envio = await chamar(api, 'POST',
      '/api/dinka02/anuncios/' + ml.id + '/enviar', {});
    assert.strictEqual(envio.status, 200);
    assert.strictEqual(envio.dados.enviado, false);
    assert.strictEqual(envio.dados.anuncio.estado, 'pronto_sem_credencial');
    assert(envio.dados.mensagem.includes('NÃO enviado'));
    assert.strictEqual(chamadasMotos.length, 0,
      'sem credencial não pode chamar a motos03 para publicar');

    const lista = await chamar(api, 'GET', '/api/dinka02/anuncios');
    assert.strictEqual(lista.dados.resumo.total, 3);
    assert.strictEqual(lista.dados.canais.length, 5);
    assert(lista.dados.canais.every((c) => c.falta.length >= 1));
    assert.strictEqual(lista.dados.produtos.length, 3);
  });

  await ok('preparar sem ajustes mostra o que falta; editar corrige', async () => {
    const { api } = montarApi();
    const prep = await chamar(api, 'POST',
      '/api/dinka02/anuncios/preparar',
      { produto_id: 1, canais: ['mercadolivre'] });
    const a = prep.dados.anuncios[0];
    assert.strictEqual(a.validacao.ok, false);
    const fila = await chamar(api, 'POST',
      '/api/dinka02/anuncios/' + a.id + '/enviar-aprovacao', {});
    assert.strictEqual(fila.status, 422);
    const editado = await chamar(api, 'PUT',
      '/api/dinka02/anuncios/' + a.id, AJUSTES_OK);
    assert.strictEqual(editado.dados.anuncio.validacao.ok, true,
      JSON.stringify(editado.dados.anuncio.validacao.erros));
    // Preparar de novo reaproveita o rascunho, sem duplicar.
    const deNovo = await chamar(api, 'POST',
      '/api/dinka02/anuncios/preparar',
      { produto_id: 1, canais: ['mercadolivre'], ajustes: AJUSTES_OK });
    assert.strictEqual(deNovo.dados.anuncios[0].id, a.id);
    const lista = await chamar(api, 'GET', '/api/dinka02/anuncios');
    assert.strictEqual(lista.dados.resumo.total, 1);
  });

  await ok('com credencial conectada: aprovado -> enviado com id da motos03', async () => {
    const estado = estadoSemCredencial();
    estado.canais[0] = Object.assign({}, estado.canais[0],
      { tem_credencial: true, estado_real: 'conectado', falta: [],
        assistente: { campos_salvos: [], faltando: [], completo: true } });
    const { api, chamadasMotos } = montarApi({
      estadoCanais: async () => estado });
    const prep = await chamar(api, 'POST',
      '/api/dinka02/anuncios/preparar',
      { produto_id: 1, canais: ['mercadolivre'], ajustes: AJUSTES_OK });
    const id = prep.dados.anuncios[0].id;
    await chamar(api, 'POST',
      '/api/dinka02/anuncios/' + id + '/enviar-aprovacao', {});
    const aprov = await chamar(api, 'POST',
      '/api/dinka02/anuncios/' + id + '/aprovar', {});
    assert.strictEqual(aprov.dados.anuncio.estado, 'aprovado');
    const envio = await chamar(api, 'POST',
      '/api/dinka02/anuncios/' + id + '/enviar', {});
    assert.strictEqual(envio.dados.enviado, true,
      JSON.stringify(envio.dados));
    assert.strictEqual(envio.dados.anuncio.estado, 'enviado');
    assert.strictEqual(envio.dados.anuncio.anuncio_externo_id, 'MLB123');
    assert.strictEqual(chamadasMotos.length, 1);
    assert.strictEqual(chamadasMotos[0].corpo.acao, 'publicar-produto');
    assert.strictEqual(chamadasMotos[0].corpo.anuncio.preco, 139.99);
    // Enviado não edita nem apaga nem reenvia.
    assert.strictEqual((await chamar(api, 'PUT',
      '/api/dinka02/anuncios/' + id, { titulo: 'Outro título ok' }))
      .status, 409);
    assert.strictEqual((await chamar(api, 'DELETE',
      '/api/dinka02/anuncios/' + id)).status, 409);
    assert.strictEqual((await chamar(api, 'POST',
      '/api/dinka02/anuncios/' + id + '/enviar', {})).status, 409);
  });

  await ok('motos03 recusa ou responde sem prova: estado erro, aprovação mantida', async () => {
    const estado = estadoSemCredencial();
    estado.canais[0] = Object.assign({}, estado.canais[0],
      { tem_credencial: true, estado_real: 'conectado', falta: [],
        assistente: { campos_salvos: [], faltando: [], completo: true } });
    for (const respostaMotos of [
        { status: 200, corpo: { ok: false,
          erro: 'Ação desconhecida: publicar-produto. Use testar-conexao ou listar-produtos.' } },
        { status: 200, corpo: { ok: true } }]) {
      const { api } = montarApi({ estadoCanais: async () => estado,
        respostaMotos });
      const prep = await chamar(api, 'POST',
        '/api/dinka02/anuncios/preparar',
        { produto_id: 2, canais: ['mercadolivre'],
          ajustes: { titulo: 'Moto Elétrica Volt R1 Urbana',
            categoria_canal: 'MLB1234',
            imagens: ['https://exemplo.invalid/volt.jpg'],
            descricao: 'Moto elétrica urbana.' } });
      const id = prep.dados.anuncios[0].id;
      await chamar(api, 'POST',
        '/api/dinka02/anuncios/' + id + '/enviar-aprovacao', {});
      await chamar(api, 'POST',
        '/api/dinka02/anuncios/' + id + '/aprovar', {});
      const envio = await chamar(api, 'POST',
        '/api/dinka02/anuncios/' + id + '/enviar', {});
      assert.strictEqual(envio.dados.enviado, false);
      assert.strictEqual(envio.dados.anuncio.estado, 'erro');
      assert(envio.dados.anuncio.aprovado_em,
        'aprovação continua valendo para tentar de novo');
      assert(envio.dados.erro.length > 10);
    }
  });

  await ok('preço de origem muda depois de aprovado: envio barra e volta à fila', async () => {
    const estado = estadoSemCredencial();
    estado.canais[0] = Object.assign({}, estado.canais[0],
      { tem_credencial: true, estado_real: 'conectado', falta: [],
        assistente: { campos_salvos: [], faltando: [], completo: true } });
    const { api, banco, chamadasMotos } = montarApi({
      estadoCanais: async () => estado });
    const prep = await chamar(api, 'POST',
      '/api/dinka02/anuncios/preparar',
      { produto_id: 1, canais: ['mercadolivre'], ajustes: AJUSTES_OK });
    const id = prep.dados.anuncios[0].id;
    await chamar(api, 'POST',
      '/api/dinka02/anuncios/' + id + '/enviar-aprovacao', {});
    await chamar(api, 'POST',
      '/api/dinka02/anuncios/' + id + '/aprovar', {});
    banco.db.produtos[0].preco = 149.99; // origem mudou
    const envio = await chamar(api, 'POST',
      '/api/dinka02/anuncios/' + id + '/enviar', {});
    assert.strictEqual(envio.status, 422);
    assert.strictEqual(envio.dados.anuncio.estado, 'aguardando_aprovacao');
    assert.strictEqual(envio.dados.anuncio.aprovado_em, null);
    assert.strictEqual(chamadasMotos.length, 0);
  });

  await ok('editar aprovado invalida aprovação; devolver volta a rascunho', async () => {
    const { api } = montarApi();
    const prep = await chamar(api, 'POST',
      '/api/dinka02/anuncios/preparar',
      { produto_id: 1, canais: ['nuvemshop'], ajustes: AJUSTES_OK });
    const id = prep.dados.anuncios[0].id;
    await chamar(api, 'POST',
      '/api/dinka02/anuncios/' + id + '/enviar-aprovacao', {});
    const devolvido = await chamar(api, 'POST',
      '/api/dinka02/anuncios/' + id + '/devolver',
      { motivo: 'rever título' });
    assert.strictEqual(devolvido.dados.anuncio.estado, 'rascunho');
    await chamar(api, 'POST',
      '/api/dinka02/anuncios/' + id + '/enviar-aprovacao', {});
    await chamar(api, 'POST',
      '/api/dinka02/anuncios/' + id + '/aprovar', {});
    const editado = await chamar(api, 'PUT',
      '/api/dinka02/anuncios/' + id,
      { titulo: 'Aspirador de Pó Portátil para Carro' });
    assert.strictEqual(editado.dados.anuncio.estado, 'rascunho');
    assert.strictEqual(editado.dados.anuncio.aprovado_em, null);
    assert(editado.dados.mensagem.includes('invalidada'));
  });

  await ok('ligação: servidor, worker e tela Marketplaces', () => {
    const raiz = path.join(__dirname, '..');
    const servidor = fs.readFileSync(
      path.join(raiz, 'api', 'servidor.cjs'), 'utf8');
    assert(servidor.includes("require('./anuncios-marketplace.cjs')"));
    assert(servidor.includes('anunciosMarketplace.tratar'));
    assert(servidor.includes('estadoCanais'));
    const gerar = fs.readFileSync(
      path.join(raiz, 'ferramentas', 'gerar-worker.cjs'), 'utf8');
    assert(gerar.includes("embutir('anuncios-marketplace.cjs'"));
    assert(gerar.includes('__anunciosMktApi.tratar'));
    const tela = fs.readFileSync(
      path.join(raiz, 'public', 'index.html'), 'utf8');
    for (const trecho of ['Publicar produto nos marketplaces',
        'ObjetoAnuncios', '/api/dinka02/anuncios/preparar',
        'Enviar para aprovação', 'Enviar ao canal',
        'pronto_sem_credencial', 'somente leitura'])
      assert(tela.includes(trecho), trecho);
  });

  console.log('\n' + passou + ' testes passaram.');
})().catch((e) => { console.error('FALHOU:', e); process.exit(1); });
