// Dinka02 — catálogo de TODAS as lojas: produtos E categorias.
// Módulo novo e isolado (não altera sincronizar.cjs nem dinka02.cjs):
// a rota /api/dinka02/sincronizar passa a chamar sincronizarCatalogo.
//
// Fontes conferidas ao vivo em 27/12/2026 (só GET público):
// - Motos03:    motos03 /api/dados/product_items (85) e
//               /api/dados/product_categories (45; departamento =
//               store_code: moto, bike, imoveis, joias, calcados,
//               eroticos, empilhadeiras).
// - Kaiross01:  /api/products (12). Não há rota pública de categorias
//               (/api/categories cai no HTML do Admin): as categorias
//               (7) vêm do campo category de cada produto, sub em dados.
// - Logzz02:    logzz02 (sem "-api") não expõe catálogo público (404 em
//               /api/produtos, /api/catalogo, /api/dados/produtos...).
//               Entram só os produtos verificados de sincronizar.cjs
//               (Aspirador e Progressiva com preço/comissão
//               conferidos em 27/12; OAMERICAN FIT afiliação ativa
//               sem oferta conferida; Macaquinho DivaSlim aguardando
//               produtor desde 16/12). Nada inventado.
// - Casa Prática: loja 13 do inventário (site casapratica01,
//   landing/promoção). Tenta o catálogo público do site
//   (/api/dados/produtos, /api/produtos, /api/products); enquanto o
//   site não estiver no ar ou não expuser catálogo, entram só os
//   produtos verificados que ela vende (Aspirador R$139,99 e
//   Progressiva R$150, origem interna Logzz02), marcados em dados
//   como reserva verificada — nunca preço inventado.
// - InvistaTop01: invistatop01 (sem "-api") /api/properties público,
//               8 imóveis exemplos recuperados do backup de 05/12/2026
//               (conferidos ao vivo em 27/12/2026). As categorias vêm
//               do campo type de cada imóvel.
//
// Escrita idempotente: upsert por (fonte, origem_id) em categorias
// (tabela nova, ver SQL_CATEGORIAS) e em produtos (unique parcial já
// existe no schema). Erro numa fonte não derruba as outras. Produto
// que some da origem NÃO é desativado aqui (decisão do Renato/rota).
'use strict';

// Logzz verificado mora em sincronizar.cjs. Require protegido: no
// Worker embutido não há require — quem integra passa produtosLogzz.
let PRODUTOS_LOGZZ_PADRAO = [];
try {
  PRODUTOS_LOGZZ_PADRAO =
    require('./sincronizar.cjs').PRODUTOS_LOGZZ_VERIFICADOS || [];
} catch { /* Worker embutido: usar a opção produtosLogzz */ }

const FONTES = {
  motos03: {
    loja: 'Motos03',
    base: 'https://motos03.linkportal.workers.dev',
    produtosUrl: 'https://motos03.linkportal.workers.dev/api/dados/product_items',
    categoriasUrl: 'https://motos03.linkportal.workers.dev/api/dados/product_categories',
    binding: 'API_MOTOS03', // service binding quando env tiver
  },
  kaiross01: {
    loja: 'Kaiross01',
    base: 'https://kaiross01.linkportal.workers.dev',
    produtosUrl: 'https://kaiross01.linkportal.workers.dev/api/products',
    categoriasUrl: null, // derivadas de product.category
    binding: 'API_KAIROSS01', // fetch Worker->workers.dev dá 404; binding resolve
  },
  logzz: {
    loja: 'Logzz02',
    base: 'https://logzz02.linkportal.workers.dev',
    produtosUrl: null, // sem catálogo público; só verificados
    categoriasUrl: null, // derivadas dos verificados
  },
  casapratica01: {
    loja: 'Casa Prática',
    base: 'https://casapratica01.linkportal.workers.dev',
    produtosUrl: null, // várias rotas tentadas em coletar()
    categoriasUrl: null, // derivadas do campo categoria
    binding: 'API_CASAPRATICA01',
  },
  invistatop01: {
    loja: 'InvistaTop01',
    base: 'https://invistatop01.linkportal.workers.dev',
    produtosUrl: 'https://invistatop01.linkportal.workers.dev/api/properties',
    categoriasUrl: null, // derivadas de property.type
    binding: 'API_INVISTATOP01', // idem: service binding, sem "-api"
  },
};

// Tabela nova de categorias (rodar uma vez / o sincronizarCatalogo
// executa antes dos upserts; idempotente).
const SQL_CATEGORIAS = `
create table if not exists categorias (
  id bigint generated always as identity primary key,
  fonte text not null,                  -- motos03 | kaiross01 | logzz | invistatop01
  origem_id text not null,              -- id na loja de origem (ou slug do nome)
  nome text not null,
  departamento text default '',         -- ex.: store_code do Motos03
  loja_id bigint references lojas(id),
  ativo boolean default true,
  dados jsonb default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now(),
  unique (fonte, origem_id)
);
create index if not exists categorias_loja_idx on categorias (loja_id);
`;

function numero(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function texto(v) { return String(v == null ? '' : v).trim(); }
function slug(v) {
  return texto(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

// ---------- Motos03 ----------
function mapearCategoriaMotos(cat) {
  return {
    fonte: 'motos03',
    origem_id: texto(cat && cat.id),
    nome: texto(cat && cat.name),
    departamento: texto((cat && (cat.store_code || cat.brand)) || ''),
    ativo: true,
    dados: {
      origem: 'motos03 product_categories',
      brand: (cat && cat.brand) || null,
      store_code: (cat && cat.store_code) || null,
      sort_order: numero(cat && cat.sort_order),
      channel_id: (cat && cat.channel_id) || null,
    },
  };
}

// categoriasPorId: { [id]: 'Nome' } ou { [id]: categoriaMapeada }.
function mapearProdutoMotos(item, categoriasPorId) {
  const preco = numero(item.price);
  const desconto = item.discount_enabled ? numero(item.discount_price) : null;
  const temDesconto = desconto != null && desconto > 0 &&
    preco != null && desconto < preco;
  const cat = categoriasPorId && categoriasPorId[String(item.category_id)];
  // Item sem categoria na origem (category_id nulo/órfão): categoria
  // real do departamento, nunca o brand cru ("moto"). A correção na
  // origem é a ação corrigir_categorias_orfas da motos03; aqui é
  // a rede de segurança da sincronização, com a marca em dados.
  const categoriaCorrigida = !cat;
  const categoria = (cat && (cat.nome || cat)) ||
    (String(item.store_code || '') === 'imoveis'
      ? 'Casas' : 'Eletrônicos e Acessórios');
  return {
    nome: texto(item.name),
    categoria: texto(categoria),
    preco: temDesconto ? desconto : (preco != null && preco > 0 ? preco : null),
    preco_original: temDesconto ? preco : null,
    comissao: null,
    link_checkout: 'https://e-motos.net.br/produto/' + item.id,
    condicao: '',
    fonte: 'motos03',
    origem_id: texto(item.id),
    ativo: item.status === 'active',
    dados: {
      origem: 'motos03 product_items',
      brand: item.brand || null,
      store_code: item.store_code || null,
      departamento: texto((cat && cat.departamento) || item.store_code || ''),
      category_id: item.category_id || null,
      categoria_corrigida: categoriaCorrigida || undefined,
      stock: numero(item.stock),
      status_origem: item.status || null,
      reference: item.reference || null,
    },
  };
}

// ---------- Kaiross01 ----------
function mapearCategoriaKaiross(nome, subcategorias) {
  const n = texto(typeof nome === 'object' && nome ? nome.category : nome);
  return {
    fonte: 'kaiross01',
    origem_id: slug(n),
    nome: n,
    departamento: '',
    ativo: true,
    dados: {
      origem: 'kaiross01 /api/products (campo category)',
      subcategorias: Array.isArray(subcategorias) ? subcategorias : [],
    },
  };
}

function mapearProdutoKaiross(p) {
  const preco = numero(p.price);
  const antigo = numero(p.oldPrice);
  return {
    nome: texto(p.name),
    categoria: texto(p.category),
    preco: preco != null && preco > 0 ? preco : null,
    preco_original: antigo != null && preco != null && antigo > preco ? antigo : null,
    comissao: null,
    // Sem rota pública de produto conhecida: link da loja, sem inventar.
    link_checkout: FONTES.kaiross01.base + '/',
    condicao: '',
    fonte: 'kaiross01',
    origem_id: texto(p.id),
    ativo: p.active !== false,
    dados: {
      origem: 'kaiross01 /api/products',
      sub: p.sub || null,
      stock: numero(p.stock),
      origin: p.origin || null,
      tag: p.tag || null,
      sales: numero(p.sales),
    },
  };
}

// ---------- Logzz02 (só verificados) ----------
function mapearCategoriaLogzz(categoria) {
  const n = texto(typeof categoria === 'object' && categoria
    ? categoria.categoria : categoria);
  return {
    fonte: 'logzz',
    origem_id: slug(n),
    nome: n,
    departamento: '',
    ativo: true,
    dados: { origem: 'logzz produtos verificados (sincronizar.cjs)' },
  };
}

function mapearProdutoLogzz(p) {
  return {
    nome: texto(p.nome),
    categoria: texto(p.categoria),
    preco: numero(p.preco),
    preco_original: numero(p.preco_original),
    comissao: numero(p.comissao),
    link_checkout: texto(p.link_checkout),
    condicao: texto(p.condicao),
    fonte: 'logzz',
    origem_id: texto(p.origem_id),
    ativo: p.ativo !== false,
    dados: Object.assign({}, p.dados || {}),
  };
}

// ---------- InvistaTop01 ----------
function mapearCategoriaInvista(tipo) {
  const n = texto(typeof tipo === 'object' && tipo ? tipo.type : tipo);
  return {
    fonte: 'invistatop01',
    origem_id: slug(n),
    nome: n,
    departamento: 'imóveis',
    ativo: true,
    dados: { origem: 'invistatop01 /api/properties (campo type)' },
  };
}

function mapearProdutoInvista(p) {
  const cota = numero(p.token_price);
  return {
    nome: texto(p.title),
    categoria: texto(p.type),
    // Preço promovido = valor da cota; valor total vai em dados.
    preco: cota != null && cota > 0 ? cota : null,
    preco_original: null,
    comissao: null,
    link_checkout: 'https://invista.top',
    condicao: cota != null && cota > 0 ? 'valor da cota do imóvel' : '',
    fonte: 'invistatop01',
    origem_id: texto(p.id),
    ativo: !p.status || p.status === 'active',
    dados: {
      origem: 'invistatop01 /api/properties',
      location: p.location || null,
      total_value: numero(p.total_value),
      total_tokens: numero(p.total_tokens),
      tokens_sold: numero(p.tokens_sold),
      tokens_available: numero(p.tokens_available),
      yield_annual: numero(p.yield_annual),
      status_origem: p.status || null,
    },
  };
}

// ---------- Casa Prática (loja 13; site casapratica01) ----------
// Aceita o formato genérico do framework (nome/preco/categoria) e o
// formato em inglês (name/price/category); preço em centavos só
// quando o campo diz isso (price_cents/preco_centavos).
function mapearProdutoCasaPratica(p, reservaVerificada) {
  const centavos = numero(p.price_cents != null ? p.price_cents
    : p.preco_centavos);
  const preco = centavos != null ? centavos / 100
    : numero(p.preco != null ? p.preco : p.price);
  const antigo = numero(p.preco_original != null ? p.preco_original
    : p.old_price);
  return {
    nome: texto(p.nome || p.name || p.titulo || p.title),
    categoria: texto(p.categoria || p.category),
    preco: preco != null && preco > 0 ? preco : null,
    preco_original: antigo != null && preco != null && antigo > preco
      ? antigo : null,
    comissao: numero(p.comissao),
    link_checkout: texto(p.link_checkout || p.checkout_url ||
      p.link || FONTES.casapratica01.base + '/'),
    // Site real: frete_gratis + pagamento viram a condição.
    condicao: texto(p.condicao) || [p.frete_gratis ? 'frete grátis' : '',
      p.pagamento ? 'paga ' + texto(p.pagamento) : '']
      .filter(Boolean).join(', '),
    fonte: 'casapratica01',
    // Slug é a identidade estável no site (unique lá); a reserva
    // verificada usa o slug do nome p/ cair na mesma linha.
    origem_id: texto(p.slug) ||
      (reservaVerificada ? slug(p.nome || p.name)
        : texto(p.origem_id || p.id || slug(p.nome || p.name))),
    ativo: p.ativo !== false && p.active !== false &&
      p.status !== 'inactive',
    dados: Object.assign({}, p.dados || {}, {
      origem_interna: 'Logzz02',
      site: FONTES.casapratica01.base + '/',
      reserva_verificada: Boolean(reservaVerificada),
      slug: texto(p.slug), descricao: texto(p.descricao),
      frete_gratis: p.frete_gratis != null ? Boolean(p.frete_gratis) : null,
      pagamento: texto(p.pagamento),
      stock: numero(p.estoque != null ? p.estoque : p.stock),
    }),
  };
}

function mapearCategoriaCasaPratica(categoria) {
  const n = texto(typeof categoria === 'object' && categoria
    ? categoria.categoria : categoria);
  return {
    fonte: 'casapratica01',
    origem_id: slug(n),
    nome: n,
    departamento: '',
    ativo: true,
    dados: { origem: 'casapratica01 (campo categoria)' },
  };
}

// Produtos que a Casa Prática vende hoje, só os verificados com
// preço/checkout conferidos (Aspirador e Progressiva). OAMERICAN
// FIT e Macaquinho ficam fora: sem oferta conferida, não anunciar.
function produtosCasaPraticaVerificados(produtosLogzz) {
  const verificados = produtosLogzz || PRODUTOS_LOGZZ_PADRAO;
  return verificados
    .filter((p) => p.ativo !== false && numero(p.preco) != null &&
      texto(p.link_checkout))
    .map((p) => mapearProdutoCasaPratica(p, true));
}

// ---------- sincronização ----------

function listaDe(dados, url) {
  if (Array.isArray(dados)) return dados;
  if (dados && typeof dados === 'object') {
    for (const k of ['dados', 'items', 'produtos', 'properties', 'categorias']) {
      if (Array.isArray(dados[k])) return dados[k];
    }
  }
  throw new Error('Resposta inesperada (não é lista) de ' + url);
}

async function buscarLista(fetchImpl, env, fonte, url) {
  // Worker buscando outro *.workers.dev da mesma conta recebe 404;
  // por isso Motos03/Kaiross01/InvistaTop01 vão por service binding
  // quando o env tiver (publicar.cjs grava os três bindings).
  const nomeBinding = FONTES[fonte] && FONTES[fonte].binding;
  const binding = nomeBinding && env && env[nomeBinding];
  const r = binding ? await binding.fetch(url) : await fetchImpl(url);
  if (!r || !r.ok) {
    throw new Error(fonte + ' respondeu ' + (r ? r.status : 'sem resposta') +
      ' em ' + url);
  }
  let dados;
  if (typeof r.text === 'function') {
    const t = await r.text();
    try { dados = JSON.parse(t); } catch {
      // Ex.: Kaiross devolve o HTML do Admin em rota desconhecida.
      throw new Error(fonte + ' devolveu conteúdo não-JSON (HTML?) em ' + url);
    }
  } else {
    dados = await r.json();
  }
  return listaDe(dados, url);
}

function semDuplicados(lista) {
  const porId = new Map();
  for (const x of lista) if (x.origem_id) porId.set(x.origem_id, x);
  return [...porId.values()];
}

// Coleta (fetch + mapeamento puro) de uma fonte.
async function coletar(fonte, ctx) {
  const { fetchImpl, env, produtosLogzz } = ctx;
  if (fonte === 'motos03') {
    const [itens, cats] = await Promise.all([
      buscarLista(fetchImpl, env, fonte, FONTES.motos03.produtosUrl),
      buscarLista(fetchImpl, env, fonte, FONTES.motos03.categoriasUrl),
    ]);
    const categorias = cats.map(mapearCategoriaMotos);
    const porId = {};
    for (const c of categorias) porId[c.origem_id] = c;
    return { categorias,
      produtos: itens.map((i) => mapearProdutoMotos(i, porId)) };
  }
  if (fonte === 'kaiross01') {
    const itens = await buscarLista(fetchImpl, env, fonte,
      FONTES.kaiross01.produtosUrl);
    const subs = {};
    for (const p of itens) {
      const nome = texto(p.category);
      if (!nome) continue;
      subs[nome] = subs[nome] || [];
      if (p.sub && !subs[nome].includes(p.sub)) subs[nome].push(p.sub);
    }
    return {
      categorias: Object.keys(subs).map((n) => mapearCategoriaKaiross(n, subs[n])),
      produtos: itens.map(mapearProdutoKaiross),
    };
  }
  if (fonte === 'logzz') {
    const verificados = produtosLogzz || PRODUTOS_LOGZZ_PADRAO;
    const produtos = verificados.map(mapearProdutoLogzz);
    const nomes = [...new Set(produtos.map((p) => p.categoria).filter(Boolean))];
    return { categorias: nomes.map(mapearCategoriaLogzz), produtos };
  }
  if (fonte === 'casapratica01') {
    // Site novo: tenta o catálogo público dele; se ainda não estiver
    // no ar ou não expuser produtos, usa a reserva verificada e diz
    // isso em dados (reserva_verificada) — sincronização pronta e
    // idempotente para quando o site publicar o catálogo.
    let itens = null;
    let erroSite = '';
    for (const rota of ['/api/dados/produtos?limite=5000',
        '/api/produtos', '/api/products']) {
      try {
        itens = await buscarLista(fetchImpl, env, fonte,
          FONTES.casapratica01.base + rota);
        if (itens.length) break;
        erroSite = rota + ' devolveu lista vazia';
        itens = null;
      } catch (e) { erroSite = e.message; }
    }
    const produtos = itens
      ? itens.map((p) => mapearProdutoCasaPratica(p, false))
      : produtosCasaPraticaVerificados(produtosLogzz);
    if (!produtos.length)
      throw new Error('casapratica01 sem catálogo legível (' +
        erroSite + ') e sem produtos verificados de reserva');
    const nomes = [...new Set(produtos.map((p) => p.categoria)
      .filter(Boolean))];
    return { categorias: nomes.map(mapearCategoriaCasaPratica),
      produtos };
  }
  if (fonte === 'invistatop01') {
    const itens = await buscarLista(fetchImpl, env, fonte,
      FONTES.invistatop01.produtosUrl);
    const tipos = [...new Set(itens.map((p) => texto(p.type)).filter(Boolean))];
    return {
      categorias: tipos.map(mapearCategoriaInvista),
      produtos: itens.map(mapearProdutoInvista),
    };
  }
  throw new Error('Fonte desconhecida: ' + fonte);
}

// sql no padrão do projeto: sql(env, texto, params) (sqlNeon).
// Aceita também sql(texto, params) pela aridade da função.
async function sincronizarCatalogo(opcoes) {
  const { sql, env } = opcoes || {};
  const fetchImpl = (opcoes && opcoes.fetchImpl) ||
    (typeof fetch !== 'undefined' ? fetch : null);
  if (typeof sql !== 'function') throw new Error('sincronizarCatalogo: sql é obrigatório');
  if (!fetchImpl) throw new Error('sincronizarCatalogo: fetchImpl é obrigatório');
  const exec = (textoSql, params) =>
    (sql.length >= 3 ? sql(env, textoSql, params || []) : sql(textoSql, params || []));

  const resultado = { ok: true, fontes: {}, totais: { categorias: 0, produtos: 0 },
    erros: [] };

  let categoriasOk = true;
  try {
    // Neon HTTP usa prepared statement: um comando por vez.
    for (const comando of SQL_CATEGORIAS.split(/;\s*\n/)) {
      if (comando.trim()) await exec(comando.trim() + ';', []);
    }
  } catch (e) {
    categoriasOk = false;
    resultado.erros.push({ fonte: 'categorias (DDL)', erro: e.message });
  }

  const lojaIdPorNome = {};
  try {
    for (const l of await exec('select id, nome from lojas', [])) {
      lojaIdPorNome[l.nome] = l.id;
    }
  } catch (e) {
    resultado.erros.push({ fonte: 'lojas', erro: e.message });
  }

  const fontes = (opcoes && opcoes.fontes) || Object.keys(FONTES);
  for (const fonte of fontes) {
    const resumo = { loja: (FONTES[fonte] || {}).loja || fonte, categorias: 0,
      produtos: 0, produtos_ativos: 0, ignorados: 0, por_categoria: {} };
    resultado.fontes[fonte] = resumo;
    try {
      const { categorias, produtos } = await coletar(fonte,
        { fetchImpl, env, produtosLogzz: opcoes && opcoes.produtosLogzz });
      const lojaId = lojaIdPorNome[resumo.loja] || null;

      // Upsert em LOTE (uma query por tabela/fonte via
      // jsonb_to_recordset): um upsert por linha estoura o limite de
      // subrequests do Worker (109 produtos + 61 categorias).
      if (categoriasOk) {
        const cats = semDuplicados(categorias).filter((c) => {
          if (!c.nome) { resumo.ignorados++; return false; }
          return true;
        });
        if (cats.length) {
          await exec(`
            insert into categorias (fonte, origem_id, nome, departamento, loja_id, ativo, dados)
            select x.fonte, x.origem_id, x.nome, x.departamento, x.loja_id, x.ativo, x.dados
            from jsonb_to_recordset($1::jsonb) as x(fonte text, origem_id text,
              nome text, departamento text, loja_id bigint, ativo boolean, dados jsonb)
            on conflict (fonte, origem_id) do update set
              nome=excluded.nome, departamento=excluded.departamento,
              loja_id=excluded.loja_id, ativo=excluded.ativo,
              dados=excluded.dados, atualizado_em=now()`,
            [JSON.stringify(cats.map((c) => ({
              fonte: c.fonte, origem_id: c.origem_id, nome: c.nome,
              departamento: c.departamento, loja_id: lojaId,
              ativo: c.ativo, dados: c.dados || {} })))]);
          resumo.categorias = cats.length;
        }
      }

      const prods = semDuplicados(produtos).filter((prod) => {
        if (!prod.nome) { resumo.ignorados++; return false; }
        return true;
      });
      if (prods.length) {
        await exec(`
          insert into produtos (nome, loja_id, categoria, preco, preco_original,
            comissao, link_checkout, condicao, fonte, origem_id, ativo, dados, sincronizado_em)
          select x.nome, x.loja_id, x.categoria, x.preco, x.preco_original,
            x.comissao, x.link_checkout, x.condicao, x.fonte, x.origem_id,
            x.ativo, x.dados, now()
          from jsonb_to_recordset($1::jsonb) as x(nome text, loja_id bigint,
            categoria text, preco numeric, preco_original numeric,
            comissao numeric, link_checkout text, condicao text, fonte text,
            origem_id text, ativo boolean, dados jsonb)
          on conflict (fonte, origem_id) where origem_id is not null do update set
            nome=excluded.nome, loja_id=excluded.loja_id, categoria=excluded.categoria,
            preco=excluded.preco, preco_original=excluded.preco_original,
            comissao=excluded.comissao, link_checkout=excluded.link_checkout,
            condicao=excluded.condicao, ativo=excluded.ativo, dados=excluded.dados,
            sincronizado_em=now(), atualizado_em=now()`,
          [JSON.stringify(prods.map((prod) => ({
            nome: prod.nome, loja_id: lojaId, categoria: prod.categoria,
            preco: prod.preco, preco_original: prod.preco_original,
            comissao: prod.comissao, link_checkout: prod.link_checkout,
            condicao: prod.condicao, fonte: prod.fonte,
            origem_id: prod.origem_id, ativo: prod.ativo,
            dados: prod.dados || {} })))]);
      }
      // Casa Prática com catálogo real do site: a reserva
      // verificada antiga (origem_id do fornecedor) sai do
      // catálogo unificado — produto real não duplica com reserva.
      // Só apaga linha marcada reserva_verificada fora da lista
      // real; nada mais é apagado na sincronização.
      if (fonte === 'casapratica01' && prods.length &&
          prods.every((prod) => !(prod.dados &&
            prod.dados.reserva_verificada))) {
        const idsReais = prods.map((prod) => prod.origem_id);
        await exec(`delete from produtos where fonte = 'casapratica01'
          and coalesce(dados->>'reserva_verificada', 'false') = 'true'
          and origem_id <> all($1::text[])`, [idsReais]).catch(() => []);
        await exec(`delete from categorias
          where fonte = 'casapratica01' and origem_id <> all($1::text[])`,
          [categorias.map((c) => c.origem_id)]).catch(() => []);
      }
      for (const prod of prods) {
        resumo.produtos++;
        if (prod.ativo) resumo.produtos_ativos++;
        const chave = prod.categoria || '(sem categoria)';
        resumo.por_categoria[chave] = (resumo.por_categoria[chave] || 0) + 1;
      }
    } catch (e) {
      resumo.erro = e.message;
      resultado.erros.push({ fonte, erro: e.message });
    }
    resultado.totais.categorias += resumo.categorias;
    resultado.totais.produtos += resumo.produtos;
  }
  resultado.ok = resultado.erros.length === 0;
  return resultado;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    FONTES, SQL_CATEGORIAS, sincronizarCatalogo,
    mapearCategoriaMotos, mapearProdutoMotos,
    mapearCategoriaKaiross, mapearProdutoKaiross,
    mapearCategoriaLogzz, mapearProdutoLogzz,
    mapearCategoriaInvista, mapearProdutoInvista,
    mapearCategoriaCasaPratica, mapearProdutoCasaPratica,
    produtosCasaPraticaVerificados,
  };
}
