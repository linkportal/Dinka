// Testes das telas Motos (gráficos/custos/impostos/lembretes/
// prospecção) — sem banco real: sql falso simulando espelho_motos,
// no padrão de teste-gestao-lojas.cjs. Datas relativas a hoje (SP)
// para o teste não envelhecer.
'use strict';
const assert = require('assert');
const telas = require('../api/telas-motos.cjs');
const { criarTelasMotos } = telas;

let passou = 0;
const ok = (nome, cond) => { assert(cond, nome); passou++; console.log('ok -', nome); };

const hoje = telas.hojeSP();
const dia = (n) => telas.somarDias(hoje, n);

// ---------- funções puras ----------
ok('calcularMargem preço/custo e casos sem margem',
  telas.calcularMargem(100, 60).margem_valor === 40 &&
  telas.calcularMargem(100, 60).margem_percentual === 40 &&
  telas.calcularMargem(100, null).margem_percentual === null &&
  telas.calcularMargem(0, 10).margem_percentual === null);
ok('valorPedido: total manda; sem total soma subtotal+frete+imposto-desconto',
  telas.valorPedido({ total: 150, subtotal_items: 999 }) === 150 &&
  telas.valorPedido({ subtotal_items: 100, shipping_total: 20,
    tax_total: 5, discount_total: 15 }) === 110 &&
  telas.valorPedido({ total: 0, subtotal: 50 }) === 50);
ok('diaDe: data pura fica, datetime UTC vira dia de São Paulo',
  telas.diaDe('2026-12-27') === '2026-12-27' &&
  telas.diaDe('2026-12-28T01:00:00Z') === '2026-12-27' &&
  telas.diaDe('lixo') === null);
ok('seriePorDia zera dias sem venda e ignora cancelado',
  (() => {
    const s = telas.seriePorDia([
      { created_at: dia(0), total: 10, status: 'paid' },
      { created_at: dia(0), total: 999, status: 'cancelled' },
      { created_at: dia(-9), total: 5, status: 'paid' }], 3, hoje);
    return s.length === 3 && s[0].pedidos === 0 && s[0].valor === 0 &&
      s[2].dia === hoje && s[2].pedidos === 1 && s[2].valor === 10;
  })());
ok('estoqueBaixo: limite é replenish ou 5 (o maior), inativo fora',
  (() => {
    const baixo = telas.estoqueBaixo([
      { id: 9, name: 'X', stock: 8, replenish_min_stock: 10, status: 'active' },
      { id: 10, name: 'Y', stock: 4, replenish_min_stock: 2, status: 'active' },
      { id: 11, name: 'Z', stock: 0, status: 'inactive' },
      { id: 12, name: 'W', stock: 6, status: 'active' }], []);
    return baixo.map((b) => b.id).join() === '10,9' &&
      baixo[0].limite === 5 && baixo[1].limite === 10;
  })());
ok('aliquotaPerfil lê aliases sem converter',
  telas.aliquotaPerfil({ tax_rate: 18 }) === 18 &&
  telas.aliquotaPerfil({ aliquota: '6,5' }) === 6.5 &&
  telas.aliquotaPerfil({}) === null);

// ---------- espelho falso ----------
const ESPELHO = {
  product_categories: [
    { id: 1, name: 'Acessórios', store_code: 'moto' },
    { id: 2, name: 'Capacetes', store_code: 'moto' },
    { id: 3, name: 'Bikes', store_code: 'bike' }],
  product_items: [
    { id: 1, name: 'Luva', price: 100, cost_price: 60, stock: 10,
      category_id: 1, store_code: 'moto', status: 'active',
      tax_profile_id: 1, replenish_min_stock: 3 },
    { id: 2, name: 'Capacete', price: 200, discount_enabled: true,
      discount_price: 180, cost_price: 90, stock: 2, category_id: 2,
      store_code: 'moto', status: 'active', tax_profile_id: 1,
      replenish_min_stock: 5 },
    { id: 3, name: 'Bike', price: 1000, stock: 1, category_id: 3,
      store_code: 'bike', status: 'active' },
    { id: 4, name: 'Antigo', price: 50, cost_price: 25, stock: 0,
      status: 'inactive', tax_profile_id: 99 },
    { id: 5, name: 'Sem preço', price: null, cost_price: 10, stock: 4,
      category_id: 3, store_code: 'bike', status: 'active',
      tax_profile_id: 2 },
    { id: 6, name: 'Sem custo', price: 80, stock: 20, category_id: 1,
      store_code: 'moto', status: 'active', tax_profile_id: 2 }],
  order_headers: [
    { id: 1, created_at: dia(0), total: 150, tax_total: 10,
      status: 'paid', customer_name: 'Ana' },
    { id: 2, created_at: dia(-1), subtotal_items: 100,
      shipping_total: 20, tax_total: 5, discount_total: 15,
      status: 'shipped' },
    { id: 3, created_at: dia(-2), total: 999, tax_total: 50,
      status: 'cancelled' },
    { id: 4, created_at: dia(-10), total: 80, tax_total: 8,
      status: 'pending', customer_name: 'Beto' },
    { id: 5, created_at: dia(0), total: 0, subtotal: 50, status: 'new' }],
  cost_closings: [
    { id: 1, closed_at: dia(-30), total: 1000 },
    { id: 2, closed_at: dia(-1), total: 2000 }],
  cost_revaluations: [{ id: 1, created_at: dia(-3), reason: 'ajuste' }],
  product_cost_movements: [
    { id: 1, product_id: 3, unit_cost: 650, quantity: 1, type: 'entrada',
      created_at: dia(-10) },
    { id: 2, product_id: 3, unit_cost: 700, quantity: 2, type: 'entrada',
      created_at: dia(-2) },
    { id: 3, product_id: 1, unit_cost: 55, quantity: -1, type: 'ajuste' }],
  tax_profiles: [
    { id: 1, name: 'ICMS', tax_rate: 18 },
    { id: 2, name: 'Simples', aliquota: 6 },
    { id: 3, name: 'Sem uso', rate: 0 }],
  crm_tasks: [
    { id: 1, title: 'Ligar', due_date: dia(-2), status: 'pending' },
    { id: 2, title: 'Hoje', due_date: dia(0), status: 'open' },
    { id: 3, title: 'Logo', due_date: dia(3), status: 'open' },
    { id: 4, title: 'Limite', due_date: dia(7), status: 'open' },
    { id: 5, title: 'Longe', due_date: dia(20), status: 'open' },
    { id: 6, title: 'Feita', due_date: dia(-1), status: 'completed' },
    { id: 7, title: 'Sem data', status: 'open' }],
  payables: [
    { id: 1, description: 'Fornecedor', amount: 300, due_date: dia(2),
      status: 'open' },
    { id: 2, description: 'Atrasada', amount: 100, due_date: dia(-1),
      status: 'pending' },
    { id: 3, description: 'Paga', amount: 50, due_date: dia(1),
      status: 'paid' }],
  receivables: [
    { id: 1, description: 'Cliente', amount: 500, due_date: dia(7),
      status: 'open' },
    { id: 2, description: 'Longe', amount: 900, due_date: dia(8),
      status: 'open' }],
  suppliers: [{ id: 2, name: 'Beta' }, { id: 1, name: 'Alfa' }],
  supplier_listings: [
    { id: 1, supplier_id: 1, title: 'Item velho', created_at: dia(-5) },
    { id: 2, supplier_id: 2, title: 'Item novo', created_at: dia(-1) }],
  competitors: [{ id: 1, name: 'Concorrente A' },
    { id: 2, name: 'Concorrente B' }],
  competitor_products: [
    { id: 1, competitor_id: 1, price: 110 },
    { id: 2, competitor_id: 1, price: 90 },
    { id: 3, competitor_id: 2, price: 50 }],
  competitor_price_history: [
    { id: 1, competitor_id: 1, price: 100, created_at: dia(-3) },
    { id: 2, competitor_id: 1, price: 120, created_at: dia(-1) }],
};
const consultas = [];
const sqlFalso = async (env, q, params) => {
  consultas.push({ q, params });
  assert(q.includes('from espelho_motos'),
    'telas só leem o espelho: ' + q);
  return (ESPELHO[params[0]] || []).map((dados) =>
    ({ origem_id: String(dados.id), dados }));
};
const api = criarTelasMotos({ sql: sqlFalso });
const env = { ADMIN_TOKEN: 'adm' };
const req = (metodo, caminho, token) => new Request(
  'http://localhost' + caminho, { method: metodo,
    headers: token === false ? {} : { 'X-Admin-Token': 'adm' } });

(async () => {
  // Acesso igual gestao-lojas.
  let r = await api.tratar(req('GET', '/api/dinka02/telas/custos', false), env);
  ok('sem token 401', r.status === 401);
  r = await api.tratar(req('GET', '/api/dinka02/telas/custos'), {});
  ok('sem ADMIN_TOKEN 503', r.status === 503);
  r = await api.tratar(req('GET', '/api/dinka02/outra'), env);
  ok('fora da base devolve null', r === null);
  r = await api.tratar(req('GET', '/api/dinka02/telas/inexistente'), env);
  ok('rota desconhecida 404', r.status === 404);
  r = await api.tratar(req('POST', '/api/dinka02/telas/custos'), env);
  ok('POST 405 (só leitura)', r.status === 405);

  // Gráficos.
  r = await api.tratar(req('GET', '/api/dinka02/telas/graficos?dias=3'), env);
  const g = await r.json();
  ok('gráficos: série zerada, cancelado fora, valor composto',
    r.status === 200 && g.dias === 3 && g.vendas_por_dia.length === 3 &&
    g.vendas_por_dia[0].pedidos === 0 && g.vendas_por_dia[0].valor === 0 &&
    g.vendas_por_dia[1].pedidos === 1 && g.vendas_por_dia[1].valor === 110 &&
    g.vendas_por_dia[2].dia === hoje &&
    g.vendas_por_dia[2].pedidos === 2 && g.vendas_por_dia[2].valor === 200);
  ok('gráficos: pedidos por estado inclui cancelado',
    g.pedidos_por_estado.length === 5 &&
    g.pedidos_por_estado.every((e) => e.total === 1) &&
    g.pedidos_por_estado.some((e) => e.estado === 'cancelled'));
  ok('gráficos: produtos/estoque por departamento e top categorias',
    (() => {
      const dep = Object.fromEntries(g.produtos_por_departamento
        .map((d) => [d.departamento, d]));
      const est = Object.fromEntries(g.estoque_por_departamento
        .map((d) => [d.departamento, d]));
      return dep.moto.total === 3 && dep.moto.ativos === 3 &&
        dep.bike.total === 2 && dep['(sem departamento)'].ativos === 0 &&
        est.moto.unidades === 32 && est.moto.valor === 2960 &&
        est.bike.unidades === 5 && est.bike.valor === 1000 &&
        g.top_categorias[0].categoria === 'Acessórios' &&
        g.top_categorias[0].total === 2 &&
        g.top_categorias[1].categoria === 'Bikes';
    })());
  r = await api.tratar(req('GET', '/api/dinka02/telas/graficos?dias=abc'), env);
  ok('dias inválido volta 30', (await r.json()).dias === 30);
  r = await api.tratar(req('GET', '/api/dinka02/telas/graficos?dias=9999'), env);
  ok('dias limitado a 366', (await r.json()).dias === 366);

  // Custos.
  r = await api.tratar(req('GET', '/api/dinka02/telas/custos'), env);
  const c = await r.json();
  ok('custos: margem, desconto no preço e custo de reserva do movimento',
    (() => {
      const porId = Object.fromEntries(c.produtos.map((p) => [p.id, p]));
      return porId[1].margem_percentual === 40 &&
        porId[1].custo === 60 && // movimento não sobrescreve custo próprio
        porId[2].preco === 180 && porId[2].margem_percentual === 50 &&
        porId[3].custo === 700 && porId[3].margem_valor === 300 &&
        porId[6].custo === null && porId[6].margem_percentual === null &&
        porId[5].valor_estoque_preco === null &&
        porId[5].valor_estoque_custo === 40 &&
        c.produtos.map((p) => p.id).join() === '3,1,4,2,6,5';
    })());
  ok('custos: resumo, fechamentos recentes e movimentos',
    c.resumo.total_produtos === 6 && c.resumo.com_custo === 5 &&
    c.resumo.sem_custo === 1 && c.resumo.margem_media_percentual === 42.5 &&
    c.resumo.valor_estoque_custo === 1520 &&
    c.resumo.valor_estoque_preco === 3960 &&
    c.fechamentos.map((f) => f.id).join() === '2,1' &&
    c.reavaliacoes.length === 1 &&
    c.movimentos_resumo.total === 3 &&
    c.movimentos_resumo.ultimo_em === dia(-2) &&
    c.movimentos_resumo.por_tipo[0].tipo === 'entrada' &&
    c.movimentos_resumo.por_tipo[0].valor === 2050);

  // Impostos.
  r = await api.tratar(req('GET', '/api/dinka02/telas/impostos'), env);
  const i = await r.json();
  ok('impostos: perfis, produtos por perfil, sem perfil e total pedidos',
    i.perfis.length === 3 &&
    i.produtos_por_perfil[0].perfil === 'ICMS' &&
    i.produtos_por_perfil[0].aliquota === 18 &&
    i.produtos_por_perfil[0].produtos === 2 &&
    i.produtos_por_perfil[2].produtos === 0 &&
    i.sem_perfil === 2 && // sem tax_profile_id + perfil 99 inexistente
    i.imposto_pedidos_total === 23 && i.pedidos_com_imposto === 3);

  // Lembretes.
  r = await api.tratar(req('GET', '/api/dinka02/telas/lembretes'), env);
  const l = await r.json();
  ok('lembretes: tarefas vencidas/hoje/próximas (feita e longe fora)',
    l.tarefas_vencidas.map((t) => t.id).join() === '1' &&
    l.tarefas_vencidas[0].titulo === 'Ligar' &&
    l.tarefas_hoje.map((t) => t.id).join() === '2' &&
    l.tarefas_proximas.map((t) => t.id).join() === '3,4');
  ok('lembretes: pedido aberto antigo, estoque baixo e contas',
    l.pedidos_abertos_antigos.length === 1 &&
    l.pedidos_abertos_antigos[0].id === 4 &&
    l.pedidos_abertos_antigos[0].dias_aberto === 10 &&
    l.pedidos_abertos_antigos[0].valor === 80 &&
    l.estoque_baixo.map((p) => p.id).join() === '3,2,5' &&
    l.contas_vencendo.map((x) => x.tipo + x.id).join() ===
      'pagar2,pagar1,receber1' &&
    l.contas_vencendo[0].vencida === true &&
    l.resumo.contas_vencidas === 1 && l.resumo.estoque_baixo === 3);

  // Prospecção.
  r = await api.tratar(req('GET', '/api/dinka02/telas/prospeccao'), env);
  const p = await r.json();
  ok('prospecção: fornecedores, listagens e resumo de concorrentes',
    p.fornecedores.map((f) => f.name).join() === 'Alfa,Beta' &&
    p.listagens.map((x) => x.id).join() === '2,1' &&
    p.concorrentes_resumo.concorrentes === 2 &&
    p.concorrentes_resumo.produtos_concorrentes === 3 &&
    p.concorrentes_resumo.precos_registrados === 2 &&
    p.concorrentes_resumo.por_concorrente[0].concorrente ===
      'Concorrente A' &&
    p.concorrentes_resumo.por_concorrente[0].preco_medio === 105 &&
    p.concorrentes_resumo.por_concorrente[0].preco_minimo === 90 &&
    p.concorrentes_resumo.por_concorrente[0].preco_maximo === 120 &&
    p.concorrentes_resumo.por_concorrente[0].ultimo_preco_em === dia(-1));

  // Espelho ainda não criado: zeros, não erro. Outro erro sobe 500.
  const apiSemEspelho = criarTelasMotos({ sql: async () => {
    throw new Error('relation "espelho_motos" does not exist'); } });
  r = await apiSemEspelho.tratar(
    req('GET', '/api/dinka02/telas/graficos?dias=2'), env);
  const vazio = await r.json();
  ok('espelho inexistente volta série zerada',
    r.status === 200 && vazio.vendas_por_dia.length === 2 &&
    vazio.vendas_por_dia.every((d) => d.pedidos === 0 && d.valor === 0) &&
    vazio.top_categorias.length === 0);
  const apiErro = criarTelasMotos({ sql: async () => {
    throw new Error('conexão caiu'); } });
  r = await apiErro.tratar(req('GET', '/api/dinka02/telas/custos'), env);
  ok('erro de banco vira 500 nomeado',
    r.status === 500 && (await r.json()).erro === 'conexão caiu');

  ok('nenhuma consulta escreveu (só select no espelho)',
    consultas.every((x) => x.q.trim().startsWith('select')));
  console.log(passou + ' testes telas-motos verdes');
})().catch((e) => { console.error(e); process.exit(1); });
