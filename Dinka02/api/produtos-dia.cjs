// Dinka02 v1.2.0 — uso diário (o que faltava vs Admin Motos03):
// dashboard com indicadores reais, produtos com busca/filtro/
// ordenação, edição em massa (preço/estoque/ativo/categoria),
// duplicar produto, importar/exportar CSV e alertas de estoque
// baixo. Tudo sobre o catálogo unificado `produtos` do Dinka02;
// produto sincronizado de loja: a próxima sincronização traz o
// valor da origem de volta (a tela avisa; para valer na vitrine,
// editar na Gestão das Lojas, que escreve na origem).
// Rotas Admin (acesso direto em desenvolvimento; produção exige
// token/senha, igual ao resto):
//   GET  /api/dinka02/dashboard
//   GET  /api/dinka02/produtos-dia?busca=&fonte=&categoria=&ativo=
//        &estoque=baixo|sem|com|sem-info&ordenar=&limite=&limite_baixo=
//   POST /api/dinka02/produtos-dia/massa {ids, acao, valor}
//   POST /api/dinka02/produtos-dia/:id/duplicar
//   POST /api/dinka02/produtos-dia/importar-csv {csv}
'use strict';

const LIMITE_BAIXO_PADRAO = 5;
const COLUNAS_CSV = ['id', 'nome', 'categoria', 'preco', 'comissao',
  'fonte', 'estoque', 'ativo', 'link_checkout', 'condicao'];

function numero(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
function estoqueDe(p) {
  const d = (p && p.dados) || {};
  return numero(p && p.estoque != null ? p.estoque
    : (d.stock != null ? d.stock : d.estoque));
}
function normalizarProduto(p, limiteBaixo) {
  const estoque = estoqueDe(p);
  const limite = limiteBaixo == null ? LIMITE_BAIXO_PADRAO : limiteBaixo;
  return Object.assign({}, p, {
    preco: numero(p.preco), comissao: numero(p.comissao), estoque,
    alerta_estoque: estoque == null ? 'sem_info'
      : estoque <= 0 ? 'sem_estoque'
      : estoque <= limite ? 'estoque_baixo' : null,
  });
}
// Busca/filtro/ordenação puros (testáveis sem banco; a rota usa os
// mesmos sobre as linhas lidas — catálogo é pequeno, ~centenas).
function filtrarProdutos(produtos, f) {
  f = f || {};
  const limite = numero(f.limite_baixo) == null
    ? LIMITE_BAIXO_PADRAO : numero(f.limite_baixo);
  const busca = String(f.busca || '').trim().toLowerCase();
  let lista = (produtos || []).map((p) => normalizarProduto(p, limite));
  if (busca) lista = lista.filter((p) =>
    [p.nome, p.categoria, p.fonte, p.condicao, p.id]
      .some((x) => String(x == null ? '' : x).toLowerCase().includes(busca)));
  if (f.fonte) lista = lista.filter((p) => p.fonte === f.fonte);
  if (f.categoria) lista = lista.filter((p) => p.categoria === f.categoria);
  if (f.ativo === 'sim' || f.ativo === 'true')
    lista = lista.filter((p) => p.ativo);
  if (f.ativo === 'nao' || f.ativo === 'false')
    lista = lista.filter((p) => !p.ativo);
  if (f.estoque === 'baixo')
    lista = lista.filter((p) => p.alerta_estoque === 'estoque_baixo');
  if (f.estoque === 'sem')
    lista = lista.filter((p) => p.alerta_estoque === 'sem_estoque');
  if (f.estoque === 'alerta')
    lista = lista.filter((p) =>
      ['estoque_baixo', 'sem_estoque'].includes(p.alerta_estoque));
  if (f.estoque === 'com')
    lista = lista.filter((p) => p.estoque != null && p.estoque > limite);
  if (f.estoque === 'sem-info')
    lista = lista.filter((p) => p.estoque == null);
  if (f.sem_preco) lista = lista.filter((p) => p.preco == null);
  const ord = {
    'nome': (a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'),
    'preco-asc': (a, b) => (a.preco == null ? 1e18 : a.preco) -
      (b.preco == null ? 1e18 : b.preco),
    'preco-desc': (a, b) => (b.preco == null ? -1 : b.preco) -
      (a.preco == null ? -1 : a.preco),
    'estoque-asc': (a, b) => (a.estoque == null ? 1e18 : a.estoque) -
      (b.estoque == null ? 1e18 : b.estoque),
    'estoque-desc': (a, b) => (b.estoque == null ? -1 : b.estoque) -
      (a.estoque == null ? -1 : a.estoque),
    'recentes': (a, b) => Number(b.id) - Number(a.id),
  }[f.ordenar || 'nome'];
  if (ord) lista.sort(ord);
  return lista;
}
function alertasDe(produtos, limiteBaixo) {
  const lista = (produtos || []).map((p) =>
    normalizarProduto(p, limiteBaixo));
  return {
    total: lista.length,
    ativos: lista.filter((p) => p.ativo).length,
    inativos: lista.filter((p) => !p.ativo).length,
    sem_preco: lista.filter((p) => p.ativo && p.preco == null).length,
    sem_categoria: lista.filter((p) => p.ativo && !p.categoria).length,
    sem_estoque: lista.filter((p) => p.alerta_estoque === 'sem_estoque').length,
    estoque_baixo: lista.filter((p) =>
      p.alerta_estoque === 'estoque_baixo').length,
    estoque_sem_info: lista.filter((p) => p.estoque == null).length,
    valor_estoque: Math.round(lista.reduce((s, p) =>
      s + (p.preco != null && p.estoque != null && p.estoque > 0
        ? p.preco * p.estoque : 0), 0) * 100) / 100,
  };
}
// CSV padrão Excel brasileiro (; e decimal com vírgula), aceita
// também vírgula como separador e campos entre aspas.
function analisarCsv(texto) {
  const linhasBrutas = String(texto || '').replace(/^\ufeff/, '')
    .split(/\r\n|\n|\r/).filter((l) => l.trim() !== '');
  if (!linhasBrutas.length) return { cabecalho: [], linhas: [] };
  const separador = linhasBrutas[0].includes(';') ? ';' : ',';
  const partir = (linha) => {
    const campos = []; let atual = ''; let aspas = false;
    for (let i = 0; i < linha.length; i++) {
      const c = linha[i];
      if (aspas) {
        if (c === '"' && linha[i + 1] === '"') { atual += '"'; i++; }
        else if (c === '"') aspas = false;
        else atual += c;
      } else if (c === '"') aspas = true;
      else if (c === separador) { campos.push(atual); atual = ''; }
      else atual += c;
    }
    campos.push(atual);
    return campos.map((x) => x.trim());
  };
  const cabecalho = partir(linhasBrutas[0]).map((h) =>
    h.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, '_'));
  const linhas = linhasBrutas.slice(1).map((l, i) => {
    const campos = partir(l);
    const obj = { _linha: i + 2 };
    cabecalho.forEach((h, j) => { obj[h] = campos[j] == null ? '' : campos[j]; });
    return obj;
  });
  return { cabecalho, linhas };
}
function gerarCsv(produtos) {
  const escapar = (v) => {
    const s = v == null ? '' : String(v);
    return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const decimal = (v) => v == null ? '' :
    String(Math.round(Number(v) * 100) / 100).replace('.', ',');
  const linhas = [COLUNAS_CSV.join(';')];
  for (const p0 of produtos || []) {
    const p = normalizarProduto(p0);
    linhas.push([p.id, p.nome, p.categoria || '', decimal(p.preco),
      decimal(p.comissao), p.fonte || '',
      p.estoque == null ? '' : p.estoque,
      p.ativo ? 'sim' : 'nao', p.link_checkout || '', p.condicao || '']
      .map(escapar).join(';'));
  }
  return linhas.join('\r\n') + '\r\n';
}
function linhaCsvParaProduto(l) {
  const nome = String(l.nome || l.name || l.titulo || '').trim();
  if (!nome) return { erro: 'linha ' + l._linha + ': sem nome' };
  const ativoTxt = String(l.ativo == null ? '' : l.ativo).toLowerCase();
  return { produto: {
    id: numero(l.id) ? Math.trunc(numero(l.id)) : null,
    nome,
    categoria: String(l.categoria || '').trim(),
    preco: numero(l.preco),
    comissao: numero(l.comissao),
    fonte: String(l.fonte || 'manual').trim() || 'manual',
    estoque: numero(l.estoque != null && l.estoque !== ''
      ? l.estoque : l.stock),
    ativo: ativoTxt === '' ? true
      : !['nao', 'não', 'false', '0', 'inativo'].includes(ativoTxt),
    link_checkout: String(l.link_checkout || l.link || '').trim(),
    condicao: String(l.condicao || '').trim(),
  } };
}

function criarProdutosDia(deps) {
  const sql = deps && (deps.sql || deps.sqlNeon);
  if (!sql) throw new Error('criarProdutosDia precisa de { sql }');
  const json = (status, corpo) => new Response(JSON.stringify(corpo), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' } });
  const erro = (s, m) => Object.assign(new Error(m), { status: s });
  function exigirAdmin(req, env) {
    if (!env.ADMIN_TOKEN) throw erro(503, 'ADMIN_TOKEN não configurado; uso diário desligado');
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cab || cab !== env.ADMIN_TOKEN)
      throw erro(401, 'Exige Admin: em desenvolvimento a tela abre sozinha com acesso direto; em produção, entre com senha/token.');
  }
  async function auditar(env, acao, detalhe) {
    await sql(env, 'insert into auditoria (acao, detalhe) values ($1,$2)',
      [acao, detalhe || '']).catch(() => []);
  }
  const lerProdutos = (env) => sql(env,
    `select id, nome, loja_id, categoria, preco, preco_original,
            comissao, link_checkout, condicao, fonte, origem_id,
            ativo, dados, criado_em, atualizado_em
       from produtos order by id limit 5000`, []);

  async function dashboard(env, q) {
    const limite = numero(q.get('limite_baixo')) == null
      ? LIMITE_BAIXO_PADRAO : numero(q.get('limite_baixo'));
    // Cada bloco falha sozinho (tabela ainda não criada não derruba
    // o dashboard inteiro): bloco ausente volta null, nunca inventado.
    const seguro = async (consulta, params) => {
      try { return await sql(env, consulta, params || []); }
      catch { return null; }
    };
    const [produtos, pedidos, contas, financeiro, pubs, inbox,
      canais, lojas] = await Promise.all([
      lerProdutos(env).catch(() => []),
      seguro(`select count(*)::int as total,
          count(*) filter (where estado not in
            ('entregue','cancelado'))::int as abertos,
          count(*) filter (where criado_em >= now() -
            interval '7 days' and estado <> 'cancelado')::int as semana,
          coalesce(sum(valor) filter (where criado_em >= now() -
            interval '7 days' and estado <> 'cancelado'),0) as valor_semana,
          coalesce(sum(valor) filter (where criado_em >= now() -
            interval '30 days' and estado <> 'cancelado'),0) as valor_30d,
          coalesce(sum(comissao) filter (where criado_em >= now() -
            interval '30 days' and estado <> 'cancelado'),0) as comissao_30d
        from pedidos`),
      seguro(`select
          coalesce(sum(valor) filter (where tipo='receber' and
            estado='aberta'),0) as a_receber,
          coalesce(sum(valor) filter (where tipo='pagar' and
            estado='aberta'),0) as a_pagar,
          count(*) filter (where estado='aberta' and
            vencimento < current_date)::int as vencidas
        from contas`),
      seguro(`select
          coalesce(sum(valor) filter (where tipo='receita' and
            situacao='pago' and data >= date_trunc('month',
            current_date)),0) as receitas_mes,
          coalesce(sum(valor) filter (where tipo='despesa' and
            situacao='pago' and data >= date_trunc('month',
            current_date)),0) as despesas_mes
        from financeiro_transacoes`),
      seguro(`select
          count(*) filter (where estado='aguardando_aprovacao')::int
            as aguardando,
          count(*) filter (where estado='rascunho')::int as rascunhos
        from publicacoes`),
      seguro(`select
          (select count(*)::int from inbox_conversas
            where estado in ('aberta','aguardando')) as conversas_abertas,
          (select coalesce(sum(nao_lidas),0)::int from inbox_conversas)
            as nao_lidas,
          (select count(*)::int from inbox_mensagens
            where estado='rascunho') as rascunhos_resposta`),
      seguro(`select count(*)::int as total,
          count(*) filter (where estado='vinculado')::int as vinculados,
          count(*) filter (where estado='a_criar')::int as a_criar
        from canais`),
      seguro(`select (case when count(*) filter
            (where dados ? 'inventario13') > 0
            then count(*) filter (where dados ? 'inventario13')
            else count(*) end)::int as total from lojas`),
    ]);
    const alertas = alertasDe(produtos, limite);
    const porFonte = {};
    for (const p of produtos)
      porFonte[p.fonte || '(sem fonte)'] =
        (porFonte[p.fonte || '(sem fonte)'] || 0) + 1;
    const estoqueCritico = filtrarProdutos(produtos,
      { estoque: 'alerta', ordenar: 'estoque-asc', limite_baixo: limite })
      .slice(0, 10).map((p) => ({ id: p.id, nome: p.nome,
        fonte: p.fonte, estoque: p.estoque, preco: p.preco,
        alerta_estoque: p.alerta_estoque }));
    const num = (v) => v == null ? null : Number(v);
    const bloco = (rows, campos) => !rows || !rows.length ? null
      : Object.fromEntries(campos.map((c) => [c, num(rows[0][c])]));
    return { ok: true, limite_baixo: limite,
      produtos: Object.assign({}, alertas, { por_fonte: porFonte }),
      estoque_critico: estoqueCritico,
      pedidos: bloco(pedidos, ['total', 'abertos', 'semana',
        'valor_semana', 'valor_30d', 'comissao_30d']),
      contas: bloco(contas, ['a_receber', 'a_pagar', 'vencidas']),
      financeiro_mes: bloco(financeiro, ['receitas_mes', 'despesas_mes']),
      publicacoes: bloco(pubs, ['aguardando', 'rascunhos']),
      inbox: bloco(inbox, ['conversas_abertas', 'nao_lidas',
        'rascunhos_resposta']),
      canais: bloco(canais, ['total', 'vinculados', 'a_criar']),
      lojas: lojas && lojas.length ? Number(lojas[0].total) : null };
  }

  async function massa(env, corpo) {
    const ids = [...new Set((corpo.ids || [])
      .map((x) => Math.trunc(Number(x))).filter((x) => x > 0))];
    if (!ids.length) throw erro(400, 'Selecione ao menos um produto.');
    if (ids.length > 500) throw erro(400, 'Máximo de 500 produtos por vez.');
    const acao = corpo.acao;
    const valor = corpo.valor;
    const idsSql = '{' + ids.join(',') + '}';
    let rows;
    if (acao === 'preco_percentual') {
      const pct = numero(valor);
      if (pct == null || pct < -90 || pct > 500)
        throw erro(400, 'Percentual deve ficar entre -90% e +500%.');
      rows = await sql(env,
        `update produtos set preco = round(preco * (1 + $2::numeric/100), 2),
           atualizado_em = now()
         where id = any($1::bigint[]) and preco is not null returning id`,
        [idsSql, pct]);
    } else if (acao === 'preco_fixo') {
      const preco = numero(valor);
      if (preco == null || preco < 0)
        throw erro(400, 'Informe um preço válido (0 ou mais).');
      rows = await sql(env,
        `update produtos set preco = $2, atualizado_em = now()
         where id = any($1::bigint[]) returning id`, [idsSql, preco]);
    } else if (acao === 'estoque_fixo' || acao === 'estoque_somar') {
      const qtd = numero(valor);
      if (qtd == null || !Number.isInteger(qtd) ||
          (acao === 'estoque_fixo' && qtd < 0))
        throw erro(400, 'Estoque deve ser número inteiro' +
          (acao === 'estoque_fixo' ? ' de 0 para cima.' : '.'));
      const expressao = acao === 'estoque_fixo' ? '$2::int'
        : `greatest(0, coalesce((dados->>'stock')::int, 0) + $2::int)`;
      rows = await sql(env,
        `update produtos set dados = coalesce(dados,'{}'::jsonb) ||
           jsonb_build_object('stock', ${expressao},
                              'estoque', ${expressao}),
           atualizado_em = now()
         where id = any($1::bigint[]) returning id`, [idsSql, qtd]);
    } else if (acao === 'ativar' || acao === 'desativar') {
      rows = await sql(env,
        `update produtos set ativo = $2, atualizado_em = now()
         where id = any($1::bigint[]) returning id`,
        [idsSql, acao === 'ativar']);
    } else if (acao === 'categoria') {
      const categoria = String(valor || '').trim();
      if (!categoria) throw erro(400, 'Informe a categoria.');
      rows = await sql(env,
        `update produtos set categoria = $2, atualizado_em = now()
         where id = any($1::bigint[]) returning id`, [idsSql, categoria]);
    } else {
      throw erro(400, 'Ação em massa desconhecida: ' + acao);
    }
    await auditar(env, 'produtos-massa',
      acao + ' em ' + rows.length + ' produto(s), valor=' + valor);
    return { ok: true, acao, atualizados: rows.length,
      ids: rows.map((r) => Number(r.id)),
      aviso: 'Vale no catálogo do Dinka02. Produto sincronizado de ' +
        'loja: na próxima sincronização o preço/estoque da origem ' +
        'volta — para valer na vitrine, ajuste na Gestão das Lojas.' };
  }

  async function duplicar(env, id) {
    const rows = await sql(env,
      'select * from produtos where id = $1', [id]);
    if (!rows.length) throw erro(404, 'Produto não encontrado: ' + id);
    const p = rows[0];
    const dados = Object.assign({}, p.dados || {},
      { duplicado_de: Number(id), duplicado_em: new Date().toISOString() });
    const novo = await sql(env,
      `insert into produtos (nome, loja_id, categoria, preco,
         preco_original, comissao, link_checkout, condicao, fonte,
         origem_id, ativo, dados)
       values ($1,$2,$3,$4,$5,$6,$7,$8,'manual',null,false,$9::jsonb)
       returning *`,
      [String(p.nome) + ' (cópia)', p.loja_id || null, p.categoria || '',
       p.preco, p.preco_original, p.comissao, p.link_checkout || '',
       p.condicao || '', JSON.stringify(dados)]);
    await auditar(env, 'produto-duplicado',
      id + ' -> ' + (novo[0] && novo[0].id));
    return { ok: true, produto: normalizarProduto(novo[0]),
      mensagem: 'Cópia criada inativa (fonte manual): ajuste e ative ' +
        'quando quiser. A sincronização das lojas não apaga a cópia.' };
  }

  async function importarCsv(env, corpo) {
    const { cabecalho, linhas } = analisarCsv(corpo.csv || '');
    if (!linhas.length)
      throw erro(400, 'CSV vazio: precisa do cabeçalho ' +
        COLUNAS_CSV.join(';') + ' e ao menos uma linha.');
    if (!cabecalho.some((h) => ['nome', 'name', 'titulo'].includes(h)))
      throw erro(400, 'CSV sem coluna nome. Cabeçalho esperado: ' +
        COLUNAS_CSV.join(';'));
    if (linhas.length > 1000)
      throw erro(400, 'Máximo de 1000 linhas por importação.');
    let criados = 0; let atualizados = 0; const erros = [];
    for (const l of linhas) {
      const { produto, erro: erroLinha } = linhaCsvParaProduto(l);
      if (erroLinha) { erros.push(erroLinha); continue; }
      try {
        // Atualiza por id quando existe; senão por nome+fonte;
        // senão cria. Reimportar o mesmo arquivo não duplica.
        let existente = null;
        if (produto.id) {
          const r = await sql(env,
            'select id from produtos where id = $1', [produto.id]);
          existente = r[0] || null;
        }
        if (!existente) {
          const r = await sql(env,
            `select id from produtos where lower(nome) = lower($1)
               and fonte = $2 order by id limit 1`,
            [produto.nome, produto.fonte]);
          existente = r[0] || null;
        }
        const dados = produto.estoque == null ? {}
          : { stock: produto.estoque, estoque: produto.estoque };
        if (existente) {
          await sql(env,
            `update produtos set nome=$2, categoria=$3, preco=$4,
               comissao=$5, link_checkout=$6, condicao=$7, ativo=$8,
               dados = coalesce(dados,'{}'::jsonb) || $9::jsonb,
               atualizado_em = now() where id=$1`,
            [existente.id, produto.nome, produto.categoria,
             produto.preco, produto.comissao, produto.link_checkout,
             produto.condicao, produto.ativo, JSON.stringify(dados)]);
          atualizados++;
        } else {
          await sql(env,
            `insert into produtos (nome, categoria, preco, comissao,
               link_checkout, condicao, fonte, ativo, dados)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
            [produto.nome, produto.categoria, produto.preco,
             produto.comissao, produto.link_checkout, produto.condicao,
             produto.fonte, produto.ativo, JSON.stringify(dados)]);
          criados++;
        }
      } catch (e) {
        erros.push('linha ' + l._linha + ': ' + e.message);
      }
    }
    await auditar(env, 'produtos-importar-csv',
      criados + ' criado(s), ' + atualizados + ' atualizado(s), ' +
      erros.length + ' erro(s)');
    return { ok: true, criados, atualizados, erros,
      total_linhas: linhas.length };
  }

  async function tratar(req, env) {
    const url = new URL(req.url);
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    const base = '/api/dinka02/produtos-dia';
    if (caminho !== '/api/dinka02/dashboard' &&
        !caminho.startsWith(base)) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      exigirAdmin(req, env);
      const corpo = req.method === 'GET' ? {}
        : await req.json().catch(() => ({}));
      if (caminho === '/api/dinka02/dashboard' && req.method === 'GET')
        return json(200, await dashboard(env, url.searchParams));
      if (caminho === base && req.method === 'GET') {
        const q = url.searchParams;
        const todos = await lerProdutos(env);
        const limiteBaixo = numero(q.get('limite_baixo')) == null
          ? LIMITE_BAIXO_PADRAO : numero(q.get('limite_baixo'));
        const filtrados = filtrarProdutos(todos, {
          busca: q.get('busca'), fonte: q.get('fonte'),
          categoria: q.get('categoria'), ativo: q.get('ativo'),
          estoque: q.get('estoque'), ordenar: q.get('ordenar'),
          limite_baixo: limiteBaixo });
        const limite = Math.min(2000, Math.max(1,
          parseInt(q.get('limite') || '500', 10) || 500));
        return json(200, { ok: true, total: filtrados.length,
          total_catalogo: todos.length, limite_baixo: limiteBaixo,
          alertas: alertasDe(todos, limiteBaixo),
          fontes: [...new Set(todos.map((p) => p.fonte).filter(Boolean))].sort(),
          categorias: [...new Set(todos.map((p) =>
            p.categoria).filter(Boolean))].sort(),
          produtos: filtrados.slice(0, limite) });
      }
      if (caminho === base + '/massa' && req.method === 'POST')
        return json(200, await massa(env, corpo));
      const mDup = caminho.match(
        /^\/api\/dinka02\/produtos-dia\/(\d+)\/duplicar$/);
      if (mDup && req.method === 'POST')
        return json(200, await duplicar(env, Number(mDup[1])));
      if (caminho === base + '/importar-csv' && req.method === 'POST')
        return json(200, await importarCsv(env, corpo));
      return json(404, { erro: 'Rota de uso diário não encontrada: ' + caminho });
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }
  return { tratar, dashboard };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { criarProdutosDia, filtrarProdutos, alertasDe,
    normalizarProduto, estoqueDe, analisarCsv, gerarCsv,
    linhaCsvParaProduto, COLUNAS_CSV, LIMITE_BAIXO_PADRAO };
}
