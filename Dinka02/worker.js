// dinka02-api Worker 0.2.0 — gerado por ferramentas/gerar-worker.cjs. Não edite aqui.
const __neon = (() => {
// Cliente Neon Postgres via endpoint SQL HTTP — sem dependências.
// Mesmo código no Node local e no Cloudflare Worker.
// A connection string vem só do ambiente/secret (DATABASE_URL):
// nunca no código, nunca no chat, nunca em log.
'use strict';

async function sqlNeon(env, query, params) {
  if (!env || !env.DATABASE_URL) {
    throw Object.assign(new Error('DATABASE_URL não configurada no servidor'), { status: 503 });
  }
  const u = new URL(env.DATABASE_URL);
  const r = await fetch('https://' + u.host + '/sql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Neon-Connection-String': env.DATABASE_URL },
    body: JSON.stringify({ query, params: params || [] }),
  });
  const texto = await r.text();
  let dados = null;
  try { dados = JSON.parse(texto); } catch { /* resposta não-JSON */ }
  if (!r.ok) {
    const msg = (dados && (dados.message || dados.error)) || ('Neon HTTP ' + r.status);
    throw Object.assign(new Error(msg), { status: 502 });
  }
  return (dados && dados.rows) || [];
}


return { sqlNeon };
})();
const __configurar = (() => {
// Admin de Configurações — padrão Renato.
// Ele coloca cada chave na tela, uma por vez; o sistema guarda na tabela
// `configurar` do projeto Neon DESTE projeto (criptografada AES-256-GCM
// quando há CHAVE_INTERNA no servidor) e usa internamente: gravar secrets
// no Cloudflare, conectar no Neon etc. Valor nunca volta para a tela,
// nunca vai para o chat, nunca aparece em cartão de aprovação.
//
// Rotas:
//   GET  /api/configurar          -> catálogo + estado (só configurada/não)
//   POST /api/configurar          -> { nome, valor } salva UMA chave
//   POST /api/configurar/aplicar  -> grava DATABASE_URL/ADMIN_TOKEN como
//                                    secrets do Worker via API Cloudflare
//
// Acesso: exige token Admin quando ADMIN_TOKEN existe no servidor ou já
// foi salvo na configurar. Sem nenhum token ainda (primeira vez), entra
// em modo inicial: permite salvar as primeiras chaves e depois trava.
'use strict';

const CATALOGO = [
  { letra: 'A', nome: 'ADMIN_TOKEN', segredo: true,
    rotulo: 'Token do Admin — a senha que libera gravar dados neste projeto',
    ondePegar: 'Você inventa um token forte (só você sabe) e cola aqui',
    link: null },
  { letra: 'B', nome: 'DATABASE_URL', segredo: true,
    rotulo: 'Endereço do banco de dados Neon deste projeto',
    ondePegar: 'Neon → projeto deste sistema → Connect → copiar a connection string',
    link: 'https://console.neon.tech' },
  { letra: 'C', nome: 'NEON_API_KEY', segredo: true,
    rotulo: 'Chave da conta Neon — serve para criar/alterar bancos e tabelas',
    ondePegar: 'Neon → Account settings → API keys → Create new API key',
    link: 'https://console.neon.tech' },
  { letra: 'D', nome: 'CLOUDFLARE_API_TOKEN', segredo: true,
    rotulo: 'Chave da conta Cloudflare — serve para publicar o site e gravar os segredos automaticamente',
    ondePegar: 'Cloudflare → My Profile → API Tokens → Create Token → permissão Workers Scripts: Edit',
    link: 'https://dash.cloudflare.com/profile/api-tokens' },
  { letra: 'E', nome: 'CLOUDFLARE_ACCOUNT_ID', segredo: false,
    rotulo: 'Número da conta Cloudflare — não é senha, só identifica a conta',
    ondePegar: 'Cloudflare → Workers & Pages → coluna da direita mostra o Account ID',
    link: 'https://dash.cloudflare.com' },
  { letra: 'F', nome: 'PASTA_BACKUP', segredo: false,
    rotulo: 'Pasta de backup na sua máquina',
    ondePegar: 'Caminho da pasta, ex.: C:\\Dados\\...\\_Bak',
    link: null },
];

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

// ---- criptografia AES-256-GCM (WebCrypto: Node 20+ e Worker) ----
// Material da chave: CHAVE_INTERNA do servidor quando existe; senão a
// própria DATABASE_URL (que já é secret do Worker/ambiente e é quem
// dá acesso à tabela). Assim projeto novo nasce com os valores
// criptografados sem ninguém precisar inventar/cadastrar outra chave:
// quem tem a connection string (Renato no Neon, o Worker no secret)
// consegue abrir; quem só lê a tabela por outro caminho, não.
async function chaveCrypto(env) {
  const segredo = (env && (env.CHAVE_INTERNA || env.CONFIG_SECRET)) ||
    (env && env.DATABASE_URL);
  if (!segredo) return null;
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(segredo));
  return crypto.subtle.importKey('raw', hash, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function criptografar(env, texto) {
  const k = await chaveCrypto(env);
  if (!k) return texto;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cifrado = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(texto));
  return 'enc:v1:' + b64(iv) + ':' + b64(cifrado);
}
async function descriptografar(env, guardado) {
  if (!guardado || !String(guardado).startsWith('enc:v1:')) return guardado;
  const k = await chaveCrypto(env);
  if (!k) throw erro(503, 'Chave guardada criptografada, mas CHAVE_INTERNA/DATABASE_URL não está no servidor');
  const [, , ivB64, dadosB64] = String(guardado).split(':');
  const claro = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: deB64(ivB64) }, k, deB64(dadosB64));
  return new TextDecoder().decode(claro);
}

// ---- loja SQL na tabela configurar (adapta às colunas existentes) ----
function lojaSql(sql) {
  let colunas = null;
  async function detectar(env) {
    if (colunas) return colunas;
    await sql(env, 'create table if not exists configurar (chave text primary key, valor text, atualizado_em timestamptz default now())', []);
    const rows = await sql(env,
      "select column_name from information_schema.columns where table_schema='public' and table_name='configurar'", []);
    const nomes = rows.map((r) => r.column_name);
    const chave = ['chave', 'nome', 'key', 'item'].find((c) => nomes.includes(c));
    const valor = ['valor', 'value', 'conteudo'].find((c) => nomes.includes(c));
    if (!chave || !valor) throw erro(502, 'Tabela configurar sem colunas de chave/valor reconhecidas: ' + nomes.join(', '));
    colunas = { chave, valor };
    return colunas;
  }
  return {
    async listar(env) {
      const c = await detectar(env);
      const rows = await sql(env, `select ${c.chave} as k, ${c.valor} as v from configurar`, []);
      return new Map(rows.map((r) => [r.k, r.v]));
    },
    async salvar(env, nome, valor) {
      const c = await detectar(env);
      const existe = await sql(env, `select 1 as ok from configurar where ${c.chave} = $1`, [nome]);
      if (existe.length) await sql(env, `update configurar set ${c.valor} = $2 where ${c.chave} = $1`, [nome, valor]);
      else await sql(env, `insert into configurar (${c.chave}, ${c.valor}) values ($1, $2)`, [nome, valor]);
    },
  };
}

function criarConfigurar(opcoes) {
  const loja = opcoes.loja; // { listar(env)->Map, salvar(env,nome,valor) }
  const fetchImpl = opcoes.fetchImpl || fetch;
  const workerNome = opcoes.workerNome || null;
  const catalogo = opcoes.catalogo || CATALOGO;

  async function valores(env) { // uso INTERNO apenas; nunca devolver na tela
    const bruto = await loja.listar(env);
    const saida = {};
    for (const [k, v] of bruto) if (v) saida[k] = await descriptografar(env, v);
    return saida;
  }

  async function exigirAcesso(req, env) {
    const guardados = await valores(env).catch(() => ({}));
    const token = env.ADMIN_TOKEN || guardados.ADMIN_TOKEN;
    if (!token) return 'inicial'; // primeira vez: ainda sem token, libera e depois trava
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (cab !== token) throw erro(401, 'Token Admin ausente ou inválido');
    return 'admin';
  }

  async function aplicar(env) {
    const v = await valores(env);
    const faltando = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'DATABASE_URL', 'ADMIN_TOKEN']
      .filter((n) => !v[n]);
    if (faltando.length) throw erro(400, 'Faltam chaves na Configurar para aplicar: ' + faltando.join(', '));
    if (!workerNome) throw erro(400, 'Nome do Worker não definido neste projeto');
    const feitos = [];
    for (const nome of ['DATABASE_URL', 'ADMIN_TOKEN']) {
      const r = await fetchImpl(
        `https://api.cloudflare.com/client/v4/accounts/${v.CLOUDFLARE_ACCOUNT_ID}/workers/scripts/${workerNome}/secrets`,
        { method: 'PUT',
          headers: { Authorization: 'Bearer ' + v.CLOUDFLARE_API_TOKEN, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: nome, text: v[nome], type: 'secret_text' }) });
      const dados = await r.json().catch(() => ({}));
      if (!r.ok || dados.success === false) {
        const msg = (dados.errors && dados.errors[0] && dados.errors[0].message) || ('Cloudflare HTTP ' + r.status);
        throw erro(502, 'Cloudflare recusou gravar ' + nome + ': ' + msg +
          ' (confira se o token D está válido e com permissão Workers Scripts: Edit)');
      }
      feitos.push(nome);
    }
    return feitos;
  }

  async function tratar(req, env) {
    const caminho = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    if (!caminho.startsWith('/api/configurar')) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      const modo = await exigirAcesso(req, env);
      if (req.method === 'GET' && caminho === '/api/configurar') {
        const bruto = await loja.listar(env);
        return json(200, { modo, worker: workerNome, chaves: catalogo.map((c) => ({
          letra: c.letra, nome: c.nome, rotulo: c.rotulo, ondePegar: c.ondePegar,
          link: c.link, segredo: c.segredo, configurada: Boolean(bruto.get(c.nome)),
        })) });
      }
      if (req.method === 'POST' && caminho === '/api/configurar') {
        const corpo = await req.json().catch(() => ({}));
        const def = catalogo.find((c) => c.nome === corpo.nome);
        if (!def) return json(400, { erro: 'Chave desconhecida: ' + corpo.nome });
        const valor = String(corpo.valor || '').trim();
        if (!valor) return json(400, { erro: 'Cole o valor da chave ' + def.letra + ') ' + def.nome + ' antes de salvar' });
        await loja.salvar(env, def.nome, def.segredo ? await criptografar(env, valor) : valor);
        return json(200, { ok: true, nome: def.nome, configurada: true,
          mensagem: def.letra + ') ' + def.nome + ' salva na tabela Configurar deste projeto.' });
      }
      if (req.method === 'POST' && caminho === '/api/configurar/aplicar') {
        const feitos = await aplicar(env);
        return json(200, { ok: true, aplicados: feitos,
          mensagem: 'Segredos gravados no Cloudflare (' + feitos.join(', ') + '). A API já usa os valores novos.' });
      }
      return json(404, { erro: 'Rota não encontrada: ' + caminho });
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }

  return { tratar, aplicar, valores, CATALOGO: catalogo };
}


return { criarConfigurar, lojaSql };
})();
const __nucleo = (() => {
// Núcleo de API comum a todos os projetos — sem dependências.
// Mesmo código no Node local e no Cloudflare Worker; banco Neon Postgres
// via endpoint SQL HTTP (api/neon.cjs). Segredos só do ambiente/secret:
// DATABASE_URL e ADMIN_TOKEN. Nunca no código, nunca no chat.
//
// Uso:
//   const { criarApi } = require('./nucleo.cjs');
//   const api = criarApi({ servico: 'meu-projeto-api', versao: '0.1.0',
//     tabelas: ['produtos','categorias','settings'],
//     publicas: ['produtos','categorias','settings'] });
//   // local: servidor.cjs  |  nuvem: montarWorker() em servidor.cjs
//
// Regras fixas do padrão Renato:
// - leitura pública só das tabelas em `publicas`; resto exige token Admin
// - escrita só com token Admin; sem ADMIN_TOKEN no servidor, escrita desligada
// - tabelas de chaves (configurar/configuracoes) bloqueadas com 403
// - campos desconhecidos caem em `dados` JSONB, quando a coluna existe
// - settings público nunca devolve chave com cara de segredo
'use strict';

function criarApi(config) {
  const VERSAO = config.versao || '0.1.0';
  const SERVICO = config.servico || 'api';
  const TABELAS = new Set(config.tabelas || []);
  const PUBLICAS = new Set(config.publicas || []);
  const BLOQUEADAS = new Set(config.bloqueadas || ['configurar', 'configuracoes']);

  const IDENT = /^[a-z_][a-z0-9_]*$/;
  const cacheColunas = new Map();

  function json(status, corpo) {
    return new Response(JSON.stringify(corpo), {
      status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      },
    });
  }


  async function colunas(env, tabela) {
    if (cacheColunas.has(tabela)) return cacheColunas.get(tabela);
    const rows = await sql(env,
      'select column_name from information_schema.columns where table_schema = $1 and table_name = $2',
      ['public', tabela]);
    const cols = new Set(rows.map((r) => r.column_name));
    if (cols.size) cacheColunas.set(tabela, cols);
    return cols;
  }

  function ehAdmin(req, env) {
    if (!env.ADMIN_TOKEN) return false;
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    return cab !== '' && cab === env.ADMIN_TOKEN;
  }

  function exigirAdmin(req, env) {
    if (!env.ADMIN_TOKEN) throw Object.assign(new Error('ADMIN_TOKEN não configurado no servidor; escrita desligada'), { status: 503 });
    if (!ehAdmin(req, env)) throw Object.assign(new Error('Token Admin ausente ou inválido'), { status: 401 });
  }

  function validarTabela(tabela) {
    if (BLOQUEADAS.has(tabela)) throw Object.assign(new Error('Tabela bloqueada'), { status: 403 });
    if (!TABELAS.has(tabela)) throw Object.assign(new Error('Tabela não encontrada: ' + tabela), { status: 404 });
  }

  function validarColuna(cols, col) {
    if (!IDENT.test(col) || !cols.has(col)) {
      throw Object.assign(new Error('Coluna inválida: ' + col), { status: 400 });
    }
  }

  // Separa campos conhecidos (colunas) dos dinâmicos (vão para `dados` JSONB).
  function separar(cols, dados) {
    const conhecidos = {};
    const extras = {};
    for (const [k, v] of Object.entries(dados || {})) {
      if (k === 'dados' && v && typeof v === 'object') Object.assign(extras, v);
      else if (cols.has(k)) conhecidos[k] = v;
      else extras[k] = v;
    }
    if (Object.keys(extras).length && cols.has('dados')) conhecidos.dados = JSON.stringify(extras);
    return conhecidos;
  }

  async function consultar(env, tabela, op) {
    const cols = await colunas(env, tabela);
    if (!cols.size) throw Object.assign(new Error('Tabela sem colunas no banco: ' + tabela), { status: 502 });
    let selecao = '*';
    if (op.columns && op.columns !== '*') {
      const lista = String(op.columns).split(',').map((c) => c.trim()).filter(Boolean);
      lista.forEach((c) => validarColuna(cols, c));
      selecao = lista.join(', ');
    }
    const onde = [];
    const params = [];
    const add = (trecho, valor) => { params.push(valor); onde.push(trecho.replace('?', '$' + params.length)); };
    for (const [col, val] of Object.entries(op.eq || {})) {
      validarColuna(cols, col);
      if (val === null) onde.push(col + ' is null');
      else add(col + ' = ?', val);
    }
    if (op.ilike) {
      validarColuna(cols, op.ilike.column);
      add(op.ilike.column + ' ilike ?', op.ilike.value);
    }
    if (op.in && Array.isArray(op.in.values) && op.in.values.length) {
      validarColuna(cols, op.in.column);
      const marcas = op.in.values.map((v) => { params.push(v); return '$' + params.length; });
      onde.push(op.in.column + ' in (' + marcas.join(', ') + ')');
    }
    // settings público nunca vaza chave com cara de segredo.
    if (tabela === 'settings' && !op.admin) {
      onde.push("key !~* '(secret|token|senha|password|api[_-]?key|chave)'");
    }
    let query = 'select ' + selecao + ' from ' + tabela;
    if (onde.length) query += ' where ' + onde.join(' and ');
    if (op.order) {
      validarColuna(cols, op.order);
      query += ' order by ' + op.order + (op.ascending === false ? ' desc' : ' asc');
    }
    const limite = Math.min(Math.max(parseInt(op.limit, 10) || 1000, 1), 5000);
    query += ' limit ' + limite;
    return sql(env, query, params);
  }

  async function inserir(env, tabela, dados) {
    const cols = await colunas(env, tabela);
    const linhas = Array.isArray(dados) ? dados : [dados];
    const saida = [];
    for (const linha of linhas) {
      const campos = separar(cols, linha);
      const nomes = Object.keys(campos);
      if (!nomes.length) throw Object.assign(new Error('Nada para inserir'), { status: 400 });
      const marcas = nomes.map((_, i) => '$' + (i + 1));
      const rows = await sql(env,
        'insert into ' + tabela + ' (' + nomes.join(', ') + ') values (' + marcas.join(', ') + ') returning *',
        nomes.map((n) => campos[n]));
      saida.push(rows[0]);
    }
    return saida;
  }

  async function atualizar(env, tabela, dados, match) {
    const cols = await colunas(env, tabela);
    const campos = separar(cols, dados);
    const nomes = Object.keys(campos);
    const chaves = Object.keys(match || {});
    if (!nomes.length) throw Object.assign(new Error('Nada para atualizar'), { status: 400 });
    if (!chaves.length) throw Object.assign(new Error('Atualização sem filtro é proibida'), { status: 400 });
    chaves.forEach((c) => validarColuna(cols, c));
    const params = nomes.map((n) => campos[n]);
    const sets = nomes.map((n, i) => n + ' = $' + (i + 1));
    if (cols.has('updated_at') && !nomes.includes('updated_at')) sets.push('updated_at = now()');
    const onde = chaves.map((c) => { params.push(match[c]); return c + ' = $' + params.length; });
    return sql(env,
      'update ' + tabela + ' set ' + sets.join(', ') + ' where ' + onde.join(' and ') + ' returning *',
      params);
  }

  async function excluir(env, tabela, match) {
    const cols = await colunas(env, tabela);
    const chaves = Object.keys(match || {});
    if (!chaves.length) throw Object.assign(new Error('Exclusão sem filtro é proibida'), { status: 400 });
    chaves.forEach((c) => validarColuna(cols, c));
    const params = [];
    const onde = chaves.map((c) => { params.push(match[c]); return c + ' = $' + params.length; });
    return sql(env, 'delete from ' + tabela + ' where ' + onde.join(' and ') + ' returning *', params);
  }

  async function tratar(req, env) {
    const url = new URL(req.url);
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      if (caminho === '/api/versao') return json(200, { versao: VERSAO, servico: SERVICO });
      if (caminho === '/api/health') {
        let banco = 'sem DATABASE_URL';
        if (env.DATABASE_URL) {
          try { await sql(env, 'select 1 as ok', []); banco = 'neon conectado'; }
          catch (e) { banco = 'erro: ' + e.message; }
        }
        return json(200, { ok: true, versao: VERSAO, database: banco, escrita: env.ADMIN_TOKEN ? 'com token Admin' : 'desligada (sem ADMIN_TOKEN)' });
      }

      const mDados = caminho.match(/^\/api\/dados\/([a-z_][a-z0-9_]*)$/);
      const mInvoke = caminho.match(/^\/api\/invoke\/([a-z0-9-]+)$/);

      if (mInvoke) {
        // Edge Functions do Supabase viram rotas aqui uma a uma (ver MIGRACAO-NEON.md).
        return json(501, { erro: 'Função ainda não migrada para a API Neon: ' + mInvoke[1] });
      }
      if (!mDados) return json(404, { erro: 'Rota não encontrada: ' + caminho });

      const tabela = mDados[1];
      validarTabela(tabela);
      const corpo = req.method === 'GET' ? {} : await req.json().catch(() => ({}));

      if (req.method === 'GET' || corpo.acao === 'select') {
        const admin = ehAdmin(req, env);
        if (!PUBLICAS.has(tabela) && !admin) {
          throw Object.assign(new Error('Leitura desta tabela exige token Admin'), { status: 401 });
        }
        const op = Object.assign({}, corpo, { admin });
        if (req.method === 'GET') {
          op.eq = {};
          for (const [k, v] of url.searchParams.entries()) {
            if (k === 'ordem') op.order = v;
            else if (k === 'limite') op.limit = v;
            else if (k === 'colunas') op.columns = v;
            else op.eq[k] = v;
          }
        }
        const rows = await consultar(env, tabela, op);
        return json(200, corpo.maybeSingle ? (rows[0] || null) : rows);
      }

      exigirAdmin(req, env);
      if (corpo.acao === 'insert') return json(200, await inserir(env, tabela, corpo.dados));
      if (corpo.acao === 'update') return json(200, await atualizar(env, tabela, corpo.dados, corpo.match));
      if (corpo.acao === 'delete') return json(200, await excluir(env, tabela, corpo.match));
      return json(400, { erro: 'Ação inválida. Use select, insert, update ou delete.' });
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }

  async function sql(env, query, params) {
    if (!env.DATABASE_URL) throw Object.assign(new Error('DATABASE_URL não configurada no servidor'), { status: 503 });
    const u = new URL(env.DATABASE_URL);
    const r = await fetch('https://' + u.host + '/sql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Neon-Connection-String': env.DATABASE_URL },
      body: JSON.stringify({ query, params: params || [] }),
    });
    const texto = await r.text();
    let dados = null;
    try { dados = JSON.parse(texto); } catch { /* não-JSON */ }
    if (!r.ok) {
      const msg = (dados && (dados.message || dados.error)) || ('Neon HTTP ' + r.status);
      throw Object.assign(new Error(msg), { status: 502 });
    }
    return (dados && dados.rows) || [];
  }

  return { tratar, VERSAO, TABELAS, PUBLICAS };
}


return { criarApi };
})();
const __orq = (() => {
// Orquestrador de Publicações do Dinka02 — lógica pura, sem dependências.
// Uma publicação nasce uma vez e é adaptada para cada canal (rede social,
// marketplace, site). Regras fixas do Renato:
// - NADA é postado sem aprovação dele. Sem aprovação, a publicação não
//   sai de "aguardando_aprovacao" e o pacote por canal não é gerado.
// - Mesmo aprovada, o Dinka02 só PREPARA o pacote de cada canal
//   (estado "preparada_sem_postar"). Postar de verdade exige canal
//   vinculado E aprovação registrada para aquele canal.
// - Contenção integrada: conta nova/aquecendo não recebe link de venda,
//   preço da publicação tem de ser o do checkout, sem promessa proibida,
//   sem repetição em massa do mesmo texto.
// Mesmo código no Node local, no Worker e (espelhado) na prévia da tela.
'use strict';

const REGRAS_CANAL = {
  facebook:    { rotulo: 'Facebook',    limiteTexto: 2000, limiteTitulo: 120, aceitaLink: true,  hashtags: 3 },
  instagram:   { rotulo: 'Instagram',   limiteTexto: 2200, limiteTitulo: 120, aceitaLink: false, hashtags: 10 },
  tiktok:      { rotulo: 'TikTok',      limiteTexto: 2200, limiteTitulo: 100, aceitaLink: false, hashtags: 8 },
  youtube:     { rotulo: 'YouTube',     limiteTexto: 5000, limiteTitulo: 100, aceitaLink: true,  hashtags: 5 },
  whatsapp:    { rotulo: 'WhatsApp',    limiteTexto: 1000, limiteTitulo: 80,  aceitaLink: true,  hashtags: 0 },
  email:       { rotulo: 'E-mail',      limiteTexto: 5000, limiteTitulo: 90,  aceitaLink: true,  hashtags: 0 },
  marketplace: { rotulo: 'Marketplace', limiteTexto: 2000, limiteTitulo: 120, aceitaLink: false, hashtags: 0 },
  site:        { rotulo: 'Site',        limiteTexto: 8000, limiteTitulo: 140, aceitaLink: true,  hashtags: 0 },
};

const ESTADOS_PUBLICACAO = [
  'rascunho', 'aguardando_aprovacao', 'aprovada', 'agendada',
  'preparada_sem_postar', 'publicada', 'erro', 'bloqueada', 'cancelada',
];

// Transições permitidas. Repare: não existe caminho de rascunho direto
// para publicada — aprovação é etapa obrigatória e separada.
const TRANSICOES = {
  rascunho: ['aguardando_aprovacao', 'cancelada'],
  aguardando_aprovacao: ['aprovada', 'rascunho', 'cancelada'],
  aprovada: ['agendada', 'preparada_sem_postar', 'cancelada'],
  agendada: ['preparada_sem_postar', 'aprovada', 'cancelada'],
  preparada_sem_postar: ['publicada', 'erro', 'bloqueada', 'cancelada'],
  publicada: [],
  erro: ['preparada_sem_postar', 'cancelada'],
  bloqueada: ['rascunho', 'cancelada'],
  cancelada: [],
};

function podeTransitar(de, para) {
  return (TRANSICOES[de] || []).includes(para);
}

function transitar(publicacao, para, quem) {
  const de = publicacao.estado || 'rascunho';
  if (!podeTransitar(de, para)) {
    throw Object.assign(
      new Error('Transição não permitida: ' + de + ' → ' + para +
        (para === 'publicada' || para === 'preparada_sem_postar'
          ? ' (sem aprovação do Renato nada é preparado nem postado)' : '')),
      { status: 409 });
  }
  if ((para === 'preparada_sem_postar' || para === 'publicada') &&
      !publicacao.aprovada_em) {
    throw Object.assign(
      new Error('Publicação sem aprovação registrada: nada sai sem o Renato aprovar'),
      { status: 409 });
  }
  return Object.assign({}, publicacao, {
    estado: para,
    aprovada_em: para === 'aprovada' ? new Date().toISOString() : publicacao.aprovada_em,
    aprovada_por: para === 'aprovada' ? (quem || 'Renato') : publicacao.aprovada_por,
  });
}

const PROMESSAS_PROIBIDAS = [
  'emagreça', 'emagrece', 'emagreca', 'cura ', 'milagre', 'garantido 100%',
  'renda garantida', 'fique rico', 'antes e depois',
];

function cortar(texto, limite) {
  const t = String(texto || '').trim();
  if (t.length <= limite) return t;
  return t.slice(0, Math.max(0, limite - 1)).trimEnd() + '…';
}

function hashtagsDe(publicacao, maximo) {
  const brutas = []
    .concat(publicacao.hashtags || [])
    .concat(String(publicacao.categoria || '').split(/\s+/))
    .map((h) => String(h).normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-zA-Z0-9]/g, '').toLowerCase())
    .filter((h) => h.length > 2);
  return [...new Set(brutas)].slice(0, maximo).map((h) => '#' + h);
}

// Adapta UMA publicação para UM canal. Devolve o pacote pronto para
// revisão/aprovação — nunca posta nada.
function adaptar(publicacao, canal) {
  const tipo = canal.tipo || 'site';
  const regra = REGRAS_CANAL[tipo] || REGRAS_CANAL.site;
  const avisos = [];
  const preco = publicacao.preco_checkout != null
    ? 'R$ ' + Number(publicacao.preco_checkout).toFixed(2).replace('.', ',')
    : null;
  let texto = String(publicacao.texto || '').trim();
  if (preco && !texto.includes(preco)) {
    texto += (texto ? '\n' : '') + 'Preço no checkout: ' + preco +
      (publicacao.condicao ? ' — ' + publicacao.condicao : '');
  }
  const link = publicacao.link_checkout || publicacao.link || '';
  const canalAquecendo = ['a_criar', 'aquecendo'].includes(canal.estado);
  const canalSemLink = canalAquecendo || ['bloqueado','limitado','a_vincular','a_cadastrar'].includes(canal.estado);
  if (link && regra.aceitaLink && !canalSemLink) texto += '\n' + link;
  if (link && canalSemLink) {
    avisos.push('Contenção: canal ' + canal.nome + ' está ' + canal.estado +
      ' — link de venda retirado (conta nova aquece sem link).');
  }
  if (link && !regra.aceitaLink && tipo !== 'marketplace' && !canalSemLink) {
    avisos.push(regra.rotulo + ' não aceita link clicável no texto: usar "link na bio".');
    texto += '\nLink na bio.';
  }
  const tags = hashtagsDe(publicacao, regra.hashtags);
  if (tags.length) texto += '\n' + tags.join(' ');
  if (texto.length > regra.limiteTexto) {
    avisos.push('Texto cortado para o limite do ' + regra.rotulo +
      ' (' + regra.limiteTexto + ' caracteres).');
  }
  return {
    canal_id: canal.id || null,
    canal_nome: canal.nome,
    canal_tipo: tipo,
    titulo: cortar(publicacao.titulo, regra.limiteTitulo),
    texto: cortar(texto, regra.limiteTexto),
    link: regra.aceitaLink && !canalSemLink ? link : '',
    hashtags: tags,
    estado: 'preparada_sem_postar',
    avisos,
  };
}

// Validação de contenção/anti-bloqueio antes de pedir aprovação.
function validarContencao(publicacao, canais, recentes) {
  const problemas = [];
  const texto = (String(publicacao.titulo || '') + ' ' +
    String(publicacao.texto || '')).toLowerCase();
  for (const p of PROMESSAS_PROIBIDAS) {
    if (texto.includes(p)) {
      problemas.push('Promessa proibida detectada ("' + p.trim() +
        '"): risco de bloqueio e de propaganda enganosa. Reescreva.');
    }
  }
  if (publicacao.preco_publicacao != null &&
      publicacao.preco_checkout != null &&
      Number(publicacao.preco_publicacao) !== Number(publicacao.preco_checkout)) {
    problemas.push('Preço da publicação difere do preço do checkout: ' +
      'a condição anunciada tem de ser a do checkout.');
  }
  for (const canal of canais || []) {
    if (canal.estado === 'bloqueado') {
      problemas.push('Canal ' + canal.nome + ' está bloqueado: recorrer ' +
        'pelos canais oficiais e corrigir a causa antes de usar o reserva.');
    }
    if (canal.estado === 'a_criar') {
      problemas.push('Canal ' + canal.nome + ' ainda não foi criado ' +
        '(criação com os dados do Renato, clique dele). Pacote fica só preparado.');
    }
  }
  const repetida = (recentes || []).some((r) =>
    r.id !== publicacao.id &&
    String(r.texto || '').trim() === String(publicacao.texto || '').trim() &&
    String(r.texto || '').trim() !== '');
  if (repetida) {
    problemas.push('Texto idêntico a publicação recente: variar o texto ' +
      'para não repetir em massa (regra anti-bloqueio).');
  }
  return problemas;
}

// Monta a fila: um item por canal, todos "preparada_sem_postar".
// Exige aprovação registrada — é a trava central do orquestrador.
function montarFila(publicacao, canais) {
  if (!publicacao.aprovada_em) {
    throw Object.assign(
      new Error('Fila não montada: publicação ainda sem aprovação do Renato'),
      { status: 409 });
  }
  return (canais || []).map((canal) => Object.assign(
    adaptar(publicacao, canal),
    { publicacao_id: publicacao.id || null,
      agendada_para: publicacao.agendada_para || null }));
}


return { REGRAS_CANAL, ESTADOS_PUBLICACAO, TRANSICOES, podeTransitar, transitar, adaptar, validarContencao, montarFila };
})();
const __sinc = (() => {
// Sincronização de catálogo das lojas para o Dinka02 — lógica pura.
// Fonte Motos03: API pública motos03-api (product_items/product_categories).
// Fonte Logzz: somente fatos conferidos na conta/checkout; sem inventar.
'use strict';

function numero(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function mapearProdutoMotos(item, categoriasPorId) {
  const preco = numero(item.price);
  const desconto = item.discount_enabled ? numero(item.discount_price) : null;
  const precoFinal = desconto != null && desconto > 0 && preco != null && desconto < preco
    ? desconto : preco;
  const categoria = (categoriasPorId && categoriasPorId[String(item.category_id)]) ||
    item.brand || '';
  return {
    nome: String(item.name || '').trim(),
    categoria: String(categoria || ''),
    preco: precoFinal != null && precoFinal > 0 ? precoFinal : null,
    preco_original: desconto != null && preco != null && desconto < preco ? preco : null,
    comissao: null,
    link_checkout: 'https://e-motos.net.br/produto/' + item.id,
    condicao: '',
    fonte: 'motos03',
    origem_id: String(item.id),
    ativo: item.status === 'active',
    dados: {
      origem: 'motos03-api product_items',
      brand: item.brand || null,
      category_id: item.category_id || null,
      stock: numero(item.stock),
      status_origem: item.status || null,
      reference: item.reference || null,
    },
  };
}

// Conferido 27/12/2026: checkout Aspirador HTTP 200 com R$ 139,99;
// comissão R$ 56,00 conferida na conta em 22/12. Checkout antigo da
// Progressiva respondeu 404 em 27/12/2026 — preço/comissão ficam
// vazios até um link novo ser conferido (contenção: não anunciar
// preço de checkout morto).
const PRODUTOS_LOGZZ_VERIFICADOS = [
  {
    nome: 'Aspirador de Pó Portátil', categoria: 'casa', preco: 139.99,
    preco_original: null, comissao: 56.00,
    link_checkout: 'https://entrega.logzz.com.br/pay/memgnygdg/oxnro-1-unidade',
    condicao: 'frete grátis, paga na entrega', fonte: 'logzz',
    origem_id: '5611', ativo: true,
    dados: { origem: 'logzz afiliação ativa', codigo: 'PRONLW79',
      checkout_conferido_em: '2026-12-27', comissao_conferida_em: '2026-12-22',
      atribuicao: 'último clique, cookie 0 dia' },
  },
  {
    nome: 'Progressiva Vegetal Creme', categoria: 'beleza', preco: null,
    preco_original: null, comissao: null, link_checkout: '',
    condicao: '', fonte: 'logzz', origem_id: '2494', ativo: true,
    dados: { origem: 'logzz afiliação ativa', codigo: 'PROK9X6E',
      checkout_estado: 'link antigo respondeu 404 em 2026-12-27; gerar/conferir link novo antes de anunciar' },
  },
];


return { mapearProdutoMotos, PRODUTOS_LOGZZ_VERIFICADOS };
})();
const __dinka02 = (() => {
// Dinka02 — configuração e rotas próprias sobre o framework-renato.
// Objeto chama a API pelos próprios métodos: cada tela (Lojas, CRM, ERP,
// Orquestrador...) fala com /api/dados/<tabela> ou com as rotas daqui.
// Leitura pública só de lojas/canais/produtos; escrita só Admin.
// Orquestrador: preparar/adaptar é leitura de cálculo; aprovar, agendar
// e montar fila são escrita Admin — e postar não existe nesta API:
// o máximo é "preparada_sem_postar" (trava do Renato).
'use strict';

const CONFIG = {
  servico: 'dinka02-api',
  versao: '0.2.0',
  tabelas: ['lojas', 'canais', 'produtos', 'publicacoes',
    'publicacao_canais', 'clientes', 'interacoes', 'pedidos', 'contas',
    'estoque', 'contencao_registros', 'sincronizacoes'],
  publicas: ['lojas', 'canais', 'produtos'],
};

function criarDinka02(deps) {
  const sql = deps.sqlNeon;
  const orq = deps.orquestrador;
  const sinc = deps.sincronizar;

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

  function ehAdmin(req, env) {
    if (!env.ADMIN_TOKEN) return false;
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    return cab !== '' && cab === env.ADMIN_TOKEN;
  }
  function exigirAdmin(req, env) {
    if (!env.ADMIN_TOKEN) throw erro(503, 'ADMIN_TOKEN não configurado no servidor; escrita desligada');
    if (!ehAdmin(req, env)) throw erro(401, 'Token Admin ausente ou inválido');
  }

  async function canaisPorIds(env, ids) {
    if (!ids || !ids.length) return [];
    return sql(env,
      'select * from canais where id = any($1::bigint[]) order by id',
      ['{' + ids.map((n) => parseInt(n, 10)).filter(Boolean).join(',') + '}']);
  }

  async function tratar(req, env) {
    const caminho = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    if (!caminho.startsWith('/api/dinka02') &&
        !caminho.startsWith('/api/publicacoes') &&
        caminho !== '/api/resumo') return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      const corpo = req.method === 'GET' ? {} : await req.json().catch(() => ({}));

      // Dashboard: contagens por área (exige Admin: tem CRM/ERP).
      if (caminho === '/api/resumo' && req.method === 'GET') {
        exigirAdmin(req, env);
        const linhas = await sql(env, `
          select
            (select count(*) from lojas) as lojas,
            (select count(*) from canais) as canais,
            (select count(*) from canais where estado = 'vinculado') as canais_vinculados,
            (select count(*) from produtos where ativo) as produtos_ativos,
            (select count(*) from publicacoes where estado = 'aguardando_aprovacao') as aguardando_aprovacao,
            (select count(*) from publicacao_canais where estado = 'preparada_sem_postar') as pacotes_preparados,
            (select count(*) from clientes) as clientes,
            (select count(*) from pedidos where estado not in ('entregue','cancelado')) as pedidos_abertos,
            (select coalesce(sum(valor),0) from contas where tipo='receber' and estado='aberta') as a_receber,
            (select coalesce(sum(valor),0) from contas where tipo='pagar' and estado='aberta') as a_pagar`,
          []);
        return json(200, linhas[0] || {});
      }

      // Prévia de adaptação por canal (cálculo, não grava, não posta).
      if (caminho === '/api/publicacoes/preparar' && req.method === 'POST') {
        const canais = corpo.canais && corpo.canais.length
          ? corpo.canais
          : await canaisPorIds(env, corpo.canal_ids);
        const problemas = orq.validarContencao(corpo.publicacao || {}, canais, corpo.recentes);
        return json(200, {
          pacotes: canais.map((c) => orq.adaptar(corpo.publicacao || {}, c)),
          problemas_contencao: problemas,
          aviso: 'Prévia preparada sem postar. Nada sai sem aprovação do Renato.',
        });
      }

      // Aprovar / agendar / montar fila: escrita Admin, com as travas
      // da máquina de estados do orquestrador.
      const mAcao = caminho.match(/^\/api\/publicacoes\/(\d+)\/(aprovar|rejeitar|agendar|montar-fila|cancelar)$/);
      if (mAcao && req.method === 'POST') {
        exigirAdmin(req, env);
        const id = parseInt(mAcao[1], 10);
        const acao = mAcao[2];
        const rows = await sql(env, 'select * from publicacoes where id = $1', [id]);
        if (!rows.length) throw erro(404, 'Publicação não encontrada: ' + id);
        let pub = rows[0];
        if (acao === 'aprovar') {
          const canaisA = await canaisPorIds(env, pub.canal_ids);
          const recentes = await sql(env,
            'select id, texto from publicacoes where id <> $1 order by id desc limit 20', [id]);
          const problemas = orq.validarContencao(pub, canaisA, recentes)
            .filter((x) => !x.includes('ainda não foi criado'));
          if (problemas.length) throw erro(422, 'Contenção barrou a aprovação: ' + problemas.join(' '));
          pub = orq.transitar(pub, 'aprovada', 'Renato');
          await sql(env,
            'update publicacoes set estado=$2, aprovada_em=$3, aprovada_por=$4, atualizado_em=now() where id=$1',
            [id, pub.estado, pub.aprovada_em, pub.aprovada_por]);
          return json(200, { ok: true, publicacao: pub,
            mensagem: 'Aprovada. Ainda não postada: monte a fila para preparar os pacotes por canal.' });
        }
        if (acao === 'rejeitar') {
          pub = orq.transitar(pub, 'rascunho');
          await sql(env,
            'update publicacoes set estado=$2, aprovada_em=null, aprovada_por=$3, dados = coalesce(dados,\'{}\'::jsonb) || $4::jsonb, atualizado_em=now() where id=$1',
            [id, pub.estado, '', JSON.stringify({ rejeitada_motivo: corpo.motivo || '', rejeitada_em: new Date().toISOString() })]);
          return json(200, { ok: true, estado: pub.estado, mensagem: 'Rejeitada e devolvida para rascunho. Nada foi postado.' });
        }
        if (acao === 'agendar') {
          if (!corpo.agendada_para) throw erro(400, 'Informe a data/hora do agendamento');
          pub = orq.transitar(pub, 'agendada');
          await sql(env,
            'update publicacoes set estado=$2, agendada_para=$3, atualizado_em=now() where id=$1',
            [id, pub.estado, corpo.agendada_para]);
          return json(200, { ok: true, estado: pub.estado, agendada_para: corpo.agendada_para });
        }
        if (acao === 'cancelar') {
          pub = orq.transitar(pub, 'cancelada');
          await sql(env,
            'update publicacoes set estado=$2, atualizado_em=now() where id=$1',
            [id, pub.estado]);
          return json(200, { ok: true, estado: pub.estado });
        }
        // montar-fila
        if (!['aprovada', 'agendada'].includes(pub.estado)) {
          throw erro(409, 'Fila só monta com publicação aprovada ou agendada (estado atual: ' + pub.estado + ')');
        }
        const canais = await canaisPorIds(env, corpo.canal_ids || pub.canal_ids);
        if (!canais.length) throw erro(400, 'Nenhum canal selecionado para a fila');
        const recentesF = await sql(env,
          'select id, texto from publicacoes where id <> $1 order by id desc limit 20', [id]);
        const problemasF = orq.validarContencao(pub, canais, recentesF)
          .filter((x) => !x.includes('ainda não foi criado'));
        if (problemasF.length) throw erro(422, 'Contenção barrou a fila: ' + problemasF.join(' '));
        const fila = orq.montarFila(pub, canais); // trava: exige aprovada_em
        for (const item of fila) {
          await sql(env,
            `insert into publicacao_canais
               (publicacao_id, canal_id, estado, titulo_adaptado, texto_adaptado, link, avisos, agendada_para)
             values ($1,$2,'preparada_sem_postar',$3,$4,$5,$6,$7)
             on conflict (publicacao_id, canal_id) do update set
               titulo_adaptado=excluded.titulo_adaptado, texto_adaptado=excluded.texto_adaptado,
               link=excluded.link, avisos=excluded.avisos, agendada_para=excluded.agendada_para,
               atualizado_em=now()`, 
            [id, item.canal_id, item.titulo, item.texto, item.link,
             JSON.stringify(item.avisos), item.agendada_para]);
        }
        pub = orq.transitar(pub, 'preparada_sem_postar');
        await sql(env,
          'update publicacoes set estado=$2, atualizado_em=now() where id=$1',
          [id, pub.estado]);
        return json(200, { ok: true, estado: pub.estado, fila,
          mensagem: 'Pacotes preparados por canal, sem postar. Postar exige canal vinculado e aprovação por canal.' });
      }


      // Sincronizar catálogo real: Motos03 via API pública (service
      // binding quando existir) + Logzz verificado. Escrita Admin.
      if (caminho === '/api/dinka02/sincronizar' && req.method === 'POST') {
        exigirAdmin(req, env);
        const buscarMotos = async (rota) => {
          const url = 'https://motos03-api.linkportal.workers.dev' + rota;
          const r = env.API_MOTOS03
            ? await env.API_MOTOS03.fetch(url)
            : await fetch(url);
          if (!r.ok) throw erro(502, 'motos03-api respondeu ' + r.status + ' em ' + rota);
          return r.json();
        };
        const [itens, categorias] = await Promise.all([
          buscarMotos('/api/dados/product_items'),
          buscarMotos('/api/dados/product_categories'),
        ]);
        const catPorId = {};
        for (const c of categorias || []) catPorId[String(c.id)] = c.name;
        const lojas = await sql(env, 'select id, nome from lojas', []);
        const lojaId = (nome) => (lojas.find((l) => l.nome === nome) || {}).id || null;
        const produtos = (itens || []).map((i) => Object.assign(
          sinc.mapearProdutoMotos(i, catPorId), { loja_id: lojaId('Motos03') }))
          .concat(sinc.PRODUTOS_LOGZZ_VERIFICADOS.map((p) =>
            Object.assign({}, p, { loja_id: lojaId('Logzz02') })));
        let gravados = 0;
        for (const p of produtos) {
          if (!p.nome) continue;
          await sql(env, `
            insert into produtos (nome, loja_id, categoria, preco, preco_original,
              comissao, link_checkout, condicao, fonte, origem_id, ativo, dados, sincronizado_em)
            values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,now())
            on conflict (fonte, origem_id) where origem_id is not null do update set
              nome=excluded.nome, loja_id=excluded.loja_id, categoria=excluded.categoria,
              preco=excluded.preco, preco_original=excluded.preco_original,
              comissao=excluded.comissao, link_checkout=excluded.link_checkout,
              condicao=excluded.condicao, ativo=excluded.ativo, dados=excluded.dados,
              sincronizado_em=now(), atualizado_em=now()`,
            [p.nome, p.loja_id, p.categoria, p.preco, p.preco_original, p.comissao,
             p.link_checkout, p.condicao, p.fonte, p.origem_id, p.ativo,
             JSON.stringify(p.dados || {})]);
          gravados++;
        }
        const resumo = { motos03_itens: (itens || []).length,
          motos03_categorias: (categorias || []).length,
          logzz: sinc.PRODUTOS_LOGZZ_VERIFICADOS.length, gravados };
        await sql(env,
          'insert into sincronizacoes (fonte, estado, resumo) values ($1,$2,$3::jsonb)',
          ['catalogo', 'ok', JSON.stringify(resumo)]);
        return json(200, Object.assign({ ok: true }, resumo));
      }

      // CRM/ERP somente leitura: contagens reais sincronizadas do
      // Motos03 (sem dado pessoal) + estado dos adaptadores.
      if (caminho === '/api/dinka02/lojas-resumo' && req.method === 'GET') {
        exigirAdmin(req, env);
        const [sincRows, canais, produtos] = await Promise.all([
          sql(env, 'select * from sincronizacoes order by id desc limit 5', []),
          sql(env, "select nome, estado, adaptador, leitura, escrita, observacao from canais where grupo in ('marketplaces','sites') order by grupo, id", []),
          sql(env, 'select fonte, count(*)::int as total, count(*) filter (where ativo)::int as ativos from produtos group by fonte order by fonte', []),
        ]);
        return json(200, { produtos_por_fonte: produtos, canais,
          sincronizacoes: sincRows });
      }

      return json(404, { erro: 'Rota não encontrada: ' + caminho });
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }

  return { tratar, CONFIG };
}


return { criarDinka02, CONFIG };
})();
const __config = {"servico":"dinka02-api","versao":"0.2.0","tabelas":["lojas","canais","produtos","publicacoes","publicacao_canais","clientes","interacoes","pedidos","contas","estoque","contencao_registros","sincronizacoes"],"publicas":["lojas","canais","produtos"]};
const __pagina = "<!DOCTYPE html>\n<html lang=\"pt-BR\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Dinka02 — orquestração de lojas, marketplaces e publicações</title>\n<style>\n  :root{--fundo:#0f1420;--painel:#182032;--painel2:#1f2a44;--texto:#eef2f8;--suave:#9fb0c9;\n    --linha:#2b3a5c;--destaque:#ffb020;--ok:#37c978;--erro:#ff6b6b;--info:#4da3ff}\n  *{box-sizing:border-box} body{margin:0;font-family:system-ui,Segoe UI,Roboto,sans-serif;\n    background:var(--fundo);color:var(--texto)}\n  header{display:flex;gap:12px;align-items:center;padding:14px 20px;background:var(--painel);\n    border-bottom:1px solid var(--linha);flex-wrap:wrap}\n  header h1{font-size:20px;margin:0} header .sub{color:var(--suave);font-size:13px}\n  .selo{background:var(--destaque);color:#1a1200;border-radius:999px;padding:2px 10px;\n    font-size:12px;font-weight:700}\n  .selo.demo{background:var(--info);color:#04182e}\n  main{display:flex;min-height:calc(100vh - 60px)}\n  nav{width:220px;background:var(--painel);border-right:1px solid var(--linha);padding:12px}\n  nav button{display:block;width:100%;text-align:left;background:none;border:0;color:var(--texto);\n    padding:10px 12px;border-radius:8px;cursor:pointer;font-size:15px}\n  nav button.ativo{background:var(--painel2);color:var(--destaque);font-weight:700}\n  section{flex:1;padding:20px;max-width:1180px}\n  h2{margin:0 0 6px} .explica{color:var(--suave);margin:0 0 16px;max-width:760px}\n  .cartoes{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px}\n  .cartao{background:var(--painel);border:1px solid var(--linha);border-radius:12px;padding:16px}\n  .cartao .num{font-size:30px;font-weight:800;color:var(--destaque)}\n  .cartao .rot{color:var(--suave);font-size:13px}\n  table{width:100%;border-collapse:collapse;background:var(--painel);border-radius:12px;overflow:hidden}\n  th,td{padding:10px 12px;border-bottom:1px solid var(--linha);text-align:left;font-size:14px;vertical-align:top}\n  th{color:var(--suave);font-size:12px;text-transform:uppercase;letter-spacing:.04em}\n  .estado{border-radius:999px;padding:2px 9px;font-size:12px;font-weight:700;white-space:nowrap}\n  .e-ok{background:#123d26;color:var(--ok)} .e-espera{background:#3d2f08;color:var(--destaque)}\n  .e-erro{background:#3d1414;color:var(--erro)} .e-neutro{background:var(--painel2);color:var(--suave)}\n  form.grade{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px;\n    background:var(--painel);border:1px solid var(--linha);border-radius:12px;padding:16px;margin-bottom:16px}\n  label{font-size:13px;color:var(--suave);display:block}\n  input,select,textarea{width:100%;margin-top:4px;padding:9px;border-radius:8px;\n    border:1px solid var(--linha);background:var(--fundo);color:var(--texto);font-size:14px}\n  textarea{min-height:84px} .largo{grid-column:1/-1}\n  button.acao{background:var(--destaque);color:#1a1200;border:0;border-radius:8px;\n    padding:10px 16px;font-weight:700;cursor:pointer}\n  button.secundario{background:var(--painel2);color:var(--texto);border:1px solid var(--linha);\n    border-radius:8px;padding:8px 12px;cursor:pointer}\n  .trava{background:#2a2105;border:1px solid var(--destaque);border-radius:12px;padding:14px 16px;margin:14px 0}\n  .pacote{background:var(--painel);border:1px solid var(--linha);border-radius:12px;padding:14px;margin:10px 0}\n  .pacote pre{white-space:pre-wrap;font-family:inherit;margin:8px 0}\n  .aviso{color:var(--destaque);font-size:13px}\n  #mensagem{position:fixed;right:16px;bottom:16px;max-width:520px;border-radius:12px;\n    padding:14px 16px;display:none;z-index:9}\n  #mensagem.ok{background:#123d26;color:#d8ffe9;display:block}\n  #mensagem.erro{background:#3d1414;color:#ffe1e1;display:block}\n  #mensagem .texto{user-select:all;white-space:pre-wrap}\n  .chave{background:var(--painel);border:1px solid var(--linha);border-radius:12px;padding:16px;margin:12px 0}\n  .chave .linha{display:flex;gap:10px} .chave input{flex:1}\n  small{color:var(--suave)} a{color:var(--info)}\n  @media(max-width:760px){main{flex-direction:column}nav{width:auto;display:flex;flex-wrap:wrap}\n    nav button{width:auto}}\n</style>\n</head>\n<body>\n<header>\n  <h1>Dinka02</h1>\n  <span class=\"sub\">Orquestração das suas lojas, marketplaces, CRM, ERP e publicações — num lugar só.</span>\n  <span class=\"selo\" id=\"selo-versao\">v0.2.0</span>\n  <span class=\"selo demo\" id=\"selo-modo\" hidden>demonstração local — nada gravado, nada postado</span>\n</header>\n<main>\n  <nav id=\"menu\"></nav>\n  <section id=\"tela\"></section>\n</main>\n<div id=\"mensagem\" role=\"status\"></div>\n\n<script>\n'use strict';\n// ===== Mensagens no padrão Renato: erro fica fixo e copiável; sucesso some em 6s.\nconst Mensagem = {\n  mostrar(texto, ok) {\n    const caixa = document.getElementById('mensagem');\n    caixa.className = ok ? 'ok' : 'erro';\n    caixa.innerHTML = '<div class=\"texto\"></div>' +\n      (ok ? '' : '<div style=\"margin-top:8px\"><button class=\"secundario\" id=\"msg-copiar\">Copiar</button> ' +\n        '<button class=\"secundario\" id=\"msg-fechar\">Fechar</button></div>');\n    caixa.querySelector('.texto').textContent = texto;\n    if (ok) setTimeout(() => { caixa.className = ''; caixa.style.display = 'none'; }, 6000);\n    else {\n      caixa.style.display = 'block';\n      document.getElementById('msg-fechar').onclick = () => { caixa.style.display = 'none'; };\n      document.getElementById('msg-copiar').onclick = () => navigator.clipboard.writeText(texto);\n    }\n  },\n  ok: (t) => Mensagem.mostrar(t, true),\n  erro: (t) => Mensagem.mostrar(t, false),\n};\n\n// ===== Transporte: cada objeto chama a API pelos próprios métodos.\nconst Transporte = {\n  token: () => sessionStorage.getItem('dinka02_admin_token') || '',\n  async chamar(caminho, opcoes) {\n    const r = await fetch(caminho, Object.assign({ headers: {} }, opcoes || {}, {\n      headers: Object.assign({ 'Content-Type': 'application/json' },\n        Transporte.token() ? { 'X-Admin-Token': Transporte.token() } : {},\n        (opcoes && opcoes.headers) || {}),\n    }));\n    const dados = await r.json().catch(() => ({}));\n    if (!r.ok) throw new Error(dados.erro || ('HTTP ' + r.status));\n    return dados;\n  },\n  listar: (tabela) => Transporte.chamar('/api/dados/' + tabela + '?limite=500'),\n  inserir: (tabela, dados) => Transporte.chamar('/api/dados/' + tabela,\n    { method: 'POST', body: JSON.stringify({ acao: 'insert', dados }) }),\n  atualizar: (tabela, dados, match) => Transporte.chamar('/api/dados/' + tabela,\n    { method: 'POST', body: JSON.stringify({ acao: 'update', dados, match }) }),\n};\n\n// ===== Dados de demonstração (mesmos fatos do db/seed.sql) usados só\n// enquanto o banco Neon do Dinka02 não existe. Marcados na tela.\nconst DEMO = {\n  lojas: [\n    { id: 1, nome: 'Motos03', tipo: 'loja_propria', url: 'https://e-motos.net.br', plataforma: 'github-pages', estado: 'ativa', observacao: 'Loja principal; produtos promovidos pelo Dinka02.' },\n    { id: 2, nome: 'Kaiross01', tipo: 'loja_propria', url: 'https://kaiross01.linkportal.workers.dev', plataforma: 'cloudflare', estado: 'ativa', observacao: 'Loja própria Pix (Asaas); checkout reserva da contenção.' },\n    { id: 3, nome: 'Logzz02', tipo: 'afiliado', url: 'https://linkportal.github.io/logzz/', plataforma: 'logzz', estado: 'ativa', observacao: 'Venda afiliada paga na entrega, sem aparecer.' },\n    { id: 4, nome: 'InvistaTop01', tipo: 'vitrine', url: 'https://invista.top', plataforma: 'wix', estado: 'ativa', observacao: 'Vitrine de imóveis no Wix.' },\n  ],\n  canais: [\n    ['Casa Prática — Facebook','facebook','redes_sociais','principal','a_criar','Conta/Página nova com dados reais do Renato; 1º post apresentação sem link.'],\n    ['Casa Prática — Instagram','instagram','redes_sociais','principal','a_criar','Mesmo nome Casa Prática; aquecer antes de vender.'],\n    ['Casa Prática — TikTok','tiktok','redes_sociais','principal','a_criar','Vídeo só com as mãos (sem aparecer).'],\n    ['Casa Prática — YouTube','youtube','redes_sociais','reserva','a_criar','Vídeos de uso dos produtos, sem aparecer.'],\n    ['Casa Prática — WhatsApp','whatsapp','redes_sociais','principal','a_criar','Número da loja: decisão aberta (eSIM/chip x virtual).'],\n    ['Casa Prática — E-mail','email','redes_sociais','reserva','a_criar','E-mail da loja separado do pessoal.'],\n    ['Logzz','marketplace','marketplaces','principal','vinculado','Afiliado ativo. Cookie 0 dia: reenviar link no mesmo dia.'],\n    ['Mercado Livre','marketplace','marketplaces','principal','a_vincular','Vincular quando for vender por lá.'],\n    ['Shopee','marketplace','marketplaces','reserva','a_vincular','Sem CNPJ de loja; só com estoque próprio pequeno.'],\n    ['Amazon','marketplace','marketplaces','reserva','a_vincular','A vincular quando fizer sentido.'],\n    ['invista.top (Wix)','site','sites','principal','vinculado','Vitrine Wix do InvistaTop01.'],\n    ['Site Wix 2','site','sites','principal','a_cadastrar','Cadastrar endereço real.'],\n    ['Site Wix 3','site','sites','reserva','a_cadastrar','Cadastrar endereço real.'],\n    ['Site Wix 4','site','sites','reserva','a_cadastrar','Cadastrar endereço real.'],\n  ].map((c, i) => ({ id: i + 1, nome: c[0], tipo: c[1], grupo: c[2], papel: c[3], estado: c[4], observacao: c[5] })),\n  produtos: [\n    { id: 1, nome: 'Aspirador de Pó Portátil', categoria: 'casa', preco: 139.99, comissao: 56.00,\n      link_checkout: 'https://entrega.logzz.com.br/pay/memgnygdg/oxnro-1-unidade',\n      condicao: 'frete grátis, paga na entrega', fonte: 'logzz', ativo: true },\n    { id: 2, nome: 'Progressiva Vegetal Creme', categoria: 'beleza', fonte: 'logzz', ativo: true },\n    { id: 3, nome: 'Volt R1 (Motos03)', categoria: 'moto elétrica', link_checkout: 'https://e-motos.net.br', fonte: 'motos03', ativo: true },\n  ],\n  publicacoes: [\n    { id: 1, titulo: 'Casa Prática chegou',\n      texto: 'Oi! A Casa Prática é a nossa lojinha de utilidades para o dia a dia: produtos práticos, preço claro e pagamento na entrega quando disponível. Fica por aqui que vem coisa boa.',\n      categoria: 'casa utilidades', estado: 'aguardando_aprovacao', canal_ids: [1, 2] },\n  ],\n  publicacao_canais: [],\n  clientes: [], interacoes: [], pedidos: [], contas: [], estoque: [], contencao_registros: [],\n};\nlet MODO_DEMO = false;\nconst CACHE = {};\n\nasync function carregar(tabela) {\n  try {\n    const linhas = await Transporte.listar(tabela);\n    CACHE[tabela] = Array.isArray(linhas) ? linhas : [];\n    return CACHE[tabela];\n  } catch (e) {\n    MODO_DEMO = true;\n    document.getElementById('selo-modo').hidden = false;\n    CACHE[tabela] = CACHE[tabela] || structuredClone(DEMO[tabela] || []);\n    return CACHE[tabela];\n  }\n}\nasync function gravar(tabela, dados) {\n  if (MODO_DEMO) {\n    dados.id = (CACHE[tabela].length + 1);\n    CACHE[tabela].push(dados);\n    Mensagem.ok('Guardado só nesta demonstração local. Com o banco Dinka02 criado, grava de verdade.');\n    return dados;\n  }\n  const r = await Transporte.inserir(tabela, dados);\n  Mensagem.ok('Salvo.');\n  return Array.isArray(r) ? r[0] : r;\n}\n\n// ===== Objetos: cada um chama a API pelos próprios métodos (padrão VFP).\nconst ObjetoLojas = { listar: () => carregar('lojas'), salvar: (d) => gravar('lojas', d) };\nconst ObjetoCanais = {\n  listar: () => carregar('canais'),\n  porGrupo: async (g) => (await carregar('canais')).filter((c) => c.grupo === g),\n  salvar: (d) => gravar('canais', d),\n};\nconst ObjetoProdutos = { listar: () => carregar('produtos'), salvar: (d) => gravar('produtos', d) };\nconst ObjetoCrm = {\n  clientes: () => carregar('clientes'), salvarCliente: (d) => gravar('clientes', d),\n  interacoes: () => carregar('interacoes'),\n};\nconst ObjetoErp = {\n  pedidos: () => carregar('pedidos'), contas: () => carregar('contas'),\n  estoque: () => carregar('estoque'), salvarConta: (d) => gravar('contas', d),\n};\nconst ObjetoPublicacoes = {\n  listar: () => carregar('publicacoes'),\n  fila: () => carregar('publicacao_canais'),\n  salvar: (d) => gravar('publicacoes', d),\n  async preparar(publicacao, canais) {\n    if (!MODO_DEMO) {\n      try {\n        return await Transporte.chamar('/api/publicacoes/preparar',\n          { method: 'POST', body: JSON.stringify({ publicacao, canais }) });\n      } catch (e) { /* cai para a prévia local abaixo */ }\n    }\n    return { pacotes: canais.map((c) => adaptarLocal(publicacao, c)),\n             problemas_contencao: validarLocal(publicacao, canais) };\n  },\n  async acao(id, acao, corpo) {\n    if (MODO_DEMO) throw new Error('Demonstração local: aprovar/agendar grava só com o banco Dinka02 criado e token Admin.');\n    return Transporte.chamar('/api/publicacoes/' + id + '/' + acao,\n      { method: 'POST', body: JSON.stringify(corpo || {}) });\n  },\n};\n\n// Prévia local da adaptação (espelho de api/orquestrador.cjs).\nconst REGRAS = { facebook:[2000,true,3], instagram:[2200,false,10], tiktok:[2200,false,8],\n  youtube:[5000,true,5], whatsapp:[1000,true,0], email:[5000,true,0],\n  marketplace:[2000,false,0], site:[8000,true,0] };\nfunction adaptarLocal(pub, canal) {\n  const [limite, aceitaLink, maxTags] = REGRAS[canal.tipo] || REGRAS.site;\n  const avisos = [];\n  let texto = String(pub.texto || '').trim();\n  if (pub.preco_checkout != null && pub.preco_checkout !== '') {\n    const preco = 'R$ ' + Number(pub.preco_checkout).toFixed(2).replace('.', ',');\n    if (!texto.includes(preco)) texto += '\\nPreço no checkout: ' + preco +\n      (pub.condicao ? ' — ' + pub.condicao : '');\n  }\n  const aquecendo = ['a_criar', 'aquecendo'].includes(canal.estado);\n  if (pub.link_checkout && aceitaLink && !aquecendo) texto += '\\n' + pub.link_checkout;\n  if (pub.link_checkout && aquecendo) avisos.push('Contenção: canal ' + canal.estado + ' — link de venda retirado.');\n  if (pub.link_checkout && !aceitaLink && canal.tipo !== 'marketplace') {\n    avisos.push('Sem link clicável neste canal: usar \"link na bio\".'); texto += '\\nLink na bio.';\n  }\n  const tags = String(pub.categoria || '').split(/\\s+/).filter((h) => h.length > 2)\n    .slice(0, maxTags).map((h) => '#' + h.toLowerCase());\n  if (tags.length) texto += '\\n' + tags.join(' ');\n  return { canal_nome: canal.nome, canal_tipo: canal.tipo, titulo: pub.titulo,\n    texto: texto.slice(0, limite), estado: 'preparada_sem_postar', avisos };\n}\nfunction validarLocal(pub, canais) {\n  const problemas = [];\n  const texto = (pub.titulo + ' ' + pub.texto).toLowerCase();\n  for (const p of ['emagreça','cura ','milagre','renda garantida','fique rico'])\n    if (texto.includes(p)) problemas.push('Promessa proibida (\"' + p.trim() + '\"): reescreva.');\n  for (const c of canais) {\n    if (c.estado === 'bloqueado') problemas.push('Canal ' + c.nome + ' bloqueado: recorrer e corrigir a causa.');\n    if (c.estado === 'a_criar') problemas.push('Canal ' + c.nome + ' ainda não criado (dados do Renato, clique dele). Pacote fica só preparado.');\n  }\n  return problemas;\n}\n</script>\n<script>\n// ===== Telas\nconst esc = (v) => String(v == null ? '' : v).replace(/[&<>\"']/g,\n  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c]));\nconst moeda = (v) => v == null || v === '' ? '—' :\n  'R$ ' + Number(v).toFixed(2).replace('.', ',');\nfunction seloEstado(estado) {\n  const classe = ['ativa','vinculado','publicada','aprovada','entregue','cliente','recorrente'].includes(estado) ? 'e-ok'\n    : ['aguardando_aprovacao','a_criar','a_vincular','a_cadastrar','aquecendo','agendada','preparada_sem_postar','lead','novo','aberta'].includes(estado) ? 'e-espera'\n    : ['bloqueado','erro','cancelada','limitado'].includes(estado) ? 'e-erro' : 'e-neutro';\n  return '<span class=\"estado ' + classe + '\">' + esc(String(estado || '').replace(/_/g, ' ')) + '</span>';\n}\nfunction tabela(colunas, linhas) {\n  if (!linhas.length) return '<p class=\"explica\">Nada cadastrado ainda.</p>';\n  return '<table><tr>' + colunas.map((c) => '<th>' + esc(c[0]) + '</th>').join('') + '</tr>' +\n    linhas.map((l) => '<tr>' + colunas.map((c) => '<td>' + c[1](l) + '</td>').join('') + '</tr>').join('') +\n    '</table>';\n}\nconst tela = () => document.getElementById('tela');\nfunction cabecalho(titulo, explica) {\n  return '<h2>' + esc(titulo) + '</h2><p class=\"explica\">' + esc(explica) + '</p>';\n}\nfunction ligarFormulario(id, aoEnviar) {\n  document.getElementById(id).onsubmit = async (ev) => {\n    ev.preventDefault();\n    const dados = Object.fromEntries(new FormData(ev.target).entries());\n    try { await aoEnviar(dados); } catch (e) { Mensagem.erro(e.message); }\n  };\n}\n\nconst TELAS = {\n  async dashboard() {\n    const [lojas, canais, produtos, pubs] = await Promise.all([\n      ObjetoLojas.listar(), ObjetoCanais.listar(), ObjetoProdutos.listar(), ObjetoPublicacoes.listar()]);\n    const aguardando = pubs.filter((p) => p.estado === 'aguardando_aprovacao').length;\n    const vinculados = canais.filter((c) => c.estado === 'vinculado').length;\n    tela().innerHTML = cabecalho('Dashboard',\n      'Suas lojas, canais e publicações num lugar só. O Dinka02 orquestra: ' +\n      'promove os produtos das suas lojas, prepara a publicação uma vez e adapta para cada canal.') +\n      '<div class=\"trava\"><strong>Trava de segurança:</strong> nada é postado sem a sua aprovação. ' +\n      'Mesmo aprovado, o sistema só prepara o pacote de cada canal — postar exige canal vinculado e aprovação por canal.</div>' +\n      '<div class=\"cartoes\">' +\n      [['Lojas orquestradas', lojas.length], ['Canais cadastrados', canais.length],\n       ['Canais vinculados', vinculados], ['Produtos ativos', produtos.filter((p) => p.ativo).length],\n       ['Publicações aguardando aprovação', aguardando],\n       ['Redes Casa Prática a criar', canais.filter((c) => c.estado === 'a_criar').length]]\n        .map(([rot, num]) => '<div class=\"cartao\"><div class=\"num\">' + num + '</div><div class=\"rot\">' + rot + '</div></div>').join('') +\n      '</div><h3>Próximos passos</h3><ol>' +\n      '<li>Criar o banco Neon próprio do Dinka02 e preencher Configurações A–F (Admin).</li>' +\n      '<li>Criar as contas Casa Prática com seus dados (clique seu) e aquecer sem link de venda.</li>' +\n      '<li>Aprovar a publicação teste já preparada no Orquestrador.</li>' +\n      '<li>Cadastrar os endereços reais dos sites Wix 2, 3 e 4 em Canais.</li></ol>';\n  },\n\n  async lojas() {\n    const lojas = await ObjetoLojas.listar();\n    tela().innerHTML = cabecalho('Lojas',\n      'As lojas que o Dinka02 orquestra. A loja própria fica no centro; fontes de produto são substituíveis.') +\n      tabela([['Nome', (l) => '<strong>' + esc(l.nome) + '</strong>'],\n        ['Tipo', (l) => esc(l.tipo)], ['Endereço', (l) => l.url ? '<a href=\"' + esc(l.url) + '\" target=\"_blank\" rel=\"noopener\">' + esc(l.url) + '</a>' : '—'],\n        ['Plataforma', (l) => esc(l.plataforma)], ['Estado', (l) => seloEstado(l.estado)],\n        ['Observação', (l) => esc(l.observacao)]], lojas) +\n      '<h3>Cadastrar loja</h3><form class=\"grade\" id=\"f-loja\">' +\n      '<label>Nome<input name=\"nome\" required></label>' +\n      '<label>Tipo<select name=\"tipo\"><option>loja_propria</option><option>afiliado</option><option>vitrine</option></select></label>' +\n      '<label>Endereço<input name=\"url\" placeholder=\"https://\"></label>' +\n      '<label>Plataforma<input name=\"plataforma\"></label>' +\n      '<div><button class=\"acao\">Salvar loja</button></div></form>';\n    ligarFormulario('f-loja', async (d) => { await ObjetoLojas.salvar(d); TELAS.lojas(); });\n  },\n\n  async marketplaces() {\n    const canais = await ObjetoCanais.porGrupo('marketplaces');\n    tela().innerHTML = cabecalho('Marketplaces',\n      'Contas de marketplace vinculadas ou a vincular. Publicação para marketplace sai do mesmo Orquestrador, adaptada ao formato do canal.') +\n      tabela([['Marketplace', (c) => '<strong>' + esc(c.nome) + '</strong>'],\n        ['Adaptador', (c) => esc(c.adaptador || '—')],\n        ['Lê', (c) => c.leitura ? 'sim' : 'não'], ['Escreve', (c) => c.escrita ? 'sim' : 'não'],\n        ['Papel', (c) => esc(c.papel)], ['Estado', (c) => seloEstado(c.estado)],\n        ['Observação', (c) => esc(c.observacao)]], canais);\n  },\n\n  async produtos() {\n    const produtos = await ObjetoProdutos.listar();\n    tela().innerHTML = cabecalho('Produtos',\n      'Produtos promovidos das suas lojas e das fontes (Logzz, fornecedores). Preço e comissão só entram quando verificados no checkout/conta.') +\n      '<p><button class=\"acao\" id=\"sincronizar\">Sincronizar catálogo Motos03 + Logzz</button> ' +\n      '<small>Busca os produtos reais da motos03-api e os verificados da Logzz. Exige token Admin (tela Admin).</small></p>' +\n      tabela([['Produto', (p) => '<strong>' + esc(p.nome) + '</strong>'],\n        ['Categoria', (p) => esc(p.categoria)], ['Preço', (p) => moeda(p.preco)],\n        ['Comissão', (p) => moeda(p.comissao)], ['Fonte', (p) => esc(p.fonte)],\n        ['Condição', (p) => esc(p.condicao)],\n        ['Checkout', (p) => p.link_checkout ? '<a href=\"' + esc(p.link_checkout) + '\" target=\"_blank\" rel=\"noopener\">abrir</a>' : '—']], produtos) +\n      '<h3>Cadastrar produto</h3><form class=\"grade\" id=\"f-produto\">' +\n      '<label>Nome<input name=\"nome\" required></label><label>Categoria<input name=\"categoria\"></label>' +\n      '<label>Preço verificado<input name=\"preco\" type=\"number\" step=\"0.01\"></label>' +\n      '<label>Comissão verificada<input name=\"comissao\" type=\"number\" step=\"0.01\"></label>' +\n      '<label>Fonte<input name=\"fonte\" placeholder=\"motos03, logzz, kaiross01\"></label>' +\n      '<label>Link do checkout<input name=\"link_checkout\"></label>' +\n      '<label>Condição<input name=\"condicao\" placeholder=\"frete grátis, paga na entrega\"></label>' +\n      '<div><button class=\"acao\">Salvar produto</button></div></form>';\n    document.getElementById('sincronizar').onclick = async () => {\n      try { const r = await Transporte.chamar('/api/dinka02/sincronizar', { method: 'POST', body: '{}' });\n        Mensagem.ok('Sincronizado: ' + r.gravados + ' produtos (' + r.motos03_itens + ' Motos03 + ' + r.logzz + ' Logzz).');\n        delete CACHE.produtos; TELAS.produtos();\n      } catch (e) { Mensagem.erro(e.message); }\n    };\n    ligarFormulario('f-produto', async (d) => {\n      if (d.preco === '') delete d.preco; if (d.comissao === '') delete d.comissao;\n      await ObjetoProdutos.salvar(d); TELAS.produtos();\n    });\n  },\n\n  async crm() {\n    const clientes = await ObjetoCrm.clientes();\n    tela().innerHTML = cabecalho('CRM',\n      'Clientes e leads de todos os canais num funil só: lead → conversando → cliente → recorrente.') +\n      tabela([['Nome', (c) => '<strong>' + esc(c.nome) + '</strong>'],\n        ['Contato', (c) => esc(c.contato)], ['Origem', (c) => esc(c.origem)],\n        ['Etapa', (c) => seloEstado(c.etapa)], ['Observação', (c) => esc(c.observacao)]], clientes) +\n      '<h3>Cadastrar cliente/lead</h3><form class=\"grade\" id=\"f-cliente\">' +\n      '<label>Nome<input name=\"nome\" required></label><label>Contato (WhatsApp/e-mail)<input name=\"contato\"></label>' +\n      '<label>Origem<input name=\"origem\" placeholder=\"Facebook Casa Prática, Logzz...\"></label>' +\n      '<label>Etapa<select name=\"etapa\"><option>lead</option><option>conversando</option><option>cliente</option><option>recorrente</option><option>inativo</option></select></label>' +\n      '<div><button class=\"acao\">Salvar</button></div></form>';\n    ligarFormulario('f-cliente', async (d) => { await ObjetoCrm.salvarCliente(d); TELAS.crm(); });\n  },\n\n  async erp() {\n    const [pedidos, contas, estoque] = await Promise.all([\n      ObjetoErp.pedidos(), ObjetoErp.contas(), ObjetoErp.estoque()]);\n    const soma = (tipo) => contas.filter((c) => c.tipo === tipo && c.estado === 'aberta')\n      .reduce((s, c) => s + Number(c.valor || 0), 0);\n    tela().innerHTML = cabecalho('ERP básico',\n      'Pedidos, contas a pagar/receber e estoque das lojas orquestradas. Fiscal, PDV e logística entram depois, sem trocar de sistema.') +\n      '<div class=\"cartoes\">' +\n      '<div class=\"cartao\"><div class=\"num\">' + pedidos.length + '</div><div class=\"rot\">Pedidos</div></div>' +\n      '<div class=\"cartao\"><div class=\"num\">' + moeda(soma('receber')) + '</div><div class=\"rot\">A receber (aberto)</div></div>' +\n      '<div class=\"cartao\"><div class=\"num\">' + moeda(soma('pagar')) + '</div><div class=\"rot\">A pagar (aberto)</div></div>' +\n      '<div class=\"cartao\"><div class=\"num\">' + estoque.length + '</div><div class=\"rot\">Itens de estoque</div></div></div>' +\n      '<h3>Contas</h3>' + tabela([['Tipo', (c) => esc(c.tipo)],\n        ['Descrição', (c) => esc(c.descricao)], ['Valor', (c) => moeda(c.valor)],\n        ['Vencimento', (c) => esc(c.vencimento || '—')], ['Estado', (c) => seloEstado(c.estado)]], contas) +\n      '<h3>Lançar conta</h3><form class=\"grade\" id=\"f-conta\">' +\n      '<label>Tipo<select name=\"tipo\"><option>receber</option><option>pagar</option></select></label>' +\n      '<label>Descrição<input name=\"descricao\" required></label>' +\n      '<label>Valor<input name=\"valor\" type=\"number\" step=\"0.01\" required></label>' +\n      '<label>Vencimento<input name=\"vencimento\" type=\"date\"></label>' +\n      '<div><button class=\"acao\">Salvar conta</button></div></form>' +\n      '<h3>Pedidos</h3>' + tabela([['Canal', (p) => esc(p.canal)],\n        ['Valor', (p) => moeda(p.valor)], ['Comissão', (p) => moeda(p.comissao)],\n        ['Estado', (p) => seloEstado(p.estado)]], pedidos);\n    ligarFormulario('f-conta', async (d) => { await ObjetoErp.salvarConta(d); TELAS.erp(); });\n  },\n};\nObject.assign(TELAS, {\n  async orquestrador() {\n    const [canais, produtos, pubs, fila] = await Promise.all([\n      ObjetoCanais.listar(), ObjetoProdutos.listar(),\n      ObjetoPublicacoes.listar(), ObjetoPublicacoes.fila()]);\n    const nomeCanal = (id) => (canais.find((c) => c.id === id) || {}).nome || ('canal ' + id);\n    tela().innerHTML = cabecalho('Orquestrador de Publicações',\n      'Uma publicação só, adaptada para cada canal: redes sociais, marketplaces e sites. ' +\n      'Agenda, fila e estado por rede — tudo aqui, sem postar em lugar nenhum sem a sua aprovação.') +\n      '<div class=\"trava\"><strong>Sem aprovação, nada sai.</strong> O fluxo é: rascunho → aguardando aprovação → ' +\n      'aprovada → agendada → pacotes preparados por canal (sem postar). Postar de verdade exige canal vinculado ' +\n      'e aprovação por canal. Conta nova (Casa Prática) aquece sem link de venda — contenção integrada.</div>' +\n      '<h3>Nova publicação</h3><form class=\"grade\" id=\"f-pub\">' +\n      '<label>Produto<select name=\"produto_id\" id=\"pub-produto\"><option value=\"\">— sem produto —</option>' +\n      produtos.map((p) => '<option value=\"' + p.id + '\">' + esc(p.nome) + '</option>').join('') + '</select></label>' +\n      '<label>Título<input name=\"titulo\" required></label>' +\n      '<label>Categoria<input name=\"categoria\" placeholder=\"casa utilidades\"></label>' +\n      '<label>Preço do checkout<input name=\"preco_checkout\" type=\"number\" step=\"0.01\"></label>' +\n      '<label>Condição<input name=\"condicao\" placeholder=\"frete grátis, paga na entrega\"></label>' +\n      '<label>Link do checkout<input name=\"link_checkout\"></label>' +\n      '<label>Agendar para<input name=\"agendada_para\" type=\"datetime-local\"></label>' +\n      '<label class=\"largo\">Texto<textarea name=\"texto\" required></textarea></label>' +\n      '<fieldset class=\"largo\"><legend>Canais</legend>' +\n      canais.map((c) => '<label style=\"display:inline-block;margin:4px 14px 4px 0\">' +\n        '<input type=\"checkbox\" name=\"canal\" value=\"' + c.id + '\" style=\"width:auto\"> ' +\n        esc(c.nome) + ' ' + seloEstado(c.estado) + '</label>').join('') + '</fieldset>' +\n      '<div class=\"largo\"><button class=\"acao\" type=\"button\" id=\"pub-preparar\">Preparar e ver adaptação por canal</button> ' +\n      '<button class=\"secundario\" type=\"submit\">Salvar como aguardando aprovação</button></div></form>' +\n      '<div id=\"pub-previa\"></div>' +\n      '<h3>Publicações</h3>' + tabela([\n        ['Título', (p) => '<strong>' + esc(p.titulo) + '</strong><br><small>' + esc(p.texto) + '</small>'],\n        ['Estado', (p) => seloEstado(p.estado)],\n        ['Agenda', (p) => esc(p.agendada_para || '—')],\n        ['Ações', (p) => p.estado === 'aguardando_aprovacao'\n          ? '<button class=\"secundario\" data-aprovar=\"' + p.id + '\">Aprovar</button> ' +\n            '<button class=\"secundario\" data-rejeitar=\"' + p.id + '\">Rejeitar</button>'\n          : p.estado === 'aprovada'\n            ? '<button class=\"secundario\" data-agendar=\"' + p.id + '\">Agendar</button> ' +\n              '<button class=\"secundario\" data-fila=\"' + p.id + '\">Montar fila (preparar sem postar)</button>'\n            : p.estado === 'agendada'\n              ? '<button class=\"secundario\" data-fila=\"' + p.id + '\">Montar fila (preparar sem postar)</button>' : '—'],\n      ], pubs) +\n      '<h3>Fila — estado por canal</h3>' + tabela([\n        ['Canal', (f) => esc(nomeCanal(f.canal_id))],\n        ['Estado', (f) => seloEstado(f.estado)],\n        ['Texto adaptado', (f) => '<small>' + esc(f.texto_adaptado) + '</small>'],\n        ['Agenda', (f) => esc(f.agendada_para || '—')],\n      ], fila);\n\n    const lerFormulario = () => {\n      const form = document.getElementById('f-pub');\n      const dados = Object.fromEntries(new FormData(form).entries());\n      dados.canal_ids = [...form.querySelectorAll('input[name=canal]:checked')]\n        .map((i) => Number(i.value));\n      return dados;\n    };\n    document.getElementById('pub-produto').onchange = (ev) => {\n      const p = produtos.find((x) => x.id === Number(ev.target.value));\n      if (!p) return;\n      const form = document.getElementById('f-pub');\n      form.titulo.value = p.nome; form.categoria.value = p.categoria || '';\n      form.preco_checkout.value = p.preco || ''; form.condicao.value = p.condicao || '';\n      form.link_checkout.value = p.link_checkout || '';\n    };\n    document.getElementById('pub-preparar').onclick = async () => {\n      const pub = lerFormulario();\n      const escolhidos = canais.filter((c) => pub.canal_ids.includes(c.id));\n      if (!escolhidos.length) { Mensagem.erro('Escolha pelo menos um canal.'); return; }\n      const r = await ObjetoPublicacoes.preparar(pub, escolhidos);\n      document.getElementById('pub-previa').innerHTML =\n        (r.problemas_contencao.length\n          ? '<div class=\"trava\"><strong>Contenção:</strong><ul>' +\n            r.problemas_contencao.map((p) => '<li>' + esc(p) + '</li>').join('') + '</ul></div>' : '') +\n        r.pacotes.map((pac) => '<div class=\"pacote\"><strong>' + esc(pac.canal_nome) + '</strong> ' +\n          seloEstado(pac.estado) + '<pre>' + esc(pac.titulo) + '\\n' + esc(pac.texto) + '</pre>' +\n          (pac.avisos || []).map((a) => '<div class=\"aviso\">' + esc(a) + '</div>').join('') + '</div>').join('');\n    };\n    ligarFormulario('f-pub', async () => {\n      const pub = lerFormulario();\n      pub.estado = 'aguardando_aprovacao';\n      if (!pub.produto_id) delete pub.produto_id;\n      if (pub.preco_checkout === '') delete pub.preco_checkout;\n      if (!pub.agendada_para) delete pub.agendada_para;\n      await ObjetoPublicacoes.salvar(pub);\n      Mensagem.ok('Publicação salva aguardando a sua aprovação. Nada foi postado.');\n      TELAS.orquestrador();\n    });\n    tela().querySelectorAll('[data-aprovar]').forEach((b) => b.onclick = async () => {\n      if (!confirm('Aprovar esta publicação? Aprovar não posta nada: só libera preparar os pacotes por canal.')) return;\n      try { const r = await ObjetoPublicacoes.acao(b.dataset.aprovar, 'aprovar', {});\n        Mensagem.ok(r.mensagem || 'Aprovada.'); TELAS.orquestrador();\n      } catch (e) { Mensagem.erro(e.message); }\n    });\n    tela().querySelectorAll('[data-rejeitar]').forEach((b) => b.onclick = async () => {\n      const motivo = prompt('Motivo da rejeição (fica registrado):') || '';\n      try { const r = await ObjetoPublicacoes.acao(b.dataset.rejeitar, 'rejeitar', { motivo });\n        Mensagem.ok(r.mensagem); TELAS.orquestrador();\n      } catch (e) { Mensagem.erro(e.message); }\n    });\n    tela().querySelectorAll('[data-agendar]').forEach((b) => b.onclick = async () => {\n      const quando = prompt('Agendar para (AAAA-MM-DDTHH:MM):');\n      if (!quando) return;\n      try { await ObjetoPublicacoes.acao(b.dataset.agendar, 'agendar', { agendada_para: quando });\n        Mensagem.ok('Agendada. Nada postado: monte a fila quando quiser preparar os pacotes.');\n        TELAS.orquestrador();\n      } catch (e) { Mensagem.erro(e.message); }\n    });\n    tela().querySelectorAll('[data-fila]').forEach((b) => b.onclick = async () => {\n      try { const r = await ObjetoPublicacoes.acao(b.dataset.fila, 'montar-fila', {});\n        Mensagem.ok(r.mensagem || 'Fila preparada sem postar.'); TELAS.orquestrador();\n      } catch (e) { Mensagem.erro(e.message); }\n    });\n  },\n\n  async canais() {\n    const canais = await ObjetoCanais.listar();\n    const grupo = (g, titulo) => '<h3>' + titulo + '</h3>' + tabela([\n      ['Canal', (c) => '<strong>' + esc(c.nome) + '</strong>'],\n      ['Tipo', (c) => esc(c.tipo)], ['Papel (contenção)', (c) => esc(c.papel)],\n      ['Estado', (c) => seloEstado(c.estado)], ['Observação', (c) => esc(c.observacao)],\n    ], canais.filter((c) => c.grupo === g));\n    tela().innerHTML = cabecalho('Canais e Contenção',\n      'Inventário vivo dos canais: principal e reserva por tipo, estado de cada um. ' +\n      'Reserva morno e legítimo, com dados reais; se bloquear, estuda-se o motivo, corrige-se a causa e recorre-se pelos canais oficiais — nunca repetir o erro.') +\n      '<div class=\"trava\"><strong>Casa Prática:</strong> nome aprovado. A criação das contas é com os seus dados reais, ' +\n      'clique seu (senha e código nunca no chat). Depois: completar perfil, foto sem rosto, bio, primeiro post de ' +\n      'apresentação sem link, 1 post por dia no início. O orquestrador já prepara tudo sem postar.</div>' +\n      grupo('redes_sociais', 'Redes sociais — Casa Prática') +\n      grupo('marketplaces', 'Marketplaces') +\n      grupo('sites', 'Sites tipo Wix') +\n      '<h3>Cadastrar canal</h3><form class=\"grade\" id=\"f-canal\">' +\n      '<label>Nome<input name=\"nome\" required></label>' +\n      '<label>Tipo<select name=\"tipo\"><option>facebook</option><option>instagram</option><option>tiktok</option>' +\n      '<option>youtube</option><option>whatsapp</option><option>email</option><option>marketplace</option><option>site</option></select></label>' +\n      '<label>Grupo<select name=\"grupo\"><option>redes_sociais</option><option>marketplaces</option><option>sites</option></select></label>' +\n      '<label>Papel<select name=\"papel\"><option>principal</option><option>reserva</option></select></label>' +\n      '<label>Endereço/@<input name=\"url\"></label>' +\n      '<div><button class=\"acao\">Salvar canal</button></div></form>';\n    ligarFormulario('f-canal', async (d) => { d.estado = 'a_criar'; await ObjetoCanais.salvar(d); TELAS.canais(); });\n  },\n\n  async admin() {\n    tela().innerHTML = cabecalho('Admin — Configurações',\n      'Chaves A–F deste projeto, uma por vez, cada uma com seu Salvar e seu \"Onde pegar\". ' +\n      'O valor nunca aparece na tela depois de salvo — só \"configurada / não configurada\".') +\n      '<div class=\"chave\"><strong>Token Admin desta sessão</strong>' +\n      '<p><small>Para gravar dados (Admin escreve). Fica só nesta aba do navegador.</small></p>' +\n      '<div class=\"linha\"><input type=\"password\" id=\"admin-token\" placeholder=\"Cole o token Admin (letra A)\">' +\n      '<button class=\"acao\" id=\"admin-token-salvar\">Usar nesta sessão</button></div></div>' +\n      '<div id=\"chaves\">Carregando chaves…</div>' +\n      '<p><button class=\"secundario\" id=\"aplicar\">Aplicar nas plataformas (gravar secrets no Cloudflare)</button></p>';\n    document.getElementById('admin-token-salvar').onclick = () => {\n      sessionStorage.setItem('dinka02_admin_token', document.getElementById('admin-token').value.trim());\n      Mensagem.ok('Token guardado nesta sessão. Recarregando as chaves…');\n      TELAS.admin();\n    };\n    const catalogoDemo = [\n      ['A','ADMIN_TOKEN','Token do Admin — a senha que libera gravar dados neste projeto','Você inventa um token forte (só você sabe) e cola aqui'],\n      ['B','DATABASE_URL','Endereço do banco de dados Neon deste projeto','Neon → projeto Dinka02 → Connect → copiar a connection string'],\n      ['C','NEON_API_KEY','Chave da conta Neon — criar/alterar bancos e tabelas','Neon → Account settings → API keys'],\n      ['D','CLOUDFLARE_API_TOKEN','Chave da conta Cloudflare — publicar o site e gravar segredos','Cloudflare → My Profile → API Tokens → Workers Scripts: Edit'],\n      ['E','CLOUDFLARE_ACCOUNT_ID','Número da conta Cloudflare — não é senha','Cloudflare → Workers & Pages → Account ID'],\n      ['F','PASTA_BACKUP','Pasta de backup na sua máquina','Caminho da pasta de backup'],\n    ].map(([letra, nome, rotulo, ondePegar]) => ({ letra, nome, rotulo, ondePegar, configurada: false }));\n    let chaves = catalogoDemo;\n    try {\n      const r = await Transporte.chamar('/api/configurar');\n      chaves = r.chaves;\n    } catch (e) {\n      MODO_DEMO = true; document.getElementById('selo-modo').hidden = false;\n    }\n    document.getElementById('chaves').innerHTML = chaves.map((c) =>\n      '<div class=\"chave\"><strong>' + c.letra + ') ' + esc(c.nome) + '</strong> ' +\n      seloEstado(c.configurada ? 'vinculado' : 'a_criar').replace(/vinculado|a criar/,\n        c.configurada ? 'configurada' : 'não configurada') +\n      '<p>' + esc(c.rotulo) + '<br><small>Onde pegar: ' + esc(c.ondePegar) + '</small></p>' +\n      '<div class=\"linha\"><input type=\"password\" id=\"chave-' + c.nome + '\" placeholder=\"Cole o valor da chave ' + c.letra + '\">' +\n      '<button class=\"acao\" data-salvar-chave=\"' + c.nome + '\">Salvar ' + c.letra + '</button></div></div>').join('');\n    tela().querySelectorAll('[data-salvar-chave]').forEach((b) => b.onclick = async () => {\n      const nome = b.dataset.salvarChave;\n      const valor = document.getElementById('chave-' + nome).value.trim();\n      if (!valor) { Mensagem.erro('Cole o valor antes de salvar.'); return; }\n      try {\n        const r = await Transporte.chamar('/api/configurar',\n          { method: 'POST', body: JSON.stringify({ nome, valor }) });\n        Mensagem.ok(r.mensagem || 'Chave salva.'); TELAS.admin();\n      } catch (e) { Mensagem.erro(e.message); }\n    });\n    document.getElementById('aplicar').onclick = async () => {\n      try {\n        const r = await Transporte.chamar('/api/configurar/aplicar', { method: 'POST', body: '{}' });\n        Mensagem.ok(r.mensagem || 'Aplicado.');\n      } catch (e) { Mensagem.erro(e.message); }\n    };\n  },\n});\n\nconst MENU = [['dashboard','Dashboard'],['lojas','Lojas'],['marketplaces','Marketplaces'],\n  ['produtos','Produtos'],['crm','CRM'],['erp','ERP'],['orquestrador','Orquestrador de Publicações'],\n  ['canais','Canais e Contenção'],['admin','Admin Configurações']];\nconst menu = document.getElementById('menu');\nmenu.innerHTML = MENU.map(([id, rot]) => '<button data-tela=\"' + id + '\">' + rot + '</button>').join('');\nasync function abrir(id) {\n  menu.querySelectorAll('button').forEach((b) => b.classList.toggle('ativo', b.dataset.tela === id));\n  try { await TELAS[id](); } catch (e) { Mensagem.erro(e.message); }\n}\nmenu.querySelectorAll('button').forEach((b) => b.onclick = () => abrir(b.dataset.tela));\nfetch('/api/versao').then((r) => r.json()).then((d) => {\n  if (d.versao) document.getElementById('selo-versao').textContent = 'v' + d.versao;\n}).catch(() => { MODO_DEMO = true; document.getElementById('selo-modo').hidden = false; });\nabrir(location.pathname.startsWith('/admin') ? 'admin' : 'dashboard');\n</script>\n</body>\n</html>\n";
const __api = __nucleo.criarApi(__config);
const __cfg = __configurar.criarConfigurar({ loja: __configurar.lojaSql(__neon.sqlNeon), workerNome: __config.servico });
const __d02 = __dinka02.criarDinka02({ sqlNeon: __neon.sqlNeon, orquestrador: __orq, sincronizar: __sinc });
export default { async fetch(req, env) {
  const caminho = new URL(req.url).pathname;
  let r = await __cfg.tratar(req, env); if (r) return r;
  r = await __d02.tratar(req, env); if (r) return r;
  if (caminho.startsWith('/api/')) return __api.tratar(req, env);
  return new Response(__pagina, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
} };
