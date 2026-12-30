// Testes locais do Dinka02 — sem banco, sem rede, sem postar nada.
// Rodar: node test/teste.cjs
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const orq = require('../api/orquestrador.cjs');
const { criarDinka02, CONFIG } = require('../api/dinka02.cjs');
const sinc = require('../api/sincronizar.cjs');

let passou = 0;
function ok(nome, fn) {
  return Promise.resolve().then(fn).then(() => { passou++; console.log('ok -', nome); });
}

(async () => {
  const pub = { id: 1, titulo: 'Aspirador de Pó Portátil',
    texto: 'Limpa cantinho, carro e teclado sem fio.',
    categoria: 'casa utilidades', preco_checkout: 139.99,
    condicao: 'frete grátis, paga na entrega',
    link_checkout: 'https://exemplo.invalid/checkout', estado: 'rascunho' };
  const fbNovo = { id: 1, nome: 'Casa Prática — Facebook', tipo: 'facebook', estado: 'a_criar' };
  const ig = { id: 2, nome: 'Casa Prática — Instagram', tipo: 'instagram', estado: 'vinculado' };
  const site = { id: 3, nome: 'invista.top (Wix)', tipo: 'site', estado: 'vinculado' };

  await ok('adaptação: conta nova não recebe link de venda (contenção)', () => {
    const pac = orq.adaptar(pub, fbNovo);
    assert(!pac.texto.includes('exemplo.invalid'), 'link vazou p/ conta nova');
    assert(pac.avisos.some((a) => a.includes('Contenção')));
    assert(pac.texto.includes('R$ 139,99'));
    assert.strictEqual(pac.estado, 'preparada_sem_postar');
  });
  await ok('adaptação: Instagram sem link clicável, com hashtags', () => {
    const pac = orq.adaptar(pub, ig);
    assert(pac.texto.includes('Link na bio'));
    assert(pac.hashtags.includes('#casa'));
  });
  await ok('adaptação: site vinculado recebe link e preço do checkout', () => {
    const pac = orq.adaptar(pub, site);
    assert(pac.texto.includes('exemplo.invalid'));
  });
  await ok('trava: rascunho não pula para publicada nem preparada', () => {
    assert.throws(() => orq.transitar(pub, 'publicada'), /não permitida/);
    assert.throws(() => orq.transitar(pub, 'preparada_sem_postar'), /não permitida/);
    assert.throws(() => orq.montarFila(pub, [ig]), /sem aprovação/);
  });
  await ok('fluxo com aprovação monta fila preparada sem postar', () => {
    let p = orq.transitar(pub, 'aguardando_aprovacao');
    p = orq.transitar(p, 'aprovada', 'Renato');
    assert(p.aprovada_em && p.aprovada_por === 'Renato');
    const fila = orq.montarFila(p, [fbNovo, ig, site]);
    assert.strictEqual(fila.length, 3);
    assert(fila.every((f) => f.estado === 'preparada_sem_postar'));
    p = orq.transitar(p, 'preparada_sem_postar');
    assert.strictEqual(p.estado, 'preparada_sem_postar');
  });
  await ok('contenção: promessa proibida, preço divergente, canal bloqueado', () => {
    const problemas = orq.validarContencao(
      Object.assign({}, pub, { texto: 'Emagreça com milagre', preco_publicacao: 99 }),
      [{ nome: 'X', estado: 'bloqueado' }], []);
    assert(problemas.length >= 3, problemas.join(' | '));
  });
  await ok('config: tabelas e públicas no padrão (escrita só Admin)', () => {
    assert.strictEqual(CONFIG.servico, 'dinka02');
    for (const t of ['lojas','canais','produtos','publicacoes','publicacao_canais','clientes','pedidos','contas'])
      assert(CONFIG.tabelas.includes(t), t);
    assert(!CONFIG.publicas.includes('clientes'));
    assert(!CONFIG.tabelas.includes('configurar'));
  });
  await ok('rota preparar: prévia sem gravar e sem postar', async () => {
    const d02 = criarDinka02({ sqlNeon: async () => { throw new Error('não devia ir ao banco'); },
      orquestrador: orq });
    const req = new Request('http://x/api/publicacoes/preparar', { method: 'POST',
      body: JSON.stringify({ publicacao: pub, canais: [fbNovo, ig] }) });
    const r = await d02.tratar(req, {});
    const dados = await r.json();
    assert.strictEqual(r.status, 200);
    assert.strictEqual(dados.pacotes.length, 2);
    assert(dados.aviso.includes('sem postar'));
  });
  await ok('rota aprovar sem token Admin é recusada', async () => {
    const d02 = criarDinka02({ sqlNeon: async () => [], orquestrador: orq });
    const req = new Request('http://x/api/publicacoes/1/aprovar', { method: 'POST', body: '{}' });
    const r = await d02.tratar(req, { ADMIN_TOKEN: 'segredo-de-teste' });
    assert.strictEqual(r.status, 401);
  });
  await ok('página tem todas as telas e a trava visível', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    for (const trecho of ['Dashboard','Lojas','Marketplaces','Produtos','CRM','ERP',
      'Orquestrador de Publicações','Canais','Contenção','Admin Configurações',
      'Casa Prática','Sem aprovação, nada sai','Onde pegar',
      // v1.7.0 absorção Admin Casa Prática na Gestão das Lojas
      'glo-assunto-configuracoes','glo-assunto-margem',
      'glo-assunto-pedidos','loja_config','margem_produtos',
      'pedidos_casa','Código do produto (Código Logzz)',
      'Código cadastrado ✓','estadoCodigoCasa','Código Logzz novo',
      'margemProdutoCasa','sem margem cadastrada',
      'Admin antigo segue no ar'])
      assert(html.includes(trecho), 'faltou: ' + trecho);
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    scripts.forEach((s) => new Function(s));
  });
  await ok('schema+seed: canais Casa Prática, marketplaces, 4 sites, publicação teste', () => {
    const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
    const seed = fs.readFileSync(path.join(__dirname, '..', 'db', 'seed.sql'), 'utf8');
    for (const t of CONFIG.tabelas.concat(['configurar']))
      assert(schema.includes('create table if not exists ' + t), t);
    for (const trecho of ['Casa Prática — Facebook','Casa Prática — TikTok','Casa Prática — YouTube',
      'Mercado Livre','Shopee','invista.top','Site Wix 4','aguardando_aprovacao','Aspirador'])
      assert(seed.includes(trecho), 'seed faltou: ' + trecho);
  });


// v0.2.0
await ok('sync: mapeia produto Motos com desconto só quando menor', () => {
  const p = sinc.mapearProdutoMotos({ id: 100000, name: 'Volt R1', price: '32994',
    discount_enabled: true, discount_price: '29990', status: 'active', category_id: 100 },
    { '100': 'Urbana' });
  assert.strictEqual(p.preco, 29990); assert.strictEqual(p.preco_original, 32994);
  assert.strictEqual(p.categoria, 'Urbana'); assert.strictEqual(p.origem_id, '100000');
});
await ok('sync: Logzz verificado 27/12, Progressiva R$150 principal', () => {
  const [a, pr, oa, mac] = sinc.PRODUTOS_LOGZZ_VERIFICADOS;
  assert.strictEqual(a.preco, 139.99); assert.strictEqual(a.comissao, 56);
  assert.strictEqual(pr.preco, 150); assert.strictEqual(pr.comissao, 67.50);
  assert.ok(pr.link_checkout.includes('nova-oferta--01-prog-sem-entrega-garantida-1907'));
  assert.deepStrictEqual(pr.dados.ofertas_alternativas.map((o) => [o.preco, o.comissao]),
    [[170, 76.50], [198, 89.10]]);
  assert.strictEqual(oa.ativo, true); assert.strictEqual(oa.preco, null);
  assert.strictEqual(mac.ativo, false);
  assert.ok(mac.dados.afiliação.includes('aguardando produtor'));
});
await ok('contenção: canal bloqueado não recebe link', () => {
  const pac = orq.adaptar({ titulo: 'X', texto: 'oi', link_checkout: 'https://exemplo.com' },
    { nome: 'FB', tipo: 'facebook', estado: 'bloqueado' });
  assert.strictEqual(pac.link, ''); assert.ok(!pac.texto.includes('exemplo.com'));
});


  console.log('\n' + passou + ' testes passaram.');
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
