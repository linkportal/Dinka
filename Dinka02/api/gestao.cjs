// Dinka02 — Gestão absorvida do Dinka01 (antes Nexo), 27/12/2026:
// Financeiro (transações, saldo, contas, CSV na tela), Importações
// (carga/alfândega/custo total), Assistente IA (respostas calculadas
// sobre os dados reais, sem inventar número), Auditoria (registro das
// ações de gestão) e Backup JSON (sem configurar nem credencial).
// Rotas TODAS só Admin. Mesmo código no Node local e no Worker.
'use strict';

const SQL_GESTAO = `
create table if not exists financeiro_transacoes (
  id bigint generated always as identity primary key,
  descricao text not null,
  tipo text not null check (tipo in ('receita','despesa')),
  categoria text not null default 'Outros',
  valor numeric not null default 0,
  data date not null default current_date,
  conta text not null default 'Conta corrente',
  situacao text not null default 'pago' check (situacao in ('pago','pendente')),
  origem text not null default 'manual',
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
create index if not exists financeiro_tipo_data_idx
  on financeiro_transacoes (tipo, data desc);
create table if not exists importacoes (
  id bigint generated always as identity primary key,
  identificador text not null unique,
  fornecedor text not null default '',
  origem text not null default '',
  porto text not null default '',
  valor_carga numeric not null default 0,
  impostos numeric not null default 0,
  itens integer not null default 0,
  previsao date,
  estado text not null default 'em_transito'
    check (estado in ('em_transito','alfandega','liberado','entregue')),
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
create index if not exists importacoes_estado_idx on importacoes (estado);
create table if not exists auditoria (
  id bigint generated always as identity primary key,
  acao text not null,
  detalhe text not null default '',
  ator text not null default 'Admin',
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz default now()
);
create index if not exists auditoria_acao_idx on auditoria (acao, id desc);
`;

const TIPOS = ['receita', 'despesa'];
const SITUACOES = ['pago', 'pendente'];
const ESTADOS_IMPORTACAO = ['em_transito', 'alfandega', 'liberado', 'entregue'];
const CATEGORIAS = ['Vendas', 'Marketplace', 'Fornecedores', 'Tecnologia',
  'Pessoal', 'Impostos', 'Outros'];
const CONTAS = ['Conta corrente', 'Pix', 'Cartão', 'Dinheiro'];

// ---------- lógica pura (testável sem banco) ----------
function numero(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
function arredondar(v) { return Math.round(numero(v) * 100) / 100; }
function resumirFinanceiro(transacoes) {
  const lista = transacoes || [];
  const soma = (filtro) => arredondar(lista.filter(filtro)
    .reduce((a, t) => a + numero(t.valor), 0));
  const porCategoria = {};
  const porConta = {};
  for (const t of lista) {
    if (t.tipo === 'despesa')
      porCategoria[t.categoria] = arredondar(
        (porCategoria[t.categoria] || 0) + numero(t.valor));
    porConta[t.conta] = arredondar((porConta[t.conta] || 0) +
      (t.tipo === 'receita' ? numero(t.valor) : -numero(t.valor)));
  }
  const receitas = soma((t) => t.tipo === 'receita');
  const despesas = soma((t) => t.tipo === 'despesa');
  return {
    receitas, despesas, saldo: arredondar(receitas - despesas),
    pendente_receber: soma((t) => t.tipo === 'receita' && t.situacao === 'pendente'),
    pendente_pagar: soma((t) => t.tipo === 'despesa' && t.situacao === 'pendente'),
    total: lista.length,
    despesas_por_categoria: Object.entries(porCategoria)
      .map(([categoria, valor]) => ({ categoria, valor }))
      .sort((a, b) => b.valor - a.valor),
    saldo_por_conta: Object.entries(porConta)
      .map(([conta, saldo]) => ({ conta, saldo })),
  };
}
function resumirImportacoes(importacoes) {
  const lista = importacoes || [];
  const ativas = lista.filter((i) => i.estado !== 'entregue');
  return {
    total: lista.length,
    ativas: ativas.length,
    na_alfandega: lista.filter((i) => i.estado === 'alfandega').length,
    valor_em_transito: arredondar(ativas
      .reduce((a, i) => a + numero(i.valor_carga), 0)),
    impostos_estimados: arredondar(lista
      .reduce((a, i) => a + numero(i.impostos), 0)),
    custo_total: arredondar(lista.reduce(
      (a, i) => a + numero(i.valor_carga) + numero(i.impostos), 0)),
  };
}
function moeda(v) {
  return 'R$ ' + numero(v).toFixed(2).replace('.', ',');
}
function semAcento(s) {
  return String(s || '').normalize('NFD')
    .replace(/[̀-ͯ]/g, '').toLowerCase();
}
// Assistente do Dinka01, agora sobre os números reais do Dinka02.
function responderAssistente(pergunta, n) {
  const q = semAcento(pergunta);
  n = n || {};
  if (/estoque|produto/.test(q))
    return 'Você tem ' + (n.produtos_ativos || 0) + ' produtos ativos e ' +
      (n.estoque_baixo || 0) + ' com estoque baixo ou sem estoque' +
      (n.estoque_baixo_nomes && n.estoque_baixo_nomes.length
        ? ': ' + n.estoque_baixo_nomes.slice(0, 4).join(', ') : '') + '.';
  if (/pedido|venda|fatur/.test(q))
    return 'Existem ' + (n.pedidos_abertos || 0) + ' pedidos em aberto, ' +
      (n.pedidos_total || 0) + ' no total, somando ' +
      moeda(n.valor_pedidos) + ' em pedidos registrados.';
  if (/cliente|contato|lead|inbox/.test(q))
    return 'A base do Inbox tem ' + (n.contatos || 0) + ' contatos e ' +
      (n.conversas || 0) + ' conversas. O funil detalhado está na tela CRM.';
  if (/importa|carga|alfandega/.test(q))
    return 'Há ' + (n.importacoes_ativas || 0) + ' importações ativas (' +
      (n.importacoes_alfandega || 0) + ' na alfândega), com ' +
      moeda(n.importacoes_valor) + ' em carga em trânsito e ' +
      moeda(n.importacoes_impostos) + ' de impostos estimados.';
  if (/finance|saldo|caixa|despesa|receita|conta/.test(q))
    return 'O saldo financeiro é ' + moeda(n.financeiro_saldo) +
      ' (receitas ' + moeda(n.financeiro_receitas) + ', despesas ' +
      moeda(n.financeiro_despesas) + '). Pendente a receber: ' +
      moeda(n.pendente_receber) + '; a pagar: ' + moeda(n.pendente_pagar) + '.';
  if (/publica|canal|rede|post/.test(q))
    return 'Há ' + (n.publicacoes_aguardando || 0) +
      ' publicação(ões) aguardando sua aprovação, ' +
      (n.canais_a_criar || 0) + ' canais ainda a criar e ' +
      (n.canais_bloqueados || 0) + ' bloqueados. Nada posta sem aprovação.';
  return 'Posso ajudar com: estoque, pedidos, clientes, importações, ' +
    'financeiro e publicações. Tente: "como está o financeiro?" ou ' +
    '"quais produtos estão com estoque baixo?".';
}
function validarTransacao(d) {
  d = d || {};
  const descricao = String(d.descricao || '').trim();
  if (!descricao) throw Object.assign(
    new Error('Informe a descrição da movimentação'), { status: 400 });
  const tipo = semAcento(d.tipo || 'receita');
  if (!TIPOS.includes(tipo)) throw Object.assign(
    new Error('Tipo precisa ser receita ou despesa'), { status: 400 });
  const situacao = semAcento(d.situacao || 'pago');
  if (!SITUACOES.includes(situacao)) throw Object.assign(
    new Error('Situação precisa ser pago ou pendente'), { status: 400 });
  const valor = numero(d.valor);
  if (!(valor > 0)) throw Object.assign(
    new Error('Informe um valor maior que zero'), { status: 400 });
  return { descricao, tipo, situacao, valor: arredondar(valor),
    categoria: String(d.categoria || 'Outros').trim() || 'Outros',
    conta: String(d.conta || 'Conta corrente').trim() || 'Conta corrente',
    data: d.data || null };
}
function validarImportacao(d) {
  d = d || {};
  const identificador = String(d.identificador || '').trim();
  if (!identificador) throw Object.assign(
    new Error('Informe o identificador da importação (ex.: IMP-2050)'),
    { status: 400 });
  const estado = semAcento(d.estado || 'em_transito').replace(/\s+/g, '_')
    .replace('na_alfandega', 'alfandega');
  if (!ESTADOS_IMPORTACAO.includes(estado)) throw Object.assign(
    new Error('Estado precisa ser em_transito, alfandega, liberado ou entregue'),
    { status: 400 });
  return { identificador, estado,
    fornecedor: String(d.fornecedor || '').trim(),
    origem: String(d.origem || '').trim(),
    porto: String(d.porto || '').trim(),
    valor_carga: arredondar(d.valor_carga),
    impostos: arredondar(d.impostos),
    itens: Math.max(0, parseInt(d.itens, 10) || 0),
    previsao: d.previsao || null };
}

function criarGestao(deps) {
  const sql = deps.sql;
  let schemaPronto = false;
  async function garantirSchema(env) {
    if (schemaPronto) return;
    for (const comando of SQL_GESTAO.split(/;\s*\n/)
        .map((s) => s.trim()).filter(Boolean))
      await sql(env, comando, []);
    schemaPronto = true;
  }
  function json(status, corpo) {
    return new Response(JSON.stringify(corpo), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS' },
    });
  }
  const erro = (status, msg) => Object.assign(new Error(msg), { status });
  function exigirAdmin(req, env) {
    if (!env.ADMIN_TOKEN)
      throw erro(503, 'ADMIN_TOKEN não configurado no servidor; escrita desligada');
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cab || cab !== env.ADMIN_TOKEN)
      throw erro(401, 'Token Admin ausente ou inválido');
  }
  async function auditar(env, acao, detalhe) {
    try {
      await sql(env,
        'insert into auditoria (acao, detalhe) values ($1,$2)',
        [acao, detalhe || '']);
    } catch { /* auditoria nunca derruba a operação */ }
  }

  async function tratar(req, env) {
    const url = new URL(req.url);
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    const base = '/api/dinka02/';
    const ehGestao = caminho.startsWith(base + 'financeiro') ||
      caminho.startsWith(base + 'importacoes') ||
      caminho.startsWith(base + 'auditoria') ||
      caminho.startsWith(base + 'assistente') ||
      caminho.startsWith(base + 'backup');
    if (!ehGestao) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      exigirAdmin(req, env);
      await garantirSchema(env);
      const corpo = req.method === 'GET' ? {} : await req.json().catch(() => ({}));
      const q = url.searchParams;

      // ---- Financeiro (Dinka01) ----
      if (caminho === base + 'financeiro' && req.method === 'GET') {
        const rows = await sql(env,
          `select * from financeiro_transacoes
            where ($1 = '' or tipo = $1) and ($2 = '' or situacao = $2)
            order by data desc, id desc limit 500`,
          [semAcento(q.get('tipo') || ''), semAcento(q.get('situacao') || '')]);
        const todas = await sql(env,
          'select tipo, categoria, conta, situacao, valor from financeiro_transacoes',
          []);
        return json(200, { transacoes: rows,
          resumo: resumirFinanceiro(todas),
          categorias: CATEGORIAS, contas: CONTAS });
      }
      if (caminho === base + 'financeiro' && req.method === 'POST') {
        const t = validarTransacao(corpo);
        const rows = await sql(env,
          `insert into financeiro_transacoes
             (descricao, tipo, categoria, valor, data, conta, situacao)
           values ($1,$2,$3,$4,coalesce($5::date, current_date),$6,$7)
           returning *`,
          [t.descricao, t.tipo, t.categoria, t.valor, t.data,
           t.conta, t.situacao]);
        await auditar(env, 'financeiro.criar',
          t.tipo + ' ' + moeda(t.valor) + ' — ' + t.descricao);
        return json(201, { ok: true, transacao: rows[0] });
      }
      const mFin = caminho.match(/^\/api\/dinka02\/financeiro\/(\d+)$/);
      if (mFin && req.method === 'PUT') {
        const t = validarTransacao(corpo);
        const rows = await sql(env,
          `update financeiro_transacoes set descricao=$2, tipo=$3,
             categoria=$4, valor=$5, data=coalesce($6::date, data),
             conta=$7, situacao=$8, atualizado_em=now()
           where id=$1 returning *`,
          [Number(mFin[1]), t.descricao, t.tipo, t.categoria, t.valor,
           t.data, t.conta, t.situacao]);
        if (!rows.length) throw erro(404, 'Movimentação não encontrada');
        await auditar(env, 'financeiro.editar',
          '#' + mFin[1] + ' ' + t.descricao);
        return json(200, { ok: true, transacao: rows[0] });
      }
      if (mFin && req.method === 'DELETE') {
        const rows = await sql(env,
          'delete from financeiro_transacoes where id=$1 returning descricao',
          [Number(mFin[1])]);
        if (!rows.length) throw erro(404, 'Movimentação não encontrada');
        await auditar(env, 'financeiro.excluir',
          '#' + mFin[1] + ' ' + rows[0].descricao);
        return json(200, { ok: true });
      }

      // ---- Importações (Dinka01) ----
      if (caminho === base + 'importacoes' && req.method === 'GET') {
        const rows = await sql(env,
          'select * from importacoes order by previsao nulls last, id desc limit 500',
          []);
        return json(200, { importacoes: rows.map((i) => Object.assign({}, i, {
            custo_total: arredondar(numero(i.valor_carga) + numero(i.impostos)) })),
          resumo: resumirImportacoes(rows), estados: ESTADOS_IMPORTACAO });
      }
      if (caminho === base + 'importacoes' && req.method === 'POST') {
        const i = validarImportacao(corpo);
        const existe = await sql(env,
          'select id from importacoes where identificador=$1',
          [i.identificador]);
        if (existe.length)
          throw erro(409, 'Já existe importação ' + i.identificador);
        const rows = await sql(env,
          `insert into importacoes (identificador, fornecedor, origem,
             porto, valor_carga, impostos, itens, previsao, estado)
           values ($1,$2,$3,$4,$5,$6,$7,$8::date,$9) returning *`,
          [i.identificador, i.fornecedor, i.origem, i.porto, i.valor_carga,
           i.impostos, i.itens, i.previsao, i.estado]);
        await auditar(env, 'importacao.criar',
          i.identificador + ' — ' + i.fornecedor);
        return json(201, { ok: true, importacao: rows[0] });
      }
      const mImp = caminho.match(/^\/api\/dinka02\/importacoes\/(\d+)$/);
      if (mImp && req.method === 'PUT') {
        const atual = await sql(env,
          'select * from importacoes where id=$1', [Number(mImp[1])]);
        if (!atual.length) throw erro(404, 'Importação não encontrada');
        const i = validarImportacao(Object.assign({}, atual[0], corpo));
        const rows = await sql(env,
          `update importacoes set identificador=$2, fornecedor=$3,
             origem=$4, porto=$5, valor_carga=$6, impostos=$7, itens=$8,
             previsao=$9::date, estado=$10, atualizado_em=now()
           where id=$1 returning *`,
          [Number(mImp[1]), i.identificador, i.fornecedor, i.origem,
           i.porto, i.valor_carga, i.impostos, i.itens, i.previsao, i.estado]);
        await auditar(env, 'importacao.editar',
          i.identificador + ' → ' + i.estado);
        return json(200, { ok: true, importacao: rows[0] });
      }
      if (mImp && req.method === 'DELETE') {
        const rows = await sql(env,
          'delete from importacoes where id=$1 returning identificador',
          [Number(mImp[1])]);
        if (!rows.length) throw erro(404, 'Importação não encontrada');
        await auditar(env, 'importacao.excluir', rows[0].identificador);
        return json(200, { ok: true });
      }

      // ---- Auditoria (Dinka01) ----
      if (caminho === base + 'auditoria' && req.method === 'GET') {
        const limite = Math.min(Math.max(
          parseInt(q.get('limite'), 10) || 200, 1), 500);
        const rows = await sql(env,
          `select id, acao, detalhe, ator, criado_em from auditoria
            where acao like $1 order by id desc limit $2`,
          [(q.get('prefixo') || '') + '%', limite]);
        return json(200, { entradas: rows, total: rows.length });
      }

      // ---- Assistente IA (Dinka01, números reais) ----
      if (caminho === base + 'assistente' && req.method === 'POST') {
        const rows = await sql(env, `
          select
            (select count(*) from produtos where ativo)::int as produtos_ativos,
            (select count(*) from produtos where ativo
               and dados->>'stock' ~ '^-?[0-9]+(\\.[0-9]+)?$'
               and (dados->>'stock')::numeric <= 5)::int as estoque_baixo,
            (select coalesce(jsonb_agg(nome), '[]'::jsonb) from (
               select nome from produtos where ativo
                 and dados->>'stock' ~ '^-?[0-9]+(\\.[0-9]+)?$'
                 and (dados->>'stock')::numeric <= 5
               order by (dados->>'stock')::numeric limit 4) x)
              as estoque_baixo_nomes,
            (select count(*) from pedidos
               where estado not in ('entregue','cancelado'))::int as pedidos_abertos,
            (select count(*) from pedidos)::int as pedidos_total,
            (select coalesce(sum(valor),0) from pedidos
               where estado <> 'cancelado') as valor_pedidos,
            (select count(*) from inbox_contatos)::int as contatos,
            (select count(*) from inbox_conversas)::int as conversas,
            (select count(*) from importacoes where estado <> 'entregue')::int
              as importacoes_ativas,
            (select count(*) from importacoes where estado = 'alfandega')::int
              as importacoes_alfandega,
            (select coalesce(sum(valor_carga),0) from importacoes
               where estado <> 'entregue') as importacoes_valor,
            (select coalesce(sum(impostos),0) from importacoes)
              as importacoes_impostos,
            (select coalesce(sum(valor) filter (where tipo='receita'),0)
               from financeiro_transacoes) as financeiro_receitas,
            (select coalesce(sum(valor) filter (where tipo='despesa'),0)
               from financeiro_transacoes) as financeiro_despesas,
            (select coalesce(sum(valor) filter
               (where tipo='receita' and situacao='pendente'),0)
               from financeiro_transacoes) as pendente_receber,
            (select coalesce(sum(valor) filter
               (where tipo='despesa' and situacao='pendente'),0)
               from financeiro_transacoes) as pendente_pagar,
            (select count(*) from publicacoes
               where estado='aguardando_aprovacao')::int as publicacoes_aguardando,
            (select count(*) from canais where estado='a_criar')::int
              as canais_a_criar,
            (select count(*) from canais where estado='bloqueado')::int
              as canais_bloqueados`, []);
        const n = rows[0] || {};
        n.financeiro_saldo = arredondar(
          numero(n.financeiro_receitas) - numero(n.financeiro_despesas));
        return json(200, {
          resposta: responderAssistente(corpo.pergunta || '', n),
          numeros: n,
          aviso: 'Resposta calculada sobre os dados reais do Dinka02; nenhum número inventado.',
        });
      }

      // ---- Backup JSON (Dinka01) — sem configurar/credencial ----
      if (caminho === base + 'backup' && req.method === 'GET') {
        const [lojas, canais, produtos, publicacoes, financeiro,
          importacoes] = await Promise.all([
          sql(env, 'select id, nome, tipo, url, plataforma, estado, observacao from lojas order by id', []),
          sql(env, 'select id, nome, tipo, grupo, papel, estado, observacao from canais order by id', []),
          sql(env, `select id, nome, categoria, preco, comissao, fonte,
                      link_checkout, condicao, ativo from produtos order by id`, []),
          sql(env, `select id, titulo, texto, categoria, estado, canal_ids,
                      agendada_para from publicacoes order by id`, []),
          sql(env, 'select * from financeiro_transacoes order by id', []),
          sql(env, 'select * from importacoes order by id', []),
        ]);
        await auditar(env, 'backup.gerar',
          'lojas=' + lojas.length + ' produtos=' + produtos.length);
        return json(200, {
          gerado_em: new Date().toISOString(), origem: 'dinka02',
          aviso: 'Backup sem tabela configurar e sem credenciais.',
          contagens: { lojas: lojas.length, canais: canais.length,
            produtos: produtos.length, publicacoes: publicacoes.length,
            financeiro_transacoes: financeiro.length,
            importacoes: importacoes.length },
          lojas, canais, produtos, publicacoes,
          financeiro_transacoes: financeiro, importacoes,
        });
      }
      return json(404, { erro: 'Rota de gestão não encontrada: ' + caminho });
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }
  return { tratar };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { criarGestao, SQL_GESTAO, resumirFinanceiro,
    resumirImportacoes, responderAssistente, validarTransacao,
    validarImportacao, TIPOS, SITUACOES, ESTADOS_IMPORTACAO,
    CATEGORIAS, CONTAS };
}
