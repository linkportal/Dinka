// Testes do calendário/fila/métricas — sql falso em memória, sem banco,
// sem rede. Estilo test/teste-catalogo.cjs.
// Rodar: node test/teste-calendario.cjs
'use strict';
const assert = require('assert');
const cal = require('../api/calendario.cjs');

let passou = 0;
function ok(nome, fn) {
  return Promise.resolve().then(fn).then(() => { passou++; console.log('ok -', nome); });
}

// Fixtures: semana a partir de 2026-12-28 (horários UTC ao meio-dia =
// 09h em São Paulo, mesmo dia; um caso 02:30Z = 23:30 do dia anterior).
const CANAIS = [
  { id: 1, nome: 'Casa Prática', tipo: 'facebook', estado: 'a_criar', papel: 'principal' },
  { id: 2, nome: 'Casa Prática', tipo: 'instagram', estado: 'aquecendo', papel: 'principal' },
];
const PUBLICACOES = [
  { id: 10, titulo: 'Aspirador', estado: 'agendada',
    agendada_para: '2026-12-28T12:00:00.000Z', criado_em: '2026-12-26T12:00:00.000Z' },
  { id: 11, titulo: 'Progressiva (sem agendar, vale criado_em)', estado: 'rascunho',
    agendada_para: null, criado_em: '2026-12-30T12:00:00.000Z' },
  { id: 12, titulo: 'Virada de dia em SP', estado: 'preparada_sem_postar',
    agendada_para: '2026-12-29T02:30:00.000Z', criado_em: '2026-12-27T12:00:00.000Z' },
  { id: 13, titulo: 'Fora: semana seguinte', estado: 'agendada',
    agendada_para: '2027-01-05T12:00:00.000Z', criado_em: '2026-12-27T12:00:00.000Z' },
  { id: 14, titulo: 'Fora: antes da janela', estado: 'publicada',
    agendada_para: '2026-12-27T12:00:00.000Z', criado_em: '2026-12-20T12:00:00.000Z' },
];
const FILA = [
  { id: 100, publicacao_id: 10, canal_id: 1, estado: 'preparada_sem_postar',
    agendada_para: '2026-12-28T12:00:00.000Z' },
  { id: 101, publicacao_id: 10, canal_id: 2, estado: 'preparada_sem_postar',
    agendada_para: null }, // herda agendada_para da publicação
  { id: 102, publicacao_id: 12, canal_id: 1, estado: 'publicada',
    agendada_para: '2026-12-29T02:30:00.000Z', url_publicada: '' },
];

// sql(env, texto, params) falso e com estado (métricas gravadas voltam).
function sqlFalso(chamadas) {
  const metricas = [];
  let proximoId = 1;
  return async (env, texto, params) => {
    chamadas.push({ texto, params });
    if (texto.includes('insert into publicacao_metricas')) {
      const m = { id: proximoId++, publicacao_id: params[0], canal_id: params[1],
        visualizacoes: params[2], cliques: params[3], respostas: params[4],
        pedidos: params[5], receita: params[6], observacao: params[7],
        origem: 'manual', registrado_em: params[8] || '2026-12-28T15:00:00.000Z' };
      metricas.push(m);
      return [m];
    }
    if (texto.includes('from publicacao_metricas')) {
      let rows = metricas.filter((m) => m.publicacao_id === params[0]);
      if (texto.includes('m.canal_id = $2')) {
        rows = rows.filter((m) => m.canal_id === params[1]);
      }
      return rows.slice().reverse().map((m) => Object.assign({}, m, {
        canal_nome: (CANAIS.find((c) => c.id === m.canal_id) || {}).nome || null,
        canal_tipo: (CANAIS.find((c) => c.id === m.canal_id) || {}).tipo || null,
      }));
    }
    if (texto.includes('from publicacoes p')) {
      // Devolve TODAS (sem o filtro de janela do SQL real): quem exclui
      // fora da janela aqui é agruparSemana, que é o que se quer provar.
      return PUBLICACOES.map((p) => Object.assign({}, p, {
        canais: FILA.filter((f) => f.publicacao_id === p.id).map((f) => ({
          canal_id: f.canal_id,
          canal_nome: CANAIS.find((c) => c.id === f.canal_id).nome,
          canal_tipo: CANAIS.find((c) => c.id === f.canal_id).tipo,
          estado: f.estado, agendada_para: f.agendada_para,
        })),
      }));
    }
    if (texto.includes('from publicacao_canais pc')) {
      let rows = FILA.map((f) => {
        const canal = CANAIS.find((c) => c.id === f.canal_id);
        const pub = PUBLICACOES.find((p) => p.id === f.publicacao_id);
        return Object.assign({}, f, {
          canal_nome: canal.nome, canal_tipo: canal.tipo,
          canal_estado: canal.estado, canal_papel: canal.papel,
          publicacao_titulo: pub.titulo, publicacao_estado: pub.estado,
          publicacao_agendada_para: pub.agendada_para,
        });
      });
      const pega = (trecho) => {
        const m = new RegExp(trecho.replace('.', '\\.') + ' = \\$(\\d+)').exec(texto);
        return m ? params[Number(m[1]) - 1] : null;
      };
      const canalId = pega('pc.canal_id');
      if (canalId != null) rows = rows.filter((r) => r.canal_id === canalId);
      const estado = pega('pc.estado');
      if (estado != null) rows = rows.filter((r) => r.estado === estado);
      return rows;
    }
    if (texto.includes('from publicacoes where id')) {
      return PUBLICACOES.filter((p) => p.id === params[0]);
    }
    if (texto.includes('from canais where id')) {
      return CANAIS.filter((c) => c.id === params[0]);
    }
    throw new Error('sql falso sem rota para: ' + texto.slice(0, 80));
  };
}

const ENV = { ADMIN_TOKEN: 'token-de-teste' };
function pedido(caminho, opcoes) {
  const o = opcoes || {};
  return new Request('http://localhost' + caminho, {
    method: o.method || 'GET',
    headers: Object.assign({ 'Content-Type': 'application/json' },
      o.semToken ? {} : { 'x-admin-token': o.token || ENV.ADMIN_TOKEN }),
    body: o.body ? JSON.stringify(o.body) : undefined,
  });
}

(async () => {
  await ok('agruparSemana: grade de 7 dias, agrupamento e fora da janela excluído', () => {
    const r = cal.agruparSemana(PUBLICACOES, '2026-12-28', 7);
    assert.strictEqual(r.inicio, '2026-12-28');
    assert.strictEqual(r.fim, '2027-01-03');
    assert.strictEqual(r.grade.length, 7);
    assert.strictEqual(r.total, 3);
    assert.strictEqual(r.fora_da_janela, 2); // ids 13 e 14 fora
    const porData = {};
    r.grade.forEach((d) => { porData[d.data] = d.publicacoes.map((p) => p.id); });
    // 29/12 02:30Z = 28/12 23:30 em São Paulo: id 12 cai no dia 28.
    assert.deepStrictEqual(porData['2026-12-28'], [10, 12]);
    assert.deepStrictEqual(porData['2026-12-30'], [11]);      // sem agendar: criado_em
    assert.deepStrictEqual(porData['2026-12-29'], []);
    assert.strictEqual(r.grade[0].total, 2);
    assert.strictEqual(r.grade[0].publicacoes[1].agendada, true);
    assert.strictEqual(r.grade[2].publicacoes[0].agendada, false);
    // dias fora do padrão e inicio inválido
    assert.strictEqual(cal.agruparSemana([], '2026-12-28', 1).grade.length, 1);
    assert.throws(() => cal.agruparSemana([], '28/12/2026', 7), /inicio inválido/);
    assert.throws(() => cal.agruparSemana([], '2026-02-30', 7), /inicio inválido/);
  });

  await ok('resumirMetricas: totais, conversão cliques->pedidos e quebra por canal', () => {
    const r = cal.resumirMetricas([
      { canal_id: 1, canal_nome: 'Casa Prática', visualizacoes: 1000, cliques: 100,
        respostas: 10, pedidos: 5, receita: 699.95 },
      { canal_id: 2, visualizacoes: 500, cliques: 50, respostas: 2, pedidos: 5, receita: 300 },
      { canal_id: null, visualizacoes: 0, cliques: 0, respostas: 1, pedidos: 0, receita: 0 },
    ]);
    assert.strictEqual(r.totais.registros, 3);
    assert.strictEqual(r.totais.visualizacoes, 1500);
    assert.strictEqual(r.totais.cliques, 150);
    assert.strictEqual(r.totais.pedidos, 10);
    assert.strictEqual(r.totais.receita, 999.95);
    assert.strictEqual(r.totais.conversao_cliques_pedidos, 0.0667);
    assert.strictEqual(r.totais.conversao_percentual, 6.67);
    assert.strictEqual(r.por_canal.length, 3);
    assert.strictEqual(r.por_canal[0].conversao_percentual, 5);
    // Sem cliques: conversão null, nunca 0 inventado.
    assert.strictEqual(cal.resumirMetricas([]).totais.conversao_cliques_pedidos, null);
    assert.strictEqual(cal.resumirMetricas([{ cliques: 0, pedidos: 0 }])
      .totais.conversao_percentual, null);
  });

  await ok('GET calendario: grade com estado e canais, janela nos params', async () => {
    const chamadas = [];
    const api = cal.criarCalendario({ sql: sqlFalso(chamadas) });
    const resp = await api.tratar(
      pedido('/api/publicacoes/calendario?inicio=2026-12-28&dias=7'), ENV);
    assert.strictEqual(resp.status, 200);
    const corpo = await resp.json();
    assert.strictEqual(corpo.grade.length, 7);
    assert.strictEqual(corpo.total, 3);
    const dia28 = corpo.grade[0];
    const aspirador = dia28.publicacoes.find((p) => p.id === 10);
    assert.strictEqual(aspirador.estado, 'agendada');
    assert.strictEqual(aspirador.canais.length, 2);
    assert.strictEqual(aspirador.canais[0].canal_tipo, 'facebook');
    assert.deepStrictEqual(chamadas[0].params, ['2026-12-28', 7]);
    const invalida = await api.tratar(
      pedido('/api/publicacoes/calendario?inicio=ontem'), ENV);
    assert.strictEqual(invalida.status, 400);
  });

  await ok('GET fila: agrupada por canal, com estado/agendada_para e filtros', async () => {
    const api = cal.criarCalendario({ sql: sqlFalso([]) });
    const resp = await api.tratar(pedido('/api/publicacoes/fila'), ENV);
    assert.strictEqual(resp.status, 200);
    const corpo = await resp.json();
    assert.strictEqual(corpo.total, 3);
    assert.strictEqual(corpo.por_canal.length, 2);
    const fb = corpo.por_canal.find((g) => g.canal_id === 1);
    assert.strictEqual(fb.canal_tipo, 'facebook');
    assert.strictEqual(fb.total, 2);
    assert.deepStrictEqual(fb.por_estado,
      { preparada_sem_postar: 1, publicada: 1 });
    assert.strictEqual(fb.itens[0].publicacao_titulo, 'Aspirador');
    const ig = corpo.por_canal.find((g) => g.canal_id === 2);
    // Sem agendada_para no pacote: herda a da publicação.
    assert.strictEqual(ig.itens[0].agendada_para, '2026-12-28T12:00:00.000Z');

    const filtrada = await (await api.tratar(
      pedido('/api/publicacoes/fila?canal_id=1&estado=publicada'), ENV)).json();
    assert.strictEqual(filtrada.total, 1);
    assert.strictEqual(filtrada.por_canal[0].itens[0].id, 102);
    assert.deepStrictEqual(filtrada.filtros, { canal_id: 1, estado: 'publicada' });
  });

  await ok('POST metricas grava e GET lista, totaliza e converte', async () => {
    const api = cal.criarCalendario({ sql: sqlFalso([]) });
    const gravada = await api.tratar(pedido('/api/publicacoes/10/metricas', {
      method: 'POST',
      body: { canal_id: 1, visualizacoes: 1000, cliques: 100, respostas: 10,
        pedidos: 5, receita: 699.95, observacao: 'conferido no Facebook' },
    }), ENV);
    assert.strictEqual(gravada.status, 201);
    const g = await gravada.json();
    assert.strictEqual(g.metrica.origem, 'manual');
    assert.strictEqual(g.metrica.pedidos, 5);

    await api.tratar(pedido('/api/publicacoes/10/metricas', {
      method: 'POST',
      body: { canal_id: 2, visualizacoes: 500, cliques: 50, pedidos: 5, receita: '300,00' },
    }), ENV);

    const lista = await (await api.tratar(
      pedido('/api/publicacoes/10/metricas'), ENV)).json();
    assert.strictEqual(lista.metricas.length, 2);
    assert.strictEqual(lista.totais.cliques, 150);
    assert.strictEqual(lista.totais.receita, 999.95);
    assert.strictEqual(lista.totais.conversao_percentual, 6.67);
    assert.strictEqual(lista.por_canal.length, 2);

    // Validações: negativo, tudo vazio, publicação e canal inexistentes.
    const negativa = await api.tratar(pedido('/api/publicacoes/10/metricas', {
      method: 'POST', body: { cliques: -1 } }), ENV);
    assert.strictEqual(negativa.status, 400);
    const vazia = await api.tratar(pedido('/api/publicacoes/10/metricas', {
      method: 'POST', body: {} }), ENV);
    assert.strictEqual(vazia.status, 400);
    const semPub = await api.tratar(pedido('/api/publicacoes/999/metricas', {
      method: 'POST', body: { cliques: 1 } }), ENV);
    assert.strictEqual(semPub.status, 404);
    const semCanal = await api.tratar(pedido('/api/publicacoes/10/metricas', {
      method: 'POST', body: { canal_id: 999, cliques: 1 } }), ENV);
    assert.strictEqual(semCanal.status, 404);
    const getSemPub = await api.tratar(pedido('/api/publicacoes/999/metricas'), ENV);
    assert.strictEqual(getSemPub.status, 404);
  });

  await ok('sem token 401 nas 4 rotas; rota alheia devolve null', async () => {
    const api = cal.criarCalendario({ sql: sqlFalso([]) });
    const rotas = [
      pedido('/api/publicacoes/calendario', { semToken: true }),
      pedido('/api/publicacoes/fila', { semToken: true }),
      pedido('/api/publicacoes/10/metricas', { semToken: true }),
      pedido('/api/publicacoes/10/metricas',
        { semToken: true, method: 'POST', body: { cliques: 1 } }),
      pedido('/api/publicacoes/fila', { token: 'errado' }),
    ];
    for (const r of rotas) {
      const resp = await api.tratar(r, ENV);
      assert.strictEqual(resp.status, 401, r.method + ' ' + r.url);
    }
    // Bearer também vale; sem ADMIN_TOKEN no servidor, 503.
    const bearer = new Request('http://localhost/api/publicacoes/fila', {
      headers: { Authorization: 'Bearer ' + ENV.ADMIN_TOKEN } });
    assert.strictEqual((await api.tratar(bearer, ENV)).status, 200);
    assert.strictEqual((await api.tratar(
      pedido('/api/publicacoes/fila'), {})).status, 503);
    // Rota do dinka02.cjs não é reivindicada.
    assert.strictEqual(await api.tratar(
      pedido('/api/publicacoes/10/aprovar', { method: 'POST', body: {} }), ENV), null);
    assert.strictEqual(await api.tratar(pedido('/api/resumo'), ENV), null);
  });

  console.log('\n' + passou + ' testes passaram.');
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
