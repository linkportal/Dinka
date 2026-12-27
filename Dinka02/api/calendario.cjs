// Calendário, fila e métricas das publicações do Dinka02 — módulo novo,
// sem dependências: mesmo código no Node local e no Cloudflare Worker
// (gerar-worker embute). Padrão api/inbox.cjs: factory criarCalendario({sql}),
// tratar(req,env) -> Response|null, sql(env,texto,params).
//
// Travas (regras do Renato, iguais às do orquestrador):
// - NADA é postado nem agendado por este módulo. Calendário e fila são
//   só leitura do que já existe em publicacoes/publicacao_canais/canais;
//   métrica é registro MANUAL do que ele viu no canal (visualizações,
//   cliques, respostas, pedidos, receita) — nenhum número é inventado
//   nem buscado em rede social.
// - Tudo Admin (x-admin-token ou Bearer, env.ADMIN_TOKEN), como o Inbox.
// - Só reivindica as 4 rotas dele; qualquer outra /api/publicacoes/*
//   devolve null e segue para o dinka02.cjs (aprovar, montar-fila...).
//   ATENÇÃO na ligação: tentar calendario.tratar ANTES de dinka02.tratar,
//   porque o dinka02 reivindica /api/publicacoes* e responde 404 no resto.
// - Dia do calendário é o dia em America/Sao_Paulo (data de referência =
//   agendada_para, ou criado_em quando não há agendamento).
// Requer db/calendario.sql aplicado (tabela publicacao_metricas).
'use strict';

const FUSO = 'America/Sao_Paulo';
const DIAS_PADRAO = 7;
const DIAS_MAX = 31;
const LIMITE_FILA = 500;

// ---------- lógica pura (testável sem banco) ----------

// 'YYYY-MM-DD' válido de verdade (rejeita 2026-02-30 etc.) ou null.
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

// Dia (YYYY-MM-DD em America/Sao_Paulo) de um timestamptz/Date/ISO.
// Sem fuso no texto ('2026-12-28 10:00'), vale a data escrita.
function diaLocal(valor) {
  if (!valor) return null;
  if (typeof valor === 'string') {
    const s = valor.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return dataValida(s);
    if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) return dataValida(s.slice(0, 10));
  }
  const d = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(d.getTime())) return null;
  // en-CA formata como YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
}

function referenciaDe(pub) {
  return pub.agendada_para || pub.criado_em || null;
}

// Grade de `dias` dias a partir de `inicio` (YYYY-MM-DD), agrupando as
// publicações pelo dia da data de referência. Fora da janela fica fora
// (contado em fora_da_janela); dia sem publicação aparece vazio.
function agruparSemana(publicacoes, inicio, dias) {
  const ini = dataValida(inicio);
  if (!ini) {
    throw Object.assign(
      new Error('inicio inválido: use YYYY-MM-DD (ex.: 2026-12-28)'),
      { status: 400 });
  }
  let n = parseInt(dias, 10);
  if (Number.isNaN(n)) n = DIAS_PADRAO;
  n = Math.min(DIAS_MAX, Math.max(1, n));

  const grade = [];
  const porDia = {};
  for (let i = 0; i < n; i++) {
    const data = somarDias(ini, i);
    const [a, m, d] = data.split('-').map(Number);
    const dia = {
      data,
      dia_semana: new Date(Date.UTC(a, m - 1, d)).getUTCDay(), // 0=domingo
      publicacoes: [],
    };
    grade.push(dia);
    porDia[data] = dia;
  }

  let total = 0, fora = 0;
  for (const pub of publicacoes || []) {
    const ref = referenciaDe(pub);
    const dia = diaLocal(ref);
    if (!dia || !porDia[dia]) { fora++; continue; }
    porDia[dia].publicacoes.push(Object.assign({}, pub, {
      data_referencia: ref instanceof Date ? ref.toISOString() : ref,
      agendada: Boolean(pub.agendada_para),
      canais: Array.isArray(pub.canais) ? pub.canais : [],
    }));
    total++;
  }
  for (const dia of grade) {
    dia.publicacoes.sort((x, y) =>
      String(x.data_referencia).localeCompare(String(y.data_referencia)) ||
      (Number(x.id) || 0) - (Number(y.id) || 0));
    dia.total = dia.publicacoes.length;
  }
  return {
    inicio: ini,
    fim: somarDias(ini, n - 1),          // último dia da grade (inclusivo)
    fim_exclusivo: somarDias(ini, n),
    dias: n,
    grade,
    total,
    fora_da_janela: fora,
  };
}

// Fila de publicacao_canais agrupada por canal, itens na ordem do
// agendamento (sem data por último), com contagem por estado.
function agruparFila(linhas) {
  const porCanal = new Map();
  for (const l of linhas || []) {
    const canalId = l.canal_id != null ? Number(l.canal_id) : null;
    if (!porCanal.has(canalId)) {
      porCanal.set(canalId, {
        canal_id: canalId,
        canal_nome: l.canal_nome || '',
        canal_tipo: l.canal_tipo || '',
        canal_estado: l.canal_estado || '',
        canal_papel: l.canal_papel || 'principal',
        total: 0,
        por_estado: {},
        itens: [],
      });
    }
    const grupo = porCanal.get(canalId);
    const item = Object.assign({}, l, {
      agendada_para: l.agendada_para || l.publicacao_agendada_para || null,
    });
    grupo.itens.push(item);
    grupo.total++;
    const estado = item.estado || 'preparada_sem_postar';
    grupo.por_estado[estado] = (grupo.por_estado[estado] || 0) + 1;
  }
  const grupos = [...porCanal.values()];
  for (const g of grupos) {
    g.itens.sort((x, y) => {
      const a = x.agendada_para ? String(x.agendada_para) : null;
      const b = y.agendada_para ? String(y.agendada_para) : null;
      if (a && b) return a.localeCompare(b) || (Number(x.id) || 0) - (Number(y.id) || 0);
      if (a) return -1;
      if (b) return 1;
      return (Number(x.id) || 0) - (Number(y.id) || 0);
    });
  }
  grupos.sort((x, y) => (x.canal_id || 0) - (y.canal_id || 0));
  return grupos;
}

const CAMPOS_METRICA = ['visualizacoes', 'cliques', 'respostas', 'pedidos'];

function numero(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
function arredondar(v, casas) {
  const f = 10 ** casas;
  return Math.round(v * f) / f;
}

function somarMetricas(linhas) {
  const t = { registros: (linhas || []).length };
  for (const campo of CAMPOS_METRICA) {
    t[campo] = (linhas || []).reduce((s, l) => s + numero(l[campo]), 0);
  }
  t.receita = arredondar(
    (linhas || []).reduce((s, l) => s + numero(l.receita), 0), 2);
  // Conversão cliques -> pedidos. Sem cliques não há conversão: null,
  // nunca 0 inventado.
  t.conversao_cliques_pedidos = t.cliques > 0
    ? arredondar(t.pedidos / t.cliques, 4) : null;
  t.conversao_percentual = t.cliques > 0
    ? arredondar((t.pedidos / t.cliques) * 100, 2) : null;
  t.taxa_clique = t.visualizacoes > 0
    ? arredondar(t.cliques / t.visualizacoes, 4) : null;
  t.receita_por_pedido = t.pedidos > 0
    ? arredondar(t.receita / t.pedidos, 2) : null;
  return t;
}

// Totais das métricas manuais + quebra por canal (canal_id null =
// registro sem canal especificado).
function resumirMetricas(linhas) {
  const lista = linhas || [];
  const porCanalMap = new Map();
  for (const l of lista) {
    const canalId = l.canal_id != null ? Number(l.canal_id) : null;
    if (!porCanalMap.has(canalId)) {
      porCanalMap.set(canalId, {
        canal_id: canalId, canal_nome: l.canal_nome || '', linhas: [],
      });
    }
    porCanalMap.get(canalId).linhas.push(l);
  }
  const por_canal = [...porCanalMap.values()]
    .sort((x, y) => (x.canal_id == null ? Infinity : x.canal_id) -
                    (y.canal_id == null ? Infinity : y.canal_id))
    .map((g) => Object.assign(
      { canal_id: g.canal_id, canal_nome: g.canal_nome },
      somarMetricas(g.linhas)));
  return { totais: somarMetricas(lista), por_canal };
}

// Valida/normaliza o corpo do POST de métrica. Lança erro 400 com o
// motivo em português; nada é gravado se algo estiver errado.
function normalizarMetrica(corpo) {
  const b = corpo || {};
  const metrica = { observacao: String(b.observacao || '').trim().slice(0, 1000) };
  for (const campo of CAMPOS_METRICA) {
    if (b[campo] == null || b[campo] === '') { metrica[campo] = 0; continue; }
    const n = Number(b[campo]);
    if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
      throw Object.assign(new Error(
        campo + ' tem de ser um número inteiro maior ou igual a zero'),
        { status: 400 });
    }
    metrica[campo] = n;
  }
  if (b.receita == null || b.receita === '') metrica.receita = 0;
  else {
    const r = Number(String(b.receita).replace(',', '.'));
    if (!Number.isFinite(r) || r < 0) {
      throw Object.assign(new Error(
        'receita tem de ser um valor maior ou igual a zero (ex.: 139.99)'),
        { status: 400 });
    }
    metrica.receita = arredondar(r, 2);
  }
  metrica.canal_id = null;
  if (b.canal_id != null && b.canal_id !== '') {
    const c = parseInt(b.canal_id, 10);
    if (Number.isNaN(c) || c <= 0) {
      throw Object.assign(new Error('canal_id inválido'), { status: 400 });
    }
    metrica.canal_id = c;
  }
  metrica.registrado_em = null;
  if (b.registrado_em) {
    const d = new Date(b.registrado_em);
    if (Number.isNaN(d.getTime())) {
      throw Object.assign(new Error(
        'registrado_em inválido: use data/hora ISO (ex.: 2026-12-28T12:00:00-03:00)'),
        { status: 400 });
    }
    metrica.registrado_em = d.toISOString();
  }
  const temNumero = CAMPOS_METRICA.some((c) => metrica[c] > 0) ||
    metrica.receita > 0;
  if (!temNumero && !metrica.observacao) {
    throw Object.assign(new Error(
      'Informe ao menos um número (visualizacoes, cliques, respostas, ' +
      'pedidos ou receita) ou uma observacao'), { status: 400 });
  }
  return metrica;
}

// ---------- módulo com rotas /api/publicacoes/{calendario,fila,:id/metricas} ----------

function criarCalendario(deps) {
  const sql = deps && (deps.sql || deps.sqlNeon);
  if (!sql) throw new Error('criarCalendario precisa de { sql } (sql(env, query, params))');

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
  const inteiro = (v, padrao, min, max) => {
    const n = parseInt(v, 10);
    return Number.isNaN(n) ? padrao : Math.min(max, Math.max(min, n));
  };

  function exigirAdmin(req, env) {
    if (!env.ADMIN_TOKEN) throw erro(503, 'ADMIN_TOKEN não configurado no servidor; calendário desligado');
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cab || cab !== env.ADMIN_TOKEN) throw erro(401, 'Token Admin ausente ou inválido');
  }

  async function publicacaoOu404(env, id) {
    const rows = await sql(env,
      'select id, titulo, estado, agendada_para, criado_em from publicacoes where id = $1',
      [id]);
    if (!rows.length) throw erro(404, 'Publicação não encontrada: ' + id);
    return rows[0];
  }

  async function tratar(req, env) {
    const url = new URL(req.url);
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    const mMetricas = caminho.match(/^\/api\/publicacoes\/(\d+)\/metricas$/);
    const ehCalendario = caminho === '/api/publicacoes/calendario';
    const ehFila = caminho === '/api/publicacoes/fila';
    if (!ehCalendario && !ehFila && !mMetricas) return null; // segue p/ dinka02
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      exigirAdmin(req, env);
      const q = url.searchParams;

      // Grade semanal: publicações por dia (agendada_para ou criado_em),
      // com estado e os canais de cada uma. Só leitura.
      if (ehCalendario) {
        if (req.method !== 'GET') throw erro(405, 'Calendário é só leitura (GET)');
        const inicio = q.get('inicio') || diaLocal(new Date());
        if (!dataValida(inicio)) {
          throw erro(400, 'inicio inválido: use YYYY-MM-DD (ex.: 2026-12-28)');
        }
        const dias = inteiro(q.get('dias'), DIAS_PADRAO, 1, DIAS_MAX);
        const rows = await sql(env,
          `select p.*,
             coalesce((select jsonb_agg(jsonb_build_object(
                         'canal_id', pc.canal_id, 'canal_nome', c.nome,
                         'canal_tipo', c.tipo, 'estado', pc.estado,
                         'agendada_para', pc.agendada_para,
                         'publicada_em', pc.publicada_em,
                         'url_publicada', pc.url_publicada)
                       order by c.id)
                       from publicacao_canais pc
                       join canais c on c.id = pc.canal_id
                       where pc.publicacao_id = p.id), '[]'::jsonb) as canais
           from publicacoes p
           where coalesce(p.agendada_para, p.criado_em) >=
                   ($1::date::timestamp at time zone 'America/Sao_Paulo')
             and coalesce(p.agendada_para, p.criado_em) <
                   (($1::date + $2::int)::timestamp at time zone 'America/Sao_Paulo')
           order by coalesce(p.agendada_para, p.criado_em), p.id`,
          [inicio, dias]);
        return json(200, Object.assign({ ok: true },
          agruparSemana(rows, inicio, dias),
          { aviso: 'Só leitura: calendário não posta nem agenda nada.' }));
      }

      // Fila por canal: estado e agendamento de cada pacote preparado.
      if (ehFila) {
        if (req.method !== 'GET') throw erro(405, 'Fila é só leitura (GET)');
        const condicoes = [], params = [];
        let canalId = null;
        if (q.get('canal_id')) {
          canalId = parseInt(q.get('canal_id'), 10);
          if (Number.isNaN(canalId) || canalId <= 0) {
            throw erro(400, 'canal_id inválido');
          }
          params.push(canalId);
          condicoes.push('pc.canal_id = $' + params.length);
        }
        const estado = (q.get('estado') || '').trim();
        if (estado) {
          params.push(estado);
          condicoes.push('pc.estado = $' + params.length);
        }
        params.push(inteiro(q.get('limite'), LIMITE_FILA, 1, LIMITE_FILA));
        const rows = await sql(env,
          `select pc.*, c.nome as canal_nome, c.tipo as canal_tipo,
                  c.estado as canal_estado, c.papel as canal_papel,
                  p.titulo as publicacao_titulo,
                  p.estado as publicacao_estado,
                  p.agendada_para as publicacao_agendada_para
           from publicacao_canais pc
           join canais c on c.id = pc.canal_id
           join publicacoes p on p.id = pc.publicacao_id
           ${condicoes.length ? 'where ' + condicoes.join(' and ') : ''}
           order by c.id,
                    coalesce(pc.agendada_para, p.agendada_para) nulls last,
                    pc.id
           limit $${params.length}`, params);
        const porCanal = agruparFila(rows);
        return json(200, {
          ok: true,
          total: rows.length,
          filtros: { canal_id: canalId, estado: estado || null },
          por_canal: porCanal,
          aviso: 'Só leitura: fila mostra os pacotes por canal; nada é postado aqui.',
        });
      }

      // Métricas manuais de uma publicação: registrar e listar/totalizar.
      const id = parseInt(mMetricas[1], 10);
      if (req.method === 'POST') {
        const corpo = await req.json().catch(() => ({}));
        const metrica = normalizarMetrica(corpo);
        const publicacao = await publicacaoOu404(env, id);
        if (metrica.canal_id) {
          const canais = await sql(env,
            'select id, nome, tipo, estado from canais where id = $1',
            [metrica.canal_id]);
          if (!canais.length) {
            throw erro(404, 'Canal não encontrado: ' + metrica.canal_id);
          }
        }
        const rows = await sql(env,
          `insert into publicacao_metricas
             (publicacao_id, canal_id, visualizacoes, cliques, respostas,
              pedidos, receita, observacao, origem, registrado_em)
           values ($1,$2,$3,$4,$5,$6,$7,$8,'manual',
                   coalesce($9::timestamptz, now()))
           returning *`,
          [id, metrica.canal_id, metrica.visualizacoes, metrica.cliques,
           metrica.respostas, metrica.pedidos, metrica.receita,
           metrica.observacao, metrica.registrado_em]);
        return json(201, {
          ok: true,
          publicacao: { id: publicacao.id, titulo: publicacao.titulo,
            estado: publicacao.estado },
          metrica: rows[0] || Object.assign({ publicacao_id: id }, metrica),
          aviso: 'Métrica manual registrada. Nada foi postado nem buscado em rede social.',
        });
      }
      if (req.method === 'GET') {
        const publicacao = await publicacaoOu404(env, id);
        const condicoes = ['m.publicacao_id = $1'], params = [id];
        let canalId = null;
        if (q.get('canal_id')) {
          canalId = parseInt(q.get('canal_id'), 10);
          if (Number.isNaN(canalId) || canalId <= 0) {
            throw erro(400, 'canal_id inválido');
          }
          params.push(canalId);
          condicoes.push('m.canal_id = $' + params.length);
        }
        const rows = await sql(env,
          `select m.*, c.nome as canal_nome, c.tipo as canal_tipo
           from publicacao_metricas m
           left join canais c on c.id = m.canal_id
           where ${condicoes.join(' and ')}
           order by m.registrado_em desc, m.id desc`, params);
        const resumo = resumirMetricas(rows);
        return json(200, {
          ok: true,
          publicacao: { id: publicacao.id, titulo: publicacao.titulo,
            estado: publicacao.estado },
          filtros: { canal_id: canalId },
          metricas: rows,
          totais: resumo.totais,
          por_canal: resumo.por_canal,
          aviso: 'Totais somam só os registros manuais listados.',
        });
      }
      throw erro(405, 'Método não aceito em métricas: use GET ou POST');
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }

  return { tratar };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { criarCalendario, agruparSemana, agruparFila,
    resumirMetricas, normalizarMetrica, diaLocal, dataValida };
}
