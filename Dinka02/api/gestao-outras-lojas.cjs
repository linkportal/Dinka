// Dinka02 — Gestão das outras lojas (absorção Kaiross01, Logzz02,
// InvistaTop01 e Casa Prática), no mesmo padrão da absorção do Motos03
// (api/gestao-lojas.cjs): produtos/imóveis, categorias e pedidos são
// gerenciados aqui ESCREVENDO NA ORIGEM (Worker de cada loja, via
// service binding + secret com o token Admin daquela loja) e um
// espelho fiel fica no Neon dinka02 (espelho_outras_lojas) para
// listar/buscar rápido e conferir contagens. As vitrines e os
// Admins antigos continuam intactos; só a gestão ganha esta tela.
//
// APIs de origem conferidas no código de cada projeto:
// - Kaiross01 0.9.2 (~/workspace/your_files/kaiross01/server.js):
//   API genérica do framework, tabelas products/categories/coupons/
//   orders/requests/tickets (públicas: products/categories).
//   CRUD: GET /api/dados/:tabela e POST /api/dados/:tabela
//   {acao: insert|update|delete, dados, match} com token Admin
//   (X-Admin-Token ou Bearer). products.price_cents etc. (schema.sql).
// - Logzz02 0.4.0 (~/workspace/projetos/Logzz02/gerar-worker.cjs):
//   API genérica, tabelas produtos/links_afiliado/vendas/comissoes/
//   configuracao_empresa/settings (pública: produtos). Categoria é
//   o campo produtos.categoria (não há tabela de categorias).
//   settings NÃO entra (pode guardar chave; gestão não precisa).
// - InvistaTop01 0.8.1 (framework-renato/api/negocio.cjs +
//   gerar-worker.cjs): API genérica só com properties; imóveis têm
//   CRUD de negócio validado POST/PUT/DELETE /api/admin/properties
//   (Bearer token Admin; DELETE desativa, ?definitivo=1 exclui se
//   sem investimento/dividendo). Investimentos/dividendos/
//   transações/saques/usuários são listas Admin somente leitura
//   (GET /api/admin/:lista), exceto aprovar/recusar saque
//   (PUT /api/admin/withdrawals/:id). Tipo do imóvel é o campo
//   properties.type (não há tabela de categorias).
//
// Token de cada loja: secret próprio no Worker dinka02
// (KAIROSS_ADMIN_TOKEN / LOGZZ_ADMIN_TOKEN / INVISTATOP_ADMIN_TOKEN),
// gravado por dentro pelo ferramentas/publicar.cjs a partir da letra
// A (ADMIN_TOKEN) da configurar do Neon de cada projeto — igual ao
// MOTOS_ADMIN_TOKEN. Valor nunca é mostrado nem entra no espelho.
// Bindings: API_KAIROSS01 e API_INVISTATOP01 já existem no
// publicar.cjs; API_LOGZZ02 (service logzz02) entra junto — fetch
// entre workers.dev da mesma conta dá 404, binding resolve.
// Casa Prática (loja 13, site casapratica01; v1.7.0 absorve o
// Admin dela no mesmo padrão do Motos03, SEM desativar o Admin do
// casapratica01): assuntos Produtos/Configurações/Margem/Pedidos
// escrevendo na origem nas tabelas produtos/loja_config/
// margem_produtos/pedidos_casa pela API genérica existente
// (/api/dados/:tabela, via binding API_CASAPRATICA01 + secret
// CASAPRATICA_ADMIN_TOKEN, letra A da configurar do Neon
// casapratica01). Leitura dos produtos pelo catálogo público real
// do site; a reserva verificada só entra se o site não responder.
// Código do produto (codigo_produto/codigo_logzz) e margem
// (margem_produtos) ficam visíveis na tela de gestão; tradução dos
// campos do produto em dadosParaOrigemCasaPratica. Origem esperada
// casapratica01 0.7.0 (loja_config/margem_produtos); se uma tabela
// ainda não existir lá, a sincronização traz o resto e nomeia a
// falta em `erros` (nunca finge que sincronizou).
'use strict';

const LOJAS = {
  kaiross01: {
    nome: 'Kaiross01', versaoOrigem: '0.9.2',
    base: 'https://kaiross01.linkportal.workers.dev',
    binding: 'API_KAIROSS01', secret: 'KAIROSS_ADMIN_TOKEN',
    neonProjeto: 'kaiross', neonBanco: 'kaiross',
    tipo: 'generica',
    tabelas: ['products', 'categories', 'coupons', 'orders',
      'requests', 'tickets'],
    principal: 'products', rotuloPrincipal: 'Produtos',
    categorias: 'categories', pedidos: 'orders',
  },
  logzz02: {
    nome: 'Logzz02', versaoOrigem: '0.4.0',
    base: 'https://logzz02.linkportal.workers.dev',
    binding: 'API_LOGZZ02', secret: 'LOGZZ_ADMIN_TOKEN',
    neonProjeto: 'Logzz', neonBanco: 'neondb',
    tipo: 'generica',
    tabelas: ['produtos', 'links_afiliado', 'vendas', 'comissoes',
      'configuracao_empresa'],
    principal: 'produtos', rotuloPrincipal: 'Produtos',
    categorias: null, pedidos: 'vendas',
    notaCategorias: 'Logzz02 não tem tabela de categorias: a ' +
      'categoria é o campo "categoria" de cada produto.',
  },
  casapratica01: {
    nome: 'Casa Prática', versaoOrigem: '0.7.0 (casapratica01)',
    base: 'https://casapratica01.linkportal.workers.dev',
    binding: 'API_CASAPRATICA01', secret: 'CASAPRATICA_ADMIN_TOKEN',
    neonProjeto: 'casapratica01', neonBanco: 'casapratica01',
    tipo: 'casapratica', leituraPublica: true,
    tabelas: ['produtos', 'loja_config', 'margem_produtos',
      'pedidos_casa'],
    principal: 'produtos', rotuloPrincipal: 'Produtos',
    categorias: null, pedidos: 'pedidos_casa',
    // Assuntos da absorção do Admin Casa Prática (tela de gestão):
    // cada assunto é uma tabela genérica da origem, editável em
    // campos (sem JSON cru) escrevendo na origem.
    assuntos: [
      { chave: 'produtos', rotulo: 'Produtos', tabela: 'produtos' },
      { chave: 'configuracoes', rotulo: 'Configurações',
        tabela: 'loja_config' },
      { chave: 'margem', rotulo: 'Margem', tabela: 'margem_produtos' },
      { chave: 'pedidos', rotulo: 'Pedidos', tabela: 'pedidos_casa' },
    ],
    notaCategorias: 'Casa Prática não tem tabela de categorias: a ' +
      'categoria é o campo "categoria" de cada produto.',
  },
  invistatop01: {
    nome: 'InvistaTop01', versaoOrigem: '0.8.1',
    base: 'https://invistatop01.linkportal.workers.dev',
    binding: 'API_INVISTATOP01', secret: 'INVISTATOP_ADMIN_TOKEN',
    neonProjeto: 'invista-top', neonBanco: 'neondb',
    tipo: 'invista',
    // properties via API genérica (leitura completa, incl. inativos);
    // as demais são listas Admin do negocio.cjs (somente leitura).
    tabelas: ['properties', 'investments', 'dividends',
      'transactions', 'withdrawals', 'users'],
    principal: 'properties', rotuloPrincipal: 'Imóveis',
    categorias: null, pedidos: 'investments',
    notaCategorias: 'InvistaTop01 não tem tabela de categorias: o ' +
      'tipo é o campo "type" de cada imóvel (residential, ' +
      'commercial, logistics, premium).',
  },
};
const CHAVE_SENSIVEL = /(credential|api_?key|secret|token|password|senha|private)/i;

const SQL_ESPELHO = `
create table if not exists espelho_outras_lojas (
  loja text not null,
  tabela text not null,
  origem_id text not null,
  dados jsonb not null default '{}'::jsonb,
  sincronizado_em timestamptz default now(),
  primary key (loja, tabela, origem_id)
)`;

function limparSensivel(valor) {
  if (Array.isArray(valor)) return valor.map(limparSensivel);
  if (valor && typeof valor === 'object') {
    const saida = {};
    for (const [k, v] of Object.entries(valor)) {
      // token_price/total_tokens/tokens_sold do InvistaTop01 são
      // dados de negócio (fração do imóvel), não credencial.
      if (CHAVE_SENSIVEL.test(k) &&
          !['token_price', 'total_tokens', 'tokens_sold',
            'tokens_available'].includes(k)) continue;
      saida[k] = limparSensivel(v);
    }
    return saida;
  }
  return valor;
}
function origemId(linha, indice) {
  if (linha && linha.id != null) return String(linha.id);
  if (linha && linha.key != null) return 'key:' + linha.key;
  if (linha && linha.chave != null) return 'chave:' + linha.chave;
  return 'linha:' + indice;
}
function slug(texto) {
  return String(texto || '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}


// Casa Prática: linha do site (schema real slug/nome/descricao/
// preco/frete_gratis/pagamento/checkout_url/ativo/ordem) no formato
// do espelho/gestão, preservando os campos da origem p/ editar e
// salvar de volta sem perder nada; link_checkout/condicao são os
// nomes que o resto do Dinka02 usa.
function normalizarProdutoCasaPratica(p, reservaVerificada) {
  const centavos = p.price_cents != null ? Number(p.price_cents)
    : (p.preco_centavos != null ? Number(p.preco_centavos) : null);
  const preco = centavos != null && Number.isFinite(centavos)
    ? centavos / 100
    : (p.preco != null ? Number(p.preco)
      : (p.price != null ? Number(p.price) : null));
  const checkout = String(p.checkout_url || p.link_checkout ||
    p.link || '');
  const freteGratis = p.frete_gratis != null ? Boolean(p.frete_gratis)
    : (/frete grátis/i.test(String(p.condicao || '')) || null);
  const pagamento = String(p.pagamento ||
    (/na entrega/i.test(String(p.condicao || '')) ? 'na entrega' : ''));
  const condicao = String(p.condicao || [freteGratis ? 'frete grátis' : '',
    pagamento ? 'paga ' + pagamento : ''].filter(Boolean).join(', '));
  const extras = (p.dados && typeof p.dados === 'object')
    ? p.dados : {};
  const codigoProduto = p.codigo_produto || p.codigo_logzz ||
    p.codigo || p.hash_produto || extras.codigo_produto ||
    extras.codigo_logzz || '';
  const numeroOuNulo = (v) => v != null && Number.isFinite(Number(v))
    ? Number(v) : null;
  const daOrigem = {};
  for (const [k, v] of Object.entries(p))
    if (v == null || typeof v !== 'object') daOrigem[k] = v;
  return Object.assign(daOrigem, {
    id: p.id != null ? p.id : (p.origem_id || slug(p.nome || p.name)),
    // Código do produto (o "Código Logzz" do painel, quando
    // cadastrado na origem) e margem/comissão: visíveis na gestão.
    codigo_produto: String(codigoProduto || ''),
    codigo_logzz: String(p.codigo_logzz || codigoProduto || ''),
    margem: numeroOuNulo(p.margem ?? extras.margem),
    margem_percentual: numeroOuNulo(
      p.margem_percentual != null ? p.margem_percentual
        : p.margem_porcentagem),
    margem_valor: numeroOuNulo(p.margem_valor),
    custo: numeroOuNulo(p.custo),
    imagem_url: String(p.imagem_url || p.image_url || p.imagem || ''),
    slug: String(p.slug || slug(p.nome || p.name || '')),
    nome: String(p.nome || p.name || p.titulo || p.title || ''),
    descricao: String(p.descricao || p.description || ''),
    categoria: String(p.categoria || p.category || ''),
    preco: Number.isFinite(preco) ? preco : null,
    preco_original: p.preco_original != null
      ? Number(p.preco_original) : null,
    comissao: p.comissao != null ? Number(p.comissao) : null,
    frete_gratis: freteGratis,
    pagamento,
    checkout_url: checkout,
    link_checkout: checkout,
    condicao,
    estoque: p.estoque != null ? Number(p.estoque)
      : (p.stock != null ? Number(p.stock) : null),
    ativo: p.ativo !== false && p.active !== false &&
      p.status !== 'inactive',
    ordem: p.ordem != null ? Number(p.ordem) : 0,
    dados: Object.assign({}, p.dados || {}, {
      origem_interna: 'Logzz02',
      site: 'https://casapratica01.linkportal.workers.dev/',
      reserva_verificada: Boolean(reservaVerificada) }),
  });
}
// Gestão -> origem Casa Prática: só as colunas reais da tabela
// produtos dela. Campo da gestão sem coluna (categoria, estoque,
// comissao, link_checkout, condicao, dados...) é traduzido ou
// descartado aqui — nunca vai cru p/ a API genérica, que o
// descartaria em silêncio (checkout_url é NOT NULL lá).
function dadosParaOrigemCasaPratica(dados) {
  const d = dados || {};
  const nome = String(d.nome || d.name || d.titulo || d.title || '');
  const saida = {};
  const slugProduto = String(d.slug || slug(nome) || '');
  if (slugProduto) saida.slug = slugProduto;
  if (nome) saida.nome = nome;
  if (d.descricao != null || d.description != null)
    saida.descricao = String(d.descricao || d.description || '');
  const preco = d.preco != null ? Number(d.preco)
    : (d.price != null ? Number(d.price)
      : (d.price_cents != null ? Number(d.price_cents) / 100 : null));
  if (preco != null && Number.isFinite(preco)) saida.preco = preco;
  if (d.frete_gratis != null) saida.frete_gratis = Boolean(d.frete_gratis);
  else if (d.condicao != null)
    saida.frete_gratis = /frete grátis/i.test(String(d.condicao));
  if (d.pagamento != null) saida.pagamento = String(d.pagamento);
  else if (/na entrega/i.test(String(d.condicao || '')))
    saida.pagamento = 'na entrega';
  const checkout = d.checkout_url || d.link_checkout || d.link;
  if (checkout != null) saida.checkout_url = String(checkout);
  if (d.ativo != null || d.active != null)
    saida.ativo = d.ativo !== false && d.active !== false;
  if (d.ordem != null && Number.isFinite(Number(d.ordem)))
    saida.ordem = Math.trunc(Number(d.ordem));
  // Código do produto e margem/comissão (Admin absorvido): só vão
  // p/ a origem quando a tela mandou o campo; vazio limpa (null).
  // Coluna que a origem ainda não tem cai no `dados` dela ou é
  // descartada pela API genérica — nunca quebra o salvar.
  for (const campo of ['categoria', 'imagem_url']) {
    if (d[campo] !== undefined)
      saida[campo] = d[campo] === '' || d[campo] === null
        ? null : String(d[campo]);
  }
  // Código do produto nos dois nomes possíveis da origem
  // (codigo_produto/codigo_logzz): a API genérica grava a coluna
  // que existir e descarta a outra.
  const codigo = d.codigo_produto !== undefined
    ? d.codigo_produto : d.codigo_logzz;
  if (codigo !== undefined) {
    const valor = codigo === '' || codigo === null
      ? null : String(codigo);
    saida.codigo_produto = valor;
    saida.codigo_logzz = valor;
  }
  if (saida.imagem_url !== undefined)
    saida.imagem = saida.imagem_url;
  for (const campo of ['preco_original', 'comissao', 'custo',
      'margem', 'margem_percentual', 'margem_valor']) {
    if (d[campo] !== undefined)
      saida[campo] = d[campo] === '' || d[campo] === null ||
        !Number.isFinite(Number(d[campo])) ? null : Number(d[campo]);
  }
  return saida;
}

// loja_config é configuração da loja (nome, WhatsApp, textos...),
// não a configurar A–F de chaves; mesmo assim, linha cuja chave
// tenha cara de segredo não leva o valor p/ o espelho nem p/ a tela.
function limparRegistroCasaPratica(tabela, linha) {
  const limpa = limparSensivel(linha || {});
  if (tabela === 'loja_config') {
    const chave = String(limpa.chave || limpa.key || limpa.nome || '');
    if (CHAVE_SENSIVEL.test(chave)) {
      delete limpa.valor; delete limpa.value;
      limpa.valor_oculto = true;
    }
  }
  return limpa;
}

function criarGestaoOutrasLojas(deps) {
  const sql = deps && (deps.sql || deps.sqlNeon);
  const produtosVerificadosCasa =
    (deps && deps.produtosVerificadosCasa) || [];
  if (!sql) throw new Error('criarGestaoOutrasLojas precisa de { sql }');
  const json = (status, corpo) => new Response(JSON.stringify(corpo), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS' } });
  const erro = (s, m) => Object.assign(new Error(m), { status: s });

  function exigirAdmin(req, env) {
    if (!env.ADMIN_TOKEN)
      throw erro(503, 'ADMIN_TOKEN não configurado; gestão desligada');
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cab || cab !== env.ADMIN_TOKEN)
      throw erro(401, 'Gestão exige Admin: em desenvolvimento a tela ' +
        'abre sozinha com acesso direto; em produção, cole o token ' +
        'do Admin (letra A).');
  }
  function lojaDe(nome) {
    const loja = LOJAS[nome];
    if (!loja) throw erro(404, 'Loja desconhecida: ' + nome +
      ' (use kaiross01, logzz02 ou invistatop01; Motos03 fica em ' +
      '/api/dinka02/gestao-lojas)');
    return loja;
  }
  async function chamarOrigem(env, nome, metodo, rota, corpo) {
    const loja = lojaDe(nome);
    const token = env[loja.secret];
    if (!token && !(loja.leituraPublica && metodo === 'GET'))
      throw erro(422, 'Falta o secret ' + loja.secret + ' no Worker ' +
        'dinka02 (token Admin da ' + loja.nome + ', letra A da ' +
        'configurar do Neon ' + loja.neonProjeto + '; o ' +
        'ferramentas/publicar.cjs grava por dentro ao publicar).' +
        (loja.tipo === 'casapratica'
          ? ' A leitura dos produtos funciona sem ele; para salvar ' +
            'na origem, o site casapratica01 precisa do Admin dele ' +
            'publicado — até lá, gerencie os produtos na origem ' +
            'interna (Gestão das Lojas → Logzz02).' : ''));
    const init = { method: metodo, headers: Object.assign({
      'Content-Type': 'application/json' },
      token ? { 'X-Admin-Token': token,
        Authorization: 'Bearer ' + token } : {}),
      body: corpo === undefined ? undefined : JSON.stringify(corpo) };
    let r;
    const binding = env[loja.binding];
    if (binding && typeof binding.fetch === 'function')
      r = await binding.fetch(loja.base + rota, init);
    else r = await fetch(loja.base + rota, init);
    const dados = await r.json().catch(() => ({}));
    if (!r.ok) throw erro(r.status === 401 ? 502 : r.status,
      loja.nome + ' respondeu ' + r.status + ' em ' + rota + ': ' +
      (dados.erro || dados.error || 'sem detalhe'));
    return dados;
  }

  let espelhoPronto = false;
  async function garantirEspelho(env) {
    if (espelhoPronto) return;
    await sql(env, SQL_ESPELHO, []);
    espelhoPronto = true;
  }
  async function gravarEspelhoTabela(env, nome, tabela, linhas) {
    const preparadas = (linhas || []).map((l, i) => ({
      origem_id: origemId(l, i), dados: limparSensivel(l) }));
    await sql(env,
      `insert into espelho_outras_lojas
         (loja, tabela, origem_id, dados, sincronizado_em)
       select $1, $2, x.origem_id, x.dados, now()
         from jsonb_to_recordset($3::jsonb) as x(origem_id text, dados jsonb)
       on conflict (loja, tabela, origem_id) do update
         set dados = excluded.dados, sincronizado_em = now()`,
      [nome, tabela, JSON.stringify(preparadas)]);
    // Some da origem = some do espelho (espelho fiel; origem é a verdade).
    await sql(env,
      `delete from espelho_outras_lojas
        where loja = $1 and tabela = $2 and origem_id not in
          (select x.origem_id from jsonb_to_recordset($3::jsonb)
             as x(origem_id text, dados jsonb))`,
      [nome, tabela, JSON.stringify(preparadas)]);
    return preparadas.length;
  }
  // Lê uma tabela inteira da origem (sem gravar nada lá).
  async function lerProdutosCasaPratica(env) {
    let erroSite = '';
    for (const rota of ['/api/dados/produtos?limite=5000',
        '/api/produtos', '/api/products']) {
      try {
        const r = await chamarOrigem(env, 'casapratica01', 'GET', rota);
        const lista = Array.isArray(r) ? r
          : (r.produtos || r.dados || r.items || []);
        if (Array.isArray(lista) && lista.length)
          return lista.map((p) => normalizarProdutoCasaPratica(p, false));
        erroSite = rota + ' devolveu lista vazia';
      } catch (e) { erroSite = e.message; }
    }
    const reserva = produtosVerificadosCasa
      .filter((p) => p.ativo !== false && p.preco != null &&
        p.link_checkout)
      .map((p) => normalizarProdutoCasaPratica(p, true));
    if (reserva.length) return reserva;
    throw erro(502, 'Casa Prática: site casapratica01 ainda sem ' +
      'catálogo legível (' + erroSite + ') e sem produtos ' +
      'verificados de reserva ligados nesta publicação.');
  }
  async function lerTabelaOrigem(env, nome, tabela) {
    const loja = lojaDe(nome);
    if (loja.tipo === 'casapratica' && tabela === 'produtos')
      return lerProdutosCasaPratica(env);
    if (loja.tipo === 'invista' && tabela !== 'properties') {
      // Listas Admin paginadas do negocio.cjs (limit máx. 100).
      const linhas = [];
      for (let page = 1; page <= 100; page++) {
        const r = await chamarOrigem(env, nome, 'GET',
          '/api/admin/' + tabela + '?limit=100&page=' + page);
        const lote = Array.isArray(r) ? r : (r[tabela] || []);
        linhas.push(...lote);
        const total = r && r.total;
        if (!lote.length || (total != null && linhas.length >= total) ||
            lote.length < 100) break;
      }
      return linhas;
    }
    const r = await chamarOrigem(env, nome, 'GET',
      '/api/dados/' + tabela + '?limite=5000');
    const linhas = Array.isArray(r) ? r : [];
    return loja.tipo === 'casapratica'
      ? linhas.map((l) => limparRegistroCasaPratica(tabela, l))
      : linhas;
  }
  async function sincronizarTabela(env, nome, tabela) {
    await garantirEspelho(env);
    const linhas = await lerTabelaOrigem(env, nome, tabela);
    return gravarEspelhoTabela(env, nome, tabela, linhas);
  }
  async function sincronizarLoja(env, nome) {
    const loja = lojaDe(nome);
    const contagens = {};
    const erros = {};
    for (const t of loja.tabelas) {
      try {
        contagens[t] = await sincronizarTabela(env, nome, t);
      } catch (e) {
        // Casa Prática: tabela nova (loja_config/margem_produtos)
        // pode ainda não existir na origem — sincroniza o resto e
        // nomeia a falta, em vez de travar produtos/pedidos.
        // Produto (principal) falhando continua sendo erro duro.
        if (loja.tipo !== 'casapratica' || t === loja.principal)
          throw e;
        erros[t] = e.message;
        contagens[t] = 0;
      }
    }
    const ok = !Object.keys(erros).length;
    await sql(env,
      'insert into sincronizacoes (fonte, estado, resumo) values ($1,$2,$3::jsonb)',
      ['gestao-' + nome, ok ? 'ok' : 'parcial',
       JSON.stringify({ contagens, erros })]).catch(() => []);
    return { ok, loja: nome, contagens, erros,
      total_registros: Object.values(contagens)
        .reduce((s, n) => s + n, 0) };
  }
  function validarTabela(nome, tabela) {
    const loja = lojaDe(nome);
    if (!loja.tabelas.includes(tabela))
      throw erro(404, 'Tabela ' + tabela + ' não faz parte da gestão ' +
        'da ' + loja.nome + ' (tabelas: ' + loja.tabelas.join(', ') + ').');
    return loja;
  }
  // CRUD genérico escrevendo na origem; depois relê e atualiza o espelho.
  async function registroGenerico(env, nome, tabela, corpo) {
    if (!['insert', 'update', 'delete'].includes(corpo.acao))
      throw erro(400, 'Ação inválida: use insert, update ou delete.');
    if ((corpo.acao === 'update' || corpo.acao === 'delete') &&
        !(corpo.match && Object.keys(corpo.match).length))
      throw erro(400, 'update/delete exigem match (ex.: {id: ...}).');
    const dadosOrigem = (nome === 'casapratica01' &&
        tabela === 'produtos' && corpo.acao !== 'delete')
      ? dadosParaOrigemCasaPratica(corpo.dados || {})
      : limparSensivel(corpo.dados || {});
    let r = await chamarOrigem(env, nome, 'POST',
      '/api/dados/' + tabela,
      { acao: corpo.acao, dados: dadosOrigem, match: corpo.match });
    await sincronizarTabela(env, nome, tabela).catch((e) => {
      // Escrita já foi na origem; se reler p/ o espelho falhar
      // (ex.: tabela nova ainda sem leitura), não finge erro da
      // escrita — devolve o resultado com o aviso nomeado.
      if (nome !== 'casapratica01') throw e;
      r = Array.isArray(r) ? r : [r];
      r.aviso_espelho = e.message;
    });
    const limpar = nome === 'casapratica01'
      ? (l) => limparRegistroCasaPratica(tabela, l)
      : (l) => limparSensivel(l);
    if (Array.isArray(r)) {
      const limpas = r.map(limpar);
      if (r.aviso_espelho) limpas.aviso_espelho = r.aviso_espelho;
      return limpas;
    }
    const limpo = limpar(r);
    if (r && r.aviso_espelho) limpo.aviso_espelho = r.aviso_espelho;
    return limpo;
  }
  async function salvarPrincipal(env, nome, corpo) {
    const loja = lojaDe(nome);
    const dados = limparSensivel(
      corpo.dados || corpo.produto || corpo.imovel || {});
    if (loja.tipo === 'invista') {
      // CRUD validado do negocio.cjs (não o genérico, que pularia a
      // validação do imóvel e a geração do id).
      const r = corpo.id
        ? await chamarOrigem(env, nome, 'PUT',
            '/api/admin/properties/' + encodeURIComponent(corpo.id), dados)
        : await chamarOrigem(env, nome, 'POST', '/api/admin/properties', dados);
      await sincronizarTabela(env, nome, 'properties');
      return { id: r.id || corpo.id, registro: limparSensivel(r) };
    }
    const r = await registroGenerico(env, nome, loja.principal, {
      acao: corpo.id ? 'update' : 'insert', dados,
      match: corpo.id ? { id: corpo.id } : undefined });
    const linha = Array.isArray(r) ? r[0] : r;
    const saida = { id: (linha && linha.id) || corpo.id,
      registro: linha };
    // Código do produto: se a origem ainda não tem a coluna
    // (codigo_produto/codigo_logzz), o salvar não pode fingir que
    // gravou — avisa nomeado p/ a tela mostrar.
    const codigoEnviado = dados.codigo_produto || dados.codigo_logzz;
    if (loja.tipo === 'casapratica' && codigoEnviado &&
        !(linha && (linha.codigo_produto || linha.codigo_logzz ||
          (linha.dados && (linha.dados.codigo_produto ||
            linha.dados.codigo_logzz)))))
      saida.aviso_codigo = 'Produto salvo, mas o código do ' +
        'produto não gravou: a origem casapratica01 ainda não tem ' +
        'a coluna codigo_produto/codigo_logzz em produtos.';
    return saida;
  }
  async function excluirPrincipal(env, nome, id, definitivo) {
    const loja = lojaDe(nome);
    if (loja.tipo === 'invista') {
      const r = await chamarOrigem(env, nome, 'DELETE',
        '/api/admin/properties/' + encodeURIComponent(id) +
        (definitivo ? '?definitivo=1' : ''));
      await sincronizarTabela(env, nome, 'properties');
      return limparSensivel(r);
    }
    await registroGenerico(env, nome, loja.principal,
      { acao: 'delete', match: { id } });
    return { excluido: id };
  }

  async function tratar(req, env) {
    const url = new URL(req.url);
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    const base = '/api/dinka02/gestao-outras';
    if (!caminho.startsWith(base)) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      exigirAdmin(req, env);
      const corpo = (req.method === 'GET' || req.method === 'DELETE')
        ? {} : await req.json().catch(() => ({}));

      if (caminho === base + '/lojas' && req.method === 'GET') {
        return json(200, { ok: true, lojas: Object.entries(LOJAS)
          .map(([nome, l]) => ({ loja: nome, nome: l.nome,
            versao_origem: l.versaoOrigem, base: l.base,
            binding: l.binding,
            binding_presente: !!(env[l.binding] &&
              typeof env[l.binding].fetch === 'function'),
            secret: l.secret, token_configurado: !!env[l.secret],
            tabelas: l.tabelas, principal: l.principal,
            rotulo_principal: l.rotuloPrincipal,
            categorias: l.categorias, pedidos: l.pedidos,
            assuntos: l.assuntos || null,
            nota_categorias: l.notaCategorias || null,
            leitura_publica: Boolean(l.leituraPublica) })) });
      }
      const m = caminho.match(
        /^\/api\/dinka02\/gestao-outras\/([a-z0-9]+)(\/.*)?$/);
      if (!m) return json(404,
        { erro: 'Rota de gestão não encontrada: ' + caminho });
      const nome = m[1];
      const loja = lojaDe(nome);
      const resto = m[2] || '';

      if (resto === '/resumo' && req.method === 'GET') {
        await garantirEspelho(env);
        const gravadas = await sql(env,
          `select tabela, count(*)::int as registros,
                  max(sincronizado_em) as sincronizado_em
             from espelho_outras_lojas where loja = $1 group by tabela`,
          [nome]);
        const porTabela = Object.fromEntries(
          gravadas.map((r) => [r.tabela, r]));
        const rows = loja.tabelas.map((t) => porTabela[t] ||
          { tabela: t, registros: 0, sincronizado_em: null });
        return json(200, { ok: true, loja: nome, nome: loja.nome,
          tabelas: rows, total_tabelas: rows.length,
          total_registros: rows.reduce((s, r) => s + r.registros, 0),
          principal: loja.principal, categorias: loja.categorias,
          pedidos: loja.pedidos, assuntos: loja.assuntos || null,
          nota_categorias: loja.notaCategorias || null,
          token_configurado: !!env[loja.secret] });
      }
      if (resto === '/sincronizar' && req.method === 'POST')
        return json(200, await sincronizarLoja(env, nome));

      const mTabela = resto.match(/^\/tabela\/([a-z_][a-z0-9_]*)$/);
      if (mTabela && req.method === 'GET') {
        validarTabela(nome, mTabela[1]);
        await garantirEspelho(env);
        const busca = (url.searchParams.get('busca') || '').toLowerCase();
        const limite = Math.min(2000, parseInt(
          url.searchParams.get('limite') || '500', 10) || 500);
        const rows = await sql(env,
          `select origem_id, dados from espelho_outras_lojas
            where loja = $1 and tabela = $2
              and ($3 = '' or lower(dados::text) like '%' || $3 || '%')
            order by origem_id limit $4`,
          [nome, mTabela[1], busca, limite]);
        return json(200, { ok: true, loja: nome, tabela: mTabela[1],
          registros: rows.map((r) => r.dados), total: rows.length });
      }
      const mProduto = resto.match(/^\/produto\/(.+)$/);
      if (mProduto && req.method === 'GET') {
        const id = decodeURIComponent(mProduto[1]);
        if (loja.tipo === 'invista') {
          const r = await chamarOrigem(env, nome, 'GET',
            '/api/admin/properties/' + encodeURIComponent(id));
          return json(200, { ok: true, loja: nome,
            registro: limparSensivel(r) });
        }
        const r = await chamarOrigem(env, nome, 'GET',
          '/api/dados/' + loja.principal + '?id=' +
          encodeURIComponent(id));
        const linha = Array.isArray(r) ? r[0] : r;
        if (!linha) throw erro(404, 'Registro não encontrado na ' +
          'origem (' + loja.nome + '): ' + id);
        return json(200, { ok: true, loja: nome,
          registro: loja.tipo === 'casapratica'
            ? normalizarProdutoCasaPratica(linha, false)
            : limparSensivel(linha) });
      }
      if (resto === '/produto' && req.method === 'POST')
        return json(200, Object.assign({ ok: true, loja: nome },
          await salvarPrincipal(env, nome, corpo)));
      if (mProduto && req.method === 'DELETE') {
        const id = decodeURIComponent(mProduto[1]);
        const r = await excluirPrincipal(env, nome, id,
          url.searchParams.get('definitivo') === '1');
        return json(200, { ok: true, loja: nome, resultado: r });
      }
      if (resto === '/categoria' && req.method === 'POST') {
        if (!loja.categorias) throw erro(422, loja.notaCategorias);
        const dados = limparSensivel(corpo.dados || corpo);
        delete dados.id;
        if (!dados.slug && dados.name) dados.slug = slug(dados.name);
        const r = await registroGenerico(env, nome, loja.categorias, {
          acao: corpo.id ? 'update' : 'insert', dados,
          match: corpo.id ? { id: corpo.id } : undefined });
        const linha = Array.isArray(r) ? r[0] : r;
        return json(200, { ok: true, loja: nome,
          id: (linha && linha.id) || corpo.id, registro: linha });
      }
      const mCategoria = resto.match(/^\/categoria\/(.+)$/);
      if (mCategoria && req.method === 'DELETE') {
        if (!loja.categorias) throw erro(422, loja.notaCategorias);
        await registroGenerico(env, nome, loja.categorias,
          { acao: 'delete',
            match: { id: decodeURIComponent(mCategoria[1]) } });
        return json(200, { ok: true, loja: nome,
          excluida: decodeURIComponent(mCategoria[1]) });
      }
      const mRegistro = resto.match(/^\/registro\/([a-z_][a-z0-9_]*)$/);
      if (mRegistro && req.method === 'POST') {
        const tabela = mRegistro[1];
        validarTabela(nome, tabela);
        if (loja.tipo === 'invista') {
          if (tabela === 'properties')
            return json(200, Object.assign({ ok: true, loja: nome },
              await salvarPrincipal(env, nome,
                { id: corpo.match && corpo.match.id,
                  dados: corpo.dados })));
          if (tabela === 'withdrawals' && corpo.acao === 'update') {
            const id = corpo.match && corpo.match.id;
            if (!id) throw erro(400, 'Informe match.id do saque.');
            const r = await chamarOrigem(env, nome, 'PUT',
              '/api/admin/withdrawals/' + encodeURIComponent(id),
              { status: corpo.dados && corpo.dados.status });
            await sincronizarTabela(env, nome, 'withdrawals');
            await sincronizarTabela(env, nome, 'transactions');
            return json(200, { ok: true, loja: nome, tabela,
              resultado: limparSensivel(r) });
          }
          throw erro(422, 'Na InvistaTop01, ' + tabela + ' é lista ' +
            'somente leitura no Admin de origem (investimento/' +
            'dividendo/transação nasce da compra do cliente); ' +
            'imóvel edita em /produto e saque aprova/recusa aqui ' +
            'com acao update e dados.status approved|rejected.');
        }
        const r = await registroGenerico(env, nome, tabela, corpo);
        return json(200, { ok: true, loja: nome, tabela, resultado: r });
      }
      return json(404, { erro: 'Rota de gestão não encontrada: ' + caminho });
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }
  return { tratar };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { criarGestaoOutrasLojas, LOJAS, limparSensivel,
    origemId, slug, SQL_ESPELHO, normalizarProdutoCasaPratica,
    dadosParaOrigemCasaPratica, limparRegistroCasaPratica };
}
