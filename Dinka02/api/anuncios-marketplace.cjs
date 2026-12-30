// Dinka02 — publicar produto nos marketplaces a partir do catálogo.
//
// Fluxo (nada sai sem aprovação do Renato):
//   preparar (produto do espelho `produtos` -> 1 anúncio por canal,
//   estado rascunho) -> validar por canal -> enviar para aprovação
//   (aguardando_aprovacao) -> aprovar (aprovado, ou
//   pronto_sem_credencial quando falta credencial/conexão) ->
//   enviar ao canal (enviado só com id/url devolvidos pela motos03;
//   erro guarda a mensagem exata). Editar depois de aprovado
//   invalida a aprovação e volta para rascunho.
//
// Validação por canal (pré-validação local, honesta): título
// (mínimo/máximo do canal), preço do anúncio IGUAL ao preço de
// origem no espelho (centavo a centavo), estoque conhecido e
// suficiente, imagens https, categoria de origem e, no Mercado
// Livre, a categoria do canal (category_id). Shopee é SOMENTE
// LEITURA neste sistema: o anúncio pode ser preparado para ver o
// que faltaria, mas a validação bloqueia aprovação/envio sempre.
//
// Sem credencial o anúncio fica pronto e a resposta diz exatamente
// o que falta (estado real vem do assistente de credenciais /
// motos03 channel_sites, injetado como estadoCanais). O envio real
// chama a motos03 em POST /api/invoke/channel-sync com
// { acao: 'publicar-produto', canal, channel_site_id, anuncio } e
// só marca enviado se a resposta trouxer anuncio_id/id_externo/url
// — nunca finge publicação.
//
// Rotas (todas Admin; acesso direto em desenvolvimento vale,
// produção exige senha/token — padrão Renato):
//   GET    /api/dinka02/anuncios            fila + produtos + canais
//   POST   /api/dinka02/anuncios/preparar   { produto_id, canais[],
//                                             ajustes?, por_canal? }
//   PUT    /api/dinka02/anuncios/:id        editar (volta a rascunho)
//   POST   /api/dinka02/anuncios/:id/enviar-aprovacao
//   POST   /api/dinka02/anuncios/:id/aprovar   { aprovado_por? }
//   POST   /api/dinka02/anuncios/:id/devolver  { motivo? }
//   POST   /api/dinka02/anuncios/:id/revalidar
//   POST   /api/dinka02/anuncios/:id/enviar
//   DELETE /api/dinka02/anuncios/:id        (enviado não apaga)
'use strict';

const URL_MOTOS03 = 'https://motos03.linkportal.workers.dev';

const ESTADOS_ANUNCIO = ['rascunho', 'aguardando_aprovacao', 'aprovado',
  'pronto_sem_credencial', 'enviado', 'erro'];

// Regras de pré-validação por canal. Limites conservadores do que
// cada canal aceita num anúncio de produto; a palavra final é do
// canal no envio (erro dele fica guardado em ultimo_erro).
const REGRAS_CANAIS = {
  mercadolivre: { nome: 'Mercado Livre', somente_leitura: false,
    titulo_min: 10, titulo_max: 60, estoque_min: 1,
    imagens_min: 1, imagens_max: 12,
    categoria_canal_obrigatoria: true,
    categoria_canal_rotulo: 'category_id do Mercado Livre (ex.: MLBxxxx)' },
  nuvemshop: { nome: 'Nuvemshop', somente_leitura: false,
    titulo_min: 3, titulo_max: 255, estoque_min: 1,
    imagens_min: 1, imagens_max: 20,
    categoria_canal_obrigatoria: false,
    categoria_canal_rotulo: 'categoria da loja Nuvemshop' },
  bling: { nome: 'Bling (OAuth)', somente_leitura: false,
    titulo_min: 3, titulo_max: 120, estoque_min: 0,
    imagens_min: 0, imagens_max: 20, sku_obrigatorio: true,
    categoria_canal_obrigatoria: false,
    categoria_canal_rotulo: 'categoria do Bling' },
  wix: { nome: 'Wix', somente_leitura: false,
    titulo_min: 3, titulo_max: 80, estoque_min: 1,
    imagens_min: 1, imagens_max: 15,
    categoria_canal_obrigatoria: false,
    categoria_canal_rotulo: 'coleção/categoria do site Wix' },
  shopee: { nome: 'Shopee (somente leitura)', somente_leitura: true,
    titulo_min: 3, titulo_max: 120, estoque_min: 1,
    imagens_min: 1, imagens_max: 9,
    categoria_canal_obrigatoria: false,
    categoria_canal_rotulo: 'categoria da Shopee' },
};
const CANAIS_ANUNCIO = Object.keys(REGRAS_CANAIS);

const SQL_ANUNCIOS = `
create table if not exists anuncios_marketplace (
  id bigint generated always as identity primary key,
  produto_id bigint not null references produtos(id),
  canal text not null check (canal in
    ('mercadolivre','nuvemshop','bling','wix','shopee')),
  channel_site_id bigint,
  titulo text not null default '',
  descricao text not null default '',
  preco numeric,
  preco_origem numeric,
  estoque integer,
  categoria text not null default '',
  categoria_canal text not null default '',
  sku text not null default '',
  imagens jsonb not null default '[]'::jsonb,
  estado text not null default 'rascunho' check (estado in
    ('rascunho','aguardando_aprovacao','aprovado',
     'pronto_sem_credencial','enviado','erro')),
  validacao jsonb not null default '{}'::jsonb,
  falta jsonb not null default '[]'::jsonb,
  aprovado_em timestamptz,
  aprovado_por text not null default '',
  enviado_em timestamptz,
  anuncio_externo_id text not null default '',
  url_externa text not null default '',
  ultimo_erro text not null default '',
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now(),
  unique (produto_id, canal)
);
create index if not exists anuncios_marketplace_estado_idx
  on anuncios_marketplace (estado, canal);
`;

// ---------- lógica pura (testável sem banco) ----------
function numero(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function centavos(v) {
  const n = numero(v);
  return n == null ? null : Math.round(n * 100);
}
function texto(v) { return String(v == null ? '' : v).trim(); }
function moeda(v) {
  const n = numero(v);
  return n == null ? '(sem preço)'
    : 'R$ ' + n.toFixed(2).replace('.', ',');
}

function imagensDe(produto) {
  const d = (produto && produto.dados) || {};
  const brutas = [];
  for (const lista of [produto && produto.imagens, d.imagens,
      d.images, d.fotos, d.media])
    if (Array.isArray(lista)) brutas.push(...lista);
  for (const uma of [d.imagem, d.image, d.foto, d.thumbnail,
      produto && produto.imagem])
    if (uma) brutas.push(uma);
  const urls = [];
  for (const item of brutas) {
    const url = texto(typeof item === 'string' ? item
      : (item && (item.url || item.src || item.href)));
    if (url && !urls.includes(url)) urls.push(url);
  }
  return urls;
}
function estoqueDe(produto) {
  const d = (produto && produto.dados) || {};
  for (const v of [d.stock, d.estoque, produto && produto.estoque])
    if (v != null && v !== '') return numero(v);
  return null;
}
function normalizarImagens(valor) {
  if (Array.isArray(valor)) return valor.map(texto).filter(Boolean);
  if (typeof valor === 'string')
    return valor.split(/[\n,]+/).map(texto).filter(Boolean);
  return null;
}

// Monta o anúncio de um canal a partir do produto do espelho.
// ajustes (globais ou por canal) sobrescrevem campo a campo; o
// preço nasce igual ao de origem e a validação cobra isso.
function prepararAnuncio(produto, canal, ajustes) {
  const a = ajustes || {};
  const d = (produto && produto.dados) || {};
  const precoOrigem = numero(produto && produto.preco);
  const estoqueAjuste = a.estoque != null && a.estoque !== ''
    ? numero(a.estoque) : null;
  const imagensAjuste = normalizarImagens(a.imagens);
  return {
    produto_id: produto ? produto.id : null,
    canal,
    titulo: texto(a.titulo) || texto(produto && produto.nome),
    descricao: texto(a.descricao) ||
      texto(d.descricao || d.description || (produto && produto.descricao)),
    preco: a.preco != null && a.preco !== '' ? numero(a.preco)
      : precoOrigem,
    preco_origem: precoOrigem,
    estoque: estoqueAjuste != null ? estoqueAjuste : estoqueDe(produto),
    categoria: texto(a.categoria) || texto(produto && produto.categoria),
    categoria_canal: texto(a.categoria_canal) ||
      texto(d['categoria_' + canal] ||
        (d.categoria_canal && d.categoria_canal[canal])),
    sku: texto(a.sku) || texto(d.reference || d.codigo ||
      (produto && produto.origem_id)),
    imagens: imagensAjuste && imagensAjuste.length
      ? imagensAjuste : imagensDe(produto),
    estado: 'rascunho',
    dados: {
      fonte: texto(produto && produto.fonte),
      origem_id: texto(produto && produto.origem_id),
      produto_nome: texto(produto && produto.nome),
      link_origem: texto(produto && produto.link_checkout),
      condicao: texto(produto && produto.condicao),
    },
  };
}

const PROMESSAS_PROIBIDAS = ['milagre', 'emagreça', 'cura garantida',
  'renda garantida', 'fique rico', 'resultado garantido'];

function validarAnuncio(anuncio, produto) {
  const erros = [];
  const avisos = [];
  const erro = (campo, mensagem) => erros.push({ campo, mensagem });
  const canal = anuncio && anuncio.canal;
  const regra = REGRAS_CANAIS[canal];
  if (!regra) {
    erro('canal', 'Canal inválido: ' + texto(canal) +
      '. Use: ' + CANAIS_ANUNCIO.join(', ') + '.');
    return { ok: false, erros, avisos };
  }
  if (regra.somente_leitura)
    erro('canal', regra.nome + ' é somente leitura neste sistema: ' +
      'nunca publica/envia anúncio (só consultar). Este rascunho ' +
      'serve só para ver o que faltaria; ele não vai para aprovação.');
  if (!produto) erro('produto', 'Produto não encontrado no catálogo/espelho.');
  else if (produto.ativo === false)
    erro('produto', 'Produto inativo na origem (' +
      texto(produto.fonte || 'espelho') + '): reative/sincronize ' +
      'antes de anunciar.');

  const titulo = texto(anuncio.titulo);
  if (!titulo) erro('titulo', 'Título vazio: informe o título do anúncio.');
  else if (titulo.length < regra.titulo_min)
    erro('titulo', 'Título curto demais para ' + regra.nome + ': ' +
      titulo.length + ' caracteres, mínimo ' + regra.titulo_min + '.');
  else if (titulo.length > regra.titulo_max)
    erro('titulo', 'Título longo demais para ' + regra.nome + ': ' +
      titulo.length + ' caracteres, máximo ' + regra.titulo_max +
      '. Encurte o título deste canal (Editar).');
  const tituloBaixo = titulo.toLowerCase();
  for (const p of PROMESSAS_PROIBIDAS)
    if (tituloBaixo.includes(p))
      erro('titulo', 'Promessa proibida no título ("' + p +
        '"): reescreva sem promessa (contenção).');

  // Preço igual ao de origem: o espelho manda, centavo a centavo.
  const precoOrigem = produto ? numero(produto.preco)
    : numero(anuncio.preco_origem);
  const preco = numero(anuncio.preco);
  if (precoOrigem == null || precoOrigem <= 0)
    erro('preco', 'Produto sem preço verificado na origem: ' +
      'não anunciar preço até conferir na loja/checkout de origem.');
  else if (preco == null || preco <= 0)
    erro('preco', 'Preço do anúncio vazio: precisa ser o preço de ' +
      'origem, ' + moeda(precoOrigem) + '.');
  else if (centavos(preco) !== centavos(precoOrigem))
    erro('preco', 'Preço do anúncio (' + moeda(preco) +
      ') diferente do preço de origem (' + moeda(precoOrigem) +
      '): a regra é preço igual ao de origem. Corrija ou ' +
      'sincronize o catálogo se a origem mudou.');

  const estoque = anuncio.estoque == null || anuncio.estoque === ''
    ? null : numero(anuncio.estoque);
  if (estoque == null)
    erro('estoque', 'Estoque desconhecido: o espelho não trouxe ' +
      'estoque deste produto. Informe o estoque real (Editar) ' +
      'antes de aprovar — anunciar sem estoque gera cancelamento.');
  else if (!Number.isInteger(estoque) || estoque < 0)
    erro('estoque', 'Estoque precisa ser número inteiro maior ou ' +
      'igual a zero (veio: ' + texto(anuncio.estoque) + ').');
  else if (estoque < regra.estoque_min)
    erro('estoque', 'Estoque ' + estoque + ' abaixo do mínimo do ' +
      regra.nome + ' (' + regra.estoque_min + '): reponha antes ' +
      'de anunciar.');

  const imagens = normalizarImagens(anuncio.imagens) || [];
  if (imagens.length < regra.imagens_min)
    erro('imagens', 'Sem imagem: ' + regra.nome + ' exige pelo ' +
      'menos ' + regra.imagens_min + ' imagem(ns) do produto e o ' +
      'espelho não trouxe nenhuma. Cole a(s) URL(s) https da(s) ' +
      'foto(s) em Editar.');
  if (imagens.length > regra.imagens_max)
    erro('imagens', imagens.length + ' imagens: ' + regra.nome +
      ' aceita no máximo ' + regra.imagens_max + ' neste fluxo.');
  for (const url of imagens) {
    let valida = false;
    try { valida = new URL(url).protocol === 'https:'; } catch { /* inválida */ }
    if (!valida)
      erro('imagens', 'Imagem inválida (precisa ser URL https): ' + url);
  }

  if (!texto(anuncio.categoria))
    erro('categoria', 'Categoria de origem vazia: sincronize o ' +
      'catálogo ou informe a categoria (Editar).');
  if (regra.categoria_canal_obrigatoria && !texto(anuncio.categoria_canal))
    erro('categoria_canal', 'Falta a categoria do canal: informe o ' +
      regra.categoria_canal_rotulo + ' em Editar (sem isso o ' +
      regra.nome + ' recusa o anúncio).');
  else if (!texto(anuncio.categoria_canal))
    avisos.push('Sem ' + regra.categoria_canal_rotulo +
      ': o anúncio entra sem categoria do canal; informar ajuda ' +
      'a ser encontrado.');
  if (regra.sku_obrigatorio && !texto(anuncio.sku))
    erro('sku', 'Falta o código/SKU do produto, obrigatório no ' +
      regra.nome + ': informe em Editar.');
  if (!texto(anuncio.descricao))
    avisos.push('Sem descrição: o espelho não trouxe descrição. ' +
      'Descrever o produto ajuda a vender e evita pergunta/devolução.');
  const fonte = texto((anuncio.dados || {}).fonte ||
    (produto && produto.fonte));
  if (fonte === 'logzz')
    avisos.push('Produto de afiliação Logzz: só anuncie em ' +
      'marketplace se tiver estoque próprio e puder postar no ' +
      'prazo do canal (afiliado sem estoque não é anúncio próprio).');
  if (fonte === 'invistatop01')
    avisos.push('Produto da vitrine InvistaTop01 (imóvel/cota): ' +
      'confirme se faz sentido anunciar neste canal.');
  return { ok: erros.length === 0, erros, avisos };
}

// O que falta de credencial/conexão para enviar neste canal, a
// partir do registro do assistente (estadoCanais). Lista vazia =
// pode enviar. Nunca inventa: usa a falta exata da motos03.
function faltaCredencial(canal, registro, faltaMotos) {
  const regra = REGRAS_CANAIS[canal];
  const nome = regra ? regra.nome : canal;
  if (regra && regra.somente_leitura)
    return [nome + ' é somente leitura: nunca publica/envia neste ' +
      'sistema, mesmo com credencial.'];
  const falta = [];
  if (faltaMotos && faltaMotos.length) falta.push(...faltaMotos);
  if (!registro) {
    falta.push('Registro do canal ' + nome + ' em channel_sites do ' +
      'Motos03 (channel_site_id) ainda não existe/está indisponível.');
    falta.push('Credencial do ' + nome + ' no assistente de ' +
      'credenciais desta tela (um campo por vez).');
    return falta;
  }
  if (registro.tem_credencial && registro.estado_real === 'conectado')
    return falta;
  for (const f of registro.falta || [])
    if (!falta.includes(f)) falta.push(f);
  const faltando = (registro.assistente &&
    registro.assistente.faltando) || [];
  if (faltando.length) {
    const rotulos = faltando.map((chave) => {
      const campo = (registro.campos || [])
        .find((c) => c.chave === chave);
      return campo ? campo.rotulo : chave;
    });
    falta.push('Preencher no assistente de credenciais do ' + nome +
      ' (nesta tela): ' + rotulos.join('; ') + '.');
  }
  if (registro.tem_credencial && registro.estado_real !== 'conectado')
    falta.push('Testar a conexão do ' + nome + ' no assistente ' +
      '(estado atual: ' + texto(registro.estado_real ||
      'sem_credencial') + '); o envio só sai com estado conectado.');
  if (!falta.length)
    falta.push('Credencial do ' + nome + ' no assistente de ' +
      'credenciais desta tela e teste de conexão aprovado.');
  return falta;
}

function montarPayloadEnvio(anuncio) {
  return {
    acao: 'publicar-produto',
    canal: anuncio.canal,
    channel_site_id: anuncio.channel_site_id || null,
    anuncio: {
      anuncio_id: anuncio.id,
      produto_id: anuncio.produto_id,
      sku: texto(anuncio.sku),
      titulo: texto(anuncio.titulo),
      descricao: texto(anuncio.descricao),
      preco: numero(anuncio.preco),
      estoque: numero(anuncio.estoque),
      categoria: texto(anuncio.categoria),
      categoria_canal: texto(anuncio.categoria_canal),
      imagens: normalizarImagens(anuncio.imagens) || [],
      link_origem: texto((anuncio.dados || {}).link_origem),
    },
  };
}

function criarAnunciosMarketplace(deps) {
  const sql = deps && (deps.sql || deps.sqlNeon);
  if (!sql) throw new Error('criarAnunciosMarketplace precisa de { sql }');
  const fetchImpl = (deps && deps.fetchImpl) || null;
  const estadoCanais = (deps && deps.estadoCanais) || null;
  let schemaPronto = false;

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
    if (!env.ADMIN_TOKEN) throw erro(503,
      'ADMIN_TOKEN não configurado no servidor; anúncios desligados');
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cab || cab !== env.ADMIN_TOKEN)
      throw erro(401, 'Token Admin ausente ou inválido');
  }
  async function garantirSchema(env) {
    if (schemaPronto) return;
    for (const comando of SQL_ANUNCIOS.split(/;\s*\n/)
        .map((s) => s.trim()).filter(Boolean))
      await sql(env, comando, []);
    schemaPronto = true;
  }
  async function auditar(env, acao, detalhe) {
    try {
      await sql(env,
        'insert into auditoria (acao, detalhe) values ($1,$2)',
        [acao, detalhe || '']);
    } catch { /* auditoria nunca derruba a operação */ }
  }

  // Estado real das credenciais por canal (assistente/motos03).
  async function canaisReais(env) {
    if (estadoCanais) {
      const r = await estadoCanais(env);
      return { registros: (r && r.canais) || [],
        faltaMotos: (r && r.falta_motos) || [] };
    }
    if (!env.MOTOS_ADMIN_TOKEN)
      return { registros: [], faltaMotos: [
        'Secret MOTOS_ADMIN_TOKEN no Worker dinka02 (token Admin ' +
        'da motos03). Republicar com ferramentas/publicar.cjs ' +
        'grava esse secret por dentro, sem você colar nada.'] };
    try {
      const init = { method: 'GET', headers: {
        'X-Admin-Token': env.MOTOS_ADMIN_TOKEN } };
      let r;
      if (env.API_MOTOS03 && typeof env.API_MOTOS03.fetch === 'function')
        r = await env.API_MOTOS03.fetch(URL_MOTOS03 + '/api/canais/estado', init);
      else if (fetchImpl) r = await fetchImpl(URL_MOTOS03 + '/api/canais/estado', init);
      else r = await fetch(URL_MOTOS03 + '/api/canais/estado', init);
      const dados = await r.json().catch(() => ({}));
      if (!r.ok) return { registros: [], faltaMotos: [
        'motos03 respondeu HTTP ' + r.status + ' em /api/canais/estado' +
        (dados.erro ? ': ' + dados.erro : '')] };
      return { registros: dados.canais || [], faltaMotos: [] };
    } catch (e) {
      return { registros: [], faltaMotos: [
        'Falha falando com a motos03: ' + e.message] };
    }
  }
  function registroDoCanal(registros, canal) {
    const doCanal = (registros || []).filter((r) => r.canal === canal);
    return doCanal.find((r) => r.is_primary) || doCanal[0] || null;
  }

  async function buscarProduto(env, id) {
    const rows = await sql(env, 'select * from produtos where id = $1',
      [id]);
    return rows[0] || null;
  }
  async function buscarAnuncio(env, id) {
    const rows = await sql(env,
      'select * from anuncios_marketplace where id = $1', [id]);
    return rows[0] || null;
  }
  function normalizarLinha(linha) {
    if (!linha) return null;
    const a = Object.assign({}, linha);
    a.preco = numero(a.preco);
    a.preco_origem = numero(a.preco_origem);
    a.estoque = a.estoque == null ? null : numero(a.estoque);
    a.imagens = normalizarImagens(a.imagens) || [];
    a.validacao = a.validacao || {};
    a.falta = Array.isArray(a.falta) ? a.falta : [];
    a.dados = a.dados || {};
    return a;
  }
  async function inserir(env, a) {
    const rows = await sql(env,
      `insert into anuncios_marketplace
         (produto_id, canal, channel_site_id, titulo, descricao, preco,
          preco_origem, estoque, categoria, categoria_canal, sku,
          imagens, estado, validacao, falta, dados)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,
               $14::jsonb,$15::jsonb,$16::jsonb)
       returning *`,
      [a.produto_id, a.canal, a.channel_site_id || null, a.titulo,
       a.descricao, a.preco, a.preco_origem, a.estoque, a.categoria,
       a.categoria_canal, a.sku, JSON.stringify(a.imagens || []),
       a.estado, JSON.stringify(a.validacao || {}),
       JSON.stringify(a.falta || []), JSON.stringify(a.dados || {})]);
    return normalizarLinha(rows[0]);
  }
  async function gravar(env, a) {
    const rows = await sql(env,
      `update anuncios_marketplace set
         channel_site_id=$2, titulo=$3, descricao=$4, preco=$5,
         preco_origem=$6, estoque=$7, categoria=$8, categoria_canal=$9,
         sku=$10, imagens=$11::jsonb, estado=$12, validacao=$13::jsonb,
         falta=$14::jsonb, aprovado_em=$15, aprovado_por=$16,
         enviado_em=$17, anuncio_externo_id=$18, url_externa=$19,
         ultimo_erro=$20, dados=$21::jsonb, atualizado_em=now()
       where id=$1 returning *`,
      [a.id, a.channel_site_id || null, a.titulo, a.descricao, a.preco,
       a.preco_origem, a.estoque, a.categoria, a.categoria_canal,
       a.sku, JSON.stringify(a.imagens || []), a.estado,
       JSON.stringify(a.validacao || {}),
       JSON.stringify(a.falta || []), a.aprovado_em || null,
       a.aprovado_por || '', a.enviado_em || null,
       a.anuncio_externo_id || '', a.url_externa || '',
       a.ultimo_erro || '', JSON.stringify(a.dados || {})]);
    return normalizarLinha(rows[0] || a);
  }
  // Anexa a falta de credencial ao vivo (não grava): a fila sempre
  // diz exatamente o que falta hoje, não o que faltava ontem.
  function comFaltaAoVivo(anuncio, canais) {
    const reg = registroDoCanal(canais.registros, anuncio.canal);
    const falta = anuncio.estado === 'enviado' ? []
      : faltaCredencial(anuncio.canal, reg, canais.faltaMotos);
    return Object.assign({}, anuncio, {
      canal_nome: REGRAS_CANAIS[anuncio.canal]
        ? REGRAS_CANAIS[anuncio.canal].nome : anuncio.canal,
      somente_leitura: Boolean(REGRAS_CANAIS[anuncio.canal] &&
        REGRAS_CANAIS[anuncio.canal].somente_leitura),
      channel_site_id: anuncio.channel_site_id ||
        (reg && reg.channel_site_id) || null,
      credencial: reg ? { tem_credencial: Boolean(reg.tem_credencial),
        estado_real: reg.estado_real || reg.estado || 'sem_credencial' }
        : { tem_credencial: false, estado_real: 'indisponivel' },
      falta_credencial: falta,
    });
  }

  async function listar(env, filtros) {
    const rows = await sql(env,
      `select a.*, p.nome as produto_nome_atual, p.fonte as produto_fonte
         from anuncios_marketplace a
         join produtos p on p.id = a.produto_id
        order by a.atualizado_em desc, a.id desc limit 500`, []);
    let anuncios = rows.map(normalizarLinha);
    if (filtros.estado)
      anuncios = anuncios.filter((a) => a.estado === filtros.estado);
    if (filtros.canal)
      anuncios = anuncios.filter((a) => a.canal === filtros.canal);
    if (filtros.produto_id)
      anuncios = anuncios.filter((a) =>
        String(a.produto_id) === String(filtros.produto_id));
    const canais = await canaisReais(env).catch((e) => ({
      registros: [], faltaMotos: ['Estado das credenciais ' +
        'indisponível: ' + e.message] }));
    const produtos = await sql(env,
      `select id, nome, categoria, preco, fonte, origem_id, ativo, dados
         from produtos where ativo order by nome limit 500`, []);
    const resumo = { total: anuncios.length, por_estado: {}, por_canal: {},
      aguardando_aprovacao: 0, prontos_sem_credencial: 0,
      aprovados: 0, enviados: 0, com_erro_validacao: 0,
      rascunhos_validos: 0 };
    for (const a of anuncios) {
      resumo.por_estado[a.estado] = (resumo.por_estado[a.estado] || 0) + 1;
      resumo.por_canal[a.canal] = (resumo.por_canal[a.canal] || 0) + 1;
      if (a.estado === 'aguardando_aprovacao')
        resumo.aguardando_aprovacao++;
      if (a.estado === 'pronto_sem_credencial')
        resumo.prontos_sem_credencial++;
      if (a.estado === 'aprovado') resumo.aprovados++;
      if (a.estado === 'enviado') resumo.enviados++;
      const valido = a.validacao && a.validacao.ok;
      if (!valido && a.estado !== 'enviado')
        resumo.com_erro_validacao++;
      if (a.estado === 'rascunho' && valido) resumo.rascunhos_validos++;
    }
    return {
      ok: true,
      anuncios: anuncios.map((a) => comFaltaAoVivo(a, canais)),
      resumo,
      canais: CANAIS_ANUNCIO.map((canal) => {
        const reg = registroDoCanal(canais.registros, canal);
        return { canal, nome: REGRAS_CANAIS[canal].nome,
          somente_leitura: REGRAS_CANAIS[canal].somente_leitura,
          channel_site_id: (reg && reg.channel_site_id) || null,
          tem_credencial: Boolean(reg && reg.tem_credencial),
          estado_real: reg
            ? (reg.estado_real || reg.estado || 'sem_credencial')
            : 'indisponivel',
          falta: faltaCredencial(canal, reg, canais.faltaMotos) };
      }),
      produtos: produtos.map((p) => ({ id: p.id, nome: p.nome,
        categoria: p.categoria, preco: numero(p.preco),
        fonte: p.fonte, origem_id: p.origem_id,
        estoque: estoqueDe(p), imagens: imagensDe(p).length })),
      aviso: 'Nada é enviado sem aprovação. Sem credencial o ' +
        'anúncio fica pronto e a falta exata aparece por canal. ' +
        'Shopee é somente leitura: nunca publica.',
    };
  }

  async function preparar(env, corpo) {
    const produtoId = parseInt(corpo.produto_id, 10);
    if (!produtoId) throw erro(400,
      'Escolha o produto do catálogo (produto_id).');
    const canaisPedidos = [...new Set((Array.isArray(corpo.canais)
      ? corpo.canais : [corpo.canal]).map((c) =>
        texto(c).toLowerCase()).filter(Boolean))];
    if (!canaisPedidos.length) throw erro(400,
      'Escolha pelo menos um canal: ' + CANAIS_ANUNCIO.join(', ') + '.');
    for (const canal of canaisPedidos)
      if (!REGRAS_CANAIS[canal]) throw erro(400,
        'Canal inválido: ' + canal + '. Use: ' +
        CANAIS_ANUNCIO.join(', ') + '.');
    const produto = await buscarProduto(env, produtoId);
    if (!produto) throw erro(404,
      'Produto ' + produtoId + ' não encontrado no catálogo/espelho.');
    const canais = await canaisReais(env).catch(() => ({
      registros: [], faltaMotos: [] }));
    const anuncios = [];
    for (const canal of canaisPedidos) {
      const ajustes = Object.assign({}, corpo.ajustes || {},
        (corpo.por_canal || {})[canal] || {});
      const existentes = await sql(env,
        `select * from anuncios_marketplace
          where produto_id = $1 and canal = $2`,
        [produtoId, canal]);
      const existente = normalizarLinha(existentes[0]);
      if (existente && !['rascunho', 'erro'].includes(existente.estado)) {
        anuncios.push(Object.assign(comFaltaAoVivo(existente, canais), {
          reaproveitado: true,
          aviso_reaproveitado: existente.estado === 'enviado'
            ? 'Já enviado para ' + REGRAS_CANAIS[canal].nome +
              '; preparar de novo não duplica nem reenvia.'
            : 'Já existe anúncio em ' + existente.estado + ' para ' +
              REGRAS_CANAIS[canal].nome + '; mantido como está ' +
              '(edite ou devolva para refazer).' }));
        continue;
      }
      const reg = registroDoCanal(canais.registros, canal);
      const novo = prepararAnuncio(produto, canal, ajustes);
      novo.channel_site_id = (reg && reg.channel_site_id) || null;
      novo.validacao = validarAnuncio(novo, produto);
      novo.falta = faltaCredencial(canal, reg, canais.faltaMotos);
      let salvo;
      if (existente) {
        salvo = await gravar(env, Object.assign({}, existente, novo, {
          id: existente.id, estado: 'rascunho', aprovado_em: null,
          aprovado_por: '', ultimo_erro: '' }));
      } else {
        salvo = await inserir(env, novo);
      }
      anuncios.push(Object.assign(comFaltaAoVivo(salvo, canais),
        { reaproveitado: Boolean(existente) }));
    }
    await auditar(env, 'anuncio.preparar',
      produto.nome + ' -> ' + canaisPedidos.join(', '));
    return { ok: true,
      produto: { id: produto.id, nome: produto.nome,
        preco: numero(produto.preco), fonte: produto.fonte },
      anuncios,
      mensagem: 'Anúncio(s) preparado(s) em rascunho. Confira a ' +
        'validação por canal, corrija o que faltar em Editar e ' +
        'envie para aprovação — nada foi publicado.' };
  }

  async function comAnuncioEProduto(env, id) {
    const anuncio = normalizarLinha(await buscarAnuncio(env, id));
    if (!anuncio) throw erro(404, 'Anúncio ' + id + ' não encontrado.');
    const produto = await buscarProduto(env, anuncio.produto_id);
    return { anuncio, produto };
  }
  // Revalida contra o produto atual do espelho e grava a validação.
  async function revalidarEGravar(env, anuncio, produto) {
    anuncio.preco_origem = produto ? numero(produto.preco)
      : anuncio.preco_origem;
    anuncio.validacao = validarAnuncio(anuncio, produto);
    return gravar(env, anuncio);
  }

  async function editar(env, id, corpo) {
    const { anuncio, produto } = await comAnuncioEProduto(env, id);
    if (anuncio.estado === 'enviado') throw erro(409,
      'Anúncio já enviado para ' +
      REGRAS_CANAIS[anuncio.canal].nome +
      ': editar aqui não muda o anúncio no canal.');
    const eraAprovado = ['aguardando_aprovacao', 'aprovado',
      'pronto_sem_credencial'].includes(anuncio.estado);
    for (const campo of ['titulo', 'descricao', 'categoria',
        'categoria_canal', 'sku'])
      if (corpo[campo] != null) anuncio[campo] = texto(corpo[campo]);
    if (corpo.preco != null && corpo.preco !== '')
      anuncio.preco = numero(corpo.preco);
    if (corpo.estoque != null && corpo.estoque !== '')
      anuncio.estoque = numero(corpo.estoque);
    if (corpo.imagens != null)
      anuncio.imagens = normalizarImagens(corpo.imagens) || [];
    anuncio.estado = 'rascunho';
    anuncio.aprovado_em = null;
    anuncio.aprovado_por = '';
    anuncio.ultimo_erro = '';
    const salvo = await revalidarEGravar(env, anuncio, produto);
    const canais = await canaisReais(env).catch(() => ({
      registros: [], faltaMotos: [] }));
    await auditar(env, 'anuncio.editar',
      '#' + id + ' ' + anuncio.canal + ' ' + anuncio.titulo);
    return { ok: true, anuncio: comFaltaAoVivo(salvo, canais),
      mensagem: eraAprovado
        ? 'Ajustes salvos e aprovação anterior invalidada: o ' +
          'anúncio voltou para rascunho e precisa ser aprovado de novo.'
        : 'Ajustes salvos em rascunho.' };
  }

  async function enviarAprovacao(env, id) {
    const { anuncio, produto } = await comAnuncioEProduto(env, id);
    if (anuncio.estado !== 'rascunho') throw erro(409,
      'Só rascunho vai para aprovação (estado atual: ' +
      anuncio.estado + ').');
    anuncio.validacao = validarAnuncio(anuncio, produto);
    if (!anuncio.validacao.ok) {
      const salvo = await gravar(env, anuncio);
      return { status: 422, corpo: { ok: false, anuncio: salvo,
        validacao: anuncio.validacao,
        erro: 'Validação do canal barrou a aprovação: ' +
          anuncio.validacao.erros.map((e) => e.mensagem).join(' ') } };
    }
    anuncio.estado = 'aguardando_aprovacao';
    const salvo = await gravar(env, anuncio);
    const canais = await canaisReais(env).catch(() => ({
      registros: [], faltaMotos: [] }));
    return { status: 200, corpo: { ok: true,
      anuncio: comFaltaAoVivo(salvo, canais),
      mensagem: 'Na fila aguardando sua aprovação. Nada foi ' +
        'enviado ao canal.' } };
  }

  async function aprovar(env, id, corpo) {
    const { anuncio, produto } = await comAnuncioEProduto(env, id);
    if (anuncio.estado !== 'aguardando_aprovacao') throw erro(409,
      'Só anúncio aguardando aprovação pode ser aprovado (estado ' +
      'atual: ' + anuncio.estado + '). Envie para aprovação antes.');
    anuncio.validacao = validarAnuncio(anuncio, produto);
    if (!anuncio.validacao.ok) {
      const salvo = await gravar(env, anuncio);
      return { status: 422, corpo: { ok: false, anuncio: salvo,
        validacao: anuncio.validacao,
        erro: 'Não aprovei: a validação mudou contra o catálogo ' +
          'atual: ' + anuncio.validacao.erros
            .map((e) => e.mensagem).join(' ') } };
    }
    const canais = await canaisReais(env).catch((e) => ({
      registros: [], faltaMotos: [e.message] }));
    const reg = registroDoCanal(canais.registros, anuncio.canal);
    anuncio.channel_site_id = anuncio.channel_site_id ||
      (reg && reg.channel_site_id) || null;
    anuncio.falta = faltaCredencial(anuncio.canal, reg,
      canais.faltaMotos);
    anuncio.aprovado_em = new Date().toISOString();
    anuncio.aprovado_por = texto(corpo.aprovado_por) || 'Renato';
    anuncio.estado = anuncio.falta.length
      ? 'pronto_sem_credencial' : 'aprovado';
    const salvo = await gravar(env, anuncio);
    await auditar(env, 'anuncio.aprovar',
      '#' + id + ' ' + anuncio.canal + ' -> ' + anuncio.estado);
    return { status: 200, corpo: { ok: true,
      anuncio: comFaltaAoVivo(salvo, canais),
      falta: anuncio.falta,
      mensagem: anuncio.falta.length
        ? 'Aprovado e pronto, mas SEM credencial/conexão: nada foi ' +
          'enviado. Falta: ' + anuncio.falta.join(' ')
        : 'Aprovado. Use "Enviar ao canal" para publicar.' } };
  }

  async function devolver(env, id, corpo) {
    const { anuncio } = await comAnuncioEProduto(env, id);
    if (!['aguardando_aprovacao', 'aprovado',
        'pronto_sem_credencial'].includes(anuncio.estado))
      throw erro(409, 'Só anúncio na fila/aprovado pode ser ' +
        'devolvido (estado atual: ' + anuncio.estado + ').');
    anuncio.estado = 'rascunho';
    anuncio.aprovado_em = null;
    anuncio.aprovado_por = '';
    anuncio.dados = Object.assign({}, anuncio.dados,
      { devolucao: { motivo: texto(corpo.motivo),
        em: new Date().toISOString() } });
    const salvo = await gravar(env, anuncio);
    return { ok: true, anuncio: salvo,
      mensagem: 'Devolvido para rascunho. Nada foi enviado.' };
  }

  async function revalidar(env, id) {
    const { anuncio, produto } = await comAnuncioEProduto(env, id);
    if (anuncio.estado === 'enviado')
      return { ok: true, anuncio,
        mensagem: 'Já enviado; revalidar não mexe no canal.' };
    anuncio.validacao = validarAnuncio(anuncio, produto);
    let mensagem = anuncio.validacao.ok
      ? 'Validação OK contra o catálogo atual.'
      : 'Validação com problema: ' + anuncio.validacao.erros
          .map((e) => e.mensagem).join(' ');
    if (!anuncio.validacao.ok && ['aprovado',
        'pronto_sem_credencial'].includes(anuncio.estado)) {
      anuncio.estado = 'aguardando_aprovacao';
      anuncio.aprovado_em = null;
      anuncio.aprovado_por = '';
      mensagem += ' Aprovação invalidada: voltou para a fila.';
    }
    const salvo = await gravar(env, anuncio);
    const canais = await canaisReais(env).catch(() => ({
      registros: [], faltaMotos: [] }));
    return { ok: anuncio.validacao.ok,
      anuncio: comFaltaAoVivo(salvo, canais), mensagem };
  }

  async function enviar(env, id) {
    const { anuncio, produto } = await comAnuncioEProduto(env, id);
    const podeEnviar = ['aprovado', 'pronto_sem_credencial']
      .includes(anuncio.estado) ||
      (anuncio.estado === 'erro' && anuncio.aprovado_em);
    if (!podeEnviar) throw erro(409,
      'Envio barrado: o anúncio precisa estar aprovado (estado ' +
      'atual: ' + anuncio.estado + '). Fluxo: rascunho -> enviar ' +
      'para aprovação -> aprovar -> enviar.');
    anuncio.validacao = validarAnuncio(anuncio, produto);
    if (!anuncio.validacao.ok) {
      anuncio.estado = 'aguardando_aprovacao';
      anuncio.aprovado_em = null;
      anuncio.aprovado_por = '';
      const salvo = await gravar(env, anuncio);
      return { status: 422, corpo: { ok: false, enviado: false,
        anuncio: salvo, validacao: anuncio.validacao,
        erro: 'Não enviei: o catálogo mudou depois da aprovação ' +
          'e a validação barrou: ' + anuncio.validacao.erros
            .map((e) => e.mensagem).join(' ') +
          ' Voltou para a fila de aprovação.' } };
    }
    const canais = await canaisReais(env).catch((e) => ({
      registros: [], faltaMotos: [e.message] }));
    const reg = registroDoCanal(canais.registros, anuncio.canal);
    anuncio.channel_site_id = anuncio.channel_site_id ||
      (reg && reg.channel_site_id) || null;
    anuncio.falta = faltaCredencial(anuncio.canal, reg,
      canais.faltaMotos);
    if (anuncio.falta.length) {
      anuncio.estado = 'pronto_sem_credencial';
      const salvo = await gravar(env, anuncio);
      return { status: 200, corpo: { ok: false, enviado: false,
        anuncio: comFaltaAoVivo(salvo, canais),
        falta: anuncio.falta,
        mensagem: 'Pronto e aprovado, mas NÃO enviado: falta ' +
          anuncio.falta.join(' ') } };
    }
    if (!env.MOTOS_ADMIN_TOKEN) {
      anuncio.estado = 'pronto_sem_credencial';
      anuncio.falta = ['Secret MOTOS_ADMIN_TOKEN no Worker ' +
        'dinka02 (token Admin da motos03). Republicar com ' +
        'ferramentas/publicar.cjs grava esse secret por dentro.'];
      const salvo = await gravar(env, anuncio);
      return { status: 200, corpo: { ok: false, enviado: false,
        anuncio: comFaltaAoVivo(salvo, canais),
        falta: anuncio.falta,
        mensagem: 'Pronto e aprovado, mas NÃO enviado: falta ' +
          anuncio.falta.join(' ') } };
    }
    // Envio real via motos03 (quem guarda a credencial cifrada).
    const init = { method: 'POST',
      headers: { 'Content-Type': 'application/json',
        'X-Admin-Token': env.MOTOS_ADMIN_TOKEN },
      body: JSON.stringify(montarPayloadEnvio(anuncio)) };
    let resposta;
    try {
      if (env.API_MOTOS03 && typeof env.API_MOTOS03.fetch === 'function')
        resposta = await env.API_MOTOS03.fetch(
          URL_MOTOS03 + '/api/invoke/channel-sync', init);
      else if (fetchImpl)
        resposta = await fetchImpl(
          URL_MOTOS03 + '/api/invoke/channel-sync', init);
      else resposta = await fetch(
        URL_MOTOS03 + '/api/invoke/channel-sync', init);
    } catch (e) {
      anuncio.estado = 'erro';
      anuncio.ultimo_erro = 'Falha falando com a motos03: ' + e.message;
      const salvo = await gravar(env, anuncio);
      return { status: 200, corpo: { ok: false, enviado: false,
        anuncio: salvo, erro: anuncio.ultimo_erro,
        mensagem: 'Não enviado: ' + anuncio.ultimo_erro +
          ' A aprovação continua valendo; tente enviar de novo.' } };
    }
    const dados = await resposta.json().catch(() => ({}));
    const externoId = texto(dados.anuncio_id || dados.id_externo ||
      dados.external_id || dados.id);
    const urlExterna = texto(dados.url || dados.url_externa ||
      dados.link);
    if (!resposta.ok || dados.ok === false || (!externoId && !urlExterna)) {
      anuncio.estado = 'erro';
      anuncio.ultimo_erro = texto(dados.erro || dados.mensagem) ||
        (resposta.ok
          ? 'motos03 respondeu ok sem id/url do anúncio: não marco ' +
            'como enviado sem prova.'
          : 'motos03 HTTP ' + resposta.status +
            ' ao publicar no canal.');
      anuncio.falta = Array.isArray(dados.falta) ? dados.falta : [];
      const salvo = await gravar(env, anuncio);
      await auditar(env, 'anuncio.enviar.erro',
        '#' + id + ' ' + anuncio.canal + ': ' + anuncio.ultimo_erro);
      return { status: 200, corpo: { ok: false, enviado: false,
        anuncio: comFaltaAoVivo(salvo, canais),
        falta: anuncio.falta, erro: anuncio.ultimo_erro,
        mensagem: 'Não enviado: ' + anuncio.ultimo_erro +
          (anuncio.falta.length
            ? ' Falta: ' + anuncio.falta.join(' ') : '') +
          ' A aprovação continua valendo; corrija e envie de novo.' } };
    }
    anuncio.estado = 'enviado';
    anuncio.enviado_em = new Date().toISOString();
    anuncio.anuncio_externo_id = externoId;
    anuncio.url_externa = urlExterna;
    anuncio.ultimo_erro = '';
    anuncio.falta = [];
    const salvo = await gravar(env, anuncio);
    await auditar(env, 'anuncio.enviar',
      '#' + id + ' ' + anuncio.canal + ' -> ' +
      (externoId || urlExterna));
    return { status: 200, corpo: { ok: true, enviado: true,
      anuncio: comFaltaAoVivo(salvo, canais),
      mensagem: 'Anúncio enviado para ' +
        REGRAS_CANAIS[anuncio.canal].nome +
        (externoId ? ' (id ' + externoId + ')' : '') +
        (urlExterna ? ': ' + urlExterna : '') + '.' } };
  }

  // Conferir a fila inteira de uma vez (1.4.0): revalida cada anúncio
  // não enviado contra o catálogo atual. Aprovação de quem passou a
  // falhar é invalidada (volta para a fila) — mesma regra do
  // revalidar individual. Nada é enviado ao canal aqui.
  async function revalidarTodos(env) {
    const rows = await sql(env,
      `select * from anuncios_marketplace where estado <> 'enviado'
        order by id limit 500`, []);
    let validos = 0, invalidos = 0, aprovacoesInvalidadas = 0;
    const problemas = [];
    for (const linha of rows) {
      const anuncio = normalizarLinha(linha);
      const produto = await buscarProduto(env, anuncio.produto_id);
      anuncio.validacao = validarAnuncio(anuncio, produto);
      if (anuncio.validacao.ok) validos++;
      else {
        invalidos++;
        problemas.push({ id: anuncio.id, canal: anuncio.canal,
          titulo: anuncio.titulo,
          erros: anuncio.validacao.erros.map((e) => e.mensagem) });
        if (['aprovado', 'pronto_sem_credencial']
            .includes(anuncio.estado)) {
          anuncio.estado = 'aguardando_aprovacao';
          anuncio.aprovado_em = null;
          anuncio.aprovado_por = '';
          aprovacoesInvalidadas++;
        }
      }
      await gravar(env, anuncio);
    }
    await auditar(env, 'anuncio.revalidar_todos',
      rows.length + ' conferidos, ' + invalidos + ' com problema');
    return { ok: true, conferidos: rows.length, validos, invalidos,
      aprovacoes_invalidadas: aprovacoesInvalidadas, problemas,
      mensagem: rows.length + ' anúncio(s) conferidos contra o ' +
        'catálogo atual: ' + validos + ' válido(s), ' + invalidos +
        ' com problema' +
        (aprovacoesInvalidadas
          ? '; ' + aprovacoesInvalidadas + ' aprovação(ões) invalidada(s) ' +
            'voltaram para a fila' : '') +
        '. Nada foi enviado ao canal.' };
  }

  // Mandar para aprovação todos os rascunhos válidos de uma vez.
  // Isto NÃO aprova nem envia: só coloca na fila para o Renato
  // aprovar um a um (trava de aprovação intacta). Rascunho inválido
  // fica onde está, com o motivo nomeado.
  async function enviarAprovacaoTodos(env) {
    const rows = await sql(env,
      `select * from anuncios_marketplace where estado = 'rascunho'
        order by id limit 500`, []);
    let enviados = 0;
    const barrados = [];
    for (const linha of rows) {
      const anuncio = normalizarLinha(linha);
      const produto = await buscarProduto(env, anuncio.produto_id);
      anuncio.validacao = validarAnuncio(anuncio, produto);
      if (!anuncio.validacao.ok) {
        barrados.push({ id: anuncio.id, canal: anuncio.canal,
          titulo: anuncio.titulo,
          erros: anuncio.validacao.erros.map((e) => e.mensagem) });
        await gravar(env, anuncio);
        continue;
      }
      anuncio.estado = 'aguardando_aprovacao';
      await gravar(env, anuncio);
      enviados++;
    }
    await auditar(env, 'anuncio.enviar_aprovacao_todos',
      enviados + ' para a fila, ' + barrados.length + ' barrados');
    return { ok: true, enviados_para_aprovacao: enviados, barrados,
      mensagem: enviados + ' rascunho(s) válido(s) foram para a fila ' +
        'aguardando sua aprovação' +
        (barrados.length
          ? '; ' + barrados.length + ' barrado(s) pela validação ' +
            '(veja o motivo na fila)' : '') +
        '. Nada foi aprovado nem enviado ao canal.' };
  }

  async function excluir(env, id) {
    const { anuncio } = await comAnuncioEProduto(env, id);
    if (anuncio.estado === 'enviado') throw erro(409,
      'Anúncio enviado não apaga por aqui (o anúncio no canal ' +
      'continuaria no ar sem registro).');
    await sql(env,
      'delete from anuncios_marketplace where id = $1 returning id',
      [id]);
    return { ok: true, mensagem: 'Anúncio #' + id + ' (' +
      anuncio.canal + ') apagado da fila.' };
  }

  async function tratar(req, env) {
    const url = new URL(req.url);
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    if (!caminho.startsWith('/api/dinka02/anuncios')) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      exigirAdmin(req, env);
      await garantirSchema(env);
      const corpo = req.method === 'GET' || req.method === 'DELETE'
        ? {} : await req.json().catch(() => ({}));
      if (caminho === '/api/dinka02/anuncios' && req.method === 'GET')
        return json(200, await listar(env, {
          estado: url.searchParams.get('estado') || '',
          canal: url.searchParams.get('canal') || '',
          produto_id: url.searchParams.get('produto_id') || '' }));
      if (caminho === '/api/dinka02/anuncios/preparar' &&
          req.method === 'POST')
        return json(201, await preparar(env, corpo));
      if (caminho === '/api/dinka02/anuncios/revalidar-todos' &&
          req.method === 'POST')
        return json(200, await revalidarTodos(env));
      if (caminho === '/api/dinka02/anuncios/enviar-aprovacao-todos' &&
          req.method === 'POST')
        return json(200, await enviarAprovacaoTodos(env));
      const m = caminho.match(
        /^\/api\/dinka02\/anuncios\/(\d+)(?:\/(enviar-aprovacao|aprovar|devolver|revalidar|enviar))?$/);
      if (m) {
        const id = Number(m[1]);
        const acao = m[2] || '';
        if (!acao && req.method === 'PUT')
          return json(200, await editar(env, id, corpo));
        if (!acao && req.method === 'DELETE')
          return json(200, await excluir(env, id));
        if (acao && req.method === 'POST') {
          const r = acao === 'enviar-aprovacao'
            ? await enviarAprovacao(env, id)
            : acao === 'aprovar' ? await aprovar(env, id, corpo)
            : acao === 'devolver'
              ? { status: 200, corpo: await devolver(env, id, corpo) }
            : acao === 'revalidar'
              ? { status: 200, corpo: await revalidar(env, id) }
            : await enviar(env, id);
          return json(r.status, r.corpo);
        }
      }
      return json(404, { erro: 'Rota de anúncios não encontrada: ' +
        caminho });
    } catch (e) {
      return json(e.status || 500,
        { erro: e.message || 'Erro interno' });
    }
  }

  return { tratar, listar, preparar, editar, enviarAprovacao,
    aprovar, devolver, revalidar, enviar, excluir,
    revalidarTodos, enviarAprovacaoTodos };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { criarAnunciosMarketplace, REGRAS_CANAIS,
    CANAIS_ANUNCIO, ESTADOS_ANUNCIO, SQL_ANUNCIOS, prepararAnuncio,
    validarAnuncio, faltaCredencial, montarPayloadEnvio,
    imagensDe, estoqueDe };
}
