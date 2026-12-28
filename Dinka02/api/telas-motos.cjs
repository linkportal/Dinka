// Dinka02 — telas próprias absorvidas do Admin do Motos03:
// gráficos, custos/margem, impostos, lembretes e prospecção.
// SÓ LEITURA sobre o espelho (espelho_motos, Neon dinka02) que a
// Gestão das Lojas sincroniza da origem; editar continua sendo na
// Gestão (escreve na origem). Nada aqui escreve em banco nenhum.
//
// Rotas (TODAS só Admin, igual gestao-lojas: x-admin-token ou
// Bearer = env.ADMIN_TOKEN; passe de desenvolvimento já traduzido
// em servidor.cjs):
//   GET /api/dinka02/telas/graficos?dias=30
//   GET /api/dinka02/telas/custos
//   GET /api/dinka02/telas/impostos
//   GET /api/dinka02/telas/lembretes
//   GET /api/dinka02/telas/prospeccao
//
// Os campos da origem variam (inglês/português, nomes antigos e
// novos): toda leitura passa por pega() com aliases, igual erp.cjs.
// Espelho ainda não sincronizado (tabela inexistente) volta zeros/
// listas vazias, nunca número inventado; outro erro de banco sobe.
'use strict';

// ---------- lógica pura (testável sem banco) ----------

function numero(v) {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
function texto(v) { return String(v == null ? '' : v).trim(); }
function semAcento(s) {
  return texto(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
// Primeiro campo presente (não vazio) entre os aliases da origem.
function pega(obj, chaves) {
  for (const k of chaves) {
    if (obj && obj[k] != null && String(obj[k]).trim() !== '') return obj[k];
  }
  return null;
}
const arredondar = (n) => n == null ? null : Math.round(n * 100) / 100;
const soma = (lista) => arredondar(lista.reduce((s, n) => s + (n || 0), 0));

// Dia 'YYYY-MM-DD' no fuso de São Paulo. Data pura (sem hora) fica
// como está; datetime com fuso converte; sem fuso usa a parte da data.
function diaDe(valor) {
  if (valor == null || valor === '') return null;
  if (valor instanceof Date)
    return isNaN(valor) ? null : diaDe(valor.toISOString());
  const s = String(valor).trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?)?/);
  if (m && !m[3]) return m[1];
  const d = new Date(s);
  if (isNaN(d)) return null;
  return new Intl.DateTimeFormat('en-CA',
    { timeZone: 'America/Sao_Paulo', year: 'numeric',
      month: '2-digit', day: '2-digit' }).format(d);
}
function hojeSP(agora) { return diaDe(agora || new Date()); }
function somarDias(dia, n) {
  const d = new Date(dia + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function diferencaDias(de, ate) {
  return Math.round((Date.parse(ate + 'T12:00:00Z') -
    Date.parse(de + 'T12:00:00Z')) / 86400000);
}

// ---------- produto (product_items) ----------

function precoProduto(p) {
  const preco = numero(pega(p, ['price', 'preco', 'valor', 'sale_price']));
  const desconto = (p && (p.discount_enabled === true ||
      p.discount_enabled === 'true' || p.discount_enabled === 1))
    ? numero(pega(p, ['discount_price', 'preco_desconto', 'promo_price']))
    : null;
  // Mesmo critério do catalogo.cjs: desconto válido vira o preço.
  if (desconto != null && desconto > 0 && preco != null && desconto < preco)
    return desconto;
  return preco;
}
const CAMPOS_CUSTO = ['cost_price', 'unit_cost', 'average_cost', 'avg_cost',
  'purchase_price', 'last_cost', 'custo_unitario', 'preco_custo', 'custo',
  'cost'];
function custoProduto(p) { return numero(pega(p, CAMPOS_CUSTO)); }
function estoqueProduto(p) {
  return numero(pega(p, ['stock', 'estoque', 'quantity', 'inventory',
    'stock_quantity']));
}
function departamentoProduto(p, categoriasPorId) {
  const direto = texto(pega(p, ['store_code', 'department',
    'departamento', 'brand']));
  if (direto) return direto;
  const cat = categoriasPorId &&
    categoriasPorId[String(pega(p, ['category_id', 'categoria_id']))];
  return texto(cat && pega(cat, ['store_code', 'department',
    'departamento', 'brand'])) || '(sem departamento)';
}
function produtoAtivo(p) {
  const status = semAcento(pega(p, ['status', 'estado', 'situacao']));
  if (status)
    return ['active', 'ativo', 'ativa', 'published', 'publicado']
      .includes(status);
  const ativo = pega(p, ['active', 'ativo']);
  if (ativo != null) return ativo === true || ativo === 'true' || ativo === 1;
  return true; // sem estado na origem: não penaliza
}
function categoriasPorId(categorias) {
  const mapa = {};
  for (const c of categorias || []) if (c && c.id != null) mapa[String(c.id)] = c;
  return mapa;
}
function nomeCategoria(p, mapa) {
  const cat = mapa && mapa[String(pega(p, ['category_id', 'categoria_id']))];
  return texto(cat && pega(cat, ['name', 'nome', 'title'])) ||
    texto(pega(p, ['category', 'categoria'])) || '(sem categoria)';
}

// ---------- pedido (order_headers) ----------

function estadoPedido(p) {
  return texto(pega(p, ['status', 'estado', 'state', 'situacao']))
    .toLowerCase() || '(sem estado)';
}
function pedidoCancelado(p) {
  return ['cancelado', 'cancelled', 'canceled', 'recusado', 'rejected',
    'estornado', 'refunded'].includes(semAcento(estadoPedido(p))
      .replace(/[\s-]+/g, '_'));
}
function pedidoEntregue(p) {
  return ['entregue', 'delivered', 'concluido', 'completed',
    'finalizado', 'recebido'].includes(semAcento(estadoPedido(p))
      .replace(/[\s-]+/g, '_'));
}
// Valor do pedido: total da origem; sem total (ou zero), soma
// subtotal + frete + imposto - desconto.
function valorPedido(p) {
  const total = numero(pega(p, ['total', 'total_amount', 'grand_total',
    'amount', 'valor', 'preco_total', 'total_price']));
  if (total != null && total !== 0) return arredondar(total);
  const subtotal = numero(pega(p, ['subtotal_items', 'subtotal',
    'items_total', 'sub_total'])) || 0;
  const frete = numero(pega(p, ['shipping_total', 'shipping', 'freight',
    'frete', 'shipping_cost', 'delivery_fee'])) || 0;
  const imposto = impostoPedido(p) || 0;
  const desconto = numero(pega(p, ['discount_total', 'discount',
    'desconto', 'discount_price', 'discount_amount'])) || 0;
  return arredondar(subtotal + frete + imposto - desconto);
}
function impostoPedido(p) {
  return numero(pega(p, ['tax_total', 'tax_amount', 'imposto_total',
    'tax', 'imposto', 'total_tax']));
}
function diaPedido(p) {
  return diaDe(pega(p, ['created_at', 'criado_em', 'order_date', 'date',
    'data', 'placed_at', 'created']));
}

// Série diária zerada dos últimos `dias` dias (hoje inclusive).
// Pedido cancelado não é venda: fica fora da série (mas conta em
// pedidosPorEstado). Pedido sem data ou fora da janela, fora.
function seriePorDia(pedidos, dias, hoje) {
  const total = Math.min(366, Math.max(1, Math.trunc(dias) || 30));
  const fim = hoje || hojeSP();
  const porDia = {};
  for (let i = total - 1; i >= 0; i--)
    porDia[somarDias(fim, -i)] = { dia: somarDias(fim, -i), pedidos: 0, valor: 0 };
  for (const p of pedidos || []) {
    if (pedidoCancelado(p)) continue;
    const dia = diaPedido(p);
    if (!dia || !porDia[dia]) continue;
    porDia[dia].pedidos++;
    porDia[dia].valor = arredondar(porDia[dia].valor + valorPedido(p));
  }
  return Object.values(porDia);
}
function pedidosPorEstado(pedidos) {
  const mapa = {};
  for (const p of pedidos || []) {
    const estado = estadoPedido(p);
    mapa[estado] = (mapa[estado] || 0) + 1;
  }
  return Object.entries(mapa).map(([estado, total]) => ({ estado, total }))
    .sort((a, b) => b.total - a.total ||
      a.estado.localeCompare(b.estado, 'pt-BR'));
}

// ---------- gráficos: produtos/estoque/categorias ----------

function produtosPorDepartamento(produtos, categorias) {
  const mapaCat = categoriasPorId(categorias);
  const mapa = {};
  for (const p of produtos || []) {
    const dep = departamentoProduto(p, mapaCat);
    mapa[dep] = mapa[dep] || { departamento: dep, total: 0, ativos: 0 };
    mapa[dep].total++;
    if (produtoAtivo(p)) mapa[dep].ativos++;
  }
  return Object.values(mapa).sort((a, b) => b.total - a.total ||
    a.departamento.localeCompare(b.departamento, 'pt-BR'));
}
// Valor do estoque a preço de venda (estoque negativo não soma).
function estoquePorDepartamento(produtos, categorias) {
  const mapaCat = categoriasPorId(categorias);
  const mapa = {};
  for (const p of produtos || []) {
    const dep = departamentoProduto(p, mapaCat);
    mapa[dep] = mapa[dep] ||
      { departamento: dep, unidades: 0, valor: 0 };
    const estoque = estoqueProduto(p);
    if (estoque != null && estoque > 0) {
      mapa[dep].unidades += estoque;
      const preco = precoProduto(p);
      if (preco != null) mapa[dep].valor += preco * estoque;
    }
  }
  return Object.values(mapa)
    .map((x) => Object.assign(x, { valor: arredondar(x.valor) }))
    .sort((a, b) => b.valor - a.valor ||
      a.departamento.localeCompare(b.departamento, 'pt-BR'));
}
function topCategorias(produtos, categorias, limite) {
  const mapaCat = categoriasPorId(categorias);
  const mapa = {};
  for (const p of produtos || []) {
    const categoria = nomeCategoria(p, mapaCat);
    mapa[categoria] = (mapa[categoria] || 0) + 1;
  }
  return Object.entries(mapa)
    .map(([categoria, total]) => ({ categoria, total }))
    .sort((a, b) => b.total - a.total ||
      a.categoria.localeCompare(b.categoria, 'pt-BR'))
    .slice(0, Math.max(1, Math.trunc(limite) || 10));
}

// ---------- custos / margem ----------

function calcularMargem(preco, custo) {
  const p = numero(preco); const c = numero(custo);
  if (p == null || c == null)
    return { margem_valor: null, margem_percentual: null };
  return { margem_valor: arredondar(p - c),
    margem_percentual: p > 0 ? arredondar((p - c) / p * 100) : null };
}
// Custo de reserva: movimento de custo mais recente do produto
// (product_cost_movements), quando o produto não tem custo próprio.
function custosDeMovimentos(movimentos) {
  const melhor = {}; // produto_id -> {chave ordenável, custo}
  for (const m of movimentos || []) {
    const produtoId = pega(m, ['product_id', 'item_id', 'produto_id',
      'product_item_id']);
    const custo = numero(pega(m, ['unit_cost', 'new_cost', 'cost_price',
      'average_cost', 'custo_unitario', 'custo', 'cost']));
    if (produtoId == null || custo == null) continue;
    const chave = String(pega(m, ['created_at', 'criado_em', 'date',
      'data', 'movement_date']) || '') + '|' +
      String(m.id == null ? '' : m.id).padStart(12, '0');
    const atual = melhor[String(produtoId)];
    if (!atual || chave > atual.chave)
      melhor[String(produtoId)] = { chave, custo };
  }
  return Object.fromEntries(Object.entries(melhor)
    .map(([k, v]) => [k, v.custo]));
}
function montarCustos(produtos, categorias, movimentos) {
  const mapaCat = categoriasPorId(categorias);
  const custoReserva = custosDeMovimentos(movimentos);
  const linhas = (produtos || []).map((p) => {
    const preco = precoProduto(p);
    const custo = custoProduto(p) != null ? custoProduto(p)
      : (custoReserva[String(p.id)] != null
        ? custoReserva[String(p.id)] : null);
    const estoque = estoqueProduto(p);
    const unidades = estoque != null && estoque > 0 ? estoque : 0;
    const margem = calcularMargem(preco, custo);
    return { id: p.id,
      nome: texto(pega(p, ['name', 'nome', 'title'])),
      departamento: departamentoProduto(p, mapaCat),
      categoria: nomeCategoria(p, mapaCat),
      preco: arredondar(preco), custo: arredondar(custo),
      margem_valor: margem.margem_valor,
      margem_percentual: margem.margem_percentual,
      estoque: estoque == null ? 0 : estoque,
      valor_estoque_custo: custo == null ? null
        : arredondar(custo * unidades),
      valor_estoque_preco: preco == null ? null
        : arredondar(preco * unidades) };
  }).sort((a, b) => {
    // Pior margem primeiro; sem custo/margem por último.
    const ma = a.margem_percentual == null ? Infinity : a.margem_percentual;
    const mb = b.margem_percentual == null ? Infinity : b.margem_percentual;
    return ma - mb || a.nome.localeCompare(b.nome, 'pt-BR');
  });
  const comMargem = linhas.filter((l) => l.margem_percentual != null);
  return { produtos: linhas,
    resumo: { total_produtos: linhas.length,
      com_custo: linhas.filter((l) => l.custo != null).length,
      sem_custo: linhas.filter((l) => l.custo == null).length,
      margem_media_percentual: comMargem.length
        ? arredondar(comMargem.reduce((s, l) =>
            s + l.margem_percentual, 0) / comMargem.length) : null,
      valor_estoque_custo: soma(linhas.map((l) => l.valor_estoque_custo)),
      valor_estoque_preco: soma(linhas.map((l) => l.valor_estoque_preco)) } };
}
function resumoMovimentos(movimentos) {
  const mapa = {};
  let ultimo = null;
  for (const m of movimentos || []) {
    const tipo = texto(pega(m, ['movement_type', 'type', 'tipo', 'reason',
      'motivo'])) || '(sem tipo)';
    mapa[tipo] = mapa[tipo] ||
      { tipo, total: 0, quantidade: 0, valor: 0 };
    mapa[tipo].total++;
    const qtd = numero(pega(m, ['quantity', 'quantidade', 'qty',
      'quantity_change'])) || 0;
    mapa[tipo].quantidade += qtd;
    const valor = numero(pega(m, ['total_cost', 'amount', 'valor',
      'value', 'total']));
    const unitario = numero(pega(m, ['unit_cost', 'cost_price', 'custo',
      'cost']));
    mapa[tipo].valor += valor != null ? valor
      : (unitario != null ? unitario * qtd : 0);
    const dia = diaDe(pega(m, ['created_at', 'criado_em', 'date', 'data',
      'movement_date']));
    if (dia && (!ultimo || dia > ultimo)) ultimo = dia;
  }
  return { total: (movimentos || []).length,
    por_tipo: Object.values(mapa)
      .map((x) => Object.assign(x, { valor: arredondar(x.valor) }))
      .sort((a, b) => b.total - a.total),
    ultimo_em: ultimo };
}
// Registros crus do espelho, recentes primeiro (fechamentos etc.).
function ordenarRecentes(linhas) {
  const chave = (l) => String(pega(l, ['closed_at', 'created_at',
    'criado_em', 'period_end', 'reference_date', 'date', 'data',
    'updated_at']) || '') + '|' +
    String(l && l.id != null ? l.id : '').padStart(12, '0');
  return [...(linhas || [])].sort((a, b) =>
    chave(b).localeCompare(chave(a)));
}

// ---------- impostos ----------

function aliquotaPerfil(perfil) {
  // Como está gravada na origem (18 = 18%, 0.18 = fração): a tela
  // mostra o valor real, sem converter por chute.
  return numero(pega(perfil, ['tax_rate', 'rate', 'aliquota',
    'percentage', 'percent', 'icms_rate', 'total_rate']));
}
function perfilIdProduto(p) {
  const direto = pega(p, ['tax_profile_id', 'tax_id',
    'perfil_imposto_id', 'imposto_perfil_id']);
  if (direto != null) return direto;
  const obj = p && p.tax_profile;
  return obj && typeof obj === 'object' ? obj.id : null;
}
function produtosPorPerfil(produtos, perfis, categorias) {
  const mapaCat = categoriasPorId(categorias);
  const contagem = {};
  const semPerfil = [];
  const idsValidos = new Set((perfis || []).map((x) => String(x.id)));
  for (const p of produtos || []) {
    const id = perfilIdProduto(p);
    if (id == null || !idsValidos.has(String(id))) {
      semPerfil.push({ id: p.id,
        nome: texto(pega(p, ['name', 'nome', 'title'])),
        departamento: departamentoProduto(p, mapaCat) });
    } else {
      contagem[String(id)] = (contagem[String(id)] || 0) + 1;
    }
  }
  return { produtos_por_perfil: (perfis || []).map((perfil) => ({
      perfil_id: perfil.id,
      perfil: texto(pega(perfil, ['name', 'nome', 'title'])) ||
        'Perfil ' + perfil.id,
      aliquota: aliquotaPerfil(perfil),
      produtos: contagem[String(perfil.id)] || 0 }))
      .sort((a, b) => b.produtos - a.produtos ||
        a.perfil.localeCompare(b.perfil, 'pt-BR')),
    sem_perfil: semPerfil.length,
    produtos_sem_perfil: semPerfil };
}

// ---------- lembretes ----------

const STATUS_FECHADO = ['done', 'completed', 'complete', 'concluida',
  'concluido', 'finalizada', 'finalizado', 'closed', 'cancelled',
  'canceled', 'cancelada', 'cancelado', 'pago', 'paga', 'paid',
  'settled', 'quitado', 'quitada', 'received', 'recebido', 'recebida'];
function registroFechado(linha) {
  const status = semAcento(pega(linha, ['status', 'estado', 'situacao']))
    .replace(/[\s-]+/g, '_');
  if (STATUS_FECHADO.includes(status)) return true;
  return pega(linha, ['completed_at', 'concluido_em', 'paid_at',
    'payment_date', 'received_at', 'settled_at']) != null;
}
function diaVencimento(linha) {
  return diaDe(pega(linha, ['due_date', 'due_at', 'vencimento',
    'data_vencimento', 'deadline', 'expected_date']));
}
// Tarefas CRM abertas: vencidas / hoje / próximos 7 dias.
function classificarTarefas(tarefas, hoje) {
  const fim = hoje || hojeSP();
  const limite = somarDias(fim, 7);
  const saida = { tarefas_vencidas: [], tarefas_hoje: [],
    tarefas_proximas: [] };
  const abertas = (tarefas || [])
    .filter((t) => !registroFechado(t))
    .map((t) => ({ bruto: t, dia: diaVencimento(t) }))
    .filter((x) => x.dia)
    .sort((a, b) => a.dia.localeCompare(b.dia));
  for (const { bruto, dia } of abertas) {
    const linha = Object.assign({}, bruto, { id: bruto.id,
      titulo: texto(pega(bruto, ['title', 'titulo', 'name', 'nome',
        'subject', 'description', 'descricao'])),
      due_date: dia,
      status: texto(pega(bruto, ['status', 'estado', 'situacao'])) });
    if (dia < fim) saida.tarefas_vencidas.push(linha);
    else if (dia === fim) saida.tarefas_hoje.push(linha);
    else if (dia <= limite) saida.tarefas_proximas.push(linha);
  }
  return saida;
}
// Pedidos abertos há mais de 7 dias (nem entregue, nem cancelado).
function pedidosAbertosAntigos(pedidos, hoje, diasMinimos) {
  const fim = hoje || hojeSP();
  const minimo = diasMinimos == null ? 7 : diasMinimos;
  return (pedidos || [])
    .filter((p) => !pedidoCancelado(p) && !pedidoEntregue(p))
    .map((p) => ({ p, dia: diaPedido(p) }))
    .filter((x) => x.dia && diferencaDias(x.dia, fim) > minimo)
    .sort((a, b) => a.dia.localeCompare(b.dia))
    .map(({ p, dia }) => ({ id: p.id, estado: estadoPedido(p),
      criado_em: dia, dias_aberto: diferencaDias(dia, fim),
      valor: valorPedido(p),
      cliente: texto(pega(p, ['customer_name', 'cliente_nome',
        'nome_cliente', 'recipient'])) || null }));
}
// Estoque baixo: stock <= replenish_min_stock OU <= 5 (o maior dos
// dois limites manda; sem mínimo gravado, vale 5). Só produto ativo
// (ou sem estado): rascunho/inativo não vira lembrete.
function estoqueBaixo(produtos, categorias) {
  const mapaCat = categoriasPorId(categorias);
  return (produtos || [])
    .filter((p) => produtoAtivo(p))
    .map((p) => {
      const estoque = estoqueProduto(p);
      const minimo = numero(pega(p, ['replenish_min_stock', 'min_stock',
        'minimum_stock', 'estoque_minimo', 'reorder_point',
        'min_quantity']));
      return { p, estoque, minimo,
        limite: Math.max(minimo == null ? 5 : minimo, 5) };
    })
    .filter((x) => x.estoque != null && x.estoque <= x.limite)
    .sort((a, b) => a.estoque - b.estoque)
    .map(({ p, estoque, minimo, limite }) => ({ id: p.id,
      nome: texto(pega(p, ['name', 'nome', 'title'])),
      departamento: departamentoProduto(p, mapaCat),
      estoque, estoque_minimo: minimo, limite,
      preco: arredondar(precoProduto(p)),
      status: texto(pega(p, ['status', 'estado', 'situacao'])) || null }));
}
// Contas a pagar/receber abertas vencendo nos próximos 7 dias —
// vencida aberta entra também, marcada (lembrete não esconde atraso).
function contasVencendo(payables, receivables, hoje) {
  const fim = hoje || hojeSP();
  const limite = somarDias(fim, 7);
  const montar = (linhas, tipo) => (linhas || [])
    .filter((l) => !registroFechado(l))
    .map((l) => ({ l, dia: diaVencimento(l) }))
    .filter((x) => x.dia && x.dia <= limite)
    .map(({ l, dia }) => ({ tipo, id: l.id,
      descricao: texto(pega(l, ['description', 'descricao', 'name',
        'nome', 'title', 'supplier_name', 'customer_name'])),
      valor: arredondar(numero(pega(l, ['amount', 'valor', 'total',
        'value', 'balance', 'open_amount']))),
      due_date: dia,
      status: texto(pega(l, ['status', 'estado', 'situacao'])) || null,
      vencida: dia < fim,
      dias_para_vencer: diferencaDias(fim, dia) }));
  return [...montar(payables, 'pagar'), ...montar(receivables, 'receber')]
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
}

// ---------- prospecção ----------

function resumoConcorrentes(concorrentes, produtosConcorrentes, historico) {
  const nomes = {};
  for (const c of concorrentes || [])
    if (c && c.id != null)
      nomes[String(c.id)] = texto(pega(c, ['name', 'nome', 'company',
        'empresa', 'title'])) || 'Concorrente ' + c.id;
  const mapa = {};
  const garantir = (id) => {
    const chave = id == null ? '(sem concorrente)' : String(id);
    mapa[chave] = mapa[chave] || { concorrente_id: id == null ? null : id,
      concorrente: nomes[chave] || (id == null ? '(sem concorrente)'
        : 'Concorrente ' + id),
      produtos: 0, precos: 0, _somaPrecos: 0, _qtdPrecos: 0,
      preco_minimo: null, preco_maximo: null, ultimo_preco_em: null };
    return mapa[chave];
  };
  for (const c of concorrentes || []) garantir(c.id);
  const registrarPreco = (linha, id) => {
    const preco = numero(pega(linha, ['price', 'preco', 'new_price',
      'current_price', 'valor']));
    if (preco == null) return;
    const x = garantir(id);
    x.precos++; x._somaPrecos += preco; x._qtdPrecos++;
    x.preco_minimo = x.preco_minimo == null ? preco
      : Math.min(x.preco_minimo, preco);
    x.preco_maximo = x.preco_maximo == null ? preco
      : Math.max(x.preco_maximo, preco);
    const dia = diaDe(pega(linha, ['created_at', 'criado_em', 'date',
      'data', 'collected_at', 'checked_at']));
    if (dia && (!x.ultimo_preco_em || dia > x.ultimo_preco_em))
      x.ultimo_preco_em = dia;
  };
  for (const p of produtosConcorrentes || []) {
    garantir(pega(p, ['competitor_id', 'concorrente_id'])).produtos++;
    registrarPreco(p, pega(p, ['competitor_id', 'concorrente_id']));
  }
  for (const h of historico || [])
    registrarPreco(h, pega(h, ['competitor_id', 'concorrente_id']));
  return { concorrentes: (concorrentes || []).length,
    produtos_concorrentes: (produtosConcorrentes || []).length,
    precos_registrados: (historico || []).length,
    por_concorrente: Object.values(mapa).map((x) => ({
      concorrente_id: x.concorrente_id, concorrente: x.concorrente,
      produtos: x.produtos, precos: x.precos,
      preco_medio: x._qtdPrecos
        ? arredondar(x._somaPrecos / x._qtdPrecos) : null,
      preco_minimo: arredondar(x.preco_minimo),
      preco_maximo: arredondar(x.preco_maximo),
      ultimo_preco_em: x.ultimo_preco_em }))
      .sort((a, b) => b.produtos - a.produtos ||
        a.concorrente.localeCompare(b.concorrente, 'pt-BR')) };
}

// ---------- módulo com rotas /api/dinka02/telas/* ----------

function criarTelasMotos(deps) {
  const sql = deps && (deps.sql || deps.sqlNeon);
  if (!sql) throw new Error('criarTelasMotos precisa de { sql }');
  const json = (status, corpo) => new Response(JSON.stringify(corpo), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
      'Access-Control-Allow-Methods': 'GET, OPTIONS' } });
  const erro = (s, m) => Object.assign(new Error(m), { status: s });
  // Igual gestao-lojas.cjs (passe de desenvolvimento já traduzido
  // em servidor.cjs vira token Admin por dentro).
  function exigirAdmin(req, env) {
    if (!env.ADMIN_TOKEN) throw erro(503, 'ADMIN_TOKEN não configurado; telas desligadas');
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cab || cab !== env.ADMIN_TOKEN)
      throw erro(401, 'Telas exigem Admin: em desenvolvimento a tela abre sozinha com acesso direto; em produção, cole o token do Admin (letra A).');
  }
  // Lê uma tabela do espelho. Espelho ainda não criado (nunca
  // sincronizou) = lista vazia; qualquer outro erro sobe.
  async function lerTabela(env, tabela) {
    let rows;
    try {
      rows = await sql(env,
        'select origem_id, dados from espelho_motos where tabela = $1 ' +
        'order by origem_id', [tabela]);
    } catch (e) {
      if (/espelho_motos/i.test(e.message || '') &&
          /(does not exist|não existe|nao existe)/i.test(e.message || ''))
        return [];
      throw e;
    }
    return (rows || []).map((r) => {
      let dados = r && r.dados;
      if (typeof dados === 'string') {
        try { dados = JSON.parse(dados); } catch { dados = {}; }
      }
      dados = dados && typeof dados === 'object' ? dados : {};
      return dados.id == null && r.origem_id != null
        ? Object.assign({ id: r.origem_id }, dados) : dados;
    });
  }
  const lerTabelas = async (env, tabelas) => {
    const listas = await Promise.all(tabelas.map((t) => lerTabela(env, t)));
    return Object.fromEntries(tabelas.map((t, i) => [t, listas[i]]));
  };

  async function graficos(env, url) {
    const bruto = parseInt(url.searchParams.get('dias') || '30', 10);
    const dias = Number.isFinite(bruto)
      ? Math.min(366, Math.max(1, bruto)) : 30;
    const t = await lerTabelas(env,
      ['order_headers', 'product_items', 'product_categories']);
    return { ok: true, dias,
      vendas_por_dia: seriePorDia(t.order_headers, dias),
      pedidos_por_estado: pedidosPorEstado(t.order_headers),
      produtos_por_departamento:
        produtosPorDepartamento(t.product_items, t.product_categories),
      estoque_por_departamento:
        estoquePorDepartamento(t.product_items, t.product_categories),
      top_categorias: topCategorias(t.product_items, t.product_categories) };
  }
  async function custos(env) {
    const t = await lerTabelas(env, ['product_items', 'product_categories',
      'cost_closings', 'cost_revaluations', 'product_cost_movements']);
    const montado = montarCustos(t.product_items, t.product_categories,
      t.product_cost_movements);
    return { ok: true, produtos: montado.produtos, resumo: montado.resumo,
      fechamentos: ordenarRecentes(t.cost_closings),
      reavaliacoes: ordenarRecentes(t.cost_revaluations),
      movimentos_resumo: resumoMovimentos(t.product_cost_movements) };
  }
  async function impostos(env) {
    const t = await lerTabelas(env,
      ['tax_profiles', 'product_items', 'product_categories',
       'order_headers']);
    const porPerfil = produtosPorPerfil(t.product_items, t.tax_profiles,
      t.product_categories);
    const pedidosComImposto = t.order_headers
      .filter((p) => !pedidoCancelado(p) && impostoPedido(p) != null);
    return { ok: true, perfis: t.tax_profiles,
      produtos_por_perfil: porPerfil.produtos_por_perfil,
      sem_perfil: porPerfil.sem_perfil,
      produtos_sem_perfil: porPerfil.produtos_sem_perfil,
      imposto_pedidos_total: soma(pedidosComImposto.map(impostoPedido)),
      pedidos_com_imposto: pedidosComImposto.length };
  }
  async function lembretes(env) {
    const t = await lerTabelas(env, ['crm_tasks', 'order_headers',
      'product_items', 'product_categories', 'payables', 'receivables']);
    const hoje = hojeSP();
    const tarefas = classificarTarefas(t.crm_tasks, hoje);
    const pedidosAntigos = pedidosAbertosAntigos(t.order_headers, hoje);
    const baixo = estoqueBaixo(t.product_items, t.product_categories);
    const contas = contasVencendo(t.payables, t.receivables, hoje);
    return { ok: true, hoje,
      tarefas_vencidas: tarefas.tarefas_vencidas,
      tarefas_hoje: tarefas.tarefas_hoje,
      tarefas_proximas: tarefas.tarefas_proximas,
      pedidos_abertos_antigos: pedidosAntigos,
      estoque_baixo: baixo,
      contas_vencendo: contas,
      resumo: { tarefas_vencidas: tarefas.tarefas_vencidas.length,
        tarefas_hoje: tarefas.tarefas_hoje.length,
        tarefas_proximas: tarefas.tarefas_proximas.length,
        pedidos_abertos_antigos: pedidosAntigos.length,
        estoque_baixo: baixo.length,
        contas_vencendo: contas.length,
        contas_vencidas: contas.filter((c) => c.vencida).length } };
  }
  async function prospeccao(env) {
    const t = await lerTabelas(env, ['suppliers', 'supplier_listings',
      'competitors', 'competitor_products', 'competitor_price_history']);
    const fornecedores = [...t.suppliers].sort((a, b) =>
      texto(pega(a, ['name', 'nome', 'company', 'razao_social']))
        .localeCompare(texto(pega(b, ['name', 'nome', 'company',
          'razao_social'])), 'pt-BR'));
    return { ok: true, fornecedores,
      listagens: ordenarRecentes(t.supplier_listings),
      concorrentes: t.competitors,
      concorrentes_resumo: resumoConcorrentes(t.competitors,
        t.competitor_products, t.competitor_price_history),
      resumo: { fornecedores: fornecedores.length,
        listagens: t.supplier_listings.length,
        concorrentes: t.competitors.length } };
  }

  const ROTAS = { '/api/dinka02/telas/graficos': graficos,
    '/api/dinka02/telas/custos': custos,
    '/api/dinka02/telas/impostos': impostos,
    '/api/dinka02/telas/lembretes': lembretes,
    '/api/dinka02/telas/prospeccao': prospeccao };

  async function tratar(req, env) {
    const url = new URL(req.url);
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    const base = '/api/dinka02/telas';
    if (caminho !== base && !caminho.startsWith(base + '/')) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      exigirAdmin(req, env);
      const rota = ROTAS[caminho];
      if (!rota)
        return json(404, { erro: 'Rota de telas não encontrada: ' + caminho });
      if (req.method !== 'GET')
        return json(405, { erro: 'Telas são só leitura: use GET em ' + caminho });
      return json(200, await rota(env, url));
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }
  return { tratar };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { criarTelasMotos,
    numero, texto, pega, arredondar, diaDe, hojeSP, somarDias,
    diferencaDias, precoProduto, custoProduto, estoqueProduto,
    departamentoProduto, produtoAtivo, nomeCategoria, estadoPedido,
    pedidoCancelado, pedidoEntregue, valorPedido, impostoPedido,
    diaPedido, seriePorDia, pedidosPorEstado, produtosPorDepartamento,
    estoquePorDepartamento, topCategorias, calcularMargem,
    custosDeMovimentos, montarCustos, resumoMovimentos,
    ordenarRecentes, aliquotaPerfil, perfilIdProduto, produtosPorPerfil,
    registroFechado, diaVencimento, classificarTarefas,
    pedidosAbertosAntigos, estoqueBaixo, contasVencendo,
    resumoConcorrentes };
}
