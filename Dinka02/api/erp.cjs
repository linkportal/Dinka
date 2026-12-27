// Dinka02 — ERP/CRM: pedidos, estoque, compras, resumo e funil de
// clientes, lendo as tabelas que já existem (pedidos/produtos do
// schema.sql, inbox_contatos/inbox_conversas do inbox.sql) e a tabela
// nova compras (db/erp.sql). Módulo sem dependências: mesmo código no
// Node local e no Cloudflare Worker (gerar-worker embute).
//
// Rotas (TODAS só Admin, x-admin-token ou Bearer = env.ADMIN_TOKEN):
//   GET  /api/dinka02/erp/pedidos        ?estado=&busca=&fonte=&limite=
//   GET  /api/dinka02/erp/pedidos/:id
//   GET  /api/dinka02/erp/estoque        ?limite_baixo=5&busca=
//   GET  /api/dinka02/erp/compras        ?estado=&busca=&fonte=&limite=
//   GET  /api/dinka02/erp/resumo
//   GET  /api/dinka02/crm/funil
//   POST /api/dinka02/erp/sincronizar-motos
//        corpo { pedidos:[], compras:[], contatos:[] } já buscados da
//        motos03-api (order_headers/purchase_orders/clientes), OU sem
//        corpo: busca via binding env.API_MOTOS03 com o token
//        env.MOTOS_ADMIN_TOKEN. Sem os dois, 422 dizendo o que falta.
//
// Regras: upsert idempotente por fonte+origem_id, NUNCA apaga dado
// (pedido/compra que some da origem fica como está), e nenhum dado
// pessoal novo é copiado — do pedido só o nome do cliente vai em
// dados.cliente_nome (telefone/e-mail/endereço/CPF da origem NÃO são
// trazidos; contato sincronizado guarda só nome + id da origem).
'use strict';

const ESTADOS_PEDIDO = ['novo', 'confirmado', 'enviado', 'entregue', 'cancelado'];
const ESTADOS_COMPRA = ['rascunho', 'pedida', 'parcial', 'recebida', 'cancelada'];
const ETAPAS_FUNIL = ['novo', 'contato', 'pedido', 'cliente'];
const LIMITE_ESTOQUE_BAIXO_PADRAO = 5;
const URL_MOTOS03 = 'https://motos03-api.linkportal.workers.dev';

// Mesmo DDL de db/erp.sql: a sincronização executa antes dos upserts
// (idempotente), igual ao SQL_CATEGORIAS do catalogo.cjs.
const SQL_ERP = `
alter table pedidos add column if not exists fonte text default '';
alter table pedidos add column if not exists origem_id text;
alter table pedidos add column if not exists dados jsonb default '{}'::jsonb;
alter table pedidos add column if not exists sincronizado_em timestamptz;
create unique index if not exists pedidos_fonte_origem_idx
  on pedidos (fonte, origem_id) where origem_id is not null;
create index if not exists pedidos_estado_idx
  on pedidos (estado, criado_em desc);
create index if not exists pedidos_cliente_origem_idx
  on pedidos ((dados->>'cliente_origem_id'))
  where dados->>'cliente_origem_id' is not null;
create table if not exists compras (
  id bigint generated always as identity primary key,
  fonte text not null default '',
  origem_id text,
  fornecedor text default '',
  estado text default 'pedida',
  valor numeric default 0,
  prevista_em timestamptz,
  recebida_em timestamptz,
  dados jsonb default '{}'::jsonb,
  sincronizado_em timestamptz,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now(),
  unique (fonte, origem_id)
);
create index if not exists compras_estado_idx
  on compras (estado, criado_em desc);
create index if not exists compras_fornecedor_idx
  on compras (lower(fornecedor));
create index if not exists produtos_estoque_idx
  on produtos (((dados->>'stock')::numeric))
  where dados->>'stock' ~ '^-?[0-9]+(\\.[0-9]+)?$';
`;

// ---------- lógica pura (testável sem banco) ----------

function numero(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function texto(v) { return String(v == null ? '' : v).trim(); }
function semAcento(s) {
  return texto(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}
// Primeiro campo presente (não vazio) entre os aliases da origem.
function pega(obj, chaves) {
  for (const k of chaves) {
    if (obj && obj[k] != null && String(obj[k]).trim() !== '') return obj[k];
  }
  return null;
}
// Itens da origem sem dado pessoal: só nome do produto, qtd e preço.
function mapearItens(brutos) {
  if (!Array.isArray(brutos)) return [];
  return brutos.map((i) => ({
    nome: texto(pega(i, ['nome', 'name', 'produto', 'product_name', 'descricao', 'description'])),
    produto_origem_id: texto(pega(i, ['produto_id', 'product_id', 'item_id', 'id'])) || null,
    quantidade: numero(pega(i, ['quantidade', 'quantity', 'qty', 'qtd'])),
    preco: numero(pega(i, ['preco', 'price', 'unit_price', 'valor'])),
  })).filter((i) => i.nome || i.produto_origem_id);
}

const MAPA_ESTADO_PEDIDO = {
  novo: 'novo', new: 'novo', pendente: 'novo', pending: 'novo',
  aguardando: 'novo', awaiting: 'novo', rascunho: 'novo', draft: 'novo',
  confirmado: 'confirmado', confirmed: 'confirmado', pago: 'confirmado',
  paid: 'confirmado', aprovado: 'confirmado', approved: 'confirmado',
  processando: 'confirmado', processing: 'confirmado',
  enviado: 'enviado', shipped: 'enviado', despachado: 'enviado',
  em_transito: 'enviado', in_transit: 'enviado',
  entregue: 'entregue', delivered: 'entregue', concluido: 'entregue',
  completed: 'entregue', finalizado: 'entregue', recebido: 'entregue',
  cancelado: 'cancelado', cancelled: 'cancelado', canceled: 'cancelado',
  recusado: 'cancelado', rejected: 'cancelado', estornado: 'cancelado',
  refunded: 'cancelado',
};
const MAPA_ESTADO_COMPRA = {
  rascunho: 'rascunho', draft: 'rascunho',
  pedida: 'pedida', pedido: 'pedida', pendente: 'pedida', pending: 'pedida',
  ordered: 'pedida', confirmado: 'pedida', confirmed: 'pedida',
  aprovado: 'pedida', approved: 'pedida', enviada: 'pedida', sent: 'pedida',
  parcial: 'parcial', partial: 'parcial', parcialmente_recebida: 'parcial',
  recebida: 'recebida', received: 'recebida', entregue: 'recebida',
  delivered: 'recebida', concluida: 'recebida', completed: 'recebida',
  cancelada: 'cancelada', cancelado: 'cancelada',
  cancelled: 'cancelada', canceled: 'cancelada',
};
function mapearEstado(bruto, mapa, padrao) {
  const chave = semAcento(bruto).replace(/[\s-]+/g, '_');
  return mapa[chave] || padrao;
}

// order_headers da motos03-api -> linha de `pedidos` (fonte motos03).
// Whitelist: telefone/e-mail/endereço/CPF da origem NÃO entram.
function mapearPedidoMotos(bruto) {
  const b = bruto || {};
  const cliente = (b.cliente && typeof b.cliente === 'object') ? b.cliente
    : (b.customer && typeof b.customer === 'object') ? b.customer : {};
  const estadoOrigem = texto(pega(b, ['estado', 'status', 'state', 'situacao']));
  return {
    fonte: 'motos03',
    origem_id: texto(pega(b, ['id', 'origem_id', 'order_id', 'numero', 'number', 'code'])),
    canal: texto(pega(b, ['canal', 'channel', 'origem', 'source'])) || 'motos03',
    estado: mapearEstado(estadoOrigem, MAPA_ESTADO_PEDIDO, 'novo'),
    valor: numero(pega(b, ['valor', 'total', 'total_amount', 'amount', 'grand_total', 'preco_total']))
      || ((numero(b.subtotal_items) || 0) + (numero(b.shipping_total) || 0)
        + (numero(b.tax_total) || 0) - (numero(b.discount_price) || 0)),
    comissao: numero(pega(b, ['comissao', 'commission'])) || 0,
    dados: {
      origem: 'motos03-api order_headers',
      numero: texto(pega(b, ['numero', 'number', 'code', 'order_number'])) || null,
      estado_origem: estadoOrigem || null,
      cliente_nome: texto(pega(b, ['cliente_nome', 'customer_name', 'nome_cliente', 'recipient', 'nome', 'name'])
        || pega(cliente, ['nome', 'name'])) || null,
      cliente_origem_id: texto(pega(b, ['cliente_id', 'customer_id', 'cliente_origem_id'])
        || pega(cliente, ['id'])) || null,
      itens: mapearItens(b.itens || b.items || b.order_items),
      criado_origem: texto(pega(b, ['criado_em', 'created_at', 'data', 'date'])) || null,
      atualizado_origem: texto(pega(b, ['atualizado_em', 'updated_at'])) || null,
    },
  };
}

// purchase_orders da motos03-api -> linha de `compras` (fonte motos03).
function mapearCompraMotos(bruto) {
  const b = bruto || {};
  const fornecedorObj = (b.fornecedor && typeof b.fornecedor === 'object') ? b.fornecedor
    : (b.supplier && typeof b.supplier === 'object') ? b.supplier : {};
  const estadoOrigem = texto(pega(b, ['estado', 'status', 'state', 'situacao']));
  return {
    fonte: 'motos03',
    origem_id: texto(pega(b, ['id', 'origem_id', 'purchase_order_id', 'numero', 'number', 'code'])),
    fornecedor: texto(pega(b, ['fornecedor_nome', 'supplier_name', 'fornecedor', 'supplier', 'nome'])
      || pega(fornecedorObj, ['nome', 'name', 'razao_social'])),
    estado: mapearEstado(estadoOrigem, MAPA_ESTADO_COMPRA, 'pedida'),
    valor: numero(pega(b, ['valor', 'total', 'total_amount', 'amount', 'grand_total', 'custo_total'])) || 0,
    prevista_em: texto(pega(b, ['prevista_em', 'expected_date', 'previsao_entrega',
      'delivery_date', 'data_prevista', 'expected_delivery_date'])) || null,
    recebida_em: texto(pega(b, ['recebida_em', 'received_at', 'data_recebimento'])) || null,
    dados: {
      origem: 'motos03-api purchase_orders',
      numero: texto(pega(b, ['numero', 'number', 'code', 'order_number'])) || null,
      estado_origem: estadoOrigem || null,
      fornecedor_origem_id: texto(pega(b, ['fornecedor_id', 'supplier_id'])
        || pega(fornecedorObj, ['id'])) || null,
      itens: mapearItens(b.itens || b.items || b.purchase_items),
      criado_origem: texto(pega(b, ['criado_em', 'created_at', 'data', 'date'])) || null,
      atualizado_origem: texto(pega(b, ['atualizado_em', 'updated_at'])) || null,
    },
  };
}

// Etapa do funil de um contato, a partir das conversas e dos pedidos
// ligados a ele. Aceita etapaFunil(contato, conversas, pedidos) ou
// etapaFunil({ conversas, pedidos }); conversas/pedidos podem ser
// listas (linhas) ou contagens (número). Regra:
//   cliente = já tem pedido entregue
//   pedido  = tem pedido aberto (novo/confirmado/enviado)
//   contato = já conversou (conversa no Inbox), sem pedido
//   novo    = só cadastro, sem conversa nem pedido
// Pedido cancelado não promove ninguém.
function etapaFunil(contato, conversas, pedidos) {
  let conv = conversas, ped = pedidos;
  if (contato && typeof contato === 'object' &&
      (contato.conversas !== undefined || contato.pedidos !== undefined)) {
    conv = contato.conversas; ped = contato.pedidos;
  }
  const listaPedidos = Array.isArray(ped) ? ped : [];
  const totalPedidos = typeof ped === 'number' ? ped : listaPedidos.length;
  const entregues = listaPedidos.filter((p) => p && p.estado === 'entregue').length;
  const abertos = listaPedidos.filter((p) => p &&
    ['novo', 'confirmado', 'enviado'].includes(p.estado)).length;
  const totalConversas = typeof conv === 'number' ? conv
    : (Array.isArray(conv) ? conv.length : 0);
  if (entregues > 0) return 'cliente';
  if (abertos > 0 || (totalPedidos > 0 && !listaPedidos.length)) return 'pedido';
  if (totalConversas > 0) return 'contato';
  return 'novo';
}

// ---------- módulo com rotas /api/dinka02/erp/* e /crm/funil ----------

function criarErp(deps) {
  const sql = deps && (deps.sql || deps.sqlNeon);
  if (!sql) throw new Error('criarErp precisa de { sql } (sql(env, query, params))');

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
    if (!env.ADMIN_TOKEN) throw erro(503, 'ADMIN_TOKEN não configurado no servidor; ERP desligado');
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cab || cab !== env.ADMIN_TOKEN) throw erro(401, 'Token Admin ausente ou inválido');
  }

  const SELECT_PEDIDO = `
    select p.*, l.nome as loja_nome, c.nome as cliente_nome_cadastro,
           pr.nome as produto_nome
    from pedidos p
    left join lojas l on l.id = p.loja_id
    left join clientes c on c.id = p.cliente_id
    left join produtos pr on pr.id = p.produto_id`;

  async function listarPedidos(env, q) {
    const condicoes = [], params = [];
    const estado = texto(q.get('estado'));
    if (estado) {
      if (!ESTADOS_PEDIDO.includes(estado)) {
        throw erro(400, 'Estado de pedido inválido: use ' + ESTADOS_PEDIDO.join(', '));
      }
      params.push(estado); condicoes.push('p.estado = $' + params.length);
    }
    if (q.get('fonte')) { params.push(q.get('fonte')); condicoes.push('p.fonte = $' + params.length); }
    const busca = texto(q.get('busca'));
    if (busca) {
      params.push('%' + busca + '%');
      condicoes.push(`(p.dados->>'cliente_nome' ilike $${params.length}
        or p.dados->>'numero' ilike $${params.length}
        or p.origem_id ilike $${params.length}
        or p.canal ilike $${params.length}
        or cast(p.id as text) = $${params.length + 1})`);
      params.push(busca);
    }
    params.push(inteiro(q.get('limite'), 50, 1, 200),
      inteiro(q.get('deslocamento'), 0, 0, 100000));
    const rows = await sql(env,
      SELECT_PEDIDO +
      (condicoes.length ? ' where ' + condicoes.join(' and ') : '') +
      ` order by p.criado_em desc, p.id desc
        limit $${params.length - 1} offset $${params.length}`, params);
    return json(200, { pedidos: rows, total: rows.length });
  }

  async function listarCompras(env, q) {
    const condicoes = [], params = [];
    const estado = texto(q.get('estado'));
    if (estado) {
      if (!ESTADOS_COMPRA.includes(estado)) {
        throw erro(400, 'Estado de compra inválido: use ' + ESTADOS_COMPRA.join(', '));
      }
      params.push(estado); condicoes.push('estado = $' + params.length);
    }
    if (q.get('fonte')) { params.push(q.get('fonte')); condicoes.push('fonte = $' + params.length); }
    const busca = texto(q.get('busca'));
    if (busca) {
      params.push('%' + busca + '%');
      condicoes.push(`(fornecedor ilike $${params.length}
        or dados->>'numero' ilike $${params.length}
        or origem_id ilike $${params.length})`);
    }
    params.push(inteiro(q.get('limite'), 50, 1, 200),
      inteiro(q.get('deslocamento'), 0, 0, 100000));
    const rows = await sql(env,
      `select * from compras
       ${condicoes.length ? 'where ' + condicoes.join(' and ') : ''}
       order by criado_em desc, id desc
       limit $${params.length - 1} offset $${params.length}`, params);
    return json(200, { compras: rows, total: rows.length });
  }

  async function listarEstoque(env, q) {
    const limiteBaixo = inteiro(q.get('limite_baixo'),
      LIMITE_ESTOQUE_BAIXO_PADRAO, 0, 100000);
    const condicoes = ["dados->>'stock' ~ '^-?[0-9]+(\\.[0-9]+)?$'"], params = [];
    if (q.get('incluir_inativos') !== '1') condicoes.push('ativo is not false');
    const busca = texto(q.get('busca'));
    if (busca) {
      params.push('%' + busca + '%');
      condicoes.push('(nome ilike $' + params.length +
        ' or categoria ilike $' + params.length + ')');
    }
    if (q.get('fonte')) { params.push(q.get('fonte')); condicoes.push('fonte = $' + params.length); }
    params.push(inteiro(q.get('limite'), 200, 1, 1000));
    const rows = await sql(env,
      `select id, nome, categoria, preco, fonte, origem_id, ativo,
              (dados->>'stock')::numeric as estoque,
              case when coalesce(dados->>'estoque_minimo', dados->>'min_stock')
                        ~ '^-?[0-9]+(\\.[0-9]+)?$'
                   then coalesce(dados->>'estoque_minimo', dados->>'min_stock')::numeric
              end as estoque_minimo
       from produtos
       where ${condicoes.join(' and ')}
       order by (dados->>'stock')::numeric asc, nome
       limit $${params.length}`, params);
    const itens = rows.map((r) => {
      const estoque = numero(r.estoque);
      const minimo = numero(r.estoque_minimo);
      const limite = minimo != null ? minimo : limiteBaixo;
      return Object.assign({}, r, {
        estoque, estoque_minimo: minimo,
        alerta: estoque != null && estoque <= limite
          ? (estoque <= 0 ? 'sem_estoque' : 'estoque_baixo') : null,
      });
    });
    const alertas = itens.filter((i) => i.alerta);
    return json(200, { itens, total: itens.length,
      limite_baixo: limiteBaixo, alertas: alertas.length,
      sem_estoque: itens.filter((i) => i.alerta === 'sem_estoque').length,
      estoque_baixo: itens.filter((i) => i.alerta === 'estoque_baixo').length });
  }

  async function resumo(env, q) {
    const limiteBaixo = inteiro(q.get('limite_baixo'),
      LIMITE_ESTOQUE_BAIXO_PADRAO, 0, 100000);
    const [pedidos, compras, estoque] = await Promise.all([
      sql(env, `select estado, count(*)::int as total,
                  coalesce(sum(valor),0) as valor,
                  coalesce(sum(comissao),0) as comissao
                from pedidos group by estado order by estado`, []),
      sql(env, `select estado, count(*)::int as total,
                  coalesce(sum(valor),0) as valor
                from compras group by estado order by estado`, []),
      sql(env, `select count(*)::int as com_estoque,
                  count(*) filter (where (dados->>'stock')::numeric <= $1)::int as estoque_baixo,
                  count(*) filter (where (dados->>'stock')::numeric <= 0)::int as sem_estoque
                from produtos
                where ativo is not false
                  and dados->>'stock' ~ '^-?[0-9]+(\\.[0-9]+)?$'`,
        [limiteBaixo]),
    ]);
    const soma = (rows, campo, excluir) => rows
      .filter((r) => !(excluir || []).includes(r.estado))
      .reduce((s, r) => s + (numero(r[campo]) || 0), 0);
    return json(200, {
      pedidos_por_estado: pedidos,
      compras_por_estado: compras,
      totais: {
        pedidos: soma(pedidos, 'total'),
        pedidos_abertos: pedidos
          .filter((r) => ['novo', 'confirmado', 'enviado'].includes(r.estado))
          .reduce((s, r) => s + (numero(r.total) || 0), 0),
        valor_pedidos: soma(pedidos, 'valor', ['cancelado']),
        comissao_pedidos: soma(pedidos, 'comissao', ['cancelado']),
        compras: soma(compras, 'total'),
        valor_compras: soma(compras, 'valor', ['cancelada']),
      },
      estoque: Object.assign({ limite_baixo: limiteBaixo }, estoque[0] || {}),
    });
  }

  // Funil: contato do Inbox + conversas + pedidos ligados (por
  // dados.contato_id ou dados.cliente_origem_id = id na origem).
  async function funil(env) {
    const [contatos, conversas, pedidos] = await Promise.all([
      sql(env, `select id, nome, canal, origem, identificador_externo, criado_em
                from inbox_contatos order by id`, []),
      sql(env, `select contato_id, estado, ultima_mensagem_em
                from inbox_conversas`, []),
      sql(env, `select estado, valor, dados from pedidos`, []),
    ]);
    const convPorContato = {}, pedPorContato = {};
    for (const c of conversas) {
      (convPorContato[c.contato_id] = convPorContato[c.contato_id] || []).push(c);
    }
    const contatoPorOrigem = {};
    for (const c of contatos) {
      const ext = texto(c.identificador_externo);
      if (ext) {
        contatoPorOrigem[ext] = c.id;
        contatoPorOrigem[ext.replace(/^motos:/, '')] = c.id;
      }
    }
    for (const p of pedidos) {
      const d = p.dados || {};
      const contatoId = d.contato_id != null ? Number(d.contato_id)
        : (d.cliente_origem_id != null
            ? contatoPorOrigem[texto(d.cliente_origem_id)] : null);
      if (contatoId != null && !Number.isNaN(contatoId)) {
        (pedPorContato[contatoId] = pedPorContato[contatoId] || []).push(p);
      }
    }
    const etapas = { novo: [], contato: [], pedido: [], cliente: [] };
    for (const c of contatos) {
      const conv = convPorContato[c.id] || [];
      const ped = pedPorContato[c.id] || [];
      const etapa = etapaFunil(c, conv, ped);
      etapas[etapa].push({
        id: c.id, nome: c.nome || '', canal: c.canal, origem: c.origem || '',
        conversas: conv.length,
        pedidos: ped.length,
        pedidos_entregues: ped.filter((p) => p.estado === 'entregue').length,
        valor_pedidos: ped.filter((p) => p.estado !== 'cancelado')
          .reduce((s, p) => s + (numero(p.valor) || 0), 0),
        ultima_mensagem_em: conv.reduce((maior, x) =>
          (x.ultima_mensagem_em && (!maior || x.ultima_mensagem_em > maior)
            ? x.ultima_mensagem_em : maior), null),
        criado_em: c.criado_em || null,
      });
    }
    const contagens = {};
    for (const e of ETAPAS_FUNIL) contagens[e] = etapas[e].length;
    return json(200, { etapas, contagens, total_contatos: contatos.length });
  }

  // Contato da Motos: só nome + id da origem no Inbox (canal motos).
  // Telefone/e-mail da origem não são copiados aqui — quem cadastra
  // contato completo é a importação do Inbox, com aprovação dele.
  async function upsertContatoMotos(env, bruto) {
    const b = bruto || {};
    const origemId = texto(pega(b, ['id', 'origem_id', 'cliente_id', 'customer_id']));
    const nome = texto(pega(b, ['nome', 'name', 'cliente_nome', 'customer_name']));
    if (!origemId) return null;
    const identificador = 'motos:' + origemId;
    const existentes = await sql(env,
      `select id, nome from inbox_contatos
       where canal = 'motos' and identificador_externo = $1 limit 1`,
      [identificador]);
    if (existentes.length) {
      if (nome && !existentes[0].nome) {
        await sql(env,
          `update inbox_contatos set nome = $2, atualizado_em = now()
           where id = $1 returning id`, [existentes[0].id, nome]);
      }
      return { id: existentes[0].id, origem_id: origemId, novo: false };
    }
    const rows = await sql(env,
      `insert into inbox_contatos
         (nome, canal, identificador_externo, origem, dados)
       values ($1,'motos',$2,'motos',$3::jsonb) returning id`,
      [nome, identificador,
       JSON.stringify({ origem: 'motos03-api clientes', cliente_origem_id: origemId })]);
    return { id: rows[0] && rows[0].id, origem_id: origemId, novo: true };
  }

  async function gravarSincronizacao(env, listas) {
    await sql(env, SQL_ERP, []);
    const lojas = await sql(env,
      "select id from lojas where nome = 'Motos03' limit 1", []);
    const lojaId = lojas[0] ? lojas[0].id : null;
    const resultado = {
      pedidos: { recebidos: listas.pedidos.length, gravados: 0, ignorados: 0 },
      compras: { recebidos: listas.compras.length, gravados: 0, ignorados: 0 },
      contatos: { recebidos: listas.contatos.length, gravados: 0, novos: 0, ignorados: 0 },
    };
    const contatoPorOrigem = {};
    for (const bruto of listas.contatos) {
      const c = await upsertContatoMotos(env, bruto);
      if (!c || c.id == null) { resultado.contatos.ignorados++; continue; }
      contatoPorOrigem[c.origem_id] = c.id;
      resultado.contatos.gravados++;
      if (c.novo) resultado.contatos.novos++;
    }
    for (const bruto of listas.pedidos) {
      const p = mapearPedidoMotos(bruto);
      if (!p.origem_id) { resultado.pedidos.ignorados++; continue; }
      if (p.dados.cliente_origem_id &&
          contatoPorOrigem[p.dados.cliente_origem_id] != null) {
        p.dados.contato_id = contatoPorOrigem[p.dados.cliente_origem_id];
      }
      await sql(env,
        `insert into pedidos
           (loja_id, canal, valor, comissao, estado, fonte, origem_id, dados, sincronizado_em)
         values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,now())
         on conflict (fonte, origem_id) where origem_id is not null do update set
           loja_id = coalesce(excluded.loja_id, pedidos.loja_id),
           canal = excluded.canal, valor = excluded.valor,
           comissao = excluded.comissao, estado = excluded.estado,
           dados = coalesce(pedidos.dados,'{}'::jsonb) || excluded.dados,
           sincronizado_em = now(), atualizado_em = now()
         returning id`,
        [lojaId, p.canal, p.valor, p.comissao, p.estado, p.fonte,
         p.origem_id, JSON.stringify(p.dados)]);
      resultado.pedidos.gravados++;
    }
    for (const bruto of listas.compras) {
      const c = mapearCompraMotos(bruto);
      if (!c.origem_id) { resultado.compras.ignorados++; continue; }
      await sql(env,
        `insert into compras
           (fonte, origem_id, fornecedor, estado, valor, prevista_em, recebida_em, dados, sincronizado_em)
         values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,now())
         on conflict (fonte, origem_id) do update set
           fornecedor = excluded.fornecedor, estado = excluded.estado,
           valor = excluded.valor, prevista_em = excluded.prevista_em,
           recebida_em = excluded.recebida_em,
           dados = coalesce(compras.dados,'{}'::jsonb) || excluded.dados,
           sincronizado_em = now(), atualizado_em = now()
         returning id`,
        [c.fonte, c.origem_id, c.fornecedor, c.estado, c.valor,
         c.prevista_em, c.recebida_em, JSON.stringify(c.dados)]);
      resultado.compras.gravados++;
    }
    return resultado;
  }

  async function buscarListaMotos(env, tabela) {
    const url = URL_MOTOS03 + '/api/dados/' + tabela;
    const r = await env.API_MOTOS03.fetch(url, {
      headers: { 'x-admin-token': env.MOTOS_ADMIN_TOKEN,
        Authorization: 'Bearer ' + env.MOTOS_ADMIN_TOKEN },
    });
    if (!r || !r.ok) {
      throw erro(502, 'motos03-api respondeu ' + (r ? r.status : 'sem resposta') +
        ' em ' + url + ' (confira MOTOS_ADMIN_TOKEN e a rota ' + tabela + ')');
    }
    let dados;
    try { dados = typeof r.text === 'function' ? JSON.parse(await r.text()) : await r.json(); }
    catch { throw erro(502, 'motos03-api devolveu conteúdo não-JSON em ' + url); }
    if (Array.isArray(dados)) return dados;
    for (const k of ['dados', 'items', tabela]) {
      if (dados && Array.isArray(dados[k])) return dados[k];
    }
    throw erro(502, 'Resposta inesperada (não é lista) de ' + url);
  }

  async function sincronizarMotos(req, env) {
    const bruto = await req.text().catch(() => '');
    let corpo = {};
    if (texto(bruto)) {
      try { corpo = JSON.parse(bruto); }
      catch { throw erro(400, 'Corpo da sincronização não é JSON válido'); }
    }
    const listasCorpo = {
      pedidos: corpo.pedidos || corpo.order_headers,
      compras: corpo.compras || corpo.purchase_orders,
      contatos: corpo.contatos || corpo.clientes || corpo.customers,
    };
    const temCorpo = Object.values(listasCorpo).some(Array.isArray);
    if (temCorpo) {
      const listas = {
        pedidos: Array.isArray(listasCorpo.pedidos) ? listasCorpo.pedidos : [],
        compras: Array.isArray(listasCorpo.compras) ? listasCorpo.compras : [],
        contatos: Array.isArray(listasCorpo.contatos) ? listasCorpo.contatos : [],
      };
      const resultado = await gravarSincronizacao(env, listas);
      return json(200, Object.assign({ ok: true, modo: 'corpo' }, resultado));
    }
    const faltando = [];
    if (!env.MOTOS_ADMIN_TOKEN) {
      faltando.push('env.MOTOS_ADMIN_TOKEN (secret do Worker com o token Admin da motos03-api)');
    }
    if (!env.API_MOTOS03 || typeof env.API_MOTOS03.fetch !== 'function') {
      faltando.push('env.API_MOTOS03 (service binding para a motos03-api)');
    }
    if (faltando.length) {
      throw erro(422, 'Sem corpo com { pedidos, compras, contatos }, a sincronização ' +
        'busca direto na motos03-api, mas falta: ' + faltando.join(' e ') +
        '. Configure o que falta ou envie as listas já buscadas no corpo.');
    }
    const [pedidos, compras] = await Promise.all([
      buscarListaMotos(env, 'order_headers'),
      buscarListaMotos(env, 'purchase_orders'),
    ]);
    const resultado = await gravarSincronizacao(env,
      { pedidos, compras, contatos: [] });
    return json(200, Object.assign({ ok: true, modo: 'binding' }, resultado));
  }

  async function tratar(req, env) {
    const url = new URL(req.url);
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    const ehErp = caminho === '/api/dinka02/erp' ||
      caminho.startsWith('/api/dinka02/erp/');
    const ehFunil = caminho === '/api/dinka02/crm/funil';
    if (!ehErp && !ehFunil) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      exigirAdmin(req, env);
      const q = url.searchParams;
      if (ehFunil) {
        if (req.method !== 'GET') throw erro(405, 'Funil é só leitura (GET)');
        return await funil(env);
      }
      if (caminho === '/api/dinka02/erp' && req.method === 'GET') {
        return json(200, { ok: true, servico: 'dinka02-erp',
          rotas: ['pedidos', 'pedidos/:id', 'estoque', 'compras', 'resumo',
            'sincronizar-motos'] });
      }
      if (caminho === '/api/dinka02/erp/pedidos' && req.method === 'GET') {
        return await listarPedidos(env, q);
      }
      const mPedido = caminho.match(/^\/api\/dinka02\/erp\/pedidos\/(\d+)$/);
      if (mPedido && req.method === 'GET') {
        const rows = await sql(env, SELECT_PEDIDO + ' where p.id = $1',
          [parseInt(mPedido[1], 10)]);
        if (!rows.length) throw erro(404, 'Pedido não encontrado: ' + mPedido[1]);
        return json(200, { pedido: rows[0] });
      }
      if (caminho === '/api/dinka02/erp/estoque' && req.method === 'GET') {
        return await listarEstoque(env, q);
      }
      if (caminho === '/api/dinka02/erp/compras' && req.method === 'GET') {
        return await listarCompras(env, q);
      }
      if (caminho === '/api/dinka02/erp/resumo' && req.method === 'GET') {
        return await resumo(env, q);
      }
      if (caminho === '/api/dinka02/erp/sincronizar-motos' && req.method === 'POST') {
        return await sincronizarMotos(req, env);
      }
      return json(404, { erro: 'Rota do ERP não encontrada: ' + caminho });
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }

  return { tratar };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { criarErp, mapearPedidoMotos, mapearCompraMotos,
    etapaFunil, SQL_ERP, ESTADOS_PEDIDO, ESTADOS_COMPRA, ETAPAS_FUNIL,
    LIMITE_ESTOQUE_BAIXO_PADRAO, URL_MOTOS03 };
}
