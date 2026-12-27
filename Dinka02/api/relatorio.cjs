// Dinka02 — relatório semanal de vendas e comissões (v0.8.0).
//
// Semana atual (segunda a domingo, America/Sao_Paulo) ou a semana de
// ?inicio=YYYY-MM-DD. Junta, sem inventar nada:
// - pedidos do ERP (tabela pedidos) da semana, por estado/fonte/canal,
//   com valor e comissão REGISTRADOS nos pedidos;
// - publicações da semana e métricas MANUAIS registradas na semana
//   (publicacao_metricas — número que o Renato viu no canal);
// - comissões Logzz CONHECIDAS por venda (catálogo conferido:
//   Aspirador R$ 56,00, Progressiva R$ 67,50) como referência, e a
//   comissão Logzz da semana só se houver pedido Logzz registrado —
//   sem venda registrada, comissão da semana é R$ 0 registrado, nunca
//   uma estimativa disfarçada de venda.
// Data do pedido: dados.criado_origem (data na origem) quando existe,
// senão criado_em da sincronização — o relatório diz qual valeu.
// Rota (Admin): GET /api/dinka02/relatorio/semanal?inicio=YYYY-MM-DD
'use strict';

const FUSO = 'America/Sao_Paulo';

function dataValida(texto) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(texto || '').trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 &&
    d.getUTCDate() === +m[3] ? m[0] : null;
}
function somarDias(dataIso, dias) {
  const [a, m, d] = dataIso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}
function diaLocal(valor) {
  if (!valor) return null;
  if (typeof valor === 'string') {
    const s = valor.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return dataValida(s);
    if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) return dataValida(s.slice(0, 10));
  }
  const d = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
}
// Segunda-feira da semana de uma data YYYY-MM-DD.
function segundaDaSemana(dataIso) {
  const [a, m, d] = dataIso.split('-').map(Number);
  const diaSemana = new Date(Date.UTC(a, m - 1, d)).getUTCDay(); // 0=dom
  return somarDias(dataIso, -((diaSemana + 6) % 7));
}
function semanaDe(referencia) {
  const dia = dataValida(referencia) || diaLocal(referencia) ||
    diaLocal(new Date());
  const inicio = segundaDaSemana(dia);
  return { inicio, fim: somarDias(inicio, 6),
    fim_exclusivo: somarDias(inicio, 7) };
}
const numero = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const arredondar = (v) => Math.round(v * 100) / 100;

function dataPedido(p) {
  const origem = p && p.dados && p.dados.criado_origem;
  return diaLocal(origem) || diaLocal(p && p.criado_em);
}

// Agregação pura (testável sem banco). Entrada: linhas já lidas;
// a janela filtra aqui também, para a conta ser uma só.
function montarRelatorio(dados, referencia) {
  const semana = semanaDe(referencia);
  const dentro = (dia) => dia && dia >= semana.inicio &&
    dia < semana.fim_exclusivo;

  const pedidos = (dados.pedidos || [])
    .map((p) => Object.assign({}, p, { data: dataPedido(p) }))
    .filter((p) => dentro(p.data))
    .sort((a, b) => String(a.data).localeCompare(String(b.data)) ||
      (Number(a.id) || 0) - (Number(b.id) || 0));
  const validos = pedidos.filter((p) => p.estado !== 'cancelado');
  const agrupar = (lista, chave) => {
    const mapa = {};
    for (const p of lista) {
      const k = String(p[chave] || '(sem ' + chave + ')');
      mapa[k] = mapa[k] || { [chave]: k, pedidos: 0, valor: 0,
        comissao: 0 };
      mapa[k].pedidos++;
      if (p.estado !== 'cancelado') {
        mapa[k].valor = arredondar(mapa[k].valor + numero(p.valor));
        mapa[k].comissao = arredondar(
          mapa[k].comissao + numero(p.comissao));
      }
    }
    return Object.values(mapa)
      .sort((a, b) => b.pedidos - a.pedidos ||
        String(a[chave]).localeCompare(String(b[chave])));
  };
  const pedidosLogzz = validos.filter((p) =>
    String(p.fonte || '').toLowerCase() === 'logzz' ||
    String(p.canal || '').toLowerCase() === 'logzz');

  const publicacoes = (dados.publicacoes || []).filter((p) =>
    dentro(diaLocal(p.agendada_para || p.criado_em)));
  const pubsPorEstado = {};
  for (const p of publicacoes)
    pubsPorEstado[p.estado] = (pubsPorEstado[p.estado] || 0) + 1;

  const metricas = (dados.metricas || []).filter((m) =>
    dentro(diaLocal(m.registrado_em)));
  const somaMetrica = (campo) =>
    metricas.reduce((s, m) => s + numero(m[campo]), 0);
  const metricasPorCanal = {};
  for (const m of metricas) {
    const k = m.canal_nome || '(sem canal)';
    const g = metricasPorCanal[k] = metricasPorCanal[k] || {
      canal: k, registros: 0, visualizacoes: 0, cliques: 0,
      respostas: 0, pedidos: 0, receita: 0 };
    g.registros++;
    for (const c of ['visualizacoes', 'cliques', 'respostas', 'pedidos'])
      g[c] += numero(m[c]);
    g.receita = arredondar(g.receita + numero(m.receita));
  }

  const comissoesLogzz = (dados.produtos_logzz || [])
    .filter((p) => p.comissao != null)
    .map((p) => ({ produto: p.nome, preco: numero(p.preco),
      comissao_por_venda: numero(p.comissao),
      condicao: p.condicao || '',
      checkout_conferido_em: (p.dados &&
        p.dados.checkout_conferido_em) || null,
      ativo: p.ativo !== false }));

  return {
    ok: true,
    semana: Object.assign({}, semana, {
      rotulo: 'Semana de ' + semana.inicio.split('-').reverse().join('/') +
        ' a ' + semana.fim.split('-').reverse().join('/') +
        ' (segunda a domingo, horário de São Paulo)' }),
    vendas: {
      pedidos_na_semana: pedidos.length,
      pedidos_validos: validos.length,
      cancelados: pedidos.length - validos.length,
      valor_registrado: arredondar(
        validos.reduce((s, p) => s + numero(p.valor), 0)),
      comissao_registrada: arredondar(
        validos.reduce((s, p) => s + numero(p.comissao), 0)),
      por_estado: agrupar(pedidos, 'estado'),
      por_fonte: agrupar(pedidos, 'fonte'),
      por_canal: agrupar(pedidos, 'canal'),
      pedidos: pedidos.map((p) => ({ id: p.id, data: p.data,
        fonte: p.fonte || '', canal: p.canal || '',
        estado: p.estado, valor: numero(p.valor),
        comissao: numero(p.comissao),
        produto: p.produto_nome || null })),
      aviso: pedidos.length
        ? 'Valor/comissão somam só pedidos registrados no ERP ' +
          '(cancelado fora da soma).'
        : 'Nenhum pedido registrado no ERP nesta semana. ' +
          'Nenhuma venda foi inventada para preencher o relatório.',
    },
    publicacoes: {
      na_semana: publicacoes.length,
      por_estado: pubsPorEstado,
      metricas_registradas: metricas.length,
      totais_metricas: {
        visualizacoes: somaMetrica('visualizacoes'),
        cliques: somaMetrica('cliques'),
        respostas: somaMetrica('respostas'),
        pedidos: somaMetrica('pedidos'),
        receita: arredondar(somaMetrica('receita')),
      },
      metricas_por_canal: Object.values(metricasPorCanal),
      aviso: 'Métrica é registro manual do que foi visto no canal; ' +
        'sem registro na semana, os totais ficam zerados.',
    },
    logzz: {
      comissoes_conhecidas_por_venda: comissoesLogzz,
      pedidos_logzz_registrados_na_semana: pedidosLogzz.length,
      comissao_logzz_registrada_na_semana: arredondar(
        pedidosLogzz.reduce((s, p) => s + numero(p.comissao), 0)),
      aviso: pedidosLogzz.length
        ? 'Comissão da semana soma só os pedidos Logzz registrados.'
        : 'Nenhuma venda Logzz registrada nesta semana: comissão ' +
          'registrada R$ 0,00. Os valores por venda acima são a ' +
          'referência conferida no checkout/conta, não venda feita. ' +
          'Venda Logzz só entra aqui quando for registrada no ERP ' +
          '(fonte/canal logzz).',
    },
    inbox: dados.inbox || null,
  };
}

function criarRelatorio(deps) {
  const sql = deps && (deps.sql || deps.sqlNeon);
  if (!sql) throw new Error('criarRelatorio precisa de { sql }');

  function json(status, corpo) {
    return new Response(JSON.stringify(corpo), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' },
    });
  }
  const erro = (status, msg) => Object.assign(new Error(msg), { status });
  function exigirAdmin(req, env) {
    if (!env.ADMIN_TOKEN) throw erro(503,
      'ADMIN_TOKEN não configurado no servidor; relatório desligado');
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cab || cab !== env.ADMIN_TOKEN)
      throw erro(401, 'Token Admin ausente ou inválido');
  }

  async function semanal(env, referencia) {
    const semana = semanaDe(referencia);
    const janela = [semana.inicio, semana.fim_exclusivo];
    const [pedidos, publicacoes, metricas, produtosLogzz, inbox] =
      await Promise.all([
        sql(env,
          `select p.id, p.fonte, p.canal, p.estado, p.valor, p.comissao,
                  p.criado_em, p.dados, pr.nome as produto_nome
             from pedidos p
             left join produtos pr on pr.id = p.produto_id
            where coalesce(
                    case when p.dados->>'criado_origem' ~ '^\\d{4}-\\d{2}-\\d{2}'
                         then (p.dados->>'criado_origem')::timestamptz end,
                    p.criado_em)
                  >= ($1::date::timestamp at time zone 'America/Sao_Paulo')
              and coalesce(
                    case when p.dados->>'criado_origem' ~ '^\\d{4}-\\d{2}-\\d{2}'
                         then (p.dados->>'criado_origem')::timestamptz end,
                    p.criado_em)
                  < ($2::date::timestamp at time zone 'America/Sao_Paulo')
            order by p.id limit 1000`, janela),
        sql(env,
          `select id, titulo, estado, agendada_para, criado_em
             from publicacoes
            where coalesce(agendada_para, criado_em)
                  >= ($1::date::timestamp at time zone 'America/Sao_Paulo')
              and coalesce(agendada_para, criado_em)
                  < ($2::date::timestamp at time zone 'America/Sao_Paulo')
            order by id limit 1000`, janela),
        sql(env,
          `select m.*, c.nome as canal_nome, p.titulo as publicacao_titulo
             from publicacao_metricas m
             left join canais c on c.id = m.canal_id
             join publicacoes p on p.id = m.publicacao_id
            where m.registrado_em
                  >= ($1::date::timestamp at time zone 'America/Sao_Paulo')
              and m.registrado_em
                  < ($2::date::timestamp at time zone 'America/Sao_Paulo')
            order by m.registrado_em limit 1000`, janela)
          .catch(() => []), // tabela de métricas pode não existir ainda
        sql(env,
          `select nome, preco, comissao, condicao, ativo, dados
             from produtos where fonte = 'logzz' order by nome`, []),
        sql(env,
          `select
             (select count(*)::int from inbox_conversas
               where criado_em >= ($1::date::timestamp at time zone 'America/Sao_Paulo')
                 and criado_em < ($2::date::timestamp at time zone 'America/Sao_Paulo'))
               as conversas_novas,
             (select count(*)::int from inbox_mensagens
               where direcao = 'saida' and estado = 'rascunho'
                 and criado_em >= ($1::date::timestamp at time zone 'America/Sao_Paulo')
                 and criado_em < ($2::date::timestamp at time zone 'America/Sao_Paulo'))
               as rascunhos,
             (select count(*)::int from inbox_mensagens
               where direcao = 'saida' and estado = 'aprovada_sem_enviar'
                 and criado_em >= ($1::date::timestamp at time zone 'America/Sao_Paulo')
                 and criado_em < ($2::date::timestamp at time zone 'America/Sao_Paulo'))
               as aprovadas_sem_enviar`, janela)
          .then((r) => r[0] || null).catch(() => null),
      ]);
    return montarRelatorio(
      { pedidos, publicacoes, metricas, produtos_logzz: produtosLogzz,
        inbox }, semana.inicio);
  }

  async function tratar(req, env) {
    const url = new URL(req.url);
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    if (caminho !== '/api/dinka02/relatorio/semanal') return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      if (req.method !== 'GET')
        throw erro(405, 'Relatório semanal é só leitura (GET)');
      exigirAdmin(req, env);
      const inicio = url.searchParams.get('inicio');
      if (inicio && !dataValida(inicio))
        throw erro(400, 'inicio inválido: use YYYY-MM-DD');
      return json(200, await semanal(env, inicio || undefined));
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }

  return { tratar, semanal };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { criarRelatorio, montarRelatorio, semanaDe,
    segundaDaSemana, diaLocal, dataValida };
}
