// Testes v1.4.0 — menus (lateral/superior), credenciais com resumo
// e próximo passo, anúncios em massa, atalhos para todas as telas.
// Sem banco, sem rede, nada publicado. Rodar: node test/teste-v140.cjs
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const conta = require('../api/conta.cjs');
const mkt = require('../api/marketplaces.cjs');
const an = require('../api/anuncios-marketplace.cjs');

let passou = 0;
function ok(nome, fn) {
  return Promise.resolve().then(fn).then(() => {
    passou++; console.log('ok -', nome);
  });
}
const ENV = { ADMIN_TOKEN: 'token-teste' };

(async () => {
  await ok('atalhos: qualquer tela do menu vale (31 telas)', () => {
    assert.strictEqual(conta.TELAS.length, 31);
    assert.deepStrictEqual(
      conta.validarAtalhos(['gestao', 'impostos', 'backup', 'gestao']),
      ['gestao', 'impostos', 'backup']);
    assert.throws(() => conta.validarAtalhos(['tela_que_nao_existe']),
      /desconhecida/);
  });

  await ok('credenciais: resumo honesto, conectado só com teste', () => {
    const canais = [
      { canal: 'mercadolivre', nome: 'Mercado Livre',
        estado_real: 'sem_credencial', tem_credencial: false,
        campos: mkt.ASSISTENTE.mercadolivre.campos,
        assistente: { faltando: ['seller_id', 'access_token'] },
        falta: [] },
      { canal: 'nuvemshop', nome: 'Nuvemshop',
        estado_real: 'pronto_para_testar', tem_credencial: true,
        campos: [], assistente: { faltando: [] }, falta: [] },
      { canal: 'wix', nome: 'Wix', estado_real: 'conectado',
        tem_credencial: true, campos: [],
        assistente: { faltando: [] }, falta: [] },
    ];
    const r = mkt.resumirCanais(canais);
    assert.strictEqual(r.conectados, 1);
    assert.strictEqual(r.prontos_para_testar, 1);
    assert.strictEqual(r.sem_credencial, 1);
    assert(r.texto.includes('1 de 3 canais conectados'));
    assert.strictEqual(r.proximo_passo.canal, 'mercadolivre');
    assert.strictEqual(r.proximo_passo.acao, 'preencher_campo');
    assert(r.proximo_passo.texto.includes('Seller ID'));
    // Sem o ML na frente, próximo passo é testar a Nuvemshop.
    const r2 = mkt.resumirCanais(canais.slice(1));
    assert.strictEqual(r2.proximo_passo.acao, 'testar');
    // Tudo conectado: sem próximo passo.
    assert.strictEqual(mkt.resumirCanais([canais[2]]).proximo_passo,
      null);
  });

  await ok('credenciais: progresso por canal (Bling código ou refresh)', () => {
    assert.deepStrictEqual(mkt.progressoCanal('mercadolivre',
      ['seller_id']), { salvos: 1, obrigatorios: 2 });
    assert.deepStrictEqual(mkt.progressoCanal('bling',
      ['client_id', 'client_secret']),
      { salvos: 2, obrigatorios: 3 });
    assert.deepStrictEqual(mkt.progressoCanal('bling',
      ['client_id', 'client_secret', 'refresh_token']),
      { salvos: 3, obrigatorios: 3 });
  });

  // Anúncios em massa com banco falso mínimo.
  const produto = { id: 1, nome: 'Volt R1 Moto Elétrica',
    categoria: 'Urbana', preco: 100, fonte: 'motos03', ativo: true,
    dados: {} };
  const base = { produto_id: 1, canal: 'nuvemshop',
    channel_site_id: null, titulo: 'Volt R1 Moto Elétrica',
    descricao: 'desc', preco: 100, preco_origem: 100, estoque: 2,
    categoria: 'Urbana', categoria_canal: '', sku: 'V1',
    imagens: ['https://exemplo.com/foto.jpg'],
    validacao: { ok: true, erros: [], avisos: [] }, falta: [],
    dados: {}, aprovado_em: null, aprovado_por: '',
    enviado_em: null, anuncio_externo_id: '', url_externa: '',
    ultimo_erro: '' };
  function bancoFalso() {
    const db = { anuncios: [
      Object.assign({}, base, { id: 1, estado: 'rascunho' }),
      Object.assign({}, base, { id: 2, estado: 'rascunho',
        canal: 'wix', imagens: [] }), // inválido: sem imagem
      Object.assign({}, base, { id: 3, estado: 'aprovado',
        canal: 'bling', aprovado_em: '2026-12-28T00:00:00Z',
        aprovado_por: 'Renato', preco: 90 }), // preço mudou: inválido
      Object.assign({}, base, { id: 4, estado: 'enviado',
        canal: 'mercadolivre', categoria_canal: 'MLB1' }),
    ] };
    async function sql(env, query, params) {
      const q = query.replace(/\s+/g, ' ').trim().toLowerCase();
      const p = params || [];
      if (q.startsWith('create table') || q.startsWith('create index') ||
          q.startsWith('insert into auditoria')) return [];
      if (q.includes('from produtos where id')) return [produto];
      if (q.includes("from anuncios_marketplace where estado <> 'enviado'"))
        return db.anuncios.filter((a) => a.estado !== 'enviado')
          .map((a) => JSON.parse(JSON.stringify(a)));
      if (q.includes("from anuncios_marketplace where estado = 'rascunho'"))
        return db.anuncios.filter((a) => a.estado === 'rascunho')
          .map((a) => JSON.parse(JSON.stringify(a)));
      if (q.startsWith('update anuncios_marketplace')) {
        const row = db.anuncios.find((a) => a.id === p[0]);
        Object.assign(row, { estado: p[11],
          validacao: JSON.parse(p[13]) });
        return [JSON.parse(JSON.stringify(row))];
      }
      throw new Error('sql falso não conhece: ' + q);
    }
    return { db, sql };
  }
  const chamar = async (api, caminho, token) => {
    const r = await api.tratar(new Request('http://localhost' + caminho,
      { method: 'POST', headers: { 'Content-Type': 'application/json',
        ...(token === null ? {} : { 'X-Admin-Token': ENV.ADMIN_TOKEN }) },
        body: '{}' }), ENV);
    return { status: r.status, dados: await r.json() };
  };

  await ok('anúncios: conferir fila invalida aprovação que quebrou', async () => {
    const { db, sql } = bancoFalso();
    const api = an.criarAnunciosMarketplace({ sql,
      estadoCanais: async () => ({ registros: [] }) });
    const r = await chamar(api, '/api/dinka02/anuncios/revalidar-todos');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.dados.conferidos, 3); // enviado fica fora
    assert.strictEqual(r.dados.validos, 1);
    assert.strictEqual(r.dados.invalidos, 2);
    assert.strictEqual(r.dados.aprovacoes_invalidadas, 1);
    assert.strictEqual(db.anuncios.find((a) => a.id === 3).estado,
      'aguardando_aprovacao');
    assert.strictEqual(db.anuncios.find((a) => a.id === 4).estado,
      'enviado');
    assert(r.dados.mensagem.includes('Nada foi enviado'));
  });

  await ok('anúncios: massa p/ aprovação só válidos, sem aprovar', async () => {
    const { db, sql } = bancoFalso();
    const api = an.criarAnunciosMarketplace({ sql,
      estadoCanais: async () => ({ registros: [] }) });
    const r = await chamar(api,
      '/api/dinka02/anuncios/enviar-aprovacao-todos');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.dados.enviados_para_aprovacao, 1);
    assert.strictEqual(r.dados.barrados.length, 1);
    assert.strictEqual(r.dados.barrados[0].id, 2);
    assert.strictEqual(db.anuncios.find((a) => a.id === 1).estado,
      'aguardando_aprovacao');
    assert.strictEqual(db.anuncios.find((a) => a.id === 2).estado,
      'rascunho');
    assert(r.dados.mensagem.includes('Nada foi aprovado'));
    const semToken = await chamar(api,
      '/api/dinka02/anuncios/revalidar-todos', null);
    assert.strictEqual(semToken.status, 401);
  });

  await ok('página: menu lateral por assunto + atalhos no topo', () => {
    const html = fs.readFileSync(
      path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    for (const trecho of ['id="menu-busca"', 'id="menu-grupos"',
      'MENU_GRUPOS', 'Lojas e Marketplaces',
      'Publicações e Atendimento', 'data-menu-grupo',
      'id="atalhos-topo"', 'Meus atalhos', 'data-atalho-remover',
      'atalho-adicionar', 'persistirAtalhos', 'carregarAtalhos',
      'id="caminho-tela"', 'id="marca-nome"',
      'id="botao-notificacoes"', 'Próximo passo',
      'Conferir a fila inteira', 'Enviar rascunhos válidos',
      'Gestão das lojas absorvidas', 'v1.4.0'])
      assert(html.includes(trecho), 'faltou: ' + trecho);
    // Toda tela do MENU está em exatamente um grupo do submenu.
    const menu = html.match(/const MENU = \[([\s\S]*?)\];/)[1];
    const ids = [...menu.matchAll(/\['([a-z_]+)','/g)].map((m) => m[1]);
    const grupos = html.match(/const MENU_GRUPOS = \[([\s\S]*?)\];/)[1];
    for (const id of ids)
      assert.strictEqual(
        (grupos.match(new RegExp("'" + id + "'", 'g')) || []).length, 1,
        'tela fora/duplicada no submenu: ' + id);
    assert.deepStrictEqual(ids.slice().sort(),
      conta.TELAS.slice().sort());
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
      .map((m) => m[1]);
    scripts.forEach((s) => new Function(s));
  });

  console.log('\n' + passou + ' testes v1.4.0 passaram.');
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
