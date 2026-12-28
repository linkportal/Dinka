// Dinka02 — Gestão das lojas (absorção do Admin do Motos03).
// O Dinka02 passa a gerenciar produtos/categorias/variações/SKU/
// imagens/preços/estoque/descrições/canais/pedidos/clientes/compras/
// financeiro escrevendo NA ORIGEM (Neon motos, via Worker motos03
// pelo service binding API_MOTOS03 + secret MOTOS_ADMIN_TOKEN) e
// mantém um espelho completo das tabelas no Neon dinka02
// (espelho_motos) para listar/buscar rápido e conferir contagens.
// A vitrine e-motos.net.br continua vendendo; só a gestão muda.
// Credencial nunca entra no espelho nem volta para a tela.
'use strict';

const URL_MOTOS03 = 'https://motos03.linkportal.workers.dev';
// Todas as tabelas de dados do Neon motos (menos configurar).
const TABELAS_MOTOS = ('carts channel_sites competitor_price_history ' +
  'competitor_products competitors contacts cost_closings ' +
  'cost_revaluations crm_deals crm_interactions crm_pipeline_stages ' +
  'crm_tasks finance_accounts finance_transactions import_trackings ' +
  'marketing_posts order_headers order_items payable_installments ' +
  'payables payment_conditions product_categories product_channel_links ' +
  'product_cost_movements product_items product_skus product_suppliers ' +
  'product_variants product_custom_fields product_custom_values ' +
  'purchase_order_items purchase_orders receivable_installments ' +
  'receivables referrals settings stock_valuation_layers ' +
  'supplier_listings suppliers tax_profiles sync_history ' +
  'sales_channels users promotions blog_posts videos coupons ' +
  'cart_recovery fulfillment_processed import_orders import_order_items ' +
  'channel_site_code_versions').split(' ');
const PARTES = 5; // subrequests do Worker: 1 export + ~11 inserts/parte
const CHAVE_SENSIVEL = /(credential|api_?key|secret|token|password|senha|private)/i;

const SQL_ESPELHO = `
create table if not exists espelho_motos (
  tabela text not null,
  origem_id text not null,
  dados jsonb not null default '{}'::jsonb,
  sincronizado_em timestamptz default now(),
  primary key (tabela, origem_id)
);
drop index if exists espelho_motos_busca_idx;`;

function limparSensivel(valor) {
  if (Array.isArray(valor)) return valor.map(limparSensivel);
  if (valor && typeof valor === 'object') {
    const saida = {};
    for (const [k, v] of Object.entries(valor)) {
      if (CHAVE_SENSIVEL.test(k)) continue;
      saida[k] = limparSensivel(v);
    }
    return saida;
  }
  return valor;
}
function origemId(linha, indice) {
  if (linha && linha.id != null) return String(linha.id);
  if (linha && linha.key != null) return 'key:' + linha.key;
  return 'linha:' + indice;
}

function criarGestaoLojas(deps) {
  const sql = deps && (deps.sql || deps.sqlNeon);
  if (!sql) throw new Error('criarGestaoLojas precisa de { sql }');
  const json = (status, corpo) => new Response(JSON.stringify(corpo), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS' } });
  const erro = (s, m) => Object.assign(new Error(m), { status: s });
  function exigirAdmin(req, env) {
    if (!env.ADMIN_TOKEN) throw erro(503, 'ADMIN_TOKEN não configurado; gestão desligada');
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cab || cab !== env.ADMIN_TOKEN)
      throw erro(401, 'Gestão exige Admin: em desenvolvimento a tela abre sozinha com acesso direto; em produção, cole o token do Admin (letra A).');
  }
  async function chamarMotos(env, metodo, rota, corpo) {
    if (!env.MOTOS_ADMIN_TOKEN)
      throw erro(422, 'Falta o secret MOTOS_ADMIN_TOKEN no Worker dinka02 (token Admin da motos03, letra A da configurar do Neon motos).');
    const init = { method: metodo, headers: {
      'Content-Type': 'application/json',
      'X-Admin-Token': env.MOTOS_ADMIN_TOKEN,
      Authorization: 'Bearer ' + env.MOTOS_ADMIN_TOKEN },
      body: corpo === undefined ? undefined : JSON.stringify(corpo) };
    let r;
    if (env.API_MOTOS03 && typeof env.API_MOTOS03.fetch === 'function')
      r = await env.API_MOTOS03.fetch(URL_MOTOS03 + rota, init);
    else r = await fetch(URL_MOTOS03 + rota, init);
    const dados = await r.json().catch(() => ({}));
    if (!r.ok) throw erro(r.status === 401 ? 502 : r.status,
      'motos03 respondeu ' + r.status + ' em ' + rota + ': ' +
      (dados.erro || dados.error || 'sem detalhe'));
    return dados;
  }
  let espelhoPronto = false;
  async function garantirEspelho(env) {
    if (espelhoPronto) return;
    for (const ddl of SQL_ESPELHO.split(';').map((x) => x.trim()).filter(Boolean))
      await sql(env, ddl, []);
    espelhoPronto = true;
  }
  async function gravarEspelhoTabela(env, tabela, linhas) {
    const preparadas = (linhas || []).map((l, i) => ({
      origem_id: origemId(l, i), dados: limparSensivel(l) }));
    await sql(env,
      `insert into espelho_motos (tabela, origem_id, dados, sincronizado_em)
       select $1, x.origem_id, x.dados, now()
         from jsonb_to_recordset($2::jsonb) as x(origem_id text, dados jsonb)
       on conflict (tabela, origem_id) do update
         set dados = excluded.dados, sincronizado_em = now()`,
      [tabela, JSON.stringify(preparadas)]);
    // Some da origem = some do espelho (espelho fiel; origem é a verdade).
    await sql(env,
      `delete from espelho_motos where tabela = $1 and origem_id not in
         (select x.origem_id from jsonb_to_recordset($2::jsonb)
            as x(origem_id text, dados jsonb))`,
      [tabela, JSON.stringify(preparadas)]);
    return preparadas.length;
  }
  async function sincronizarParte(env, parte) {
    await garantirEspelho(env);
    const porParte = Math.ceil(TABELAS_MOTOS.length / PARTES);
    const tabelas = TABELAS_MOTOS.slice((parte - 1) * porParte, parte * porParte);
    const exp = await chamarMotos(env, 'POST', '/api/invoke/admin-backup',
      { action: 'export' });
    const todas = (exp.payload && exp.payload.tables) || {};
    const contagens = {};
    for (const t of tabelas)
      contagens[t] = await gravarEspelhoTabela(env, t, todas[t] || []);
    await sql(env,
      'insert into sincronizacoes (fonte, estado, resumo) values ($1,$2,$3::jsonb)',
      ['gestao-motos-parte-' + parte, 'ok', JSON.stringify(contagens)])
      .catch(() => []);
    return { ok: true, parte, partes: PARTES, contagens,
      total_parte: Object.values(contagens).reduce((s, n) => s + n, 0) };
  }
  async function detalheProduto(env, id) {
    const q = async (tabela, filtro) => {
      const qs = Object.entries(filtro || {})
        .map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
      const r = await chamarMotos(env, 'GET',
        '/api/dados/' + tabela + (qs ? '?' + qs : ''));
      return Array.isArray(r) ? r : [];
    };
    const [itens, variantes, skus, valores, canais] = await Promise.all([
      q('product_items', { id }), q('product_variants', { product_id: id }),
      q('product_skus', { product_id: id }),
      q('product_custom_values', { product_id: id }),
      q('product_channel_links', { product_id: id })]);
    if (!itens.length) throw erro(404, 'Produto não encontrado na origem: ' + id);
    return { produto: limparSensivel(itens[0]), variantes, skus,
      valores_personalizados: valores, canais };
  }

  async function tratar(req, env) {
    const url = new URL(req.url);
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    const base = '/api/dinka02/gestao-lojas';
    if (!caminho.startsWith(base)) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      exigirAdmin(req, env);
      const corpo = req.method === 'GET' ? {}
        : await req.json().catch(() => ({}));

      if (caminho === base + '/resumo' && req.method === 'GET') {
        await garantirEspelho(env);
        const gravadas = await sql(env,
          `select tabela, count(*)::int as registros,
                  max(sincronizado_em) as sincronizado_em
             from espelho_motos group by tabela`, []);
        const porTabela = Object.fromEntries(
          gravadas.map((r) => [r.tabela, r]));
        const rows = TABELAS_MOTOS.map((t) => porTabela[t] ||
          { tabela: t, registros: 0, sincronizado_em: null });
        return json(200, { ok: true, tabelas: rows,
          total_tabelas: rows.length,
          total_registros: rows.reduce((s, r) => s + r.registros, 0),
          tabelas_esperadas: TABELAS_MOTOS.length, partes: PARTES });
      }
      if (caminho === base + '/sincronizar' && req.method === 'POST') {
        const parte = Math.min(PARTES, Math.max(1,
          parseInt(corpo.parte || url.searchParams.get('parte') || '1', 10)));
        return json(200, await sincronizarParte(env, parte));
      }
      const mTabela = caminho.match(
        /^\/api\/dinka02\/gestao-lojas\/tabela\/([a-z_][a-z0-9_]*)$/);
      if (mTabela && req.method === 'GET') {
        if (!TABELAS_MOTOS.includes(mTabela[1]))
          throw erro(404, 'Tabela desconhecida: ' + mTabela[1]);
        await garantirEspelho(env);
        const busca = (url.searchParams.get('busca') || '').toLowerCase();
        const limite = Math.min(2000, parseInt(
          url.searchParams.get('limite') || '500', 10) || 500);
        const rows = await sql(env,
          `select origem_id, dados from espelho_motos where tabela = $1
             and ($2 = '' or lower(dados::text) like '%' || $2 || '%')
            order by origem_id limit $3`,
          [mTabela[1], busca, limite]);
        return json(200, { ok: true, tabela: mTabela[1],
          registros: rows.map((r) => r.dados), total: rows.length });
      }
      const mProduto = caminho.match(
        /^\/api\/dinka02\/gestao-lojas\/produto\/(\d+)$/);
      if (mProduto && req.method === 'GET')
        return json(200, Object.assign({ ok: true },
          await detalheProduto(env, mProduto[1])));
      if (caminho === base + '/produto' && req.method === 'POST') {
        // Criar/editar escrevendo na origem. Sem variantes/skus no
        // corpo, relê os atuais e reenvia (nada é apagado por omissão).
        let { variants, skus, custom_values } = corpo;
        if (corpo.id && (variants === undefined || skus === undefined ||
            custom_values === undefined)) {
          const atual = await detalheProduto(env, corpo.id);
          if (variants === undefined) variants = atual.variantes;
          if (skus === undefined) skus = atual.skus;
          if (custom_values === undefined)
            custom_values = atual.valores_personalizados;
        }
        const r = await chamarMotos(env, 'POST',
          '/api/invoke/manage-products', {
            action: corpo.id ? 'update_product' : 'create_product',
            id: corpo.id || undefined,
            store_code: corpo.store_code ||
              (corpo.product && corpo.product.store_code) || 'moto',
            product: corpo.product || {}, variants: variants || [],
            skus: skus || [], custom_values: custom_values || [] });
        const id = r.id || corpo.id;
        const detalhe = await detalheProduto(env, id);
        await garantirEspelho(env);
        await gravarEspelhoTabela(env, 'product_items',
          (await chamarMotos(env, 'GET', '/api/dados/product_items')));
        return json(200, Object.assign({ ok: true, id }, detalhe));
      }
      if (mProduto && req.method === 'DELETE') {
        const atual = await detalheProduto(env, mProduto[1]);
        await chamarMotos(env, 'POST', '/api/invoke/manage-products', {
          action: 'delete_product', id: Number(mProduto[1]),
          store_code: atual.produto.store_code || 'moto' });
        await garantirEspelho(env);
        await sql(env,
          "delete from espelho_motos where tabela='product_items' and origem_id=$1",
          [mProduto[1]]);
        return json(200, { ok: true, excluido: Number(mProduto[1]) });
      }
      if (caminho === base + '/categoria' && req.method === 'POST') {
        const r = await chamarMotos(env, 'POST',
          '/api/invoke/manage-products', { action: 'save_category',
            id: corpo.id || undefined, name: corpo.name,
            sort_order: corpo.sort_order || 0,
            store_code: corpo.store_code || 'moto' });
        await garantirEspelho(env);
        await gravarEspelhoTabela(env, 'product_categories',
          await chamarMotos(env, 'GET', '/api/dados/product_categories'));
        return json(200, { ok: true, id: r.id });
      }
      const mCategoria = caminho.match(
        /^\/api\/dinka02\/gestao-lojas\/categoria\/(\d+)$/);
      if (mCategoria && req.method === 'DELETE') {
        await chamarMotos(env, 'POST', '/api/invoke/manage-products', {
          action: 'delete_category', id: Number(mCategoria[1]),
          store_code: url.searchParams.get('store_code') || 'moto' });
        await garantirEspelho(env);
        await sql(env,
          "delete from espelho_motos where tabela='product_categories' and origem_id=$1",
          [mCategoria[1]]);
        return json(200, { ok: true, excluida: Number(mCategoria[1]) });
      }
      // CRUD genérico na origem p/ pedidos/clientes/compras/financeiro/
      // canais/etc.: insert/update/delete via /api/dados da motos03,
      // depois relê a tabela e atualiza o espelho.
      const mRegistro = caminho.match(
        /^\/api\/dinka02\/gestao-lojas\/registro\/([a-z_][a-z0-9_]*)$/);
      if (mRegistro && req.method === 'POST') {
        const tabela = mRegistro[1];
        if (!TABELAS_MOTOS.includes(tabela) ||
            ['channel_sites', 'users'].includes(tabela))
          throw erro(403, 'Tabela ' + tabela +
            ' não se edita por aqui (credencial/usuário tem tela própria).');
        if (!['insert', 'update', 'delete'].includes(corpo.acao))
          throw erro(400, 'Ação inválida: use insert, update ou delete.');
        const dadosLimpos = limparSensivel(corpo.dados || {});
        // 9 tabelas fora da API genérica da motos03: escrevem pelo
        // import do admin-backup (upsert por id). Excluir nelas não
        // tem rota na origem — erro claro, nada fingido.
        const SEM_DADOS = ['blog_posts', 'videos', 'coupons', 'promotions',
          'cart_recovery', 'fulfillment_processed', 'import_orders',
          'import_order_items', 'channel_site_code_versions'];
        let r;
        if (SEM_DADOS.includes(tabela)) {
          if (corpo.acao === 'delete')
            throw erro(422, 'A tabela ' + tabela + ' não tem rota de ' +
              'exclusão na origem; edite o registro ou desative-o.');
          const linha = Object.assign({}, dadosLimpos,
            corpo.match && corpo.match.id ? { id: corpo.match.id } : {});
          if (!linha.id) {
            // Import é upsert por id e a tabela não gera id sozinha
            // nesse caminho: próximo id a partir do espelho.
            await garantirEspelho(env);
            const mx = await sql(env,
              `select coalesce(max(origem_id::bigint),0) as m
                 from espelho_motos where tabela = $1
                  and origem_id ~ '^[0-9]+$'`, [tabela]).catch(() => [{ m: 0 }]);
            linha.id = Number(mx[0].m || 0) + 1;
          }
          const agora = new Date().toISOString();
          if (!linha.created_at) linha.created_at = agora;
          linha.updated_at = agora;
          r = await chamarMotos(env, 'POST', '/api/invoke/admin-backup',
            { action: 'import', payload: { tables: { [tabela]: [linha] } } });
          const resImp = r && r.results && r.results[tabela];
          if (resImp && resImp.error)
            throw erro(502, 'A origem recusou gravar em ' + tabela + ': ' +
              resImp.error);
        } else {
          r = await chamarMotos(env, 'POST', '/api/dados/' + tabela,
            { acao: corpo.acao, dados: dadosLimpos, match: corpo.match });
        }
        await garantirEspelho(env);
        if (SEM_DADOS.includes(tabela)) {
          const exp = await chamarMotos(env, 'POST',
            '/api/invoke/admin-backup', { action: 'export' });
          await gravarEspelhoTabela(env, tabela,
            (exp.payload && exp.payload.tables[tabela]) || []);
        } else {
          await gravarEspelhoTabela(env, tabela,
            await chamarMotos(env, 'GET', '/api/dados/' + tabela));
        }
        return json(200, { ok: true, tabela, resultado: limparSensivel(r) });
      }
      return json(404, { erro: 'Rota de gestão não encontrada: ' + caminho });
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }
  return { tratar };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { criarGestaoLojas, TABELAS_MOTOS, PARTES,
    limparSensivel, origemId, SQL_ESPELHO };
}
