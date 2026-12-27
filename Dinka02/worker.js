// dinka02-api Worker 0.3.0 — gerado por ferramentas/gerar-worker.cjs. Não edite aqui.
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
const __catalogo = (() => {
// Dinka02 — catálogo de TODAS as lojas: produtos E categorias.
// Módulo novo e isolado (não altera sincronizar.cjs nem dinka02.cjs):
// a rota /api/dinka02/sincronizar passa a chamar sincronizarCatalogo.
//
// Fontes conferidas ao vivo em 27/12/2026 (só GET público):
// - Motos03:    motos03-api /api/dados/product_items (85) e
//               /api/dados/product_categories (45; departamento =
//               store_code: moto, bike, imoveis, joias, calcados,
//               eroticos, empilhadeiras).
// - Kaiross01:  /api/products (12). Não há rota pública de categorias
//               (/api/categories cai no HTML do Admin): as categorias
//               (7) vêm do campo category de cada produto, sub em dados.
// - Logzz02:    logzz02-api não expõe catálogo público (404 em
//               /api/produtos, /api/catalogo, /api/dados/produtos...).
//               Entram só os produtos verificados de sincronizar.cjs
//               (Aspirador com preço/comissão conferidos; Progressiva
//               sem preço até conferir link novo). Nada inventado.
// - InvistaTop01: invistatop01-api /api/properties público, hoje []
//               (0 imóveis é fato; ?status=inactive também []). As
//               categorias virão do campo type quando houver imóvel.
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
    base: 'https://motos03-api.linkportal.workers.dev',
    produtosUrl: 'https://motos03-api.linkportal.workers.dev/api/dados/product_items',
    categoriasUrl: 'https://motos03-api.linkportal.workers.dev/api/dados/product_categories',
    binding: 'API_MOTOS03', // service binding quando env tiver
  },
  kaiross01: {
    loja: 'Kaiross01',
    base: 'https://kaiross01.linkportal.workers.dev',
    produtosUrl: 'https://kaiross01.linkportal.workers.dev/api/products',
    categoriasUrl: null, // derivadas de product.category
  },
  logzz: {
    loja: 'Logzz02',
    base: 'https://logzz02-api.linkportal.workers.dev',
    produtosUrl: null, // sem catálogo público; só verificados
    categoriasUrl: null, // derivadas dos verificados
  },
  invistatop01: {
    loja: 'InvistaTop01',
    base: 'https://invistatop01-api.linkportal.workers.dev',
    produtosUrl: 'https://invistatop01-api.linkportal.workers.dev/api/properties',
    categoriasUrl: null, // derivadas de property.type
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
      origem: 'motos03-api product_categories',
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
  const categoria = (cat && (cat.nome || cat)) || item.brand || '';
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
      origem: 'motos03-api product_items',
      brand: item.brand || null,
      store_code: item.store_code || null,
      departamento: texto((cat && cat.departamento) || item.store_code || ''),
      category_id: item.category_id || null,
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
    dados: { origem: 'invistatop01-api /api/properties (campo type)' },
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
      origem: 'invistatop01-api /api/properties',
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
  const binding = fonte === 'motos03' && env && env.API_MOTOS03;
  const r = binding ? await env.API_MOTOS03.fetch(url) : await fetchImpl(url);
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
    await exec(SQL_CATEGORIAS, []);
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

      if (categoriasOk) {
        for (const c of semDuplicados(categorias)) {
          if (!c.nome) { resumo.ignorados++; continue; }
          await exec(`
            insert into categorias (fonte, origem_id, nome, departamento, loja_id, ativo, dados)
            values ($1,$2,$3,$4,$5,$6,$7::jsonb)
            on conflict (fonte, origem_id) do update set
              nome=excluded.nome, departamento=excluded.departamento,
              loja_id=excluded.loja_id, ativo=excluded.ativo,
              dados=excluded.dados, atualizado_em=now()`,
            [c.fonte, c.origem_id, c.nome, c.departamento, lojaId, c.ativo,
             JSON.stringify(c.dados || {})]);
          resumo.categorias++;
        }
      }

      for (const p of semDuplicados(produtos)) {
        if (!p.nome) { resumo.ignorados++; continue; }
        await exec(`
          insert into produtos (nome, loja_id, categoria, preco, preco_original,
            comissao, link_checkout, condicao, fonte, origem_id, ativo, dados, sincronizado_em)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,now())
          on conflict (fonte, origem_id) where origem_id is not null do update set
            nome=excluded.nome, loja_id=excluded.loja_id, categoria=excluded.categoria,
            preco=excluded.preco, preco_original=excluded.preco_original,
            comissao=excluded.comissao, link_checkout=excluded.link_checkout,
            condicao=excluded.condicao, ativo=excluded.ativo, dados=excluded.dados,
            sincronizado_em=now(), atualizado_em=now()`,
          [p.nome, lojaId, p.categoria, p.preco, p.preco_original, p.comissao,
           p.link_checkout, p.condicao, p.fonte, p.origem_id, p.ativo,
           JSON.stringify(p.dados || {})]);
        resumo.produtos++;
        if (p.ativo) resumo.produtos_ativos++;
        const chave = p.categoria || '(sem categoria)';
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


return { FONTES, SQL_CATEGORIAS, sincronizarCatalogo };
})();
const __inbox = (() => {
// Inbox concentrador do Dinka02 — contatos e conversas de todos os
// canais num lugar só (WhatsApp oficial, Facebook, Instagram, e-mail,
// importação CSV/vCard/Motos). Módulo novo, sem dependências: mesmo
// código no Node local e no Cloudflare Worker (gerar-worker embute).
//
// Travas de contenção (regras do Renato, iguais às do orquestrador):
// - NADA é enviado por este módulo. Rascunho nasce aguardando aprovação;
//   aprovado fica 'aprovada_sem_enviar' — com canal não conectado, e
//   também com canal conectado enquanto o adaptador de envio não for
//   ligado numa etapa própria. Nunca finge envio.
// - Importar contato é só cadastro: não cria mensagem, não dispara
//   nada (anti-massa). Limite por importação para não virar disparo.
// - Rascunho com promessa proibida ou preço divergente do checkout é
//   barrado com o motivo, na criação e de novo na aprovação.
// - Idempotência: contato por canal+identificador/telefone/e-mail e
//   mensagem por canal+external_id (índices únicos em db/inbox.sql).
// - Estado "conectado" vem da tabela canais (vinculado/ativo E escrita
//   ligada). Sem isso, o canal é tratado como não conectado.
// Leitura e escrita do Inbox são só Admin (x-admin-token), exceto o
// webhook do WhatsApp, que é chamado pela Meta: GET valida o
// hub.challenge com env.WHATSAPP_VERIFY_TOKEN e o POST valida a
// assinatura X-Hub-Signature-256 quando env.WHATSAPP_APP_SECRET existe.
'use strict';

const LIMITE_IMPORTACAO = 500;      // contatos por chamada (anti-massa)
const LIMITE_TEXTO = 4096;          // teto do WhatsApp p/ texto
const LIMITE_IDENTICOS = 20;        // mesmo rascunho p/ muita gente = massa
const ESTADOS_CONVERSA = ['aberta', 'aguardando', 'respondida', 'arquivada', 'bloqueada'];

// Mesma lista do orquestrador.cjs (promessa proibida = risco de bloqueio).
const PROMESSAS_PROIBIDAS = [
  'emagreça', 'emagrece', 'emagreca', 'cura ', 'milagre', 'garantido 100%',
  '100% garantido', 'renda garantida', 'lucro garantido', 'fique rico',
  'antes e depois', 'sem risco nenhum',
];

// ---------- lógica pura (testável sem banco) ----------

function normalizarTelefone(valor) {
  let d = String(valor == null ? '' : valor).replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);            // 0055... -> 55...
  if (d.startsWith('0') && (d.length === 11 || d.length === 12)) d = d.slice(1); // tronco 0
  if (d.length === 10 || d.length === 11) d = '55' + d; // BR sem DDI
  if (d.length < 8) return '';
  return d;
}

function normalizarEmail(valor) {
  const e = String(valor == null ? '' : valor).trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : '';
}

function semAcento(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

// CSV com aspas, delimitador ; , ou tab detectado pelo cabeçalho.
// Cabeçalho conhecido (nome/telefone/whatsapp/email...) mapeia as
// colunas; sem cabeçalho, assume nome,telefone,email nesta ordem.
function parseCsv(conteudo) {
  const texto = String(conteudo || '').replace(/^﻿/, '');
  if (!texto.trim()) return [];
  const primeiraLinha = texto.split(/\r?\n/)[0] || '';
  const conta = (c) => primeiraLinha.split(c).length - 1;
  const delim = [';', ',', '\t'].sort((a, b) => conta(b) - conta(a))[0];

  const linhas = [];
  let campo = '', linha = [], dentroAspas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (dentroAspas) {
      if (ch === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (ch === '"') dentroAspas = false;
      else campo += ch;
    } else if (ch === '"') dentroAspas = true;
    else if (ch === delim) { linha.push(campo); campo = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && texto[i + 1] === '\n') i++;
      linha.push(campo); campo = '';
      if (linha.some((c) => c.trim() !== '')) linhas.push(linha);
      linha = [];
    } else campo += ch;
  }
  linha.push(campo);
  if (linha.some((c) => c.trim() !== '')) linhas.push(linha);
  if (!linhas.length) return [];

  const ALIASES = {
    nome: ['nome', 'name', 'nome completo', 'contato', 'cliente'],
    telefone: ['telefone', 'phone', 'whatsapp', 'celular', 'fone', 'tel'],
    email: ['email', 'e-mail', 'mail'],
  };
  const cab = linhas[0].map(semAcento);
  const idx = {};
  let temCabecalho = false;
  for (const campoNome of Object.keys(ALIASES)) {
    idx[campoNome] = cab.findIndex((h) => ALIASES[campoNome].includes(h));
    if (idx[campoNome] >= 0) temCabecalho = true;
  }
  const dadosLinhas = temCabecalho ? linhas.slice(1) : linhas;
  if (!temCabecalho) { idx.nome = 0; idx.telefone = 1; idx.email = 2; }

  return dadosLinhas.map((cols) => {
    const pega = (i) => (i >= 0 && cols[i] != null ? String(cols[i]).trim() : '');
    const extras = {};
    if (temCabecalho) {
      cab.forEach((h, i) => {
        if (h && !Object.values(idx).includes(i) && pega(i)) extras[h] = pega(i);
      });
    }
    return { nome: pega(idx.nome), telefone: pega(idx.telefone),
      email: pega(idx.email), dados: extras };
  }).filter((c) => c.nome || c.telefone || c.email);
}

// vCard (.vcf): vários cartões, FN/N, TEL e EMAIL com parâmetros.
function parseVcard(conteudo) {
  const texto = String(conteudo || '').replace(/\r?\n[ \t]/g, ''); // desdobra linhas
  const contatos = [];
  let atual = null;
  for (const linhaBruta of texto.split(/\r?\n/)) {
    const linha = linhaBruta.trim();
    if (/^BEGIN:VCARD$/i.test(linha)) { atual = { nome: '', telefone: '', email: '', dados: {} }; continue; }
    if (/^END:VCARD$/i.test(linha)) {
      if (atual && (atual.nome || atual.telefone || atual.email)) contatos.push(atual);
      atual = null; continue;
    }
    if (!atual) continue;
    const sep = linha.indexOf(':');
    if (sep < 0) continue;
    const chave = linha.slice(0, sep).split(';')[0].toUpperCase();
    const valor = linha.slice(sep + 1).trim().replace(/\\,/g, ',').replace(/\\;/g, ';');
    if (chave === 'FN' && valor) atual.nome = valor;
    else if (chave === 'N' && valor && !atual.nome) {
      const partes = valor.split(';').map((p) => p.trim()).filter(Boolean);
      atual.nome = [partes[1], partes[0]].filter(Boolean).join(' ') || partes.join(' ');
    } else if (chave === 'TEL' && valor && !atual.telefone) atual.telefone = valor;
    else if (chave === 'EMAIL' && valor && !atual.email) atual.email = valor;
    else if (chave === 'UID' && valor) atual.identificador_externo = valor;
  }
  return contatos;
}

// Aceita contato bruto de qualquer origem (CSV/vCard já mapeados,
// clientes do Motos com name/phone/... ou dados aninhados).
function normalizarContatoBruto(bruto, origem, canalForcado) {
  const b = bruto || {};
  const d = (b.dados && typeof b.dados === 'object') ? b.dados : {};
  const pega = (...chaves) => {
    for (const k of chaves) {
      if (b[k] != null && String(b[k]).trim() !== '') return String(b[k]).trim();
      if (d[k] != null && String(d[k]).trim() !== '') return String(d[k]).trim();
    }
    return '';
  };
  const telefone = normalizarTelefone(pega('telefone', 'phone', 'whatsapp', 'celular', 'fone', 'contato_telefone'));
  const email = normalizarEmail(pega('email', 'e-mail', 'mail'));
  let identificador = pega('identificador_externo', 'external_id', 'wa_id', 'uid');
  if (!identificador && origem === 'motos' && (b.id != null || b.origem_id != null)) {
    identificador = 'motos:' + (b.id != null ? b.id : b.origem_id);
  }
  const canal = canalForcado ||
    (telefone ? 'whatsapp' : email ? 'email' : (origem === 'motos' ? 'motos' : 'manual'));
  return {
    nome: pega('nome', 'name', 'nome_completo', 'full_name', 'cliente'),
    canal, identificador_externo: identificador, telefone, email,
    origem: origem || 'manual',
    dados: Object.assign({}, d, b.dados_extras || {}),
  };
}

function extrairPrecos(texto) {
  const precos = [];
  const re = /R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+(?:[.,]\d{2})?)/g;
  let m;
  while ((m = re.exec(String(texto || ''))) !== null) {
    precos.push(Number(m[1].replace(/\./g, '').replace(',', '.')));
  }
  return precos;
}

// Validação de contenção do rascunho. Devolve lista de problemas;
// lista vazia = pode gravar/aprovar. Preço citado tem de ser o do
// checkout (quando o preço do checkout é conhecido).
function validarRascunho(texto, opcoes) {
  const o = opcoes || {};
  const problemas = [];
  const t = String(texto || '').trim();
  if (!t) problemas.push('Texto vazio: escreva a mensagem ou escolha um modelo.');
  if (t.length > LIMITE_TEXTO) {
    problemas.push('Texto com ' + t.length + ' caracteres passa do limite de ' +
      LIMITE_TEXTO + ' do canal. Encurte.');
  }
  const baixo = t.toLowerCase();
  for (const p of PROMESSAS_PROIBIDAS) {
    if (baixo.includes(p)) {
      problemas.push('Promessa proibida detectada ("' + p.trim() +
        '"): risco de bloqueio e de propaganda enganosa. Reescreva.');
    }
  }
  const precoCheckout = o.preco_checkout != null ? Number(o.preco_checkout)
    : (o.precoCheckout != null ? Number(o.precoCheckout) : null);
  if (precoCheckout != null && !Number.isNaN(precoCheckout)) {
    for (const citado of extrairPrecos(t)) {
      if (Math.abs(citado - precoCheckout) > 0.005) {
        problemas.push('Preço citado (R$ ' + citado.toFixed(2).replace('.', ',') +
          ') difere do preço do checkout (R$ ' +
          precoCheckout.toFixed(2).replace('.', ',') +
          '): a condição anunciada tem de ser a do checkout.');
      }
    }
    if (o.preco_informado != null &&
        Math.abs(Number(o.preco_informado) - precoCheckout) > 0.005) {
      problemas.push('Preço informado difere do preço do checkout.');
    }
  }
  if (o.canal_estado === 'bloqueado') {
    problemas.push('Canal bloqueado: recorrer pelos canais oficiais e ' +
      'corrigir a causa antes de usar o reserva (contenção).');
  }
  const limite = o.limite_identicos || LIMITE_IDENTICOS;
  if ((o.identicos_recentes || 0) >= limite) {
    problemas.push('Mesmo texto já usado em ' + o.identicos_recentes +
      ' rascunhos recentes: variar o texto para não repetir em massa ' +
      '(regra anti-bloqueio).');
  }
  return problemas;
}

function aplicarModelo(textoModelo, contato) {
  const c = contato || {};
  const primeiro = String(c.nome || '').trim().split(/\s+/)[0] || '';
  return String(textoModelo || '')
    .replace(/\{\{\s*nome\s*\}\}/gi, c.nome || '')
    .replace(/\{\{\s*primeiro_nome\s*\}\}/gi, primeiro)
    .replace(/\{\{\s*telefone\s*\}\}/gi, c.telefone || '')
    .replace(/\{\{\s*email\s*\}\}/gi, c.email || '');
}

// Estado de conexão derivado da tabela canais: só está conectado para
// enviar quem está vinculado/ativo E com escrita ligada no adaptador.
function estadoCanalInbox(canal, tipo) {
  if (!canal) {
    return { tipo: tipo || '', conectado: false, estado: 'nao_cadastrado',
      motivo: 'canal não cadastrado/vinculado em canais' };
  }
  const vinculado = ['vinculado', 'ativo'].includes(canal.estado);
  const conectado = vinculado && canal.escrita === true;
  return {
    canal_id: canal.id || null, nome: canal.nome || '', tipo: canal.tipo || tipo || '',
    papel: canal.papel || 'principal', estado: canal.estado || 'a_criar',
    adaptador: canal.adaptador || '', leitura: canal.leitura === true,
    escrita: canal.escrita === true, conectado,
    motivo: conectado ? 'canal vinculado com escrita ligada'
      : !vinculado ? 'canal está "' + (canal.estado || 'a_criar') + '", ainda não vinculado'
      : 'canal vinculado só para leitura (escrita desligada no adaptador)',
  };
}

// Payload do WhatsApp Cloud API -> mensagens/status normalizados.
function extrairWebhookWhatsApp(payload) {
  const mensagens = [], statuses = [];
  let phoneNumberId = '', displayPhone = '';
  const entries = (payload && payload.entry) || [];
  for (const entry of entries) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      if (v.metadata) {
        phoneNumberId = v.metadata.phone_number_id || phoneNumberId;
        displayPhone = v.metadata.display_phone_number || displayPhone;
      }
      const nomes = {};
      for (const c of v.contacts || []) {
        if (c.wa_id) nomes[c.wa_id] = (c.profile && c.profile.name) || '';
      }
      for (const msg of v.messages || []) {
        const tipo = msg.type || 'text';
        let texto = '';
        if (tipo === 'text') texto = (msg.text && msg.text.body) || '';
        else if (tipo === 'button') texto = (msg.button && msg.button.text) || '';
        else if (tipo === 'interactive') {
          const i = msg.interactive || {};
          texto = (i.button_reply && i.button_reply.title) ||
            (i.list_reply && i.list_reply.title) || '[resposta interativa]';
        } else if (['image', 'video', 'document'].includes(tipo)) {
          texto = (msg[tipo] && msg[tipo].caption) || ('[' + tipo + ' recebido]');
        } else if (tipo === 'audio') texto = '[áudio recebido]';
        else if (tipo === 'location') texto = '[localização recebida]';
        else if (tipo === 'reaction') texto = (msg.reaction && msg.reaction.emoji) || '[reação]';
        else texto = '[' + tipo + ' recebido]';
        mensagens.push({
          external_id: msg.id || '',
          wa_id: msg.from || '',
          nome: nomes[msg.from] || '',
          telefone: normalizarTelefone(msg.from),
          texto, tipo,
          timestamp: msg.timestamp
            ? new Date(Number(msg.timestamp) * 1000).toISOString() : null,
        });
      }
      for (const st of v.statuses || []) {
        statuses.push({ external_id: st.id || '', status: st.status || '',
          wa_id: st.recipient_id || '',
          timestamp: st.timestamp
            ? new Date(Number(st.timestamp) * 1000).toISOString() : null });
      }
    }
  }
  return { mensagens, statuses, phone_number_id: phoneNumberId,
    display_phone_number: displayPhone };
}

// ---------- módulo com rotas /api/inbox/* ----------

function criarInbox(deps) {
  const sql = (deps && (deps.sql || deps.sqlNeon));
  if (!sql) throw new Error('criarInbox precisa de { sql } (sql(env, query, params))');

  function json(status, corpo) {
    return new Response(JSON.stringify(corpo), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
        'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS' },
    });
  }
  const erro = (status, msg) => Object.assign(new Error(msg), { status });
  const inteiro = (v, padrao, min, max) => {
    const n = parseInt(v, 10);
    return Number.isNaN(n) ? padrao : Math.min(max, Math.max(min, n));
  };

  function exigirAdmin(req, env) {
    if (!env.ADMIN_TOKEN) throw erro(503, 'ADMIN_TOKEN não configurado no servidor; Inbox desligado');
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cab || cab !== env.ADMIN_TOKEN) throw erro(401, 'Token Admin ausente ou inválido');
  }

  async function canalPorTipo(env, tipo) {
    if (!tipo || tipo === 'manual' || tipo === 'motos') return null;
    const rows = await sql(env,
      `select * from canais where tipo = $1
       order by (estado in ('vinculado','ativo')) desc,
                (papel = 'principal') desc, id limit 1`, [tipo]);
    return rows[0] || null;
  }
  async function canalDaConversa(env, conversa) {
    if (conversa.canal_id) {
      const rows = await sql(env, 'select * from canais where id = $1', [conversa.canal_id]);
      if (rows[0]) return rows[0];
    }
    return canalPorTipo(env, conversa.canal);
  }

  // Upsert de contato com dedupe por canal+identificador/telefone/e-mail.
  // Nunca rebaixa um contato WhatsApp para manual nem troca o wa_id por
  // id de importação.
  async function upsertContato(env, novo) {
    const buscar = () => sql(env,
      `select * from inbox_contatos
       where (canal = $1 and identificador_externo = $2 and $2 <> '')
          or (telefone = $3 and $3 <> '')
          or (email = $4 and $4 <> '')
       order by id limit 1`,
      [novo.canal, novo.identificador_externo || '', novo.telefone || '', novo.email || '']);
    const existentes = await buscar();
    if (existentes.length) {
      const ex = existentes[0];
      const prioridade = { whatsapp: 3, facebook: 3, instagram: 3, email: 2, manual: 1, motos: 1 };
      const canal = (prioridade[novo.canal] || 1) > (prioridade[ex.canal] || 1)
        ? novo.canal : ex.canal;
      const identificador = (!ex.identificador_externo ||
          novo.origem === 'whatsapp_webhook' ||
          (novo.identificador_externo &&
            !String(novo.identificador_externo).startsWith('motos:')))
        ? (novo.identificador_externo || ex.identificador_externo)
        : ex.identificador_externo;
      const rows = await sql(env,
        `update inbox_contatos set nome = $2, canal = $3,
           identificador_externo = $4, telefone = $5, email = $6,
           origem = $7, dados = $8::jsonb, atualizado_em = now()
         where id = $1 returning *`,
        [ex.id, ex.nome || novo.nome || '', canal, identificador || null,
         novo.telefone || ex.telefone || '', novo.email || ex.email || '',
         novo.origem || ex.origem || '',
         JSON.stringify(Object.assign({}, ex.dados || {}, novo.dados || {}))]);
      return { contato: rows[0] || ex, novo: false };
    }
    const rows = await sql(env,
      `insert into inbox_contatos
         (nome, canal, identificador_externo, telefone, email, origem, dados)
       values ($1,$2,$3,$4,$5,$6,$7::jsonb) returning *`,
      [novo.nome || '', novo.canal, novo.identificador_externo || null,
       novo.telefone || '', novo.email || '', novo.origem || '',
       JSON.stringify(novo.dados || {})]);
    if (rows[0]) return { contato: rows[0], novo: true };
    const deNovo = await buscar(); // corrida com índice único: relê
    return { contato: deNovo[0], novo: false };
  }

  async function upsertConversa(env, contato, canal, canalId, identificador, resumo) {
    if (identificador) {
      const rows = await sql(env,
        'select * from inbox_conversas where canal = $1 and identificador_externo = $2 limit 1',
        [canal, identificador]);
      if (rows.length) {
        let conversa = rows[0];
        if (!conversa.canal_id && canalId) {
          const upd = await sql(env,
            'update inbox_conversas set canal_id = $2, atualizado_em = now() where id = $1 returning *',
            [conversa.id, canalId]);
          if (upd[0]) conversa = upd[0];
        }
        return { conversa, nova: false };
      }
    }
    const rows = await sql(env,
      `insert into inbox_conversas
         (contato_id, canal, canal_id, identificador_externo, estado,
          nao_lidas, ultima_mensagem_em, ultima_mensagem_resumo)
       values ($1,$2,$3,$4,'aberta',0,
               case when $5 <> '' then now() else null end, $5)
       returning *`,
      [contato.id, canal, canalId || null, identificador || null, resumo || '']);
    return { conversa: rows[0], nova: true };
  }

  async function inserirMensagem(env, m) {
    const rows = await sql(env,
      `insert into inbox_mensagens
         (conversa_id, contato_id, canal, external_id, direcao, estado,
          autor, texto, tipo, modelo_id, dados)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)
       on conflict (canal, external_id)
         where external_id is not null and external_id <> ''
       do nothing returning *`,
      [m.conversa_id, m.contato_id || null, m.canal, m.external_id || null,
       m.direcao, m.estado, m.autor || '', m.texto || '', m.tipo || 'text',
       m.modelo_id || null, JSON.stringify(m.dados || {})]);
    return rows[0] || null; // null = duplicada (idempotência)
  }

  async function etiquetasDaConversa(env, conversaId) {
    return sql(env,
      `select e.* from inbox_conversa_etiquetas ce
       join inbox_etiquetas e on e.id = ce.etiqueta_id
       where ce.conversa_id = $1 order by e.nome`, [conversaId]);
  }

  // Assinatura oficial da Meta (X-Hub-Signature-256), quando há segredo.
  async function assinaturaValida(req, corpoBruto, segredo) {
    const cab = req.headers.get('x-hub-signature-256') || '';
    if (!cab.startsWith('sha256=') || !globalThis.crypto || !crypto.subtle) return false;
    const chave = await crypto.subtle.importKey('raw',
      new TextEncoder().encode(segredo), { name: 'HMAC', hash: 'SHA-256' },
      false, ['sign']);
    const assinatura = await crypto.subtle.sign('HMAC', chave,
      new TextEncoder().encode(corpoBruto));
    const hex = [...new Uint8Array(assinatura)]
      .map((b) => b.toString(16).padStart(2, '0')).join('');
    return hex === cab.slice('sha256='.length).toLowerCase();
  }

  async function tratarWebhook(req, env, url) {
    if (req.method === 'GET') {
      if (!env.WHATSAPP_VERIFY_TOKEN) {
        return new Response('WHATSAPP_VERIFY_TOKEN não configurado', { status: 503 });
      }
      const modo = url.searchParams.get('hub.mode');
      const token = url.searchParams.get('hub.verify_token');
      const desafio = url.searchParams.get('hub.challenge') || '';
      if (modo === 'subscribe' && token === env.WHATSAPP_VERIFY_TOKEN) {
        return new Response(desafio, { status: 200,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
      return new Response('Verificação recusada', { status: 403 });
    }
    if (req.method !== 'POST') throw erro(405, 'Método não aceito no webhook');
    const bruto = await req.text();
    if (env.WHATSAPP_APP_SECRET &&
        !(await assinaturaValida(req, bruto, env.WHATSAPP_APP_SECRET))) {
      throw erro(401, 'Assinatura do webhook inválida');
    }
    let payload;
    try { payload = JSON.parse(bruto || '{}'); }
    catch { throw erro(400, 'Payload do webhook não é JSON válido'); }
    const extraido = extrairWebhookWhatsApp(payload);
    if (!extraido.mensagens.length && !extraido.statuses.length) {
      return json(200, { ok: true, ignorado: true,
        aviso: 'Payload sem mensagens/status do WhatsApp; nada gravado.' });
    }
    const canalRow = await canalPorTipo(env, 'whatsapp');
    let recebidas = 0, duplicadas = 0, statusesAtualizados = 0;
    for (const msg of extraido.mensagens) {
      if (!msg.wa_id) continue;
      const { contato } = await upsertContato(env, {
        nome: msg.nome, canal: 'whatsapp', identificador_externo: msg.wa_id,
        telefone: msg.telefone, email: '', origem: 'whatsapp_webhook',
        dados: { wa_id: msg.wa_id } });
      const { conversa } = await upsertConversa(env, contato, 'whatsapp',
        canalRow ? canalRow.id : null, msg.wa_id, msg.texto.slice(0, 120));
      const gravada = await inserirMensagem(env, {
        conversa_id: conversa.id, contato_id: contato.id, canal: 'whatsapp',
        external_id: msg.external_id, direcao: 'entrada', estado: 'recebida',
        autor: 'contato', texto: msg.texto, tipo: msg.tipo,
        dados: { timestamp: msg.timestamp, phone_number_id: extraido.phone_number_id } });
      if (gravada) {
        recebidas++;
        await sql(env,
          `update inbox_conversas set nao_lidas = nao_lidas + $2,
             ultima_mensagem_em = now(), ultima_mensagem_resumo = $3,
             estado = $4, atualizado_em = now() where id = $1 returning *`,
          [conversa.id, 1, msg.texto.slice(0, 120), 'aberta']);
      } else duplicadas++;
    }
    for (const st of extraido.statuses) {
      if (!st.external_id) continue;
      const rows = await sql(env,
        `update inbox_mensagens
         set dados = coalesce(dados,'{}'::jsonb) || $3::jsonb,
             atualizado_em = now()
         where canal = $1 and external_id = $2 returning id`,
        ['whatsapp', st.external_id,
         JSON.stringify({ status_whatsapp: st.status, status_em: st.timestamp })]);
      if (rows.length) statusesAtualizados++;
    }
    return json(200, { ok: true, recebidas, duplicadas, statusesAtualizados,
      assinatura_verificada: Boolean(env.WHATSAPP_APP_SECRET) });
  }

  async function tratar(req, env) {
    const url = new URL(req.url);
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    if (caminho !== '/api/inbox' && !caminho.startsWith('/api/inbox/')) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      if (caminho === '/api/inbox/webhook/whatsapp' || caminho === '/api/inbox/webhook') {
        return await tratarWebhook(req, env, url);
      }
      exigirAdmin(req, env);
      const corpo = req.method === 'GET' || req.method === 'DELETE'
        ? {} : await req.json().catch(() => ({}));
      const q = url.searchParams;

      if (caminho === '/api/inbox' && req.method === 'GET') {
        return json(200, { ok: true, servico: 'dinka02-inbox',
          aviso: 'Nada é enviado sem aprovação; aprovada fica aprovada_sem_enviar.' });
      }

      // Resumo: contagens por canal/estado + estado dos canais (canais).
      if (caminho === '/api/inbox/resumo' && req.method === 'GET') {
        const [porCanalEstado, mensagens, totais, canaisRows] = await Promise.all([
          sql(env, `select canal, estado, count(*)::int as total,
                      coalesce(sum(nao_lidas),0)::int as nao_lidas
                    from inbox_conversas group by canal, estado
                    order by canal, estado`, []),
          sql(env, `select direcao, estado, count(*)::int as total
                    from inbox_mensagens group by direcao, estado
                    order by direcao, estado`, []),
          sql(env, `select
              (select count(*)::int from inbox_contatos) as contatos,
              (select count(*)::int from inbox_conversas) as conversas,
              (select coalesce(sum(nao_lidas),0)::int from inbox_conversas) as nao_lidas,
              (select count(*)::int from inbox_mensagens where estado = 'rascunho') as rascunhos_aguardando_aprovacao,
              (select count(*)::int from inbox_mensagens where estado = 'aprovada_sem_enviar') as aprovadas_sem_enviar,
              (select count(*)::int from inbox_modelos where ativo) as modelos_ativos,
              (select count(*)::int from inbox_etiquetas) as etiquetas`, []),
          sql(env, `select id, nome, tipo, estado, papel, identificador,
                      adaptador, leitura, escrita
                    from canais order by grupo, id`, []),
        ]);
        const canais = canaisRows.map((c) => estadoCanalInbox(c));
        const tiposComConversa = [...new Set(porCanalEstado.map((r) => r.canal))];
        for (const tipo of tiposComConversa) {
          if (!canais.some((c) => c.tipo === tipo)) canais.push(estadoCanalInbox(null, tipo));
        }
        return json(200, Object.assign({}, totais[0] || {}, {
          por_canal_estado: porCanalEstado,
          mensagens_por_estado: mensagens,
          canais,
          aviso: 'Aprovada sem enviar não é enviada: envio exige canal conectado e adaptador ligado.',
        }));
      }

      // Lista de conversas com busca/canal/estado/etiqueta.
      if (caminho === '/api/inbox/conversas' && req.method === 'GET') {
        const condicoes = [], params = [];
        const busca = (q.get('busca') || '').trim();
        if (busca) {
          params.push('%' + busca + '%');
          condicoes.push(`(ct.nome ilike $${params.length} or ct.telefone ilike $${params.length}
            or ct.email ilike $${params.length} or c.ultima_mensagem_resumo ilike $${params.length})`);
        }
        if (q.get('canal')) { params.push(q.get('canal')); condicoes.push('c.canal = $' + params.length); }
        if (q.get('estado')) { params.push(q.get('estado')); condicoes.push('c.estado = $' + params.length); }
        if (q.get('etiqueta')) {
          params.push('%' + q.get('etiqueta').trim() + '%');
          condicoes.push(`exists (select 1 from inbox_conversa_etiquetas ce2
            join inbox_etiquetas e2 on e2.id = ce2.etiqueta_id
            where ce2.conversa_id = c.id and e2.nome ilike $${params.length})`);
        }
        params.push(inteiro(q.get('limite'), 50, 1, 200),
          inteiro(q.get('deslocamento'), 0, 0, 100000));
        const rows = await sql(env,
          `select c.*, ct.nome as contato_nome, ct.telefone as contato_telefone,
                  ct.email as contato_email,
                  coalesce((select array_agg(e.nome order by e.nome)
                            from inbox_conversa_etiquetas ce
                            join inbox_etiquetas e on e.id = ce.etiqueta_id
                            where ce.conversa_id = c.id), '{}') as etiquetas
           from inbox_conversas c
           join inbox_contatos ct on ct.id = c.contato_id
           ${condicoes.length ? 'where ' + condicoes.join(' and ') : ''}
           order by c.ultima_mensagem_em desc nulls last, c.id desc
           limit $${params.length - 1} offset $${params.length}`, params);
        return json(200, { conversas: rows, total: rows.length });
      }

      if (caminho === '/api/inbox/contatos' && req.method === 'GET') {
        const condicoes = ['1=1'], params = [];
        const busca = (q.get('busca') || '').trim();
        if (busca) {
          params.push('%' + busca + '%');
          condicoes.push(`(nome ilike $${params.length} or telefone ilike $${params.length}
            or email ilike $${params.length})`);
        }
        if (q.get('canal')) { params.push(q.get('canal')); condicoes.push('canal = $' + params.length); }
        params.push(inteiro(q.get('limite'), 50, 1, 200),
          inteiro(q.get('deslocamento'), 0, 0, 100000));
        const rows = await sql(env,
          `select * from inbox_contatos where ${condicoes.join(' and ')}
           order by id desc limit $${params.length - 1} offset $${params.length}`, params);
        return json(200, { contatos: rows, total: rows.length });
      }

      // Detalhe da conversa com mensagens e etiquetas.
      const mConversa = caminho.match(/^\/api\/inbox\/conversa\/(\d+)$/);
      if (mConversa && req.method === 'GET') {
        const id = parseInt(mConversa[1], 10);
        const rows = await sql(env,
          `select c.*, ct.nome as contato_nome, ct.telefone as contato_telefone,
                  ct.email as contato_email, ct.canal as contato_canal,
                  ct.identificador_externo as contato_identificador
           from inbox_conversas c
           join inbox_contatos ct on ct.id = c.contato_id
           where c.id = $1`, [id]);
        if (!rows.length) throw erro(404, 'Conversa não encontrada: ' + id);
        const [mensagens, etiquetas, canalRow] = await Promise.all([
          sql(env, `select * from inbox_mensagens where conversa_id = $1
                    order by criado_em, id`, [id]),
          etiquetasDaConversa(env, id),
          canalDaConversa(env, rows[0]),
        ]);
        return json(200, { conversa: rows[0], mensagens, etiquetas,
          canal: estadoCanalInbox(canalRow, rows[0].canal) });
      }

      // Importar contatos (CSV/vCard/Motos): só cadastro, zero envio.
      if (caminho === '/api/inbox/importar-contatos' && req.method === 'POST') {
        const formato = String(corpo.formato || '').toLowerCase();
        if (!['csv', 'vcard', 'motos'].includes(formato)) {
          throw erro(400, 'Formato inválido: use csv, vcard ou motos');
        }
        if (typeof corpo.conteudo === 'string' && corpo.conteudo.length > 2 * 1024 * 1024) {
          throw erro(413, 'Arquivo grande demais (máx. 2 MB por importação)');
        }
        let brutos;
        if (Array.isArray(corpo.contatos)) brutos = corpo.contatos;
        else if (formato === 'csv') brutos = parseCsv(corpo.conteudo);
        else if (formato === 'vcard') brutos = parseVcard(corpo.conteudo);
        else {
          let parsed = null;
          try { parsed = JSON.parse(corpo.conteudo || 'null'); } catch { /* abaixo */ }
          brutos = Array.isArray(parsed) ? parsed
            : (parsed && (parsed.contatos || parsed.clientes)) || null;
          if (!brutos) throw erro(400, 'Formato motos: envie contatos[] ou conteudo JSON com a lista');
        }
        if (!Array.isArray(brutos) || !brutos.length) {
          throw erro(400, 'Nenhum contato encontrado no conteúdo enviado');
        }
        if (brutos.length > LIMITE_IMPORTACAO) {
          throw erro(413, 'Importação com ' + brutos.length + ' contatos passa do limite de ' +
            LIMITE_IMPORTACAO + ' por vez (anti-massa). Divida em partes menores.');
        }
        const canalForcado = corpo.canal
          ? String(corpo.canal).toLowerCase().replace(/[^a-z_]/g, '') : '';
        const vistos = new Set();
        let novos = 0, atualizados = 0, duplicados = 0, ignorados = 0, conversasCriadas = 0;
        const canalCache = {};
        for (const bruto of brutos) {
          const c = normalizarContatoBruto(bruto, formato, canalForcado || undefined);
          if (!c.telefone && !c.email && !c.identificador_externo) { ignorados++; continue; }
          const chave = c.telefone || c.email || (c.canal + ':' + c.identificador_externo);
          if (vistos.has(chave)) { duplicados++; continue; }
          vistos.add(chave);
          const { contato, novo } = await upsertContato(env, c);
          if (novo) novos++; else atualizados++;
          if (!(c.canal in canalCache)) canalCache[c.canal] = await canalPorTipo(env, c.canal);
          const canalRow = canalCache[c.canal];
          const identificadorConversa = c.canal === 'whatsapp'
            ? (contato.identificador_externo && !String(contato.identificador_externo).startsWith('motos:')
                ? contato.identificador_externo : (c.telefone || contato.telefone))
            : c.canal === 'email' ? (c.email || contato.email)
            : (c.identificador_externo || c.telefone || c.email);
          const { nova } = await upsertConversa(env, contato, c.canal,
            canalRow ? canalRow.id : null, identificadorConversa, '');
          if (nova) conversasCriadas++;
        }
        await sql(env,
          `insert into inbox_importacoes
             (formato, total_recebidos, novos, atualizados, duplicados, ignorados, enviados)
           values ($1,$2,$3,$4,$5,$6,0) returning id`,
          [formato, brutos.length, novos, atualizados, duplicados, ignorados]);
        return json(200, { ok: true, formato, total_recebidos: brutos.length,
          novos, atualizados, duplicados_no_arquivo: duplicados, ignorados,
          conversas_criadas: conversasCriadas, enviados: 0,
          aviso: 'Importação só cadastra contatos/conversas. Nada foi enviado ' +
            'e nenhum rascunho foi criado em massa.' });
      }

      // Rascunho de resposta numa conversa (aguardando aprovação).
      const mRascunho = caminho.match(/^\/api\/inbox\/conversa\/(\d+)\/rascunho$/);
      if (mRascunho && req.method === 'POST') {
        const conversaId = parseInt(mRascunho[1], 10);
        const convRows = await sql(env,
          'select * from inbox_conversas where id = $1', [conversaId]);
        if (!convRows.length) throw erro(404, 'Conversa não encontrada: ' + conversaId);
        const conversa = convRows[0];
        const contatoRows = await sql(env,
          'select * from inbox_contatos where id = $1', [conversa.contato_id]);
        const contato = contatoRows[0] || {};
        let modelo = null;
        if (corpo.modelo_id) {
          const modRows = await sql(env,
            'select * from inbox_modelos where id = $1', [parseInt(corpo.modelo_id, 10)]);
          if (!modRows.length) throw erro(404, 'Modelo não encontrado: ' + corpo.modelo_id);
          modelo = modRows[0];
        }
        const texto = String(corpo.texto || '').trim() ||
          (modelo ? aplicarModelo(modelo.texto, contato) : '');
        const precoCheckout = corpo.preco_checkout != null ? corpo.preco_checkout
          : ((conversa.dados || {}).preco_checkout != null
              ? conversa.dados.preco_checkout : null);
        const canalRow = await canalDaConversa(env, conversa);
        const identicos = await sql(env,
          `select count(*)::int as total from inbox_mensagens
           where direcao = 'saida' and texto = $1
             and criado_em > now() - interval '24 hours'`, [texto]);
        const problemas = validarRascunho(texto, {
          preco_checkout: precoCheckout,
          preco_informado: corpo.preco_informado,
          canal_estado: canalRow ? canalRow.estado : '',
          identicos_recentes: identicos[0] ? identicos[0].total : 0,
        });
        if (problemas.length) {
          throw erro(422, 'Contenção barrou o rascunho: ' + problemas.join(' '));
        }
        const mensagem = await inserirMensagem(env, {
          conversa_id: conversaId, contato_id: conversa.contato_id,
          canal: conversa.canal, external_id: null, direcao: 'saida',
          estado: 'rascunho', autor: 'renato', texto, tipo: 'text',
          modelo_id: modelo ? modelo.id : null,
          dados: { preco_checkout: precoCheckout, origem: 'inbox' } });
        await sql(env,
          `update inbox_conversas set nao_lidas = nao_lidas + $2,
             ultima_mensagem_em = now(), ultima_mensagem_resumo = $3,
             estado = $4, atualizado_em = now() where id = $1 returning *`,
          [conversaId, 0, texto.slice(0, 120), 'aguardando']);
        return json(201, { ok: true, mensagem, enviado: false,
          canal: estadoCanalInbox(canalRow, conversa.canal),
          aviso: 'Rascunho aguardando aprovação do Renato. Nada foi enviado.' });
      }

      // Aprovar/rejeitar rascunho. Aprovar NÃO envia: fica
      // 'aprovada_sem_enviar' (canal não conectado, ou adaptador de
      // envio ainda não ligado). Nunca finge envio.
      const mAcao = caminho.match(/^\/api\/inbox\/mensagem\/(\d+)\/(aprovar|rejeitar)$/);
      if (mAcao && req.method === 'POST') {
        const id = parseInt(mAcao[1], 10), acao = mAcao[2];
        const rows = await sql(env, 'select * from inbox_mensagens where id = $1', [id]);
        if (!rows.length) throw erro(404, 'Mensagem não encontrada: ' + id);
        const mensagem = rows[0];
        if (mensagem.direcao !== 'saida' || mensagem.estado !== 'rascunho') {
          throw erro(409, 'Só rascunho de saída pode ser aprovado/rejeitado ' +
            '(estado atual: ' + mensagem.estado + ')');
        }
        if (acao === 'rejeitar') {
          const upd = await sql(env,
            `update inbox_mensagens set estado = $2,
               aprovada_em = case when $2 = 'aprovada_sem_enviar' then now() else aprovada_em end,
               aprovada_por = $3, rejeitada_motivo = $4,
               dados = coalesce(dados,'{}'::jsonb) || $5::jsonb,
               atualizado_em = now() where id = $1 returning *`,
            [id, 'rejeitada', '', String(corpo.motivo || ''), JSON.stringify({})]);
          return json(200, { ok: true, mensagem: upd[0], enviado: false,
            aviso: 'Rascunho rejeitado. Nada foi enviado.' });
        }
        const problemas = validarRascunho(mensagem.texto, {
          preco_checkout: (mensagem.dados || {}).preco_checkout,
        });
        if (problemas.length) {
          throw erro(422, 'Contenção barrou a aprovação: ' + problemas.join(' '));
        }
        const convRows = await sql(env,
          'select * from inbox_conversas where id = $1', [mensagem.conversa_id]);
        const conversa = convRows[0] || { canal: mensagem.canal };
        const canalInfo = estadoCanalInbox(
          await canalDaConversa(env, conversa), conversa.canal);
        const motivoSemEnvio = canalInfo.conectado
          ? 'Canal conectado, mas o envio ainda não está ligado nesta etapa: ' +
            'aprovada sem enviar, nenhum disparo feito.'
          : 'Canal não conectado (' + canalInfo.motivo + '): aprovada sem enviar.';
        const upd = await sql(env,
          `update inbox_mensagens set estado = $2,
             aprovada_em = case when $2 = 'aprovada_sem_enviar' then now() else aprovada_em end,
             aprovada_por = $3, rejeitada_motivo = $4,
             dados = coalesce(dados,'{}'::jsonb) || $5::jsonb,
             atualizado_em = now() where id = $1 returning *`,
          [id, 'aprovada_sem_enviar', String(corpo.aprovada_por || 'Renato'), '',
           JSON.stringify({ canal_conectado: canalInfo.conectado,
             motivo_sem_envio: motivoSemEnvio })]);
        return json(200, { ok: true, mensagem: upd[0], enviado: false,
          estado: 'aprovada_sem_enviar', canal: canalInfo,
          aviso: 'Aprovada, mas NÃO enviada. ' + motivoSemEnvio });
      }

      // Marcar lida / mudar estado da conversa.
      const mLida = caminho.match(/^\/api\/inbox\/conversa\/(\d+)\/marcar-lida$/);
      if (mLida && req.method === 'POST') {
        const rows = await sql(env,
          'update inbox_conversas set nao_lidas = 0, atualizado_em = now() where id = $1 returning *',
          [parseInt(mLida[1], 10)]);
        if (!rows.length) throw erro(404, 'Conversa não encontrada: ' + mLida[1]);
        return json(200, { ok: true, conversa: rows[0] });
      }
      const mEstado = caminho.match(/^\/api\/inbox\/conversa\/(\d+)\/estado$/);
      if (mEstado && req.method === 'POST') {
        if (!ESTADOS_CONVERSA.includes(corpo.estado)) {
          throw erro(400, 'Estado inválido: use ' + ESTADOS_CONVERSA.join(', '));
        }
        const rows = await sql(env,
          'update inbox_conversas set estado = $2, atualizado_em = now() where id = $1 returning *',
          [parseInt(mEstado[1], 10), corpo.estado]);
        if (!rows.length) throw erro(404, 'Conversa não encontrada: ' + mEstado[1]);
        return json(200, { ok: true, conversa: rows[0] });
      }

      // Etiquetas da conversa: ligar/desligar.
      const mEtiq = caminho.match(/^\/api\/inbox\/conversa\/(\d+)\/etiquetas(\/remover)?$/);
      if (mEtiq && req.method === 'POST') {
        const conversaId = parseInt(mEtiq[1], 10);
        const convRows = await sql(env,
          'select * from inbox_conversas where id = $1', [conversaId]);
        if (!convRows.length) throw erro(404, 'Conversa não encontrada: ' + conversaId);
        let etiquetaId = corpo.etiqueta_id ? parseInt(corpo.etiqueta_id, 10) : null;
        if (!etiquetaId && corpo.nome) {
          const rows = await sql(env,
            `insert into inbox_etiquetas (nome, cor, descricao) values ($1,$2,$3)
             on conflict (lower(nome)) do update set
               cor = excluded.cor, descricao = excluded.descricao,
               atualizado_em = now() returning *`,
            [String(corpo.nome).trim(), String(corpo.cor || ''),
             String(corpo.descricao || '')]);
          etiquetaId = rows[0].id;
        }
        if (!etiquetaId) throw erro(400, 'Informe etiqueta_id ou nome da etiqueta');
        if (mEtiq[2]) {
          await sql(env,
            `delete from inbox_conversa_etiquetas
             where conversa_id = $1 and etiqueta_id = $2 returning etiqueta_id`,
            [conversaId, etiquetaId]);
        } else {
          await sql(env,
            `insert into inbox_conversa_etiquetas (conversa_id, etiqueta_id)
             values ($1,$2) on conflict do nothing
             returning conversa_id, etiqueta_id`,
            [conversaId, etiquetaId]);
        }
        return json(200, { ok: true,
          etiquetas: await etiquetasDaConversa(env, conversaId) });
      }

      // CRUD simples de modelos.
      if (caminho === '/api/inbox/modelos' && req.method === 'GET') {
        const rows = await sql(env,
          `select * from inbox_modelos
           where ($1 = '' or canal = $1 or canal = '') order by nome`,
          [q.get('canal') || '']);
        return json(200, { modelos: rows });
      }
      if (caminho === '/api/inbox/modelos' && req.method === 'POST') {
        const nome = String(corpo.nome || '').trim();
        const texto = String(corpo.texto || '').trim();
        if (!nome || !texto) throw erro(400, 'Modelo precisa de nome e texto');
        const problemas = validarRascunho(texto, {});
        if (problemas.length) throw erro(422, 'Contenção barrou o modelo: ' + problemas.join(' '));
        const rows = await sql(env,
          `insert into inbox_modelos (nome, canal, texto, ativo)
           values ($1,$2,$3,$4)
           on conflict (nome, canal) do update set texto = excluded.texto,
             ativo = excluded.ativo, atualizado_em = now() returning *`,
          [nome, String(corpo.canal || ''), texto, corpo.ativo !== false]);
        return json(201, { ok: true, modelo: rows[0] });
      }
      const mModelo = caminho.match(/^\/api\/inbox\/modelos\/(\d+)(\/excluir)?$/);
      if (mModelo && (req.method === 'POST' || req.method === 'DELETE')) {
        const id = parseInt(mModelo[1], 10);
        if (mModelo[2] || req.method === 'DELETE') {
          const rows = await sql(env,
            'delete from inbox_modelos where id = $1 returning id', [id]);
          if (!rows.length) throw erro(404, 'Modelo não encontrado: ' + id);
          return json(200, { ok: true, excluido: id });
        }
        const atuais = await sql(env, 'select * from inbox_modelos where id = $1', [id]);
        if (!atuais.length) throw erro(404, 'Modelo não encontrado: ' + id);
        const nome = String(corpo.nome != null ? corpo.nome : atuais[0].nome).trim();
        const texto = String(corpo.texto != null ? corpo.texto : atuais[0].texto).trim();
        if (!nome || !texto) throw erro(400, 'Modelo precisa de nome e texto');
        const problemas = validarRascunho(texto, {});
        if (problemas.length) throw erro(422, 'Contenção barrou o modelo: ' + problemas.join(' '));
        const rows = await sql(env,
          `update inbox_modelos set nome = $2, canal = $3, texto = $4,
             ativo = $5, atualizado_em = now() where id = $1 returning *`,
          [id, nome, String(corpo.canal != null ? corpo.canal : atuais[0].canal || ''),
           texto, corpo.ativo != null ? corpo.ativo !== false : atuais[0].ativo !== false]);
        return json(200, { ok: true, modelo: rows[0] });
      }

      // CRUD simples de etiquetas.
      if (caminho === '/api/inbox/etiquetas' && req.method === 'GET') {
        const rows = await sql(env,
          'select * from inbox_etiquetas order by nome', []);
        return json(200, { etiquetas: rows });
      }
      if (caminho === '/api/inbox/etiquetas' && req.method === 'POST') {
        const nome = String(corpo.nome || '').trim();
        if (!nome) throw erro(400, 'Etiqueta precisa de nome');
        const rows = await sql(env,
          `insert into inbox_etiquetas (nome, cor, descricao) values ($1,$2,$3)
           on conflict (lower(nome)) do update set cor = excluded.cor,
             descricao = excluded.descricao, atualizado_em = now() returning *`,
          [nome, String(corpo.cor || ''), String(corpo.descricao || '')]);
        return json(201, { ok: true, etiqueta: rows[0] });
      }
      const mEtiqueta = caminho.match(/^\/api\/inbox\/etiquetas\/(\d+)(\/excluir)?$/);
      if (mEtiqueta && (req.method === 'POST' || req.method === 'DELETE')) {
        const id = parseInt(mEtiqueta[1], 10);
        if (mEtiqueta[2] || req.method === 'DELETE') {
          const rows = await sql(env,
            'delete from inbox_etiquetas where id = $1 returning id', [id]);
          if (!rows.length) throw erro(404, 'Etiqueta não encontrada: ' + id);
          return json(200, { ok: true, excluido: id });
        }
        const atuais = await sql(env, 'select * from inbox_etiquetas where id = $1', [id]);
        if (!atuais.length) throw erro(404, 'Etiqueta não encontrada: ' + id);
        const nome = String(corpo.nome != null ? corpo.nome : atuais[0].nome).trim();
        if (!nome) throw erro(400, 'Etiqueta precisa de nome');
        const rows = await sql(env,
          `update inbox_etiquetas set nome = $2, cor = $3, descricao = $4,
             atualizado_em = now() where id = $1 returning *`,
          [id, nome,
           String(corpo.cor != null ? corpo.cor : atuais[0].cor || ''),
           String(corpo.descricao != null ? corpo.descricao : atuais[0].descricao || '')]);
        return json(200, { ok: true, etiqueta: rows[0] });
      }

      return json(404, { erro: 'Rota do Inbox não encontrada: ' + caminho });
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }

  return { tratar };
}


return { criarInbox };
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
  versao: '0.3.0',
  tabelas: ['lojas', 'canais', 'produtos', 'publicacoes',
    'publicacao_canais', 'clientes', 'interacoes', 'pedidos', 'contas',
    'estoque', 'contencao_registros', 'sincronizacoes', 'categorias'],
  publicas: ['lojas', 'canais', 'produtos', 'categorias'],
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


      // Sincronizar produtos E categorias de todas as lojas
      // (Motos03, Kaiross01, Logzz02, InvistaTop01), idempotente.
      if (caminho === '/api/dinka02/sincronizar' && req.method === 'POST') {
        exigirAdmin(req, env);
        const resumo = await deps.catalogo.sincronizarCatalogo({
          sql, fetchImpl: fetch, env,
          produtosLogzz: sinc.PRODUTOS_LOGZZ_VERIFICADOS });
        await sql(env,
          'insert into sincronizacoes (fonte, estado, resumo) values ($1,$2,$3::jsonb)',
          ['catalogo-todas-lojas', resumo.ok ? 'ok' : 'parcial', JSON.stringify(resumo)]);
        return json(resumo.ok ? 200 : 207, Object.assign({}, resumo));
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
const __config = {"servico":"dinka02-api","versao":"0.3.0","tabelas":["lojas","canais","produtos","publicacoes","publicacao_canais","clientes","interacoes","pedidos","contas","estoque","contencao_registros","sincronizacoes","categorias"],"publicas":["lojas","canais","produtos","categorias"]};
const __pagina = "<!DOCTYPE html>\n<html lang=\"pt-BR\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Dinka02 — orquestração de lojas, marketplaces e publicações</title>\n<style>\n  :root{--fundo:#0f1420;--painel:#182032;--painel2:#1f2a44;--texto:#eef2f8;--suave:#9fb0c9;\n    --linha:#2b3a5c;--destaque:#ffb020;--ok:#37c978;--erro:#ff6b6b;--info:#4da3ff}\n  *{box-sizing:border-box} body{margin:0;font-family:system-ui,Segoe UI,Roboto,sans-serif;\n    background:var(--fundo);color:var(--texto)}\n  header{display:flex;gap:12px;align-items:center;padding:14px 20px;background:var(--painel);\n    border-bottom:1px solid var(--linha);flex-wrap:wrap}\n  header h1{font-size:20px;margin:0} header .sub{color:var(--suave);font-size:13px}\n  .selo{background:var(--destaque);color:#1a1200;border-radius:999px;padding:2px 10px;\n    font-size:12px;font-weight:700}\n  .selo.demo{background:var(--info);color:#04182e}\n  main{display:flex;min-height:calc(100vh - 60px)}\n  nav{width:220px;background:var(--painel);border-right:1px solid var(--linha);padding:12px}\n  nav button{display:block;width:100%;text-align:left;background:none;border:0;color:var(--texto);\n    padding:10px 12px;border-radius:8px;cursor:pointer;font-size:15px}\n  nav button.ativo{background:var(--painel2);color:var(--destaque);font-weight:700}\n  section{flex:1;padding:20px;max-width:1180px}\n  h2{margin:0 0 6px} .explica{color:var(--suave);margin:0 0 16px;max-width:760px}\n  .cartoes{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px}\n  .cartao{background:var(--painel);border:1px solid var(--linha);border-radius:12px;padding:16px}\n  .cartao .num{font-size:30px;font-weight:800;color:var(--destaque)}\n  .cartao .rot{color:var(--suave);font-size:13px}\n  table{width:100%;border-collapse:collapse;background:var(--painel);border-radius:12px;overflow:hidden}\n  th,td{padding:10px 12px;border-bottom:1px solid var(--linha);text-align:left;font-size:14px;vertical-align:top}\n  th{color:var(--suave);font-size:12px;text-transform:uppercase;letter-spacing:.04em}\n  .estado{border-radius:999px;padding:2px 9px;font-size:12px;font-weight:700;white-space:nowrap}\n  .e-ok{background:#123d26;color:var(--ok)} .e-espera{background:#3d2f08;color:var(--destaque)}\n  .e-erro{background:#3d1414;color:var(--erro)} .e-neutro{background:var(--painel2);color:var(--suave)}\n  form.grade{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px;\n    background:var(--painel);border:1px solid var(--linha);border-radius:12px;padding:16px;margin-bottom:16px}\n  label{font-size:13px;color:var(--suave);display:block}\n  input,select,textarea{width:100%;margin-top:4px;padding:9px;border-radius:8px;\n    border:1px solid var(--linha);background:var(--fundo);color:var(--texto);font-size:14px}\n  textarea{min-height:84px} .largo{grid-column:1/-1}\n  button.acao{background:var(--destaque);color:#1a1200;border:0;border-radius:8px;\n    padding:10px 16px;font-weight:700;cursor:pointer}\n  button.secundario{background:var(--painel2);color:var(--texto);border:1px solid var(--linha);\n    border-radius:8px;padding:8px 12px;cursor:pointer}\n  .trava{background:#2a2105;border:1px solid var(--destaque);border-radius:12px;padding:14px 16px;margin:14px 0}\n  .pacote{background:var(--painel);border:1px solid var(--linha);border-radius:12px;padding:14px;margin:10px 0}\n  .pacote pre{white-space:pre-wrap;font-family:inherit;margin:8px 0}\n  .aviso{color:var(--destaque);font-size:13px}\n  #mensagem{position:fixed;right:16px;bottom:16px;max-width:520px;border-radius:12px;\n    padding:14px 16px;display:none;z-index:9}\n  #mensagem.ok{background:#123d26;color:#d8ffe9;display:block}\n  #mensagem.erro{background:#3d1414;color:#ffe1e1;display:block}\n  #mensagem .texto{user-select:all;white-space:pre-wrap}\n  .chave{background:var(--painel);border:1px solid var(--linha);border-radius:12px;padding:16px;margin:12px 0}\n  .chave .linha{display:flex;gap:10px} .chave input{flex:1}\n  small{color:var(--suave)} a{color:var(--info)}\n  @media(max-width:760px){main{flex-direction:column}nav{width:auto;display:flex;flex-wrap:wrap}\n    nav button{width:auto}}\n</style>\n</head>\n<body>\n<header>\n  <h1>Dinka02</h1>\n  <span class=\"sub\">Orquestração das suas lojas, marketplaces, CRM, ERP e publicações — num lugar só.</span>\n  <span class=\"selo\" id=\"selo-versao\">v0.3.0</span>\n  <span class=\"selo demo\" id=\"selo-modo\" hidden>demonstração local — nada gravado, nada postado</span>\n</header>\n<main>\n  <nav id=\"menu\"></nav>\n  <section id=\"tela\"></section>\n</main>\n<div id=\"mensagem\" role=\"status\"></div>\n\n<script>\n'use strict';\n// ===== Mensagens no padrão Renato: erro fica fixo e copiável; sucesso some em 6s.\nconst Mensagem = {\n  mostrar(texto, ok) {\n    const caixa = document.getElementById('mensagem');\n    caixa.className = ok ? 'ok' : 'erro';\n    caixa.innerHTML = '<div class=\"texto\"></div>' +\n      (ok ? '' : '<div style=\"margin-top:8px\"><button class=\"secundario\" id=\"msg-copiar\">Copiar</button> ' +\n        '<button class=\"secundario\" id=\"msg-fechar\">Fechar</button></div>');\n    caixa.querySelector('.texto').textContent = texto;\n    if (ok) setTimeout(() => { caixa.className = ''; caixa.style.display = 'none'; }, 6000);\n    else {\n      caixa.style.display = 'block';\n      document.getElementById('msg-fechar').onclick = () => { caixa.style.display = 'none'; };\n      document.getElementById('msg-copiar').onclick = () => navigator.clipboard.writeText(texto);\n    }\n  },\n  ok: (t) => Mensagem.mostrar(t, true),\n  erro: (t) => Mensagem.mostrar(t, false),\n};\n\n// ===== Transporte: cada objeto chama a API pelos próprios métodos.\nconst Transporte = {\n  token: () => sessionStorage.getItem('dinka02_admin_token') || '',\n  async chamar(caminho, opcoes) {\n    const r = await fetch(caminho, Object.assign({ headers: {} }, opcoes || {}, {\n      headers: Object.assign({ 'Content-Type': 'application/json' },\n        Transporte.token() ? { 'X-Admin-Token': Transporte.token() } : {},\n        (opcoes && opcoes.headers) || {}),\n    }));\n    const dados = await r.json().catch(() => ({}));\n    if (!r.ok) throw new Error(dados.erro || ('HTTP ' + r.status));\n    return dados;\n  },\n  listar: (tabela) => Transporte.chamar('/api/dados/' + tabela + '?limite=500'),\n  inserir: (tabela, dados) => Transporte.chamar('/api/dados/' + tabela,\n    { method: 'POST', body: JSON.stringify({ acao: 'insert', dados }) }),\n  atualizar: (tabela, dados, match) => Transporte.chamar('/api/dados/' + tabela,\n    { method: 'POST', body: JSON.stringify({ acao: 'update', dados, match }) }),\n};\n\n// ===== Dados de demonstração (mesmos fatos do db/seed.sql) usados só\n// enquanto o banco Neon do Dinka02 não existe. Marcados na tela.\nconst DEMO = {\n  lojas: [\n    { id: 1, nome: 'Motos03', tipo: 'loja_propria', url: 'https://e-motos.net.br', plataforma: 'github-pages', estado: 'ativa', observacao: 'Loja principal; produtos promovidos pelo Dinka02.' },\n    { id: 2, nome: 'Kaiross01', tipo: 'loja_propria', url: 'https://kaiross01.linkportal.workers.dev', plataforma: 'cloudflare', estado: 'ativa', observacao: 'Loja própria Pix (Asaas); checkout reserva da contenção.' },\n    { id: 3, nome: 'Logzz02', tipo: 'afiliado', url: 'https://linkportal.github.io/logzz/', plataforma: 'logzz', estado: 'ativa', observacao: 'Venda afiliada paga na entrega, sem aparecer.' },\n    { id: 4, nome: 'InvistaTop01', tipo: 'vitrine', url: 'https://invista.top', plataforma: 'wix', estado: 'ativa', observacao: 'Vitrine de imóveis no Wix.' },\n  ],\n  canais: [\n    ['Casa Prática — Facebook','facebook','redes_sociais','principal','a_criar','Conta/Página nova com dados reais do Renato; 1º post apresentação sem link.'],\n    ['Casa Prática — Instagram','instagram','redes_sociais','principal','a_criar','Mesmo nome Casa Prática; aquecer antes de vender.'],\n    ['Casa Prática — TikTok','tiktok','redes_sociais','principal','a_criar','Vídeo só com as mãos (sem aparecer).'],\n    ['Casa Prática — YouTube','youtube','redes_sociais','reserva','a_criar','Vídeos de uso dos produtos, sem aparecer.'],\n    ['Casa Prática — WhatsApp','whatsapp','redes_sociais','principal','a_criar','Número da loja: decisão aberta (eSIM/chip x virtual).'],\n    ['Casa Prática — E-mail','email','redes_sociais','reserva','a_criar','E-mail da loja separado do pessoal.'],\n    ['Logzz','marketplace','marketplaces','principal','vinculado','Afiliado ativo. Cookie 0 dia: reenviar link no mesmo dia.'],\n    ['Mercado Livre','marketplace','marketplaces','principal','a_vincular','Vincular quando for vender por lá.'],\n    ['Shopee','marketplace','marketplaces','reserva','a_vincular','Sem CNPJ de loja; só com estoque próprio pequeno.'],\n    ['Amazon','marketplace','marketplaces','reserva','a_vincular','A vincular quando fizer sentido.'],\n    ['invista.top (Wix)','site','sites','principal','vinculado','Vitrine Wix do InvistaTop01.'],\n    ['Site Wix 2','site','sites','principal','a_cadastrar','Cadastrar endereço real.'],\n    ['Site Wix 3','site','sites','reserva','a_cadastrar','Cadastrar endereço real.'],\n    ['Site Wix 4','site','sites','reserva','a_cadastrar','Cadastrar endereço real.'],\n  ].map((c, i) => ({ id: i + 1, nome: c[0], tipo: c[1], grupo: c[2], papel: c[3], estado: c[4], observacao: c[5] })),\n  produtos: [\n    { id: 1, nome: 'Aspirador de Pó Portátil', categoria: 'casa', preco: 139.99, comissao: 56.00,\n      link_checkout: 'https://entrega.logzz.com.br/pay/memgnygdg/oxnro-1-unidade',\n      condicao: 'frete grátis, paga na entrega', fonte: 'logzz', ativo: true },\n    { id: 2, nome: 'Progressiva Vegetal Creme', categoria: 'beleza', fonte: 'logzz', ativo: true },\n    { id: 3, nome: 'Volt R1 (Motos03)', categoria: 'moto elétrica', link_checkout: 'https://e-motos.net.br', fonte: 'motos03', ativo: true },\n  ],\n  publicacoes: [\n    { id: 1, titulo: 'Casa Prática chegou',\n      texto: 'Oi! A Casa Prática é a nossa lojinha de utilidades para o dia a dia: produtos práticos, preço claro e pagamento na entrega quando disponível. Fica por aqui que vem coisa boa.',\n      categoria: 'casa utilidades', estado: 'aguardando_aprovacao', canal_ids: [1, 2] },\n  ],\n  publicacao_canais: [],\n  clientes: [], interacoes: [], pedidos: [], contas: [], estoque: [], contencao_registros: [],\n};\nlet MODO_DEMO = false;\nconst CACHE = {};\n\nasync function carregar(tabela) {\n  try {\n    const linhas = await Transporte.listar(tabela);\n    CACHE[tabela] = Array.isArray(linhas) ? linhas : [];\n    return CACHE[tabela];\n  } catch (e) {\n    MODO_DEMO = true;\n    document.getElementById('selo-modo').hidden = false;\n    CACHE[tabela] = CACHE[tabela] || structuredClone(DEMO[tabela] || []);\n    return CACHE[tabela];\n  }\n}\nasync function gravar(tabela, dados) {\n  if (MODO_DEMO) {\n    dados.id = (CACHE[tabela].length + 1);\n    CACHE[tabela].push(dados);\n    Mensagem.ok('Guardado só nesta demonstração local. Com o banco Dinka02 criado, grava de verdade.');\n    return dados;\n  }\n  const r = await Transporte.inserir(tabela, dados);\n  Mensagem.ok('Salvo.');\n  return Array.isArray(r) ? r[0] : r;\n}\n\n// ===== Objetos: cada um chama a API pelos próprios métodos (padrão VFP).\nconst ObjetoLojas = { listar: () => carregar('lojas'), salvar: (d) => gravar('lojas', d) };\nconst ObjetoCanais = {\n  listar: () => carregar('canais'),\n  porGrupo: async (g) => (await carregar('canais')).filter((c) => c.grupo === g),\n  salvar: (d) => gravar('canais', d),\n};\nconst ObjetoProdutos = { listar: () => carregar('produtos'), salvar: (d) => gravar('produtos', d) };\nconst ObjetoCrm = {\n  clientes: () => carregar('clientes'), salvarCliente: (d) => gravar('clientes', d),\n  interacoes: () => carregar('interacoes'),\n};\nconst ObjetoErp = {\n  pedidos: () => carregar('pedidos'), contas: () => carregar('contas'),\n  estoque: () => carregar('estoque'), salvarConta: (d) => gravar('contas', d),\n};\nconst ObjetoPublicacoes = {\n  listar: () => carregar('publicacoes'),\n  fila: () => carregar('publicacao_canais'),\n  salvar: (d) => gravar('publicacoes', d),\n  async preparar(publicacao, canais) {\n    if (!MODO_DEMO) {\n      try {\n        return await Transporte.chamar('/api/publicacoes/preparar',\n          { method: 'POST', body: JSON.stringify({ publicacao, canais }) });\n      } catch (e) { /* cai para a prévia local abaixo */ }\n    }\n    return { pacotes: canais.map((c) => adaptarLocal(publicacao, c)),\n             problemas_contencao: validarLocal(publicacao, canais) };\n  },\n  async acao(id, acao, corpo) {\n    if (MODO_DEMO) throw new Error('Demonstração local: aprovar/agendar grava só com o banco Dinka02 criado e token Admin.');\n    return Transporte.chamar('/api/publicacoes/' + id + '/' + acao,\n      { method: 'POST', body: JSON.stringify(corpo || {}) });\n  },\n};\n\n// Prévia local da adaptação (espelho de api/orquestrador.cjs).\nconst REGRAS = { facebook:[2000,true,3], instagram:[2200,false,10], tiktok:[2200,false,8],\n  youtube:[5000,true,5], whatsapp:[1000,true,0], email:[5000,true,0],\n  marketplace:[2000,false,0], site:[8000,true,0] };\nfunction adaptarLocal(pub, canal) {\n  const [limite, aceitaLink, maxTags] = REGRAS[canal.tipo] || REGRAS.site;\n  const avisos = [];\n  let texto = String(pub.texto || '').trim();\n  if (pub.preco_checkout != null && pub.preco_checkout !== '') {\n    const preco = 'R$ ' + Number(pub.preco_checkout).toFixed(2).replace('.', ',');\n    if (!texto.includes(preco)) texto += '\\nPreço no checkout: ' + preco +\n      (pub.condicao ? ' — ' + pub.condicao : '');\n  }\n  const aquecendo = ['a_criar', 'aquecendo'].includes(canal.estado);\n  if (pub.link_checkout && aceitaLink && !aquecendo) texto += '\\n' + pub.link_checkout;\n  if (pub.link_checkout && aquecendo) avisos.push('Contenção: canal ' + canal.estado + ' — link de venda retirado.');\n  if (pub.link_checkout && !aceitaLink && canal.tipo !== 'marketplace') {\n    avisos.push('Sem link clicável neste canal: usar \"link na bio\".'); texto += '\\nLink na bio.';\n  }\n  const tags = String(pub.categoria || '').split(/\\s+/).filter((h) => h.length > 2)\n    .slice(0, maxTags).map((h) => '#' + h.toLowerCase());\n  if (tags.length) texto += '\\n' + tags.join(' ');\n  return { canal_nome: canal.nome, canal_tipo: canal.tipo, titulo: pub.titulo,\n    texto: texto.slice(0, limite), estado: 'preparada_sem_postar', avisos };\n}\nfunction validarLocal(pub, canais) {\n  const problemas = [];\n  const texto = (pub.titulo + ' ' + pub.texto).toLowerCase();\n  for (const p of ['emagreça','cura ','milagre','renda garantida','fique rico'])\n    if (texto.includes(p)) problemas.push('Promessa proibida (\"' + p.trim() + '\"): reescreva.');\n  for (const c of canais) {\n    if (c.estado === 'bloqueado') problemas.push('Canal ' + c.nome + ' bloqueado: recorrer e corrigir a causa.');\n    if (c.estado === 'a_criar') problemas.push('Canal ' + c.nome + ' ainda não criado (dados do Renato, clique dele). Pacote fica só preparado.');\n  }\n  return problemas;\n}\n</script>\n<script>\n// ===== Telas\nconst esc = (v) => String(v == null ? '' : v).replace(/[&<>\"']/g,\n  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c]));\nconst moeda = (v) => v == null || v === '' ? '—' :\n  'R$ ' + Number(v).toFixed(2).replace('.', ',');\nfunction seloEstado(estado) {\n  const classe = ['ativa','vinculado','publicada','aprovada','entregue','cliente','recorrente'].includes(estado) ? 'e-ok'\n    : ['aguardando_aprovacao','a_criar','a_vincular','a_cadastrar','aquecendo','agendada','preparada_sem_postar','lead','novo','aberta'].includes(estado) ? 'e-espera'\n    : ['bloqueado','erro','cancelada','limitado'].includes(estado) ? 'e-erro' : 'e-neutro';\n  return '<span class=\"estado ' + classe + '\">' + esc(String(estado || '').replace(/_/g, ' ')) + '</span>';\n}\nfunction tabela(colunas, linhas) {\n  if (!linhas.length) return '<p class=\"explica\">Nada cadastrado ainda.</p>';\n  return '<table><tr>' + colunas.map((c) => '<th>' + esc(c[0]) + '</th>').join('') + '</tr>' +\n    linhas.map((l) => '<tr>' + colunas.map((c) => '<td>' + c[1](l) + '</td>').join('') + '</tr>').join('') +\n    '</table>';\n}\nconst tela = () => document.getElementById('tela');\nfunction cabecalho(titulo, explica) {\n  return '<h2>' + esc(titulo) + '</h2><p class=\"explica\">' + esc(explica) + '</p>';\n}\nfunction ligarFormulario(id, aoEnviar) {\n  document.getElementById(id).onsubmit = async (ev) => {\n    ev.preventDefault();\n    const dados = Object.fromEntries(new FormData(ev.target).entries());\n    try { await aoEnviar(dados); } catch (e) { Mensagem.erro(e.message); }\n  };\n}\n\nconst TELAS = {\n  async dashboard() {\n    const [lojas, canais, produtos, pubs] = await Promise.all([\n      ObjetoLojas.listar(), ObjetoCanais.listar(), ObjetoProdutos.listar(), ObjetoPublicacoes.listar()]);\n    const aguardando = pubs.filter((p) => p.estado === 'aguardando_aprovacao').length;\n    const vinculados = canais.filter((c) => c.estado === 'vinculado').length;\n    tela().innerHTML = cabecalho('Dashboard',\n      'Suas lojas, canais e publicações num lugar só. O Dinka02 orquestra: ' +\n      'promove os produtos das suas lojas, prepara a publicação uma vez e adapta para cada canal.') +\n      '<div class=\"trava\"><strong>Trava de segurança:</strong> nada é postado sem a sua aprovação. ' +\n      'Mesmo aprovado, o sistema só prepara o pacote de cada canal — postar exige canal vinculado e aprovação por canal.</div>' +\n      '<div class=\"cartoes\">' +\n      [['Lojas orquestradas', lojas.length], ['Canais cadastrados', canais.length],\n       ['Canais vinculados', vinculados], ['Produtos ativos', produtos.filter((p) => p.ativo).length],\n       ['Publicações aguardando aprovação', aguardando],\n       ['Redes Casa Prática a criar', canais.filter((c) => c.estado === 'a_criar').length]]\n        .map(([rot, num]) => '<div class=\"cartao\"><div class=\"num\">' + num + '</div><div class=\"rot\">' + rot + '</div></div>').join('') +\n      '</div><h3>Próximos passos</h3><ol>' +\n      '<li>Criar o banco Neon próprio do Dinka02 e preencher Configurações A–F (Admin).</li>' +\n      '<li>Criar as contas Casa Prática com seus dados (clique seu) e aquecer sem link de venda.</li>' +\n      '<li>Aprovar a publicação teste já preparada no Orquestrador.</li>' +\n      '<li>Cadastrar os endereços reais dos sites Wix 2, 3 e 4 em Canais.</li></ol>';\n  },\n\n  async lojas() {\n    const lojas = await ObjetoLojas.listar();\n    tela().innerHTML = cabecalho('Lojas',\n      'As lojas que o Dinka02 orquestra. A loja própria fica no centro; fontes de produto são substituíveis.') +\n      tabela([['Nome', (l) => '<strong>' + esc(l.nome) + '</strong>'],\n        ['Tipo', (l) => esc(l.tipo)], ['Endereço', (l) => l.url ? '<a href=\"' + esc(l.url) + '\" target=\"_blank\" rel=\"noopener\">' + esc(l.url) + '</a>' : '—'],\n        ['Plataforma', (l) => esc(l.plataforma)], ['Estado', (l) => seloEstado(l.estado)],\n        ['Observação', (l) => esc(l.observacao)]], lojas) +\n      '<h3>Cadastrar loja</h3><form class=\"grade\" id=\"f-loja\">' +\n      '<label>Nome<input name=\"nome\" required></label>' +\n      '<label>Tipo<select name=\"tipo\"><option>loja_propria</option><option>afiliado</option><option>vitrine</option></select></label>' +\n      '<label>Endereço<input name=\"url\" placeholder=\"https://\"></label>' +\n      '<label>Plataforma<input name=\"plataforma\"></label>' +\n      '<div><button class=\"acao\">Salvar loja</button></div></form>';\n    ligarFormulario('f-loja', async (d) => { await ObjetoLojas.salvar(d); TELAS.lojas(); });\n  },\n\n  async marketplaces() {\n    const canais = await ObjetoCanais.porGrupo('marketplaces');\n    tela().innerHTML = cabecalho('Marketplaces',\n      'Contas de marketplace vinculadas ou a vincular. Publicação para marketplace sai do mesmo Orquestrador, adaptada ao formato do canal.') +\n      tabela([['Marketplace', (c) => '<strong>' + esc(c.nome) + '</strong>'],\n        ['Adaptador', (c) => esc(c.adaptador || '—')],\n        ['Lê', (c) => c.leitura ? 'sim' : 'não'], ['Escreve', (c) => c.escrita ? 'sim' : 'não'],\n        ['Papel', (c) => esc(c.papel)], ['Estado', (c) => seloEstado(c.estado)],\n        ['Estado real do adaptador', (c) => esc((c.dados && c.dados.estado_real) || 'sem credencial — recadastrar abaixo')],\n        ['O que falta', (c) => esc((c.dados && (c.dados.falta || []).join('; ')) || c.observacao)]], canais) +\n      '<h3>Recadastrar credencial do canal (Admin)</h3>' +\n      '<p><small>A credencial vai direto para a motos03-api e fica criptografada no Neon do Motos. Nunca aparece na tela, no chat ou em log. ' +\n      'Mercado Livre: access token + Seller ID. Nuvemshop: token + ID da loja. Bling: Client ID + Secret. ' +\n      'Wix: chave de API + ID do site. Shopee (só leitura): JSON do app aprovado.</small></p>' +\n      '<form class=\"grade\" id=\"f-credencial\">' +\n      '<label>Canal<select name=\"canal\"><option value=\"mercadolivre\">Mercado Livre</option><option value=\"nuvemshop\">Nuvemshop</option>' +\n      '<option value=\"bling\">Bling</option><option value=\"wix\">Wix</option><option value=\"shopee\">Shopee (leitura)</option></select></label>' +\n      '<label>Token Admin do Motos03<input name=\"token_motos\" type=\"password\" required></label>' +\n      '<label>ID da loja/site/vendedor<input name=\"site_id\"></label>' +\n      '<label class=\"largo\">Credencial<input name=\"credencial\" type=\"password\" required></label>' +\n      '<div><button class=\"acao\">Salvar credencial criptografada</button> ' +\n      '<button class=\"secundario\" type=\"button\" id=\"testar-canal\">Testar conexão</button></div></form>';\n    const chamarMotos = async (rota, corpo, token) => {\n      const r = await fetch('https://motos03-api.linkportal.workers.dev' + rota, {\n        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token },\n        body: JSON.stringify(corpo) });\n      const d = await r.json().catch(() => ({}));\n      if (!r.ok) throw new Error(d.erro || ('HTTP ' + r.status));\n      return d;\n    };\n    ligarFormulario('f-credencial', async (d) => {\n      const r = await chamarMotos('/api/canais/credencial',\n        { canal: d.canal, site_id: d.site_id, credencial: d.credencial }, d.token_motos);\n      Mensagem.ok('Credencial salva criptografada. Estado: ' + r.estado + ((r.falta || []).length ? ' — falta: ' + r.falta.join('; ') : ''));\n    });\n    document.getElementById('testar-canal').onclick = async () => {\n      const f = document.getElementById('f-credencial');\n      try {\n        const r = await chamarMotos('/api/invoke/channel-sync',\n          { acao: 'testar-conexao', canal: f.canal.value }, f.token_motos.value);\n        Mensagem.ok(r.ok ? 'Canal conectado: ' + (r.detalhe || r.estado) : 'Canal com erro: ' + (r.erro || r.estado));\n      } catch (e) { Mensagem.erro(e.message); }\n    };\n  },\n\n  async produtos() {\n    const [todosProdutos, lojasP, categoriasP] = await Promise.all([\n      ObjetoProdutos.listar(), ObjetoLojas.listar(), carregar('categorias')]);\n    const fLoja = sessionStorage.getItem('filtro_loja') || '';\n    const fCat = sessionStorage.getItem('filtro_categoria') || '';\n    const nomeLoja = (id) => (lojasP.find((l) => l.id === id) || {}).nome || '';\n    const produtos = todosProdutos.filter((x) =>\n      (!fLoja || nomeLoja(x.loja_id) === fLoja || x.fonte === fLoja) &&\n      (!fCat || x.categoria === fCat));\n    const catsUnicas = [...new Set(todosProdutos.map((x) => x.categoria).filter(Boolean))].sort();\n    tela().innerHTML = cabecalho('Produtos',\n      'Produtos promovidos das suas lojas e das fontes (Logzz, fornecedores). Preço e comissão só entram quando verificados no checkout/conta.') +\n      '<p><button class=\"acao\" id=\"sincronizar\">Sincronizar produtos e categorias de todas as lojas</button> ' +\n      '<small>Motos03, Kaiross01, Logzz02 e InvistaTop01. Exige token Admin (tela Admin).</small></p>' +\n      '<p><strong>' + todosProdutos.length + ' produtos, ' + categoriasP.length + ' categorias</strong> ' +\n      '(' + lojasP.map((l) => l.nome + ': ' + todosProdutos.filter((x) => x.loja_id === l.id).length).join(' · ') + ')</p>' +\n      '<div class=\"linha\"><select id=\"filtro-loja\"><option value=\"\">Todas as lojas</option>' +\n      lojasP.map((l) => '<option' + (fLoja === l.nome ? ' selected' : '') + '>' + esc(l.nome) + '</option>').join('') + '</select>' +\n      '<select id=\"filtro-categoria\"><option value=\"\">Todas as categorias</option>' +\n      catsUnicas.map((c) => '<option' + (fCat === c ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select></div>' +\n      '<h3>Categorias por loja/departamento</h3>' + tabela([\n        ['Categoria', (c) => '<strong>' + esc(c.nome) + '</strong>'],\n        ['Loja', (c) => esc(nomeLoja(c.loja_id) || c.fonte)],\n        ['Departamento', (c) => esc(c.departamento || '—')],\n        ['Produtos', (c) => todosProdutos.filter((x) => x.categoria === c.nome).length]], categoriasP) +\n      '<h3>Produtos' + (fLoja || fCat ? ' (filtrados: ' + produtos.length + ')' : '') + '</h3>' +\n      tabela([['Produto', (p) => '<strong>' + esc(p.nome) + '</strong>'],\n        ['Categoria', (p) => esc(p.categoria)], ['Preço', (p) => moeda(p.preco)],\n        ['Comissão', (p) => moeda(p.comissao)], ['Fonte', (p) => esc(p.fonte)],\n        ['Condição', (p) => esc(p.condicao)],\n        ['Checkout', (p) => p.link_checkout ? '<a href=\"' + esc(p.link_checkout) + '\" target=\"_blank\" rel=\"noopener\">abrir</a>' : '—']], produtos) +\n      '<h3>Cadastrar produto</h3><form class=\"grade\" id=\"f-produto\">' +\n      '<label>Nome<input name=\"nome\" required></label><label>Categoria<input name=\"categoria\"></label>' +\n      '<label>Preço verificado<input name=\"preco\" type=\"number\" step=\"0.01\"></label>' +\n      '<label>Comissão verificada<input name=\"comissao\" type=\"number\" step=\"0.01\"></label>' +\n      '<label>Fonte<input name=\"fonte\" placeholder=\"motos03, logzz, kaiross01\"></label>' +\n      '<label>Link do checkout<input name=\"link_checkout\"></label>' +\n      '<label>Condição<input name=\"condicao\" placeholder=\"frete grátis, paga na entrega\"></label>' +\n      '<div><button class=\"acao\">Salvar produto</button></div></form>';\n    document.getElementById('sincronizar').onclick = async () => {\n      try { const r = await Transporte.chamar('/api/dinka02/sincronizar', { method: 'POST', body: '{}' });\n        Mensagem.ok('Sincronizado: ' + r.totais.produtos + ' produtos e ' + r.totais.categorias + ' categorias de todas as lojas.');\n        delete CACHE.produtos; delete CACHE.categorias; TELAS.produtos();\n      } catch (e) { Mensagem.erro(e.message); }\n    };\n    document.getElementById('filtro-loja').onchange = (e) => { sessionStorage.setItem('filtro_loja', e.target.value); TELAS.produtos(); };\n    document.getElementById('filtro-categoria').onchange = (e) => { sessionStorage.setItem('filtro_categoria', e.target.value); TELAS.produtos(); };\n    ligarFormulario('f-produto', async (d) => {\n      if (d.preco === '') delete d.preco; if (d.comissao === '') delete d.comissao;\n      await ObjetoProdutos.salvar(d); TELAS.produtos();\n    });\n  },\n\n  async crm() {\n    const clientes = await ObjetoCrm.clientes();\n    tela().innerHTML = cabecalho('CRM',\n      'Clientes e leads de todos os canais num funil só: lead → conversando → cliente → recorrente.') +\n      tabela([['Nome', (c) => '<strong>' + esc(c.nome) + '</strong>'],\n        ['Contato', (c) => esc(c.contato)], ['Origem', (c) => esc(c.origem)],\n        ['Etapa', (c) => seloEstado(c.etapa)], ['Observação', (c) => esc(c.observacao)]], clientes) +\n      '<h3>Cadastrar cliente/lead</h3><form class=\"grade\" id=\"f-cliente\">' +\n      '<label>Nome<input name=\"nome\" required></label><label>Contato (WhatsApp/e-mail)<input name=\"contato\"></label>' +\n      '<label>Origem<input name=\"origem\" placeholder=\"Facebook Casa Prática, Logzz...\"></label>' +\n      '<label>Etapa<select name=\"etapa\"><option>lead</option><option>conversando</option><option>cliente</option><option>recorrente</option><option>inativo</option></select></label>' +\n      '<div><button class=\"acao\">Salvar</button></div></form>';\n    ligarFormulario('f-cliente', async (d) => { await ObjetoCrm.salvarCliente(d); TELAS.crm(); });\n  },\n\n  async erp() {\n    const [pedidos, contas, estoque] = await Promise.all([\n      ObjetoErp.pedidos(), ObjetoErp.contas(), ObjetoErp.estoque()]);\n    const soma = (tipo) => contas.filter((c) => c.tipo === tipo && c.estado === 'aberta')\n      .reduce((s, c) => s + Number(c.valor || 0), 0);\n    tela().innerHTML = cabecalho('ERP básico',\n      'Pedidos, contas a pagar/receber e estoque das lojas orquestradas. Fiscal, PDV e logística entram depois, sem trocar de sistema.') +\n      '<div class=\"cartoes\">' +\n      '<div class=\"cartao\"><div class=\"num\">' + pedidos.length + '</div><div class=\"rot\">Pedidos</div></div>' +\n      '<div class=\"cartao\"><div class=\"num\">' + moeda(soma('receber')) + '</div><div class=\"rot\">A receber (aberto)</div></div>' +\n      '<div class=\"cartao\"><div class=\"num\">' + moeda(soma('pagar')) + '</div><div class=\"rot\">A pagar (aberto)</div></div>' +\n      '<div class=\"cartao\"><div class=\"num\">' + estoque.length + '</div><div class=\"rot\">Itens de estoque</div></div></div>' +\n      '<h3>Contas</h3>' + tabela([['Tipo', (c) => esc(c.tipo)],\n        ['Descrição', (c) => esc(c.descricao)], ['Valor', (c) => moeda(c.valor)],\n        ['Vencimento', (c) => esc(c.vencimento || '—')], ['Estado', (c) => seloEstado(c.estado)]], contas) +\n      '<h3>Lançar conta</h3><form class=\"grade\" id=\"f-conta\">' +\n      '<label>Tipo<select name=\"tipo\"><option>receber</option><option>pagar</option></select></label>' +\n      '<label>Descrição<input name=\"descricao\" required></label>' +\n      '<label>Valor<input name=\"valor\" type=\"number\" step=\"0.01\" required></label>' +\n      '<label>Vencimento<input name=\"vencimento\" type=\"date\"></label>' +\n      '<div><button class=\"acao\">Salvar conta</button></div></form>' +\n      '<h3>Pedidos</h3>' + tabela([['Canal', (p) => esc(p.canal)],\n        ['Valor', (p) => moeda(p.valor)], ['Comissão', (p) => moeda(p.comissao)],\n        ['Estado', (p) => seloEstado(p.estado)]], pedidos);\n    ligarFormulario('f-conta', async (d) => { await ObjetoErp.salvarConta(d); TELAS.erp(); });\n  },\n};\nObject.assign(TELAS, {\n  async orquestrador() {\n    const [canais, produtos, pubs, fila] = await Promise.all([\n      ObjetoCanais.listar(), ObjetoProdutos.listar(),\n      ObjetoPublicacoes.listar(), ObjetoPublicacoes.fila()]);\n    const nomeCanal = (id) => (canais.find((c) => c.id === id) || {}).nome || ('canal ' + id);\n    tela().innerHTML = cabecalho('Orquestrador de Publicações',\n      'Uma publicação só, adaptada para cada canal: redes sociais, marketplaces e sites. ' +\n      'Agenda, fila e estado por rede — tudo aqui, sem postar em lugar nenhum sem a sua aprovação.') +\n      '<div class=\"trava\"><strong>Sem aprovação, nada sai.</strong> O fluxo é: rascunho → aguardando aprovação → ' +\n      'aprovada → agendada → pacotes preparados por canal (sem postar). Postar de verdade exige canal vinculado ' +\n      'e aprovação por canal. Conta nova (Casa Prática) aquece sem link de venda — contenção integrada.</div>' +\n      '<h3>Nova publicação</h3><form class=\"grade\" id=\"f-pub\">' +\n      '<label>Produto<select name=\"produto_id\" id=\"pub-produto\"><option value=\"\">— sem produto —</option>' +\n      produtos.map((p) => '<option value=\"' + p.id + '\">' + esc(p.nome) + '</option>').join('') + '</select></label>' +\n      '<label>Título<input name=\"titulo\" required></label>' +\n      '<label>Categoria<input name=\"categoria\" placeholder=\"casa utilidades\"></label>' +\n      '<label>Preço do checkout<input name=\"preco_checkout\" type=\"number\" step=\"0.01\"></label>' +\n      '<label>Condição<input name=\"condicao\" placeholder=\"frete grátis, paga na entrega\"></label>' +\n      '<label>Link do checkout<input name=\"link_checkout\"></label>' +\n      '<label>Agendar para<input name=\"agendada_para\" type=\"datetime-local\"></label>' +\n      '<label class=\"largo\">Texto<textarea name=\"texto\" required></textarea></label>' +\n      '<fieldset class=\"largo\"><legend>Canais</legend>' +\n      canais.map((c) => '<label style=\"display:inline-block;margin:4px 14px 4px 0\">' +\n        '<input type=\"checkbox\" name=\"canal\" value=\"' + c.id + '\" style=\"width:auto\"> ' +\n        esc(c.nome) + ' ' + seloEstado(c.estado) + '</label>').join('') + '</fieldset>' +\n      '<div class=\"largo\"><button class=\"acao\" type=\"button\" id=\"pub-preparar\">Preparar e ver adaptação por canal</button> ' +\n      '<button class=\"secundario\" type=\"submit\">Salvar como aguardando aprovação</button></div></form>' +\n      '<div id=\"pub-previa\"></div>' +\n      '<h3>Publicações</h3>' + tabela([\n        ['Título', (p) => '<strong>' + esc(p.titulo) + '</strong><br><small>' + esc(p.texto) + '</small>'],\n        ['Estado', (p) => seloEstado(p.estado)],\n        ['Agenda', (p) => esc(p.agendada_para || '—')],\n        ['Ações', (p) => p.estado === 'aguardando_aprovacao'\n          ? '<button class=\"secundario\" data-aprovar=\"' + p.id + '\">Aprovar</button> ' +\n            '<button class=\"secundario\" data-rejeitar=\"' + p.id + '\">Rejeitar</button>'\n          : p.estado === 'aprovada'\n            ? '<button class=\"secundario\" data-agendar=\"' + p.id + '\">Agendar</button> ' +\n              '<button class=\"secundario\" data-fila=\"' + p.id + '\">Montar fila (preparar sem postar)</button>'\n            : p.estado === 'agendada'\n              ? '<button class=\"secundario\" data-fila=\"' + p.id + '\">Montar fila (preparar sem postar)</button>' : '—'],\n      ], pubs) +\n      '<h3>Fila — estado por canal</h3>' + tabela([\n        ['Canal', (f) => esc(nomeCanal(f.canal_id))],\n        ['Estado', (f) => seloEstado(f.estado)],\n        ['Texto adaptado', (f) => '<small>' + esc(f.texto_adaptado) + '</small>'],\n        ['Agenda', (f) => esc(f.agendada_para || '—')],\n      ], fila);\n\n    const lerFormulario = () => {\n      const form = document.getElementById('f-pub');\n      const dados = Object.fromEntries(new FormData(form).entries());\n      dados.canal_ids = [...form.querySelectorAll('input[name=canal]:checked')]\n        .map((i) => Number(i.value));\n      return dados;\n    };\n    document.getElementById('pub-produto').onchange = (ev) => {\n      const p = produtos.find((x) => x.id === Number(ev.target.value));\n      if (!p) return;\n      const form = document.getElementById('f-pub');\n      form.titulo.value = p.nome; form.categoria.value = p.categoria || '';\n      form.preco_checkout.value = p.preco || ''; form.condicao.value = p.condicao || '';\n      form.link_checkout.value = p.link_checkout || '';\n    };\n    document.getElementById('pub-preparar').onclick = async () => {\n      const pub = lerFormulario();\n      const escolhidos = canais.filter((c) => pub.canal_ids.includes(c.id));\n      if (!escolhidos.length) { Mensagem.erro('Escolha pelo menos um canal.'); return; }\n      const r = await ObjetoPublicacoes.preparar(pub, escolhidos);\n      document.getElementById('pub-previa').innerHTML =\n        (r.problemas_contencao.length\n          ? '<div class=\"trava\"><strong>Contenção:</strong><ul>' +\n            r.problemas_contencao.map((p) => '<li>' + esc(p) + '</li>').join('') + '</ul></div>' : '') +\n        r.pacotes.map((pac) => '<div class=\"pacote\"><strong>' + esc(pac.canal_nome) + '</strong> ' +\n          seloEstado(pac.estado) + '<pre>' + esc(pac.titulo) + '\\n' + esc(pac.texto) + '</pre>' +\n          (pac.avisos || []).map((a) => '<div class=\"aviso\">' + esc(a) + '</div>').join('') + '</div>').join('');\n    };\n    ligarFormulario('f-pub', async () => {\n      const pub = lerFormulario();\n      pub.estado = 'aguardando_aprovacao';\n      if (!pub.produto_id) delete pub.produto_id;\n      if (pub.preco_checkout === '') delete pub.preco_checkout;\n      if (!pub.agendada_para) delete pub.agendada_para;\n      await ObjetoPublicacoes.salvar(pub);\n      Mensagem.ok('Publicação salva aguardando a sua aprovação. Nada foi postado.');\n      TELAS.orquestrador();\n    });\n    tela().querySelectorAll('[data-aprovar]').forEach((b) => b.onclick = async () => {\n      if (!confirm('Aprovar esta publicação? Aprovar não posta nada: só libera preparar os pacotes por canal.')) return;\n      try { const r = await ObjetoPublicacoes.acao(b.dataset.aprovar, 'aprovar', {});\n        Mensagem.ok(r.mensagem || 'Aprovada.'); TELAS.orquestrador();\n      } catch (e) { Mensagem.erro(e.message); }\n    });\n    tela().querySelectorAll('[data-rejeitar]').forEach((b) => b.onclick = async () => {\n      const motivo = prompt('Motivo da rejeição (fica registrado):') || '';\n      try { const r = await ObjetoPublicacoes.acao(b.dataset.rejeitar, 'rejeitar', { motivo });\n        Mensagem.ok(r.mensagem); TELAS.orquestrador();\n      } catch (e) { Mensagem.erro(e.message); }\n    });\n    tela().querySelectorAll('[data-agendar]').forEach((b) => b.onclick = async () => {\n      const quando = prompt('Agendar para (AAAA-MM-DDTHH:MM):');\n      if (!quando) return;\n      try { await ObjetoPublicacoes.acao(b.dataset.agendar, 'agendar', { agendada_para: quando });\n        Mensagem.ok('Agendada. Nada postado: monte a fila quando quiser preparar os pacotes.');\n        TELAS.orquestrador();\n      } catch (e) { Mensagem.erro(e.message); }\n    });\n    tela().querySelectorAll('[data-fila]').forEach((b) => b.onclick = async () => {\n      try { const r = await ObjetoPublicacoes.acao(b.dataset.fila, 'montar-fila', {});\n        Mensagem.ok(r.mensagem || 'Fila preparada sem postar.'); TELAS.orquestrador();\n      } catch (e) { Mensagem.erro(e.message); }\n    });\n  },\n\n  async canais() {\n    const canais = await ObjetoCanais.listar();\n    const grupo = (g, titulo) => '<h3>' + titulo + '</h3>' + tabela([\n      ['Canal', (c) => '<strong>' + esc(c.nome) + '</strong>'],\n      ['Tipo', (c) => esc(c.tipo)], ['Papel (contenção)', (c) => esc(c.papel)],\n      ['Estado', (c) => seloEstado(c.estado)], ['Observação', (c) => esc(c.observacao)],\n    ], canais.filter((c) => c.grupo === g));\n    tela().innerHTML = cabecalho('Canais e Contenção',\n      'Inventário vivo dos canais: principal e reserva por tipo, estado de cada um. ' +\n      'Reserva morno e legítimo, com dados reais; se bloquear, estuda-se o motivo, corrige-se a causa e recorre-se pelos canais oficiais — nunca repetir o erro.') +\n      '<div class=\"trava\"><strong>Casa Prática:</strong> nome aprovado. A criação das contas é com os seus dados reais, ' +\n      'clique seu (senha e código nunca no chat). Depois: completar perfil, foto sem rosto, bio, primeiro post de ' +\n      'apresentação sem link, 1 post por dia no início. O orquestrador já prepara tudo sem postar.</div>' +\n      grupo('redes_sociais', 'Redes sociais — Casa Prática') +\n      grupo('marketplaces', 'Marketplaces') +\n      grupo('sites', 'Sites tipo Wix') +\n      '<h3>Cadastrar canal</h3><form class=\"grade\" id=\"f-canal\">' +\n      '<label>Nome<input name=\"nome\" required></label>' +\n      '<label>Tipo<select name=\"tipo\"><option>facebook</option><option>instagram</option><option>tiktok</option>' +\n      '<option>youtube</option><option>whatsapp</option><option>email</option><option>marketplace</option><option>site</option></select></label>' +\n      '<label>Grupo<select name=\"grupo\"><option>redes_sociais</option><option>marketplaces</option><option>sites</option></select></label>' +\n      '<label>Papel<select name=\"papel\"><option>principal</option><option>reserva</option></select></label>' +\n      '<label>Endereço/@<input name=\"url\"></label>' +\n      '<div><button class=\"acao\">Salvar canal</button></div></form>';\n    ligarFormulario('f-canal', async (d) => { d.estado = 'a_criar'; await ObjetoCanais.salvar(d); TELAS.canais(); });\n  },\n\n  async admin() {\n    tela().innerHTML = cabecalho('Admin — Configurações',\n      'Chaves A–F deste projeto, uma por vez, cada uma com seu Salvar e seu \"Onde pegar\". ' +\n      'O valor nunca aparece na tela depois de salvo — só \"configurada / não configurada\".') +\n      '<div class=\"chave\"><strong>Token Admin desta sessão</strong>' +\n      '<p><small>Para gravar dados (Admin escreve). Fica só nesta aba do navegador.</small></p>' +\n      '<div class=\"linha\"><input type=\"password\" id=\"admin-token\" placeholder=\"Cole o token Admin (letra A)\">' +\n      '<button class=\"acao\" id=\"admin-token-salvar\">Usar nesta sessão</button></div></div>' +\n      '<div id=\"chaves\">Carregando chaves…</div>' +\n      '<p><button class=\"secundario\" id=\"aplicar\">Aplicar nas plataformas (gravar secrets no Cloudflare)</button></p>';\n    document.getElementById('admin-token-salvar').onclick = () => {\n      sessionStorage.setItem('dinka02_admin_token', document.getElementById('admin-token').value.trim());\n      Mensagem.ok('Token guardado nesta sessão. Recarregando as chaves…');\n      TELAS.admin();\n    };\n    const catalogoDemo = [\n      ['A','ADMIN_TOKEN','Token do Admin — a senha que libera gravar dados neste projeto','Você inventa um token forte (só você sabe) e cola aqui'],\n      ['B','DATABASE_URL','Endereço do banco de dados Neon deste projeto','Neon → projeto Dinka02 → Connect → copiar a connection string'],\n      ['C','NEON_API_KEY','Chave da conta Neon — criar/alterar bancos e tabelas','Neon → Account settings → API keys'],\n      ['D','CLOUDFLARE_API_TOKEN','Chave da conta Cloudflare — publicar o site e gravar segredos','Cloudflare → My Profile → API Tokens → Workers Scripts: Edit'],\n      ['E','CLOUDFLARE_ACCOUNT_ID','Número da conta Cloudflare — não é senha','Cloudflare → Workers & Pages → Account ID'],\n      ['F','PASTA_BACKUP','Pasta de backup na sua máquina','Caminho da pasta de backup'],\n    ].map(([letra, nome, rotulo, ondePegar]) => ({ letra, nome, rotulo, ondePegar, configurada: false }));\n    let chaves = catalogoDemo;\n    try {\n      const r = await Transporte.chamar('/api/configurar');\n      chaves = r.chaves;\n    } catch (e) {\n      MODO_DEMO = true; document.getElementById('selo-modo').hidden = false;\n    }\n    document.getElementById('chaves').innerHTML = chaves.map((c) =>\n      '<div class=\"chave\"><strong>' + c.letra + ') ' + esc(c.nome) + '</strong> ' +\n      seloEstado(c.configurada ? 'vinculado' : 'a_criar').replace(/vinculado|a criar/,\n        c.configurada ? 'configurada' : 'não configurada') +\n      '<p>' + esc(c.rotulo) + '<br><small>Onde pegar: ' + esc(c.ondePegar) + '</small></p>' +\n      '<div class=\"linha\"><input type=\"password\" id=\"chave-' + c.nome + '\" placeholder=\"Cole o valor da chave ' + c.letra + '\">' +\n      '<button class=\"acao\" data-salvar-chave=\"' + c.nome + '\">Salvar ' + c.letra + '</button></div></div>').join('');\n    tela().querySelectorAll('[data-salvar-chave]').forEach((b) => b.onclick = async () => {\n      const nome = b.dataset.salvarChave;\n      const valor = document.getElementById('chave-' + nome).value.trim();\n      if (!valor) { Mensagem.erro('Cole o valor antes de salvar.'); return; }\n      try {\n        const r = await Transporte.chamar('/api/configurar',\n          { method: 'POST', body: JSON.stringify({ nome, valor }) });\n        Mensagem.ok(r.mensagem || 'Chave salva.'); TELAS.admin();\n      } catch (e) { Mensagem.erro(e.message); }\n    });\n    document.getElementById('aplicar').onclick = async () => {\n      try {\n        const r = await Transporte.chamar('/api/configurar/aplicar', { method: 'POST', body: '{}' });\n        Mensagem.ok(r.mensagem || 'Aplicado.');\n      } catch (e) { Mensagem.erro(e.message); }\n    };\n  },\n});\n\nObject.assign(TELAS, {\n  async inbox() {\n    let resumo = null, conversas = [], modelos = [], etiquetas = [];\n    try {\n      [resumo, conversas, modelos, etiquetas] = await Promise.all([\n        Transporte.chamar('/api/inbox/resumo'),\n        Transporte.chamar('/api/inbox/conversas?limite=200' +\n          (sessionStorage.getItem('inbox_busca') ? '&busca=' + encodeURIComponent(sessionStorage.getItem('inbox_busca')) : '') +\n          (sessionStorage.getItem('inbox_canal') ? '&canal=' + sessionStorage.getItem('inbox_canal') : '')),\n        Transporte.chamar('/api/inbox/modelos'),\n        Transporte.chamar('/api/inbox/etiquetas')]);\n      conversas = conversas.conversas || conversas;\n      modelos = modelos.modelos || modelos; etiquetas = etiquetas.etiquetas || etiquetas;\n    } catch (e) {\n      tela().innerHTML = cabecalho('Inbox — mensagens concentradas',\n        'WhatsApp e redes sociais num lugar só.') +\n        '<div class=\"trava\">Para abrir o Inbox, cole o token Admin na tela Admin. (' + esc(e.message) + ')</div>';\n      return;\n    }\n    const canaisInbox = (resumo && resumo.canais) || [];\n    tela().innerHTML = cabecalho('Inbox — mensagens concentradas',\n      'Conversas do WhatsApp e das redes sociais num lugar só. Resposta nasce rascunho e só envia depois da sua aprovação e com canal conectado — nada de disparo em massa.') +\n      '<div class=\"cartoes\">' +\n      [['Contatos', resumo.contatos || 0], ['Conversas', resumo.conversas || 0],\n       ['Não lidas', resumo.nao_lidas || 0], ['Rascunhos', resumo.rascunhos_aguardando_aprovacao || 0],\n       ['Aprovadas sem enviar', resumo.aprovadas_sem_enviar || 0]]\n        .map(([rot, num]) => '<div class=\"cartao\"><div class=\"num\">' + num + '</div><div class=\"rot\">' + rot + '</div></div>').join('') + '</div>' +\n      '<h3>Estado por canal</h3>' + tabela([\n        ['Canal', (c) => '<strong>' + esc(c.nome || c.canal) + '</strong>'],\n        ['Estado', (c) => seloEstado(c.estado || (c.conectado ? 'vinculado' : 'a_criar'))],\n        ['O que falta', (c) => esc(c.falta || c.motivo || '—')]], canaisInbox) +\n      '<div class=\"linha\"><input id=\"inbox-busca\" placeholder=\"Buscar contato/conversa\" value=\"' +\n      esc(sessionStorage.getItem('inbox_busca') || '') + '\">' +\n      '<select id=\"inbox-canal\"><option value=\"\">Todos os canais</option>' +\n      ['whatsapp','facebook','instagram','tiktok','youtube','email','motos03','manual'].map((c) =>\n        '<option' + (sessionStorage.getItem('inbox_canal') === c ? ' selected' : '') + '>' + c + '</option>').join('') +\n      '</select><button class=\"acao\" id=\"inbox-buscar\">Buscar</button></div>' +\n      '<h3>Conversas</h3><div id=\"inbox-lista\">' + tabela([\n        ['Contato', (c) => '<strong>' + esc(c.contato_nome || c.nome || '—') + '</strong>'],\n        ['Canal', (c) => esc(c.canal)], ['Estado', (c) => seloEstado(c.estado)],\n        ['Não lidas', (c) => c.nao_lidas || 0],\n        ['Etiquetas', (c) => esc((c.etiquetas || []).join(', '))],\n        ['Abrir', (c) => '<button class=\"secundario\" data-conversa=\"' + c.id + '\">Abrir conversa</button>']], conversas) + '</div>' +\n      '<div id=\"inbox-conversa\"></div>' +\n      '<h3>Importar contatos (CSV ou vCard)</h3>' +\n      '<p><small>Importar não envia nada: só cadastra contato e conversa. Cole o conteúdo ou escolha o arquivo.</small></p>' +\n      '<form class=\"grade\" id=\"f-importar\"><label>Formato<select name=\"formato\"><option>csv</option><option>vcard</option></select></label>' +\n      '<label>Arquivo<input type=\"file\" id=\"importar-arquivo\"></label>' +\n      '<label class=\"largo\">Conteúdo<textarea name=\"conteudo\" placeholder=\"nome;telefone;email\"></textarea></label>' +\n      '<div><button class=\"acao\">Importar contatos</button></div></form>' +\n      '<h3>Modelos de resposta</h3>' + tabela([\n        ['Modelo', (m) => '<strong>' + esc(m.nome) + '</strong>'],\n        ['Texto', (m) => '<small>' + esc(m.texto) + '</small>']], modelos) +\n      '<form class=\"grade\" id=\"f-modelo\"><label>Nome do modelo<input name=\"nome\" required></label>' +\n      '<label class=\"largo\">Texto (use {{primeiro_nome}})<textarea name=\"texto\" required></textarea></label>' +\n      '<div><button class=\"acao\">Salvar modelo</button></div></form>' +\n      '<h3>Etiquetas</h3><p>' + (etiquetas.map((e) => esc(e.nome)).join(' · ') || 'Nenhuma ainda.') + '</p>' +\n      '<form class=\"grade\" id=\"f-etiqueta\"><label>Nova etiqueta<input name=\"nome\" required></label>' +\n      '<div><button class=\"acao\">Salvar etiqueta</button></div></form>';\n    document.getElementById('inbox-buscar').onclick = () => {\n      sessionStorage.setItem('inbox_busca', document.getElementById('inbox-busca').value.trim());\n      sessionStorage.setItem('inbox_canal', document.getElementById('inbox-canal').value);\n      TELAS.inbox();\n    };\n    tela().querySelectorAll('[data-conversa]').forEach((b) => b.onclick = async () => {\n      try {\n        const conv = await Transporte.chamar('/api/inbox/conversa/' + b.dataset.conversa);\n        const msgs = conv.mensagens || [];\n        document.getElementById('inbox-conversa').innerHTML =\n          '<h3>Conversa — ' + esc(conv.contato_nome || conv.nome || '') + ' (' + esc(conv.canal) + ')</h3>' +\n          (msgs.length ? msgs.map((m) => '<div class=\"pacote\"><strong>' + esc(m.direcao) + '</strong> ' +\n            seloEstado(m.estado) + '<pre>' + esc(m.texto) + '</pre>' +\n            (m.estado === 'rascunho'\n              ? '<button class=\"secundario\" data-aprovar-msg=\"' + m.id + '\">Aprovar resposta</button> ' +\n                '<button class=\"secundario\" data-rejeitar-msg=\"' + m.id + '\">Rejeitar</button>' : '') +\n            '</div>').join('') : '<p class=\"explica\">Sem mensagens ainda.</p>') +\n          '<form class=\"grade\" id=\"f-rascunho\"><label class=\"largo\">Resposta (rascunho — aprova antes de enviar)' +\n          '<textarea name=\"texto\" required></textarea></label>' +\n          '<div><button class=\"acao\">Salvar rascunho</button></div></form>';\n        ligarFormulario('f-rascunho', async (d) => {\n          await Transporte.chamar('/api/inbox/conversa/' + conv.id + '/rascunho',\n            { method: 'POST', body: JSON.stringify(d) });\n          Mensagem.ok('Rascunho salvo. Aprove para deixar pronto — envio só com canal conectado.');\n          TELAS.inbox();\n        });\n        tela().querySelectorAll('[data-aprovar-msg]').forEach((x) => x.onclick = async () => {\n          const r = await Transporte.chamar('/api/inbox/mensagem/' + x.dataset.aprovarMsg + '/aprovar',\n            { method: 'POST', body: '{}' });\n          Mensagem.ok(r.mensagem || 'Aprovada sem enviar (canal ainda não conectado).'); TELAS.inbox();\n        });\n        tela().querySelectorAll('[data-rejeitar-msg]').forEach((x) => x.onclick = async () => {\n          await Transporte.chamar('/api/inbox/mensagem/' + x.dataset.rejeitarMsg + '/rejeitar',\n            { method: 'POST', body: '{}' });\n          Mensagem.ok('Rascunho rejeitado.'); TELAS.inbox();\n        });\n      } catch (e) { Mensagem.erro(e.message); }\n    });\n    document.getElementById('importar-arquivo').onchange = async (ev) => {\n      const arq = ev.target.files[0]; if (!arq) return;\n      document.querySelector('#f-importar textarea').value = await arq.text();\n      document.querySelector('#f-importar select').value = /\\.vcf$/i.test(arq.name) ? 'vcard' : 'csv';\n    };\n    ligarFormulario('f-importar', async (d) => {\n      const r = await Transporte.chamar('/api/inbox/importar-contatos',\n        { method: 'POST', body: JSON.stringify(d) });\n      Mensagem.ok('Importação: ' + (r.novos ?? 0) + ' contatos, ' +\n        (r.atualizados || 0) + ' atualizados, 0 enviados.');\n      TELAS.inbox();\n    });\n    ligarFormulario('f-modelo', async (d) => {\n      await Transporte.chamar('/api/inbox/modelos', { method: 'POST', body: JSON.stringify(d) });\n      Mensagem.ok('Modelo salvo.'); TELAS.inbox();\n    });\n    ligarFormulario('f-etiqueta', async (d) => {\n      await Transporte.chamar('/api/inbox/etiquetas', { method: 'POST', body: JSON.stringify(d) });\n      Mensagem.ok('Etiqueta salva.'); TELAS.inbox();\n    });\n  },\n});\n\nconst MENU = [['dashboard','Dashboard'],['lojas','Lojas'],['marketplaces','Marketplaces'],\n  ['produtos','Produtos'],['crm','CRM'],['erp','ERP'],['orquestrador','Orquestrador de Publicações'],\n  ['canais','Canais e Contenção'],['inbox','Inbox'],['admin','Admin Configurações']];\nconst menu = document.getElementById('menu');\nmenu.innerHTML = MENU.map(([id, rot]) => '<button data-tela=\"' + id + '\">' + rot + '</button>').join('');\nasync function abrir(id) {\n  menu.querySelectorAll('button').forEach((b) => b.classList.toggle('ativo', b.dataset.tela === id));\n  try { await TELAS[id](); } catch (e) { Mensagem.erro(e.message); }\n}\nmenu.querySelectorAll('button').forEach((b) => b.onclick = () => abrir(b.dataset.tela));\nfetch('/api/versao').then((r) => r.json()).then((d) => {\n  if (d.versao) document.getElementById('selo-versao').textContent = 'v' + d.versao;\n}).catch(() => { MODO_DEMO = true; document.getElementById('selo-modo').hidden = false; });\nabrir(location.pathname.startsWith('/admin') ? 'admin' : 'dashboard');\n</script>\n</body>\n</html>\n";
const __api = __nucleo.criarApi(__config);
const __cfg = __configurar.criarConfigurar({ loja: __configurar.lojaSql(__neon.sqlNeon), workerNome: __config.servico });
const __d02 = __dinka02.criarDinka02({ sqlNeon: __neon.sqlNeon, orquestrador: __orq, sincronizar: __sinc, catalogo: __catalogo });
const __inboxApi = __inbox.criarInbox({ sql: __neon.sqlNeon });
export default { async fetch(req, env) {
  const caminho = new URL(req.url).pathname;
  let r = await __cfg.tratar(req, env); if (r) return r;
  r = await __d02.tratar(req, env); if (r) return r;
  r = await __inboxApi.tratar(req, env); if (r) return r;
  if (caminho.startsWith('/api/')) return __api.tratar(req, env);
  return new Response(__pagina, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
} };
