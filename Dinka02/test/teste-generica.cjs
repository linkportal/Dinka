// Testes da migração p/ API genérica (v0.6.0): health/versão/dados/
// configurar A–F/objetos com métodos próprios, sem quebrar as rotas
// próprias. SQL e loja falsos — nenhum banco/Worker real é tocado.
// Rodar: node test/teste-generica.cjs
'use strict';
const assert = require('assert');
const { criarApiGenerica } = require('../api/generica.cjs');
const { objetos } = require('../api/objetos.cjs');
const { CONFIG } = require('../api/dinka02.cjs');

let passou = 0;
async function ok(nome, fn) { await fn(); passou++; console.log('ok -', nome); }

(async () => {
  const sqlFalso = async (env, query) => {
    if (/select 1/.test(query)) return [{ ok: 1 }];
    if (/information_schema\.columns/.test(query))
      return ['id', 'nome', 'fonte', 'ativo'].map((c) => ({ column_name: c }));
    if (/as lojas/.test(query))
      return [{ lojas: 4, canais: 14, produtos_ativos: 109 }];
    if (/group by fonte/.test(query))
      return [{ fonte: 'invistatop01', total: 8, ativos: 8 }];
    if (/from lojas/.test(query)) return [{ id: 1, nome: 'Motos03' }];
    if (/from canais/.test(query)) return [{ id: 1, nome: 'Casa Prática — Facebook' }];
    if (/from produtos/.test(query)) return [{ id: 1, nome: 'Imóvel (exemplo)', fonte: 'invistatop01' }];
    if (/from categorias/.test(query)) return [{ id: 1, nome: 'residential' }];
    if (/from publicacoes/.test(query)) return [{ id: 1, estado: 'aguardando_aprovacao' }];
    if (/from publicacao_canais/.test(query)) return [{ id: 1, estado: 'preparada_sem_postar' }];
    throw new Error('SQL inesperado no teste: ' + query);
  };
  const mapa = new Map([['ADMIN_TOKEN', 'enc:v1:nao-importa']]);
  const loja = { listar: async () => new Map(mapa),
    salvar: async (env, nome, valor) => { mapa.set(nome, valor); } };
  const api = criarApiGenerica(Object.assign({}, CONFIG,
    { objetos, sqlImpl: sqlFalso, lojaConfigurar: loja }));
  const env = { DATABASE_URL: 'postgres://falso', ADMIN_TOKEN: 'token-teste' };
  const req = (metodo, caminho, corpo, token) => new Request(
    'http://localhost' + caminho, { method: metodo,
      headers: { 'Content-Type': 'application/json',
        ...(token ? { 'X-Admin-Token': token } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined });

  await ok('health/versão pela genérica: dinka02 0.6.0', async () => {
    let r = await api.tratar(req('GET', '/api/health'), env);
    let d = await r.json();
    assert.strictEqual(r.status, 200);
    assert.strictEqual(d.servico, 'dinka02');
    assert.strictEqual(d.versao, require('../package.json').version);
    assert.strictEqual(d.database, 'neon conectado');
    r = await api.tratar(req('GET', '/api/versao'), env);
    assert.deepStrictEqual(await r.json(), { versao: require('../package.json').version, servico: 'dinka02' });
  });

  await ok('registro /api/objetos lista os 6 objetos', async () => {
    const r = await api.tratar(req('GET', '/api/objetos'), env);
    const d = await r.json();
    assert.deepStrictEqual(d.objetos.map((o) => o.nome),
      ['Lojas', 'Canais', 'Produtos', 'Categorias', 'Resumo', 'Publicacoes']);
    const dash = d.objetos.find((o) => o.nome === 'Resumo')
      .metodos.find((m) => m.nome === 'dashboard');
    assert.strictEqual(dash.publico, false);
    assert.strictEqual(dash.rota, '/api/objeto/Resumo/dashboard');
  });

  await ok('métodos públicos: Lojas/Canais/Produtos/Categorias.listar', async () => {
    for (const nome of ['Lojas', 'Canais', 'Produtos', 'Categorias']) {
      const r = await api.tratar(req('GET', '/api/objeto/' + nome + '/listar'), env);
      const d = await r.json();
      assert.strictEqual(r.status, 200, nome);
      assert.strictEqual(d.ok, true); assert.strictEqual(d.resultado.length, 1);
    }
    const r = await api.tratar(
      req('GET', '/api/objeto/Produtos/listar?fonte=invistatop01'), env);
    assert.strictEqual((await r.json()).resultado[0].fonte, 'invistatop01');
  });

  await ok('métodos Admin: sem token 401, com token responde', async () => {
    for (const rota of ['/api/objeto/Resumo/dashboard',
        '/api/objeto/Produtos/resumo', '/api/objeto/Publicacoes/listar',
        '/api/objeto/Publicacoes/fila']) {
      const sem = await api.tratar(req('GET', rota), env);
      assert.strictEqual(sem.status, 401, rota);
      const com = await api.tratar(req('GET', rota, null, 'token-teste'), env);
      assert.strictEqual(com.status, 200, rota);
      assert.strictEqual((await com.json()).ok, true);
    }
  });

  await ok('dados: pública lê, configurar bloqueada, escrita sem token 401', async () => {
    let r = await api.tratar(req('GET', '/api/dados/produtos'), env);
    assert.strictEqual(r.status, 200);
    r = await api.tratar(req('GET', '/api/dados/configurar'), env);
    assert.strictEqual(r.status, 403);
    r = await api.tratar(req('GET', '/api/dados/clientes'), env);
    assert.strictEqual(r.status, 401);
    r = await api.tratar(req('POST', '/api/dados/produtos',
      { acao: 'insert', dados: { nome: 'X' } }), env);
    assert.strictEqual(r.status, 401);
  });

  await ok('configurar: estado A–F abre sem token e sem valor', async () => {
    const r = await api.tratar(req('GET', '/api/configurar'), env);
    const d = await r.json();
    assert.strictEqual(r.status, 200);
    assert.strictEqual(d.modo, 'estado');
    assert.strictEqual(d.chaves.length, 6);
    assert.ok(!JSON.stringify(d).includes('enc:v1'), 'valor nunca volta');
    const salvar = await api.tratar(req('POST', '/api/configurar',
      { nome: 'PASTA_BACKUP', valor: 'C:\\Bak' }), env);
    assert.strictEqual(salvar.status, 401);
  });

  await ok('objeto/método inexistente: 404 explicando o registro', async () => {
    let r = await api.tratar(req('GET', '/api/objeto/Nada/listar'), env);
    assert.strictEqual(r.status, 404);
    r = await api.tratar(req('GET', '/api/objeto/Lojas/nada'), env);
    assert.strictEqual(r.status, 404);
  });

  console.log('\n' + passou + ' testes passaram.');
})().catch((e) => { console.error('FALHOU:', e); process.exit(1); });
