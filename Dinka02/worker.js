// dinka02 Worker 1.7.1 — gerado por ferramentas/gerar-worker.cjs. Não edite aqui.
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
// Acesso: o GET devolve SÓ o estado (configurada/não, catálogo público
// A–F) e por isso abre sem token — a tela mostra o que já está salvo em
// vez de pedir tudo de novo (27/12/2026). Valor nunca sai. Salvar e
// Aplicar exigem token Admin quando ADMIN_TOKEN existe no servidor ou já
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

  async function estadoAcesso(req, env) {
    const guardados = await valores(env).catch(() => ({}));
    const token = env.ADMIN_TOKEN || guardados.ADMIN_TOKEN;
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return { modo: 'inicial', tokenExiste: false, tokenValido: false };
    const tokenValido = cab !== '' && cab === token;
    return { modo: tokenValido ? 'admin' : 'estado', tokenExiste: true, tokenValido };
  }

  async function exigirAcesso(req, env) {
    const acesso = await estadoAcesso(req, env);
    if (acesso.modo === 'estado')
      throw erro(401, 'Token Admin ausente ou inválido — o estado das chaves já está na tela; o token só é preciso para salvar ou aplicar');
    return acesso.modo;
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
      if (req.method === 'GET' && caminho === '/api/configurar') {
        // Só estado, sem valor: seguro abrir sem token (modo 'estado').
        const acesso = await estadoAcesso(req, env);
        const bruto = await loja.listar(env);
        return json(200, { modo: acesso.modo, tokenExiste: acesso.tokenExiste,
          tokenValido: acesso.tokenValido,
          exigeTokenParaSalvar: acesso.tokenExiste && !acesso.tokenValido,
          worker: workerNome, chaves: catalogo.map((c) => ({
          letra: c.letra, nome: c.nome, rotulo: c.rotulo, ondePegar: c.ondePegar,
          link: c.link, segredo: c.segredo, configurada: Boolean(bruto.get(c.nome)),
        })) });
      }
      await exigirAcesso(req, env);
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

  return { tratar, aplicar, valores, estadoAcesso, CATALOGO: catalogo };
}


return { criarConfigurar, lojaSql };
})();
const __acessoMod = (() => {
// Acesso direto de desenvolvimento + interruptor de produção —
// padrão Renato (27/12/2026), igual em todos os projetos:
//
// 1) Durante o desenvolvimento existe sempre um botão "Acesso direto
//    (desenvolvimento)": entra sem senha e trabalha como Admin.
// 2) Na parte Admin fica o interruptor "Desenvolvimento acabou /
//    produção". O Renato liga quando for vender/produção: o acesso
//    direto some na hora (sessões de desenvolvimento param de valer)
//    e a senha/token passa a ser exigida.
// 3) O interruptor só muda com Admin de verdade (token Admin letra A
//    ou login de administrador com senha) — sessão de desenvolvimento
//    NÃO liga nem desliga, para ninguém travar o Renato fora nem
//    reabrir um projeto já em produção. Reversível só pelo Admin.
// 4) Segredo nunca enfraquece: salvar chave A–F, "Aplicar nas
//    plataformas", redefinir senha e gerenciar usuários continuam
//    exigindo token/senha real mesmo em desenvolvimento (quem chama
//    bloqueia essas rotas para a sessão de desenvolvimento), e valor
//    de chave nunca aparece na tela.
//
// Estado persistido na tabela `configurar` do projeto, chave
// MODO_PRODUCAO ('1' = produção, ausente/'0' = desenvolvimento,
// o padrão inicial). Não é segredo e não entra no catálogo A–F;
// nenhuma resposta devolve valor de chave.
//
// A sessão de desenvolvimento é um passe assinado (HMAC-SHA256 com
// material do servidor: ADMIN_TOKEN ou DATABASE_URL, que nunca saem
// daqui), válido por 12h, conferido a cada uso junto com o modo:
// ligou produção, o passe morre na hora. Vai no cabeçalho
// X-Acesso-Desenvolvimento ou no cookie acesso_desenvolvimento.
//
// Rotas (criarAcesso(...).tratar):
//   GET  /api/modo           -> { producao, desenvolvimento,
//                                 acessoDireto } (público, sem segredo)
//   POST /api/acesso-direto  -> só em desenvolvimento; devolve
//                               { ok, acesso, expiraEm } + cookie
//   POST /api/modo           -> { producao: true|false }, só Admin
//                               real (token ou autenticadoReal())
'use strict';

const CHAVE_MODO = 'MODO_PRODUCAO';
const CABECALHO = 'x-acesso-desenvolvimento';
const COOKIE = 'acesso_desenvolvimento';
const VALIDADE_MS = 12 * 60 * 60 * 1000;

function json(status, corpo, extra) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: Object.assign({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers':
        'Content-Type, Authorization, X-Admin-Token, X-Acesso-Desenvolvimento, X-Requested-With',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    }, extra || {}),
  });
}
const erro = (status, msg) => Object.assign(new Error(msg), { status });

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64url = (s) => Uint8Array.from(
  atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

function criarAcesso(opcoes) {
  const loja = opcoes.loja; // { listar(env)->Map, salvar(env,nome,valor) }
  const configurar = opcoes.configurar || null; // p/ conferir token A

  async function estado(env) {
    let producao = false;
    try {
      const bruto = await loja.listar(env);
      const v = String(bruto.get(CHAVE_MODO) || '').trim().toLowerCase();
      producao = v === '1' || v === 'true' || v === 'producao';
    } catch { producao = false; } // sem banco ainda = desenvolvimento
    return { producao, desenvolvimento: !producao, acessoDireto: !producao };
  }

  async function chaveAssinatura(env) {
    const material = (env && (env.ADMIN_TOKEN || env.DATABASE_URL)) || '';
    if (!material) return null;
    const hash = await crypto.subtle.digest('SHA-256',
      new TextEncoder().encode('acesso-desenvolvimento:' + material));
    return crypto.subtle.importKey('raw', hash,
      { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  }

  async function emitir(env) {
    const modo = await estado(env);
    if (modo.producao) throw erro(403,
      'Projeto em produção: o acesso direto de desenvolvimento foi ' +
      'desligado. Entre com e-mail e senha (ou token Admin).');
    const chave = await chaveAssinatura(env);
    if (!chave) throw erro(503,
      'Servidor sem ADMIN_TOKEN/DATABASE_URL: acesso direto desligado');
    const expiraEm = Date.now() + VALIDADE_MS;
    const corpo = b64url(new TextEncoder().encode(JSON.stringify({
      tipo: 'desenvolvimento', exp: expiraEm,
      nonce: [...crypto.getRandomValues(new Uint8Array(8))]
        .map((b) => b.toString(16).padStart(2, '0')).join(''),
    })));
    const assinatura = await crypto.subtle.sign('HMAC', chave,
      new TextEncoder().encode(corpo));
    return { passe: corpo + '.' + b64url(assinatura), expiraEm };
  }

  function passeDaRequisicao(req) {
    const cab = req.headers.get(CABECALHO);
    if (cab) return cab.trim();
    for (const parte of (req.headers.get('cookie') || '').split(';')) {
      const i = parte.indexOf('=');
      if (i > 0 && parte.slice(0, i).trim() === COOKIE)
        return decodeURIComponent(parte.slice(i + 1).trim());
    }
    return '';
  }

  // Sessão de desenvolvimento válida AGORA (assinatura + prazo + modo).
  async function ehDesenvolvimento(req, env) {
    const passe = passeDaRequisicao(req);
    if (!passe) return false;
    const [corpo, assinatura] = passe.split('.');
    if (!corpo || !assinatura) return false;
    const chave = await chaveAssinatura(env);
    if (!chave) return false;
    let ok = false;
    try {
      ok = await crypto.subtle.verify('HMAC', chave,
        deB64url(assinatura), new TextEncoder().encode(corpo));
    } catch { return false; }
    if (!ok) return false;
    let dados = null;
    try {
      dados = JSON.parse(new TextDecoder().decode(deB64url(corpo)));
    } catch { return false; }
    if (!dados || dados.tipo !== 'desenvolvimento' ||
        !(dados.exp > Date.now())) return false;
    return !(await estado(env)).producao;
  }

  // Admin de verdade: token Admin válido (env ou letra A da
  // configurar) ou login de administrador com senha, conferido por
  // quem chama em autenticadoReal(req, env) -> boolean. Sessão de
  // desenvolvimento nunca conta aqui.
  async function ehAdminReal(req, env, autenticadoReal) {
    if (configurar) {
      const acesso = await configurar.estadoAcesso(req, env)
        .catch(() => null);
      if (acesso && acesso.tokenValido) return true;
    } else if (env.ADMIN_TOKEN) {
      const cab = req.headers.get('x-admin-token') ||
        (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      if (cab !== '' && cab === env.ADMIN_TOKEN) return true;
    }
    if (typeof autenticadoReal === 'function')
      return Boolean(await autenticadoReal(req, env).catch(() => false));
    return false;
  }

  async function definir(req, env, producao, autenticadoReal) {
    if (!(await ehAdminReal(req, env, autenticadoReal)))
      throw erro(401,
        'O interruptor "desenvolvimento acabou / produção" só muda ' +
        'com Admin de verdade: cole o token Admin (letra A) ou entre ' +
        'com login de administrador. Acesso direto não muda o modo.');
    await loja.salvar(env, CHAVE_MODO, producao ? '1' : '0');
    return estado(env);
  }

  async function tratar(req, env, opcoesTratar) {
    const caminho = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    if (!['/api/modo', '/api/acesso-direto'].includes(caminho)) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      if (caminho === '/api/modo' && req.method === 'GET')
        return json(200, Object.assign({ ok: true }, await estado(env)));
      if (caminho === '/api/acesso-direto' && req.method === 'POST') {
        const { passe, expiraEm } = await emitir(env);
        const seguro = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
        return json(200, { ok: true, desenvolvimento: true,
          acesso: passe, expiraEm,
          mensagem: 'Acesso direto de desenvolvimento liberado. ' +
            'Salvar chaves, aplicar e o interruptor de produção ' +
            'continuam pedindo o token Admin.' }, {
          'Set-Cookie': COOKIE + '=' + passe +
            '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
            Math.floor(VALIDADE_MS / 1000) + seguro });
      }
      if (caminho === '/api/modo' && req.method === 'POST') {
        const corpo = await req.json().catch(() => ({}));
        if (typeof corpo.producao !== 'boolean')
          throw erro(400, 'Informe { producao: true } para produção ' +
            'ou { producao: false } para voltar a desenvolvimento');
        const modo = await definir(req, env, corpo.producao,
          opcoesTratar && opcoesTratar.autenticadoReal);
        return json(200, Object.assign({ ok: true,
          mensagem: modo.producao
            ? 'Produção ligada: acesso direto desligado, senha/token ' +
              'exigidos. Para voltar, desligue aqui com o token Admin.'
            : 'Desenvolvimento ligado de novo: o botão de acesso ' +
              'direto voltou.' }, modo));
      }
      return json(405, { erro: 'Método não permitido em ' + caminho });
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }

  // Módulos antigos que só conhecem o token Admin: com passe de
  // desenvolvimento válido, o servidor injeta o token POR DENTRO
  // (nunca sai para a tela) para o trabalho fluir igual. Rotas
  // sensíveis (salvar chave, aplicar, interruptor, redefinir senha,
  // usuários...) entram em `bloqueadas` e NUNCA são traduzidas:
  // nelas o passe continua não valendo nada.
  async function traduzirDesenvolvimento(req, env, bloqueadas) {
    if (!env.ADMIN_TOKEN) return req;
    const caminho = new URL(req.url).pathname;
    if ((bloqueadas || []).some((b) =>
      typeof b === 'string' ? caminho.startsWith(b) : b.test(caminho)))
      return req;
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (cab === env.ADMIN_TOKEN) return req; // Admin de verdade já veio
    if (!(await ehDesenvolvimento(req, env).catch(() => false))) return req;
    const cabecalhos = new Headers(req.headers);
    cabecalhos.set('x-admin-token', env.ADMIN_TOKEN);
    return new Request(req, { headers: cabecalhos });
  }

  return { estado, emitir, ehDesenvolvimento, ehAdminReal, definir,
    tratar, traduzirDesenvolvimento, CHAVE_MODO, CABECALHO, COOKIE };
}


return { criarAcesso };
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
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token, X-Acesso-Desenvolvimento',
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

  // Acesso direto de desenvolvimento (api/acesso.cjs): em modo
  // desenvolvimento o passe vale como Admin para dados; em produção
  // não vale nada. Salvar chave/aplicar/interruptor nunca aceitam o
  // passe — isso é do configurar.cjs/acesso.cjs, que só olham token.
  async function ehDesenvolvimento(req, env) {
    return config.acesso
      ? config.acesso.ehDesenvolvimento(req, env).catch(() => false)
      : false;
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
      else if (cols.has(k))
        // Coluna jsonb (ex.: canal_ids) recebe objeto/lista como JSON;
        // sem isto o Neon devolve "invalid input syntax for type json".
        conhecidos[k] = v !== null && typeof v === 'object'
          ? JSON.stringify(v) : v;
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
        return json(200, { ok: true, servico: SERVICO, versao: VERSAO, database: banco, escrita: env.ADMIN_TOKEN ? 'com token Admin' : 'desligada (sem ADMIN_TOKEN)' });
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
        const admin = ehAdmin(req, env) || await ehDesenvolvimento(req, env);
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

      if (!ehAdmin(req, env) && !(await ehDesenvolvimento(req, env)))
        exigirAdmin(req, env); // lança 401/503 com a mensagem padrão
      if (corpo.acao === 'insert') return json(200, await inserir(env, tabela, corpo.dados));
      if (corpo.acao === 'update') return json(200, await atualizar(env, tabela, corpo.dados, corpo.match));
      if (corpo.acao === 'delete') return json(200, await excluir(env, tabela, corpo.match));
      return json(400, { erro: 'Ação inválida. Use select, insert, update ou delete.' });
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }

  async function sql(env, query, params) {
    if (config.sqlImpl) return config.sqlImpl(env, query, params);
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
const __generica = (() => {
// API genérica reutilizável — núcleo comum de todos os projetos.
// Um lugar só: health, versão, dados, configurar A–F e OBJETOS com
// métodos próprios (padrão Visual FoxPro/dBASE do Renato: cada objeto
// tem seus métodos e chama a API por eles, sem rota solta por tela).
// Mesmo código no Node local e no Cloudflare Worker, sem dependências;
// banco Neon Postgres via endpoint SQL HTTP (api/neon.cjs).
//
// Uso:
//   const { criarApiGenerica } = require('./generica.cjs');
//   const api = criarApiGenerica({
//     servico: 'logzz02', versao: '0.2.0',
//     tabelas: ['produtos','vendas'], publicas: ['produtos'],
//     objetos: {
//       Produtos: {
//         listar: { publico: true, descricao: 'Produtos ativos',
//           executar: async ({ sql, args }) =>
//             sql('select * from produtos where ativo limit $1',
//                 [Number(args.limite) || 100]) },
//       },
//       Vendas: {
//         resumo: async ({ sql }) =>   // função solta = só Admin
//           (await sql('select count(*)::int as total from vendas', []))[0],
//       },
//     },
//   });
//   // local: servidor.cjs (criarServidor) | nuvem: montarWorker()
//
// Rotas:
//   GET  /api/health                 -> { ok, servico, versao, database }
//   GET  /api/versao                 -> { servico, versao }
//   GET|POST /api/dados/:tabela      -> leitura pública só de `publicas`;
//                                       escrita só com token Admin
//   GET  /api/configurar             -> só estado A–F, sem valor (abre
//                                       sem token; ver configurar.cjs)
//   POST /api/configurar[/aplicar]   -> salvar/aplicar: token Admin
//   GET  /api/objetos                -> registro: objetos e métodos
//   GET  /api/modo                  -> { producao, desenvolvimento,
//                                       acessoDireto } (público)
//   POST /api/acesso-direto         -> passe sem senha, só em
//                                       desenvolvimento (acesso.cjs)
//   POST /api/modo {producao}       -> interruptor, só token Admin
//   GET|POST /api/objeto/:nome/:metodo
//        -> chama o método do objeto; corpo JSON (ou query no GET) são
//           os argumentos; método `publico:true` abre, o resto exige
//           token Admin. Resposta: { ok:true, objeto, metodo, resultado }
//           (método pode devolver Response pronta, que passa direto).
//
// Contexto do método: { env, req, args, admin, sql(query, params) }.
// Segredos só do ambiente/secret: DATABASE_URL e ADMIN_TOKEN. Nunca no
// código, nunca no chat, nunca devolvidos numa resposta.
'use strict';

function dependenciasPadrao() {
  // No Worker os módulos vêm embutidos e são passados em `deps`;
  // no Node local o require resolve os irmãos desta pasta.
  if (typeof require !== 'function') return {};
  try { return {
    criarApi: require('./nucleo.cjs').criarApi,
    criarConfigurar: require('./configurar.cjs').criarConfigurar,
    lojaSql: require('./configurar.cjs').lojaSql,
    sqlNeon: require('./neon.cjs').sqlNeon,
    criarAcesso: require('./acesso.cjs').criarAcesso,
  }; } catch { return {}; } // Worker embutido: deps vêm de fora
}

function criarApiGenerica(config, deps) {
  const d = Object.assign({}, dependenciasPadrao(), deps || {});
  if (!d.criarApi || !d.criarConfigurar || !d.lojaSql || !d.sqlNeon)
    throw new Error('api/generica.cjs: dependências do framework não ' +
      'carregadas (nucleo/configurar/neon) — no Worker passe deps');
  const sql = config.sqlImpl || d.sqlNeon;
  const loja = config.lojaConfigurar || d.lojaSql(sql);
  const configurar = d.criarConfigurar({
    loja,
    workerNome: config.workerNome || config.servico,
    catalogo: config.catalogo,
    fetchImpl: config.fetchImpl,
  });
  // Acesso direto de desenvolvimento + interruptor de produção
  // (padrão 27/12/2026, api/acesso.cjs). Sem criarAcesso nas deps
  // (Worker antigo), a API segue só com token, sem quebrar.
  const acesso = d.criarAcesso
    ? d.criarAcesso({ loja, configurar }) : null;
  const nucleo = d.criarApi(Object.assign({}, config,
    { sqlImpl: sql, acesso }));

  // Registro de objetos: nome -> { metodo -> função | {publico, executar} }
  const NOMES = /^[A-Za-z][A-Za-z0-9_]*$/;
  const objetos = new Map();
  for (const [nome, metodos] of Object.entries(config.objetos || {})) {
    if (!NOMES.test(nome)) throw new Error('Nome de objeto inválido: ' + nome);
    const mapa = new Map();
    for (const [metodo, def] of Object.entries(metodos || {})) {
      if (!NOMES.test(metodo))
        throw new Error('Nome de método inválido: ' + nome + '.' + metodo);
      const normal = typeof def === 'function'
        ? { publico: false, descricao: '', executar: def } : def;
      if (!normal || typeof normal.executar !== 'function')
        throw new Error('Método sem executar: ' + nome + '.' + metodo);
      mapa.set(metodo, { publico: Boolean(normal.publico),
        descricao: normal.descricao || '', executar: normal.executar });
    }
    objetos.set(nome, mapa);
  }

  function json(status, corpo) {
    return new Response(JSON.stringify(corpo), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token, X-Acesso-Desenvolvimento',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS' },
    });
  }
  const erro = (status, msg) => Object.assign(new Error(msg), { status });

  function registro() {
    return [...objetos.entries()].map(([nome, metodos]) => ({
      nome,
      metodos: [...metodos.entries()].map(([metodo, def]) => ({
        nome: metodo, publico: def.publico, descricao: def.descricao,
        rota: '/api/objeto/' + nome + '/' + metodo,
      })),
    }));
  }

  async function chamarObjeto(req, env, nome, metodo) {
    const metodos = objetos.get(nome);
    if (!metodos) throw erro(404, 'Objeto não encontrado: ' + nome +
      '. Objetos: ' + ([...objetos.keys()].join(', ') || '(nenhum)'));
    const def = metodos.get(metodo);
    if (!def) throw erro(404, 'Método não encontrado: ' + nome + '.' + metodo +
      '. Métodos: ' + [...metodos.keys()].join(', '));
    const acessoCfg = await configurar.estadoAcesso(req, env)
      .catch(() => ({ modo: 'estado', tokenExiste: true, tokenValido: false }));
    const desenvolvimento = !acessoCfg.tokenValido && acesso
      ? await acesso.ehDesenvolvimento(req, env).catch(() => false)
      : false;
    const admin = acessoCfg.tokenValido || desenvolvimento;
    if (!def.publico && !admin) {
      if (!acessoCfg.tokenExiste)
        throw erro(503, nome + '.' + metodo + ' exige token Admin, mas ' +
          'nenhum ADMIN_TOKEN foi configurado ainda (letra A)');
      throw erro(401, 'Token Admin ausente ou inválido para ' +
        nome + '.' + metodo);
    }
    let args = {};
    if (req.method === 'GET') {
      args = Object.fromEntries(new URL(req.url).searchParams.entries());
    } else {
      const corpo = await req.json().catch(() => ({}));
      args = (corpo && typeof corpo === 'object' && !Array.isArray(corpo))
        ? (corpo.args && typeof corpo.args === 'object' ? corpo.args : corpo)
        : {};
    }
    const resultado = await def.executar({
      env, req, args, admin, desenvolvimento,
      sql: (query, params) => sql(env, query, params || []),
    });
    if (resultado instanceof Response) return resultado;
    return json(200, { ok: true, objeto: nome, metodo,
      resultado: resultado === undefined ? null : resultado });
  }

  async function tratar(req, env) {
    const caminho = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    try {
      if (req.method === 'OPTIONS' && caminho.startsWith('/api/'))
        return json(204, {});
      if (acesso) {
        const rModo = await acesso.tratar(req, env);
        if (rModo) return rModo;
      }
      const rCfg = await configurar.tratar(req, env);
      if (rCfg) return rCfg;
      if (caminho === '/api/objetos' && req.method === 'GET')
        return json(200, { servico: config.servico || 'api',
          versao: config.versao || '0.1.0', objetos: registro() });
      const m = caminho.match(
        /^\/api\/objeto\/([A-Za-z][A-Za-z0-9_]*)\/([A-Za-z][A-Za-z0-9_]*)$/);
      if (m) {
        if (!['GET', 'POST'].includes(req.method))
          return json(405, { erro: 'Use GET ou POST em /api/objeto/:nome/:metodo' });
        return await chamarObjeto(req, env, m[1], m[2]);
      }
      if (caminho.startsWith('/api/objeto'))
        return json(404, { erro: 'Rota de objeto inválida: ' + caminho +
          ' — use /api/objeto/:nome/:metodo (registro em /api/objetos)' });
      return nucleo.tratar(req, env); // health, versão, dados, invoke
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }

  return { tratar, registro, configurar, nucleo, acesso };
}

// Site + API no mesmo endereço (padrão nomeNN, sem Worker -api separado):
// páginas embutidas por rota, /api/* na API genérica e, opcionalmente,
// páginas não embutidas buscadas numa base de reserva (GitHub Pages).
// config.paginas: { index:'<html>', admin:'<html>', vendas:'<html>' }
// config.rotas:   { '/': 'index', '/vendas': 'vendas', ... }
// config.paginaReservaBase: 'https://...github.io/projeto' (opcional)
function criarManipuladorSite(config, deps) {
  const api = criarApiGenerica(config, deps);
  const paginas = config.paginas || {};
  const rotas = config.rotas || {};
  return async function tratar(req, env) {
    const caminho = new URL(req.url).pathname;
    if (caminho.startsWith('/api/')) return api.tratar(req, env);
    const chave = rotas[caminho] ||
      (caminho.startsWith('/admin') ? 'admin' : null) ||
      (caminho === '/' || caminho === '/index.html' ? 'index' : null);
    const html = chave ? paginas[chave] : null;
    if (html && (req.method === 'GET' || req.method === 'HEAD'))
      return new Response(req.method === 'HEAD' ? null : html, {
        headers: { 'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache' } });
    if (config.paginaReservaBase && req.method === 'GET' &&
        /\.(html|css|js|png|jpg|jpeg|svg|ico)$/.test(caminho)) {
      const r = await fetch(config.paginaReservaBase + caminho)
        .catch(() => null);
      if (r && r.ok) return new Response(r.body, { status: 200, headers: {
        'Content-Type': r.headers.get('Content-Type') ||
          'text/html; charset=utf-8', 'Cache-Control': 'no-cache' } });
    }
    return new Response('Não encontrado: ' + caminho + '\n' +
      (config.servico || 'site') + (config.urlSite ? ': ' + config.urlSite : ''),
      { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  };
}


return { criarApiGenerica };
})();
const __objetos = (() => {
// Objetos do Dinka02 na API genérica do framework-renato: cada objeto
// tem seus métodos próprios, chamados por /api/objeto/:nome/:metodo
// (registro em /api/objetos). Método recebe { sql, args, env, admin }.
// Funções autossuficientes (só o contexto) porque o gerar-worker as
// embute no Worker pelo código-fonte. As rotas próprias existentes
// (/api/resumo, /api/publicacoes/*, /api/dinka02/*, /api/inbox/*)
// continuam como estão; estes métodos são a porta padrão VFP sobre
// as mesmas tabelas, sem dado pessoal (clientes fica fora).
'use strict';

const objetos = {
  Lojas: {
    listar: {
      publico: true,
      descricao: 'Lojas do orquestrador: inventário das 13 (7 departamentos Motos03, 4 Wix, Kaiross01, Casa Prática) + sistemas relacionados (Motos03, Logzz02, InvistaTop01)',
      executar: async ({ sql, args }) => sql(
        'select * from lojas order by id limit $1',
        [Math.min(Math.max(Number(args.limite) || 100, 1), 1000)]),
    },
  },
  Canais: {
    listar: {
      publico: true,
      descricao: 'Canais (redes Casa Prática, marketplaces e sites) e seu estado',
      executar: async ({ sql, args }) => sql(
        'select * from canais order by id limit $1',
        [Math.min(Math.max(Number(args.limite) || 200, 1), 1000)]),
    },
  },
  Produtos: {
    listar: {
      publico: true,
      descricao: 'Produtos sincronizados das lojas (filtro opcional: fonte)',
      executar: async ({ sql, args }) => (args.fonte
        ? sql('select * from produtos where fonte = $1 order by id limit $2',
            [String(args.fonte),
             Math.min(Math.max(Number(args.limite) || 500, 1), 5000)])
        : sql('select * from produtos order by id limit $1',
            [Math.min(Math.max(Number(args.limite) || 500, 1), 5000)])),
    },
    resumo: {
      publico: false,
      descricao: 'Produtos por fonte: total e ativos (só Admin)',
      executar: async ({ sql }) => sql(
        'select fonte, count(*)::int as total,' +
        ' count(*) filter (where ativo)::int as ativos' +
        ' from produtos group by fonte order by fonte', []),
    },
  },
  Categorias: {
    listar: {
      publico: true,
      descricao: 'Categorias sincronizadas das lojas',
      executar: async ({ sql, args }) => sql(
        'select * from categorias order by id limit $1',
        [Math.min(Math.max(Number(args.limite) || 500, 1), 5000)]),
    },
  },
  Resumo: {
    dashboard: {
      publico: false,
      descricao: 'Contagens do Dashboard: lojas, canais, produtos, publicações, CRM/ERP (só Admin; mesmo cálculo de /api/resumo)',
      executar: async ({ sql }) => (await sql(`
          select
            (select case when count(*) filter
               (where dados ? 'inventario13') > 0
               then count(*) filter (where dados ? 'inventario13')
               else count(*) end from lojas) as lojas,
            (select count(*) from canais) as canais,
            (select count(*) from canais where estado = 'vinculado') as canais_vinculados,
            (select count(*) from produtos where ativo) as produtos_ativos,
            (select count(*) from publicacoes where estado = 'aguardando_aprovacao') as aguardando_aprovacao,
            (select count(*) from publicacao_canais where estado = 'preparada_sem_postar') as pacotes_preparados,
            (select count(*) from clientes) as clientes,
            (select count(*) from pedidos where estado not in ('entregue','cancelado')) as pedidos_abertos,
            (select coalesce(sum(valor),0) from contas where tipo='receber' and estado='aberta') as a_receber,
            (select coalesce(sum(valor),0) from contas where tipo='pagar' and estado='aberta') as a_pagar`,
        []))[0] || {},
    },
  },
  Publicacoes: {
    listar: {
      publico: false,
      descricao: 'Publicações do orquestrador (filtro opcional: estado; só Admin, nada posta por aqui)',
      executar: async ({ sql, args }) => (args.estado
        ? sql('select * from publicacoes where estado = $1 order by id desc limit $2',
            [String(args.estado),
             Math.min(Math.max(Number(args.limite) || 100, 1), 1000)])
        : sql('select * from publicacoes order by id desc limit $1',
            [Math.min(Math.max(Number(args.limite) || 100, 1), 1000)])),
    },
    fila: {
      publico: false,
      descricao: 'Pacotes preparados por canal, sem postar (só Admin)',
      executar: async ({ sql, args }) => sql(
        'select * from publicacao_canais order by id desc limit $1',
        [Math.min(Math.max(Number(args.limite) || 100, 1), 1000)]),
    },
  },
};


return { objetos };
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
// Fonte Motos03: API pública motos03 (product_items/product_categories).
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
      origem: 'motos03 product_items',
      brand: item.brand || null,
      category_id: item.category_id || null,
      stock: numero(item.stock),
      status_origem: item.status || null,
      reference: item.reference || null,
    },
  };
}

// Conferido 27/12/2026: checkout Aspirador HTTP 200 com R$ 139,99;
// comissão R$ 56,00 conferida na conta em 22/12. Progressiva:
// oferta principal conferida ao vivo em 27/12/2026 — 1 unidade
// R$ 150, frete grátis, paga na entrega, comissão R$ 67,50 (45%).
// Alternativas de 18/07 registradas em dados.ofertas_alternativas
// (sem garantia R$ 170/comissão R$ 76,50; com garantia
// R$ 198/R$ 89,10); a principal é a de R$ 150. OAMERICAN FIT:
// afiliação já ativa (não pendente), sem oferta conferida — não
// anunciar preço/link até conferir. Macaquinho DivaSlim:
// aguardando produtor desde 16/12/2026, inativo.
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
    nome: 'Progressiva Vegetal Creme', categoria: 'beleza', preco: 150,
    preco_original: null, comissao: 67.50,
    link_checkout: 'https://entrega.logzz.com.br/pay/memknl6wl/nova-oferta--01-prog-sem-entrega-garantida-1907',
    condicao: '1 unidade, frete grátis, paga na entrega', fonte: 'logzz',
    origem_id: '2494', ativo: true,
    dados: { origem: 'logzz afiliação ativa', codigo: 'PROK9X6E',
      checkout_conferido_em: '2026-12-27', comissao_percentual: 45,
      oferta_principal: { preco: 150, comissao: 67.50, comissao_percentual: 45,
        condicao: '1 unidade, frete grátis, paga na entrega' },
      ofertas_alternativas: [
        { data: '18/07', garantia: false, preco: 170, comissao: 76.50 },
        { data: '18/07', garantia: true, preco: 198, comissao: 89.10 },
      ] },
  },
  {
    nome: 'OAMERICAN FIT - 60 cápsulas', categoria: 'saúde', preco: null,
    preco_original: null, comissao: null, link_checkout: '',
    condicao: '', fonte: 'logzz', origem_id: '2548', ativo: true,
    dados: { origem: 'logzz afiliação ativa', codigo: 'PRO8O1V1',
      afiliação: 'ativa (conferido 2026-12-27; não pendente)',
      checkout_estado: 'sem oferta/preço/link conferidos; não anunciar até conferir na conta' },
  },
  {
    nome: 'Macaquinho Modelador DivaSlim', categoria: 'moda', preco: null,
    preco_original: null, comissao: null, link_checkout: '',
    condicao: '', fonte: 'logzz', origem_id: 'divaslim', ativo: false,
    dados: { origem: 'logzz afiliação solicitada',
      afiliação: 'aguardando produtor desde 2026-12-16' },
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

// Modelos padrão de resposta WhatsApp (pt-BR). Sem preço fixo nem
// promessa irreal: preço/produto/link entram por variável na hora do
// rascunho, e o rascunho ainda passa pela validação e pela aprovação.
const MODELOS_WHATSAPP_PADRAO = [
  { nome: 'WhatsApp — Saudação', canal: 'whatsapp',
    texto: 'Olá, {{primeiro_nome}}! Tudo bem? Obrigado pelo contato. ' +
      'Como posso ajudar você hoje?' },
  { nome: 'WhatsApp — Preço e condição', canal: 'whatsapp',
    texto: 'Olá, {{primeiro_nome}}! O {{produto}} está por {{preco}}. ' +
      'Esse é o valor que aparece na finalização do pedido; se quiser, ' +
      'te passo o link para você conferir com calma antes de confirmar.' },
  { nome: 'WhatsApp — Link do pedido', canal: 'whatsapp',
    texto: 'Te passo o link do {{produto}} para você ver preço, prazo e ' +
      'condições direto na página, sem compromisso: {{link}}' },
  { nome: 'WhatsApp — Entrega e pagamento na entrega', canal: 'whatsapp',
    texto: 'Funciona assim: você faz o pedido pelo link e, quando essa ' +
      'opção estiver disponível para o seu endereço, o pagamento é feito ' +
      'na entrega. Confira o valor total e as condições na finalização ' +
      'antes de confirmar, por favor.' },
  { nome: 'WhatsApp — Pós-venda', canal: 'whatsapp',
    texto: 'Olá, {{primeiro_nome}}! Passando para saber se chegou tudo ' +
      'certinho com o {{produto}} e se precisa de alguma ajuda. Se tiver ' +
      'qualquer problema, me conta por aqui que eu verifico para você.' },
  { nome: 'WhatsApp — Contenção e recuperação', canal: 'whatsapp',
    texto: 'Olá, {{primeiro_nome}}! Tivemos um problema técnico no nosso ' +
      'canal anterior e este é o nosso número oficial de atendimento. Se ' +
      'você estava falando com a gente, pode continuar por aqui. ' +
      'Desculpe o transtorno.' },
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
  const d = (c.dados && typeof c.dados === 'object') ? c.dados : {};
  const primeiro = String(c.nome || '').trim().split(/\s+/)[0] || '';
  // Produto/preço/link: sem valor conhecido, mantém a variável visível
  // para o Renato preencher — nunca inventa preço nem apaga a lacuna.
  const produto = c.produto || d.produto || '';
  const link = c.link || d.link || '';
  const condicao = c.condicao || d.condicao || '';
  let preco = c.preco != null ? c.preco : d.preco;
  if (typeof preco === 'number' && !Number.isNaN(preco)) {
    preco = 'R$ ' + preco.toFixed(2).replace('.', ',');
  }
  preco = preco == null ? '' : String(preco).trim();
  return String(textoModelo || '')
    .replace(/\{\{\s*nome\s*\}\}/gi, c.nome || '')
    .replace(/\{\{\s*primeiro_nome\s*\}\}/gi, primeiro)
    .replace(/\{\{\s*telefone\s*\}\}/gi, c.telefone || '')
    .replace(/\{\{\s*email\s*\}\}/gi, c.email || '')
    .replace(/\{\{\s*produto\s*\}\}/gi, produto || '{{produto}}')
    .replace(/\{\{\s*preco\s*\}\}/gi, preco || '{{preco}}')
    .replace(/\{\{\s*link\s*\}\}/gi, link || '{{link}}')
    .replace(/\{\{\s*condicao\s*\}\}/gi, condicao || '{{condicao}}');
}

// ---- Modelos por produto (v0.8.0) ----
// Preço/link/condição NÃO ficam escritos no modelo: entram por
// variável, preenchidos do catálogo (tabela produtos) na hora da
// prévia/rascunho. Produto sem preço/link conferido no catálogo não
// gera texto de venda: a falta aparece exata e o rascunho é barrado.
// Sem promessa irreal: nada de resultado garantido, cura, milagre.
const MODELOS_PRODUTO_GENERICOS = [
  { sufixo: 'preço e link',
    texto: 'Olá, {{primeiro_nome}}! O {{produto}} está por {{preco}}' +
      ' ({{condicao}}). Esse é o valor da finalização do pedido. ' +
      'Te passo o link para você conferir com calma, sem compromisso: {{link}}' },
  { sufixo: 'como funciona',
    texto: 'Funciona assim, {{primeiro_nome}}: você abre o link do ' +
      '{{produto}}, confere preço ({{preco}}), condição ({{condicao}}) ' +
      'e prazo para o seu endereço, e só confirma se estiver tudo ' +
      'certo para você: {{link}}' },
  { sufixo: 'dúvida de preço',
    texto: 'Entendo, {{primeiro_nome}}. O preço que consigo te passar ' +
      'é o do checkout: {{preco}} ({{condicao}}). Não consigo prometer ' +
      'desconto além do que aparece na página. Se quiser conferir: {{link}}' },
  { sufixo: 'pós-venda',
    texto: 'Olá, {{primeiro_nome}}! Passando para saber se chegou tudo ' +
      'certinho com o {{produto}} e se precisa de alguma ajuda. Se ' +
      'tiver qualquer problema, me conta por aqui que eu verifico.' },
];
// Textos próprios dos dois produtos Logzz com oferta conferida.
const MODELOS_PRODUTO_ESPECIFICOS = {
  aspirador: [
    { sufixo: 'preço e link',
      texto: 'Olá, {{primeiro_nome}}! O Aspirador de Pó Portátil está ' +
        'por {{preco}} ({{condicao}}). É um aspirador pequeno, para a ' +
        'limpeza rápida do dia a dia — cantos, teclado, carro. Te ' +
        'passo o link para conferir preço e prazo sem compromisso: {{link}}' },
    { sufixo: 'paga na entrega',
      texto: 'Funciona assim: você faz o pedido pelo link e o ' +
        'pagamento é na entrega ({{condicao}}), pelo valor de ' +
        '{{preco}}. Confira o total e o prazo para o seu endereço na ' +
        'finalização antes de confirmar: {{link}}' },
    { sufixo: 'dúvida de preço',
      texto: 'Entendo, {{primeiro_nome}}. O preço do checkout é ' +
        '{{preco}} ({{condicao}}) — é o valor que aparece na ' +
        'finalização, sem surpresa depois. Se quiser conferir: {{link}}' },
    { sufixo: 'pós-venda',
      texto: 'Olá, {{primeiro_nome}}! Chegou tudo certinho com o ' +
        'Aspirador de Pó Portátil? Se precisar de ajuda com o uso ou ' +
        'com o pedido, me conta por aqui que eu verifico para você.' },
  ],
  progressiva: [
    { sufixo: 'preço e link',
      texto: 'Olá, {{primeiro_nome}}! A Progressiva Vegetal Creme ' +
        '(1 unidade) está por {{preco}} ({{condicao}}). O resultado ' +
        'varia conforme o tipo de cabelo, então vale ler as instruções ' +
        'do rótulo antes de usar. Te passo o link para conferir com ' +
        'calma: {{link}}' },
    { sufixo: 'paga na entrega',
      texto: 'Funciona assim: você faz o pedido pelo link e o ' +
        'pagamento é na entrega ({{condicao}}), pelo valor de ' +
        '{{preco}}. Confira o total e o prazo para o seu endereço na ' +
        'finalização antes de confirmar: {{link}}' },
    { sufixo: 'dúvida de preço',
      texto: 'Entendo, {{primeiro_nome}}. O preço do checkout é ' +
        '{{preco}} ({{condicao}}) — é o valor da finalização, sem ' +
        'surpresa depois. Não consigo prometer resultado nem desconto ' +
        'além do que está na página. Se quiser conferir: {{link}}' },
    { sufixo: 'pós-venda',
      texto: 'Olá, {{primeiro_nome}}! Chegou tudo certinho com a ' +
        'Progressiva Vegetal Creme? Lembra de seguir as instruções do ' +
        'rótulo. Se tiver qualquer problema, me conta por aqui.' },
  ],
};
function chaveProdutoEspecifico(produto) {
  const nome = semAcento(produto && produto.nome);
  if (nome.includes('aspirador')) return 'aspirador';
  if (nome.includes('progressiva')) return 'progressiva';
  return null;
}
// Modelos de um produto do catálogo (genéricos ou específicos),
// com nome pronto para gravar em inbox_modelos.
function modelosDoProduto(produto) {
  const especificos = MODELOS_PRODUTO_ESPECIFICOS[
    chaveProdutoEspecifico(produto)];
  const lista = especificos || MODELOS_PRODUTO_GENERICOS;
  return lista.map((m) => ({
    nome: 'Produto — ' + (produto.nome || 'produto') + ' — ' + m.sufixo,
    canal: 'whatsapp', texto: m.texto,
    produto_id: produto.id != null ? produto.id : null,
    produto_nome: produto.nome || '', fonte: produto.fonte || '',
  }));
}
// O que falta no catálogo para falar de preço/link deste produto.
function faltasDoProduto(produto) {
  const falta = [];
  if (!produto) return ['produto não encontrado no catálogo'];
  if (produto.preco == null || Number(produto.preco) <= 0)
    falta.push('preço conferido de "' + produto.nome + '" no catálogo');
  if (!String(produto.link_checkout || '').trim())
    falta.push('link de checkout conferido de "' + produto.nome + '"');
  return falta;
}
// Preenche as variáveis do modelo com contato + produto do catálogo.
function preencherModeloProduto(textoModelo, contato, produto) {
  const c = Object.assign({}, contato || {});
  if (produto) {
    c.produto = produto.nome || '';
    c.preco = produto.preco != null ? Number(produto.preco) : null;
    c.link = produto.link_checkout || '';
    c.condicao = produto.condicao || '';
  }
  return aplicarModelo(textoModelo, c);
}

function normalizarNome(valor) {
  return semAcento(valor).replace(/\s+/g, ' ');
}

// Contato já fundido em outro (deduplicar): fica na tabela como
// histórico, fora de qualquer nova fusão/enriquecimento.
function contatoMesclado(contato) {
  const d = (contato && contato.dados) || {};
  return d.estado === 'mesclado' || d.mesclado_para_id != null ||
    d.mesclado_para != null;
}

// Agrupa contatos duplicados por telefone normalizado OU e-mail
// normalizado (transitivo: A=B pelo telefone e B=C pelo e-mail vira
// um grupo só). Função pura: não altera a entrada. O principal de
// cada grupo é o mais antigo (criado_em, depois menor id).
function agruparDuplicados(contatos) {
  const lista = (Array.isArray(contatos) ? contatos : [])
    .filter((c) => c && c.id != null && !contatoMesclado(c))
    .slice()
    .sort((a, b) => {
      const ta = Date.parse(a.criado_em || ''), tb = Date.parse(b.criado_em || '');
      if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return ta - tb;
      return Number(a.id) - Number(b.id);
    });
  const pai = lista.map((_, i) => i);
  const raiz = (i) => { while (pai[i] !== i) { pai[i] = pai[pai[i]]; i = pai[i]; } return i; };
  const unir = (a, b) => { const ra = raiz(a), rb = raiz(b); if (ra !== rb) pai[rb] = ra; };
  const primeiroPorChave = new Map();
  lista.forEach((c, i) => {
    const tel = normalizarTelefone(c.telefone);
    const email = normalizarEmail(c.email);
    for (const chave of [tel && 'telefone:' + tel, email && 'email:' + email]) {
      if (!chave) continue;
      if (primeiroPorChave.has(chave)) unir(primeiroPorChave.get(chave), i);
      else primeiroPorChave.set(chave, i);
    }
  });
  const grupos = new Map();
  lista.forEach((c, i) => {
    const r = raiz(i);
    if (!grupos.has(r)) grupos.set(r, []);
    grupos.get(r).push(c);
  });
  return [...grupos.values()]
    .filter((g) => g.length > 1)
    .map((g) => {
      const contagem = {};
      for (const c of g) {
        const tel = normalizarTelefone(c.telefone);
        const email = normalizarEmail(c.email);
        if (tel) contagem['telefone:' + tel] = (contagem['telefone:' + tel] || 0) + 1;
        if (email) contagem['email:' + email] = (contagem['email:' + email] || 0) + 1;
      }
      return { principal: g[0], duplicados: g.slice(1), contatos: g,
        chaves: Object.keys(contagem).filter((k) => contagem[k] > 1) };
    })
    .sort((a, b) => Number(a.principal.id) - Number(b.principal.id));
}

// Ids de origem de um contato (existente ou vindo do CRM Motos), em
// todas as formas conhecidas: 'motos:7', '7', dados.origem_id etc.
function idsOrigemDe(bruto, normalizado, idEhDaOrigem) {
  const b = bruto || {};
  const d = (b.dados && typeof b.dados === 'object') ? b.dados : {};
  const ids = new Set();
  const junta = (v) => {
    if (v == null || String(v).trim() === '') return;
    const s = String(v).trim();
    ids.add(s);
    ids.add(s.replace(/^motos:/i, ''));
    ids.add('motos:' + s.replace(/^motos:/i, ''));
  };
  junta(b.identificador_externo); junta(b.external_id); junta(b.origem_id);
  // b.id só é id de origem no contato vindo do CRM; no contato já
  // gravado, id é a chave do Inbox e não pode casar com id do Motos.
  if (idEhDaOrigem) junta(b.id);
  junta(d.origem_id); junta(d.motos_id); junta(d.id);
  if (normalizado) junta(normalizado.identificador_externo);
  return ids;
}

// Planeja o enriquecimento vindo do CRM Motos: casa por id de origem
// ou nome normalizado (único; ambíguo não casa) e só preenche
// telefone/e-mail VAZIOS — nunca sobrescreve dado existente, nem usa
// telefone/e-mail que já pertence a outro contato (índice único).
// Função pura: devolve as atualizações para a rota gravar.
function planejarEnriquecimento(existentes, recebidos) {
  const trabalho = (Array.isArray(existentes) ? existentes : [])
    .filter((c) => c && c.id != null && !contatoMesclado(c))
    .map((c) => Object.assign({}, c));
  const donoTelefone = new Map(), donoEmail = new Map();
  for (const c of trabalho) {
    const tel = normalizarTelefone(c.telefone);
    const email = normalizarEmail(c.email);
    if (tel && !donoTelefone.has(tel)) donoTelefone.set(tel, c.id);
    if (email && !donoEmail.has(email)) donoEmail.set(email, c.id);
  }
  const atualizacoes = [];
  const atualizadosIds = new Set();
  let semCasamento = 0;
  const semCasamentoDetalhes = [];
  for (const bruto of (Array.isArray(recebidos) ? recebidos : [])) {
    const novo = normalizarContatoBruto(bruto, 'motos');
    const ids = idsOrigemDe(bruto, novo, true);
    let alvo = null;
    const porId = trabalho.filter((c) => {
      const dele = idsOrigemDe(c, null, false);
      return [...ids].some((id) => dele.has(id));
    });
    if (porId.length === 1) alvo = porId[0];
    else if (!porId.length && normalizarNome(novo.nome)) {
      const porNome = trabalho.filter((c) =>
        normalizarNome(c.nome) === normalizarNome(novo.nome));
      if (porNome.length === 1) alvo = porNome[0];
    }
    if (!alvo) {
      semCasamento++;
      semCasamentoDetalhes.push({ nome: novo.nome || '',
        identificador_externo: novo.identificador_externo || '' });
      continue;
    }
    const mudanca = { id: alvo.id, nome: alvo.nome || '',
      telefone: alvo.telefone || '', email: alvo.email || '', campos: [] };
    if (!String(alvo.telefone || '').trim() && novo.telefone &&
        (!donoTelefone.has(novo.telefone) ||
          donoTelefone.get(novo.telefone) === alvo.id)) {
      mudanca.telefone = novo.telefone;
      mudanca.campos.push('telefone');
    }
    if (!String(alvo.email || '').trim() && novo.email &&
        (!donoEmail.has(novo.email) || donoEmail.get(novo.email) === alvo.id)) {
      mudanca.email = novo.email;
      mudanca.campos.push('email');
    }
    if (!mudanca.campos.length) continue; // casou, mas nada a preencher
    alvo.telefone = mudanca.telefone;
    alvo.email = mudanca.email;
    if (mudanca.telefone) donoTelefone.set(normalizarTelefone(mudanca.telefone), alvo.id);
    if (mudanca.email) donoEmail.set(normalizarEmail(mudanca.email), alvo.id);
    atualizacoes.push(mudanca);
    atualizadosIds.add(alvo.id);
  }
  return { atualizacoes, atualizados: atualizadosIds.size,
    sem_casamento: semCasamento, sem_casamento_detalhes: semCasamentoDetalhes };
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

      // Deduplicar contatos: funde duplicados (telefone/e-mail
      // normalizados) no mais antigo. Move conversas e etiquetas,
      // preenche campos vazios do principal e marca o duplicado como
      // mesclado em dados, sem apagar linha. Idempotente: mesclado
      // sai dos grupos, então rodar de novo não funde nada. Nada envia.
      if (caminho === '/api/inbox/deduplicar' && req.method === 'POST') {
        const contatos = await sql(env,
          'select * from inbox_contatos order by id', []);
        const grupos = agruparDuplicados(contatos);
        let mesclados = 0;
        const detalhes = [];
        for (const grupo of grupos) {
          const principal = Object.assign({}, grupo.principal,
            { dados: Object.assign({}, grupo.principal.dados || {}) });
          for (const duplicado of grupo.duplicados) {
            const conversasMovidas = await sql(env,
              `update inbox_conversas set contato_id = $2, atualizado_em = now()
               where contato_id = $1 returning id`,
              [duplicado.id, principal.id]);
            await sql(env,
              `update inbox_mensagens set contato_id = $2, atualizado_em = now()
               where contato_id = $1 returning id`,
              [duplicado.id, principal.id]);
            // Etiquetas do contato duplicado passam ao principal
            // (as das conversas já acompanham as conversas movidas).
            await sql(env,
              `insert into inbox_contato_etiquetas (contato_id, etiqueta_id)
               select $2, etiqueta_id from inbox_contato_etiquetas
               where contato_id = $1 on conflict do nothing
               returning etiqueta_id`,
              [duplicado.id, principal.id]);
            await sql(env,
              `delete from inbox_contato_etiquetas
               where contato_id = $1 returning etiqueta_id`,
              [duplicado.id]);
            const preenchidos = [];
            if (!String(principal.nome || '').trim() && duplicado.nome) {
              principal.nome = duplicado.nome; preenchidos.push('nome');
            }
            if (!String(principal.telefone || '').trim() &&
                normalizarTelefone(duplicado.telefone)) {
              principal.telefone = normalizarTelefone(duplicado.telefone);
              preenchidos.push('telefone');
            }
            if (!String(principal.email || '').trim() &&
                normalizarEmail(duplicado.email)) {
              principal.email = normalizarEmail(duplicado.email);
              preenchidos.push('email');
            }
            if (!principal.identificador_externo &&
                duplicado.identificador_externo &&
                principal.canal === duplicado.canal) {
              principal.identificador_externo = duplicado.identificador_externo;
              preenchidos.push('identificador_externo');
            }
            for (const [chave, valor] of Object.entries(duplicado.dados || {})) {
              if (!(chave in principal.dados) &&
                  !['estado', 'mesclado_para_id', 'mesclado_para',
                    'mesclado_em'].includes(chave)) {
                principal.dados[chave] = valor;
              }
            }
            // Marca o duplicado ANTES de gravar o principal: limpar
            // telefone/e-mail/identificador dele libera os índices
            // únicos para o principal receber os valores fundidos.
            // Os originais ficam guardados em dados (nada se perde).
            await sql(env,
              `update inbox_contatos set telefone = '', email = '',
                 identificador_externo = null, dados = $2::jsonb,
                 atualizado_em = now() where id = $1 returning *`,
              [duplicado.id, JSON.stringify(Object.assign({},
                duplicado.dados || {}, {
                  estado: 'mesclado',
                  mesclado_para_id: principal.id,
                  mesclado_em: new Date().toISOString(),
                  telefone_original: duplicado.telefone || '',
                  email_original: duplicado.email || '',
                  identificador_original: duplicado.identificador_externo || null,
                }))]);
            await sql(env,
              `update inbox_contatos set nome = $2, telefone = $3,
                 email = $4, identificador_externo = $5, dados = $6::jsonb,
                 atualizado_em = now() where id = $1 returning *`,
              [principal.id, principal.nome || '', principal.telefone || '',
               principal.email || '', principal.identificador_externo || null,
               JSON.stringify(principal.dados)]);
            mesclados++;
            detalhes.push({ principal_id: principal.id,
              duplicado_id: duplicado.id, chaves: grupo.chaves,
              conversas_movidas: conversasMovidas.length,
              campos_preenchidos: preenchidos });
          }
        }
        return json(200, { ok: true, grupos: grupos.length, mesclados,
          detalhes, enviados: 0,
          aviso: 'Duplicados fundidos no contato mais antigo e marcados ' +
            'como mesclados (linha mantida). Nada foi apagado nem enviado.' });
      }

      // Enriquecer com contatos do CRM Motos: preenche telefone/e-mail
      // vazios casando por id de origem ou nome normalizado. Nunca
      // sobrescreve dado existente e não cria contato novo. Nada envia.
      if (caminho === '/api/inbox/enriquecer' && req.method === 'POST') {
        if (!Array.isArray(corpo.contatos)) {
          throw erro(400, 'Envie contatos[] com os contatos do CRM Motos');
        }
        if (corpo.contatos.length > LIMITE_IMPORTACAO) {
          throw erro(413, 'Enriquecimento com ' + corpo.contatos.length +
            ' contatos passa do limite de ' + LIMITE_IMPORTACAO +
            ' por vez (anti-massa). Divida em partes menores.');
        }
        const existentes = await sql(env,
          'select * from inbox_contatos order by id', []);
        const plano = planejarEnriquecimento(existentes, corpo.contatos);
        for (const mudanca of plano.atualizacoes) {
          await sql(env,
            `update inbox_contatos set telefone = $2, email = $3,
               atualizado_em = now() where id = $1 returning *`,
            [mudanca.id, mudanca.telefone || '', mudanca.email || '']);
        }
        return json(200, { ok: true, atualizados: plano.atualizados,
          sem_casamento: plano.sem_casamento,
          sem_casamento_detalhes: plano.sem_casamento_detalhes,
          atualizacoes: plano.atualizacoes, enviados: 0,
          aviso: 'Só telefone/e-mail vazios foram preenchidos; nenhum ' +
            'dado existente foi sobrescrito e nada foi enviado.' });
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
        // Produto do catálogo: preço/link/condição conferidos entram
        // por variável; sem preço/link no catálogo, rascunho de venda
        // é barrado com a falta exata (nunca inventa).
        let produto = null;
        const produtoId = corpo.produto_id ||
          (modelo && modelo.dados && modelo.dados.produto_id);
        if (produtoId) {
          const prodRows = await sql(env,
            'select * from produtos where id = $1',
            [parseInt(produtoId, 10)]);
          if (!prodRows.length)
            throw erro(404, 'Produto não encontrado no catálogo: ' + produtoId);
          produto = prodRows[0];
        }
        const texto = String(corpo.texto || '').trim() ||
          (modelo ? preencherModeloProduto(modelo.texto, contato, produto) : '');
        const precoCheckout = produto && produto.preco != null
          ? Number(produto.preco)
          : (corpo.preco_checkout != null ? corpo.preco_checkout
            : ((conversa.dados || {}).preco_checkout != null
                ? conversa.dados.preco_checkout : null));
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
        const variavelAberta = texto.match(/\{\{\s*[\wÀ-ÿ]+\s*\}\}/);
        if (variavelAberta) {
          problemas.push('Variável ' + variavelAberta[0] + ' sem preencher: ' +
            'complete produto/preço/link antes de gravar o rascunho.');
        }
        if (problemas.length) {
          throw erro(422, 'Contenção barrou o rascunho: ' + problemas.join(' '));
        }
        const mensagem = await inserirMensagem(env, {
          conversa_id: conversaId, contato_id: conversa.contato_id,
          canal: conversa.canal, external_id: null, direcao: 'saida',
          estado: 'rascunho', autor: 'renato', texto, tipo: 'text',
          modelo_id: modelo ? modelo.id : null,
          dados: { preco_checkout: precoCheckout, origem: 'inbox',
            produto_id: produto ? produto.id : null,
            produto_nome: produto ? produto.nome : null } });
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

      // Modelos por produto do catálogo (v0.8.0): gerados na hora,
      // com prévia preenchida pelo preço/link/condição conferidos.
      // Produto sem preço/link: falta exata, sem texto de venda.
      const mModelosProduto = caminho.match(
        /^\/api\/inbox\/modelos\/produto\/(\d+)$/);
      if (mModelosProduto && req.method === 'GET') {
        const prodRows = await sql(env,
          'select * from produtos where id = $1',
          [parseInt(mModelosProduto[1], 10)]);
        if (!prodRows.length)
          throw erro(404, 'Produto não encontrado no catálogo: ' +
            mModelosProduto[1]);
        const produto = prodRows[0];
        const falta = faltasDoProduto(produto);
        return json(200, { ok: true,
          produto: { id: produto.id, nome: produto.nome,
            fonte: produto.fonte, preco: produto.preco,
            link_checkout: produto.link_checkout || '',
            condicao: produto.condicao || '', ativo: produto.ativo,
            checkout_conferido_em: (produto.dados &&
              produto.dados.checkout_conferido_em) || null },
          falta,
          modelos: modelosDoProduto(produto).map((m) => Object.assign(
            {}, m, { previa: preencherModeloProduto(m.texto, {}, produto) })),
          aviso: falta.length
            ? 'Falta no catálogo: ' + falta.join('; ') +
              '. Sem isso, modelo de preço/link não vira rascunho.'
            : 'Prévia com preço/link do catálogo. Modelo não envia ' +
              'nada: vira rascunho de uma conversa e espera aprovação. ' +
              'Sem envio em massa.' });
      }

      // Prévia preenchida de um modelo (não grava, não envia).
      if (caminho === '/api/inbox/modelos/preview' && req.method === 'POST') {
        let textoModelo = String(corpo.texto || '').trim();
        if (corpo.modelo_id) {
          const modRows = await sql(env,
            'select * from inbox_modelos where id = $1',
            [parseInt(corpo.modelo_id, 10)]);
          if (!modRows.length)
            throw erro(404, 'Modelo não encontrado: ' + corpo.modelo_id);
          textoModelo = textoModelo || modRows[0].texto;
          if (!corpo.produto_id && modRows[0].dados &&
              modRows[0].dados.produto_id)
            corpo.produto_id = modRows[0].dados.produto_id;
        }
        if (!textoModelo) throw erro(400, 'Informe modelo_id ou texto');
        let produto = null;
        if (corpo.produto_id) {
          const prodRows = await sql(env,
            'select * from produtos where id = $1',
            [parseInt(corpo.produto_id, 10)]);
          if (!prodRows.length)
            throw erro(404, 'Produto não encontrado no catálogo: ' +
              corpo.produto_id);
          produto = prodRows[0];
        }
        let contato = {};
        if (corpo.conversa_id) {
          const convRows = await sql(env,
            'select * from inbox_conversas where id = $1',
            [parseInt(corpo.conversa_id, 10)]);
          if (convRows.length) {
            const ctRows = await sql(env,
              'select * from inbox_contatos where id = $1',
              [convRows[0].contato_id]);
            contato = ctRows[0] || {};
          }
        }
        const previa = preencherModeloProduto(textoModelo, contato, produto);
        const problemas = validarRascunho(previa, {
          preco_checkout: produto && produto.preco != null
            ? Number(produto.preco) : null });
        const aberta = previa.match(/\{\{\s*[\wÀ-ÿ]+\s*\}\}/);
        if (aberta) problemas.push('Variável ' + aberta[0] +
          ' sem preencher: escolha o produto do catálogo ou complete ' +
          'o texto antes de salvar o rascunho.');
        return json(200, { ok: true, previa, problemas,
          falta: produto ? faltasDoProduto(produto) : [],
          enviado: false,
          aviso: 'Prévia apenas: nada gravado, nada enviado.' });
      }

      // Semeia os modelos dos produtos Logzz conferidos (Aspirador e
      // Progressiva) a partir do catálogo — idempotente por nome+canal,
      // sem sobrescrever edição. Sem o produto no catálogo, diz a falta.
      if (caminho === '/api/inbox/modelos/produto-padrao' &&
          req.method === 'POST') {
        const produtos = await sql(env,
          `select * from produtos where fonte = 'logzz' and ativo
            order by nome`, []);
        const alvos = produtos.filter((p) =>
          chaveProdutoEspecifico(p) && !faltasDoProduto(p).length);
        let criados = 0, total = 0;
        const nomes = [];
        for (const produto of alvos) {
          for (const modelo of modelosDoProduto(produto)) {
            total++;
            const problemas = validarRascunho(modelo.texto, {});
            if (problemas.length) throw erro(422,
              'Modelo de produto barrado pela contenção ("' +
              modelo.nome + '"): ' + problemas.join(' '));
            const rows = await sql(env,
              `insert into inbox_modelos (nome, canal, texto, ativo, dados)
               values ($1,$2,$3,$4,$5::jsonb)
               on conflict (nome, canal) do nothing returning *`,
              [modelo.nome, modelo.canal, modelo.texto, true,
               JSON.stringify({ produto_id: modelo.produto_id,
                 produto_nome: modelo.produto_nome,
                 fonte: modelo.fonte })]);
            if (rows.length) criados++;
            nomes.push(modelo.nome);
          }
        }
        return json(200, { ok: true, criados,
          existentes: total - criados, total,
          produtos: alvos.map((p) => p.nome), modelos: nomes,
          enviados: 0,
          aviso: alvos.length
            ? 'Modelos por produto semeados do catálogo. Modelo não ' +
              'envia nada: só preenche rascunho para aprovação, um ' +
              'contato por vez (sem massa).'
            : 'Nenhum produto Logzz com preço/link conferidos no ' +
              'catálogo: sincronize o catálogo antes de semear.' });
      }

      // Semeia os modelos padrão de WhatsApp (idempotente: nome+canal
      // únicos, conflito não duplica nem sobrescreve edição do Renato).
      // Aparecem no GET /api/inbox/modelos?canal=whatsapp. Nada envia.
      if (caminho === '/api/inbox/modelos/padrao-whatsapp' && req.method === 'POST') {
        let criados = 0;
        for (const modelo of MODELOS_WHATSAPP_PADRAO) {
          const problemas = validarRascunho(modelo.texto, {});
          if (problemas.length) {
            throw erro(422, 'Modelo padrão barrado pela contenção ("' +
              modelo.nome + '"): ' + problemas.join(' '));
          }
          const rows = await sql(env,
            `insert into inbox_modelos (nome, canal, texto, ativo)
             values ($1,$2,$3,$4)
             on conflict (nome, canal) do nothing returning *`,
            [modelo.nome, modelo.canal, modelo.texto, true]);
          if (rows.length) criados++;
        }
        return json(200, { ok: true, criados,
          existentes: MODELOS_WHATSAPP_PADRAO.length - criados,
          total: MODELOS_WHATSAPP_PADRAO.length,
          modelos: MODELOS_WHATSAPP_PADRAO.map((m) => m.nome), enviados: 0,
          aviso: 'Modelos padrão de WhatsApp semeados. Modelo não envia ' +
            'nada: só preenche rascunho para aprovação.' });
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
const __calendario = (() => {
// Calendário, fila e métricas das publicações do Dinka02 — módulo novo,
// sem dependências: mesmo código no Node local e no Cloudflare Worker
// (gerar-worker embute). Padrão api/inbox.cjs: factory criarCalendario({sql}),
// tratar(req,env) -> Response|null, sql(env,texto,params).
//
// Travas (regras do Renato, iguais às do orquestrador):
// - NADA é postado nem agendado por este módulo. Calendário e fila são
//   só leitura do que já existe em publicacoes/publicacao_canais/canais;
//   métrica é registro MANUAL do que ele viu no canal (visualizações,
//   cliques, respostas, pedidos, receita) — nenhum número é inventado
//   nem buscado em rede social.
// - Tudo Admin (x-admin-token ou Bearer, env.ADMIN_TOKEN), como o Inbox.
// - Só reivindica as 4 rotas dele; qualquer outra /api/publicacoes/*
//   devolve null e segue para o dinka02.cjs (aprovar, montar-fila...).
//   ATENÇÃO na ligação: tentar calendario.tratar ANTES de dinka02.tratar,
//   porque o dinka02 reivindica /api/publicacoes* e responde 404 no resto.
// - Dia do calendário é o dia em America/Sao_Paulo (data de referência =
//   agendada_para, ou criado_em quando não há agendamento).
// Requer db/calendario.sql aplicado (tabela publicacao_metricas).
'use strict';

const FUSO = 'America/Sao_Paulo';
const DIAS_PADRAO = 7;
const DIAS_MAX = 31;
const LIMITE_FILA = 500;

// ---------- lógica pura (testável sem banco) ----------

// 'YYYY-MM-DD' válido de verdade (rejeita 2026-02-30 etc.) ou null.
function dataValida(texto) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(texto || '').trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 &&
    d.getUTCDate() === +m[3] ? m[0] : null;
}

function somarDias(dataIso, dias) {
  const [a, m, d] = dataIso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

// Dia (YYYY-MM-DD em America/Sao_Paulo) de um timestamptz/Date/ISO.
// Sem fuso no texto ('2026-12-28 10:00'), vale a data escrita.
function diaLocal(valor) {
  if (!valor) return null;
  if (typeof valor === 'string') {
    const s = valor.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return dataValida(s);
    if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) return dataValida(s.slice(0, 10));
  }
  const d = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(d.getTime())) return null;
  // en-CA formata como YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
}

function referenciaDe(pub) {
  return pub.agendada_para || pub.criado_em || null;
}

// Grade de `dias` dias a partir de `inicio` (YYYY-MM-DD), agrupando as
// publicações pelo dia da data de referência. Fora da janela fica fora
// (contado em fora_da_janela); dia sem publicação aparece vazio.
function agruparSemana(publicacoes, inicio, dias) {
  const ini = dataValida(inicio);
  if (!ini) {
    throw Object.assign(
      new Error('inicio inválido: use YYYY-MM-DD (ex.: 2026-12-28)'),
      { status: 400 });
  }
  let n = parseInt(dias, 10);
  if (Number.isNaN(n)) n = DIAS_PADRAO;
  n = Math.min(DIAS_MAX, Math.max(1, n));

  const grade = [];
  const porDia = {};
  for (let i = 0; i < n; i++) {
    const data = somarDias(ini, i);
    const [a, m, d] = data.split('-').map(Number);
    const dia = {
      data,
      dia_semana: new Date(Date.UTC(a, m - 1, d)).getUTCDay(), // 0=domingo
      publicacoes: [],
    };
    grade.push(dia);
    porDia[data] = dia;
  }

  let total = 0, fora = 0;
  for (const pub of publicacoes || []) {
    const ref = referenciaDe(pub);
    const dia = diaLocal(ref);
    if (!dia || !porDia[dia]) { fora++; continue; }
    porDia[dia].publicacoes.push(Object.assign({}, pub, {
      data_referencia: ref instanceof Date ? ref.toISOString() : ref,
      agendada: Boolean(pub.agendada_para),
      canais: Array.isArray(pub.canais) ? pub.canais : [],
    }));
    total++;
  }
  for (const dia of grade) {
    dia.publicacoes.sort((x, y) =>
      String(x.data_referencia).localeCompare(String(y.data_referencia)) ||
      (Number(x.id) || 0) - (Number(y.id) || 0));
    dia.total = dia.publicacoes.length;
  }
  return {
    inicio: ini,
    fim: somarDias(ini, n - 1),          // último dia da grade (inclusivo)
    fim_exclusivo: somarDias(ini, n),
    dias: n,
    grade,
    total,
    fora_da_janela: fora,
  };
}

// Fila de publicacao_canais agrupada por canal, itens na ordem do
// agendamento (sem data por último), com contagem por estado.
function agruparFila(linhas) {
  const porCanal = new Map();
  for (const l of linhas || []) {
    const canalId = l.canal_id != null ? Number(l.canal_id) : null;
    if (!porCanal.has(canalId)) {
      porCanal.set(canalId, {
        canal_id: canalId,
        canal_nome: l.canal_nome || '',
        canal_tipo: l.canal_tipo || '',
        canal_estado: l.canal_estado || '',
        canal_papel: l.canal_papel || 'principal',
        total: 0,
        por_estado: {},
        itens: [],
      });
    }
    const grupo = porCanal.get(canalId);
    const item = Object.assign({}, l, {
      agendada_para: l.agendada_para || l.publicacao_agendada_para || null,
    });
    grupo.itens.push(item);
    grupo.total++;
    const estado = item.estado || 'preparada_sem_postar';
    grupo.por_estado[estado] = (grupo.por_estado[estado] || 0) + 1;
  }
  const grupos = [...porCanal.values()];
  for (const g of grupos) {
    g.itens.sort((x, y) => {
      const a = x.agendada_para ? String(x.agendada_para) : null;
      const b = y.agendada_para ? String(y.agendada_para) : null;
      if (a && b) return a.localeCompare(b) || (Number(x.id) || 0) - (Number(y.id) || 0);
      if (a) return -1;
      if (b) return 1;
      return (Number(x.id) || 0) - (Number(y.id) || 0);
    });
  }
  grupos.sort((x, y) => (x.canal_id || 0) - (y.canal_id || 0));
  return grupos;
}

const CAMPOS_METRICA = ['visualizacoes', 'cliques', 'respostas', 'pedidos'];

function numero(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
function arredondar(v, casas) {
  const f = 10 ** casas;
  return Math.round(v * f) / f;
}

function somarMetricas(linhas) {
  const t = { registros: (linhas || []).length };
  for (const campo of CAMPOS_METRICA) {
    t[campo] = (linhas || []).reduce((s, l) => s + numero(l[campo]), 0);
  }
  t.receita = arredondar(
    (linhas || []).reduce((s, l) => s + numero(l.receita), 0), 2);
  // Conversão cliques -> pedidos. Sem cliques não há conversão: null,
  // nunca 0 inventado.
  t.conversao_cliques_pedidos = t.cliques > 0
    ? arredondar(t.pedidos / t.cliques, 4) : null;
  t.conversao_percentual = t.cliques > 0
    ? arredondar((t.pedidos / t.cliques) * 100, 2) : null;
  t.taxa_clique = t.visualizacoes > 0
    ? arredondar(t.cliques / t.visualizacoes, 4) : null;
  t.receita_por_pedido = t.pedidos > 0
    ? arredondar(t.receita / t.pedidos, 2) : null;
  return t;
}

// Totais das métricas manuais + quebra por canal (canal_id null =
// registro sem canal especificado).
function resumirMetricas(linhas) {
  const lista = linhas || [];
  const porCanalMap = new Map();
  for (const l of lista) {
    const canalId = l.canal_id != null ? Number(l.canal_id) : null;
    if (!porCanalMap.has(canalId)) {
      porCanalMap.set(canalId, {
        canal_id: canalId, canal_nome: l.canal_nome || '', linhas: [],
      });
    }
    porCanalMap.get(canalId).linhas.push(l);
  }
  const por_canal = [...porCanalMap.values()]
    .sort((x, y) => (x.canal_id == null ? Infinity : x.canal_id) -
                    (y.canal_id == null ? Infinity : y.canal_id))
    .map((g) => Object.assign(
      { canal_id: g.canal_id, canal_nome: g.canal_nome },
      somarMetricas(g.linhas)));
  return { totais: somarMetricas(lista), por_canal };
}

// Valida/normaliza o corpo do POST de métrica. Lança erro 400 com o
// motivo em português; nada é gravado se algo estiver errado.
function normalizarMetrica(corpo) {
  const b = corpo || {};
  const metrica = { observacao: String(b.observacao || '').trim().slice(0, 1000) };
  for (const campo of CAMPOS_METRICA) {
    if (b[campo] == null || b[campo] === '') { metrica[campo] = 0; continue; }
    const n = Number(b[campo]);
    if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
      throw Object.assign(new Error(
        campo + ' tem de ser um número inteiro maior ou igual a zero'),
        { status: 400 });
    }
    metrica[campo] = n;
  }
  if (b.receita == null || b.receita === '') metrica.receita = 0;
  else {
    const r = Number(String(b.receita).replace(',', '.'));
    if (!Number.isFinite(r) || r < 0) {
      throw Object.assign(new Error(
        'receita tem de ser um valor maior ou igual a zero (ex.: 139.99)'),
        { status: 400 });
    }
    metrica.receita = arredondar(r, 2);
  }
  metrica.canal_id = null;
  if (b.canal_id != null && b.canal_id !== '') {
    const c = parseInt(b.canal_id, 10);
    if (Number.isNaN(c) || c <= 0) {
      throw Object.assign(new Error('canal_id inválido'), { status: 400 });
    }
    metrica.canal_id = c;
  }
  metrica.registrado_em = null;
  if (b.registrado_em) {
    const d = new Date(b.registrado_em);
    if (Number.isNaN(d.getTime())) {
      throw Object.assign(new Error(
        'registrado_em inválido: use data/hora ISO (ex.: 2026-12-28T12:00:00-03:00)'),
        { status: 400 });
    }
    metrica.registrado_em = d.toISOString();
  }
  const temNumero = CAMPOS_METRICA.some((c) => metrica[c] > 0) ||
    metrica.receita > 0;
  if (!temNumero && !metrica.observacao) {
    throw Object.assign(new Error(
      'Informe ao menos um número (visualizacoes, cliques, respostas, ' +
      'pedidos ou receita) ou uma observacao'), { status: 400 });
  }
  return metrica;
}

// ---------- módulo com rotas /api/publicacoes/{calendario,fila,:id/metricas} ----------

function criarCalendario(deps) {
  const sql = deps && (deps.sql || deps.sqlNeon);
  if (!sql) throw new Error('criarCalendario precisa de { sql } (sql(env, query, params))');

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
    if (!env.ADMIN_TOKEN) throw erro(503, 'ADMIN_TOKEN não configurado no servidor; calendário desligado');
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cab || cab !== env.ADMIN_TOKEN) throw erro(401, 'Token Admin ausente ou inválido');
  }

  async function publicacaoOu404(env, id) {
    const rows = await sql(env,
      'select id, titulo, estado, agendada_para, criado_em from publicacoes where id = $1',
      [id]);
    if (!rows.length) throw erro(404, 'Publicação não encontrada: ' + id);
    return rows[0];
  }

  async function tratar(req, env) {
    const url = new URL(req.url);
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    const mMetricas = caminho.match(/^\/api\/publicacoes\/(\d+)\/metricas$/);
    const ehCalendario = caminho === '/api/publicacoes/calendario';
    const ehFila = caminho === '/api/publicacoes/fila';
    if (!ehCalendario && !ehFila && !mMetricas) return null; // segue p/ dinka02
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      exigirAdmin(req, env);
      const q = url.searchParams;

      // Grade semanal: publicações por dia (agendada_para ou criado_em),
      // com estado e os canais de cada uma. Só leitura.
      if (ehCalendario) {
        if (req.method !== 'GET') throw erro(405, 'Calendário é só leitura (GET)');
        const inicio = q.get('inicio') || diaLocal(new Date());
        if (!dataValida(inicio)) {
          throw erro(400, 'inicio inválido: use YYYY-MM-DD (ex.: 2026-12-28)');
        }
        const dias = inteiro(q.get('dias'), DIAS_PADRAO, 1, DIAS_MAX);
        const rows = await sql(env,
          `select p.*,
             coalesce((select jsonb_agg(jsonb_build_object(
                         'canal_id', pc.canal_id, 'canal_nome', c.nome,
                         'canal_tipo', c.tipo, 'estado', pc.estado,
                         'agendada_para', pc.agendada_para,
                         'publicada_em', pc.publicada_em,
                         'url_publicada', pc.url_publicada)
                       order by c.id)
                       from publicacao_canais pc
                       join canais c on c.id = pc.canal_id
                       where pc.publicacao_id = p.id), '[]'::jsonb) as canais
           from publicacoes p
           where coalesce(p.agendada_para, p.criado_em) >=
                   ($1::date::timestamp at time zone 'America/Sao_Paulo')
             and coalesce(p.agendada_para, p.criado_em) <
                   (($1::date + $2::int)::timestamp at time zone 'America/Sao_Paulo')
           order by coalesce(p.agendada_para, p.criado_em), p.id`,
          [inicio, dias]);
        return json(200, Object.assign({ ok: true },
          agruparSemana(rows, inicio, dias),
          { aviso: 'Só leitura: calendário não posta nem agenda nada.' }));
      }

      // Fila por canal: estado e agendamento de cada pacote preparado.
      if (ehFila) {
        if (req.method !== 'GET') throw erro(405, 'Fila é só leitura (GET)');
        const condicoes = [], params = [];
        let canalId = null;
        if (q.get('canal_id')) {
          canalId = parseInt(q.get('canal_id'), 10);
          if (Number.isNaN(canalId) || canalId <= 0) {
            throw erro(400, 'canal_id inválido');
          }
          params.push(canalId);
          condicoes.push('pc.canal_id = $' + params.length);
        }
        const estado = (q.get('estado') || '').trim();
        if (estado) {
          params.push(estado);
          condicoes.push('pc.estado = $' + params.length);
        }
        params.push(inteiro(q.get('limite'), LIMITE_FILA, 1, LIMITE_FILA));
        const rows = await sql(env,
          `select pc.*, c.nome as canal_nome, c.tipo as canal_tipo,
                  c.estado as canal_estado, c.papel as canal_papel,
                  p.titulo as publicacao_titulo,
                  p.estado as publicacao_estado,
                  p.agendada_para as publicacao_agendada_para
           from publicacao_canais pc
           join canais c on c.id = pc.canal_id
           join publicacoes p on p.id = pc.publicacao_id
           ${condicoes.length ? 'where ' + condicoes.join(' and ') : ''}
           order by c.id,
                    coalesce(pc.agendada_para, p.agendada_para) nulls last,
                    pc.id
           limit $${params.length}`, params);
        const porCanal = agruparFila(rows);
        return json(200, {
          ok: true,
          total: rows.length,
          filtros: { canal_id: canalId, estado: estado || null },
          por_canal: porCanal,
          aviso: 'Só leitura: fila mostra os pacotes por canal; nada é postado aqui.',
        });
      }

      // Métricas manuais de uma publicação: registrar e listar/totalizar.
      const id = parseInt(mMetricas[1], 10);
      if (req.method === 'POST') {
        const corpo = await req.json().catch(() => ({}));
        const metrica = normalizarMetrica(corpo);
        const publicacao = await publicacaoOu404(env, id);
        if (metrica.canal_id) {
          const canais = await sql(env,
            'select id, nome, tipo, estado from canais where id = $1',
            [metrica.canal_id]);
          if (!canais.length) {
            throw erro(404, 'Canal não encontrado: ' + metrica.canal_id);
          }
        }
        const rows = await sql(env,
          `insert into publicacao_metricas
             (publicacao_id, canal_id, visualizacoes, cliques, respostas,
              pedidos, receita, observacao, origem, registrado_em)
           values ($1,$2,$3,$4,$5,$6,$7,$8,'manual',
                   coalesce($9::timestamptz, now()))
           returning *`,
          [id, metrica.canal_id, metrica.visualizacoes, metrica.cliques,
           metrica.respostas, metrica.pedidos, metrica.receita,
           metrica.observacao, metrica.registrado_em]);
        return json(201, {
          ok: true,
          publicacao: { id: publicacao.id, titulo: publicacao.titulo,
            estado: publicacao.estado },
          metrica: rows[0] || Object.assign({ publicacao_id: id }, metrica),
          aviso: 'Métrica manual registrada. Nada foi postado nem buscado em rede social.',
        });
      }
      if (req.method === 'GET') {
        const publicacao = await publicacaoOu404(env, id);
        const condicoes = ['m.publicacao_id = $1'], params = [id];
        let canalId = null;
        if (q.get('canal_id')) {
          canalId = parseInt(q.get('canal_id'), 10);
          if (Number.isNaN(canalId) || canalId <= 0) {
            throw erro(400, 'canal_id inválido');
          }
          params.push(canalId);
          condicoes.push('m.canal_id = $' + params.length);
        }
        const rows = await sql(env,
          `select m.*, c.nome as canal_nome, c.tipo as canal_tipo
           from publicacao_metricas m
           left join canais c on c.id = m.canal_id
           where ${condicoes.join(' and ')}
           order by m.registrado_em desc, m.id desc`, params);
        const resumo = resumirMetricas(rows);
        return json(200, {
          ok: true,
          publicacao: { id: publicacao.id, titulo: publicacao.titulo,
            estado: publicacao.estado },
          filtros: { canal_id: canalId },
          metricas: rows,
          totais: resumo.totais,
          por_canal: resumo.por_canal,
          aviso: 'Totais somam só os registros manuais listados.',
        });
      }
      throw erro(405, 'Método não aceito em métricas: use GET ou POST');
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }

  return { tratar };
}


return { criarCalendario };
})();
const __erp = (() => {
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
//        motos03 (order_headers/purchase_orders/clientes), OU sem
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
const URL_MOTOS03 = 'https://motos03.linkportal.workers.dev';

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

// order_headers da motos03 -> linha de `pedidos` (fonte motos03).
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
      origem: 'motos03 order_headers',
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

// purchase_orders da motos03 -> linha de `compras` (fonte motos03).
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
      origem: 'motos03 purchase_orders',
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
       JSON.stringify({ origem: 'motos03 clientes', cliente_origem_id: origemId })]);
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
      throw erro(502, 'motos03 respondeu ' + (r ? r.status : 'sem resposta') +
        ' em ' + url + ' (confira MOTOS_ADMIN_TOKEN e a rota ' + tabela + ')');
    }
    let dados;
    try { dados = typeof r.text === 'function' ? JSON.parse(await r.text()) : await r.json(); }
    catch { throw erro(502, 'motos03 devolveu conteúdo não-JSON em ' + url); }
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
      faltando.push('env.MOTOS_ADMIN_TOKEN (secret do Worker com o token Admin da motos03)');
    }
    if (!env.API_MOTOS03 || typeof env.API_MOTOS03.fetch !== 'function') {
      faltando.push('env.API_MOTOS03 (service binding para a motos03)');
    }
    if (faltando.length) {
      throw erro(422, 'Sem corpo com { pedidos, compras, contatos }, a sincronização ' +
        'busca direto na motos03, mas falta: ' + faltando.join(' e ') +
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


return { criarErp };
})();
const __gestao = (() => {
// Dinka02 — Gestão absorvida do Dinka01 (antes Nexo), 27/12/2026:
// Financeiro (transações, saldo, contas, CSV na tela), Importações
// (carga/alfândega/custo total), Assistente IA (respostas calculadas
// sobre os dados reais, sem inventar número), Auditoria (registro das
// ações de gestão). Backup completo é o módulo do framework
// (api/backup.cjs, padrão Motos03) — rotas /api/dinka02/backup/*.
// Rotas TODAS só Admin. Mesmo código no Node local e no Worker.
'use strict';

const SQL_GESTAO = `
create table if not exists financeiro_transacoes (
  id bigint generated always as identity primary key,
  descricao text not null,
  tipo text not null check (tipo in ('receita','despesa')),
  categoria text not null default 'Outros',
  valor numeric not null default 0,
  data date not null default current_date,
  conta text not null default 'Conta corrente',
  situacao text not null default 'pago' check (situacao in ('pago','pendente')),
  origem text not null default 'manual',
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
create index if not exists financeiro_tipo_data_idx
  on financeiro_transacoes (tipo, data desc);
create table if not exists importacoes (
  id bigint generated always as identity primary key,
  identificador text not null unique,
  fornecedor text not null default '',
  origem text not null default '',
  porto text not null default '',
  valor_carga numeric not null default 0,
  impostos numeric not null default 0,
  itens integer not null default 0,
  previsao date,
  estado text not null default 'em_transito'
    check (estado in ('em_transito','alfandega','liberado','entregue')),
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
create index if not exists importacoes_estado_idx on importacoes (estado);
create table if not exists auditoria (
  id bigint generated always as identity primary key,
  acao text not null,
  detalhe text not null default '',
  ator text not null default 'Admin',
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz default now()
);
create index if not exists auditoria_acao_idx on auditoria (acao, id desc);
`;

const TIPOS = ['receita', 'despesa'];
const SITUACOES = ['pago', 'pendente'];
const ESTADOS_IMPORTACAO = ['em_transito', 'alfandega', 'liberado', 'entregue'];
const CATEGORIAS = ['Vendas', 'Marketplace', 'Fornecedores', 'Tecnologia',
  'Pessoal', 'Impostos', 'Outros'];
const CONTAS = ['Conta corrente', 'Pix', 'Cartão', 'Dinheiro'];

// ---------- lógica pura (testável sem banco) ----------
function numero(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
function arredondar(v) { return Math.round(numero(v) * 100) / 100; }
function resumirFinanceiro(transacoes) {
  const lista = transacoes || [];
  const soma = (filtro) => arredondar(lista.filter(filtro)
    .reduce((a, t) => a + numero(t.valor), 0));
  const porCategoria = {};
  const porConta = {};
  for (const t of lista) {
    if (t.tipo === 'despesa')
      porCategoria[t.categoria] = arredondar(
        (porCategoria[t.categoria] || 0) + numero(t.valor));
    porConta[t.conta] = arredondar((porConta[t.conta] || 0) +
      (t.tipo === 'receita' ? numero(t.valor) : -numero(t.valor)));
  }
  const receitas = soma((t) => t.tipo === 'receita');
  const despesas = soma((t) => t.tipo === 'despesa');
  return {
    receitas, despesas, saldo: arredondar(receitas - despesas),
    pendente_receber: soma((t) => t.tipo === 'receita' && t.situacao === 'pendente'),
    pendente_pagar: soma((t) => t.tipo === 'despesa' && t.situacao === 'pendente'),
    total: lista.length,
    despesas_por_categoria: Object.entries(porCategoria)
      .map(([categoria, valor]) => ({ categoria, valor }))
      .sort((a, b) => b.valor - a.valor),
    saldo_por_conta: Object.entries(porConta)
      .map(([conta, saldo]) => ({ conta, saldo })),
  };
}
function resumirImportacoes(importacoes) {
  const lista = importacoes || [];
  const ativas = lista.filter((i) => i.estado !== 'entregue');
  return {
    total: lista.length,
    ativas: ativas.length,
    na_alfandega: lista.filter((i) => i.estado === 'alfandega').length,
    valor_em_transito: arredondar(ativas
      .reduce((a, i) => a + numero(i.valor_carga), 0)),
    impostos_estimados: arredondar(lista
      .reduce((a, i) => a + numero(i.impostos), 0)),
    custo_total: arredondar(lista.reduce(
      (a, i) => a + numero(i.valor_carga) + numero(i.impostos), 0)),
  };
}
function moeda(v) {
  return 'R$ ' + numero(v).toFixed(2).replace('.', ',');
}
function semAcento(s) {
  return String(s || '').normalize('NFD')
    .replace(/[̀-ͯ]/g, '').toLowerCase();
}
// Assistente do Dinka01, agora sobre os números reais do Dinka02.
function responderAssistente(pergunta, n) {
  const q = semAcento(pergunta);
  n = n || {};
  if (/estoque|produto/.test(q))
    return 'Você tem ' + (n.produtos_ativos || 0) + ' produtos ativos e ' +
      (n.estoque_baixo || 0) + ' com estoque baixo ou sem estoque' +
      (n.estoque_baixo_nomes && n.estoque_baixo_nomes.length
        ? ': ' + n.estoque_baixo_nomes.slice(0, 4).join(', ') : '') + '.';
  if (/pedido|venda|fatur/.test(q))
    return 'Existem ' + (n.pedidos_abertos || 0) + ' pedidos em aberto, ' +
      (n.pedidos_total || 0) + ' no total, somando ' +
      moeda(n.valor_pedidos) + ' em pedidos registrados.';
  if (/cliente|contato|lead|inbox/.test(q))
    return 'A base do Inbox tem ' + (n.contatos || 0) + ' contatos e ' +
      (n.conversas || 0) + ' conversas. O funil detalhado está na tela CRM.';
  if (/importa|carga|alfandega/.test(q))
    return 'Há ' + (n.importacoes_ativas || 0) + ' importações ativas (' +
      (n.importacoes_alfandega || 0) + ' na alfândega), com ' +
      moeda(n.importacoes_valor) + ' em carga em trânsito e ' +
      moeda(n.importacoes_impostos) + ' de impostos estimados.';
  if (/finance|saldo|caixa|despesa|receita|conta/.test(q))
    return 'O saldo financeiro é ' + moeda(n.financeiro_saldo) +
      ' (receitas ' + moeda(n.financeiro_receitas) + ', despesas ' +
      moeda(n.financeiro_despesas) + '). Pendente a receber: ' +
      moeda(n.pendente_receber) + '; a pagar: ' + moeda(n.pendente_pagar) + '.';
  if (/publica|canal|rede|post/.test(q))
    return 'Há ' + (n.publicacoes_aguardando || 0) +
      ' publicação(ões) aguardando sua aprovação, ' +
      (n.canais_a_criar || 0) + ' canais ainda a criar e ' +
      (n.canais_bloqueados || 0) + ' bloqueados. Nada posta sem aprovação.';
  return 'Posso ajudar com: estoque, pedidos, clientes, importações, ' +
    'financeiro e publicações. Tente: "como está o financeiro?" ou ' +
    '"quais produtos estão com estoque baixo?".';
}
function validarTransacao(d) {
  d = d || {};
  const descricao = String(d.descricao || '').trim();
  if (!descricao) throw Object.assign(
    new Error('Informe a descrição da movimentação'), { status: 400 });
  const tipo = semAcento(d.tipo || 'receita');
  if (!TIPOS.includes(tipo)) throw Object.assign(
    new Error('Tipo precisa ser receita ou despesa'), { status: 400 });
  const situacao = semAcento(d.situacao || 'pago');
  if (!SITUACOES.includes(situacao)) throw Object.assign(
    new Error('Situação precisa ser pago ou pendente'), { status: 400 });
  const valor = numero(d.valor);
  if (!(valor > 0)) throw Object.assign(
    new Error('Informe um valor maior que zero'), { status: 400 });
  return { descricao, tipo, situacao, valor: arredondar(valor),
    categoria: String(d.categoria || 'Outros').trim() || 'Outros',
    conta: String(d.conta || 'Conta corrente').trim() || 'Conta corrente',
    data: d.data || null };
}
function validarImportacao(d) {
  d = d || {};
  const identificador = String(d.identificador || '').trim();
  if (!identificador) throw Object.assign(
    new Error('Informe o identificador da importação (ex.: IMP-2050)'),
    { status: 400 });
  const estado = semAcento(d.estado || 'em_transito').replace(/\s+/g, '_')
    .replace('na_alfandega', 'alfandega');
  if (!ESTADOS_IMPORTACAO.includes(estado)) throw Object.assign(
    new Error('Estado precisa ser em_transito, alfandega, liberado ou entregue'),
    { status: 400 });
  return { identificador, estado,
    fornecedor: String(d.fornecedor || '').trim(),
    origem: String(d.origem || '').trim(),
    porto: String(d.porto || '').trim(),
    valor_carga: arredondar(d.valor_carga),
    impostos: arredondar(d.impostos),
    itens: Math.max(0, parseInt(d.itens, 10) || 0),
    previsao: d.previsao || null };
}

function criarGestao(deps) {
  const sql = deps.sql;
  let schemaPronto = false;
  async function garantirSchema(env) {
    if (schemaPronto) return;
    for (const comando of SQL_GESTAO.split(/;\s*\n/)
        .map((s) => s.trim()).filter(Boolean))
      await sql(env, comando, []);
    schemaPronto = true;
  }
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
    if (!env.ADMIN_TOKEN)
      throw erro(503, 'ADMIN_TOKEN não configurado no servidor; escrita desligada');
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cab || cab !== env.ADMIN_TOKEN)
      throw erro(401, 'Token Admin ausente ou inválido');
  }
  async function auditar(env, acao, detalhe) {
    try {
      await sql(env,
        'insert into auditoria (acao, detalhe) values ($1,$2)',
        [acao, detalhe || '']);
    } catch { /* auditoria nunca derruba a operação */ }
  }

  async function tratar(req, env) {
    const url = new URL(req.url);
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    const base = '/api/dinka02/';
    const ehGestao = caminho.startsWith(base + 'financeiro') ||
      caminho.startsWith(base + 'importacoes') ||
      caminho.startsWith(base + 'auditoria') ||
      caminho.startsWith(base + 'assistente');
    if (!ehGestao) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      exigirAdmin(req, env);
      await garantirSchema(env);
      const corpo = req.method === 'GET' ? {} : await req.json().catch(() => ({}));
      const q = url.searchParams;

      // ---- Financeiro (Dinka01) ----
      if (caminho === base + 'financeiro' && req.method === 'GET') {
        const rows = await sql(env,
          `select * from financeiro_transacoes
            where ($1 = '' or tipo = $1) and ($2 = '' or situacao = $2)
            order by data desc, id desc limit 500`,
          [semAcento(q.get('tipo') || ''), semAcento(q.get('situacao') || '')]);
        const todas = await sql(env,
          'select tipo, categoria, conta, situacao, valor from financeiro_transacoes',
          []);
        return json(200, { transacoes: rows,
          resumo: resumirFinanceiro(todas),
          categorias: CATEGORIAS, contas: CONTAS });
      }
      if (caminho === base + 'financeiro' && req.method === 'POST') {
        const t = validarTransacao(corpo);
        const rows = await sql(env,
          `insert into financeiro_transacoes
             (descricao, tipo, categoria, valor, data, conta, situacao)
           values ($1,$2,$3,$4,coalesce($5::date, current_date),$6,$7)
           returning *`,
          [t.descricao, t.tipo, t.categoria, t.valor, t.data,
           t.conta, t.situacao]);
        await auditar(env, 'financeiro.criar',
          t.tipo + ' ' + moeda(t.valor) + ' — ' + t.descricao);
        return json(201, { ok: true, transacao: rows[0] });
      }
      const mFin = caminho.match(/^\/api\/dinka02\/financeiro\/(\d+)$/);
      if (mFin && req.method === 'PUT') {
        const t = validarTransacao(corpo);
        const rows = await sql(env,
          `update financeiro_transacoes set descricao=$2, tipo=$3,
             categoria=$4, valor=$5, data=coalesce($6::date, data),
             conta=$7, situacao=$8, atualizado_em=now()
           where id=$1 returning *`,
          [Number(mFin[1]), t.descricao, t.tipo, t.categoria, t.valor,
           t.data, t.conta, t.situacao]);
        if (!rows.length) throw erro(404, 'Movimentação não encontrada');
        await auditar(env, 'financeiro.editar',
          '#' + mFin[1] + ' ' + t.descricao);
        return json(200, { ok: true, transacao: rows[0] });
      }
      if (mFin && req.method === 'DELETE') {
        const rows = await sql(env,
          'delete from financeiro_transacoes where id=$1 returning descricao',
          [Number(mFin[1])]);
        if (!rows.length) throw erro(404, 'Movimentação não encontrada');
        await auditar(env, 'financeiro.excluir',
          '#' + mFin[1] + ' ' + rows[0].descricao);
        return json(200, { ok: true });
      }

      // ---- Importações (Dinka01) ----
      if (caminho === base + 'importacoes' && req.method === 'GET') {
        const rows = await sql(env,
          'select * from importacoes order by previsao nulls last, id desc limit 500',
          []);
        return json(200, { importacoes: rows.map((i) => Object.assign({}, i, {
            custo_total: arredondar(numero(i.valor_carga) + numero(i.impostos)) })),
          resumo: resumirImportacoes(rows), estados: ESTADOS_IMPORTACAO });
      }
      if (caminho === base + 'importacoes' && req.method === 'POST') {
        const i = validarImportacao(corpo);
        const existe = await sql(env,
          'select id from importacoes where identificador=$1',
          [i.identificador]);
        if (existe.length)
          throw erro(409, 'Já existe importação ' + i.identificador);
        const rows = await sql(env,
          `insert into importacoes (identificador, fornecedor, origem,
             porto, valor_carga, impostos, itens, previsao, estado)
           values ($1,$2,$3,$4,$5,$6,$7,$8::date,$9) returning *`,
          [i.identificador, i.fornecedor, i.origem, i.porto, i.valor_carga,
           i.impostos, i.itens, i.previsao, i.estado]);
        await auditar(env, 'importacao.criar',
          i.identificador + ' — ' + i.fornecedor);
        return json(201, { ok: true, importacao: rows[0] });
      }
      const mImp = caminho.match(/^\/api\/dinka02\/importacoes\/(\d+)$/);
      if (mImp && req.method === 'PUT') {
        const atual = await sql(env,
          'select * from importacoes where id=$1', [Number(mImp[1])]);
        if (!atual.length) throw erro(404, 'Importação não encontrada');
        const i = validarImportacao(Object.assign({}, atual[0], corpo));
        const rows = await sql(env,
          `update importacoes set identificador=$2, fornecedor=$3,
             origem=$4, porto=$5, valor_carga=$6, impostos=$7, itens=$8,
             previsao=$9::date, estado=$10, atualizado_em=now()
           where id=$1 returning *`,
          [Number(mImp[1]), i.identificador, i.fornecedor, i.origem,
           i.porto, i.valor_carga, i.impostos, i.itens, i.previsao, i.estado]);
        await auditar(env, 'importacao.editar',
          i.identificador + ' → ' + i.estado);
        return json(200, { ok: true, importacao: rows[0] });
      }
      if (mImp && req.method === 'DELETE') {
        const rows = await sql(env,
          'delete from importacoes where id=$1 returning identificador',
          [Number(mImp[1])]);
        if (!rows.length) throw erro(404, 'Importação não encontrada');
        await auditar(env, 'importacao.excluir', rows[0].identificador);
        return json(200, { ok: true });
      }

      // ---- Auditoria (Dinka01) ----
      if (caminho === base + 'auditoria' && req.method === 'GET') {
        const limite = Math.min(Math.max(
          parseInt(q.get('limite'), 10) || 200, 1), 500);
        const rows = await sql(env,
          `select id, acao, detalhe, ator, criado_em from auditoria
            where acao like $1 order by id desc limit $2`,
          [(q.get('prefixo') || '') + '%', limite]);
        return json(200, { entradas: rows, total: rows.length });
      }

      // ---- Assistente IA (Dinka01, números reais) ----
      if (caminho === base + 'assistente' && req.method === 'POST') {
        const rows = await sql(env, `
          select
            (select count(*) from produtos where ativo)::int as produtos_ativos,
            (select count(*) from produtos where ativo
               and dados->>'stock' ~ '^-?[0-9]+(\\.[0-9]+)?$'
               and (dados->>'stock')::numeric <= 5)::int as estoque_baixo,
            (select coalesce(jsonb_agg(nome), '[]'::jsonb) from (
               select nome from produtos where ativo
                 and dados->>'stock' ~ '^-?[0-9]+(\\.[0-9]+)?$'
                 and (dados->>'stock')::numeric <= 5
               order by (dados->>'stock')::numeric limit 4) x)
              as estoque_baixo_nomes,
            (select count(*) from pedidos
               where estado not in ('entregue','cancelado'))::int as pedidos_abertos,
            (select count(*) from pedidos)::int as pedidos_total,
            (select coalesce(sum(valor),0) from pedidos
               where estado <> 'cancelado') as valor_pedidos,
            (select count(*) from inbox_contatos)::int as contatos,
            (select count(*) from inbox_conversas)::int as conversas,
            (select count(*) from importacoes where estado <> 'entregue')::int
              as importacoes_ativas,
            (select count(*) from importacoes where estado = 'alfandega')::int
              as importacoes_alfandega,
            (select coalesce(sum(valor_carga),0) from importacoes
               where estado <> 'entregue') as importacoes_valor,
            (select coalesce(sum(impostos),0) from importacoes)
              as importacoes_impostos,
            (select coalesce(sum(valor) filter (where tipo='receita'),0)
               from financeiro_transacoes) as financeiro_receitas,
            (select coalesce(sum(valor) filter (where tipo='despesa'),0)
               from financeiro_transacoes) as financeiro_despesas,
            (select coalesce(sum(valor) filter
               (where tipo='receita' and situacao='pendente'),0)
               from financeiro_transacoes) as pendente_receber,
            (select coalesce(sum(valor) filter
               (where tipo='despesa' and situacao='pendente'),0)
               from financeiro_transacoes) as pendente_pagar,
            (select count(*) from publicacoes
               where estado='aguardando_aprovacao')::int as publicacoes_aguardando,
            (select count(*) from canais where estado='a_criar')::int
              as canais_a_criar,
            (select count(*) from canais where estado='bloqueado')::int
              as canais_bloqueados`, []);
        const n = rows[0] || {};
        n.financeiro_saldo = arredondar(
          numero(n.financeiro_receitas) - numero(n.financeiro_despesas));
        return json(200, {
          resposta: responderAssistente(corpo.pergunta || '', n),
          numeros: n,
          aviso: 'Resposta calculada sobre os dados reais do Dinka02; nenhum número inventado.',
        });
      }

      return json(404, { erro: 'Rota de gestão não encontrada: ' + caminho });
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }
  return { tratar };
}


return { criarGestao };
})();
const __backup = (() => {
// Backup padrão do framework (padrão Motos03, 27/12/2026) — igual em
// todos os projetos: exporta TODAS as tabelas de dados do Neon do
// projeto, menos configurar/configuracoes/segredos (chaves A–F nunca
// vão no arquivo; recadastrar em Admin → Configurações) e menos
// credenciais (tabela sessoes fora; colunas senha/hash/token/secret
// fora, inclusive dentro de JSONB). Restaurar é upsert pela chave
// primária (id): atualiza quem já existe, insere quem falta e NUNCA
// apaga nada. Diagnose devolve só contagens. A tela avisa quando o
// último backup passou de 7 dias (ou nunca foi feito).
//
// Mesmo código no Node local e no Cloudflare Worker (sem dependências).
// Uma consulta só por ação de leitura (export/diagnose), para não
// estourar o limite de subrequests do Worker.
//
// Uso no projeto:
//   const { criarBackup } = require('./backup.cjs');
//   const backup = criarBackup({ sql: sqlNeon, servico: 'dinka02',
//     versao: CONFIG.versao, caminhoBase: '/api/dinka02/backup',
//     exigirAdmin, auditar,
//     codigo: { repo: 'linkportal/Dinka', branch: 'main' } });
//   // no manipulador: r = await backup.tratar(req, env); if (r) return r;
// Rotas (todas Admin; acesso direto de desenvolvimento vale onde o
// projeto traduz o passe, em produção só token/login de verdade):
//   GET  <base>            -> exportar (compatível com o backup antigo)
//   GET  <base>/export     -> exportar
//   POST <base>/import     -> restaurar { payload } ou o próprio arquivo
//   GET  <base>/diagnose   -> contagens por tabela + estado (7 dias)
//   GET  <base>/estado     -> último backup, vencido?, zip do código
'use strict';

const TABELAS_FORA = ['configurar', 'configuracoes', 'segredos',
  'sessoes', 'sessions'];
const COLUNA_SENSIVEL =
  /(senha|password|passwd|hash|token|secret|segredo|api_?key|private_?key|credencial)/i;
const IDENT = /^[a-z_][a-z0-9_]*$/;
const DIAS_AVISO = 7;
const MARCA_ULTIMO = 'backup_last_export';

function colunaSensivel(nome) { return COLUNA_SENSIVEL.test(String(nome || '')); }

// Remove chaves sensíveis de dentro de objetos/JSONB (ex.: dados.token).
function limparValor(valor) {
  if (Array.isArray(valor)) return valor.map(limparValor);
  if (valor && typeof valor === 'object') {
    const saida = {};
    for (const [k, v] of Object.entries(valor))
      if (!colunaSensivel(k)) saida[k] = limparValor(v);
    return saida;
  }
  return valor;
}

// Estado do aviso de 7 dias a partir da data do último backup.
function estadoVencimento(ultimoBackup, agora) {
  const quando = ultimoBackup ? new Date(ultimoBackup) : null;
  const valido = quando && !Number.isNaN(quando.getTime());
  const dias = valido
    ? Math.floor(((agora || Date.now()) - quando.getTime()) / 86400000)
    : null;
  const vencido = dias === null || dias >= DIAS_AVISO;
  return {
    ultimo_backup: valido ? quando.toISOString() : null,
    dias_sem_backup: dias,
    vencido,
    aviso: vencido
      ? (dias === null
        ? 'Nenhum backup registrado ainda. Baixe o backup do banco e o zip do código e guarde na pasta de backup da sua máquina.'
        : 'Backup vencido: último há ' + dias + ' dia(s) (aviso a partir de ' +
          DIAS_AVISO + ' dias). Baixe um backup novo.')
      : 'Backup em dia (último há ' + dias + ' dia(s)).',
  };
}

// Ordena tabelas com pais (referenciados) antes dos filhos, para a
// restauração respeitar chaves estrangeiras. Ciclo -> ordem alfabética
// no restante (a restauração tenta linha a linha e relata o erro).
function ordenarTabelas(tabelas, dependencias) {
  const restantes = new Set(tabelas);
  const ordem = [];
  let avancou = true;
  while (restantes.size && avancou) {
    avancou = false;
    for (const t of [...restantes].sort()) {
      const pais = (dependencias[t] || []).filter((p) => restantes.has(p));
      if (!pais.length) { ordem.push(t); restantes.delete(t); avancou = true; }
    }
  }
  return ordem.concat([...restantes].sort());
}

function criarBackup(deps) {
  const sql = deps.sql;
  const servico = deps.servico || 'projeto';
  const versao = deps.versao || '';
  const base = (deps.caminhoBase || '/api/backup').replace(/\/+$/, '');
  const fora = new Set(TABELAS_FORA.concat(deps.tabelasFora || []));
  const codigo = deps.codigo || null;

  const erro = (status, msg) => Object.assign(new Error(msg), { status });
  function json(status, corpo) {
    return new Response(JSON.stringify(corpo), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers':
          'Content-Type, Authorization, X-Admin-Token, X-Acesso-Desenvolvimento',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' },
    });
  }
  function zipCodigo() {
    if (!codigo || !codigo.repo) return null;
    const branch = codigo.branch || 'main';
    return { repo: codigo.repo, branch,
      zip_url: 'https://github.com/' + codigo.repo +
        '/archive/refs/heads/' + branch + '.zip' };
  }

  // Catálogo do banco: tabelas, colunas (tipo/identidade/nulável),
  // chave primária e dependências FK. Três consultas fixas.
  async function catalogo(env) {
    const colunasRows = await sql(env,
      `select table_name, column_name, data_type, is_identity,
              identity_generation, is_nullable, column_default,
              ordinal_position
         from information_schema.columns
        where table_schema = 'public'
        order by table_name, ordinal_position`, []);
    const pkRows = await sql(env,
      `select tc.table_name, kcu.column_name, kcu.ordinal_position
         from information_schema.table_constraints tc
         join information_schema.key_column_usage kcu
           on kcu.constraint_name = tc.constraint_name
          and kcu.table_schema = tc.table_schema
        where tc.constraint_type = 'PRIMARY KEY'
          and tc.table_schema = 'public'
        order by tc.table_name, kcu.ordinal_position`, []).catch(() => []);
    const fkRows = await sql(env,
      `select kcu.table_name as tabela, ccu.table_name as referencia
         from information_schema.referential_constraints rc
         join information_schema.key_column_usage kcu
           on kcu.constraint_name = rc.constraint_name
          and kcu.table_schema = rc.constraint_schema
         join information_schema.constraint_column_usage ccu
           on ccu.constraint_name = rc.unique_constraint_name
          and ccu.table_schema = rc.unique_constraint_schema
        where kcu.table_schema = 'public'`, []).catch(() => []);

    const tabelas = {};
    for (const r of colunasRows) {
      if (!IDENT.test(r.table_name) || !IDENT.test(r.column_name)) continue;
      if (!tabelas[r.table_name])
        tabelas[r.table_name] = { nome: r.table_name, colunas: [], pk: [] };
      tabelas[r.table_name].colunas.push({
        nome: r.column_name, tipo: r.data_type,
        identidade: r.is_identity === 'YES',
        identidadeSempre: r.identity_generation === 'ALWAYS',
        anulavel: r.is_nullable === 'YES',
        temPadrao: r.column_default !== null && r.column_default !== undefined,
      });
    }
    for (const r of pkRows)
      if (tabelas[r.table_name]) tabelas[r.table_name].pk.push(r.column_name);
    const dependencias = {};
    for (const r of fkRows) {
      if (r.tabela === r.referencia) continue;
      (dependencias[r.tabela] = dependencias[r.tabela] || new Set())
        .add(r.referencia);
    }
    for (const t of Object.keys(dependencias))
      dependencias[t] = [...dependencias[t]];

    const todas = Object.keys(tabelas);
    const dados = todas.filter((t) => !fora.has(t));
    return { tabelas, todas, dados,
      ordem: ordenarTabelas(dados, dependencias), dependencias };
  }

  const colunasSeguras = (tabela) =>
    tabela.colunas.filter((c) => !colunaSensivel(c.nome));

  async function ultimoBackup(env, cat) {
    // Marca em preferencias (Dinka) ou settings (Motos); senão, a
    // auditoria de backup mais recente. Só leitura, sem segredo.
    try {
      if (cat.tabelas.preferencias) {
        const rows = await sql(env,
          'select valor from preferencias where chave = $1', [MARCA_ULTIMO]);
        const v = rows[0] && rows[0].valor;
        const dados = typeof v === 'string' ? JSON.parse(v) : v;
        if (dados && dados.at) return dados;
      } else if (cat.tabelas.settings) {
        const rows = await sql(env,
          'select value from settings where key = $1', [MARCA_ULTIMO]);
        const v = rows[0] && rows[0].value;
        const dados = typeof v === 'string' ? JSON.parse(v) : v;
        if (dados && dados.at) return dados;
      }
    } catch { /* marca ilegível = sem registro */ }
    try {
      if (cat.tabelas.auditoria) {
        const rows = await sql(env,
          `select criado_em from auditoria
            where acao like 'backup%' order by id desc limit 1`, []);
        if (rows[0] && rows[0].criado_em)
          return { at: new Date(rows[0].criado_em).toISOString() };
      }
    } catch { /* sem auditoria */ }
    return null;
  }

  async function registrarUltimo(env, cat, marca) {
    try {
      if (cat.tabelas.preferencias)
        await sql(env,
          `insert into preferencias (chave, valor, atualizado_em)
           values ($1, $2::jsonb, now())
           on conflict (chave) do update
             set valor = excluded.valor, atualizado_em = now()`,
          [MARCA_ULTIMO, JSON.stringify(marca)]);
      else if (cat.tabelas.settings)
        await sql(env,
          `insert into settings (key, value) values ($1, $2::jsonb)
           on conflict (key) do update set value = excluded.value`,
          [MARCA_ULTIMO, JSON.stringify(marca)]);
    } catch { /* informativo: nunca impede o backup */ }
  }

  async function estado(env) {
    const cat = await catalogo(env);
    const ultimo = await ultimoBackup(env, cat);
    return Object.assign({
      ok: true, servico, versao,
      tabelas_dados: cat.dados.length,
      fora_do_backup: cat.todas.filter((t) => fora.has(t)),
      codigo: zipCodigo(),
    }, estadoVencimento(ultimo && ultimo.at));
  }

  async function diagnosticar(env) {
    const cat = await catalogo(env);
    const partes = cat.ordem.map((t) =>
      "select '" + t + "' as tabela, count(*)::int as n from " + t);
    const rows = partes.length
      ? await sql(env, partes.join(' union all '), []) : [];
    const contagens = {};
    for (const r of rows) contagens[r.tabela] = r.n;
    for (const t of cat.ordem)
      if (contagens[t] === undefined) contagens[t] = 0;
    const ultimo = await ultimoBackup(env, cat);
    return Object.assign({
      ok: true, servico, versao,
      tabelas: cat.ordem.map((t) => ({ tabela: t, registros: contagens[t] })),
      contagens,
      total_tabelas: cat.ordem.length,
      total_registros: Object.values(contagens).reduce((s, n) => s + n, 0),
      fora_do_backup: cat.todas.filter((t) => fora.has(t)),
      codigo: zipCodigo(),
    }, estadoVencimento(ultimo && ultimo.at));
  }

  async function exportar(env) {
    const cat = await catalogo(env);
    const partes = cat.ordem.map((nome) => {
      const tabela = cat.tabelas[nome];
      const cols = colunasSeguras(tabela).map((c) => c.nome);
      const ordem = tabela.pk.length
        ? ' order by ' + tabela.pk.map((c) => 'linha.' + c).join(', ') : '';
      return "select '" + nome + "' as tabela, coalesce(json_agg(" +
        'to_jsonb(linha)' + ordem + "), '[]'::json) as linhas from " +
        '(select ' + cols.join(', ') + ' from ' + nome + ') linha';
    });
    const rows = partes.length
      ? await sql(env, partes.join(' union all '), []) : [];
    const tabelas = {};
    const contagens = {};
    for (const nome of cat.ordem) { tabelas[nome] = []; contagens[nome] = 0; }
    for (const r of rows) {
      const linhas = (r.linhas || []).map(limparValor);
      tabelas[r.tabela] = linhas;
      contagens[r.tabela] = linhas.length;
    }
    const total = Object.values(contagens).reduce((s, n) => s + n, 0);
    const geradoEm = new Date().toISOString();
    const payload = {
      app: servico + '-backup', formato: 'framework-renato-backup',
      version: 1, servico, versao_sistema: versao,
      gerado_em: geradoEm, created_at: geradoEm,
      origem: 'Neon do projeto ' + servico + ' (banco atual do site)',
      fora_do_arquivo: [
        'configurar/configuracoes/segredos (chaves A–F: recadastrar em Admin → Configurações)',
        'sessoes e colunas de credencial (senha/hash/token): usuário restaurado entra redefinindo a senha',
      ],
      contagens, total_tabelas: cat.ordem.length, total_registros: total,
      tabelas,
    };
    await registrarUltimo(env, cat,
      { at: geradoEm, rows: total, tables: cat.ordem.length });
    if (deps.auditar)
      await deps.auditar(env, 'backup.gerar',
        'tabelas=' + cat.ordem.length + ' registros=' + total)
        .catch(() => {});
    return payload;
  }

  // Linhas do arquivo: aceita {tabelas}, {tables} (Motos03) ou as
  // tabelas na raiz (backup antigo do Dinka02, 6 tabelas).
  function tabelasDoArquivo(payload) {
    if (!payload || typeof payload !== 'object') return null;
    if (payload.tabelas && typeof payload.tabelas === 'object')
      return payload.tabelas;
    if (payload.tables && typeof payload.tables === 'object')
      return payload.tables;
    const raiz = {};
    for (const [k, v] of Object.entries(payload))
      if (Array.isArray(v) && IDENT.test(k)) raiz[k] = v;
    return Object.keys(raiz).length ? raiz : null;
  }

  async function importar(env, payloadBruto) {
    const entrada = tabelasDoArquivo(
      payloadBruto && payloadBruto.payload ? payloadBruto.payload
        : payloadBruto);
    if (!entrada)
      throw erro(400, 'Arquivo inválido: não parece um backup gerado ' +
        'por este sistema (sem tabelas). Nada foi alterado.');
    const cat = await catalogo(env);
    const resultados = {};
    const ignoradas = [];
    for (const nome of Object.keys(entrada))
      if (!cat.dados.includes(nome)) ignoradas.push(nome);

    for (const nome of cat.ordem) {
      const linhasBrutas = entrada[nome];
      if (!Array.isArray(linhasBrutas) || !linhasBrutas.length) continue;
      const tabela = cat.tabelas[nome];
      const seguras = new Map(colunasSeguras(tabela).map((c) => [c.nome, c]));
      // Coluna de credencial NOT NULL sem padrão (usuarios.senha_hash):
      // entra marcador inválido só na inserção; no upsert de quem já
      // existe a credencial atual não é tocada (não está na lista).
      const marcador = tabela.colunas.filter((c) =>
        colunaSensivel(c.nome) && !c.anulavel && !c.temPadrao &&
        ['text', 'character varying', 'character'].includes(c.tipo));
      const linhas = linhasBrutas.map((linha) => {
        const limpa = {};
        for (const [k, v] of Object.entries(limparValor(linha) || {}))
          if (seguras.has(k)) limpa[k] = v;
        for (const c of marcador)
          limpa[c.nome] = '!restaurado-sem-credencial!';
        return limpa;
      }).filter((l) => Object.keys(l).length);
      if (!linhas.length) {
        resultados[nome] = { restaurados: 0, erros: 0,
          erro: 'nenhuma coluna conhecida nas linhas do arquivo' };
        continue;
      }
      // Agrupa por conjunto de colunas: coluna ausente usa o padrão
      // do banco em vez de virar NULL.
      const grupos = new Map();
      for (const linha of linhas) {
        const cols = Object.keys(linha).sort();
        const chave = cols.join(',');
        if (!grupos.has(chave)) grupos.set(chave, { cols, linhas: [] });
        grupos.get(chave).linhas.push(linha);
      }
      let restaurados = 0;
      const erros = [];
      for (const grupo of grupos.values()) {
        const cols = grupo.cols;
        const identidadeSempre = cols.some((c) => {
          const col = tabela.colunas.find((x) => x.nome === c);
          return col && col.identidadeSempre;
        });
        const pk = tabela.pk.filter((c) => cols.includes(c));
        const atualizaveis = cols.filter((c) => !tabela.pk.includes(c) &&
          !marcador.some((m) => m.nome === c));
        const conflito = pk.length === tabela.pk.length && pk.length
          ? ' on conflict (' + pk.join(', ') + ')' +
            (atualizaveis.length
              ? ' do update set ' + atualizaveis
                  .map((c) => c + ' = excluded.' + c).join(', ')
              : ' do nothing')
          : '';
        const montar = (quantas) =>
          'insert into ' + nome + ' (' + cols.join(', ') + ')' +
          (identidadeSempre ? ' overriding system value' : '') +
          ' select ' + cols.join(', ') +
          ' from jsonb_populate_recordset(null::' + nome + ', $1::jsonb)' +
          conflito;
        try {
          await sql(env, montar(grupo.linhas.length),
            [JSON.stringify(grupo.linhas)]);
          restaurados += grupo.linhas.length;
        } catch (eLote) {
          // Lote falhou (ex.: unique de outra coluna): tenta linha a
          // linha, restaura o que der e relata o resto. Nada apaga.
          for (const linha of grupo.linhas) {
            try {
              await sql(env, montar(1), [JSON.stringify([linha])]);
              restaurados++;
            } catch (e) {
              if (erros.length < 3)
                erros.push(String(e.message || e).slice(0, 200));
            }
          }
          if (!restaurados && !erros.length)
            erros.push(String(eLote.message || eLote).slice(0, 200));
        }
      }
      // Sequência de identidade acompanha o maior id restaurado,
      // senão o próximo cadastro colide com id que veio do backup.
      const colId = tabela.colunas.find((c) =>
        c.nome === 'id' && (c.identidade || c.temPadrao));
      if (colId && restaurados)
        await sql(env,
          "select setval(pg_get_serial_sequence('" + nome + "', 'id'), " +
          'coalesce((select max(id) from ' + nome + '), 1), true)', [])
          .catch(() => {});
      resultados[nome] = { restaurados,
        erros: linhas.length - restaurados,
        ...(erros.length ? { exemplos_erro: erros } : {}) };
    }
    const totalRestaurados = Object.values(resultados)
      .reduce((s, r) => s + (r.restaurados || 0), 0);
    if (deps.auditar)
      await deps.auditar(env, 'backup.restaurar',
        'registros=' + totalRestaurados + ' tabelas=' +
        Object.keys(resultados).length).catch(() => {});
    return { ok: true, resultados, ignoradas,
      total_restaurados: totalRestaurados,
      aviso: 'Restauração por id (upsert): nada foi apagado. ' +
        'Chaves A–F e senhas não vêm no arquivo: recadastre em ' +
        'Admin → Configurações e redefina senhas de usuários restaurados.' };
  }

  async function tratar(req, env) {
    const caminho = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    if (caminho !== base && !caminho.startsWith(base + '/')) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      if (deps.exigirAdmin) await deps.exigirAdmin(req, env);
      if (req.method === 'GET' &&
          (caminho === base || caminho === base + '/export'))
        return json(200, await exportar(env));
      if (req.method === 'GET' && caminho === base + '/diagnose')
        return json(200, await diagnosticar(env));
      if (req.method === 'GET' && caminho === base + '/estado')
        return json(200, await estado(env));
      if (req.method === 'POST' && caminho === base + '/import') {
        const corpo = await req.json().catch(() => null);
        if (!corpo) throw erro(400, 'Corpo inválido: envie o arquivo ' +
          'de backup em JSON. Nada foi alterado.');
        return json(200, await importar(env, corpo));
      }
      return json(404, { erro: 'Rota de backup não encontrada: ' + caminho +
        ' (use GET ' + base + '/export, GET ' + base +
        '/diagnose, POST ' + base + '/import)' });
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }

  return { tratar, exportar, importar, diagnosticar, estado, catalogo };
}


return { criarBackup };
})();
const __contencao = (() => {
// Contenção — canais isolados por loja + assistente de criação.
// Regra do Renato (28/12/2026): cada loja com seus canais, sem vincular
// uma loja na outra nem nas contas pessoais dele; sem CNPJ/CPF agora
// (sem gastar); pode ser só e-mail, sem WhatsApp; chip virtual só com
// segundo fator e risco registrado. A automação prepara tudo (nome,
// bio, foto, textos, ordem, aquecimento) e deixa só os cliques reais
// dele: dados reais, senha e código de confirmação — nunca conta
// falsa, nunca burlar banimento nem vínculo de plataforma.
'use strict';

const BIO_PADRAO = 'Produtos práticos para facilitar o dia a dia em casa. ' +
  'Peça pelo link e pague só na entrega.';

// Passo a passo por canal. dono: 'automacao' = sistema prepara;
// 'renato' = só ele faz (dado real, senha, código, gasto).
const PLANOS = {
  email: {
    rotulo: 'E-mail da loja (primeiro, é a base de tudo)',
    custo: 'R$ 0 (Gmail/Outlook gratuito)',
    observacao: 'E-mail próprio da loja, separado do pessoal e das ' +
      'outras lojas. É ele que recebe código e recuperação de todas ' +
      'as contas desta loja — sem CNPJ/CPF de empresa.',
    passos: [
      ['automacao', 'Preparar nomes para tentar, nesta ordem: ' +
        'casapratica.loja, loja.casapratica, casapratica.utilidades, ' +
        'casapratica.ofertas (trocar casapratica pelo nome da loja).'],
      ['renato', 'Criar a conta gratuita com seus dados reais, sua ' +
        'senha e o código de confirmação. Senha nunca no chat.'],
      ['renato', 'Ligar verificação em duas etapas e conferir ' +
        'e-mail/telefone de recuperação.'],
      ['automacao', 'Organizar nome de exibição, assinatura, foto ' +
        'sem rosto e rótulos Pedidos/Fornecedores/Plataformas/Bloqueios.'],
      ['automacao', 'Registrar o canal aqui com estado ativo e ' +
        'marcar como principal desta loja.'],
    ],
  },
  facebook: {
    rotulo: 'Facebook — conta + Página da loja',
    custo: 'R$ 0',
    observacao: 'Conta separada das suas outras contas e das outras ' +
      'lojas: e-mail só desta loja, sem vincular Página de outra ' +
      'loja. Nome real na conta e nome da loja na Página é o caminho ' +
      'que menos bloqueia; conta com nome inventado pode cair em ' +
      'verificação de identidade.',
    passos: [
      ['automacao', 'Preparar nome da Página, categoria Loja/' +
        'Produto-serviço, bio, foto sem rosto e os 3 primeiros posts.'],
      ['renato', 'Criar a conta com o e-mail desta loja, sua senha ' +
        'e confirmar o código. Não usar CPF/CNPJ agora.'],
      ['renato', 'Ligar verificação em duas etapas (app ' +
        'autenticador de preferência).'],
      ['renato', 'Criar a Página da loja (menu → Páginas → Criar ' +
        'nova Página), colar bio e foto preparadas.'],
      ['renato', 'Logado nessa conta, abrir o link de conexão do ' +
        'Muse e confirmar o vínculo; dizer "conectei" no chat.'],
      ['automacao', 'Aquecimento: post 1 apresentação sem link, ' +
        '1 post/dia no início, link só depois, um produto por vez.'],
    ],
  },
  instagram: {
    rotulo: 'Instagram da loja',
    custo: 'R$ 0',
    observacao: 'Mesmo nome/@ da loja, e-mail só desta loja. Se ' +
      'vincular ao Facebook, vincular só à Página desta loja — ' +
      'nunca a conta/Página de outra loja.',
    passos: [
      ['automacao', 'Preparar @, bio, foto sem rosto e destaques.'],
      ['renato', 'Criar a conta com o e-mail desta loja, senha e código.'],
      ['renato', 'Ligar verificação em duas etapas.'],
      ['automacao', 'Aquecer: seguir nicho, post de apresentação ' +
        'sem link, depois produto um por vez.'],
    ],
  },
  tiktok: {
    rotulo: 'TikTok da loja',
    custo: 'R$ 0',
    observacao: 'Vídeo só com as mãos (vender sem aparecer). ' +
      'E-mail só desta loja, sem vincular conta de outra loja.',
    passos: [
      ['automacao', 'Preparar @, bio, foto e roteiros só-mãos.'],
      ['renato', 'Criar a conta com o e-mail desta loja, senha e código.'],
      ['renato', 'Ligar verificação em duas etapas.'],
      ['automacao', 'Primeiros vídeos sem link de venda; variar ' +
        'texto, nunca repetir o mesmo em massa.'],
    ],
  },
  youtube: {
    rotulo: 'YouTube da loja',
    custo: 'R$ 0',
    observacao: 'Canal criado a partir do e-mail Google desta loja, ' +
      'separado do seu canal pessoal e das outras lojas.',
    passos: [
      ['automacao', 'Preparar nome do canal, descrição e foto.'],
      ['renato', 'Entrar com o e-mail desta loja e criar o canal.'],
      ['automacao', 'Primeiros vídeos curtos reaproveitando o ' +
        'roteiro só-mãos, sem promessa irreal.'],
    ],
  },
  whatsapp: {
    rotulo: 'WhatsApp da loja (opcional — pode ficar só e-mail)',
    custo: 'R$ 0 sem WhatsApp; chip/eSIM ~R$ 30/30 dias se quiser',
    observacao: 'Sem WhatsApp também funciona: atendimento pelo ' +
      'e-mail e pelas redes. Número virtual VoIP não é canal de ' +
      'venda no aplicativo (WhatsApp lista VoIP como não ' +
      'compatível; fixo só no WhatsApp Business) e número reciclado ' +
      'pode trazer conta antiga, PIN de outro ou banimento anterior. ' +
      'Se usar chip virtual/fixo: segundo fator ligado, número ' +
      'dedicado e fixo no seu nome, nunca número alugado temporário ' +
      'para receber código. Caminho seguro continua eSIM/chip ' +
      'pré-pago de operadora. Nada comprar sem sua aprovação com preço.',
    passos: [
      ['automacao', 'Comparar opções com preço e risco: só e-mail ' +
        '(R$ 0), eSIM/chip, fixo virtual dedicado.'],
      ['renato', 'Escolher a opção; se gastar, aprovar o valor antes.'],
      ['renato', 'Ativar WhatsApp Business, perfil e catálogo, ' +
        'ligar verificação em duas etapas (PIN) e guardar o PIN fora do chat.'],
      ['automacao', 'Aquecer sem disparo em massa: só quem pediu ' +
        'ou já é contato, texto variado, inbox do Dinka02 com aprovação.'],
    ],
  },
};

// Escritório virtual (Paperclip/Habblaud): piloto dentro do Dinka02,
// sem instalar nada pago. Papéis com trava de aprovação do Renato.
const ESCRITORIO = {
  piloto: 'Dinka02 (agora) — Paperclip com Docker na máquina dele ' +
    'depois, localhost, telemetria desligada, sem custo de ' +
    'plataforma; Habblaud é só visualização do escritório, não ' +
    'cria conta nem vende.',
  papeis: [
    ['Gerente', 'Organiza a fila de canais/publicações e pede ' +
      'aprovação; não compra, não paga, não publica sozinho.'],
    ['Contenção', 'Prepara nome/bio/foto/textos e o passo a passo ' +
      'de cada canal isolado; deixa só dado real/senha/código dele.'],
    ['Catálogo e divulgação', 'Prepara post por canal com preço ' +
      'igual ao checkout; aprovação antes de sair.'],
    ['Atendimento (inbox)', 'Rascunha resposta; envio só com aprovação.'],
    ['Financeiro', 'Registra comissão/venda conferida; nenhum ' +
      'pagamento sem aprovação.'],
  ],
  travas: [
    'Nenhum agente compra, paga ou publica sem aprovação do Renato.',
    'Nenhuma conta falsa, nenhum CPF/CNPJ de empresa agora, ' +
      'nenhum gasto sem preço aprovado.',
    'Cada loja isolada: e-mail, contas e canais próprios, sem ' +
      'vincular uma loja na outra.',
    'Bloqueou: registrar, estudar o motivo, corrigir a causa, ' +
      'recorrer pelo canal oficial e só então usar o reserva.',
  ],
};

function plano(tipo) { return PLANOS[tipo] || null; }

function criarContencao(deps) {
  const sql = deps.sql;
  const json = (status, corpo) => new Response(JSON.stringify(corpo), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' } });
  const erro = (status, msg) => Object.assign(new Error(msg), { status });
  function exigirAdmin(req, env) {
    if (!env.ADMIN_TOKEN) throw erro(503, 'ADMIN_TOKEN não configurado');
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cab || cab !== env.ADMIN_TOKEN)
      throw erro(401, 'Contenção exige Admin: em desenvolvimento a tela ' +
        'abre sozinha com acesso direto; em produção, token do Admin (letra A).');
  }

  async function tratar(req, env) {
    const caminho = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    if (!caminho.startsWith('/api/contencao')) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      exigirAdmin(req, env);
      const corpo = req.method === 'GET' ? {}
        : await req.json().catch(() => ({}));

      // Inventário isolado por loja + planos + escritório.
      if (caminho === '/api/contencao' && req.method === 'GET') {
        const [lojas, canais] = await Promise.all([
          sql(env, `select id, nome, tipo, url, plataforma, estado,
              observacao, dados from lojas order by id`, []),
          sql(env, `select id, nome, tipo, grupo, loja_id, identificador,
              url, papel, estado, observacao, dados
              from canais order by grupo, loja_id nulls last, id`, []),
        ]);
        return json(200, { ok: true, lojas, canais,
          planos: PLANOS, escritorio: ESCRITORIO, bio_padrao: BIO_PADRAO,
          regras: ESCRITORIO.travas });
      }

      // Preparar canal isolado de uma loja (automação): cria o
      // registro a_criar com checklist; não cria conta em plataforma.
      if (caminho === '/api/contencao/preparar' && req.method === 'POST') {
        const tipo = String(corpo.tipo || '');
        const p = plano(tipo);
        if (!p) throw erro(400, 'Tipo de canal desconhecido: ' + tipo);
        const lojaNome = String(corpo.loja_nome || 'Casa Prática').trim();
        let lojaId = corpo.loja_id ? parseInt(corpo.loja_id, 10) : null;
        if (!lojaId) {
          const achada = await sql(env,
            'select id from lojas where lower(nome) = lower($1)', [lojaNome]);
          if (achada.length) lojaId = achada[0].id;
          else {
            const nova = await sql(env,
              `insert into lojas (nome, tipo, estado, observacao)
               values ($1,'afiliado','em_construcao',$2) returning id`,
              [lojaNome, 'Loja isolada: canais próprios, sem vínculo ' +
                'com outras lojas. Sem CNPJ/CPF por enquanto.']);
            lojaId = nova[0].id;
          }
        }
        const nome = lojaNome + ' — ' + tipo[0].toUpperCase() + tipo.slice(1);
        const existente = await sql(env,
          `select * from canais where tipo = $2 and papel = $3
             and (loja_id = $1 or (loja_id is null
               and lower(nome) like lower($4) || '%'))
           order by loja_id nulls last, id`,
          [lojaId, tipo, corpo.papel || 'principal', lojaNome]);
        const dados = { isolamento: 'canal só desta loja; e-mail ' +
            'próprio; sem vínculo com outras lojas/contas pessoais',
          sem_cnpj_cpf: true, custo: p.custo,
          passos: p.passos.map(([dono, texto]) =>
            ({ dono, texto, feito: dono === 'automacao' })),
          bio: BIO_PADRAO };
        if (existente.length) {
          const atual = existente[0];
          const dadosAtuais = Object.assign({}, atual.dados || {});
          if (!Array.isArray(dadosAtuais.passos))
            dadosAtuais.passos = dados.passos;
          Object.assign(dadosAtuais, { isolamento: dados.isolamento,
            sem_cnpj_cpf: true, custo: p.custo, bio: BIO_PADRAO });
          const upd = await sql(env,
            `update canais set loja_id=$2, dados=$3::jsonb,
               atualizado_em=now() where id=$1 returning *`,
            [atual.id, lojaId, JSON.stringify(dadosAtuais)]);
          return json(200, { ok: true, canal: upd[0], plano: p,
            mensagem: 'Canal já existia; checklist de contenção ' +
              'preparado sem duplicar. Faltam só os seus cliques.' });
        }
        const ins = await sql(env,
          `insert into canais (nome, tipo, grupo, loja_id, papel,
             estado, observacao, dados)
           values ($1,$2,'redes_sociais',$3,$4,'a_criar',$5,$6::jsonb)
           returning *`,
          [nome, tipo, lojaId, corpo.papel || 'principal',
           p.observacao, JSON.stringify(dados)]);
        return json(200, { ok: true, canal: ins[0], plano: p,
          mensagem: 'Preparado pela automação. Faltam só os seus ' +
            'cliques: dados reais, senha e código.' });
      }

      // Marcar passo feito / mudar estado do canal.
      const m = caminho.match(/^\/api\/contencao\/canal\/(\d+)$/);
      if (m && req.method === 'POST') {
        const id = parseInt(m[1], 10);
        const rows = await sql(env, 'select * from canais where id=$1', [id]);
        if (!rows.length) throw erro(404, 'Canal não encontrado: ' + id);
        const dados = Object.assign({}, rows[0].dados || {});
        if (Array.isArray(dados.passos) &&
            Number.isInteger(corpo.passo)) {
          if (dados.passos[corpo.passo])
            dados.passos[corpo.passo].feito = corpo.feito !== false;
        }
        const estados = ['a_criar', 'aquecendo', 'vinculado', 'ativo',
          'limitado', 'bloqueado', 'em_recurso', 'aposentado'];
        const estado = estados.includes(corpo.estado)
          ? corpo.estado : rows[0].estado;
        const upd = await sql(env,
          `update canais set estado=$2, identificador=$3, url=$4,
             dados=$5::jsonb, atualizado_em=now()
           where id=$1 returning *`,
          [id, estado,
           corpo.identificador !== undefined
             ? String(corpo.identificador) : rows[0].identificador,
           corpo.url !== undefined ? String(corpo.url) : rows[0].url,
           JSON.stringify(dados)]);
        return json(200, { ok: true, canal: upd[0] });
      }
      throw erro(404, 'Rota de contenção desconhecida: ' + caminho);
    } catch (e) {
      return json(e.status || 500, { erro: e.message });
    }
  }
  return { tratar };
}


return { criarContencao };
})();
const __inventarioLojas = (() => {
// Dinka02 — inventário das 13 lojas do Renato (declarado 29/12/2026).
//
// As 13 moram na tabela `lojas` marcadas em dados.inventario13
// {numero, chave, grupo, papel, declarado_em}; rodar o registro de
// novo atualiza as mesmas linhas (busca por chave e depois por nome),
// nunca duplica e nunca apaga registro existente.
//
// Motos03, Logzz02 e InvistaTop01 NÃO contam nas 13: são os sistemas/
// plataformas relacionados (Motos03 guarda as 7 primeiras juntas,
// Logzz02 é a plataforma/fornecedor interna da Casa Prática e
// InvistaTop01 é o sistema ligado ao site Wix invista.top). Eles
// continuam como lojas controladas, só ganham dados.relacao_inventario.
//
// Casa Prática: site próprio casapratica01 (landing/promoção). Na
// vitrine pública não aparece o nome da plataforma fornecedora;
// aqui dentro a origem Logzz02 fica registrada (observação/dados).
// O canal Facebook em em_recurso (checkpoint 29/12) não é tocado.
'use strict';

const SITE_CASA_PRATICA = 'https://casapratica01.linkportal.workers.dev/';
const DECLARADO_EM = '2026-12-29';

const INVENTARIO13 = [
  // 1–7: departamentos ainda juntos no Motos03 (sem loja separada).
  { numero: 1, chave: 'motos03-moto-eletrica', grupo: 'Motos03',
    nome: 'Moto elétrica', tipo: 'departamento',
    url: 'https://e-motos.net.br', plataforma: 'motos03',
    estado: 'ativa',
    papel: 'departamento ainda junto no Motos03',
    observacao: 'Departamento do Motos03 (e-motos.net.br), ainda sem ' +
      'loja separada. Gestão pela Gestão das Lojas (Motos03).' },
  { numero: 2, chave: 'motos03-bike', grupo: 'Motos03',
    nome: 'Bike elétrica e convencional', tipo: 'departamento',
    url: 'https://e-motos.net.br', plataforma: 'motos03',
    estado: 'ativa',
    papel: 'departamento ainda junto no Motos03',
    observacao: 'Departamento do Motos03 (e-motos.net.br), ainda sem ' +
      'loja separada. Gestão pela Gestão das Lojas (Motos03).' },
  { numero: 3, chave: 'motos03-calcados', grupo: 'Motos03',
    nome: 'Calçados', tipo: 'departamento',
    url: 'https://e-motos.net.br', plataforma: 'motos03',
    estado: 'ativa',
    papel: 'departamento ainda junto no Motos03',
    observacao: 'Departamento do Motos03 (e-motos.net.br), ainda sem ' +
      'loja separada. Gestão pela Gestão das Lojas (Motos03).' },
  { numero: 4, chave: 'motos03-joias', grupo: 'Motos03',
    nome: 'Joias', tipo: 'departamento',
    url: 'https://e-motos.net.br', plataforma: 'motos03',
    estado: 'ativa',
    papel: 'departamento ainda junto no Motos03',
    observacao: 'Departamento do Motos03 (e-motos.net.br), ainda sem ' +
      'loja separada. Gestão pela Gestão das Lojas (Motos03).' },
  { numero: 5, chave: 'motos03-intimos', grupo: 'Motos03',
    nome: 'Íntimos', tipo: 'departamento',
    url: 'https://e-motos.net.br', plataforma: 'motos03',
    estado: 'ativa',
    papel: 'departamento ainda junto no Motos03',
    observacao: 'Departamento do Motos03 (e-motos.net.br), ainda sem ' +
      'loja separada. Gestão pela Gestão das Lojas (Motos03).' },
  { numero: 6, chave: 'motos03-imoveis', grupo: 'Motos03',
    nome: 'Imóveis (Investir em imóveis)', tipo: 'departamento',
    url: 'https://e-motos.net.br', plataforma: 'motos03',
    estado: 'ativa',
    papel: 'departamento ainda junto no Motos03',
    observacao: 'Departamento de imóveis do Motos03 (Investir em ' +
      'imóveis), ainda sem loja separada. Relacionado ao sistema ' +
      'InvistaTop01 e ao site Wix invista.top (loja 8 do inventário).' },
  { numero: 7, chave: 'motos03-empilhadeiras', grupo: 'Motos03',
    nome: 'Empilhadeiras (Logística e armazém)', tipo: 'departamento',
    url: 'https://e-motos.net.br', plataforma: 'motos03',
    estado: 'ativa',
    papel: 'departamento ainda junto no Motos03',
    observacao: 'Departamento do Motos03 (Logística e armazém), ainda ' +
      'sem loja separada. Gestão pela Gestão das Lojas (Motos03).' },
  // 8–11: os 4 sites na plataforma Wix.
  { numero: 8, chave: 'wix-invista-top', grupo: 'Wix',
    nome: 'invista.top (Wix)', tipo: 'vitrine',
    url: 'https://invista.top', plataforma: 'wix',
    estado: 'ativa',
    papel: 'site Wix de imóveis',
    observacao: 'Site Wix invista.top, ligado ao sistema InvistaTop01 ' +
      '(imóveis exemplos no Neon; Admin próprio).' },
  { numero: 9, chave: 'wix-olxshop', grupo: 'Wix',
    nome: 'olxshop.net.br (Wix)', tipo: 'loja_propria',
    url: 'https://olxshop.net.br', plataforma: 'wix',
    estado: 'em_construcao',
    papel: 'site Wix',
    observacao: 'Site Wix olxshop.net.br declarado pelo Renato em ' +
      '29/12/2026; endereço ainda não respondeu na conferência ' +
      'desse dia (a_cadastrar nos Canais).' },
  { numero: 10, chave: 'wix-3-vazia', grupo: 'Wix',
    nome: 'Wix 3 (vazia)', tipo: 'loja_propria',
    url: '', plataforma: 'wix',
    estado: 'em_construcao',
    papel: 'site Wix vazio, sem nada feito',
    observacao: 'Terceiro site Wix, vazio: ainda sem nada feito e sem ' +
      'nome/endereço declarados. Não inventar nome.' },
  { numero: 11, chave: 'wix-4-vazia', grupo: 'Wix',
    nome: 'Wix 4 (vazia)', tipo: 'loja_propria',
    url: '', plataforma: 'wix',
    estado: 'em_construcao',
    papel: 'site Wix vazio, sem nada feito',
    observacao: 'Quarto site Wix, vazio: ainda sem nada feito e sem ' +
      'nome/endereço declarados. Não inventar nome.' },
  // 12: Kaiross01 (já existia como loja controlada; só relaciona).
  { numero: 12, chave: 'kaiross01', grupo: 'Kaiross01',
    nome: 'Kaiross01', tipo: 'loja_propria',
    url: 'https://kaiross01.linkportal.workers.dev',
    plataforma: 'cloudflare',
    estado: 'em_construcao',
    papel: 'ainda sem nada: talvez só fornecedor ou só API para ' +
      'buscar produtos para vender',
    observacao: 'Ainda sem nada (declarado 29/12/2026): papel provável ' +
      'de fornecedor ou de API para buscar produtos para vender nas ' +
      'outras lojas. Continua controlada na Gestão das Lojas.' },
  // 13: Casa Prática (já existia, id 5; ganha o site próprio).
  { numero: 13, chave: 'casa-pratica', grupo: 'Casa Prática',
    nome: 'Casa Prática', tipo: 'afiliado',
    url: SITE_CASA_PRATICA, plataforma: 'cloudflare',
    estado: 'em_construcao',
    papel: 'loja que vende produtos da plataforma Logzz02, com site ' +
      'próprio casapratica01 (landing/promoção)',
    observacao: 'Vende produtos da plataforma Logzz02 (origem ' +
      'registrada só internamente; na vitrine pública não aparece o ' +
      'nome da plataforma). Site próprio casapratica01 ' +
      '(landing/promoção); divulgação no Facebook começando — canal ' +
      'em recurso desde o checkpoint de 29/12/2026. Loja isolada: ' +
      'canais próprios, sem vínculo com outras lojas, sem CNPJ/CPF ' +
      'por enquanto.' },
];

// Sistemas relacionados que já existiam e não contam nas 13.
const RELACIONADOS = [
  { nome: 'Motos03', url: 'https://e-motos.net.br',
    plataforma: 'github-pages', estado: 'ativa',
    relacao: 'sistema que guarda juntas as lojas 1–7 do inventário',
    observacao: 'Sistema/loja que guarda juntos os 7 departamentos ' +
      'do inventário (Moto elétrica, Bike, Calçados, Joias, ' +
      'Íntimos, Imóveis, Empilhadeiras). Código linkportal/Motos03; ' +
      'gestão absorvida aqui (Gestão das Lojas).' },
  { nome: 'Logzz02', url: 'https://logzz02.linkportal.workers.dev/',
    plataforma: 'logzz', estado: 'ativa',
    relacao: 'plataforma/fornecedor interna da Casa Prática (loja 13)',
    observacao: 'Plataforma/fornecedor interna: é de onde vêm os ' +
      'produtos que a Casa Prática vende (Aspirador, Progressiva). ' +
      'Não é vitrine pública da Casa Prática e o nome não aparece ' +
      'no site dela. Só o Renato vende por enquanto.' },
  { nome: 'InvistaTop01', url: 'https://invista.top',
    plataforma: 'wix', estado: 'ativa',
    relacao: 'sistema ligado à loja 8 (invista.top Wix) e ao ' +
      'departamento Imóveis (loja 6)',
    observacao: 'Sistema próprio de imóveis ligado ao site Wix ' +
      'invista.top (loja 8) e ao Neon invista-top; Admin em ' +
      'https://invistatop01.linkportal.workers.dev/admin.html.' },
];

function dadosInventario(item) {
  return { inventario13: { numero: item.numero, chave: item.chave,
    grupo: item.grupo, papel: item.papel, declarado_em: DECLARADO_EM } };
}

// Confere se o site da Casa Prática já responde (binding quando o
// Worker casapratica01 existir na conta; fetch direto fora dela).
// Nunca finge: sem resposta 2xx/3xx, o canal fica a_criar.
async function siteCasaPraticaNoAr(env, fetchImpl) {
  const binding = env && env.API_CASAPRATICA01;
  const buscar = binding && typeof binding.fetch === 'function'
    ? (u) => binding.fetch(u)
    : (fetchImpl || (typeof fetch !== 'undefined' ? fetch : null));
  if (!buscar) return { no_ar: false, detalhe: 'sem fetch disponível' };
  try {
    const r = await buscar(SITE_CASA_PRATICA);
    const status = r && r.status;
    return { no_ar: status >= 200 && status < 400, status,
      via: binding ? 'binding API_CASAPRATICA01' : 'fetch direto',
      detalhe: 'HTTP ' + status };
  } catch (e) {
    return { no_ar: false, detalhe: e.message };
  }
}

function criarInventarioLojas(deps) {
  const sql = deps.sql;
  const fetchImpl = deps.fetchImpl;
  const json = (status, corpo) => new Response(JSON.stringify(corpo), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' } });
  const erro = (status, msg) => Object.assign(new Error(msg), { status });
  function exigirAdmin(req, env) {
    if (!env.ADMIN_TOKEN) throw erro(503, 'ADMIN_TOKEN não configurado');
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cab || cab !== env.ADMIN_TOKEN)
      throw erro(401, 'Inventário de lojas exige Admin: em ' +
        'desenvolvimento a tela abre sozinha com acesso direto; em ' +
        'produção, token do Admin (letra A).');
  }

  async function salvarLoja(env, existente, campos, dadosNovos) {
    const dados = Object.assign({}, (existente && existente.dados) || {},
      dadosNovos);
    if (existente) {
      const upd = await sql(env,
        `update lojas set nome=$2, tipo=$3, url=$4, plataforma=$5,
           estado=$6, observacao=$7, dados=$8::jsonb, atualizado_em=now()
         where id=$1 returning *`,
        [existente.id, campos.nome, campos.tipo, campos.url,
         campos.plataforma, campos.estado, campos.observacao,
         JSON.stringify(dados)]);
      return upd[0];
    }
    const ins = await sql(env,
      `insert into lojas (nome, tipo, url, plataforma, estado,
         observacao, dados)
       values ($1,$2,$3,$4,$5,$6,$7::jsonb) returning *`,
      [campos.nome, campos.tipo, campos.url, campos.plataforma,
       campos.estado, campos.observacao, JSON.stringify(dados)]);
    return ins[0];
  }

  // Canal de site ligado a uma loja do inventário (upsert por
  // loja+tipo ou pelo nome já cadastrado; estado só muda quando o
  // chamador passa estadoNovo — canal social nunca é tocado aqui).
  async function salvarCanalSite(env, canais, opcoes) {
    const existente = canais.find((c) =>
      (String(c.loja_id) === String(opcoes.lojaId) &&
        c.tipo === 'site') ||
      (opcoes.nomesAntigos || []).some((n) =>
        String(c.nome).toLowerCase() === n.toLowerCase()));
    const dados = Object.assign({}, (existente && existente.dados) || {},
      opcoes.dados || {});
    // Conferência que falhou não rebaixa canal já vinculado (a
    // leitura entre workers.dev sem binding pode falhar com o site
    // no ar); o detalhe da conferência fica em dados.
    const estado = (opcoes.estadoNovo === 'a_criar' && existente &&
        existente.estado === 'vinculado')
      ? 'vinculado'
      : opcoes.estadoNovo || (existente && existente.estado) ||
        'a_cadastrar';
    if (existente) {
      const upd = await sql(env,
        `update canais set nome=$2, loja_id=$3, url=$4, estado=$5,
           observacao=$6, dados=$7::jsonb, atualizado_em=now()
         where id=$1 returning *`,
        [existente.id, opcoes.nome, opcoes.lojaId, opcoes.url, estado,
         opcoes.observacao, JSON.stringify(dados)]);
      Object.assign(existente, upd[0]);
      return upd[0];
    }
    const ins = await sql(env,
      `insert into canais (nome, tipo, grupo, loja_id, url, papel,
         estado, observacao, dados)
       values ($1,'site','sites',$2,$3,'principal',$4,$5,$6::jsonb)
       returning *`,
      [opcoes.nome, opcoes.lojaId, opcoes.url, estado,
       opcoes.observacao, JSON.stringify(dados)]);
    if (!canais.some((c) => String(c.id) === String(ins[0].id)))
      canais.push(ins[0]);
    return ins[0];
  }

  // Liga um canal já existente a uma loja (só loja_id; estado e
  // resto ficam como estão — ex.: Facebook em_recurso não muda).
  async function ligarCanalALoja(env, canal, lojaId) {
    if (!canal || String(canal.loja_id) === String(lojaId)) return canal;
    const upd = await sql(env,
      `update canais set loja_id=$2, atualizado_em=now()
       where id=$1 returning *`, [canal.id, lojaId]);
    Object.assign(canal, upd[0]);
    return upd[0];
  }

  async function registrar(env) {
    const lojasAntes = await sql(env, 'select * from lojas order by id', []);
    const canais = await sql(env, 'select * from canais order by id', []);
    const porChave = {};
    const porNome = {};
    for (const l of lojasAntes) {
      const inv = l.dados && l.dados.inventario13;
      if (inv && inv.chave) porChave[inv.chave] = l;
      porNome[String(l.nome).toLowerCase()] = l;
    }
    const site = await siteCasaPraticaNoAr(env, fetchImpl);
    const registradas = [];
    const lojaPorChave = {};
    for (const item of INVENTARIO13) {
      const existente = porChave[item.chave] ||
        porNome[item.nome.toLowerCase()] || null;
      const salva = await salvarLoja(env, existente, item,
        dadosInventario(item));
      lojaPorChave[item.chave] = salva;
      registradas.push({ numero: item.numero, id: salva.id,
        nome: salva.nome, grupo: item.grupo, url: salva.url,
        estado: salva.estado, criada: !existente });
    }
    const relacionados = [];
    const lojaRelacionada = {};
    for (const rel of RELACIONADOS) {
      const existente = porNome[rel.nome.toLowerCase()] || null;
      if (!existente) { // não inventa sistema que sumiu; só relata
        relacionados.push({ nome: rel.nome, existe: false });
        continue;
      }
      const salva = await salvarLoja(env, existente,
        { nome: existente.nome, tipo: existente.tipo, url: rel.url,
          plataforma: rel.plataforma, estado: rel.estado,
          observacao: rel.observacao },
        { relacao_inventario: rel.relacao });
      lojaRelacionada[rel.nome] = salva;
      relacionados.push({ nome: salva.nome, id: salva.id, existe: true,
        relacao: rel.relacao });
    }

    // Canais de site das lojas Wix + site novo da Casa Prática.
    const casa = lojaPorChave['casa-pratica'];
    const canalSiteCasa = await salvarCanalSite(env, canais, {
      lojaId: casa.id, nome: 'Casa Prática — Site',
      nomesAntigos: ['Casa Prática — Site', 'Site Casa Prática'],
      url: SITE_CASA_PRATICA,
      // No ar = vinculado; fora do ar fica a_criar (sem fingir) e
      // rodar o registro de novo depois da publicação vincula.
      estadoNovo: site.no_ar ? 'vinculado' : 'a_criar',
      observacao: 'Site próprio da Casa Prática (casapratica01, ' +
        'landing/promoção). Substitui o endereço antigo da página de ' +
        'vendas da plataforma. ' + (site.no_ar
          ? 'Site respondendo (' + site.detalhe + ').'
          : 'Site ainda não respondia na última conferência (' +
            site.detalhe + '); registrar de novo depois de publicar ' +
            'vincula o canal.'),
      dados: { site_loja: true, origem_interna: 'Logzz02',
        vitrine_sem_nome_da_plataforma: true,
        ultima_conferencia_site: site },
    });
    const canaisWix = [];
    const wix = [
      ['wix-invista-top', 'invista.top (Wix)', ['invista.top (Wix)'],
        'https://invista.top', null,
        'Vitrine Wix do InvistaTop01 (loja 8 do inventário).'],
      ['wix-olxshop', 'olxshop.net.br (Wix)',
        ['Site Wix 2 — olxshop', 'Site Wix 2', 'olxshop.net.br (Wix)'],
        'https://olxshop.net.br', null,
        'Site Wix olxshop.net.br (loja 9 do inventário); endereço ' +
          'declarado 29/12/2026, ainda a conferir no ar.'],
      ['wix-3-vazia', 'Wix 3 (vazia)', ['Site Wix 3', 'Wix 3 (vazia)'],
        '', null,
        'Site Wix vazio (loja 10 do inventário): sem nada feito, ' +
          'sem endereço declarado.'],
      ['wix-4-vazia', 'Wix 4 (vazia)', ['Site Wix 4', 'Wix 4 (vazia)'],
        '', null,
        'Site Wix vazio (loja 11 do inventário): sem nada feito, ' +
          'sem endereço declarado.'],
    ];
    for (const [chave, nome, nomesAntigos, url, estadoNovo, obs] of wix) {
      const canal = await salvarCanalSite(env, canais, {
        lojaId: lojaPorChave[chave].id, nome, nomesAntigos, url,
        estadoNovo, observacao: obs,
        dados: { site_loja: true } });
      canaisWix.push({ nome: canal.nome, id: canal.id,
        loja_id: canal.loja_id, url: canal.url, estado: canal.estado });
    }
    // Canais que já existiam sem loja: só ligar à loja certa.
    const ligacoes = [];
    const ligar = async (predicado, loja, rotulo) => {
      const canal = canais.find(predicado);
      if (!canal || !loja) return;
      await ligarCanalALoja(env, canal, loja.id);
      ligacoes.push({ canal: canal.nome, loja: rotulo,
        estado: canal.estado });
    };
    // Casa Prática: redes dela (inclusive reservas antigas sem
    // loja_id). Estado NÃO muda — Facebook segue em_recurso.
    for (const canal of canais.filter((c) =>
        c.grupo === 'redes_sociais' &&
        String(c.nome).toLowerCase().startsWith('casa prática')))
      await ligar((c) => c.id === canal.id, casa, 'Casa Prática');
    if (lojaRelacionada.Logzz02)
      await ligar((c) => c.nome === 'Logzz', lojaRelacionada.Logzz02,
        'Logzz02 (plataforma interna)');
    if (lojaRelacionada.Motos03)
      await ligar((c) => c.nome === 'Wix (lojas Motos03)',
        lojaRelacionada.Motos03, 'Motos03');

    const facebook = canais.find((c) => c.tipo === 'facebook' &&
      String(c.nome).toLowerCase().startsWith('casa prática'));
    return { ok: true, total_inventario: registradas.length,
      lojas: registradas, relacionados,
      site_casa_pratica: { url: SITE_CASA_PRATICA, no_ar: site.no_ar,
        detalhe: site.detalhe, canal_id: canalSiteCasa.id,
        canal_estado: canalSiteCasa.estado },
      canais_wix: canaisWix, ligacoes,
      facebook_casa_pratica: facebook
        ? { id: facebook.id, estado: facebook.estado } : null,
      mensagem: 'Inventário das 13 lojas registrado (idempotente: ' +
        'rodar de novo atualiza sem duplicar). Motos03, Logzz02 e ' +
        'InvistaTop01 seguem como sistemas relacionados, sem contar ' +
        'nas 13. Nada foi apagado nem postado.' };
  }

  async function listar(env) {
    const lojas = await sql(env, 'select * from lojas order by id', []);
    const inventario = lojas
      .filter((l) => l.dados && l.dados.inventario13)
      .sort((a, b) => a.dados.inventario13.numero -
        b.dados.inventario13.numero)
      .map((l) => ({ numero: l.dados.inventario13.numero, id: l.id,
        nome: l.nome, grupo: l.dados.inventario13.grupo,
        papel: l.dados.inventario13.papel, tipo: l.tipo, url: l.url,
        plataforma: l.plataforma, estado: l.estado,
        observacao: l.observacao }));
    const relacionados = lojas
      .filter((l) => !(l.dados && l.dados.inventario13))
      .map((l) => ({ id: l.id, nome: l.nome, url: l.url,
        plataforma: l.plataforma, estado: l.estado,
        relacao: (l.dados && l.dados.relacao_inventario) || '',
        observacao: l.observacao }));
    const grupos = {};
    for (const l of inventario) {
      grupos[l.grupo] = grupos[l.grupo] || [];
      grupos[l.grupo].push(l);
    }
    return { ok: true, total: inventario.length, esperado: 13,
      grupos, lojas: inventario, relacionados,
      site_casa_pratica: SITE_CASA_PRATICA };
  }

  async function tratar(req, env) {
    const caminho = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    if (!caminho.startsWith('/api/dinka02/inventario-lojas')) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      exigirAdmin(req, env);
      if (caminho === '/api/dinka02/inventario-lojas' &&
          req.method === 'GET')
        return json(200, await listar(env));
      if (caminho === '/api/dinka02/inventario-lojas/registrar' &&
          req.method === 'POST')
        return json(200, await registrar(env));
      throw erro(404, 'Rota de inventário desconhecida: ' + caminho);
    } catch (e) {
      return json(e.status || 500, { erro: e.message });
    }
  }
  return { tratar, registrar, listar };
}


return { criarInventarioLojas };
})();
const __conta = (() => {
// Dinka02 — absorção final do Dinka01 (antes Nexo), 27/12/2026:
// usuários/perfis/sessões com login seguro (PBKDF2-SHA256 via WebCrypto,
// igual Node e Worker; cookie HttpOnly, token de sessão só como hash),
// marca/settings personalizáveis, atalhos por usuário, notificações e
// CRUD MANUAL de vendas/compras/categorias/contatos sobre as tabelas que
// o Dinka02 já tem (pedidos/compras/categorias/inbox_contatos, fonte
// 'manual' — registro sincronizado de loja não é editado/apagado aqui).
// Sem senha padrão e sem senha no código: o primeiro usuário nasce com o
// token Admin existente (letra A) e a senha que o Renato definir na tela.
// Nenhuma resposta devolve hash de senha nem token de sessão.
'use strict';

const SQL_CONTA = `
create table if not exists usuarios (
  id bigint generated always as identity primary key,
  nome text not null,
  email text not null unique,
  senha_hash text not null,
  perfil text not null default 'usuario' check (perfil in ('admin','usuario')),
  ativo boolean not null default true,
  precisa_trocar boolean not null default false,
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
create table if not exists sessoes (
  id bigint generated always as identity primary key,
  token_hash text not null unique,
  usuario_id bigint not null references usuarios(id) on delete cascade,
  expira_em bigint not null,
  criado_em timestamptz default now()
);
create index if not exists sessoes_usuario_idx on sessoes (usuario_id);
create table if not exists preferencias (
  chave text primary key,
  valor jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz default now()
);
create table if not exists notificacoes (
  id bigint generated always as identity primary key,
  texto text not null,
  icone text not null default 'sino',
  lida boolean not null default false,
  usuario_id bigint references usuarios(id) on delete cascade,
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz default now()
);
create index if not exists notificacoes_lida_idx on notificacoes (lida, id desc);
create table if not exists auditoria (
  id bigint generated always as identity primary key,
  acao text not null,
  detalhe text not null default '',
  ator text not null default 'Admin',
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz default now()
);
`;

const COOKIE = 'dinka02_session';
const SESSAO_MS = 7 * 24 * 60 * 60 * 1000;
// Todas as telas do menu lateral (1.4.0): atalho pode ser qualquer
// uma, inclusive Gestão e as telas Motos03 — antes a lista parava
// em 17 e o atalho dessas telas era recusado.
const TELAS = ['dashboard', 'lojas', 'marketplaces', 'produtos',
  'gestao', 'impostos', 'custos', 'cupons', 'blog', 'seo',
  'indicacoes', 'concorrentes', 'prospeccao', 'lembretes',
  'tarefas_crm', 'crm', 'erp', 'relatorio', 'financeiro',
  'importacoes', 'manual', 'orquestrador', 'calendario', 'canais', 'contencao',
  'inbox', 'assistente', 'auditoria', 'backup', 'configuracoes',
  'admin'];
const ATALHOS_PADRAO = ['dashboard', 'produtos', 'orquestrador', 'inbox'];
const MARCA_PADRAO = { nome: 'Dinka02', nome_completo: 'Dinka02 — orquestração',
  slogan: 'Orquestração das suas lojas, marketplaces, CRM, ERP e publicações — num lugar só.',
  sigla: 'D2', cor: '#ffb020', cor_escura: '#b97a00' };
const ESTADOS_VENDA = ['novo', 'confirmado', 'preparacao', 'enviado',
  'entregue', 'cancelado'];
const ESTADOS_COMPRA = ['rascunho', 'pedida', 'aguardando', 'transito',
  'parcial', 'recebida', 'cancelada'];
const CHAVES_SETTINGS = ['marca', 'geral', 'notificacoes'];

// ---------- lógica pura (testável sem banco) ----------
function texto(v, max) {
  return String(v == null ? '' : v).trim().slice(0, max || 200);
}
function numero(v) {
  const n = Number(String(v == null ? '' : v).replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}
function emailValido(e) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || ''));
}
function corValida(c, padrao) {
  return /^#[0-9a-fA-F]{6}$/.test(String(c || '')) ? String(c) : padrao;
}
function validarMarca(d) {
  d = d || {};
  const nome = texto(d.nome || d.name, 60);
  if (!nome) throw Object.assign(
    new Error('Informe o nome curto da marca'), { status: 400 });
  return {
    nome,
    nome_completo: texto(d.nome_completo || d.fullName, 120) || nome,
    slogan: texto(d.slogan || d.tagline, 200),
    sigla: (texto(d.sigla || d.initials, 4) || nome.slice(0, 2)).toUpperCase(),
    cor: corValida(d.cor || d.accent, MARCA_PADRAO.cor),
    cor_escura: corValida(d.cor_escura || d.accentDark, MARCA_PADRAO.cor_escura),
  };
}
function validarAtalhos(lista) {
  if (!Array.isArray(lista)) throw Object.assign(
    new Error('Atalhos precisam ser uma lista de telas'), { status: 400 });
  const limpos = [];
  for (const id of lista) {
    const tela = texto(id, 40);
    if (!TELAS.includes(tela)) throw Object.assign(
      new Error('Tela desconhecida nos atalhos: ' + tela), { status: 400 });
    if (!limpos.includes(tela)) limpos.push(tela);
  }
  return limpos.slice(0, 12);
}
function validarSettings(d) {
  d = d || {};
  const saida = {};
  for (const [chave, valor] of Object.entries(d)) {
    if (!CHAVES_SETTINGS.includes(chave)) throw Object.assign(
      new Error('Configuração não permitida aqui: ' + chave +
        ' (chaves/segredos ficam só na tela Admin A–F)'), { status: 400 });
    if (chave === 'marca') saida.marca = validarMarca(valor);
    else if (valor && typeof valor === 'object' && !Array.isArray(valor)) {
      const limpo = {};
      for (const [k, v] of Object.entries(valor)) {
        if (/secret|token|senha|password|api[_-]?key|chave/i.test(k))
          throw Object.assign(new Error(
            'Segredo não mora em configurações: ' + k), { status: 400 });
        limpo[texto(k, 60)] = typeof v === 'boolean' ? v : texto(v, 200);
      }
      saida[chave] = limpo;
    } else throw Object.assign(
      new Error('Configuração ' + chave + ' precisa ser um objeto'),
      { status: 400 });
  }
  if (!Object.keys(saida).length) throw Object.assign(
    new Error('Nada para salvar nas configurações'), { status: 400 });
  return saida;
}
function validarUsuario(d, exigirSenha) {
  d = d || {};
  const nome = texto(d.nome || d.name, 120);
  const email = texto(d.email, 160).toLowerCase();
  if (!nome) throw Object.assign(
    new Error('Informe o nome do usuário'), { status: 400 });
  if (!emailValido(email)) throw Object.assign(
    new Error('Informe um e-mail válido'), { status: 400 });
  const senha = String(d.senha || d.password || d.nova_senha || '');
  if ((exigirSenha || senha) && senha.length < 8) throw Object.assign(
    new Error('A senha precisa ter ao menos 8 caracteres'), { status: 400 });
  return { nome, email, senha,
    perfil: (d.perfil || d.role) === 'admin' ? 'admin' : 'usuario',
    ativo: d.ativo !== false && d.active !== false };
}
function validarVenda(d) {
  d = d || {};
  const cliente = texto(d.cliente_nome || d.cliente, 160);
  if (!cliente) throw Object.assign(
    new Error('Informe o nome do cliente da venda manual'), { status: 400 });
  const valor = numero(d.valor);
  if (!(valor > 0)) throw Object.assign(
    new Error('Informe o valor da venda (maior que zero)'), { status: 400 });
  const estado = texto(d.estado || d.status || 'novo', 30)
    .toLowerCase().replace(/\s+/g, '_');
  if (!ESTADOS_VENDA.includes(estado)) throw Object.assign(
    new Error('Estado da venda precisa ser: ' + ESTADOS_VENDA.join(', ')),
    { status: 400 });
  return { cliente_nome: cliente, valor, estado,
    canal: texto(d.canal, 80) || 'manual',
    comissao: numero(d.comissao),
    produto_id: parseInt(d.produto_id, 10) || null,
    quantidade: Math.max(1, parseInt(d.quantidade, 10) || 1),
    pagamento: texto(d.pagamento, 60),
    data: texto(d.data, 10) || null,
    observacao: texto(d.observacao, 500) };
}
function validarCompra(d) {
  d = d || {};
  const fornecedor = texto(d.fornecedor, 160);
  if (!fornecedor) throw Object.assign(
    new Error('Informe o fornecedor da compra manual'), { status: 400 });
  const quantidade = Math.max(1, parseInt(d.quantidade, 10) || 1);
  const custo = numero(d.custo_unitario != null ? d.custo_unitario : d.custo);
  const valor = numero(d.valor) || Math.round(quantidade * custo * 100) / 100;
  if (!(valor > 0)) throw Object.assign(
    new Error('Informe o valor total ou o custo unitário da compra'),
    { status: 400 });
  const estado = texto(d.estado || d.status || 'pedida', 30)
    .toLowerCase().replace(/\s+/g, '_')
    .replace('em_transito', 'transito').replace('recebido', 'recebida');
  if (!ESTADOS_COMPRA.includes(estado)) throw Object.assign(
    new Error('Estado da compra precisa ser: ' + ESTADOS_COMPRA.join(', ')),
    { status: 400 });
  return { fornecedor, quantidade, custo_unitario: custo, valor, estado,
    produto_id: parseInt(d.produto_id, 10) || null,
    produto_nome: texto(d.produto_nome || d.produto, 200),
    prevista_em: texto(d.prevista_em || d.previsao, 10) || null,
    observacao: texto(d.observacao, 500) };
}
function validarCategoria(d) {
  d = d || {};
  const nome = texto(d.nome || d.name, 120);
  if (!nome) throw Object.assign(
    new Error('Informe o nome da categoria'), { status: 400 });
  return { nome,
    departamento: texto(d.departamento, 120),
    cor: corValida(d.cor || d.color, MARCA_PADRAO.cor),
    pai: texto(d.pai || d.categoria_pai, 120),
    ativo: d.ativo !== false };
}
function normalizarTelefone(v) {
  let digitos = String(v || '').replace(/\D/g, '');
  if (digitos.startsWith('00')) digitos = digitos.slice(2);
  if (digitos && !digitos.startsWith('55') && digitos.length <= 11)
    digitos = '55' + digitos;
  return digitos.slice(0, 15);
}
function validarContato(d) {
  d = d || {};
  const nome = texto(d.nome || d.name, 160);
  if (!nome) throw Object.assign(
    new Error('Informe o nome do contato'), { status: 400 });
  const email = texto(d.email, 160).toLowerCase();
  if (email && !emailValido(email)) throw Object.assign(
    new Error('E-mail do contato inválido'), { status: 400 });
  return { nome, email, telefone: normalizarTelefone(d.telefone || d.phone),
    empresa: texto(d.empresa || d.company, 160),
    tipo: ['Cliente', 'Lead', 'Fornecedor'].includes(d.tipo) ? d.tipo : 'Cliente',
    situacao: texto(d.situacao || d.status, 40) || 'Ativo',
    cidade: texto(d.cidade || d.city, 120),
    tags: texto(Array.isArray(d.tags) ? d.tags.join(', ') : d.tags, 300) };
}

// ---------- senhas/sessões (WebCrypto, padrão Dinka01) ----------
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function derivar(senha, salt, iteracoes) {
  const chave = await crypto.subtle.importKey('raw',
    new TextEncoder().encode(String(senha)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: iteracoes, hash: 'SHA-256' }, chave, 256);
  return new Uint8Array(bits);
}
async function novaSenhaHash(senha) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivar(senha, salt, 100000);
  return 'pbkdf2$100000$' + b64(salt) + '$' + b64(hash);
}
async function conferirSenhaHash(guardado, senha) {
  if (!guardado || !String(guardado).startsWith('pbkdf2$')) return false;
  const [, iter, saltB64, hashB64] = String(guardado).split('$');
  const calc = await derivar(senha, deB64(saltB64), parseInt(iter, 10) || 100000);
  const esperado = deB64(hashB64);
  if (calc.length !== esperado.length) return false;
  let dif = 0;
  for (let i = 0; i < calc.length; i++) dif |= calc[i] ^ esperado[i];
  return dif === 0;
}
async function sha256Hex(texto2) {
  const h = await crypto.subtle.digest('SHA-256',
    new TextEncoder().encode(texto2));
  return [...new Uint8Array(h)]
    .map((b) => b.toString(16).padStart(2, '0')).join('');
}
function tokenAleatorio() {
  return [...crypto.getRandomValues(new Uint8Array(32))]
    .map((b) => b.toString(16).padStart(2, '0')).join('');
}
const publico = (u) => ({ id: Number(u.id), nome: u.nome, email: u.email,
  perfil: u.perfil, ativo: u.ativo !== false,
  precisa_trocar: !!u.precisa_trocar,
  criado_em: u.criado_em || null });

function criarConta(deps) {
  const sql = deps.sql;
  const acessoModo = deps.acesso || null; // acesso direto/produção
  let schemaPronto = false;
  async function garantirSchema(env) {
    if (schemaPronto) return;
    for (const comando of SQL_CONTA.split(/;\s*\n/)
        .map((s) => s.trim()).filter(Boolean))
      await sql(env, comando, []);
    schemaPronto = true;
  }
  function json(status, corpo, extra) {
    return new Response(JSON.stringify(corpo), {
      status,
      headers: Object.assign({
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers':
          'Content-Type, Authorization, X-Admin-Token, X-Requested-With',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      }, extra || {}),
    });
  }
  const erro = (status, msg) => Object.assign(new Error(msg), { status });
  function ehTokenAdmin(req, env) {
    if (!env.ADMIN_TOKEN) return false;
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    return cab !== '' && cab === env.ADMIN_TOKEN;
  }
  function cookies(req) {
    const out = {};
    for (const parte of (req.headers.get('cookie') || '').split(';')) {
      const i = parte.indexOf('=');
      if (i > 0) out[parte.slice(0, i).trim()] =
        decodeURIComponent(parte.slice(i + 1).trim());
    }
    return out;
  }
  async function usuarioDaSessao(req, env) {
    const token = cookies(req)[COOKIE];
    if (!token || !env.DATABASE_URL) return null;
    const rows = await sql(env,
      `select u.id, u.nome, u.email, u.perfil, u.ativo, u.precisa_trocar
         from sessoes s join usuarios u on u.id = s.usuario_id
        where s.token_hash = $1 and s.expira_em > $2`,
      [await sha256Hex(token), Date.now()]);
    const u = rows[0];
    return u && u.ativo !== false ? u : null;
  }
  // Acesso: token Admin (letra A) OU sessão. Escrita com cookie exige
  // X-Requested-With (CSRF, igual Dinka01); token Admin dispensa.
  async function acesso(req, env, nivel) {
    const tokenAdmin = ehTokenAdmin(req, env);
    const usuario = tokenAdmin ? null : await usuarioDaSessao(req, env);
    // Acesso direto de desenvolvimento (padrão 27/12/2026): vale como
    // Admin para trabalhar; em produção não vale. Gerenciar usuários
    // e trocar senha continuam exigindo token/senha real (abaixo).
    const desenvolvimento = !tokenAdmin && !usuario && acessoModo
      ? await acessoModo.ehDesenvolvimento(req, env).catch(() => false)
      : false;
    const ehAdmin = tokenAdmin || desenvolvimento ||
      (usuario && usuario.perfil === 'admin');
    if (nivel === 'admin' && !ehAdmin)
      throw erro(401, 'Exige token Admin (letra A) ou login de administrador');
    if (nivel === 'logado' && !tokenAdmin && !usuario && !desenvolvimento)
      throw erro(401, 'Faça login ou cole o token Admin na tela Admin');
    if (usuario && !tokenAdmin &&
        ['POST', 'PUT', 'DELETE'].includes(req.method) &&
        req.headers.get('x-requested-with') !== 'XMLHttpRequest')
      throw erro(403, 'Requisição não autorizada (CSRF)');
    return { tokenAdmin, usuario, ehAdmin, desenvolvimento,
      ator: usuario ? usuario.nome
        : (desenvolvimento ? 'Desenvolvimento' : 'Admin (token)') };
  }
  async function auditar(env, ator, acao, detalhe) {
    try {
      await sql(env,
        'insert into auditoria (acao, detalhe, ator) values ($1,$2,$3)',
        [acao, detalhe || '', ator || 'Admin']);
    } catch { /* auditoria nunca derruba a operação */ }
  }
  async function notificar(env, texto2, icone) {
    try {
      await sql(env,
        'insert into notificacoes (texto, icone) values ($1,$2)',
        [texto2, icone || 'sino']);
    } catch { /* notificação nunca derruba a operação */ }
  }
  async function lerPreferencia(env, chave) {
    const rows = await sql(env,
      'select valor from preferencias where chave = $1', [chave]);
    return rows.length ? rows[0].valor : null;
  }
  async function gravarPreferencia(env, chave, valor) {
    await sql(env,
      `insert into preferencias (chave, valor) values ($1, $2::jsonb)
       on conflict (chave) do update set valor = excluded.valor,
         atualizado_em = now()`,
      [chave, JSON.stringify(valor)]);
  }
  async function marcaAtual(env) {
    const guardada = env.DATABASE_URL
      ? await lerPreferencia(env, 'marca').catch(() => null) : null;
    return Object.assign({}, MARCA_PADRAO, guardada || {});
  }

  async function tratar(req, env) {
    const url = new URL(req.url);
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    const base = '/api/dinka02/';
    const ehConta = caminho.startsWith(base + 'login') ||
      caminho.startsWith(base + 'logout') ||
      caminho.startsWith(base + 'me') ||
      caminho.startsWith(base + 'usuarios') ||
      caminho.startsWith(base + 'redefinir-senha') ||
      caminho.startsWith(base + 'trocar-senha') ||
      caminho.startsWith(base + 'marca') ||
      caminho.startsWith(base + 'configuracoes') ||
      caminho.startsWith(base + 'atalhos') ||
      caminho.startsWith(base + 'notificacoes') ||
      caminho.startsWith(base + 'manual/');
    if (!ehConta) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      const corpo = req.method === 'GET' ? {} :
        await req.json().catch(() => ({}));
      const q = url.searchParams;

      // Marca é identidade visual pública (sem segredo): leitura livre
      // para a tela pintar nome/cor antes do login. Escrita só Admin.
      if (caminho === base + 'marca' && req.method === 'GET') {
        // Sem DDL em rota pública: tabela ainda inexistente cai no padrão.
        return json(200, { marca: await marcaAtual(env) });
      }

      await garantirSchema(env);

      // ---- login / logout / me ----
      if (caminho === base + 'login' && req.method === 'POST') {
        const email = texto(corpo.email, 160).toLowerCase();
        const rows = await sql(env,
          'select * from usuarios where email = $1', [email]);
        const achado = rows[0];
        if (achado && achado.precisa_trocar)
          throw erro(403, 'Primeiro acesso: defina a senha com o token ' +
            'Admin (letra A) na tela Usuários e Acesso.');
        if (!achado ||
            !(await conferirSenhaHash(achado.senha_hash,
              corpo.senha || corpo.password || '')))
          throw erro(401, 'E-mail ou senha incorretos.');
        if (achado.ativo === false) throw erro(403, 'Usuário desativado.');
        const token = tokenAleatorio();
        await sql(env,
          'insert into sessoes (token_hash, usuario_id, expira_em) values ($1,$2,$3)',
          [await sha256Hex(token), achado.id, Date.now() + SESSAO_MS]);
        await auditar(env, achado.nome, 'auth.login', achado.email);
        const seguro = url.protocol === 'https:' ? '; Secure' : '';
        return json(200, { ok: true, usuario: publico(achado) }, {
          'Set-Cookie': COOKIE + '=' + token +
            '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
            Math.floor(SESSAO_MS / 1000) + seguro });
      }
      if (caminho === base + 'logout' && req.method === 'POST') {
        const token = cookies(req)[COOKIE];
        if (token)
          await sql(env, 'delete from sessoes where token_hash = $1',
            [await sha256Hex(token)]);
        return json(200, { ok: true }, {
          'Set-Cookie': COOKIE +
            '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
      }
      if (caminho === base + 'me' && req.method === 'GET') {
        const usuario = await usuarioDaSessao(req, env);
        const desenvolvimento = !usuario && acessoModo
          ? await acessoModo.ehDesenvolvimento(req, env).catch(() => false)
          : false;
        return json(200, { usuario: usuario ? publico(usuario) : null,
          token_admin: ehTokenAdmin(req, env), desenvolvimento });
      }

      // ---- primeiro usuário / redefinir senha com token Admin ----
      if (caminho === base + 'redefinir-senha' && req.method === 'POST') {
        if (!ehTokenAdmin(req, env))
          throw erro(401, 'Token Admin (letra A) ausente ou inválido');
        const email = texto(corpo.email, 160).toLowerCase();
        const senha = String(corpo.nova_senha || corpo.senha || '');
        if (!emailValido(email) || senha.length < 8)
          throw erro(400,
            'Informe e-mail válido e nova senha com ao menos 8 caracteres');
        const hash = await novaSenhaHash(senha);
        const rows = await sql(env,
          `update usuarios set senha_hash = $2, precisa_trocar = false,
             atualizado_em = now() where email = $1
           returning id, nome, email, perfil, ativo, precisa_trocar, criado_em`,
          [email, hash]);
        let usuario = rows[0];
        if (!usuario) {
          // Bootstrap: ainda não existe usuário com esse e-mail — nasce
          // administrador com a senha que o Renato acabou de definir.
          const nome = texto(corpo.nome, 120);
          if (!nome) throw erro(404, 'Usuário não encontrado: ' + email +
            '. Para criar o primeiro, informe também o nome.');
          const criados = await sql(env,
            `insert into usuarios (nome, email, senha_hash, perfil)
             values ($1,$2,$3,'admin')
             returning id, nome, email, perfil, ativo, precisa_trocar, criado_em`,
            [nome, email, hash]);
          usuario = criados[0];
        }
        await sql(env, 'delete from sessoes where usuario_id = $1',
          [usuario.id]);
        await auditar(env, 'Admin (token)', 'auth.senha.redefinir',
          usuario.email);
        return json(200, { ok: true, usuario: publico(usuario),
          mensagem: 'Senha definida. Entre pela tela Usuários e Acesso.' });
      }
      if (caminho === base + 'trocar-senha' && req.method === 'POST') {
        const ac = await acesso(req, env, 'logado');
        if (!ac.usuario)
          throw erro(400, 'Troca de senha é do usuário logado; com token ' +
            'Admin use redefinir-senha');
        const rows = await sql(env,
          'select * from usuarios where id = $1', [ac.usuario.id]);
        if (!(await conferirSenhaHash(rows[0].senha_hash,
            corpo.senha_atual || corpo.current || '')))
          throw erro(400, 'Senha atual incorreta.');
        const nova = String(corpo.nova_senha || corpo.password || '');
        if (nova.length < 8)
          throw erro(400, 'A nova senha deve ter ao menos 8 caracteres.');
        await sql(env,
          `update usuarios set senha_hash = $2, precisa_trocar = false,
             atualizado_em = now() where id = $1`,
          [ac.usuario.id, await novaSenhaHash(nova)]);
        await auditar(env, ac.ator, 'auth.senha.trocar', ac.usuario.email);
        return json(200, { ok: true, mensagem: 'Senha alterada.' });
      }

      // ---- usuários (só Admin; hash nunca sai) ----
      const mUsuario = caminho.match(/^\/api\/dinka02\/usuarios(?:\/(\d+))?$/);
      if (mUsuario) {
        const ac = await acesso(req, env, 'admin');
        if (ac.desenvolvimento)
          throw erro(403, 'Gerenciar usuários exige token Admin (letra A) ' +
            'ou login de administrador com senha — o acesso direto de ' +
            'desenvolvimento não faz isso.');
        const id = mUsuario[1] ? Number(mUsuario[1]) : null;
        if (req.method === 'GET' && !id) {
          const rows = await sql(env,
            `select id, nome, email, perfil, ativo, precisa_trocar, criado_em
               from usuarios order by id`, []);
          return json(200, { usuarios: rows.map(publico),
            total: rows.length });
        }
        if (req.method === 'POST' && !id) {
          const u = validarUsuario(corpo, true);
          const existe = await sql(env,
            'select id from usuarios where email = $1', [u.email]);
          if (existe.length) throw erro(409, 'E-mail já cadastrado.');
          const rows = await sql(env,
            `insert into usuarios (nome, email, senha_hash, perfil, ativo)
             values ($1,$2,$3,$4,$5)
             returning id, nome, email, perfil, ativo, precisa_trocar, criado_em`,
            [u.nome, u.email, await novaSenhaHash(u.senha), u.perfil, u.ativo]);
          await auditar(env, ac.ator, 'usuario.criar',
            u.email + ' (' + u.perfil + ')');
          return json(201, { ok: true, usuario: publico(rows[0]) });
        }
        if (req.method === 'PUT' && id) {
          const atual = await sql(env,
            'select * from usuarios where id = $1', [id]);
          if (!atual.length) throw erro(404, 'Usuário não encontrado.');
          const u = validarUsuario(Object.assign({}, atual[0], corpo,
            { senha: corpo.senha || corpo.password || '' }), false);
          const outro = await sql(env,
            'select id from usuarios where email = $1 and id <> $2',
            [u.email, id]);
          if (outro.length) throw erro(409, 'E-mail já cadastrado.');
          if (atual[0].perfil === 'admin' &&
              (u.perfil !== 'admin' || !u.ativo)) {
            const admins = await sql(env,
              `select count(*)::int as total from usuarios
                where perfil = 'admin' and ativo`, []);
            if ((admins[0] && admins[0].total) <= 1)
              throw erro(409, 'Não dá para rebaixar/desativar o único ' +
                'administrador ativo.');
          }
          const hash = u.senha ? await novaSenhaHash(u.senha)
            : atual[0].senha_hash;
          const rows = await sql(env,
            `update usuarios set nome=$2, email=$3, senha_hash=$4,
               perfil=$5, ativo=$6, precisa_trocar=false, atualizado_em=now()
             where id=$1
             returning id, nome, email, perfil, ativo, precisa_trocar, criado_em`,
            [id, u.nome, u.email, hash, u.perfil, u.ativo]);
          if (u.senha || !u.ativo)
            await sql(env, 'delete from sessoes where usuario_id = $1', [id]);
          await auditar(env, ac.ator, 'usuario.editar', u.email);
          return json(200, { ok: true, usuario: publico(rows[0]) });
        }
        if (req.method === 'DELETE' && id) {
          if (ac.usuario && Number(ac.usuario.id) === id)
            throw erro(400, 'Você não pode excluir a si mesmo.');
          const atual = await sql(env,
            'select * from usuarios where id = $1', [id]);
          if (!atual.length) throw erro(404, 'Usuário não encontrado.');
          if (atual[0].perfil === 'admin' && atual[0].ativo) {
            const admins = await sql(env,
              `select count(*)::int as total from usuarios
                where perfil = 'admin' and ativo`, []);
            if ((admins[0] && admins[0].total) <= 1)
              throw erro(409, 'Não dá para excluir o único administrador ativo.');
          }
          await sql(env, 'delete from usuarios where id = $1', [id]);
          await auditar(env, ac.ator, 'usuario.excluir', atual[0].email);
          return json(200, { ok: true });
        }
        throw erro(405, 'Método não suportado em usuários');
      }

      // ---- marca / settings ----
      if (caminho === base + 'marca' && req.method === 'PUT') {
        const ac = await acesso(req, env, 'admin');
        const marca = validarMarca(corpo.marca || corpo);
        await gravarPreferencia(env, 'marca', marca);
        await auditar(env, ac.ator, 'marca.salvar', marca.nome);
        return json(200, { ok: true, marca });
      }
      if (caminho === base + 'configuracoes') {
        if (req.method === 'GET') {
          await acesso(req, env, 'logado');
          const [marca, geral, notif] = await Promise.all([
            marcaAtual(env), lerPreferencia(env, 'geral'),
            lerPreferencia(env, 'notificacoes')]);
          return json(200, { configuracoes: {
            marca, geral: geral || { idioma: 'pt-BR', moeda: 'BRL' },
            notificacoes: notif || { mostrar: true } },
            telas: TELAS });
        }
        if (req.method === 'PUT' || req.method === 'POST') {
          const ac = await acesso(req, env, 'admin');
          const limpas = validarSettings(corpo.configuracoes || corpo);
          for (const [chave, valor] of Object.entries(limpas))
            await gravarPreferencia(env, chave, valor);
          await auditar(env, ac.ator, 'configuracoes.salvar',
            Object.keys(limpas).join(', '));
          return json(200, { ok: true, configuracoes: limpas });
        }
      }

      // ---- atalhos (por usuário logado; token Admin = global) ----
      if (caminho === base + 'atalhos') {
        const ac = await acesso(req, env, 'logado');
        const chave = ac.usuario ? 'atalhos:' + ac.usuario.id : 'atalhos:global';
        if (req.method === 'GET') {
          const guardados = await lerPreferencia(env, chave) ||
            (ac.usuario ? await lerPreferencia(env, 'atalhos:global') : null);
          return json(200, { atalhos: guardados || ATALHOS_PADRAO,
            telas: TELAS });
        }
        if (req.method === 'PUT' || req.method === 'POST') {
          const atalhos = validarAtalhos(corpo.atalhos);
          await gravarPreferencia(env, chave, atalhos);
          await auditar(env, ac.ator, 'atalhos.salvar', atalhos.join(', '));
          return json(200, { ok: true, atalhos });
        }
      }

      // ---- notificações ----
      if (caminho.startsWith(base + 'notificacoes')) {
        const ac = await acesso(req, env, 'logado');
        if (caminho === base + 'notificacoes' && req.method === 'GET') {
          const rows = await sql(env,
            `select id, texto, icone, lida, criado_em from notificacoes
              order by id desc limit 100`, []);
          return json(200, { notificacoes: rows,
            nao_lidas: rows.filter((n) => !n.lida).length });
        }
        if (caminho === base + 'notificacoes' && req.method === 'POST') {
          if (!ac.ehAdmin) throw erro(403, 'Criar notificação exige Admin');
          const texto2 = texto(corpo.texto, 300);
          if (!texto2) throw erro(400, 'Informe o texto da notificação');
          const rows = await sql(env,
            `insert into notificacoes (texto, icone) values ($1,$2)
             returning id, texto, icone, lida, criado_em`,
            [texto2, texto(corpo.icone, 30) || 'sino']);
          return json(201, { ok: true, notificacao: rows[0] });
        }
        if (caminho === base + 'notificacoes/marcar-todas-lidas' &&
            req.method === 'POST') {
          await sql(env,
            'update notificacoes set lida = true where not lida', []);
          return json(200, { ok: true });
        }
        const mNotif = caminho.match(
          /^\/api\/dinka02\/notificacoes\/(\d+)(\/lida)?$/);
        if (mNotif && req.method === 'POST' && mNotif[2]) {
          const rows = await sql(env,
            'update notificacoes set lida = true where id = $1 returning id',
            [Number(mNotif[1])]);
          if (!rows.length) throw erro(404, 'Notificação não encontrada');
          return json(200, { ok: true });
        }
        if (mNotif && req.method === 'DELETE' && !mNotif[2]) {
          if (!ac.ehAdmin) throw erro(403, 'Excluir notificação exige Admin');
          const rows = await sql(env,
            'delete from notificacoes where id = $1 returning id',
            [Number(mNotif[1])]);
          if (!rows.length) throw erro(404, 'Notificação não encontrada');
          return json(200, { ok: true });
        }
        throw erro(404, 'Rota de notificações não encontrada: ' + caminho);
      }

      // ---- CRUD manual: vendas / compras / categorias / contatos ----
      const mManual = caminho.match(
        /^\/api\/dinka02\/manual\/(vendas|compras|categorias|contatos)(?:\/(\d+))?$/);
      if (mManual) {
        const recurso = mManual[1];
        const id = mManual[2] ? Number(mManual[2]) : null;
        const ac = await acesso(req, env,
          req.method === 'GET' ? 'logado' : 'admin');
        const busca = texto(q.get('busca'), 120);

        if (recurso === 'vendas') {
          if (req.method === 'GET' && !id) {
            const rows = await sql(env,
              `select id, canal, valor, comissao, estado, fonte, origem_id,
                      produto_id, dados, criado_em, atualizado_em
                 from pedidos
                where ($1 = '' or dados->>'cliente_nome' ilike '%' || $1 || '%'
                       or canal ilike '%' || $1 || '%')
                order by id desc limit 500`, [busca]);
            const manuais = rows.filter((r) => r.fonte === 'manual');
            return json(200, { vendas: rows, manuais: manuais.length,
              estados: ESTADOS_VENDA,
              total_manual: Math.round(manuais
                .filter((r) => r.estado !== 'cancelado')
                .reduce((s, r) => s + numero(r.valor), 0) * 100) / 100 });
          }
          if (req.method === 'POST' && !id) {
            const v = validarVenda(corpo);
            const rows = await sql(env,
              `insert into pedidos (canal, valor, comissao, estado, fonte,
                  produto_id, dados)
               values ($1,$2,$3,$4,'manual',$5,$6::jsonb) returning *`,
              [v.canal, v.valor, v.comissao, v.estado, v.produto_id,
               JSON.stringify({ cliente_nome: v.cliente_nome,
                 quantidade: v.quantidade, pagamento: v.pagamento,
                 data: v.data, observacao: v.observacao, manual: true })]);
            await auditar(env, ac.ator, 'venda.manual.criar',
              '#' + rows[0].id + ' ' + v.cliente_nome);
            await notificar(env, 'Venda manual #' + rows[0].id + ' — ' +
              v.cliente_nome, 'venda');
            return json(201, { ok: true, venda: rows[0] });
          }
          const atual = await sql(env,
            'select * from pedidos where id = $1', [id]);
          if (!atual.length) throw erro(404, 'Venda não encontrada');
          if (atual[0].fonte !== 'manual')
            throw erro(409, 'Venda sincronizada de loja (' +
              (atual[0].fonte || 'origem') + ') não é editada aqui; ' +
              'corrija na loja de origem.');
          if (req.method === 'PUT') {
            const dadosAtual = atual[0].dados || {};
            const v = validarVenda(Object.assign({}, dadosAtual, atual[0],
              corpo, { cliente_nome: corpo.cliente_nome ||
                dadosAtual.cliente_nome }));
            const rows = await sql(env,
              `update pedidos set canal=$2, valor=$3, comissao=$4, estado=$5,
                  produto_id=$6, dados=$7::jsonb, atualizado_em=now()
                where id=$1 returning *`,
              [id, v.canal, v.valor, v.comissao, v.estado, v.produto_id,
               JSON.stringify(Object.assign({}, dadosAtual, {
                 cliente_nome: v.cliente_nome, quantidade: v.quantidade,
                 pagamento: v.pagamento, data: v.data,
                 observacao: v.observacao, manual: true }))]);
            await auditar(env, ac.ator, 'venda.manual.editar', '#' + id);
            return json(200, { ok: true, venda: rows[0] });
          }
          if (req.method === 'DELETE') {
            await sql(env, 'delete from pedidos where id = $1', [id]);
            await auditar(env, ac.ator, 'venda.manual.excluir', '#' + id);
            return json(200, { ok: true });
          }
        }

        if (recurso === 'compras') {
          if (req.method === 'GET' && !id) {
            const rows = await sql(env,
              `select id, fonte, origem_id, fornecedor, estado, valor,
                      prevista_em, recebida_em, dados, criado_em, atualizado_em
                 from compras
                where ($1 = '' or fornecedor ilike '%' || $1 || '%')
                order by id desc limit 500`, [busca]);
            return json(200, { compras: rows, estados: ESTADOS_COMPRA,
              manuais: rows.filter((r) => r.fonte === 'manual').length });
          }
          const registrarEstoque = async (compra, c) => {
            const dados = compra.dados || {};
            if (c.estado !== 'recebida' || !c.produto_id ||
                dados.estoque_registrado) return compra;
            const upd = await sql(env,
              `update estoque set quantidade = quantidade + $2,
                  atualizado_em = now()
                where produto_id = $1 and local = 'principal' returning id`,
              [c.produto_id, c.quantidade]);
            if (!upd.length)
              await sql(env,
                `insert into estoque (produto_id, local, quantidade)
                 values ($1,'principal',$2)`, [c.produto_id, c.quantidade]);
            const rows = await sql(env,
              `update compras set recebida_em = coalesce(recebida_em, now()),
                  dados = dados || '{"estoque_registrado":true}'::jsonb
                where id = $1 returning *`, [compra.id]);
            return rows[0] || compra;
          };
          if (req.method === 'POST' && !id) {
            const c = validarCompra(corpo);
            let rows = await sql(env,
              `insert into compras (fonte, fornecedor, estado, valor,
                  prevista_em, dados)
               values ('manual',$1,$2,$3,$4::timestamptz,$5::jsonb)
               returning *`,
              [c.fornecedor, c.estado, c.valor, c.prevista_em,
               JSON.stringify({ produto_id: c.produto_id,
                 produto_nome: c.produto_nome, quantidade: c.quantidade,
                 custo_unitario: c.custo_unitario,
                 observacao: c.observacao, manual: true })]);
            rows = [await registrarEstoque(rows[0], c)];
            await auditar(env, ac.ator, 'compra.manual.criar',
              '#' + rows[0].id + ' ' + c.fornecedor);
            await notificar(env, 'Compra manual #' + rows[0].id + ' — ' +
              c.fornecedor, 'compra');
            return json(201, { ok: true, compra: rows[0] });
          }
          const atual = await sql(env,
            'select * from compras where id = $1', [id]);
          if (!atual.length) throw erro(404, 'Compra não encontrada');
          if (atual[0].fonte !== 'manual')
            throw erro(409, 'Compra sincronizada de loja (' +
              (atual[0].fonte || 'origem') + ') não é editada aqui.');
          if (req.method === 'PUT') {
            const dadosAtual = atual[0].dados || {};
            const c = validarCompra(Object.assign({}, dadosAtual, atual[0],
              corpo, { prevista_em: corpo.prevista_em ||
                (atual[0].prevista_em
                  ? String(atual[0].prevista_em).slice(0, 10) : null) }));
            let rows = await sql(env,
              `update compras set fornecedor=$2, estado=$3, valor=$4,
                  prevista_em=$5::timestamptz, dados=$6::jsonb,
                  atualizado_em=now()
                where id=$1 returning *`,
              [id, c.fornecedor, c.estado, c.valor, c.prevista_em,
               JSON.stringify(Object.assign({}, dadosAtual, {
                 produto_id: c.produto_id, produto_nome: c.produto_nome,
                 quantidade: c.quantidade, custo_unitario: c.custo_unitario,
                 observacao: c.observacao, manual: true }))]);
            rows = [await registrarEstoque(rows[0], c)];
            await auditar(env, ac.ator, 'compra.manual.editar',
              '#' + id + ' → ' + c.estado);
            return json(200, { ok: true, compra: rows[0] });
          }
          if (req.method === 'DELETE') {
            await sql(env, 'delete from compras where id = $1', [id]);
            await auditar(env, ac.ator, 'compra.manual.excluir', '#' + id);
            return json(200, { ok: true });
          }
        }

        if (recurso === 'categorias') {
          if (req.method === 'GET' && !id) {
            const rows = await sql(env,
              `select id, fonte, origem_id, nome, departamento, loja_id,
                      ativo, dados, criado_em, atualizado_em
                 from categorias
                where ($1 = '' or nome ilike '%' || $1 || '%')
                order by fonte, nome limit 1000`, [busca]);
            return json(200, { categorias: rows,
              manuais: rows.filter((r) => r.fonte === 'manual').length });
          }
          if (req.method === 'POST' && !id) {
            const c = validarCategoria(corpo);
            const rows = await sql(env,
              `insert into categorias (fonte, origem_id, nome, departamento,
                  ativo, dados)
               values ('manual',$1,$2,$3,$4,$5::jsonb) returning *`,
              ['manual-' + tokenAleatorio().slice(0, 16), c.nome,
               c.departamento, c.ativo,
               JSON.stringify({ cor: c.cor, pai: c.pai, manual: true })]);
            await auditar(env, ac.ator, 'categoria.manual.criar', c.nome);
            return json(201, { ok: true, categoria: rows[0] });
          }
          const atual = await sql(env,
            'select * from categorias where id = $1', [id]);
          if (!atual.length) throw erro(404, 'Categoria não encontrada');
          if (atual[0].fonte !== 'manual')
            throw erro(409, 'Categoria sincronizada de loja (' +
              atual[0].fonte + ') não é editada aqui; a sincronização ' +
              'sobrescreveria a alteração.');
          if (req.method === 'PUT') {
            const dadosAtual = atual[0].dados || {};
            const c = validarCategoria(Object.assign({}, dadosAtual,
              atual[0], corpo));
            const rows = await sql(env,
              `update categorias set nome=$2, departamento=$3, ativo=$4,
                  dados=$5::jsonb, atualizado_em=now()
                where id=$1 returning *`,
              [id, c.nome, c.departamento, c.ativo,
               JSON.stringify(Object.assign({}, dadosAtual,
                 { cor: c.cor, pai: c.pai, manual: true }))]);
            await auditar(env, ac.ator, 'categoria.manual.editar', c.nome);
            return json(200, { ok: true, categoria: rows[0] });
          }
          if (req.method === 'DELETE') {
            await sql(env, 'delete from categorias where id = $1', [id]);
            await auditar(env, ac.ator, 'categoria.manual.excluir',
              atual[0].nome);
            return json(200, { ok: true });
          }
        }

        if (recurso === 'contatos') {
          if (req.method === 'GET' && !id) {
            const rows = await sql(env,
              `select id, nome, canal, telefone, email, origem, dados,
                      criado_em, atualizado_em
                 from inbox_contatos
                where ($1 = '' or nome ilike '%' || $1 || '%'
                       or email ilike '%' || $1 || '%'
                       or telefone ilike '%' || $1 || '%')
                order by nome, id limit 500`, [busca]);
            return json(200, { contatos: rows, total: rows.length,
              manuais: rows.filter((r) => r.origem === 'manual').length });
          }
          const conferirDuplicado = async (c, excetoId) => {
            if (c.telefone) {
              const dup = await sql(env,
                'select id from inbox_contatos where telefone = $1 and id <> $2',
                [c.telefone, excetoId || 0]);
              if (dup.length)
                throw erro(409, 'Já existe contato com esse telefone (#' +
                  dup[0].id + ').');
            }
            if (c.email) {
              const dup = await sql(env,
                'select id from inbox_contatos where email = $1 and id <> $2',
                [c.email, excetoId || 0]);
              if (dup.length)
                throw erro(409, 'Já existe contato com esse e-mail (#' +
                  dup[0].id + ').');
            }
          };
          if (req.method === 'POST' && !id) {
            const c = validarContato(corpo);
            await conferirDuplicado(c, 0);
            const rows = await sql(env,
              `insert into inbox_contatos (nome, canal, telefone, email,
                  origem, dados)
               values ($1,'manual',$2,$3,'manual',$4::jsonb) returning *`,
              [c.nome, c.telefone, c.email,
               JSON.stringify({ empresa: c.empresa, tipo: c.tipo,
                 situacao: c.situacao, cidade: c.cidade, tags: c.tags,
                 manual: true })]);
            await auditar(env, ac.ator, 'contato.manual.criar', c.nome);
            return json(201, { ok: true, contato: rows[0] });
          }
          const atual = await sql(env,
            'select * from inbox_contatos where id = $1', [id]);
          if (!atual.length) throw erro(404, 'Contato não encontrado');
          if (req.method === 'PUT') {
            const dadosAtual = atual[0].dados || {};
            const c = validarContato(Object.assign({}, dadosAtual,
              atual[0], corpo));
            await conferirDuplicado(c, id);
            const rows = await sql(env,
              `update inbox_contatos set nome=$2, telefone=$3, email=$4,
                  dados=$5::jsonb, atualizado_em=now()
                where id=$1 returning *`,
              [id, c.nome, c.telefone, c.email,
               JSON.stringify(Object.assign({}, dadosAtual, {
                 empresa: c.empresa, tipo: c.tipo, situacao: c.situacao,
                 cidade: c.cidade, tags: c.tags }))]);
            await auditar(env, ac.ator, 'contato.editar',
              '#' + id + ' ' + c.nome);
            return json(200, { ok: true, contato: rows[0] });
          }
          if (req.method === 'DELETE') {
            if (atual[0].origem !== 'manual')
              throw erro(409, 'Contato vindo de ' +
                (atual[0].origem || atual[0].canal) +
                ' não é excluído aqui (histórico do Inbox/CRM). ' +
                'Edite os dados ou deduplique no Inbox.');
            await sql(env, 'delete from inbox_contatos where id = $1', [id]);
            await auditar(env, ac.ator, 'contato.manual.excluir',
              atual[0].nome);
            return json(200, { ok: true });
          }
        }
        throw erro(405, 'Método não suportado no CRUD manual');
      }

      return json(404, { erro: 'Rota não encontrada: ' + caminho });
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }
  return { tratar, usuarioDaSessao };
}


return { criarConta };
})();
const __marketplaces = (() => {
// Dinka02 — assistente de credenciais dos marketplaces (v0.8.0).
//
// Passo a passo por canal (Mercado Livre, Nuvemshop, Bling OAuth,
// Wix, Shopee somente leitura): a tela mostra UM campo por vez, com
// onde pegar cada dado e olhinho para conferir o que foi colado.
// Cada campo salvo fica CIFRADO (AES-256-GCM) na tabela configurar
// do Neon do Dinka02, numa chave interna do assistente — o valor
// nunca volta para a tela, nunca vai para log/chat. Quando todos os
// campos obrigatórios estão salvos, o sistema monta a credencial e
// envia para a motos03 (binding API_MOTOS03 + secret
// MOTOS_ADMIN_TOKEN), que grava cifrada em channel_sites no Neon do
// Motos; aí a cópia temporária daqui é apagada. Testar conexão e o
// estado real vêm da motos03 (/api/canais/estado e
// /api/invoke/channel-sync) — nada é fingido: sem binding/token, a
// resposta diz exatamente o que falta e o campo continua guardado.
//
// Rotas (todas Admin; em desenvolvimento o acesso direto vale, em
// produção senha/token — padrão Renato):
//   GET  /api/dinka02/marketplaces/estado
//   POST /api/dinka02/marketplaces/campo   { canal, channel_site_id?, campo, valor }
//   POST /api/dinka02/marketplaces/testar  { canal, channel_site_id? }
//   POST /api/dinka02/marketplaces/limpar  { canal, channel_site_id? }
'use strict';

const URL_MOTOS03 = 'https://motos03.linkportal.workers.dev';

// Catálogo do assistente: ordem dos passos, onde pegar cada dado em
// português simples e o que é obrigatório. `secreto` = campo de
// senha com olhinho; id também vai como senha na tela para o padrão
// ser um só (olhinho mostra o que acabou de colar).
const ASSISTENTE = {
  mercadolivre: {
    nome: 'Mercado Livre', somente_leitura: false,
    aviso: 'O access token do Mercado Livre dura poucas horas. Se o teste de conexão um dia der 401, gere um token novo e salve de novo aqui — o resto fica guardado.',
    campos: [
      { chave: 'seller_id', rotulo: 'Seller ID (número do vendedor)', secreto: false, obrigatorio: true,
        onde: ['Entre na sua conta vendedora do Mercado Livre.',
          'O Seller ID é o número da sua conta: aparece no Mercado Livre Developers, na sua aplicação, e também no endereço do seu perfil de vendedor.',
          'Cole só o número, sem letras.'] },
      { chave: 'access_token', rotulo: 'Access Token do Mercado Livre', secreto: true, obrigatorio: true,
        onde: ['Abra o Mercado Livre Developers (developers.mercadolivre.com.br) e entre com a conta vendedora.',
          'Em "Minhas aplicações", abra a sua aplicação (ou crie uma, se ainda não tiver).',
          'Faça o fluxo de autorização OAuth da conta vendedora e copie o access_token gerado.',
          'Cole o token inteiro aqui. Ele nunca aparece de novo na tela.'] },
    ],
  },
  nuvemshop: {
    nome: 'Nuvemshop', somente_leitura: false,
    aviso: 'O token vale para a loja que autorizou o aplicativo. Se trocar de loja, salve o ID e o token da loja nova.',
    campos: [
      { chave: 'store_id', rotulo: 'ID da loja Nuvemshop', secreto: false, obrigatorio: true,
        onde: ['Entre no painel da sua loja Nuvemshop.',
          'O ID da loja é o número que identifica a loja no aplicativo autorizado (painel de parceiros/aplicativo).',
          'Cole só o número da loja.'] },
      { chave: 'access_token', rotulo: 'Access Token da Nuvemshop', secreto: true, obrigatorio: true,
        onde: ['No painel de parceiros da Nuvemshop (ou no aplicativo que você autorizou na loja), abra o aplicativo.',
          'Autorize o aplicativo na sua loja e copie o access_token gerado para essa loja.',
          'Cole o token inteiro aqui. Ele nunca aparece de novo na tela.'] },
    ],
  },
  bling: {
    nome: 'Bling (OAuth)', somente_leitura: false,
    aviso: 'São três passos: Client ID, Client Secret e o código de autorização. Depois de salvar o Client ID, esta tela mostra o link de autorização do Bling para você abrir, autorizar e copiar o código.',
    campos: [
      { chave: 'client_id', rotulo: 'Client ID do aplicativo Bling', secreto: false, obrigatorio: true,
        onde: ['Entre no Bling e abra Preferências → API (ou a Central de Extensões/Área do desenvolvedor).',
          'Crie/abre o seu aplicativo de API.',
          'Copie o Client ID do aplicativo e cole aqui.'] },
      { chave: 'client_secret', rotulo: 'Client Secret do aplicativo Bling', secreto: true, obrigatorio: true,
        onde: ['Na mesma tela do aplicativo no Bling, copie o Client Secret.',
          'Cole aqui. Ele nunca aparece de novo na tela.'] },
      { chave: 'codigo', rotulo: 'Código de autorização do Bling', secreto: true, obrigatorio: false,
        onde: ['Depois de salvar o Client ID, use o link "Autorizar no Bling" que aparece nesta tela.',
          'Entre no Bling, autorize o aplicativo e copie o código (code) que volta no endereço.',
          'Cole o código aqui e salve: o sistema troca o código pelos tokens e guarda tudo cifrado. O código vale uma vez só.',
          'Se você já tem um refresh_token, pode pular este campo e preencher o próximo.'] },
      { chave: 'refresh_token', rotulo: 'Refresh Token do Bling (só se já tiver um)', secreto: true, obrigatorio: false,
        onde: ['Só preencha se você já obteve um refresh_token do Bling antes.',
          'Se vai autorizar pelo link, pule este campo.'] },
    ],
  },
  wix: {
    nome: 'Wix', somente_leitura: false,
    aviso: 'A chave tem de ser da MESMA conta dona do site, com permissão de Produtos/Stores. Chave de outra conta não enxerga o site.',
    campos: [
      { chave: 'site_id', rotulo: 'ID do site Wix', secreto: false, obrigatorio: true,
        onde: ['Abra o painel do site no Wix.',
          'O ID do site é o trecho logo depois de manage.wix.com/dashboard/ no endereço do painel.',
          'Não é o ID da conta: é o do site. Cole só esse trecho.'] },
      { chave: 'api_key', rotulo: 'Chave de API do Wix', secreto: true, obrigatorio: true,
        onde: ['Abra dev.wix.com e entre com a MESMA conta dona do site.',
          'Vá em API Keys e crie uma chave com permissão de Produtos/Stores.',
          'Copie a chave e cole aqui. Ela nunca aparece de novo na tela.'] },
    ],
  },
  shopee: {
    nome: 'Shopee (somente leitura)', somente_leitura: true,
    aviso: 'Shopee aqui é só leitura (consultar), nunca publicar/enviar. Precisa de aplicativo aprovado na Shopee Open Platform; sem aprovação, estes dados não existem ainda.',
    campos: [
      { chave: 'partner_id', rotulo: 'Partner ID da Shopee', secreto: false, obrigatorio: true,
        onde: ['Entre na Shopee Open Platform (open.shopee.com) com a conta do aplicativo aprovado.',
          'Abra o aplicativo e copie o Partner ID.'] },
      { chave: 'partner_key', rotulo: 'Partner Key da Shopee', secreto: true, obrigatorio: true,
        onde: ['Na mesma tela do aplicativo aprovado, copie a Partner Key.',
          'Cole aqui. Ela nunca aparece de novo na tela.'] },
      { chave: 'shop_id', rotulo: 'Shop ID (número da loja Shopee)', secreto: false, obrigatorio: true,
        onde: ['É o número da sua loja Shopee autorizada no aplicativo.',
          'Aparece na autorização da loja na Open Platform. Cole só o número.'] },
      { chave: 'access_token', rotulo: 'Access Token da Shopee', secreto: true, obrigatorio: true,
        onde: ['Depois de autorizar a loja no aplicativo aprovado, copie o access_token gerado.',
          'Cole o token inteiro aqui. Ele nunca aparece de novo na tela.'] },
    ],
  },
};
const CANAIS_ASSISTENTE = Object.keys(ASSISTENTE);

// Campos que ainda faltam para completar o canal. Bling: código OU
// refresh_token (um dos dois) além de client_id + client_secret.
function camposFaltando(canal, salvos) {
  const def = ASSISTENTE[canal];
  if (!def) return [];
  const tem = (c) => (salvos || []).includes(c);
  const falta = def.campos
    .filter((c) => c.obrigatorio && !tem(c.chave))
    .map((c) => c.chave);
  if (canal === 'bling' && !tem('codigo') && !tem('refresh_token'))
    falta.push('codigo');
  return falta;
}
function completo(canal, salvos) {
  return camposFaltando(canal, salvos).length === 0;
}

// Monta o corpo que a motos03 espera em /api/canais/credencial.
function montarCredencial(canal, valores) {
  const v = valores || {};
  if (canal === 'mercadolivre')
    return { credencial: v.access_token, site_id: v.seller_id };
  if (canal === 'nuvemshop')
    return { credencial: v.access_token, site_id: v.store_id };
  if (canal === 'wix')
    return { credencial: v.api_key, site_id: v.site_id };
  if (canal === 'shopee')
    return { site_id: v.shop_id, credencial: {
      partner_id: v.partner_id, partner_key: v.partner_key,
      shop_id: v.shop_id, access_token: v.access_token } };
  if (canal === 'bling') {
    const credencial = { client_id: v.client_id,
      client_secret: v.client_secret };
    if (v.codigo) credencial.codigo = v.codigo;
    if (v.refresh_token) credencial.refresh_token = v.refresh_token;
    return { credencial, site_id: v.client_id };
  }
  return null;
}

// ---- cifra dos campos temporários (AES-256-GCM, enc:v1) ----
function material(env) {
  if (!env || !env.ADMIN_TOKEN || !env.DATABASE_URL) return null;
  return env.ADMIN_TOKEN + '::' + env.DATABASE_URL +
    '::dinka02-marketplaces-v1';
}
async function chaveCrypto(env) {
  const m = material(env);
  if (!m) return null;
  const hash = await crypto.subtle.digest('SHA-256',
    new TextEncoder().encode(m));
  return crypto.subtle.importKey('raw', hash, 'AES-GCM', false,
    ['encrypt', 'decrypt']);
}
const paraB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function cifrar(env, claro) {
  const k = await chaveCrypto(env);
  if (!k) throw Object.assign(new Error(
    'Servidor sem ADMIN_TOKEN/DATABASE_URL: não dá para guardar o ' +
    'campo cifrado. Nada foi salvo em claro.'), { status: 503 });
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cifrado = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv }, k, new TextEncoder().encode(claro));
  return 'enc:v1:' + paraB64(iv) + ':' + paraB64(cifrado);
}
async function decifrar(env, guardado) {
  if (!guardado || !String(guardado).startsWith('enc:v1:')) return null;
  const k = await chaveCrypto(env);
  if (!k) return null;
  const partes = String(guardado).split(':');
  try {
    const claro = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: deB64(partes[2]) }, k, deB64(partes[3]));
    return new TextDecoder().decode(claro);
  } catch { return null; }
}

// Resumo honesto das credenciais (1.4.0): quantos canais estão
// conectados DE VERDADE (estado_real vindo da motos03), quantos têm
// credencial mas não testaram, quantos faltam campo — e o PRÓXIMO
// PASSO único, para o Renato não caçar onde parou. Nada aqui marca
// conectado sem o estado real dizer conectado.
function progressoCanal(canal, salvos) {
  const def = ASSISTENTE[canal];
  if (!def) return { salvos: 0, obrigatorios: 0 };
  const obrigatorios = def.campos.filter((c) => c.obrigatorio);
  const tem = (c) => (salvos || []).includes(c);
  let feitos = obrigatorios.filter((c) => tem(c.chave)).length;
  let total = obrigatorios.length;
  if (canal === 'bling') { // código OU refresh_token conta um passo
    total += 1;
    if (tem('codigo') || tem('refresh_token')) feitos += 1;
  }
  return { salvos: feitos, obrigatorios: total };
}
function resumirCanais(canais) {
  const lista = Array.isArray(canais) ? canais : [];
  const resumo = { total: lista.length, conectados: 0,
    prontos_para_testar: 0, com_erro: 0, sem_credencial: 0,
    indisponiveis: 0 };
  for (const c of lista) {
    if (c.estado_real === 'conectado') resumo.conectados++;
    else if (c.estado_real === 'pronto_para_testar' ||
        c.tem_credencial) resumo.prontos_para_testar++;
    else if (c.estado_real === 'erro') resumo.com_erro++;
    else if (c.estado_real === 'indisponivel') resumo.indisponiveis++;
    else resumo.sem_credencial++;
  }
  // Próximo passo: primeiro canal não conectado, na ordem do
  // assistente — campo faltando, ou testar, ou o que falta exato.
  let proximo = null;
  for (const c of lista) {
    if (c.estado_real === 'conectado') continue;
    const faltando = (c.assistente && c.assistente.faltando) || [];
    if (faltando.length) {
      const campo = (c.campos || []).find((x) => x.chave === faltando[0]);
      proximo = { canal: c.canal, nome: c.nome, acao: 'preencher_campo',
        campo: faltando[0],
        texto: 'Preencher "' + (campo ? campo.rotulo : faltando[0]) +
          '" do ' + c.nome + ' no assistente abaixo (um campo por vez).' };
    } else if (c.tem_credencial ||
        c.estado_real === 'pronto_para_testar') {
      proximo = { canal: c.canal, nome: c.nome, acao: 'testar',
        texto: 'Usar "Testar conexão" no ' + c.nome +
          ': a credencial já está guardada, falta o teste dizer conectado.' };
    } else {
      proximo = { canal: c.canal, nome: c.nome, acao: 'resolver_falta',
        texto: (c.falta && c.falta[0]) ||
          ('Começar o assistente do ' + c.nome + '.') };
    }
    break;
  }
  resumo.proximo_passo = proximo;
  resumo.texto = resumo.conectados + ' de ' + resumo.total +
    ' canais conectados' +
    (resumo.prontos_para_testar
      ? ', ' + resumo.prontos_para_testar + ' com credencial aguardando teste'
      : '') +
    (resumo.sem_credencial
      ? ', ' + resumo.sem_credencial + ' sem credencial' : '') + '.';
  return resumo;
}

function criarMarketplaces(deps) {
  const sql = deps && (deps.sql || deps.sqlNeon);
  if (!sql) throw new Error('criarMarketplaces precisa de { sql }');
  const fetchImpl = (deps && deps.fetchImpl) || null;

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
  function exigirAdmin(req, env) {
    if (!env.ADMIN_TOKEN) throw erro(503,
      'ADMIN_TOKEN não configurado no servidor; assistente desligado');
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cab || cab !== env.ADMIN_TOKEN)
      throw erro(401, 'Token Admin ausente ou inválido');
  }

  const chaveStaging = (canal, channelSiteId) =>
    'MARKETPLACE_ASSISTENTE_' + canal + '_' +
    (channelSiteId ? String(channelSiteId) : 'principal');

  async function lerStaging(env, canal, channelSiteId) {
    const rows = await sql(env,
      'select valor from configurar where chave = $1',
      [chaveStaging(canal, channelSiteId)]);
    if (!rows.length || !rows[0].valor) return { campos: {} };
    try {
      const dados = JSON.parse(rows[0].valor);
      return { campos: (dados && dados.campos) || {},
        atualizado_em: dados && dados.atualizado_em };
    } catch { return { campos: {} }; }
  }
  async function gravarStaging(env, canal, channelSiteId, campos) {
    const valor = JSON.stringify({ campos,
      atualizado_em: new Date().toISOString() });
    await sql(env,
      `insert into configurar (chave, valor, atualizado_em)
       values ($1, $2, now())
       on conflict (chave) do update set valor = excluded.valor,
         atualizado_em = now()`,
      [chaveStaging(canal, channelSiteId), valor]);
  }
  async function apagarStaging(env, canal, channelSiteId) {
    await sql(env, 'delete from configurar where chave = $1',
      [chaveStaging(canal, channelSiteId)]);
  }

  // Fala com a motos03 pelo binding (cloud) ou fetch (local).
  // Sem token do Motos, devolve a falta exata — nunca finge sucesso.
  async function chamarMotos(env, metodo, rota, corpo) {
    if (!env.MOTOS_ADMIN_TOKEN) {
      return { ok: false, status: 503, falta: [
        'Secret MOTOS_ADMIN_TOKEN no Worker dinka02 (token Admin da ' +
        'motos03, letra A da configurar do Motos03). Republicar ' +
        'com ferramentas/publicar.cjs grava esse secret por dentro, ' +
        'sem você colar nada.'] };
    }
    const init = { method: metodo,
      headers: { 'Content-Type': 'application/json',
        'X-Admin-Token': env.MOTOS_ADMIN_TOKEN },
      body: corpo === undefined ? undefined : JSON.stringify(corpo) };
    let r;
    try {
      if (env.API_MOTOS03 && typeof env.API_MOTOS03.fetch === 'function')
        r = await env.API_MOTOS03.fetch(URL_MOTOS03 + rota, init);
      else if (fetchImpl) r = await fetchImpl(URL_MOTOS03 + rota, init);
      else r = await fetch(URL_MOTOS03 + rota, init);
    } catch (e) {
      return { ok: false, status: 502,
        erro: 'Falha falando com a motos03: ' + e.message };
    }
    const dados = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, dados };
  }

  // Estado real por canal: registros da motos03 (channel_sites)
  // + campos do assistente já salvos aqui (só os nomes, nunca valor).
  async function estado(env) {
    const remoto = await chamarMotos(env, 'GET', '/api/canais/estado');
    const registros = remoto.ok && remoto.dados &&
      Array.isArray(remoto.dados.canais) ? remoto.dados.canais : [];
    const canais = [];
    for (const canal of CANAIS_ASSISTENTE) {
      const def = ASSISTENTE[canal];
      const regs = registros.filter((r) => r.canal === canal);
      const lista = regs.length ? regs : [{ channel_site_id: null,
        canal, nome: def.nome, tem_credencial: false,
        estado: remoto.ok ? 'sem_registro' : 'indisponivel',
        falta: remoto.ok
          ? ['Criar o canal ' + def.nome + ' em channel_sites do Motos03']
          : (remoto.falta || [remoto.erro || 'motos03 indisponível']),
        ultimo_teste: null, somente_leitura: def.somente_leitura }];
      for (const reg of lista) {
        const staging = await lerStaging(env, canal,
          reg.channel_site_id);
        const salvos = Object.keys(staging.campos);
        let linkAutorizacao = reg.link_autorizacao || null;
        if (canal === 'bling' && !linkAutorizacao &&
            staging.campos.client_id) {
          const clientId = await decifrar(env,
            staging.campos.client_id);
          if (clientId) linkAutorizacao =
            'https://www.bling.com.br/Api/v3/oauth/authorize' +
            '?response_type=code&client_id=' +
            encodeURIComponent(clientId);
        }
        canais.push({
          canal, nome: def.nome, aviso: def.aviso,
          somente_leitura: def.somente_leitura,
          campos: def.campos,
          channel_site_id: reg.channel_site_id,
          registro_nome: reg.nome || def.nome,
          is_primary: Boolean(reg.is_primary),
          site_id: reg.site_id || null,
          tem_credencial: Boolean(reg.tem_credencial),
          estado_real: reg.estado || 'sem_credencial',
          falta: reg.falta || [],
          ultimo_teste: reg.ultimo_teste || null,
          link_autorizacao: linkAutorizacao,
          assistente: { campos_salvos: salvos,
            faltando: camposFaltando(canal, salvos),
            completo: completo(canal, salvos),
            progresso: progressoCanal(canal, salvos) },
        });
      }
    }
    return { ok: true, canais, resumo: resumirCanais(canais),
      motos_disponivel: remoto.ok,
      ...(remoto.ok ? {} : { falta_motos: remoto.falta ||
        [remoto.erro || 'motos03 indisponível'] }),
      aviso: 'Valor de credencial nunca aparece aqui: só estado, ' +
        'o que falta e quais campos já foram salvos.' };
  }

  async function salvarCampo(env, corpo) {
    const canal = String(corpo.canal || '').trim().toLowerCase();
    const def = ASSISTENTE[canal];
    if (!def) throw erro(400, 'Canal inválido. Use: ' +
      CANAIS_ASSISTENTE.join(', '));
    const campoDef = def.campos.find((c) => c.chave === corpo.campo);
    if (!campoDef) throw erro(400, 'Campo inválido para ' + def.nome +
      ': ' + String(corpo.campo || '(vazio)'));
    const valor = String(corpo.valor == null ? '' : corpo.valor).trim();
    if (!valor) throw erro(400, 'Cole o valor de "' + campoDef.rotulo +
      '" antes de salvar (um campo por vez).');
    const channelSiteId = corpo.channel_site_id
      ? parseInt(corpo.channel_site_id, 10) : null;

    const staging = await lerStaging(env, canal, channelSiteId);
    staging.campos[campoDef.chave] = await cifrar(env, valor);
    await gravarStaging(env, canal, channelSiteId, staging.campos);
    const salvos = Object.keys(staging.campos);
    const faltando = camposFaltando(canal, salvos);
    const base = { ok: true, canal, campo_salvo: campoDef.chave,
      campos_salvos: salvos, faltando, completo: !faltando.length };

    if (faltando.length) {
      const proximo = def.campos.find((c) => c.chave === faltando[0]);
      return Object.assign(base, { enviado: false,
        mensagem: '"' + campoDef.rotulo + '" salvo cifrado. ' +
          'Próximo passo: ' + (proximo ? proximo.rotulo : faltando[0]) + '.' });
    }

    // Completo: monta e envia para a motos03 guardar cifrado em
    // channel_sites. Sem channel_site_id não há onde gravar lá.
    if (!channelSiteId) {
      return Object.assign(base, { enviado: false, falta: [
        'Registro do canal ' + def.nome + ' em channel_sites do ' +
        'Motos03 (channel_site_id). Os campos ficam guardados ' +
        'cifrados aqui até o registro existir.'] ,
        mensagem: 'Todos os campos salvos cifrados, mas falta o ' +
          'registro do canal no Motos03 para enviar.' });
    }
    const valores = {};
    for (const chave of salvos) {
      valores[chave] = await decifrar(env, staging.campos[chave]);
      if (valores[chave] == null) throw erro(500,
        'Campo guardado "' + chave + '" não abriu (ADMIN_TOKEN ou ' +
        'DATABASE_URL do servidor mudou): salve esse campo de novo.');
    }
    const montado = montarCredencial(canal, valores);
    const envio = await chamarMotos(env, 'POST',
      '/api/canais/credencial', Object.assign(
        { channel_site_id: channelSiteId }, montado));
    if (!envio.ok) {
      return Object.assign(base, { enviado: false,
        falta: envio.falta || [(envio.dados &&
          (envio.dados.erro || envio.dados.mensagem)) ||
          envio.erro || ('motos03 HTTP ' + envio.status)],
        mensagem: 'Campos salvos cifrados aqui, mas o envio para a ' +
          'motos03 não completou. Nada foi perdido: corrija a ' +
          'falta e salve o último campo de novo para reenviar.' });
    }
    await apagarStaging(env, canal, channelSiteId);
    return Object.assign(base, { enviado: true,
      campos_salvos: [], faltando: [],
      estado_real: envio.dados.estado || 'pronto_para_testar',
      falta: envio.dados.falta || [],
      link_autorizacao: envio.dados.link_autorizacao || null,
      mensagem: (envio.dados.mensagem ||
        'Credencial salva criptografada no canal ' + def.nome + '.') +
        ' Agora use "Testar conexão".' });
  }

  async function testar(env, corpo) {
    const canal = String(corpo.canal || '').trim().toLowerCase();
    if (!ASSISTENTE[canal]) throw erro(400, 'Canal inválido. Use: ' +
      CANAIS_ASSISTENTE.join(', '));
    const channelSiteId = corpo.channel_site_id
      ? parseInt(corpo.channel_site_id, 10) : null;
    const r = await chamarMotos(env, 'POST', '/api/invoke/channel-sync',
      { acao: 'testar-conexao', canal,
        ...(channelSiteId ? { channel_site_id: channelSiteId } : {}) });
    if (r.falta) return { ok: false, canal, estado_real: 'indisponivel',
      falta: r.falta,
      mensagem: 'Não deu para testar: ' + r.falta.join(' ') };
    const d = r.dados || {};
    // Espelha o estado real no canal local do Dinka02 (se existir).
    await sql(env,
      `update canais set dados = coalesce(dados, '{}'::jsonb) || $2::jsonb,
         estado = case when $3 then 'vinculado' else estado end,
         atualizado_em = now()
       where grupo = 'marketplaces' and adaptador = $1`,
      [canal, JSON.stringify({ estado_real: d.estado || null,
        falta: d.falta || [],
        ultimo_teste: { ok: Boolean(d.ok),
          em: new Date().toISOString(), erro: d.erro || null } }),
       Boolean(d.ok)]).catch(() => []);
    return { ok: Boolean(d.ok), canal,
      channel_site_id: d.channel_site_id || channelSiteId,
      estado_real: d.estado || (d.ok ? 'conectado' : 'erro'),
      detalhe: d.detalhe || null, falta: d.falta || [],
      erro: d.erro || null,
      mensagem: d.mensagem || (d.ok
        ? 'Conexão com ' + ASSISTENTE[canal].nome + ' OK.'
        : 'Teste falhou: ' + (d.erro || 'erro desconhecido')) };
  }

  async function tratar(req, env) {
    const caminho = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    if (!caminho.startsWith('/api/dinka02/marketplaces')) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      exigirAdmin(req, env);
      if (caminho === '/api/dinka02/marketplaces/estado' &&
          req.method === 'GET')
        return json(200, await estado(env));
      const corpo = req.method === 'GET' ? {}
        : await req.json().catch(() => ({}));
      if (caminho === '/api/dinka02/marketplaces/campo' &&
          req.method === 'POST')
        return json(200, await salvarCampo(env, corpo));
      if (caminho === '/api/dinka02/marketplaces/testar' &&
          req.method === 'POST')
        return json(200, await testar(env, corpo));
      if (caminho === '/api/dinka02/marketplaces/limpar' &&
          req.method === 'POST') {
        const canal = String(corpo.canal || '').trim().toLowerCase();
        if (!ASSISTENTE[canal]) throw erro(400, 'Canal inválido');
        await apagarStaging(env, canal, corpo.channel_site_id
          ? parseInt(corpo.channel_site_id, 10) : null);
        return json(200, { ok: true, canal,
          mensagem: 'Campos temporários do assistente apagados. ' +
            'Credencial já enviada ao canal não foi mexida.' });
      }
      return json(404, { erro: 'Rota de marketplaces não encontrada: ' +
        caminho });
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }

  return { tratar, estado, salvarCampo, testar };
}


return { criarMarketplaces };
})();
const __anunciosMkt = (() => {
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


return { criarAnunciosMarketplace };
})();
const __relatorio = (() => {
// Dinka02 — relatório semanal de vendas e comissões (v0.8.0).
//
// Semana atual (segunda a domingo, America/Sao_Paulo) ou a semana de
// ?inicio=YYYY-MM-DD. Junta, sem inventar nada:
// - pedidos do ERP (tabela pedidos) da semana, por estado/fonte/canal,
//   com valor e comissão REGISTRADOS nos pedidos;
// - publicações da semana e métricas MANUAIS registradas na semana
//   (publicacao_metricas — número que o Renato viu no canal);
// - comissões Logzz CONHECIDAS por venda (catálogo conferido:
//   Aspirador R$ 56,00, Progressiva R$ 67,50) como referência, e a
//   comissão Logzz da semana só se houver pedido Logzz registrado —
//   sem venda registrada, comissão da semana é R$ 0 registrado, nunca
//   uma estimativa disfarçada de venda.
// Data do pedido: dados.criado_origem (data na origem) quando existe,
// senão criado_em da sincronização — o relatório diz qual valeu.
// Rota (Admin): GET /api/dinka02/relatorio/semanal?inicio=YYYY-MM-DD
'use strict';

const FUSO = 'America/Sao_Paulo';

function dataValida(texto) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(texto || '').trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 &&
    d.getUTCDate() === +m[3] ? m[0] : null;
}
function somarDias(dataIso, dias) {
  const [a, m, d] = dataIso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}
function diaLocal(valor) {
  if (!valor) return null;
  if (typeof valor === 'string') {
    const s = valor.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return dataValida(s);
    if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) return dataValida(s.slice(0, 10));
  }
  const d = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
}
// Segunda-feira da semana de uma data YYYY-MM-DD.
function segundaDaSemana(dataIso) {
  const [a, m, d] = dataIso.split('-').map(Number);
  const diaSemana = new Date(Date.UTC(a, m - 1, d)).getUTCDay(); // 0=dom
  return somarDias(dataIso, -((diaSemana + 6) % 7));
}
function semanaDe(referencia) {
  const dia = dataValida(referencia) || diaLocal(referencia) ||
    diaLocal(new Date());
  const inicio = segundaDaSemana(dia);
  return { inicio, fim: somarDias(inicio, 6),
    fim_exclusivo: somarDias(inicio, 7) };
}
const numero = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const arredondar = (v) => Math.round(v * 100) / 100;

function dataPedido(p) {
  const origem = p && p.dados && p.dados.criado_origem;
  return diaLocal(origem) || diaLocal(p && p.criado_em);
}

// Agregação pura (testável sem banco). Entrada: linhas já lidas;
// a janela filtra aqui também, para a conta ser uma só.
function montarRelatorio(dados, referencia) {
  const semana = semanaDe(referencia);
  const dentro = (dia) => dia && dia >= semana.inicio &&
    dia < semana.fim_exclusivo;

  const pedidos = (dados.pedidos || [])
    .map((p) => Object.assign({}, p, { data: dataPedido(p) }))
    .filter((p) => dentro(p.data))
    .sort((a, b) => String(a.data).localeCompare(String(b.data)) ||
      (Number(a.id) || 0) - (Number(b.id) || 0));
  const validos = pedidos.filter((p) => p.estado !== 'cancelado');
  const agrupar = (lista, chave) => {
    const mapa = {};
    for (const p of lista) {
      const k = String(p[chave] || '(sem ' + chave + ')');
      mapa[k] = mapa[k] || { [chave]: k, pedidos: 0, valor: 0,
        comissao: 0 };
      mapa[k].pedidos++;
      if (p.estado !== 'cancelado') {
        mapa[k].valor = arredondar(mapa[k].valor + numero(p.valor));
        mapa[k].comissao = arredondar(
          mapa[k].comissao + numero(p.comissao));
      }
    }
    return Object.values(mapa)
      .sort((a, b) => b.pedidos - a.pedidos ||
        String(a[chave]).localeCompare(String(b[chave])));
  };
  const pedidosLogzz = validos.filter((p) =>
    String(p.fonte || '').toLowerCase() === 'logzz' ||
    String(p.canal || '').toLowerCase() === 'logzz');

  const publicacoes = (dados.publicacoes || []).filter((p) =>
    dentro(diaLocal(p.agendada_para || p.criado_em)));
  const pubsPorEstado = {};
  for (const p of publicacoes)
    pubsPorEstado[p.estado] = (pubsPorEstado[p.estado] || 0) + 1;

  const metricas = (dados.metricas || []).filter((m) =>
    dentro(diaLocal(m.registrado_em)));
  const somaMetrica = (campo) =>
    metricas.reduce((s, m) => s + numero(m[campo]), 0);
  const metricasPorCanal = {};
  for (const m of metricas) {
    const k = m.canal_nome || '(sem canal)';
    const g = metricasPorCanal[k] = metricasPorCanal[k] || {
      canal: k, registros: 0, visualizacoes: 0, cliques: 0,
      respostas: 0, pedidos: 0, receita: 0 };
    g.registros++;
    for (const c of ['visualizacoes', 'cliques', 'respostas', 'pedidos'])
      g[c] += numero(m[c]);
    g.receita = arredondar(g.receita + numero(m.receita));
  }

  const comissoesLogzz = (dados.produtos_logzz || [])
    .filter((p) => p.comissao != null)
    .map((p) => ({ produto: p.nome, preco: numero(p.preco),
      comissao_por_venda: numero(p.comissao),
      condicao: p.condicao || '',
      checkout_conferido_em: (p.dados &&
        p.dados.checkout_conferido_em) || null,
      ativo: p.ativo !== false }));

  return {
    ok: true,
    semana: Object.assign({}, semana, {
      rotulo: 'Semana de ' + semana.inicio.split('-').reverse().join('/') +
        ' a ' + semana.fim.split('-').reverse().join('/') +
        ' (segunda a domingo, horário de São Paulo)' }),
    vendas: {
      pedidos_na_semana: pedidos.length,
      pedidos_validos: validos.length,
      cancelados: pedidos.length - validos.length,
      valor_registrado: arredondar(
        validos.reduce((s, p) => s + numero(p.valor), 0)),
      comissao_registrada: arredondar(
        validos.reduce((s, p) => s + numero(p.comissao), 0)),
      por_estado: agrupar(pedidos, 'estado'),
      por_fonte: agrupar(pedidos, 'fonte'),
      por_canal: agrupar(pedidos, 'canal'),
      pedidos: pedidos.map((p) => ({ id: p.id, data: p.data,
        fonte: p.fonte || '', canal: p.canal || '',
        estado: p.estado, valor: numero(p.valor),
        comissao: numero(p.comissao),
        produto: p.produto_nome || null })),
      aviso: pedidos.length
        ? 'Valor/comissão somam só pedidos registrados no ERP ' +
          '(cancelado fora da soma).'
        : 'Nenhum pedido registrado no ERP nesta semana. ' +
          'Nenhuma venda foi inventada para preencher o relatório.',
    },
    publicacoes: {
      na_semana: publicacoes.length,
      por_estado: pubsPorEstado,
      metricas_registradas: metricas.length,
      totais_metricas: {
        visualizacoes: somaMetrica('visualizacoes'),
        cliques: somaMetrica('cliques'),
        respostas: somaMetrica('respostas'),
        pedidos: somaMetrica('pedidos'),
        receita: arredondar(somaMetrica('receita')),
      },
      metricas_por_canal: Object.values(metricasPorCanal),
      aviso: 'Métrica é registro manual do que foi visto no canal; ' +
        'sem registro na semana, os totais ficam zerados.',
    },
    logzz: {
      comissoes_conhecidas_por_venda: comissoesLogzz,
      pedidos_logzz_registrados_na_semana: pedidosLogzz.length,
      comissao_logzz_registrada_na_semana: arredondar(
        pedidosLogzz.reduce((s, p) => s + numero(p.comissao), 0)),
      aviso: pedidosLogzz.length
        ? 'Comissão da semana soma só os pedidos Logzz registrados.'
        : 'Nenhuma venda Logzz registrada nesta semana: comissão ' +
          'registrada R$ 0,00. Os valores por venda acima são a ' +
          'referência conferida no checkout/conta, não venda feita. ' +
          'Venda Logzz só entra aqui quando for registrada no ERP ' +
          '(fonte/canal logzz).',
    },
    inbox: dados.inbox || null,
  };
}

function criarRelatorio(deps) {
  const sql = deps && (deps.sql || deps.sqlNeon);
  if (!sql) throw new Error('criarRelatorio precisa de { sql }');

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
  function exigirAdmin(req, env) {
    if (!env.ADMIN_TOKEN) throw erro(503,
      'ADMIN_TOKEN não configurado no servidor; relatório desligado');
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cab || cab !== env.ADMIN_TOKEN)
      throw erro(401, 'Token Admin ausente ou inválido');
  }

  async function semanal(env, referencia) {
    const semana = semanaDe(referencia);
    const janela = [semana.inicio, semana.fim_exclusivo];
    const [pedidos, publicacoes, metricas, produtosLogzz, inbox] =
      await Promise.all([
        sql(env,
          `select p.id, p.fonte, p.canal, p.estado, p.valor, p.comissao,
                  p.criado_em, p.dados, pr.nome as produto_nome
             from pedidos p
             left join produtos pr on pr.id = p.produto_id
            where coalesce(
                    case when p.dados->>'criado_origem' ~ '^\\d{4}-\\d{2}-\\d{2}'
                         then (p.dados->>'criado_origem')::timestamptz end,
                    p.criado_em)
                  >= ($1::date::timestamp at time zone 'America/Sao_Paulo')
              and coalesce(
                    case when p.dados->>'criado_origem' ~ '^\\d{4}-\\d{2}-\\d{2}'
                         then (p.dados->>'criado_origem')::timestamptz end,
                    p.criado_em)
                  < ($2::date::timestamp at time zone 'America/Sao_Paulo')
            order by p.id limit 1000`, janela),
        sql(env,
          `select id, titulo, estado, agendada_para, criado_em
             from publicacoes
            where coalesce(agendada_para, criado_em)
                  >= ($1::date::timestamp at time zone 'America/Sao_Paulo')
              and coalesce(agendada_para, criado_em)
                  < ($2::date::timestamp at time zone 'America/Sao_Paulo')
            order by id limit 1000`, janela),
        sql(env,
          `select m.*, c.nome as canal_nome, p.titulo as publicacao_titulo
             from publicacao_metricas m
             left join canais c on c.id = m.canal_id
             join publicacoes p on p.id = m.publicacao_id
            where m.registrado_em
                  >= ($1::date::timestamp at time zone 'America/Sao_Paulo')
              and m.registrado_em
                  < ($2::date::timestamp at time zone 'America/Sao_Paulo')
            order by m.registrado_em limit 1000`, janela)
          .catch(() => []), // tabela de métricas pode não existir ainda
        sql(env,
          `select nome, preco, comissao, condicao, ativo, dados
             from produtos where fonte = 'logzz' order by nome`, []),
        sql(env,
          `select
             (select count(*)::int from inbox_conversas
               where criado_em >= ($1::date::timestamp at time zone 'America/Sao_Paulo')
                 and criado_em < ($2::date::timestamp at time zone 'America/Sao_Paulo'))
               as conversas_novas,
             (select count(*)::int from inbox_mensagens
               where direcao = 'saida' and estado = 'rascunho'
                 and criado_em >= ($1::date::timestamp at time zone 'America/Sao_Paulo')
                 and criado_em < ($2::date::timestamp at time zone 'America/Sao_Paulo'))
               as rascunhos,
             (select count(*)::int from inbox_mensagens
               where direcao = 'saida' and estado = 'aprovada_sem_enviar'
                 and criado_em >= ($1::date::timestamp at time zone 'America/Sao_Paulo')
                 and criado_em < ($2::date::timestamp at time zone 'America/Sao_Paulo'))
               as aprovadas_sem_enviar`, janela)
          .then((r) => r[0] || null).catch(() => null),
      ]);
    return montarRelatorio(
      { pedidos, publicacoes, metricas, produtos_logzz: produtosLogzz,
        inbox }, semana.inicio);
  }

  async function tratar(req, env) {
    const url = new URL(req.url);
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    if (caminho !== '/api/dinka02/relatorio/semanal') return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      if (req.method !== 'GET')
        throw erro(405, 'Relatório semanal é só leitura (GET)');
      exigirAdmin(req, env);
      const inicio = url.searchParams.get('inicio');
      if (inicio && !dataValida(inicio))
        throw erro(400, 'inicio inválido: use YYYY-MM-DD');
      return json(200, await semanal(env, inicio || undefined));
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }

  return { tratar, semanal };
}


return { criarRelatorio };
})();
const __gestaoLojas = (() => {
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


return { criarGestaoLojas };
})();
const __gestaoOutras = (() => {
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
// Código do produto (v1.7.1): o valor real mora na `configurar` do
// casapratica01 (CODIGO_LOGZZ_<curto>), NUNCA em coluna de produtos
// nem nesta tela/espelho. Estado (cadastrado ✓/falta) vem de
// AdminCasa.produtos (codigo_configurado/codigo_slug, sem valor)
// via binding+secret; salvar código novo vai por Api.salvarCodigo
// da origem, que testa na plataforma e só grava se aceitar.
// Margem (margem_produtos) entra por join no produto (slug curto).
// Tradução dos campos do produto em dadosParaOrigemCasaPratica.
// Origem esperada casapratica01 0.7.0+ (loja_config/
// margem_produtos/pedidos_casa); se uma tabela ainda não existir
// lá, a sincronização traz o resto e nomeia a falta em `erros`.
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
// Slug curto do catálogo Casa Prática (mesma regra do AdminCasa da
// origem): ?produto= do checkout ou prefixo do slug. É a chave do
// código (CODIGO_LOGZZ_<curto>) e do join com margem_produtos.
const CATALOGO_CASA_CURTO = ['barbeador', 'aspirador', 'progressiva'];
function slugCurtoCasa(slugProduto, checkoutUrl) {
  const m = String(checkoutUrl || '').match(/[?&]produto=([a-z0-9-]+)/i);
  if (m && CATALOGO_CASA_CURTO.includes(m[1].toLowerCase()))
    return m[1].toLowerCase();
  const s = String(slugProduto || '').toLowerCase();
  for (const curto of CATALOGO_CASA_CURTO)
    if (s === curto || s.startsWith(curto)) return curto;
  return s;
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
  // Valor do código nunca entra aqui (mora na configurar da
  // origem); só o estado sem valor vindo do AdminCasa.produtos.
  const codigoSlug = String(p.codigo_slug ||
    slugCurtoCasa(p.slug, checkout));
  const codigoConfigurado = typeof p.codigo_configurado === 'boolean'
    ? p.codigo_configurado : null;
  const numeroOuNulo = (v) => v != null && Number.isFinite(Number(v))
    ? Number(v) : null;
  const daOrigem = {};
  for (const [k, v] of Object.entries(p))
    if ((v == null || typeof v !== 'object') &&
        !['codigo_produto', 'codigo_logzz', 'codigo',
          'hash_produto'].includes(k)) daOrigem[k] = v;
  return Object.assign(daOrigem, {
    id: p.id != null ? p.id : (p.origem_id || slug(p.nome || p.name)),
    // Estado do código sem o valor: true = "Código cadastrado ✓",
    // false = falta cadastrar, null = estado indisponível (leitura
    // pública sem secret). codigo_produto fica vazio de propósito:
    // é só o campo "colar código novo" da tela.
    codigo_produto: '',
    codigo_logzz: '',
    codigo_slug: codigoSlug,
    codigo_configurado: codigoConfigurado,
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
// Join produto x margem_produtos (slug curto/slug/nome): afiliado
// margem = comissão; próprio = preço menos custos. Sem linha de
// margem, mantém os campos do produto (tela mostra "sem margem").
function juntarMargemCasa(produtos, margens) {
  const linhas = Array.isArray(margens) ? margens : [];
  const numero = (v) => v != null && Number.isFinite(Number(v))
    ? Number(v) : null;
  return (produtos || []).map((p) => {
    const m = linhas.find((r) =>
      (r.slug && (r.slug === p.codigo_slug || r.slug === p.slug)) ||
      (r.produto_slug && (r.produto_slug === p.codigo_slug ||
        r.produto_slug === p.slug)) ||
      (r.produto_id != null && String(r.produto_id) === String(p.id)) ||
      ((r.produto || r.produto_nome || r.nome) &&
        (r.produto || r.produto_nome || r.nome) === p.nome));
    if (!m) return p;
    const preco = numero(m.preco) ?? numero(p.preco);
    const comissao = numero(m.comissao ?? m.comissao_valor);
    const custos = ['custo_fornecedor', 'frete', 'taxa', 'devolucao',
      'anuncio'].reduce((soma, k) => soma + (numero(m[k]) || 0), 0);
    const proprio = String(m.tipo_venda || '') === 'proprio';
    // Próprio sem custo levantado (ex.: Barbeador): margem a
    // levantar, nunca preço cheio fingindo 100%.
    const margem = proprio && custos === 0 &&
        !(numero(m.margem ?? m.margem_valor) > 0) ? null
      : numero(m.margem ?? m.margem_valor) ??
        (proprio ? (preco != null ? preco - custos : null) : comissao);
    const pct = numero(m.margem_percentual ?? m.comissao_percentual ??
      m.percentual ?? m.margem_porcentagem) ??
      (margem != null && preco ? margem / preco * 100 : null);
    const arred = (v) => v == null ? null : Math.round(v * 100) / 100;
    return Object.assign({}, p, {
      margem: arred(margem), margem_valor: arred(margem),
      margem_percentual: arred(pct),
      comissao: comissao != null ? arred(comissao) : p.comissao,
      custo: proprio ? arred(custos) : p.custo,
      tipo_venda: m.tipo_venda || p.tipo_venda || '',
    });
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
  for (const campo of ['categoria', 'imagem_url']) {
    if (d[campo] !== undefined)
      saida[campo] = d[campo] === '' || d[campo] === null
        ? null : String(d[campo]);
  }
  // Código do produto NÃO é coluna de produtos: codigo_produto/
  // codigo_logzz/codigo/codigo_slug/codigo_configurado nunca vão
  // p/ a tabela. Código novo é tratado à parte por
  // Api.salvarCodigo da origem (configurar), em salvarCodigoCasa.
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
  // Valor do código do produto nunca volta p/ espelho/tela.
  delete limpa.codigo_produto; delete limpa.codigo_logzz;
  delete limpa.hash_produto;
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
  // Objeto da origem casapratica01 (AdminCasa/Api) via binding +
  // secret CASAPRATICA_ADMIN_TOKEN; resposta {resultado}.
  async function chamarObjetoCasa(env, objeto, metodo, corpo) {
    const r = await chamarOrigem(env, 'casapratica01', 'POST',
      '/api/objeto/' + objeto + '/' + metodo, corpo || {});
    return r && r.resultado !== undefined ? r.resultado : r;
  }
  async function lerProdutosCasaPratica(env) {
    let erroSite = '';
    // 1) AdminCasa.produtos: produtos reais (ativos e inativos) +
    // estado do código sem valor (codigo_configurado/codigo_slug).
    try {
      const lista = await chamarObjetoCasa(env, 'AdminCasa', 'produtos');
      if (Array.isArray(lista) && lista.length) {
        const produtos = lista.map(
          (p) => normalizarProdutoCasaPratica(p, false));
        // Margem por join (margem_produtos da origem); se a tabela
        // ainda não existir, produtos vão sem margem (sem fingir).
        try {
          const margens = await chamarOrigem(env, 'casapratica01',
            'GET', '/api/dados/margem_produtos?limite=5000');
          return juntarMargemCasa(produtos,
            Array.isArray(margens) ? margens : []);
        } catch { return produtos; }
      }
      erroSite = 'AdminCasa.produtos devolveu lista vazia';
    } catch (e) { erroSite = e.message; }
    // 2) Leitura pública do catálogo (sem estado do código: null).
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
    if (loja.tipo === 'casapratica' && tabela === 'pedidos_casa') {
      // AdminCasa.pedidos garante pedidos_casa criada na origem
      // (schema do checkout) antes da leitura genérica.
      try {
        await chamarObjetoCasa(env, 'AdminCasa', 'pedidos',
          { limite: 1 });
      } catch { /* leitura abaixo nomeia a falta se persistir */ }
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
  // Código novo da Casa Prática: testa e salva na origem por
  // Api.salvarCodigo (configurar CODIGO_LOGZZ_<curto>), nunca em
  // coluna de produtos. Recusado pela plataforma = erro 422 e
  // nada do produto é salvo (mesma regra do AdminCasa da origem).
  // Devolve null quando a tela não colou código novo (vazio mantém
  // o cadastrado).
  async function salvarCodigoCasa(env, dados, idExistente) {
    const d = dados || {};
    const codigo = String(d.codigo_produto || d.codigo_logzz ||
      d.codigo || '').trim();
    if (!codigo) return null;
    let curto = String(d.codigo_slug || '').trim().toLowerCase();
    if (!CATALOGO_CASA_CURTO.includes(curto))
      curto = slugCurtoCasa(d.slug, d.checkout_url || d.link_checkout);
    if (!CATALOGO_CASA_CURTO.includes(curto) && idExistente != null) {
      try {
        const lista = await chamarObjetoCasa(env, 'AdminCasa',
          'produtos');
        const atual = (Array.isArray(lista) ? lista : [])
          .find((x) => String(x.id) === String(idExistente));
        if (atual) curto = String(atual.codigo_slug ||
          slugCurtoCasa(atual.slug, atual.checkout_url));
      } catch { /* cai no 422 abaixo com a falta exata */ }
    }
    if (!CATALOGO_CASA_CURTO.includes(curto))
      throw erro(422, 'Código do produto só existe p/ ' +
        CATALOGO_CASA_CURTO.join('/') + ' (catálogo da plataforma); ' +
        'slug "' + (d.slug || '') + '" não corresponde a nenhum. ' +
        'Nada foi salvo.');
    const teste = await chamarObjetoCasa(env, 'Api', 'salvarCodigo',
      { produto: curto, codigo });
    if (!teste || teste.aceito !== true || teste.salvo !== true)
      throw erro(422, 'Nada foi salvo: a origem não aceitou o ' +
        'código colado p/ ' + curto + ' (' +
        ((teste && teste.mensagem) || 'sem detalhe') +
        ') Confira o código e tente de novo.');
    return { codigo_slug: curto, codigo_salvo: true,
      codigo_configurado: true,
      teste: { aceito: true,
        mensagem: String(teste.mensagem || 'Código aceito.') } };
  }
  // CRUD genérico escrevendo na origem; depois relê e atualiza o espelho.
  async function registroGenerico(env, nome, tabela, corpo) {
    if (!['insert', 'update', 'delete'].includes(corpo.acao))
      throw erro(400, 'Ação inválida: use insert, update ou delete.');
    if ((corpo.acao === 'update' || corpo.acao === 'delete') &&
        !(corpo.match && Object.keys(corpo.match).length))
      throw erro(400, 'update/delete exigem match (ex.: {id: ...}).');
    let codigoCasa = null;
    if (nome === 'casapratica01' && tabela === 'produtos' &&
        corpo.acao !== 'delete')
      codigoCasa = await salvarCodigoCasa(env, corpo.dados || {},
        corpo.match && corpo.match.id);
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
      if (codigoCasa) limpas.codigo_casa = codigoCasa;
      return limpas;
    }
    const limpo = limpar(r);
    if (r && r.aviso_espelho) limpo.aviso_espelho = r.aviso_espelho;
    if (codigoCasa) limpo.codigo_casa = codigoCasa;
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
    // Casa Prática: código colado é testado/salvo na origem por
    // Api.salvarCodigo ANTES do produto (recusado = 422, nada
    // salvo); a tabela produtos nunca recebe coluna de código.
    let codigoCasa = null;
    if (loja.tipo === 'casapratica')
      codigoCasa = await salvarCodigoCasa(env, dados, corpo.id);
    const dadosSemCodigo = Object.assign({}, dados);
    if (loja.tipo === 'casapratica') {
      delete dadosSemCodigo.codigo_produto;
      delete dadosSemCodigo.codigo_logzz;
      delete dadosSemCodigo.codigo;
    }
    const r = await registroGenerico(env, nome, loja.principal, {
      acao: corpo.id ? 'update' : 'insert', dados: dadosSemCodigo,
      match: corpo.id ? { id: corpo.id } : undefined });
    const linha = Array.isArray(r) ? r[0] : r;
    const saida = { id: (linha && linha.id) || corpo.id,
      registro: linha };
    if (codigoCasa) {
      saida.codigo_salvo = true;
      saida.codigo_configurado = true;
      saida.codigo_slug = codigoCasa.codigo_slug;
      saida.teste_codigo = codigoCasa.teste;
      if (linha && typeof linha === 'object') {
        linha.codigo_configurado = true;
        linha.codigo_slug = codigoCasa.codigo_slug;
      }
    }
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
        if (loja.tipo === 'casapratica') {
          // Estado do código (sem valor) + margem join, do
          // AdminCasa.produtos/margem_produtos da origem.
          let registro = normalizarProdutoCasaPratica(linha, false);
          try {
            const todos = await lerProdutosCasaPratica(env);
            registro = todos.find(
              (x) => String(x.id) === String(id)) || registro;
          } catch { /* mantém o registro sem estado do código */ }
          return json(200, { ok: true, loja: nome, registro });
        }
        return json(200, { ok: true, loja: nome,
          registro: limparSensivel(linha) });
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


return { criarGestaoOutrasLojas };
})();
const __produtosDia = (() => {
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


return { criarProdutosDia };
})();
const __telasMotos = (() => {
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


return { criarTelasMotos };
})();
const __dinka02 = (() => {
// Dinka02 — configuração e rotas próprias sobre a API genérica do
// framework-renato (api/generica.cjs: health/versão/dados/configurar
// A–F + objetos de api/objetos.cjs em /api/objeto/:nome/:metodo).
// Objeto chama a API pelos próprios métodos: cada tela (Lojas, CRM, ERP,
// Orquestrador...) fala com /api/dados/<tabela> ou com as rotas daqui.
// Leitura pública só de lojas/canais/produtos; escrita só Admin.
// Orquestrador: preparar/adaptar é leitura de cálculo; aprovar, agendar
// e montar fila são escrita Admin — e postar não existe nesta API:
// o máximo é "preparada_sem_postar" (trava do Renato).
'use strict';

const CONFIG = {
  servico: 'dinka02',
  versao: '1.7.1',
  tabelas: ['lojas', 'canais', 'produtos', 'publicacoes',
    'publicacao_canais', 'clientes', 'interacoes', 'pedidos', 'contas',
    'estoque', 'contencao_registros', 'sincronizacoes', 'categorias', 'compras', 'publicacao_metricas',
    'financeiro_transacoes', 'importacoes', 'auditoria'],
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
            (select case when count(*) filter
               (where dados ? 'inventario13') > 0
               then count(*) filter (where dados ? 'inventario13')
               else count(*) end from lojas) as lojas,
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

      // Detalhe de um post (ver e ajustar): publicação + pacotes por
      // canal já preparados. Leitura Admin (acesso direto de
      // desenvolvimento vale; em produção exige senha/token).
      const mDetalhe = caminho.match(/^\/api\/publicacoes\/(\d+)$/);
      if (mDetalhe && req.method === 'GET') {
        exigirAdmin(req, env);
        const id = parseInt(mDetalhe[1], 10);
        const rows = await sql(env, 'select * from publicacoes where id = $1', [id]);
        if (!rows.length) throw erro(404, 'Publicação não encontrada: ' + id);
        const pacotes = await sql(env,
          `select pc.*, c.nome as canal_nome, c.tipo as canal_tipo
             from publicacao_canais pc join canais c on c.id = pc.canal_id
            where pc.publicacao_id = $1 order by c.id`, [id]);
        return json(200, { ok: true, publicacao: rows[0], pacotes });
      }

      // Salvar ajustes de um post. Editar depois de aprovada devolve
      // para aguardando aprovação (o texto novo precisa ser aprovado
      // de novo); post publicado/cancelado não edita. Nada posta.
      const mEditar = caminho.match(/^\/api\/publicacoes\/(\d+)\/editar$/);
      if (mEditar && req.method === 'POST') {
        exigirAdmin(req, env);
        const id = parseInt(mEditar[1], 10);
        const rows = await sql(env, 'select * from publicacoes where id = $1', [id]);
        if (!rows.length) throw erro(404, 'Publicação não encontrada: ' + id);
        const atual = rows[0];
        if (['publicada', 'cancelada'].includes(atual.estado))
          throw erro(409, 'Publicação ' + atual.estado + ' não pode ser ajustada.');
        const texto = (v, padrao) => v === undefined ? padrao : String(v || '');
        const numero = (v, padrao) => v === undefined || v === '' || v === null
          ? (v === undefined ? padrao : null) : Number(v);
        const dados = Object.assign({}, atual.dados || {});
        if (corpo.textos_por_canal && typeof corpo.textos_por_canal === 'object')
          dados.textos_por_canal = corpo.textos_por_canal;
        const canalIds = Array.isArray(corpo.canal_ids)
          ? corpo.canal_ids.map((n) => parseInt(n, 10)).filter(Boolean)
          : atual.canal_ids;
        const voltaAprovacao = ['aprovada', 'agendada', 'preparada_sem_postar']
          .includes(atual.estado);
        const upd = await sql(env,
          `update publicacoes set titulo=$2, texto=$3, categoria=$4,
             produto_id=$5, preco_checkout=$6, condicao=$7,
             link_checkout=$8, agendada_para=$9, canal_ids=$10::jsonb,
             dados=$11::jsonb,
             estado=case when $12 then 'aguardando_aprovacao' else estado end,
             aprovada_em=case when $12 then null else aprovada_em end,
             aprovada_por=case when $12 then '' else aprovada_por end,
             atualizado_em=now() where id=$1 returning *`,
          [id, texto(corpo.titulo, atual.titulo) || atual.titulo,
           texto(corpo.texto, atual.texto), texto(corpo.categoria, atual.categoria),
           corpo.produto_id === undefined ? atual.produto_id
             : (corpo.produto_id ? parseInt(corpo.produto_id, 10) : null),
           numero(corpo.preco_checkout, atual.preco_checkout),
           texto(corpo.condicao, atual.condicao),
           texto(corpo.link_checkout, atual.link_checkout),
           corpo.agendada_para === undefined ? atual.agendada_para
             : (corpo.agendada_para || null),
           JSON.stringify(canalIds), JSON.stringify(dados), voltaAprovacao]);
        return json(200, { ok: true, publicacao: upd[0],
          mensagem: voltaAprovacao
            ? 'Ajustes salvos. Como o texto mudou, a publicação voltou para aguardando aprovação. Nada foi postado.'
            : 'Ajustes salvos, aguardando a sua aprovação. Nada foi postado.' });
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
          if (pub.estado === 'rascunho')
            pub = orq.transitar(pub, 'aguardando_aprovacao');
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
      // (Motos03, Kaiross01, Logzz02, Casa Prática, InvistaTop01),
      // idempotente.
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
const __config = {"servico":"dinka02","versao":"1.7.1","tabelas":["lojas","canais","produtos","publicacoes","publicacao_canais","clientes","interacoes","pedidos","contas","estoque","contencao_registros","sincronizacoes","categorias","compras","publicacao_metricas","financeiro_transacoes","importacoes","auditoria"],"publicas":["lojas","canais","produtos","categorias"]};
const __pagina = "<!DOCTYPE html>\n<html lang=\"pt-BR\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Dinka02 — orquestração de lojas, marketplaces e publicações</title>\n<style>\n  :root{--fundo:#0f1420;--painel:#182032;--painel2:#1f2a44;--texto:#eef2f8;--suave:#9fb0c9;\n    --linha:#2b3a5c;--destaque:#ffb020;--ok:#37c978;--erro:#ff6b6b;--info:#4da3ff}\n  *{box-sizing:border-box} body{margin:0;font-family:system-ui,Segoe UI,Roboto,sans-serif;\n    background:var(--fundo);color:var(--texto)}\n  header{display:flex;gap:12px;align-items:center;padding:14px 20px;background:var(--painel);\n    border-bottom:1px solid var(--linha);flex-wrap:wrap}\n  header h1{font-size:20px;margin:0} header .sub{color:var(--suave);font-size:13px}\n  .selo{background:var(--destaque);color:#1a1200;border-radius:999px;padding:2px 10px;\n    font-size:12px;font-weight:700}\n  .selo.demo{background:var(--info);color:#04182e}\n  main{display:flex;min-height:calc(100vh - 60px)}\n  nav{width:240px;flex:none;background:var(--painel);border-right:1px solid var(--linha);padding:12px}\n  /* Objeto MenuLateral (framework-renato/objetos/MenuLateral.cjs):\n     submenu por assunto recolhível, como Dinka01 + Motos03. */\n  .menu-busca{width:100%;margin:0 0 12px;padding:8px 10px}\n  .menu-grupo-bloco{margin-bottom:10px}\n  .menu-grupo-titulo{display:flex;justify-content:space-between;align-items:center;\n    width:100%;background:none;border:0;cursor:pointer;padding:7px 10px;\n    text-transform:uppercase;letter-spacing:.06em;font-size:11px;font-weight:700;\n    color:var(--suave)}\n  .menu-grupo-bloco.com-ativa .menu-grupo-titulo{color:var(--destaque)}\n  .menu-chevron{transition:transform .2s}\n  .menu-grupo-bloco:not(.aberto) .menu-chevron{transform:rotate(-90deg)}\n  .menu-grupo-bloco:not(.aberto) .menu-itens{display:none}\n  .menu-item{display:block;width:100%;text-align:left;background:none;border:0;\n    color:var(--texto);padding:9px 12px;border-radius:8px;cursor:pointer;font-size:14px}\n  .menu-item:hover{background:var(--painel2)}\n  .menu-item.ativo{background:var(--painel2);color:var(--destaque);font-weight:700;\n    box-shadow:inset 2px 0 var(--destaque)}\n  .menu-vazio{color:var(--suave);font-size:13px;padding:8px 10px}\n  /* Objeto MenuSuperior (framework-renato/objetos/MenuSuperior.cjs):\n     caminho Grupo › Tela + área \"Meus atalhos\" editável no topo. */\n  .barra-superior{display:flex;gap:16px;align-items:center;flex-wrap:wrap;\n    width:100%;border-top:1px solid var(--linha);padding-top:10px}\n  .caminho-tela{color:var(--suave);font-size:13px;white-space:nowrap}\n  .caminho-tela strong{color:var(--texto)}\n  .meus-atalhos{display:flex;gap:8px;align-items:center;flex-wrap:wrap;flex:1}\n  .meus-atalhos-titulo{color:var(--suave);font-size:12px;text-transform:uppercase;\n    letter-spacing:.06em;font-weight:700}\n  .atalho-chip{display:inline-flex;align-items:center;gap:2px;background:var(--painel2);\n    border:1px solid var(--linha);border-radius:999px;padding:2px 4px 2px 12px}\n  .atalho-chip.ativo{border-color:var(--destaque)}\n  .atalho-abrir{background:none;border:0;color:var(--texto);cursor:pointer;\n    font-size:13px;padding:4px 2px}\n  .atalho-chip.ativo .atalho-abrir{color:var(--destaque);font-weight:700}\n  .atalho-remover{background:none;border:0;color:var(--suave);cursor:pointer;\n    font-size:15px;line-height:1;padding:2px 6px;border-radius:999px}\n  .atalho-remover:hover{color:var(--erro)}\n  .atalho-adicionar{width:auto;margin:0;padding:6px 8px;font-size:13px}\n  .meus-atalhos.arrastando{outline:2px dashed var(--destaque);outline-offset:4px;\n    border-radius:12px}\n  section{flex:1;padding:20px;max-width:1180px}\n  h2{margin:0 0 6px} .explica{color:var(--suave);margin:0 0 16px;max-width:760px}\n  .cartoes{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px}\n  .cartao{background:var(--painel);border:1px solid var(--linha);border-radius:12px;padding:16px}\n  .cartao .num{font-size:30px;font-weight:800;color:var(--destaque)}\n  .cartao .rot{color:var(--suave);font-size:13px}\n  table{width:100%;border-collapse:collapse;background:var(--painel);border-radius:12px;overflow:hidden}\n  th,td{padding:10px 12px;border-bottom:1px solid var(--linha);text-align:left;font-size:14px;vertical-align:top}\n  th{color:var(--suave);font-size:12px;text-transform:uppercase;letter-spacing:.04em}\n  .estado{border-radius:999px;padding:2px 9px;font-size:12px;font-weight:700;white-space:nowrap}\n  .e-ok{background:#123d26;color:var(--ok)} .e-espera{background:#3d2f08;color:var(--destaque)}\n  .e-erro{background:#3d1414;color:var(--erro)} .e-neutro{background:var(--painel2);color:var(--suave)}\n  form.grade{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px;\n    background:var(--painel);border:1px solid var(--linha);border-radius:12px;padding:16px;margin-bottom:16px}\n  label{font-size:13px;color:var(--suave);display:block}\n  input,select,textarea{width:100%;margin-top:4px;padding:9px;border-radius:8px;\n    border:1px solid var(--linha);background:var(--fundo);color:var(--texto);font-size:14px}\n  textarea{min-height:84px} .largo{grid-column:1/-1}\n  button.acao,a.acao{background:var(--destaque);color:#1a1200;border:0;border-radius:8px;\n    padding:10px 16px;font-weight:700;cursor:pointer;display:inline-block}\n  button.secundario{background:var(--painel2);color:var(--texto);border:1px solid var(--linha);\n    border-radius:8px;padding:8px 12px;cursor:pointer}\n  .trava{background:#2a2105;border:1px solid var(--destaque);border-radius:12px;padding:14px 16px;margin:14px 0}\n  .pacote{background:var(--painel);border:1px solid var(--linha);border-radius:12px;padding:14px;margin:10px 0}\n  .pacote pre{white-space:pre-wrap;font-family:inherit;margin:8px 0}\n  .aviso{color:var(--destaque);font-size:13px}\n  #mensagem{position:fixed;right:16px;bottom:16px;max-width:520px;border-radius:12px;\n    padding:14px 16px;display:none;z-index:9}\n  #mensagem.ok{background:#123d26;color:#d8ffe9;display:block}\n  #mensagem.erro{background:#3d1414;color:#ffe1e1;display:block}\n  #mensagem .texto{user-select:all;white-space:pre-wrap}\n  .chave{background:var(--painel);border:1px solid var(--linha);border-radius:12px;padding:16px;margin:12px 0}\n  .chave .linha{display:flex;gap:10px} .chave input{flex:1}\n  small{color:var(--suave)} a{color:var(--info)}\n  @media(max-width:760px){main{flex-direction:column}nav{width:auto}\n    .menu-itens{display:flex;flex-wrap:wrap}.menu-item{width:auto}}\n</style>\n</head>\n<body>\n<header>\n  <h1 id=\"marca-nome\">Dinka02</h1>\n  <span class=\"sub\" id=\"marca-slogan\">Orquestração das suas lojas, marketplaces, CRM, ERP e publicações — num lugar só.</span>\n  <span class=\"selo\" id=\"selo-versao\">v1.4.0</span>\n  <span class=\"selo demo\" id=\"selo-modo\" hidden>demonstração local — nada gravado, nada postado</span>\n  <span class=\"selo demo\" id=\"selo-desenvolvimento\" hidden>desenvolvimento — acesso direto ativo</span>\n  <button class=\"acao\" id=\"acesso-direto\" hidden>Acesso direto (desenvolvimento)</button>\n  <span class=\"sub\" id=\"usuario-atual\"></span>\n  <button class=\"secundario\" id=\"botao-notificacoes\">Notificações</button>\n  <div class=\"barra-superior\">\n    <span class=\"caminho-tela\" id=\"caminho-tela\"></span>\n    <div id=\"atalhos-topo\"></div>\n    <small id=\"atalhos-onde\"></small>\n  </div>\n</header>\n<main>\n  <nav id=\"menu\">\n    <input class=\"menu-busca\" id=\"menu-busca\" type=\"search\"\n      placeholder=\"Buscar tela no menu…\" aria-label=\"Buscar tela no menu\">\n    <div id=\"menu-grupos\"></div>\n    <p><small>Arraste uma tela do menu para “Meus atalhos” no topo.\n      Clique no assunto para recolher/abrir o submenu.</small></p>\n  </nav>\n  <section id=\"tela\"></section>\n</main>\n<div id=\"mensagem\" role=\"status\"></div>\n\n<script>\n'use strict';\n// ===== Mensagens no padrão Renato: erro fica fixo e copiável; sucesso some em 6s.\nconst Mensagem = {\n  mostrar(texto, ok) {\n    const caixa = document.getElementById('mensagem');\n    caixa.className = ok ? 'ok' : 'erro';\n    caixa.innerHTML = '<div class=\"texto\"></div>' +\n      (ok ? '' : '<div style=\"margin-top:8px\"><button class=\"secundario\" id=\"msg-copiar\">Copiar</button> ' +\n        '<button class=\"secundario\" id=\"msg-fechar\">Fechar</button></div>');\n    caixa.querySelector('.texto').textContent = texto;\n    if (ok) setTimeout(() => { caixa.className = ''; caixa.style.display = 'none'; }, 6000);\n    else {\n      caixa.style.display = 'block';\n      document.getElementById('msg-fechar').onclick = () => { caixa.style.display = 'none'; };\n      document.getElementById('msg-copiar').onclick = () => navigator.clipboard.writeText(texto);\n    }\n  },\n  ok: (t) => Mensagem.mostrar(t, true),\n  erro: (t) => Mensagem.mostrar(t, false),\n};\n\n// ===== Transporte: cada objeto chama a API pelos próprios métodos.\n// Acesso direto de desenvolvimento: com o interruptor de produção\n// DESLIGADO, a tela pede o passe sozinha (sem token manual) e\n// aprovar/agendar/salvar funcionam. Com produção LIGADA, /api/modo\n// diz acessoDireto=false, nada é pedido e senha/token são exigidos.\nlet promessaAcessoDireto = null;\nfunction garantirAcessoDireto() {\n  if (sessionStorage.getItem('dinka02_admin_token') ||\n      sessionStorage.getItem('acesso_desenvolvimento'))\n    return Promise.resolve(true);\n  if (!promessaAcessoDireto) promessaAcessoDireto = (async () => {\n    try {\n      const modo = await (await fetch('/api/modo')).json();\n      if (!modo.acessoDireto) return false; // produção: trava mantida\n      const r = await fetch('/api/acesso-direto',\n        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });\n      const d = await r.json().catch(() => ({}));\n      if (!r.ok || !d.acesso) return false;\n      sessionStorage.setItem('acesso_desenvolvimento', d.acesso);\n      const selo = document.getElementById('selo-desenvolvimento');\n      if (selo) selo.hidden = false;\n      const botao = document.getElementById('acesso-direto');\n      if (botao) botao.hidden = true;\n      return true;\n    } catch (e) { return false; }\n  })();\n  return promessaAcessoDireto;\n}\n\nconst Transporte = {\n  token: () => sessionStorage.getItem('dinka02_admin_token') || '',\n  async chamar(caminho, opcoes, jaTentouAcesso) {\n    const r = await fetch(caminho, Object.assign({ headers: {} }, opcoes || {}, {\n      headers: Object.assign({ 'Content-Type': 'application/json',\n        'X-Requested-With': 'XMLHttpRequest' },\n        Transporte.token() ? { 'X-Admin-Token': Transporte.token() }\n          : (sessionStorage.getItem('acesso_desenvolvimento')\n            ? { 'X-Acesso-Desenvolvimento':\n                sessionStorage.getItem('acesso_desenvolvimento') } : {}),\n        (opcoes && opcoes.headers) || {}),\n    }));\n    const dados = await r.json().catch(() => ({}));\n    if (r.status === 401 && !jaTentouAcesso &&\n        caminho !== '/api/acesso-direto' && caminho !== '/api/modo') {\n      // Passe vencido/ausente: em desenvolvimento renova sozinho e\n      // repete uma vez; em produção garantirAcessoDireto devolve\n      // false e o 401 aparece como está (senha/token exigidos).\n      sessionStorage.removeItem('acesso_desenvolvimento');\n      promessaAcessoDireto = null;\n      if (await garantirAcessoDireto())\n        return Transporte.chamar(caminho, opcoes, true);\n    }\n    if (!r.ok) throw new Error(dados.erro || ('HTTP ' + r.status));\n    return dados;\n  },\n  listar: (tabela) => Transporte.chamar('/api/dados/' + tabela + '?limite=500'),\n  inserir: (tabela, dados) => Transporte.chamar('/api/dados/' + tabela,\n    { method: 'POST', body: JSON.stringify({ acao: 'insert', dados }) }),\n  atualizar: (tabela, dados, match) => Transporte.chamar('/api/dados/' + tabela,\n    { method: 'POST', body: JSON.stringify({ acao: 'update', dados, match }) }),\n};\n\n// ===== Dados de demonstração (mesmos fatos do db/seed.sql) usados só\n// enquanto o banco Neon do Dinka02 não existe. Marcados na tela.\nconst DEMO = {\n  lojas: [\n    { id: 1, nome: 'Motos03', tipo: 'loja_propria', url: 'https://e-motos.net.br', plataforma: 'github-pages', estado: 'ativa', observacao: 'Loja principal; produtos promovidos pelo Dinka02.' },\n    { id: 2, nome: 'Kaiross01', tipo: 'loja_propria', url: 'https://kaiross01.linkportal.workers.dev', plataforma: 'cloudflare', estado: 'ativa', observacao: 'Loja própria Pix (Asaas); checkout reserva da contenção.' },\n    { id: 3, nome: 'Logzz02', tipo: 'afiliado', url: 'https://linkportal.github.io/logzz/', plataforma: 'logzz', estado: 'ativa', observacao: 'Venda afiliada paga na entrega, sem aparecer.' },\n    { id: 4, nome: 'InvistaTop01', tipo: 'vitrine', url: 'https://invista.top', plataforma: 'wix', estado: 'ativa', observacao: 'Vitrine de imóveis no Wix.' },\n  ],\n  canais: [\n    ['Casa Prática — Facebook','facebook','redes_sociais','principal','a_criar','Conta/Página nova com dados reais do Renato; 1º post apresentação sem link.'],\n    ['Casa Prática — Instagram','instagram','redes_sociais','principal','a_criar','Mesmo nome Casa Prática; aquecer antes de vender.'],\n    ['Casa Prática — TikTok','tiktok','redes_sociais','principal','a_criar','Vídeo só com as mãos (sem aparecer).'],\n    ['Casa Prática — YouTube','youtube','redes_sociais','reserva','a_criar','Vídeos de uso dos produtos, sem aparecer.'],\n    ['Casa Prática — WhatsApp','whatsapp','redes_sociais','principal','a_criar','Número da loja: decisão aberta (eSIM/chip x virtual).'],\n    ['Casa Prática — E-mail','email','redes_sociais','reserva','a_criar','E-mail da loja separado do pessoal.'],\n    ['Logzz','marketplace','marketplaces','principal','vinculado','Afiliado ativo. Cookie 0 dia: reenviar link no mesmo dia.'],\n    ['Mercado Livre','marketplace','marketplaces','principal','a_vincular','Vincular quando for vender por lá.'],\n    ['Shopee','marketplace','marketplaces','reserva','a_vincular','Sem CNPJ de loja; só com estoque próprio pequeno.'],\n    ['Amazon','marketplace','marketplaces','reserva','a_vincular','A vincular quando fizer sentido.'],\n    ['invista.top (Wix)','site','sites','principal','vinculado','Vitrine Wix do InvistaTop01.'],\n    ['Site Wix 2','site','sites','principal','a_cadastrar','Cadastrar endereço real.'],\n    ['Site Wix 3','site','sites','reserva','a_cadastrar','Cadastrar endereço real.'],\n    ['Site Wix 4','site','sites','reserva','a_cadastrar','Cadastrar endereço real.'],\n  ].map((c, i) => ({ id: i + 1, nome: c[0], tipo: c[1], grupo: c[2], papel: c[3], estado: c[4], observacao: c[5] })),\n  produtos: [\n    { id: 1, nome: 'Aspirador de Pó Portátil', categoria: 'casa', preco: 139.99, comissao: 56.00,\n      link_checkout: 'https://entrega.logzz.com.br/pay/memgnygdg/oxnro-1-unidade',\n      condicao: 'frete grátis, paga na entrega', fonte: 'logzz', ativo: true },\n    { id: 2, nome: 'Progressiva Vegetal Creme', categoria: 'beleza', preco: 150, comissao: 67.50,\n      link_checkout: 'https://entrega.logzz.com.br/pay/memknl6wl/nova-oferta--01-prog-sem-entrega-garantida-1907',\n      condicao: '1 unidade, frete grátis, paga na entrega', fonte: 'logzz', ativo: true },\n    { id: 3, nome: 'Volt R1 (Motos03)', categoria: 'moto elétrica', link_checkout: 'https://e-motos.net.br', fonte: 'motos03', ativo: true },\n  ],\n  publicacoes: [\n    { id: 1, titulo: 'Casa Prática chegou',\n      texto: 'Oi! A Casa Prática é a nossa lojinha de utilidades para o dia a dia: produtos práticos, preço claro e pagamento na entrega quando disponível. Fica por aqui que vem coisa boa.',\n      categoria: 'casa utilidades', estado: 'aguardando_aprovacao', canal_ids: [1, 2] },\n  ],\n  publicacao_canais: [],\n  clientes: [], interacoes: [], pedidos: [], contas: [], estoque: [], contencao_registros: [],\n};\nlet MODO_DEMO = false;\nconst CACHE = {};\n\nasync function carregar(tabela) {\n  try {\n    const linhas = await Transporte.listar(tabela);\n    CACHE[tabela] = Array.isArray(linhas) ? linhas : [];\n    return CACHE[tabela];\n  } catch (e) {\n    // Demonstração SÓ sem banco/API (arquivo local, servidor fora).\n    // Na nuvem com banco criado, erro de leitura (ex.: produção sem\n    // senha) aparece como erro de verdade — nunca disfarçado de\n    // demonstração, que era o defeito visto em 27/12.\n    let bancoNoAr = false;\n    try {\n      const h = await (await fetch('/api/health')).json();\n      bancoNoAr = h.database === 'neon conectado';\n    } catch (e2) { /* sem API: demonstração local */ }\n    if (bancoNoAr) {\n      Mensagem.erro('Não consegui ler \"' + tabela + '\": ' + e.message +\n        ' Se o interruptor de produção estiver ligado, entre com senha/token Admin.');\n      CACHE[tabela] = CACHE[tabela] || [];\n      return CACHE[tabela];\n    }\n    MODO_DEMO = true;\n    document.getElementById('selo-modo').hidden = false;\n    CACHE[tabela] = CACHE[tabela] || structuredClone(DEMO[tabela] || []);\n    return CACHE[tabela];\n  }\n}\nasync function gravar(tabela, dados) {\n  if (MODO_DEMO) {\n    dados.id = (CACHE[tabela].length + 1);\n    CACHE[tabela].push(dados);\n    Mensagem.ok('Guardado só nesta demonstração local. Com o banco Dinka02 criado, grava de verdade.');\n    return dados;\n  }\n  const r = await Transporte.inserir(tabela, dados);\n  Mensagem.ok('Salvo.');\n  return Array.isArray(r) ? r[0] : r;\n}\n\n// ===== Objetos: cada um chama a API pelos próprios métodos (padrão VFP).\nconst ObjetoLojas = { listar: () => carregar('lojas'), salvar: (d) => gravar('lojas', d) };\nconst ObjetoCanais = {\n  listar: () => carregar('canais'),\n  porGrupo: async (g) => (await carregar('canais')).filter((c) => c.grupo === g),\n  salvar: (d) => gravar('canais', d),\n};\nconst ObjetoProdutos = { listar: () => carregar('produtos'), salvar: (d) => gravar('produtos', d) };\nconst ObjetoCrm = {\n  clientes: () => carregar('clientes'), salvarCliente: (d) => gravar('clientes', d),\n  interacoes: () => carregar('interacoes'),\n};\nconst ObjetoErp = {\n  pedidos: () => carregar('pedidos'), contas: () => carregar('contas'),\n  estoque: () => carregar('estoque'), salvarConta: (d) => gravar('contas', d),\n};\nconst ObjetoPublicacoes = {\n  listar: () => carregar('publicacoes'),\n  fila: () => carregar('publicacao_canais'),\n  salvar: (d) => gravar('publicacoes', d),\n  async preparar(publicacao, canais) {\n    if (!MODO_DEMO) {\n      try {\n        return await Transporte.chamar('/api/publicacoes/preparar',\n          { method: 'POST', body: JSON.stringify({ publicacao, canais }) });\n      } catch (e) { /* cai para a prévia local abaixo */ }\n    }\n    return { pacotes: canais.map((c) => adaptarLocal(publicacao, c)),\n             problemas_contencao: validarLocal(publicacao, canais) };\n  },\n  async acao(id, acao, corpo) {\n    if (MODO_DEMO) throw new Error('Sem banco conectado nesta tela (demonstração local): abra o Dinka02 na nuvem para aprovar/agendar de verdade.');\n    return Transporte.chamar('/api/publicacoes/' + id + '/' + acao,\n      { method: 'POST', body: JSON.stringify(corpo || {}) });\n  },\n  detalhe: (id) => Transporte.chamar('/api/publicacoes/' + id),\n  editar: (id, dados) => Transporte.chamar('/api/publicacoes/' + id + '/editar',\n    { method: 'POST', body: JSON.stringify(dados) }),\n};\n\n// Prévia local da adaptação (espelho de api/orquestrador.cjs).\nconst REGRAS = { facebook:[2000,true,3], instagram:[2200,false,10], tiktok:[2200,false,8],\n  youtube:[5000,true,5], whatsapp:[1000,true,0], email:[5000,true,0],\n  marketplace:[2000,false,0], site:[8000,true,0] };\nfunction adaptarLocal(pub, canal) {\n  const [limite, aceitaLink, maxTags] = REGRAS[canal.tipo] || REGRAS.site;\n  const avisos = [];\n  let texto = String(pub.texto || '').trim();\n  if (pub.preco_checkout != null && pub.preco_checkout !== '') {\n    const preco = 'R$ ' + Number(pub.preco_checkout).toFixed(2).replace('.', ',');\n    if (!texto.includes(preco)) texto += '\\nPreço no checkout: ' + preco +\n      (pub.condicao ? ' — ' + pub.condicao : '');\n  }\n  const aquecendo = ['a_criar', 'aquecendo'].includes(canal.estado);\n  if (pub.link_checkout && aceitaLink && !aquecendo) texto += '\\n' + pub.link_checkout;\n  if (pub.link_checkout && aquecendo) avisos.push('Contenção: canal ' + canal.estado + ' — link de venda retirado.');\n  if (pub.link_checkout && !aceitaLink && canal.tipo !== 'marketplace') {\n    avisos.push('Sem link clicável neste canal: usar \"link na bio\".'); texto += '\\nLink na bio.';\n  }\n  const tags = String(pub.categoria || '').split(/\\s+/).filter((h) => h.length > 2)\n    .slice(0, maxTags).map((h) => '#' + h.toLowerCase());\n  if (tags.length) texto += '\\n' + tags.join(' ');\n  return { canal_nome: canal.nome, canal_tipo: canal.tipo, titulo: pub.titulo,\n    texto: texto.slice(0, limite), estado: 'preparada_sem_postar', avisos };\n}\nfunction validarLocal(pub, canais) {\n  const problemas = [];\n  const texto = (pub.titulo + ' ' + pub.texto).toLowerCase();\n  for (const p of ['emagreça','cura ','milagre','renda garantida','fique rico'])\n    if (texto.includes(p)) problemas.push('Promessa proibida (\"' + p.trim() + '\"): reescreva.');\n  for (const c of canais) {\n    if (c.estado === 'bloqueado') problemas.push('Canal ' + c.nome + ' bloqueado: recorrer e corrigir a causa.');\n    if (c.estado === 'a_criar') problemas.push('Canal ' + c.nome + ' ainda não criado (dados do Renato, clique dele). Pacote fica só preparado.');\n  }\n  return problemas;\n}\n</script>\n<script>\n// ===== Telas\nconst esc = (v) => String(v == null ? '' : v).replace(/[&<>\"']/g,\n  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c]));\nconst moeda = (v) => v == null || v === '' ? '—' :\n  'R$ ' + Number(v).toFixed(2).replace('.', ',');\nfunction seloEstado(estado) {\n  const classe = ['ativa','vinculado','publicada','aprovada','aprovado','enviado','entregue','cliente','recorrente'].includes(estado) ? 'e-ok'\n    : ['aguardando_aprovacao','pronto_sem_credencial','a_criar','a_vincular','a_cadastrar','aquecendo','agendada','preparada_sem_postar','lead','novo','aberta'].includes(estado) ? 'e-espera'\n    : ['bloqueado','erro','cancelada','limitado'].includes(estado) ? 'e-erro' : 'e-neutro';\n  return '<span class=\"estado ' + classe + '\">' + esc(String(estado || '').replace(/_/g, ' ')) + '</span>';\n}\nfunction tabela(colunas, linhas) {\n  if (!linhas.length) return '<p class=\"explica\">Nada cadastrado ainda.</p>';\n  return '<table><tr>' + colunas.map((c) => '<th>' + esc(c[0]) + '</th>').join('') + '</tr>' +\n    linhas.map((l) => '<tr>' + colunas.map((c) => '<td>' + c[1](l) + '</td>').join('') + '</tr>').join('') +\n    '</table>';\n}\nconst tela = () => document.getElementById('tela');\nfunction cabecalho(titulo, explica) {\n  return '<h2>' + esc(titulo) + '</h2><p class=\"explica\">' + esc(explica) + '</p>';\n}\nfunction ligarFormulario(id, aoEnviar) {\n  document.getElementById(id).onsubmit = async (ev) => {\n    ev.preventDefault();\n    const dados = Object.fromEntries(new FormData(ev.target).entries());\n    try { await aoEnviar(dados); } catch (e) { Mensagem.erro(e.message); }\n  };\n}\n\n\n// ===== Gestão absorvida do Dinka01: financeiro, importações, IA, auditoria.\nconst ObjetoGestao = {\n  financeiro: () => Transporte.chamar('/api/dinka02/financeiro'),\n  salvarTransacao: (d) => Transporte.chamar('/api/dinka02/financeiro',\n    { method: 'POST', body: JSON.stringify(d) }),\n  excluirTransacao: (id) => Transporte.chamar('/api/dinka02/financeiro/' + id,\n    { method: 'DELETE' }),\n  importacoes: () => Transporte.chamar('/api/dinka02/importacoes'),\n  salvarImportacao: (d) => Transporte.chamar('/api/dinka02/importacoes',\n    { method: 'POST', body: JSON.stringify(d) }),\n  avancarImportacao: (id, estado) => Transporte.chamar(\n    '/api/dinka02/importacoes/' + id,\n    { method: 'PUT', body: JSON.stringify({ estado }) }),\n  assistente: (pergunta) => Transporte.chamar('/api/dinka02/assistente',\n    { method: 'POST', body: JSON.stringify({ pergunta }) }),\n  auditoria: () => Transporte.chamar('/api/dinka02/auditoria?limite=200'),\n};\n// Backup completo (padrão Motos03, framework api/backup.cjs): todas as\n// tabelas de dados menos configurar/credenciais; restaurar por id sem\n// apagar; aviso quando passar de 7 dias sem backup.\nconst ObjetoBackup = {\n  diagnose: () => Transporte.chamar('/api/dinka02/backup/diagnose'),\n  exportar: () => Transporte.chamar('/api/dinka02/backup/export'),\n  restaurar: (payload) => Transporte.chamar('/api/dinka02/backup/import',\n    { method: 'POST', body: JSON.stringify({ payload }) }),\n};\n// Anúncios de produto nos marketplaces: preparar por canal a partir\n// do catálogo, validar, fila com aprovação, enviar só aprovado e\n// com credencial conectada. Sem credencial fica pronto e a tela\n// mostra a falta exata. Shopee somente leitura: nunca publica.\nconst ObjetoAnuncios = {\n  listar: () => Transporte.chamar('/api/dinka02/anuncios'),\n  preparar: (dados) => Transporte.chamar('/api/dinka02/anuncios/preparar',\n    { method: 'POST', body: JSON.stringify(dados) }),\n  editar: (id, dados) => Transporte.chamar('/api/dinka02/anuncios/' + id,\n    { method: 'PUT', body: JSON.stringify(dados) }),\n  acao: (id, acao, corpo) => Transporte.chamar(\n    '/api/dinka02/anuncios/' + id + '/' + acao,\n    { method: 'POST', body: JSON.stringify(corpo || {}) }),\n  excluir: (id) => Transporte.chamar('/api/dinka02/anuncios/' + id,\n    { method: 'DELETE' }),\n  revalidarTodos: () => Transporte.chamar(\n    '/api/dinka02/anuncios/revalidar-todos',\n    { method: 'POST', body: '{}' }),\n  enviarAprovacaoTodos: () => Transporte.chamar(\n    '/api/dinka02/anuncios/enviar-aprovacao-todos',\n    { method: 'POST', body: '{}' }),\n};\nfunction baixar(nome, texto, tipo) {\n  const a = document.createElement('a');\n  a.href = URL.createObjectURL(new Blob([texto], { type: tipo }));\n  a.download = nome; a.click(); URL.revokeObjectURL(a.href);\n}\nfunction precisaToken(titulo, e) {\n  tela().innerHTML = cabecalho(titulo, 'Gestão absorvida do Dinka01.') +\n    '<div class=\"trava\">Cole o token Admin na tela Admin. (' + esc(e.message) + ')</div>';\n}\n\n// ===== Uso diário v1.2.0: dashboard de indicadores, produtos com\n// busca/filtro/ordenação, edição em massa, duplicar, CSV e alertas\n// de estoque baixo (api/produtos-dia.cjs). Atalhos rápidos ligam\n// direto na tela certa, já com o filtro aplicado quando faz sentido.\nconst ObjetoDia = {\n  dashboard: () => Transporte.chamar('/api/dinka02/dashboard'),\n  produtos: (qs) => Transporte.chamar('/api/dinka02/produtos-dia?' + qs),\n  massa: (ids, acao, valor) => Transporte.chamar(\n    '/api/dinka02/produtos-dia/massa',\n    { method: 'POST', body: JSON.stringify({ ids, acao, valor }) }),\n  duplicar: (id) => Transporte.chamar(\n    '/api/dinka02/produtos-dia/' + id + '/duplicar',\n    { method: 'POST', body: '{}' }),\n  importarCsv: (csv) => Transporte.chamar(\n    '/api/dinka02/produtos-dia/importar-csv',\n    { method: 'POST', body: JSON.stringify({ csv }) }),\n};\nfunction estoqueProdutoDia(p) {\n  const d = p.dados || {};\n  const v = p.estoque != null ? p.estoque\n    : (d.stock != null ? d.stock : d.estoque);\n  return v == null || v === '' ? null : Number(v);\n}\nfunction seloEstoque(estoque, limite) {\n  const lim = limite == null ? 5 : limite;\n  if (estoque == null) return '<span class=\"estado e-neutro\">sem info</span>';\n  if (estoque <= 0) return '<span class=\"estado e-erro\">sem estoque</span>';\n  if (estoque <= lim)\n    return '<span class=\"estado e-espera\">baixo: ' + estoque + '</span>';\n  return esc(estoque);\n}\nfunction csvProdutosDia(produtos) {\n  const escapar = (v) => {\n    const s = v == null ? '' : String(v);\n    return /[\";\\n]/.test(s) ? '\"' + s.replace(/\"/g, '\"\"') + '\"' : s;\n  };\n  const dec = (v) => v == null || v === '' ? '' :\n    String(Math.round(Number(v) * 100) / 100).replace('.', ',');\n  const linhas = ['id;nome;categoria;preco;comissao;fonte;estoque;' +\n    'ativo;link_checkout;condicao'];\n  for (const p of produtos) {\n    const est = estoqueProdutoDia(p);\n    linhas.push([p.id, p.nome, p.categoria || '', dec(p.preco),\n      dec(p.comissao), p.fonte || '', est == null ? '' : est,\n      p.ativo ? 'sim' : 'nao', p.link_checkout || '', p.condicao || '']\n      .map(escapar).join(';'));\n  }\n  return linhas.join('\\r\\n') + '\\r\\n';\n}\nfunction atalhosRapidosHtml() {\n  const atalhos = [\n    ['gestao', 'Gestão das Lojas (preço/estoque na origem)'],\n    ['produtos', 'Produtos e alertas de estoque'],\n    ['erp', 'Pedidos e estoque (ERP)'],\n    ['inbox', 'Inbox / WhatsApp'],\n    ['orquestrador', 'Aprovar publicações'],\n    ['marketplaces', 'Marketplaces e anúncios'],\n    ['relatorio', 'Relatório semanal'],\n    ['financeiro', 'Financeiro'],\n    ['backup', 'Backup'],\n  ];\n  return '<h3>Atalhos rápidos</h3><p>' + atalhos.map(([id, rot]) =>\n    '<button class=\"secundario\" data-atalho-rapido=\"' + id + '\">' +\n    esc(rot) + '</button>').join(' ') + '</p>';\n}\nfunction ligarAtalhosRapidos() {\n  document.querySelectorAll('[data-atalho-rapido]').forEach((b) => {\n    b.onclick = () => abrir(b.dataset.atalhoRapido);\n  });\n}\n\nconst TELAS = {\n  async dashboard() {\n    let d = null;\n    try { d = await ObjetoDia.dashboard(); } catch (e) { d = null; }\n    if (!d) {\n      // Demonstração local/sem Admin: contagens do que a tela lê.\n      const [lojas, canais, produtos, pubs] = await Promise.all([\n        ObjetoLojas.listar(), ObjetoCanais.listar(),\n        ObjetoProdutos.listar(), ObjetoPublicacoes.listar()]);\n      d = { produtos: { total: produtos.length,\n          ativos: produtos.filter((p) => p.ativo).length,\n          sem_preco: produtos.filter((p) => p.ativo && p.preco == null).length,\n          sem_estoque: 0, estoque_baixo: 0, valor_estoque: 0 },\n        estoque_critico: [], pedidos: null, contas: null,\n        financeiro_mes: null,\n        publicacoes: { aguardando: pubs.filter((p) =>\n          p.estado === 'aguardando_aprovacao').length },\n        inbox: null,\n        canais: { total: canais.length,\n          vinculados: canais.filter((c) => c.estado === 'vinculado').length,\n          a_criar: canais.filter((c) => c.estado === 'a_criar').length },\n        lojas: lojas.length };\n    }\n    let graficos = null;\n    try { graficos = await ObjetoTelas.graficos(); }\n    catch (e) { graficos = null; }\n    const cartao = (rot, num, telaAlvo) =>\n      '<div class=\"cartao\"' + (telaAlvo\n        ? ' data-atalho-rapido=\"' + telaAlvo + '\" style=\"cursor:pointer\"'\n        : '') + '><div class=\"num\">' + num + '</div><div class=\"rot\">' +\n      rot + '</div></div>';\n    const p = d.produtos || {};\n    const alertas = [];\n    if (p.sem_estoque) alertas.push(p.sem_estoque +\n      ' produto(s) sem estoque');\n    if (p.estoque_baixo) alertas.push(p.estoque_baixo +\n      ' com estoque baixo (até ' + (d.limite_baixo ?? 5) + ')');\n    if (p.sem_preco) alertas.push(p.sem_preco +\n      ' produto(s) ativo(s) sem preço verificado');\n    if (d.publicacoes && d.publicacoes.aguardando)\n      alertas.push(d.publicacoes.aguardando +\n        ' publicação(ões) aguardando a sua aprovação');\n    if (d.inbox && d.inbox.conversas_abertas)\n      alertas.push(d.inbox.conversas_abertas + ' conversa(s) aberta(s)' +\n        (d.inbox.nao_lidas ? ' (' + d.inbox.nao_lidas + ' não lidas)' : ''));\n    if (d.contas && d.contas.vencidas)\n      alertas.push(d.contas.vencidas + ' conta(s) vencida(s) em aberto');\n    tela().innerHTML = cabecalho('Dashboard',\n      'Indicadores do dia das suas lojas num lugar só. Número sem ' +\n      'registro aparece como —: nada é inventado. Clique num cartão ' +\n      'para ir à tela.') +\n      (alertas.length\n        ? '<div class=\"trava\"><strong>Precisa de atenção:</strong> ' +\n          alertas.map(esc).join(' · ') +\n          '. <button class=\"secundario\" id=\"dash-ver-estoque\">' +\n          'Ver produtos em alerta</button></div>'\n        : '<div class=\"trava\"><strong>Sem alerta agora:</strong> ' +\n          'estoque, aprovações e contas em dia pelo que está ' +\n          'registrado. Nada é postado sem a sua aprovação.</div>') +\n      '<div class=\"cartoes\">' +\n      cartao('Produtos ativos / total',\n        (p.ativos ?? '—') + ' / ' + (p.total ?? '—'), 'produtos') +\n      cartao('Sem estoque + estoque baixo',\n        (p.sem_estoque ?? 0) + ' + ' + (p.estoque_baixo ?? 0), 'produtos') +\n      cartao('Valor em estoque (preço × estoque)',\n        moeda(p.valor_estoque), 'produtos') +\n      cartao('Pedidos abertos',\n        d.pedidos ? d.pedidos.abertos : '—', 'erp') +\n      cartao('Vendas registradas (7 dias)',\n        d.pedidos ? moeda(d.pedidos.valor_semana) : '—', 'relatorio') +\n      cartao('Vendas registradas (30 dias)',\n        d.pedidos ? moeda(d.pedidos.valor_30d) : '—', 'relatorio') +\n      cartao('Comissão registrada (30 dias)',\n        d.pedidos ? moeda(d.pedidos.comissao_30d) : '—', 'relatorio') +\n      cartao('A receber / a pagar (aberto)',\n        d.contas ? moeda(d.contas.a_receber) + ' / ' +\n          moeda(d.contas.a_pagar) : '—', 'erp') +\n      cartao('Financeiro do mês (receitas − despesas pagas)',\n        d.financeiro_mes ? moeda(d.financeiro_mes.receitas_mes -\n          d.financeiro_mes.despesas_mes) : '—', 'financeiro') +\n      cartao('Publicações aguardando aprovação',\n        d.publicacoes ? d.publicacoes.aguardando : '—', 'orquestrador') +\n      cartao('Conversas abertas no Inbox',\n        d.inbox ? d.inbox.conversas_abertas : '—', 'inbox') +\n      cartao('Canais vinculados / cadastrados',\n        d.canais ? d.canais.vinculados + ' / ' + d.canais.total : '—',\n        'canais') +\n      cartao('Lojas orquestradas', d.lojas ?? '—', 'lojas') +\n      '</div>' +\n      graficosDashboardHtml(graficos) +\n      atalhosRapidosHtml() +\n      ((d.estoque_critico || []).length\n        ? '<h3>Estoque crítico (menor primeiro)</h3>' + tabela([\n            ['Produto', (x) => '<strong>' + esc(x.nome) + '</strong>'],\n            ['Fonte', (x) => esc(x.fonte)],\n            ['Preço', (x) => moeda(x.preco)],\n            ['Estoque', (x) => seloEstoque(x.estoque, d.limite_baixo)]],\n            d.estoque_critico)\n        : '') +\n      (p.por_fonte\n        ? '<p><small>Produtos por fonte: ' +\n          Object.entries(p.por_fonte).map(([f, n]) =>\n            esc(f) + ': ' + n).join(' · ') + '</small></p>'\n        : '');\n    ligarAtalhosRapidos();\n    const btnEstoque = document.getElementById('dash-ver-estoque');\n    if (btnEstoque) btnEstoque.onclick = () => {\n      sessionStorage.setItem('prod_estoque', 'alerta');\n      abrir('produtos');\n    };\n  },\n\n  async lojas() {\n    const lojas = await ObjetoLojas.listar();\n    // Saúde da gestão absorvida: ligação interna (binding) e token\n    // da loja presentes ou a falta exata — sem fingir conectado.\n    let saudeHtml = '';\n    try {\n      const g = await Transporte.chamar('/api/dinka02/gestao-outras/lojas');\n      saudeHtml = '<h3>Gestão das lojas absorvidas</h3>' +\n        '<p class=\"explica\">Kaiross01, Logzz02, Casa Prática e ' +\n        'InvistaTop01 são geridas daqui (Gestão das Lojas). Motos03 ' +\n        'entra pela mesma tela. Abaixo, o que está ligado de verdade ' +\n        'e o que falta. Casa Prática lê os produtos sem token ' +\n        '(catálogo do site ou reserva verificada); salvar na origem ' +\n        'dela espera o Admin do site casapratica01.</p>' +\n        tabela([['Loja', (l) => '<strong>' + esc(l.nome) + '</strong>' +\n            '<br><small>' + esc(l.base || '') + '</small>'],\n          ['Ligação interna', (l) => l.binding_presente\n            ? 'presente (' + esc(l.binding) + ')'\n            : 'FALTA o binding ' + esc(l.binding) +\n              ' — republicar o Worker dinka02' +\n              (l.leitura_publica\n                ? ' (a leitura tenta o endereço público e a reserva ' +\n                  'verificada enquanto isso)' : '')],\n          ['Token da loja', (l) => l.token_configurado\n            ? 'configurado no servidor'\n            : l.leitura_publica\n              ? 'sem token ainda: leitura dos produtos funciona; ' +\n                'salvar na origem espera o Admin do site'\n              : 'FALTA o token Admin da loja no servidor — ' +\n                'republicar grava por dentro da configurar dela'],\n          ['Ações', () => '<button class=\"secundario\" ' +\n            'data-abrir-gestao> Abrir Gestão das Lojas</button>']],\n          g.lojas || []);\n    } catch (e) {\n      saudeHtml = '<div class=\"trava\">Não consegui ler a saúde da ' +\n        'gestão das lojas: ' + esc(e.message) + '</div>';\n    }\n    // Inventário das 13 lojas (declarado 29/12/2026), agrupado por\n    // origem. Motos03/Logzz02/InvistaTop01 são sistemas relacionados\n    // e não contam nas 13.\n    const inventario = lojas.filter((l) => l.dados &&\n      l.dados.inventario13)\n      .sort((a, b) => a.dados.inventario13.numero -\n        b.dados.inventario13.numero);\n    const relacionados = lojas.filter((l) => !(l.dados &&\n      l.dados.inventario13));\n    const grupos = [['Motos03', 'Motos03 — 7 departamentos ainda juntos'],\n      ['Wix', 'Wix — 4 sites'], ['Kaiross01', 'Kaiross01'],\n      ['Casa Prática', 'Casa Prática']];\n    const linhaLoja = [\n      ['#', (l) => l.dados && l.dados.inventario13\n        ? l.dados.inventario13.numero : '—'],\n      ['Nome', (l) => '<strong>' + esc(l.nome) + '</strong>' +\n        (l.dados && l.dados.inventario13\n          ? '<br><small>' + esc(l.dados.inventario13.papel) + '</small>'\n          : l.dados && l.dados.relacao_inventario\n            ? '<br><small>' + esc(l.dados.relacao_inventario) +\n              '</small>' : '')],\n      ['Endereço', (l) => l.url\n        ? '<a href=\"' + esc(l.url) + '\" target=\"_blank\" ' +\n          'rel=\"noopener\">' + esc(l.url) + '</a>' : '—'],\n      ['Plataforma', (l) => esc(l.plataforma)],\n      ['Estado', (l) => seloEstado(l.estado)],\n      ['Observação', (l) => esc(l.observacao)]];\n    tela().innerHTML = cabecalho('Lojas — inventário das 13',\n      'Suas 13 lojas (declarado em 29/12/2026): 7 departamentos ' +\n      'ainda juntos no Motos03, 4 sites Wix, Kaiross01 e Casa ' +\n      'Prática. Registradas: ' + inventario.length + ' de 13. ' +\n      'Motos03, Logzz02 e InvistaTop01 são os sistemas relacionados ' +\n      'e não contam nas 13.') +\n      '<p><button class=\"acao\" id=\"registrar-inventario\">' +\n      'Registrar/atualizar o inventário das 13 lojas</button> ' +\n      '<small>Idempotente: rodar de novo atualiza sem duplicar e ' +\n      'sem apagar nada. Também atualiza o link do site da Casa ' +\n      'Prática nos Canais/Contenção.</small></p>' +\n      (inventario.length\n        ? grupos.map(([grupo, titulo]) => {\n            const doGrupo = inventario.filter((l) =>\n              l.dados.inventario13.grupo === grupo);\n            return doGrupo.length\n              ? '<h3>' + titulo + ' (' + doGrupo.length + ')</h3>' +\n                tabela(linhaLoja, doGrupo) : '';\n          }).join('')\n        : '<div class=\"trava\">Inventário ainda não registrado: ' +\n          'clique em “Registrar/atualizar o inventário das 13 ' +\n          'lojas”.</div>' + tabela(linhaLoja, lojas)) +\n      (relacionados.length\n        ? '<h3>Sistemas relacionados (não contam nas 13)</h3>' +\n          tabela(linhaLoja, relacionados) : '') +\n      saudeHtml +\n      '<h3>Cadastrar loja</h3><form class=\"grade\" id=\"f-loja\">' +\n      '<label>Nome<input name=\"nome\" required></label>' +\n      '<label>Tipo<select name=\"tipo\"><option>loja_propria</option><option>afiliado</option><option>vitrine</option></select></label>' +\n      '<label>Endereço<input name=\"url\" placeholder=\"https://\"></label>' +\n      '<label>Plataforma<input name=\"plataforma\"></label>' +\n      '<div><button class=\"acao\">Salvar loja</button></div></form>';\n    tela().querySelectorAll('[data-abrir-gestao]').forEach((b) =>\n      b.onclick = () => abrir('gestao'));\n    document.getElementById('registrar-inventario').onclick =\n      async () => {\n        try {\n          const r = await Transporte.chamar(\n            '/api/dinka02/inventario-lojas/registrar',\n            { method: 'POST', body: '{}' });\n          Mensagem.ok(r.mensagem + ' Site da Casa Prática: ' +\n            (r.site_casa_pratica.no_ar ? 'no ar'\n              : 'ainda não respondia (' +\n                r.site_casa_pratica.detalhe + ')') + '.');\n          TELAS.lojas();\n        } catch (e) { Mensagem.erro(e.message); }\n      };\n    ligarFormulario('f-loja', async (d) => { await ObjetoLojas.salvar(d); TELAS.lojas(); });\n  },\n\n  async marketplaces() {\n    let dados;\n    try {\n      dados = await Transporte.chamar('/api/dinka02/marketplaces/estado');\n    } catch (e) {\n      tela().innerHTML = cabecalho('Marketplaces — assistente de credenciais',\n        'Passo a passo por canal, um campo por vez.') +\n        '<div class=\"trava\">Não consegui ler o estado dos canais: ' + esc(e.message) +\n        ' Em desenvolvimento o acesso direto é automático; em produção, entre com senha/token Admin.</div>';\n      return;\n    }\n    const registros = dados.canais || [];\n    const resumoMkt = dados.resumo || {};\n    const proximo = resumoMkt.proximo_passo || null;\n    const resumoHtml = '<div class=\"pacote\"><strong>Credenciais: ' +\n      esc(resumoMkt.texto || 'estado lido dos canais.') + '</strong>' +\n      (proximo\n        ? '<p style=\"margin:8px 0 0\"><strong>Próximo passo:</strong> ' +\n          esc(proximo.texto) + ' <button class=\"acao\" id=\"mkt-proximo\">' +\n          (proximo.acao === 'testar' ? 'Testar agora'\n            : 'Abrir o assistente') + '</button></p>'\n        : '<p style=\"margin:8px 0 0\">Todos os canais conectados e testados.</p>') +\n      '<p style=\"margin:8px 0 0\"><small>Conectado aqui é só o que o ' +\n      'teste de conexão confirmou no canal — credencial salva sem ' +\n      'teste aparece como aguardando teste, nunca como conectado.</small></p></div>';\n    const seloReal = (estado) => seloEstado(\n      estado === 'conectado' ? 'vinculado'\n      : estado === 'pronto_para_testar' ? 'aguardando_aprovacao'\n      : estado === 'erro' ? 'bloqueado' : 'a_vincular')\n      .replace(/>[^<]*</, '>' + esc(String(estado || 'sem_credencial').replace(/_/g, ' ')) + '<');\n    tela().innerHTML = cabecalho('Marketplaces — assistente de credenciais',\n      'Um canal por vez, um campo por vez, com onde pegar cada dado. ' +\n      'Cada campo salvo fica cifrado e nunca aparece de novo na tela. ' +\n      'Ao completar, o sistema envia a credencial cifrada para a motos03 ' +\n      'guardar no Neon do Motos — você não cola token de outro sistema aqui.') +\n      resumoHtml +\n      (dados.motos_disponivel ? '' :\n        '<div class=\"trava\"><strong>Estado real indisponível agora:</strong> ' +\n        esc((dados.falta_motos || []).join(' ')) +\n        ' Você ainda pode salvar os campos: ficam cifrados aqui e são enviados quando isso for corrigido.</div>') +\n      tabela([['Canal', (c) => '<strong>' + esc(c.nome) + '</strong>' +\n          (c.registro_nome && c.registro_nome !== c.nome ? '<br><small>' + esc(c.registro_nome) + '</small>' : '') +\n          (c.somente_leitura ? '<br><small>somente leitura</small>' : '')],\n        ['Estado real', (c) => seloReal(c.estado_real) +\n          (c.ultimo_teste ? '<br><small>último teste: ' + (c.ultimo_teste.ok ? 'ok' : 'erro') +\n            ' em ' + esc(String(c.ultimo_teste.em || '').slice(0, 16).replace('T', ' ')) + '</small>' : '')],\n        ['O que falta', (c) => esc((c.falta || []).join(' ') || '—')],\n        ['Campos salvos no assistente', (c) => esc(\n          (c.assistente.campos_salvos || []).join(', ') || 'nenhum') +\n          (c.assistente.progresso\n            ? '<br><small>' + c.assistente.progresso.salvos + ' de ' +\n              c.assistente.progresso.obrigatorios +\n              ' campos obrigatórios</small>' : '')],\n        ['Ações', (c) => '<button class=\"acao\" data-assistente=\"' + c.canal + '|' +\n            (c.channel_site_id || '') + '\">Configurar passo a passo</button> ' +\n          '<button class=\"secundario\" data-testar-canal=\"' + c.canal + '|' +\n            (c.channel_site_id || '') + '\">Testar conexão</button>']],\n        registros) +\n      '<div id=\"assistente-credencial\"></div>' +\n      '<div id=\"anuncios-marketplace\"></div>';\n    desenharAnuncios();\n    tela().querySelectorAll('[data-testar-canal]').forEach((b) =>\n      b.onclick = async () => {\n        const [canal, id] = b.dataset.testarCanal.split('|');\n        try {\n          const r = await Transporte.chamar('/api/dinka02/marketplaces/testar',\n            { method: 'POST', body: JSON.stringify(\n              { canal, channel_site_id: id ? Number(id) : null }) });\n          if (r.ok) Mensagem.ok(r.mensagem);\n          else Mensagem.erro(r.mensagem + ((r.falta || []).length ? ' Falta: ' + r.falta.join(' ') : ''));\n          TELAS.marketplaces();\n        } catch (e) { Mensagem.erro(e.message); }\n      });\n    tela().querySelectorAll('[data-assistente]').forEach((b) =>\n      b.onclick = () => {\n        const [canal, id] = b.dataset.assistente.split('|');\n        const reg = registros.find((c) => c.canal === canal &&\n          String(c.channel_site_id || '') === id);\n        if (reg) desenharAssistente(reg, null);\n      });\n    const btnProximo = document.getElementById('mkt-proximo');\n    if (btnProximo && proximo) btnProximo.onclick = () => {\n      const reg = registros.find((c) => c.canal === proximo.canal);\n      if (!reg) return;\n      if (proximo.acao === 'testar') {\n        const b = tela().querySelector('[data-testar-canal=\"' +\n          reg.canal + '|' + (reg.channel_site_id || '') + '\"]');\n        if (b) b.click();\n      } else desenharAssistente(reg, null);\n    };\n    function desenharAssistente(reg, passoForcado) {\n      const salvos = reg.assistente.campos_salvos || [];\n      const faltando = reg.assistente.faltando || [];\n      let passo = passoForcado != null ? passoForcado\n        : reg.campos.findIndex((c) => faltando.includes(c.chave));\n      if (passo < 0) passo = reg.campos.length - 1;\n      const campo = reg.campos[passo];\n      const jaSalvo = salvos.includes(campo.chave);\n      document.getElementById('assistente-credencial').innerHTML =\n        '<div class=\"pacote\"><h3>' + esc(reg.nome) + ' — passo ' + (passo + 1) +\n        ' de ' + reg.campos.length + ': ' + esc(campo.rotulo) + '</h3>' +\n        '<p class=\"explica\">' + esc(reg.aviso || '') + '</p>' +\n        '<p><strong>Onde pegar:</strong></p><ol>' +\n        campo.onde.map((p) => '<li>' + esc(p) + '</li>').join('') + '</ol>' +\n        (reg.link_autorizacao && campo.chave === 'codigo'\n          ? '<p><a href=\"' + esc(reg.link_autorizacao) +\n            '\" target=\"_blank\" rel=\"noopener\"><strong>Autorizar no Bling</strong></a> ' +\n            '(abre o Bling; depois copie o código que volta no endereço)</p>' : '') +\n        (jaSalvo ? '<p class=\"aviso\">Este campo já está salvo cifrado. ' +\n          'Cole de novo só se quiser trocar o valor.</p>' : '') +\n        '<form class=\"grade\" id=\"f-campo-canal\">' +\n        '<label class=\"largo\">' + esc(campo.rotulo) +\n        (campo.obrigatorio ? '' : ' (opcional)') +\n        '<input name=\"valor\" type=\"password\" autocomplete=\"off\" ' +\n        'placeholder=\"Cole aqui — use o olhinho para conferir\"></label>' +\n        '<div><button class=\"acao\">Salvar este campo cifrado</button> ' +\n        (passo > 0 ? '<button class=\"secundario\" type=\"button\" id=\"passo-voltar\">Voltar</button> ' : '') +\n        (!campo.obrigatorio && passo < reg.campos.length - 1\n          ? '<button class=\"secundario\" type=\"button\" id=\"passo-pular\">Pular este campo</button> ' : '') +\n        '<button class=\"secundario\" type=\"button\" id=\"assistente-limpar\">Recomeçar (apagar campos salvos)</button>' +\n        '</div></form>' +\n        '<p><small>Progresso: ' + reg.campos.map((c) =>\n          (salvos.includes(c.chave) ? '✓ ' : '○ ') + esc(c.rotulo)).join(' · ') +\n        '</small></p></div>';\n      document.getElementById('assistente-credencial')\n        .scrollIntoView({ behavior: 'smooth' });\n      const voltar = document.getElementById('passo-voltar');\n      if (voltar) voltar.onclick = () => desenharAssistente(reg, passo - 1);\n      const pular = document.getElementById('passo-pular');\n      if (pular) pular.onclick = () => desenharAssistente(reg, passo + 1);\n      document.getElementById('assistente-limpar').onclick = async () => {\n        if (!confirm('Apagar os campos temporários salvos de ' + reg.nome +\n            '? Credencial já enviada ao canal não é mexida.')) return;\n        try {\n          const r = await Transporte.chamar('/api/dinka02/marketplaces/limpar',\n            { method: 'POST', body: JSON.stringify({ canal: reg.canal,\n              channel_site_id: reg.channel_site_id }) });\n          Mensagem.ok(r.mensagem); TELAS.marketplaces();\n        } catch (e) { Mensagem.erro(e.message); }\n      };\n      ligarFormulario('f-campo-canal', async (d) => {\n        const r = await Transporte.chamar('/api/dinka02/marketplaces/campo',\n          { method: 'POST', body: JSON.stringify({ canal: reg.canal,\n            channel_site_id: reg.channel_site_id, campo: campo.chave,\n            valor: d.valor }) });\n        Mensagem.ok(r.mensagem +\n          ((r.falta || []).length ? ' Falta: ' + r.falta.join(' ') : ''));\n        TELAS.marketplaces();\n      });\n    }\n    // ---- Publicar produto nos marketplaces (fila com aprovação) ----\n    async function desenharAnuncios() {\n      const caixa = document.getElementById('anuncios-marketplace');\n      if (!caixa) return;\n      let fila;\n      try { fila = await ObjetoAnuncios.listar(); }\n      catch (e) {\n        caixa.innerHTML = '<h3>Publicar produto nos marketplaces</h3>' +\n          '<div class=\"trava\">Não consegui ler a fila de anúncios: ' +\n          esc(e.message) + '</div>';\n        return;\n      }\n      const listaErros = (a) => {\n        const v = a.validacao || {};\n        const erros = (v.erros || []).map((e) =>\n          '<div>✗ ' + esc(e.mensagem) + '</div>').join('');\n        const avisos = (v.avisos || []).map((x) =>\n          '<div><small>⚠ ' + esc(x) + '</small></div>').join('');\n        return (erros || '<div>✓ validação do canal OK</div>') + avisos +\n          (a.ultimo_erro ? '<div>✗ último envio: ' +\n            esc(a.ultimo_erro) + '</div>' : '');\n      };\n      const botoes = (a) => {\n        const b = [];\n        if (a.estado !== 'enviado')\n          b.push('<button class=\"secundario\" data-an-editar=\"' + a.id +\n            '\">Editar</button>');\n        if (a.estado === 'rascunho')\n          b.push('<button class=\"acao\" data-an-acao=\"enviar-aprovacao|' +\n            a.id + '\">Enviar para aprovação</button>');\n        if (a.estado === 'aguardando_aprovacao') {\n          b.push('<button class=\"acao\" data-an-acao=\"aprovar|' + a.id +\n            '\">Aprovar</button>');\n          b.push('<button class=\"secundario\" data-an-acao=\"devolver|' +\n            a.id + '\">Devolver</button>');\n        }\n        if (['aprovado', 'pronto_sem_credencial'].includes(a.estado) ||\n            (a.estado === 'erro' && a.aprovado_em))\n          b.push('<button class=\"acao\" data-an-acao=\"enviar|' + a.id +\n            '\">Enviar ao canal</button>');\n        if (a.estado !== 'enviado') {\n          b.push('<button class=\"secundario\" data-an-acao=\"revalidar|' +\n            a.id + '\">Revalidar</button>');\n          b.push('<button class=\"secundario\" data-an-excluir=\"' + a.id +\n            '\">Excluir</button>');\n        }\n        if (a.url_externa)\n          b.push('<a href=\"' + esc(a.url_externa) +\n            '\" target=\"_blank\" rel=\"noopener\">ver anúncio</a>');\n        return b.join(' ');\n      };\n      caixa.innerHTML =\n        '<h3>Publicar produto nos marketplaces</h3>' +\n        '<p class=\"explica\">Escolha um produto do catálogo e os canais: ' +\n        'o sistema prepara um anúncio por canal em rascunho, valida ' +\n        '(título, preço igual ao de origem, estoque, imagens, ' +\n        'categoria) e coloca na fila. <strong>Nada é enviado sem a ' +\n        'sua aprovação</strong> e, sem credencial conectada, o anúncio ' +\n        'fica pronto mostrando exatamente o que falta. Shopee é ' +\n        'somente leitura: nunca publica.</p>' +\n        '<form class=\"grade\" id=\"f-anuncio-preparar\">' +\n        '<label class=\"largo\">Produto do catálogo<select name=\"produto_id\" required>' +\n        (fila.produtos || []).map((p) => '<option value=\"' + p.id + '\">' +\n          esc(p.nome) + ' — ' + esc(p.fonte || '') + ' — ' +\n          (p.preco == null ? 'sem preço verificado' : moeda(p.preco)) +\n          ' — estoque ' + (p.estoque == null ? 'desconhecido' : p.estoque) +\n          ' — ' + p.imagens + ' imagem(ns)</option>').join('') +\n        '</select></label>' +\n        '<div class=\"largo\"><strong>Canais:</strong> ' +\n        (fila.canais || []).map((c) =>\n          '<label style=\"display:inline-block;margin-right:14px\">' +\n          '<input type=\"checkbox\" name=\"canal_' + c.canal + '\" value=\"1\"' +\n          (c.somente_leitura ? '' : ' checked') + '> ' + esc(c.nome) +\n          ' <small>(' + esc(String(c.estado_real).replace(/_/g, ' ')) +\n          ')</small></label>').join('') + '</div>' +\n        '<label>Estoque real (se o catálogo não trouxer)' +\n        '<input name=\"estoque\" type=\"number\" min=\"0\" step=\"1\"></label>' +\n        '<label>Categoria do canal (Mercado Livre: category_id MLBxxxx)' +\n        '<input name=\"categoria_canal\"></label>' +\n        '<label class=\"largo\">Imagens do produto (uma URL https por linha, se o catálogo não trouxer)' +\n        '<textarea name=\"imagens\"></textarea></label>' +\n        '<label class=\"largo\">Descrição (opcional)' +\n        '<textarea name=\"descricao\"></textarea></label>' +\n        '<div><button class=\"acao\">Preparar anúncios (rascunho)</button></div></form>' +\n        '<h4>Fila de anúncios (' + (fila.resumo ? fila.resumo.total : 0) +\n        ')</h4>' +\n        '<p class=\"explica\">' +\n        (fila.resumo\n          ? fila.resumo.aguardando_aprovacao + ' aguardando sua aprovação · ' +\n            fila.resumo.prontos_sem_credencial + ' prontos sem credencial · ' +\n            fila.resumo.aprovados + ' aprovados · ' +\n            fila.resumo.enviados + ' enviados · ' +\n            fila.resumo.com_erro_validacao + ' com erro de validação · ' +\n            fila.resumo.rascunhos_validos + ' rascunhos válidos'\n          : '') + '</p>' +\n        '<p><button class=\"secundario\" id=\"an-revalidar-todos\">' +\n        'Conferir a fila inteira contra o catálogo</button> ' +\n        '<button class=\"secundario\" id=\"an-aprovacao-todos\">' +\n        'Enviar rascunhos válidos para aprovação</button></p>' +\n        '<form class=\"grade\" id=\"f-an-filtro\">' +\n        '<label>Buscar na fila<input id=\"an-busca\" ' +\n        'placeholder=\"produto, título, canal…\"></label>' +\n        '<label>Estado<select id=\"an-estado\"><option value=\"\">todos</option>' +\n        ['rascunho', 'aguardando_aprovacao', 'aprovado',\n         'pronto_sem_credencial', 'enviado', 'erro'].map((e) =>\n          '<option value=\"' + e + '\">' + e.replace(/_/g, ' ') +\n          '</option>').join('') + '</select></label></form>' +\n        '<div id=\"an-fila-tabela\">' +\n        tabela([['Produto / canal', (a) => '<strong>' +\n            esc(a.produto_nome_atual || (a.dados || {}).produto_nome || '') +\n            '</strong><br>' + esc(a.canal_nome || a.canal) +\n            (a.somente_leitura ? '<br><small>somente leitura</small>' : '')],\n          ['Anúncio', (a) => esc(a.titulo) + '<br>' + moeda(a.preco) +\n            ' (origem ' + moeda(a.preco_origem) + ') · estoque ' +\n            (a.estoque == null ? '?' : a.estoque) + ' · ' +\n            (a.imagens || []).length + ' imagem(ns)' +\n            (a.categoria_canal ? '<br><small>categoria do canal: ' +\n              esc(a.categoria_canal) + '</small>' : '')],\n          ['Estado', (a) => seloEstado(a.estado) +\n            (a.aprovado_em ? '<br><small>aprovado por ' +\n              esc(a.aprovado_por || 'Renato') + '</small>' : '') +\n            (a.anuncio_externo_id ? '<br><small>id no canal: ' +\n              esc(a.anuncio_externo_id) + '</small>' : '')],\n          ['Validação do canal', listaErros],\n          ['O que falta de credencial', (a) => esc(\n            (a.falta_credencial || []).join(' ') || '— nada: conectado')],\n          ['Ações', botoes]], fila.anuncios || []) +\n        '</div><div id=\"anuncio-editar\"></div>';\n      // Busca/filtro na fila já lida (sem nova chamada) + massa.\n      const desenharFilaFiltrada = () => {\n        const termo = (document.getElementById('an-busca').value || '')\n          .toLowerCase();\n        const estado = document.getElementById('an-estado').value;\n        const filtrados = (fila.anuncios || []).filter((a) =>\n          (!estado || a.estado === estado) &&\n          (!termo || (String(a.produto_nome_atual || '') + ' ' +\n            a.titulo + ' ' + (a.canal_nome || a.canal))\n            .toLowerCase().includes(termo)));\n        document.getElementById('an-fila-tabela').innerHTML =\n          '<p><small>' + filtrados.length + ' de ' +\n          (fila.anuncios || []).length + ' anúncio(s)</small></p>' +\n          tabela([['Produto / canal', (a) => '<strong>' +\n              esc(a.produto_nome_atual || (a.dados || {}).produto_nome || '') +\n              '</strong><br>' + esc(a.canal_nome || a.canal)],\n            ['Estado', (a) => seloEstado(a.estado)],\n            ['Validação do canal', listaErros],\n            ['O que falta de credencial', (a) => esc(\n              (a.falta_credencial || []).join(' ') || '— nada: conectado')],\n            ['Ações', botoes]], filtrados);\n        ligarBotoesAnuncios();\n      };\n      document.getElementById('an-busca').oninput = desenharFilaFiltrada;\n      document.getElementById('an-estado').onchange = desenharFilaFiltrada;\n      document.getElementById('an-revalidar-todos').onclick = async () => {\n        try {\n          const r = await ObjetoAnuncios.revalidarTodos();\n          Mensagem.ok(r.mensagem);\n        } catch (e) { Mensagem.erro(e.message); }\n        desenharAnuncios();\n      };\n      document.getElementById('an-aprovacao-todos').onclick = async () => {\n        if (!confirm('Enviar todos os rascunhos válidos para a fila ' +\n            'de aprovação? Isso não aprova nem envia ao canal — ' +\n            'você aprova um a um depois.')) return;\n        try {\n          const r = await ObjetoAnuncios.enviarAprovacaoTodos();\n          Mensagem.ok(r.mensagem);\n        } catch (e) { Mensagem.erro(e.message); }\n        desenharAnuncios();\n      };\n      ligarFormulario('f-anuncio-preparar', async (d) => {\n        const canais = (fila.canais || []).map((c) => c.canal)\n          .filter((c) => d['canal_' + c]);\n        if (!canais.length)\n          throw new Error('Escolha pelo menos um canal.');\n        const ajustes = {};\n        if (d.estoque !== '') ajustes.estoque = Number(d.estoque);\n        if (d.categoria_canal) ajustes.categoria_canal = d.categoria_canal;\n        if (d.imagens.trim()) ajustes.imagens = d.imagens;\n        if (d.descricao.trim()) ajustes.descricao = d.descricao;\n        const r = await ObjetoAnuncios.preparar(\n          { produto_id: Number(d.produto_id), canais, ajustes });\n        Mensagem.ok(r.mensagem);\n        desenharAnuncios();\n      });\n      const ligarBotoesAnuncios = () => {\n      caixa.querySelectorAll('[data-an-acao]').forEach((b) =>\n        b.onclick = async () => {\n          const [acao, id] = b.dataset.anAcao.split('|');\n          try {\n            const r = await ObjetoAnuncios.acao(Number(id), acao,\n              acao === 'aprovar' ? { aprovado_por: 'Renato' } : {});\n            if (r.ok === false)\n              Mensagem.erro(r.mensagem || r.erro ||\n                'Não foi: veja a fila.');\n            else Mensagem.ok(r.mensagem || 'Feito.');\n          } catch (e) { Mensagem.erro(e.message); }\n          desenharAnuncios();\n        });\n      caixa.querySelectorAll('[data-an-excluir]').forEach((b) =>\n        b.onclick = async () => {\n          if (!confirm('Excluir este anúncio da fila?')) return;\n          try {\n            const r = await ObjetoAnuncios.excluir(\n              Number(b.dataset.anExcluir));\n            Mensagem.ok(r.mensagem);\n          } catch (e) { Mensagem.erro(e.message); }\n          desenharAnuncios();\n        });\n      caixa.querySelectorAll('[data-an-editar]').forEach((b) =>\n        b.onclick = () => {\n          const a = (fila.anuncios || []).find((x) =>\n            String(x.id) === b.dataset.anEditar);\n          if (!a) return;\n          const alvo = document.getElementById('anuncio-editar');\n          alvo.innerHTML = '<div class=\"pacote\"><h4>Editar anúncio #' +\n            a.id + ' — ' + esc(a.canal_nome || a.canal) + '</h4>' +\n            '<p class=\"explica\">Salvar volta o anúncio para rascunho ' +\n            '(aprovação anterior é invalidada). O preço precisa ser ' +\n            'igual ao de origem: ' + moeda(a.preco_origem) + '.</p>' +\n            '<form class=\"grade\" id=\"f-anuncio-editar\">' +\n            '<label class=\"largo\">Título<input name=\"titulo\" value=\"' +\n            esc(a.titulo) + '\"></label>' +\n            '<label>Preço<input name=\"preco\" type=\"number\" step=\"0.01\" value=\"' +\n            (a.preco == null ? '' : a.preco) + '\"></label>' +\n            '<label>Estoque<input name=\"estoque\" type=\"number\" step=\"1\" min=\"0\" value=\"' +\n            (a.estoque == null ? '' : a.estoque) + '\"></label>' +\n            '<label>Categoria de origem<input name=\"categoria\" value=\"' +\n            esc(a.categoria) + '\"></label>' +\n            '<label>Categoria do canal<input name=\"categoria_canal\" value=\"' +\n            esc(a.categoria_canal) + '\"></label>' +\n            '<label>SKU/código<input name=\"sku\" value=\"' +\n            esc(a.sku) + '\"></label>' +\n            '<label class=\"largo\">Imagens (uma URL https por linha)' +\n            '<textarea name=\"imagens\">' +\n            esc((a.imagens || []).join('\\n')) + '</textarea></label>' +\n            '<label class=\"largo\">Descrição<textarea name=\"descricao\">' +\n            esc(a.descricao) + '</textarea></label>' +\n            '<div><button class=\"acao\">Salvar ajustes</button></div>' +\n            '</form></div>';\n          alvo.scrollIntoView({ behavior: 'smooth' });\n          ligarFormulario('f-anuncio-editar', async (d) => {\n            const r = await ObjetoAnuncios.editar(a.id, {\n              titulo: d.titulo, descricao: d.descricao,\n              preco: d.preco === '' ? null : Number(d.preco),\n              estoque: d.estoque === '' ? null : Number(d.estoque),\n              categoria: d.categoria,\n              categoria_canal: d.categoria_canal, sku: d.sku,\n              imagens: d.imagens });\n            Mensagem.ok(r.mensagem);\n            desenharAnuncios();\n          });\n        });\n      };\n      ligarBotoesAnuncios();\n    }\n  },\n  async produtos() {\n    const estado = {\n      busca: sessionStorage.getItem('prod_busca') || '',\n      fonte: sessionStorage.getItem('prod_fonte') || '',\n      categoria: sessionStorage.getItem('prod_categoria') || '',\n      ativo: sessionStorage.getItem('prod_ativo') || '',\n      estoque: sessionStorage.getItem('prod_estoque') || '',\n      ordenar: sessionStorage.getItem('prod_ordenar') || 'nome',\n    };\n    const qs = new URLSearchParams(Object.assign({}, estado,\n      { limite: '2000' })).toString();\n    let dados = null;\n    try { dados = await ObjetoDia.produtos(qs); } catch (e) { dados = null; }\n    let produtos; let alertas; let fontes; let categorias;\n    const [lojasP, categoriasP] = await Promise.all([\n      ObjetoLojas.listar(), carregar('categorias')]);\n    if (dados) {\n      produtos = dados.produtos; alertas = dados.alertas;\n      fontes = dados.fontes; categorias = dados.categorias;\n    } else {\n      // Demonstração local: filtra no navegador o que já foi lido.\n      const todos = await ObjetoProdutos.listar();\n      fontes = [...new Set(todos.map((x) => x.fonte).filter(Boolean))].sort();\n      categorias = [...new Set(todos.map((x) =>\n        x.categoria).filter(Boolean))].sort();\n      produtos = todos.filter((x) =>\n        (!estado.busca || String(x.nome).toLowerCase()\n          .includes(estado.busca.toLowerCase())) &&\n        (!estado.fonte || x.fonte === estado.fonte) &&\n        (!estado.categoria || x.categoria === estado.categoria));\n      alertas = { total: todos.length,\n        ativos: todos.filter((x) => x.ativo).length,\n        sem_estoque: 0, estoque_baixo: 0,\n        sem_preco: todos.filter((x) => x.ativo && x.preco == null).length };\n    }\n    const nomeLoja = (id) =>\n      (lojasP.find((l) => l.id === id) || {}).nome || '';\n    const opcoes = (valores, atual, rotuloVazio) =>\n      '<option value=\"\">' + rotuloVazio + '</option>' + valores.map((v) => {\n        const [valor, rot] = Array.isArray(v) ? v : [v, v];\n        return '<option value=\"' + esc(valor) + '\"' +\n          (atual === valor ? ' selected' : '') + '>' + esc(rot) + '</option>';\n      }).join('');\n    tela().innerHTML = cabecalho('Produtos',\n      'Catálogo unificado das suas lojas e fontes. Busca, filtro, ' +\n      'ordenação, seleção para edição em massa, duplicar e CSV. ' +\n      'Preço/comissão só quando verificados. Editar aqui vale no ' +\n      'Dinka02; produto sincronizado volta ao valor da origem na ' +\n      'próxima sincronização — para valer na vitrine, use a Gestão ' +\n      'das Lojas.') +\n      '<p><button class=\"acao\" id=\"sincronizar\">Sincronizar produtos e categorias de todas as lojas</button> ' +\n      '<button class=\"secundario\" id=\"prod-exportar\">Exportar CSV (filtrados)</button> ' +\n      '<label class=\"secundario\" style=\"display:inline-block;padding:8px 12px;border:1px solid var(--linha);border-radius:8px;cursor:pointer\">' +\n      'Importar CSV<input type=\"file\" id=\"prod-importar\" accept=\".csv,text/csv\" hidden></label> ' +\n      '<small>CSV: id;nome;categoria;preco;comissao;fonte;estoque;ativo;link_checkout;condicao — ' +\n      'reimportar atualiza por id ou nome+fonte, sem duplicar.</small></p>' +\n      '<p><strong>' + alertas.total + ' produtos (' + alertas.ativos +\n      ' ativos)</strong> · ' +\n      '<span class=\"estado e-erro\">' + alertas.sem_estoque +\n      ' sem estoque</span> <span class=\"estado e-espera\">' +\n      alertas.estoque_baixo + ' estoque baixo</span> ' +\n      alertas.sem_preco + ' ativo(s) sem preço · mostrando ' +\n      produtos.length + ' filtrado(s)</p>' +\n      '<div class=\"linha\" style=\"display:flex;gap:8px;flex-wrap:wrap\">' +\n      '<input id=\"prod-busca\" placeholder=\"Buscar por nome, categoria, fonte...\" value=\"' +\n      esc(estado.busca) + '\" style=\"flex:2;min-width:200px\">' +\n      '<select id=\"prod-fonte\">' + opcoes(fontes, estado.fonte, 'Todas as fontes') + '</select>' +\n      '<select id=\"prod-categoria\">' + opcoes(categorias, estado.categoria, 'Todas as categorias') + '</select>' +\n      '<select id=\"prod-ativo\">' + opcoes([['sim', 'Só ativos'], ['nao', 'Só inativos']], estado.ativo, 'Ativos e inativos') + '</select>' +\n      '<select id=\"prod-estoque\">' + opcoes([['alerta', 'Estoque em alerta'], ['sem', 'Sem estoque'], ['baixo', 'Estoque baixo'], ['com', 'Com estoque'], ['sem-info', 'Sem info de estoque']], estado.estoque, 'Qualquer estoque') + '</select>' +\n      '<select id=\"prod-ordenar\">' + opcoes([['nome', 'Ordenar: nome'], ['preco-asc', 'Preço: menor'], ['preco-desc', 'Preço: maior'], ['estoque-asc', 'Estoque: menor'], ['estoque-desc', 'Estoque: maior'], ['recentes', 'Mais recentes']], estado.ordenar, 'Ordenar: nome') + '</select>' +\n      '<button class=\"secundario\" id=\"prod-limpar\">Limpar filtros</button></div>' +\n      '<div class=\"trava\"><strong>Edição em massa</strong> nos ' +\n      'selecionados (<span id=\"prod-selecionados\">0</span>): ' +\n      '<select id=\"massa-acao\">' +\n      '<option value=\"preco_percentual\">Preço: ajustar % (ex.: 10 ou -5)</option>' +\n      '<option value=\"preco_fixo\">Preço: valor fixo</option>' +\n      '<option value=\"estoque_fixo\">Estoque: valor fixo</option>' +\n      '<option value=\"estoque_somar\">Estoque: somar (pode ser negativo)</option>' +\n      '<option value=\"categoria\">Categoria</option>' +\n      '<option value=\"ativar\">Ativar</option>' +\n      '<option value=\"desativar\">Desativar</option></select> ' +\n      '<input id=\"massa-valor\" placeholder=\"valor\" style=\"width:140px;display:inline-block\"> ' +\n      '<button class=\"acao\" id=\"massa-aplicar\">Aplicar nos selecionados</button></div>' +\n      tabela([\n        ['<input type=\"checkbox\" id=\"prod-todos\">', (p) =>\n          '<input type=\"checkbox\" class=\"prod-sel\" value=\"' + p.id + '\">'],\n        ['Produto', (p) => '<strong>' + esc(p.nome) + '</strong>' +\n          (p.ativo ? '' : ' <span class=\"estado e-neutro\">inativo</span>')],\n        ['Categoria', (p) => esc(p.categoria || '—')],\n        ['Preço', (p) => moeda(p.preco)],\n        ['Comissão', (p) => moeda(p.comissao)],\n        ['Estoque', (p) => seloEstoque(estoqueProdutoDia(p))],\n        ['Fonte', (p) => esc(p.fonte || nomeLoja(p.loja_id))],\n        ['Condição', (p) => esc(p.condicao)],\n        ['Checkout', (p) => p.link_checkout\n          ? '<a href=\"' + esc(p.link_checkout) +\n            '\" target=\"_blank\" rel=\"noopener\">abrir</a>' : '—'],\n        ['Ações', (p) => '<button class=\"secundario\" data-duplicar=\"' +\n          p.id + '\">Duplicar</button>'],\n      ], produtos) +\n      '<h3>Categorias por loja/departamento (' + categoriasP.length +\n      ')</h3>' + tabela([\n        ['Categoria', (c) => '<strong>' + esc(c.nome) + '</strong>'],\n        ['Loja', (c) => esc(nomeLoja(c.loja_id) || c.fonte)],\n        ['Departamento', (c) => esc(c.departamento || '—')]], categoriasP) +\n      '<h3>Cadastrar produto</h3><form class=\"grade\" id=\"f-produto\">' +\n      '<label>Nome<input name=\"nome\" required></label><label>Categoria<input name=\"categoria\"></label>' +\n      '<label>Preço verificado<input name=\"preco\" type=\"number\" step=\"0.01\"></label>' +\n      '<label>Comissão verificada<input name=\"comissao\" type=\"number\" step=\"0.01\"></label>' +\n      '<label>Fonte<input name=\"fonte\" placeholder=\"motos03, logzz, kaiross01\"></label>' +\n      '<label>Link do checkout<input name=\"link_checkout\"></label>' +\n      '<label>Condição<input name=\"condicao\" placeholder=\"frete grátis, paga na entrega\"></label>' +\n      '<div><button class=\"acao\">Salvar produto</button></div></form>';\n    const guardar = (chave, valor) => {\n      sessionStorage.setItem('prod_' + chave, valor); TELAS.produtos();\n    };\n    let temporizador = null;\n    document.getElementById('prod-busca').oninput = (e) => {\n      clearTimeout(temporizador);\n      const valor = e.target.value;\n      temporizador = setTimeout(() => guardar('busca', valor), 450);\n    };\n    for (const chave of ['fonte', 'categoria', 'ativo', 'estoque', 'ordenar'])\n      document.getElementById('prod-' + chave).onchange = (e) =>\n        guardar(chave, e.target.value);\n    document.getElementById('prod-limpar').onclick = () => {\n      for (const chave of ['busca', 'fonte', 'categoria', 'ativo',\n        'estoque', 'ordenar'])\n        sessionStorage.removeItem('prod_' + chave);\n      TELAS.produtos();\n    };\n    const selecionados = () =>\n      [...document.querySelectorAll('.prod-sel:checked')]\n        .map((c) => Number(c.value));\n    const atualizarContagem = () => {\n      document.getElementById('prod-selecionados').textContent =\n        selecionados().length;\n    };\n    document.querySelectorAll('.prod-sel').forEach((c) => {\n      c.onchange = atualizarContagem;\n    });\n    const todos = document.getElementById('prod-todos');\n    if (todos) todos.onchange = () => {\n      document.querySelectorAll('.prod-sel').forEach((c) => {\n        c.checked = todos.checked;\n      });\n      atualizarContagem();\n    };\n    document.getElementById('massa-aplicar').onclick = async () => {\n      const ids = selecionados();\n      if (!ids.length) {\n        Mensagem.erro('Selecione ao menos um produto na lista.');\n        return;\n      }\n      const acao = document.getElementById('massa-acao').value;\n      const valor = document.getElementById('massa-valor').value;\n      if (!confirm('Aplicar \"' + acao + '\" em ' + ids.length +\n          ' produto(s)?')) return;\n      try {\n        const r = await ObjetoDia.massa(ids, acao, valor);\n        Mensagem.ok(r.atualizados + ' produto(s) atualizado(s). ' + r.aviso);\n        delete CACHE.produtos; TELAS.produtos();\n      } catch (e) { Mensagem.erro(e.message); }\n    };\n    document.querySelectorAll('[data-duplicar]').forEach((b) => {\n      b.onclick = async () => {\n        try {\n          const r = await ObjetoDia.duplicar(b.dataset.duplicar);\n          Mensagem.ok(r.mensagem);\n          delete CACHE.produtos; TELAS.produtos();\n        } catch (e) { Mensagem.erro(e.message); }\n      };\n    });\n    document.getElementById('prod-exportar').onclick = () => {\n      baixar('produtos-dinka02.csv', csvProdutosDia(produtos),\n        'text/csv;charset=utf-8');\n      Mensagem.ok(produtos.length + ' produto(s) exportado(s) em CSV.');\n    };\n    document.getElementById('prod-importar').onchange = async (e) => {\n      const arquivo = e.target.files[0];\n      if (!arquivo) return;\n      const texto = await arquivo.text();\n      const linhas = texto.split(/\\r\\n|\\n|\\r/)\n        .filter((l) => l.trim()).length - 1;\n      if (!confirm('Importar ' + linhas + ' linha(s) de \"' +\n          arquivo.name + '\"? Atualiza por id ou nome+fonte; o resto cria.'))\n        return;\n      try {\n        const r = await ObjetoDia.importarCsv(texto);\n        Mensagem.ok('Importação: ' + r.criados + ' criado(s), ' +\n          r.atualizados + ' atualizado(s)' +\n          (r.erros.length ? '. Erros: ' + r.erros.join(' | ') : '.'));\n        delete CACHE.produtos; TELAS.produtos();\n      } catch (err) { Mensagem.erro(err.message); }\n    };\n    document.getElementById('sincronizar').onclick = async () => {\n      try { const r = await Transporte.chamar('/api/dinka02/sincronizar', { method: 'POST', body: '{}' });\n        Mensagem.ok('Sincronizado: ' + r.totais.produtos + ' produtos e ' + r.totais.categorias + ' categorias de todas as lojas.');\n        delete CACHE.produtos; delete CACHE.categorias; TELAS.produtos();\n      } catch (e) { Mensagem.erro(e.message); }\n    };\n    ligarFormulario('f-produto', async (d) => {\n      if (d.preco === '') delete d.preco; if (d.comissao === '') delete d.comissao;\n      await ObjetoProdutos.salvar(d); TELAS.produtos();\n    });\n  },\n\n  async crm() {\n    const clientes = await ObjetoCrm.clientes();\n    tela().innerHTML = cabecalho('CRM',\n      'Clientes e leads de todos os canais num funil só: lead → conversando → cliente → recorrente.') +\n      tabela([['Nome', (c) => '<strong>' + esc(c.nome) + '</strong>'],\n        ['Contato', (c) => esc(c.contato)], ['Origem', (c) => esc(c.origem)],\n        ['Etapa', (c) => seloEstado(c.etapa)], ['Observação', (c) => esc(c.observacao)]], clientes) +\n      '<h3>Cadastrar cliente/lead</h3><form class=\"grade\" id=\"f-cliente\">' +\n      '<label>Nome<input name=\"nome\" required></label><label>Contato (WhatsApp/e-mail)<input name=\"contato\"></label>' +\n      '<label>Origem<input name=\"origem\" placeholder=\"Facebook Casa Prática, Logzz...\"></label>' +\n      '<label>Etapa<select name=\"etapa\"><option>lead</option><option>conversando</option><option>cliente</option><option>recorrente</option><option>inativo</option></select></label>' +\n      '<div><button class=\"acao\">Salvar</button></div></form>';\n    ligarFormulario('f-cliente', async (d) => { await ObjetoCrm.salvarCliente(d); TELAS.crm(); });\n  },\n\n  async erp() {\n    const [pedidos, contas, estoque] = await Promise.all([\n      ObjetoErp.pedidos(), ObjetoErp.contas(), ObjetoErp.estoque()]);\n    const soma = (tipo) => contas.filter((c) => c.tipo === tipo && c.estado === 'aberta')\n      .reduce((s, c) => s + Number(c.valor || 0), 0);\n    tela().innerHTML = cabecalho('ERP básico',\n      'Pedidos, contas a pagar/receber e estoque das lojas orquestradas. Fiscal, PDV e logística entram depois, sem trocar de sistema.') +\n      '<div class=\"cartoes\">' +\n      '<div class=\"cartao\"><div class=\"num\">' + pedidos.length + '</div><div class=\"rot\">Pedidos</div></div>' +\n      '<div class=\"cartao\"><div class=\"num\">' + moeda(soma('receber')) + '</div><div class=\"rot\">A receber (aberto)</div></div>' +\n      '<div class=\"cartao\"><div class=\"num\">' + moeda(soma('pagar')) + '</div><div class=\"rot\">A pagar (aberto)</div></div>' +\n      '<div class=\"cartao\"><div class=\"num\">' + estoque.length + '</div><div class=\"rot\">Itens de estoque</div></div></div>' +\n      '<h3>Contas</h3>' + tabela([['Tipo', (c) => esc(c.tipo)],\n        ['Descrição', (c) => esc(c.descricao)], ['Valor', (c) => moeda(c.valor)],\n        ['Vencimento', (c) => esc(c.vencimento || '—')], ['Estado', (c) => seloEstado(c.estado)]], contas) +\n      '<h3>Lançar conta</h3><form class=\"grade\" id=\"f-conta\">' +\n      '<label>Tipo<select name=\"tipo\"><option>receber</option><option>pagar</option></select></label>' +\n      '<label>Descrição<input name=\"descricao\" required></label>' +\n      '<label>Valor<input name=\"valor\" type=\"number\" step=\"0.01\" required></label>' +\n      '<label>Vencimento<input name=\"vencimento\" type=\"date\"></label>' +\n      '<div><button class=\"acao\">Salvar conta</button></div></form>' +\n      '<h3>Pedidos</h3>' + tabela([['Canal', (p) => esc(p.canal)],\n        ['Valor', (p) => moeda(p.valor)], ['Comissão', (p) => moeda(p.comissao)],\n        ['Estado', (p) => seloEstado(p.estado)]], pedidos);\n    ligarFormulario('f-conta', async (d) => { await ObjetoErp.salvarConta(d); TELAS.erp(); });\n  },\n};\nObject.assign(TELAS, {\n  async orquestrador(idAbrir) {\n    const [canais, produtos, pubs, fila] = await Promise.all([\n      ObjetoCanais.listar(), ObjetoProdutos.listar(),\n      ObjetoPublicacoes.listar(), ObjetoPublicacoes.fila()]);\n    const nomeCanal = (id) => (canais.find((c) => c.id === id) || {}).nome || ('canal ' + id);\n    tela().innerHTML = cabecalho('Orquestrador de Publicações',\n      'Uma publicação só, adaptada para cada canal: redes sociais, marketplaces e sites. ' +\n      'Agenda, fila e estado por rede — tudo aqui, sem postar em lugar nenhum sem a sua aprovação.') +\n      '<div class=\"trava\"><strong>Como ver e ajustar um post:</strong> na lista ' +\n      '<em>Publicações</em> abaixo, clique em <strong>“Ver e ajustar”</strong> no post. ' +\n      'Abre o detalhe editável: título, produto, texto, texto por canal, preço, link, ' +\n      'canais e data. Ajuste e clique em <strong>“Salvar ajustes”</strong>; depois ' +\n      '<strong>“Aprovar”</strong> e, se quiser, <strong>“Agendar”</strong> — tudo no mesmo painel. ' +\n      'No Calendário, clicar no título do post também abre aqui.</div>' +\n      '<div class=\"trava\"><strong>Sem aprovação, nada sai.</strong> O fluxo é: rascunho → aguardando aprovação → ' +\n      'aprovada → agendada → pacotes preparados por canal (sem postar). Postar de verdade exige canal vinculado ' +\n      'e aprovação por canal. Conta nova (Casa Prática) aquece sem link de venda — contenção integrada.</div>' +\n      '<h3>Nova publicação</h3><form class=\"grade\" id=\"f-pub\">' +\n      '<label>Produto<select name=\"produto_id\" id=\"pub-produto\"><option value=\"\">— sem produto —</option>' +\n      produtos.map((p) => '<option value=\"' + p.id + '\">' + esc(p.nome) + '</option>').join('') + '</select></label>' +\n      '<label>Título<input name=\"titulo\" required></label>' +\n      '<label>Categoria<input name=\"categoria\" placeholder=\"casa utilidades\"></label>' +\n      '<label>Preço do checkout<input name=\"preco_checkout\" type=\"number\" step=\"0.01\"></label>' +\n      '<label>Condição<input name=\"condicao\" placeholder=\"frete grátis, paga na entrega\"></label>' +\n      '<label>Link do checkout<input name=\"link_checkout\"></label>' +\n      '<label>Agendar para<input name=\"agendada_para\" type=\"datetime-local\"></label>' +\n      '<label class=\"largo\">Texto<textarea name=\"texto\" required></textarea></label>' +\n      '<fieldset class=\"largo\"><legend>Canais</legend>' +\n      canais.map((c) => '<label style=\"display:inline-block;margin:4px 14px 4px 0\">' +\n        '<input type=\"checkbox\" name=\"canal\" value=\"' + c.id + '\" style=\"width:auto\"> ' +\n        esc(c.nome) + ' ' + seloEstado(c.estado) + '</label>').join('') + '</fieldset>' +\n      '<div class=\"largo\"><button class=\"acao\" type=\"button\" id=\"pub-preparar\">Preparar e ver adaptação por canal</button> ' +\n      '<button class=\"secundario\" type=\"submit\">Salvar como aguardando aprovação</button></div></form>' +\n      '<div id=\"pub-previa\"></div>' +\n      '<h3>Publicações — clique em “Ver e ajustar” para abrir o post</h3>' + tabela([\n        ['Título', (p) => '<button class=\"secundario\" data-ver=\"' + p.id + '\">' +\n          '<strong>' + esc(p.titulo) + '</strong></button><br><small>' + esc(p.texto) + '</small>'],\n        ['Estado', (p) => seloEstado(p.estado)],\n        ['Agenda', (p) => esc(p.agendada_para || '—')],\n        ['Ações', (p) => '<button class=\"acao\" data-ver=\"' + p.id + '\">Ver e ajustar</button> ' +\n          (p.estado === 'aguardando_aprovacao'\n          ? '<button class=\"secundario\" data-aprovar=\"' + p.id + '\">Aprovar</button> ' +\n            '<button class=\"secundario\" data-rejeitar=\"' + p.id + '\">Rejeitar</button>'\n          : p.estado === 'aprovada'\n            ? '<button class=\"secundario\" data-agendar=\"' + p.id + '\">Agendar</button> ' +\n              '<button class=\"secundario\" data-fila=\"' + p.id + '\">Montar fila (preparar sem postar)</button>'\n            : p.estado === 'agendada'\n              ? '<button class=\"secundario\" data-fila=\"' + p.id + '\">Montar fila (preparar sem postar)</button>' : '')],\n      ], pubs) +\n      '<div id=\"pub-detalhe\"></div>' +\n      '<h3>Fila — estado por canal</h3>' + tabela([\n        ['Canal', (f) => esc(nomeCanal(f.canal_id))],\n        ['Estado', (f) => seloEstado(f.estado)],\n        ['Texto adaptado', (f) => '<small>' + esc(f.texto_adaptado) + '</small>'],\n        ['Agenda', (f) => esc(f.agendada_para || '—')],\n      ], fila);\n\n    const lerFormulario = () => {\n      const form = document.getElementById('f-pub');\n      const dados = Object.fromEntries(new FormData(form).entries());\n      dados.canal_ids = [...form.querySelectorAll('input[name=canal]:checked')]\n        .map((i) => Number(i.value));\n      return dados;\n    };\n    document.getElementById('pub-produto').onchange = (ev) => {\n      const p = produtos.find((x) => x.id === Number(ev.target.value));\n      if (!p) return;\n      const form = document.getElementById('f-pub');\n      form.titulo.value = p.nome; form.categoria.value = p.categoria || '';\n      form.preco_checkout.value = p.preco || ''; form.condicao.value = p.condicao || '';\n      form.link_checkout.value = p.link_checkout || '';\n    };\n    document.getElementById('pub-preparar').onclick = async () => {\n      const pub = lerFormulario();\n      const escolhidos = canais.filter((c) => pub.canal_ids.includes(c.id));\n      if (!escolhidos.length) { Mensagem.erro('Escolha pelo menos um canal.'); return; }\n      const r = await ObjetoPublicacoes.preparar(pub, escolhidos);\n      document.getElementById('pub-previa').innerHTML =\n        (r.problemas_contencao.length\n          ? '<div class=\"trava\"><strong>Contenção:</strong><ul>' +\n            r.problemas_contencao.map((p) => '<li>' + esc(p) + '</li>').join('') + '</ul></div>' : '') +\n        r.pacotes.map((pac) => '<div class=\"pacote\"><strong>' + esc(pac.canal_nome) + '</strong> ' +\n          seloEstado(pac.estado) + '<pre>' + esc(pac.titulo) + '\\n' + esc(pac.texto) + '</pre>' +\n          (pac.avisos || []).map((a) => '<div class=\"aviso\">' + esc(a) + '</div>').join('') + '</div>').join('');\n    };\n    ligarFormulario('f-pub', async () => {\n      const pub = lerFormulario();\n      pub.estado = 'aguardando_aprovacao';\n      if (!pub.produto_id) delete pub.produto_id;\n      if (pub.preco_checkout === '') delete pub.preco_checkout;\n      if (!pub.agendada_para) delete pub.agendada_para;\n      await ObjetoPublicacoes.salvar(pub);\n      Mensagem.ok('Publicação salva aguardando a sua aprovação. Nada foi postado.');\n      TELAS.orquestrador();\n    });\n    tela().querySelectorAll('[data-aprovar]').forEach((b) => b.onclick = async () => {\n      if (!confirm('Aprovar esta publicação? Aprovar não posta nada: só libera preparar os pacotes por canal.')) return;\n      try { const r = await ObjetoPublicacoes.acao(b.dataset.aprovar, 'aprovar', {});\n        Mensagem.ok(r.mensagem || 'Aprovada.'); TELAS.orquestrador();\n      } catch (e) { Mensagem.erro(e.message); }\n    });\n    tela().querySelectorAll('[data-rejeitar]').forEach((b) => b.onclick = async () => {\n      const motivo = prompt('Motivo da rejeição (fica registrado):') || '';\n      try { const r = await ObjetoPublicacoes.acao(b.dataset.rejeitar, 'rejeitar', { motivo });\n        Mensagem.ok(r.mensagem); TELAS.orquestrador();\n      } catch (e) { Mensagem.erro(e.message); }\n    });\n    tela().querySelectorAll('[data-agendar]').forEach((b) => b.onclick = async () => {\n      const quando = prompt('Agendar para (AAAA-MM-DDTHH:MM):');\n      if (!quando) return;\n      try { await ObjetoPublicacoes.acao(b.dataset.agendar, 'agendar', { agendada_para: quando });\n        Mensagem.ok('Agendada. Nada postado: monte a fila quando quiser preparar os pacotes.');\n        TELAS.orquestrador();\n      } catch (e) { Mensagem.erro(e.message); }\n    });\n    tela().querySelectorAll('[data-fila]').forEach((b) => b.onclick = async () => {\n      try { const r = await ObjetoPublicacoes.acao(b.dataset.fila, 'montar-fila', {});\n        Mensagem.ok(r.mensagem || 'Fila preparada sem postar.'); TELAS.orquestrador();\n      } catch (e) { Mensagem.erro(e.message); }\n    });\n\n    // Detalhe editável do post: ver, ajustar, salvar, aprovar,\n    // rejeitar e agendar sem sair do painel.\n    const abrirDetalhe = async (id) => {\n      const caixa = document.getElementById('pub-detalhe');\n      caixa.innerHTML = '<div class=\"pacote\">Abrindo o post…</div>';\n      let pub = pubs.find((x) => String(x.id) === String(id));\n      let pacotes = [];\n      try {\n        const d = await ObjetoPublicacoes.detalhe(id);\n        pub = d.publicacao; pacotes = d.pacotes || [];\n      } catch (e) { if (!pub) { Mensagem.erro(e.message); caixa.innerHTML = ''; return; } }\n      const textosCanal = (pub.dados && pub.dados.textos_por_canal) || {};\n      const canaisDoPost = canais.filter((c) =>\n        (pub.canal_ids || []).map(String).includes(String(c.id)));\n      const paraDataLocal = (v) => v ? String(v).slice(0, 16).replace(' ', 'T') : '';\n      caixa.innerHTML = '<div class=\"pacote\" id=\"detalhe-post\">' +\n        '<h3>Post: ' + esc(pub.titulo) + ' ' + seloEstado(pub.estado) + '</h3>' +\n        '<p class=\"explica\">Ajuste o que quiser e clique em <strong>Salvar ajustes</strong>. ' +\n        'Se já estava aprovada, salvar devolve para aguardando aprovação. Nada é postado aqui.</p>' +\n        '<form class=\"grade\" id=\"f-detalhe\">' +\n        '<label>Produto<select name=\"produto_id\"><option value=\"\">— sem produto —</option>' +\n        produtos.map((pr) => '<option value=\"' + pr.id + '\"' +\n          (String(pr.id) === String(pub.produto_id) ? ' selected' : '') + '>' +\n          esc(pr.nome) + '</option>').join('') + '</select></label>' +\n        '<label>Título<input name=\"titulo\" required value=\"' + esc(pub.titulo) + '\"></label>' +\n        '<label>Categoria<input name=\"categoria\" value=\"' + esc(pub.categoria || '') + '\"></label>' +\n        '<label>Preço do checkout<input name=\"preco_checkout\" type=\"number\" step=\"0.01\" value=\"' +\n          esc(pub.preco_checkout == null ? '' : pub.preco_checkout) + '\"></label>' +\n        '<label>Condição<input name=\"condicao\" value=\"' + esc(pub.condicao || '') + '\"></label>' +\n        '<label>Link do checkout<input name=\"link_checkout\" value=\"' + esc(pub.link_checkout || '') + '\"></label>' +\n        '<label>Data e hora (agendar)<input name=\"agendada_para\" type=\"datetime-local\" value=\"' +\n          esc(paraDataLocal(pub.agendada_para)) + '\"></label>' +\n        '<label class=\"largo\">Texto do post<textarea name=\"texto\" required>' +\n          esc(pub.texto || '') + '</textarea></label>' +\n        '<fieldset class=\"largo\"><legend>Canais deste post</legend>' +\n        canais.map((c) => '<label style=\"display:inline-block;margin:4px 14px 4px 0\">' +\n          '<input type=\"checkbox\" name=\"canal\" value=\"' + c.id + '\" style=\"width:auto\"' +\n          ((pub.canal_ids || []).map(String).includes(String(c.id)) ? ' checked' : '') +\n          '> ' + esc(c.nome) + ' ' + seloEstado(c.estado) + '</label>').join('') + '</fieldset>' +\n        canaisDoPost.map((c) => {\n          const pacote = pacotes.find((x) => String(x.canal_id) === String(c.id));\n          const valor = textosCanal[c.id] || textosCanal[String(c.id)] ||\n            (pacote && pacote.texto_adaptado) || '';\n          return '<label class=\"largo\">Texto para ' + esc(c.nome) +\n            ' (opcional; vazio usa o texto do post adaptado)' +\n            '<textarea name=\"texto_canal_' + c.id + '\">' + esc(valor) + '</textarea></label>';\n        }).join('') +\n        '<div class=\"largo\">' +\n        '<button class=\"acao\" type=\"submit\">Salvar ajustes</button> ' +\n        '<button class=\"secundario\" type=\"button\" id=\"det-aprovar\">Aprovar</button> ' +\n        '<button class=\"secundario\" type=\"button\" id=\"det-agendar\">Agendar na data acima</button> ' +\n        '<button class=\"secundario\" type=\"button\" id=\"det-rejeitar\">Rejeitar</button> ' +\n        '<button class=\"secundario\" type=\"button\" id=\"det-fechar\">Fechar</button>' +\n        '</div></form></div>';\n      caixa.scrollIntoView({ behavior: 'smooth', block: 'start' });\n      const lerDetalhe = () => {\n        const form = document.getElementById('f-detalhe');\n        const dados = Object.fromEntries(new FormData(form).entries());\n        dados.canal_ids = [...form.querySelectorAll('input[name=canal]:checked')]\n          .map((i) => Number(i.value));\n        dados.textos_por_canal = {};\n        for (const c of canaisDoPost) {\n          const v = dados['texto_canal_' + c.id];\n          delete dados['texto_canal_' + c.id];\n          if (v && v.trim()) dados.textos_por_canal[c.id] = v;\n        }\n        if (!dados.produto_id) dados.produto_id = null;\n        return dados;\n      };\n      document.getElementById('f-detalhe').onsubmit = async (ev) => {\n        ev.preventDefault();\n        try {\n          const r = await ObjetoPublicacoes.editar(id, lerDetalhe());\n          Mensagem.ok(r.mensagem || 'Ajustes salvos.');\n          TELAS.orquestrador(id);\n        } catch (e) { Mensagem.erro(e.message); }\n      };\n      document.getElementById('det-aprovar').onclick = async () => {\n        if (!confirm('Aprovar este post? Aprovar não posta nada.')) return;\n        try {\n          await ObjetoPublicacoes.editar(id, lerDetalhe());\n          const r = await ObjetoPublicacoes.acao(id, 'aprovar', {});\n          Mensagem.ok(r.mensagem || 'Aprovada.'); TELAS.orquestrador(id);\n        } catch (e) { Mensagem.erro(e.message); }\n      };\n      document.getElementById('det-agendar').onclick = async () => {\n        const dados = lerDetalhe();\n        if (!dados.agendada_para) {\n          Mensagem.erro('Escolha a data e hora no campo \"Data e hora (agendar)\" e clique de novo.');\n          return;\n        }\n        try {\n          const rEd = await ObjetoPublicacoes.editar(id, dados);\n          const estado = rEd.publicacao && rEd.publicacao.estado;\n          if (estado === 'aguardando_aprovacao' || estado === 'rascunho')\n            await ObjetoPublicacoes.acao(id, 'aprovar', {});\n          const r = await ObjetoPublicacoes.acao(id, 'agendar',\n            { agendada_para: dados.agendada_para });\n          Mensagem.ok('Agendada para ' + dados.agendada_para.replace('T', ' às ') +\n            '. Nada postado.'); TELAS.orquestrador(id);\n        } catch (e) { Mensagem.erro(e.message); }\n      };\n      document.getElementById('det-rejeitar').onclick = async () => {\n        const motivo = prompt('Motivo da rejeição (fica registrado):') || '';\n        try {\n          const r = await ObjetoPublicacoes.acao(id, 'rejeitar', { motivo });\n          Mensagem.ok(r.mensagem); TELAS.orquestrador(id);\n        } catch (e) { Mensagem.erro(e.message); }\n      };\n      document.getElementById('det-fechar').onclick = () => { caixa.innerHTML = ''; };\n    };\n    tela().querySelectorAll('[data-ver]').forEach((b) =>\n      b.onclick = () => abrirDetalhe(b.dataset.ver));\n    if (idAbrir) abrirDetalhe(idAbrir);\n  },\n\n  async canais() {\n    const r = await Transporte.chamar('/api/contencao');\n    const nomeLoja = (id) => { const l = r.lojas.find((x) => x.id === id);\n      return l ? l.nome : 'Sem loja (comum)'; };\n    const grupos = [['redes_sociais','Redes sociais'],\n      ['marketplaces','Marketplaces'], ['sites','Sites']];\n    tela().innerHTML = cabecalho('Canais',\n      'Todos os canais que existem, separados por loja: cada loja ' +\n      'com seus canais, sem vincular uma loja na outra nem nas suas ' +\n      'contas pessoais. Criar canal novo é na tela Contenção.') +\n      grupos.map(([g,titulo]) => '<h3>' + titulo + '</h3>' + tabela([\n        ['Canal', (c) => '<strong>' + esc(c.nome) + '</strong>'],\n        ['Loja', (c) => esc(nomeLoja(c.loja_id))],\n        ['Tipo', (c) => esc(c.tipo)],\n        ['Papel', (c) => esc(c.papel)],\n        ['Estado', (c) => seloEstado(c.estado)],\n        ['Endereço/@', (c) => c.url\n          ? '<a href=\"' + esc(c.url) + '\" target=\"_blank\" ' +\n            'rel=\"noopener\">' + esc(c.url) + '</a>'\n          : esc(c.identificador || '—')],\n        ['Observação', (c) => esc(c.observacao || '')],\n      ], r.canais.filter((c) => c.grupo === g))).join('');\n  },\n\n  async contencao() {\n    const r = await Transporte.chamar('/api/contencao');\n    const tipos = Object.keys(r.planos);\n    const canalDe = (tipo) => r.canais.find((c) => c.tipo === tipo &&\n      c.grupo === 'redes_sociais' && c.papel === 'principal');\n    tela().innerHTML = cabecalho('Contenção — criar canais com automação',\n      'A automação prepara tudo (nome, bio, foto, textos, ordem e ' +\n      'aquecimento) e deixa só os seus cliques: dados reais, senha e ' +\n      'código. Cada loja isolada, sem CNPJ/CPF agora e sem gastar; ' +\n      'pode ficar só no e-mail, sem WhatsApp.') +\n      '<div class=\"trava\"><strong>Regras:</strong><ul>' +\n      r.regras.map((x) => '<li>' + esc(x) + '</li>').join('') +\n      '</ul></div>' +\n      (() => {\n        const site = r.canais.find((c) => c.tipo === 'site' &&\n          String(c.nome).toLowerCase().startsWith('casa prática'));\n        const lojaCasa = r.lojas.find((l) => l.nome === 'Casa Prática');\n        const urlSite = (site && site.url) || (lojaCasa && lojaCasa.url) ||\n          'https://casapratica01.linkportal.workers.dev/';\n        return '<h3>Site da loja — Casa Prática</h3>' +\n          '<div class=\"chave\"><strong>Casa Prática — Site</strong> ' +\n          (site ? seloEstado(site.estado) : seloEstado('a_criar')) +\n          '<p><a href=\"' + esc(urlSite) + '\" target=\"_blank\" ' +\n          'rel=\"noopener\">' + esc(urlSite) + '</a><br>' +\n          esc((site && site.observacao) ||\n            'Site próprio casapratica01 (landing/promoção).') +\n          '</p><p><small>É este o link da loja para divulgar; a ' +\n          'página antiga da plataforma não é mais o endereço da ' +\n          'Casa Prática. O estado do Facebook não muda com isso.</small></p></div>';\n      })() +\n      '<h3>Assistente por canal — Casa Prática</h3>' +\n      '<p>Bio pronta: <em>' + esc(r.bio_padrao) + '</em></p>' +\n      tipos.map((tipo) => {\n        const plano = r.planos[tipo]; const canal = canalDe(tipo);\n        const passos = (canal && canal.dados && canal.dados.passos) ||\n          plano.passos.map(([dono, texto]) =>\n            ({ dono, texto, feito: dono === 'automacao' }));\n        return '<div class=\"chave\"><strong>' + esc(plano.rotulo) +\n          '</strong> ' + (canal ? seloEstado(canal.estado)\n            : seloEstado('a_criar')) +\n          '<p><small>Custo: ' + esc(plano.custo) + '</small><br>' +\n          esc(plano.observacao) + '</p><ol>' +\n          passos.map((passo, i) => '<li>' +\n            (passo.feito ? '✓ ' : '○ ') +\n            '<strong>' + (passo.dono === 'renato'\n              ? 'Você: ' : 'Automação: ') + '</strong>' +\n            esc(passo.texto) +\n            (canal && !passo.feito\n              ? ' <button class=\"secundario\" data-passo=\"' + canal.id +\n                ':' + i + '\">Marcar feito</button>' : '') +\n            '</li>').join('') + '</ol>' +\n          '<button class=\"acao\" data-preparar=\"' + tipo + '\">' +\n          (canal ? 'Preparar/atualizar checklist' : 'Preparar este canal') +\n          '</button></div>';\n      }).join('') +\n      '<h3>Escritório virtual — Paperclip / Habblaud</h3>' +\n      '<p>' + esc(r.escritorio.piloto) + '</p>' + tabela([\n        ['Papel', (x) => '<strong>' + esc(x[0]) + '</strong>'],\n        ['O que faz', (x) => esc(x[1])],\n      ], r.escritorio.papeis);\n    tela().querySelectorAll('[data-preparar]').forEach((b) =>\n      b.onclick = async () => {\n        try {\n          const resp = await Transporte.chamar('/api/contencao/preparar',\n            { method: 'POST', body: JSON.stringify(\n              { tipo: b.dataset.preparar, loja_nome: 'Casa Prática' }) });\n          Mensagem.ok(resp.mensagem); TELAS.contencao();\n        } catch (e) { Mensagem.erro(e.message); }\n      });\n    tela().querySelectorAll('[data-passo]').forEach((b) =>\n      b.onclick = async () => {\n        const [id, passo] = b.dataset.passo.split(':');\n        try {\n          await Transporte.chamar('/api/contencao/canal/' + id,\n            { method: 'POST', body: JSON.stringify(\n              { passo: Number(passo), feito: true }) });\n          Mensagem.ok('Passo marcado.'); TELAS.contencao();\n        } catch (e) { Mensagem.erro(e.message); }\n      });\n  },\n\n  async admin() {\n    tela().innerHTML = cabecalho('Admin — Configurações',\n      'Chaves A–F deste projeto, uma por vez, cada uma com seu Salvar e seu \"Onde pegar\". ' +\n      'O valor nunca aparece na tela depois de salvo — só \"configurada / não configurada\".') +\n      '<div class=\"chave\"><strong>Token Admin desta sessão</strong>' +\n      '<p><small>Para gravar dados (Admin escreve). Fica só nesta aba do navegador.</small></p>' +\n      '<div class=\"linha\"><input type=\"password\" id=\"admin-token\" placeholder=\"Cole o token Admin (letra A)\">' +\n      '<button class=\"acao\" id=\"admin-token-salvar\">Usar nesta sessão</button></div></div>' +\n      '<div class=\"chave\" id=\"cartao-modo\"><strong>Desenvolvimento / Produção</strong>' +\n      '<p id=\"modo-texto\"><small>Conferindo o modo…</small></p>' +\n      '<p><label><input type=\"checkbox\" id=\"interruptor-producao\" style=\"width:auto\"> ' +\n      '<strong>Desenvolvimento acabou / produção</strong> — ligue quando for vender: ' +\n      'o acesso direto some e a senha/token passa a ser exigida.</label></p>' +\n      '<p><small>O interruptor só muda com o token Admin (letra A) guardado acima ' +\n      'ou login de administrador com senha. Salvar chave, aplicar e gerenciar ' +\n      'usuários também continuam pedindo token/senha, mesmo em desenvolvimento.</small></p>' +\n      '<button class=\"acao\" id=\"salvar-modo\">Salvar interruptor</button></div>' +\n      '<div id=\"chaves\">Carregando chaves…</div>' +\n      '<p><button class=\"secundario\" id=\"aplicar\">Aplicar nas plataformas (gravar secrets no Cloudflare)</button></p>';\n    document.getElementById('admin-token-salvar').onclick = () => {\n      sessionStorage.setItem('dinka02_admin_token', document.getElementById('admin-token').value.trim());\n      Mensagem.ok('Token guardado nesta sessão. Recarregando as chaves…');\n      TELAS.admin();\n    };\n    const catalogoDemo = [\n      ['A','ADMIN_TOKEN','Token do Admin — a senha que libera gravar dados neste projeto','Você inventa um token forte (só você sabe) e cola aqui'],\n      ['B','DATABASE_URL','Endereço do banco de dados Neon deste projeto','Neon → projeto Dinka02 → Connect → copiar a connection string'],\n      ['C','NEON_API_KEY','Chave da conta Neon — criar/alterar bancos e tabelas','Neon → Account settings → API keys'],\n      ['D','CLOUDFLARE_API_TOKEN','Chave da conta Cloudflare — publicar o site e gravar segredos','Cloudflare → My Profile → API Tokens → Workers Scripts: Edit'],\n      ['E','CLOUDFLARE_ACCOUNT_ID','Número da conta Cloudflare — não é senha','Cloudflare → Workers & Pages → Account ID'],\n      ['F','PASTA_BACKUP','Pasta de backup na sua máquina','Caminho da pasta de backup'],\n    ].map(([letra, nome, rotulo, ondePegar]) => ({ letra, nome, rotulo, ondePegar, configurada: false }));\n    let chaves = catalogoDemo;\n    try {\n      const r = await Transporte.chamar('/api/configurar');\n      chaves = r.chaves;\n    } catch (e) {\n      MODO_DEMO = true; document.getElementById('selo-modo').hidden = false;\n    }\n    document.getElementById('chaves').innerHTML = chaves.map((c) =>\n      '<div class=\"chave\"><strong>' + c.letra + ') ' + esc(c.nome) + '</strong> ' +\n      seloEstado(c.configurada ? 'vinculado' : 'a_criar').replace(/vinculado|a criar/,\n        c.configurada ? 'configurada' : 'não configurada') +\n      '<p>' + esc(c.rotulo) + '<br><small>Onde pegar: ' + esc(c.ondePegar) + '</small></p>' +\n      '<div class=\"linha\"><input type=\"password\" id=\"chave-' + c.nome + '\" placeholder=\"Cole o valor da chave ' + c.letra + '\">' +\n      '<button class=\"acao\" data-salvar-chave=\"' + c.nome + '\">Salvar ' + c.letra + '</button></div></div>').join('');\n    tela().querySelectorAll('[data-salvar-chave]').forEach((b) => b.onclick = async () => {\n      const nome = b.dataset.salvarChave;\n      const valor = document.getElementById('chave-' + nome).value.trim();\n      if (!valor) { Mensagem.erro('Cole o valor antes de salvar.'); return; }\n      try {\n        const r = await Transporte.chamar('/api/configurar',\n          { method: 'POST', body: JSON.stringify({ nome, valor }) });\n        Mensagem.ok(r.mensagem || 'Chave salva.'); TELAS.admin();\n      } catch (e) { Mensagem.erro(e.message); }\n    });\n    try {\n      const modo = await Transporte.chamar('/api/modo');\n      document.getElementById('interruptor-producao').checked = !!modo.producao;\n      document.getElementById('modo-texto').innerHTML = modo.producao\n        ? 'Modo <strong>PRODUÇÃO</strong>: acesso direto desligado, senha/token exigidos.'\n        : 'Modo <strong>DESENVOLVIMENTO</strong>: botão de acesso direto sem senha liberado no topo.';\n    } catch (e) { /* API sem /api/modo */ }\n    document.getElementById('salvar-modo').onclick = async () => {\n      const producao = document.getElementById('interruptor-producao').checked;\n      if (!confirm(producao\n        ? 'Ligar PRODUÇÃO? O acesso direto some na hora e a senha/token passa a ser exigida.'\n        : 'Voltar para DESENVOLVIMENTO? O botão de acesso direto sem senha volta.')) {\n        TELAS.admin(); return;\n      }\n      try {\n        const r = await Transporte.chamar('/api/modo',\n          { method: 'POST', body: JSON.stringify({ producao }) });\n        if (producao) sessionStorage.removeItem('acesso_desenvolvimento');\n        Mensagem.ok(r.mensagem || 'Modo salvo.');\n        atualizarModo(); TELAS.admin();\n      } catch (e) { Mensagem.erro(e.message); TELAS.admin(); }\n    };\n    document.getElementById('aplicar').onclick = async () => {\n      try {\n        const r = await Transporte.chamar('/api/configurar/aplicar', { method: 'POST', body: '{}' });\n        Mensagem.ok(r.mensagem || 'Aplicado.');\n      } catch (e) { Mensagem.erro(e.message); }\n    };\n  },\n});\n\nObject.assign(TELAS, {\n  async inbox() {\n    let resumo = null, conversas = [], modelos = [], etiquetas = [], produtosInbox = [];\n    try {\n      [resumo, conversas, modelos, etiquetas, produtosInbox] = await Promise.all([\n        Transporte.chamar('/api/inbox/resumo'),\n        Transporte.chamar('/api/inbox/conversas?limite=200' +\n          (sessionStorage.getItem('inbox_busca') ? '&busca=' + encodeURIComponent(sessionStorage.getItem('inbox_busca')) : '') +\n          (sessionStorage.getItem('inbox_canal') ? '&canal=' + sessionStorage.getItem('inbox_canal') : '') +\n          (sessionStorage.getItem('inbox_etiqueta') ? '&etiqueta=' + encodeURIComponent(sessionStorage.getItem('inbox_etiqueta')) : '')),\n        Transporte.chamar('/api/inbox/modelos'),\n        Transporte.chamar('/api/inbox/etiquetas'),\n        ObjetoProdutos.listar().catch(() => [])]);\n      conversas = conversas.conversas || conversas;\n      modelos = modelos.modelos || modelos; etiquetas = etiquetas.etiquetas || etiquetas;\n    } catch (e) {\n      tela().innerHTML = cabecalho('Inbox — mensagens concentradas',\n        'WhatsApp e redes sociais num lugar só.') +\n        '<div class=\"trava\">Para abrir o Inbox, cole o token Admin na tela Admin. (' + esc(e.message) + ')</div>';\n      return;\n    }\n    const canaisInbox = (resumo && resumo.canais) || [];\n    tela().innerHTML = cabecalho('Inbox — mensagens concentradas',\n      'Conversas do WhatsApp e das redes sociais num lugar só. Resposta nasce rascunho e só envia depois da sua aprovação e com canal conectado — nada de disparo em massa.') +\n      '<div class=\"cartoes\">' +\n      [['Contatos', resumo.contatos || 0], ['Conversas', resumo.conversas || 0],\n       ['Não lidas', resumo.nao_lidas || 0], ['Rascunhos', resumo.rascunhos_aguardando_aprovacao || 0],\n       ['Aprovadas sem enviar', resumo.aprovadas_sem_enviar || 0]]\n        .map(([rot, num]) => '<div class=\"cartao\"><div class=\"num\">' + num + '</div><div class=\"rot\">' + rot + '</div></div>').join('') + '</div>' +\n      '<h3>Estado por canal</h3>' + tabela([\n        ['Canal', (c) => '<strong>' + esc(c.nome || c.canal) + '</strong>'],\n        ['Estado', (c) => seloEstado(c.estado || (c.conectado ? 'vinculado' : 'a_criar'))],\n        ['O que falta', (c) => esc(c.falta || c.motivo || '—')]], canaisInbox) +\n      '<div class=\"linha\"><input id=\"inbox-busca\" placeholder=\"Buscar contato/conversa\" value=\"' +\n      esc(sessionStorage.getItem('inbox_busca') || '') + '\">' +\n      '<select id=\"inbox-canal\"><option value=\"\">Todos os canais</option>' +\n      ['whatsapp','facebook','instagram','tiktok','youtube','email','motos03','manual'].map((c) =>\n        '<option' + (sessionStorage.getItem('inbox_canal') === c ? ' selected' : '') + '>' + c + '</option>').join('') +\n      '</select><input id=\"inbox-etiqueta\" placeholder=\"Etiqueta\" value=\"' + esc(sessionStorage.getItem('inbox_etiqueta') || '') + '\">' +\n      '<button class=\"acao\" id=\"inbox-buscar\">Buscar</button></div>' +\n      '<div class=\"linha\"><button class=\"secundario\" id=\"inbox-deduplicar\">Deduplicar contatos</button>' +\n      '<button class=\"secundario\" id=\"inbox-modelos-wa\">Modelos WhatsApp padrão</button></div>' +\n      '<h3>Conversas</h3><div id=\"inbox-lista\">' + tabela([\n        ['Contato', (c) => '<strong>' + esc(c.contato_nome || c.nome || '—') + '</strong>'],\n        ['Canal', (c) => esc(c.canal)], ['Estado', (c) => seloEstado(c.estado)],\n        ['Não lidas', (c) => c.nao_lidas || 0],\n        ['Etiquetas', (c) => esc((c.etiquetas || []).join(', '))],\n        ['Abrir', (c) => '<button class=\"secundario\" data-conversa=\"' + c.id + '\">Abrir conversa</button>']], conversas) + '</div>' +\n      '<div id=\"inbox-conversa\"></div>' +\n      '<h3>Importar contatos (CSV ou vCard)</h3>' +\n      '<p><small>Importar não envia nada: só cadastra contato e conversa. Cole o conteúdo ou escolha o arquivo.</small></p>' +\n      '<form class=\"grade\" id=\"f-importar\"><label>Formato<select name=\"formato\"><option>csv</option><option>vcard</option></select></label>' +\n      '<label>Arquivo<input type=\"file\" id=\"importar-arquivo\"></label>' +\n      '<label class=\"largo\">Conteúdo<textarea name=\"conteudo\" placeholder=\"nome;telefone;email\"></textarea></label>' +\n      '<div><button class=\"acao\">Importar contatos</button></div></form>' +\n      '<h3>Modelos de resposta por produto</h3>' +\n      '<p><small>Preço, link e condição vêm do catálogo conferido (Aspirador, Progressiva e qualquer produto). ' +\n      'Produto sem preço/link no catálogo não gera texto de venda. Modelo vira rascunho de UMA conversa e espera sua aprovação — sem envio em massa, sem promessa irreal.</small></p>' +\n      '<div class=\"linha\"><select id=\"inbox-produto-modelo\">' +\n      produtosInbox.filter((x) => x.ativo).map((x) =>\n        '<option value=\"' + x.id + '\">' + esc(x.nome) + ' (' + esc(x.fonte || '') +\n        (x.preco != null ? ' · ' + moeda(x.preco) : ' · sem preço conferido') + ')</option>').join('') +\n      '</select><button class=\"acao\" id=\"inbox-ver-modelos-produto\">Ver modelos deste produto</button> ' +\n      '<button class=\"secundario\" id=\"inbox-semear-produtos\">Semear modelos Aspirador e Progressiva</button></div>' +\n      '<div id=\"inbox-modelos-produto\"></div>' +\n      '<h3>Modelos de resposta</h3>' + tabela([\n        ['Modelo', (m) => '<strong>' + esc(m.nome) + '</strong>'],\n        ['Texto', (m) => '<small>' + esc(m.texto) + '</small>']], modelos) +\n      '<form class=\"grade\" id=\"f-modelo\"><label>Nome do modelo<input name=\"nome\" required></label>' +\n      '<label class=\"largo\">Texto (use {{primeiro_nome}})<textarea name=\"texto\" required></textarea></label>' +\n      '<div><button class=\"acao\">Salvar modelo</button></div></form>' +\n      '<h3>Etiquetas</h3><p>' + (etiquetas.map((e) => esc(e.nome)).join(' · ') || 'Nenhuma ainda.') + '</p>' +\n      '<form class=\"grade\" id=\"f-etiqueta\"><label>Nova etiqueta<input name=\"nome\" required></label>' +\n      '<div><button class=\"acao\">Salvar etiqueta</button></div></form>';\n    document.getElementById('inbox-buscar').onclick = () => {\n      sessionStorage.setItem('inbox_busca', document.getElementById('inbox-busca').value.trim());\n      sessionStorage.setItem('inbox_canal', document.getElementById('inbox-canal').value);\n      sessionStorage.setItem('inbox_etiqueta', document.getElementById('inbox-etiqueta').value.trim());\n      TELAS.inbox();\n    };\n    tela().querySelectorAll('[data-conversa]').forEach((b) => b.onclick = async () => {\n      try {\n        const conv = await Transporte.chamar('/api/inbox/conversa/' + b.dataset.conversa);\n        const msgs = conv.mensagens || [];\n        document.getElementById('inbox-conversa').innerHTML =\n          '<h3>Conversa — ' + esc(conv.contato_nome || conv.nome || '') + ' (' + esc(conv.canal) + ')</h3>' +\n          (msgs.length ? msgs.map((m) => '<div class=\"pacote\"><strong>' + esc(m.direcao) + '</strong> ' +\n            seloEstado(m.estado) + '<pre>' + esc(m.texto) + '</pre>' +\n            (m.estado === 'rascunho'\n              ? '<button class=\"secundario\" data-aprovar-msg=\"' + m.id + '\">Aprovar resposta</button> ' +\n                '<button class=\"secundario\" data-rejeitar-msg=\"' + m.id + '\">Rejeitar</button>' : '') +\n            '</div>').join('') : '<p class=\"explica\">Sem mensagens ainda.</p>') +\n          '<form class=\"grade\" id=\"f-rascunho\">' +\n          '<label>Modelo de resposta<select name=\"modelo_id\"><option value=\"\">— escrever do zero —</option>' +\n          modelos.map((m) => '<option value=\"' + m.id + '\">' + esc(m.nome) + '</option>').join('') + '</select></label>' +\n          '<label>Produto do catálogo (preço/link conferidos)<select name=\"produto_id\"><option value=\"\">— nenhum —</option>' +\n          produtosInbox.filter((x) => x.ativo).map((x) =>\n            '<option value=\"' + x.id + '\">' + esc(x.nome) +\n            (x.preco != null ? ' · ' + moeda(x.preco) : ' · sem preço') + '</option>').join('') + '</select></label>' +\n          '<label class=\"largo\">Resposta (rascunho — aprova antes de enviar; nada de disparo em massa)' +\n          '<textarea name=\"texto\"></textarea></label>' +\n          '<div><button class=\"secundario\" type=\"button\" id=\"rascunho-previa\">Preencher com modelo + produto</button> ' +\n          '<button class=\"acao\">Salvar rascunho</button></div></form>';\n        document.getElementById('rascunho-previa').onclick = async () => {\n          const f = document.getElementById('f-rascunho');\n          try {\n            const r = await Transporte.chamar('/api/inbox/modelos/preview',\n              { method: 'POST', body: JSON.stringify({ modelo_id: f.modelo_id.value || null,\n                produto_id: f.produto_id.value || null, conversa_id: conv.id,\n                texto: f.texto.value }) });\n            f.texto.value = r.previa;\n            if ((r.problemas || []).length) Mensagem.erro(r.problemas.join(' '));\n            else Mensagem.ok('Prévia preenchida com preço/link do catálogo. Confira e salve o rascunho.');\n          } catch (e) { Mensagem.erro(e.message); }\n        };\n        ligarFormulario('f-rascunho', async (d) => {\n          if (!d.modelo_id) delete d.modelo_id;\n          if (!d.produto_id) delete d.produto_id;\n          if (!d.texto || !d.texto.trim()) delete d.texto;\n          await Transporte.chamar('/api/inbox/conversa/' + conv.id + '/rascunho',\n            { method: 'POST', body: JSON.stringify(d) });\n          Mensagem.ok('Rascunho salvo. Aprove para deixar pronto — envio só com canal conectado.');\n          TELAS.inbox();\n        });\n        tela().querySelectorAll('[data-aprovar-msg]').forEach((x) => x.onclick = async () => {\n          const r = await Transporte.chamar('/api/inbox/mensagem/' + x.dataset.aprovarMsg + '/aprovar',\n            { method: 'POST', body: '{}' });\n          Mensagem.ok(r.mensagem || 'Aprovada sem enviar (canal ainda não conectado).'); TELAS.inbox();\n        });\n        tela().querySelectorAll('[data-rejeitar-msg]').forEach((x) => x.onclick = async () => {\n          await Transporte.chamar('/api/inbox/mensagem/' + x.dataset.rejeitarMsg + '/rejeitar',\n            { method: 'POST', body: '{}' });\n          Mensagem.ok('Rascunho rejeitado.'); TELAS.inbox();\n        });\n      } catch (e) { Mensagem.erro(e.message); }\n    });\n    document.getElementById('inbox-deduplicar').onclick = async () => {\n      try { const r = await Transporte.chamar('/api/inbox/deduplicar', { method: 'POST', body: '{}' });\n        Mensagem.ok('Deduplicação: ' + (r.mesclados || 0) + ' contatos mesclados em ' + (r.grupos || 0) + ' grupos. Nada apagado.'); TELAS.inbox();\n      } catch (e) { Mensagem.erro(e.message); } };\n    document.getElementById('inbox-modelos-wa').onclick = async () => {\n      try { const r = await Transporte.chamar('/api/inbox/modelos/padrao-whatsapp', { method: 'POST', body: '{}' });\n        Mensagem.ok('Modelos WhatsApp: ' + (r.criados || 0) + ' criados, ' + (r.existentes || 0) + ' já existiam.'); TELAS.inbox();\n      } catch (e) { Mensagem.erro(e.message); } };\n    document.getElementById('inbox-semear-produtos').onclick = async () => {\n      try { const r = await Transporte.chamar('/api/inbox/modelos/produto-padrao', { method: 'POST', body: '{}' });\n        Mensagem.ok(r.aviso + ' (' + (r.criados || 0) + ' criados, ' + (r.existentes || 0) + ' já existiam)'); TELAS.inbox();\n      } catch (e) { Mensagem.erro(e.message); } };\n    document.getElementById('inbox-ver-modelos-produto').onclick = async () => {\n      try {\n        const id = document.getElementById('inbox-produto-modelo').value;\n        const r = await Transporte.chamar('/api/inbox/modelos/produto/' + id);\n        document.getElementById('inbox-modelos-produto').innerHTML =\n          '<p class=\"explica\">' + esc(r.aviso) + '</p>' +\n          (r.modelos || []).map((m) => '<div class=\"pacote\"><strong>' + esc(m.nome) +\n            '</strong><pre>' + esc(m.previa) + '</pre></div>').join('');\n      } catch (e) { Mensagem.erro(e.message); } };\n    document.getElementById('importar-arquivo').onchange = async (ev) => {\n      const arq = ev.target.files[0]; if (!arq) return;\n      document.querySelector('#f-importar textarea').value = await arq.text();\n      document.querySelector('#f-importar select').value = /\\.vcf$/i.test(arq.name) ? 'vcard' : 'csv';\n    };\n    ligarFormulario('f-importar', async (d) => {\n      const r = await Transporte.chamar('/api/inbox/importar-contatos',\n        { method: 'POST', body: JSON.stringify(d) });\n      Mensagem.ok('Importação: ' + (r.novos ?? 0) + ' contatos, ' +\n        (r.atualizados || 0) + ' atualizados, 0 enviados.');\n      TELAS.inbox();\n    });\n    ligarFormulario('f-modelo', async (d) => {\n      await Transporte.chamar('/api/inbox/modelos', { method: 'POST', body: JSON.stringify(d) });\n      Mensagem.ok('Modelo salvo.'); TELAS.inbox();\n    });\n    ligarFormulario('f-etiqueta', async (d) => {\n      await Transporte.chamar('/api/inbox/etiquetas', { method: 'POST', body: JSON.stringify(d) });\n      Mensagem.ok('Etiqueta salva.'); TELAS.inbox();\n    });\n  },\n});\n\nObject.assign(TELAS, {\n  async calendario() {\n    let cal, fila;\n    try {\n      [cal, fila] = await Promise.all([\n        Transporte.chamar('/api/publicacoes/calendario?dias=7'),\n        Transporte.chamar('/api/publicacoes/fila')]);\n    } catch (e) {\n      tela().innerHTML = cabecalho('Calendário de publicações', 'Semana, fila por canal e métricas manuais.') +\n        '<div class=\"trava\">Não consegui ler o calendário: ' + esc(e.message) +\n        ' Em desenvolvimento o acesso direto é automático; se a produção estiver ligada, entre com senha/token Admin.</div>';\n      return;\n    }\n    tela().innerHTML = cabecalho('Calendário de publicações',\n      'Grade semanal e fila por canal. Métrica é registro manual do que você viu no canal — nada posta sozinho.') +\n      (cal.grade || []).map((d) => '<h3>' + esc(d.dia || d.data) + '</h3>' +\n        ((d.publicacoes || []).length ? tabela([\n          ['Título (clique para ver e ajustar)', (x) =>\n            '<button class=\"secundario\" data-ver-cal=\"' + x.id + '\"><strong>' +\n            esc(x.titulo) + '</strong></button>'],\n          ['Estado', (x) => seloEstado(x.estado)],\n          ['Canais', (x) => esc((x.canais || []).map((c) => c.canal_nome || c.nome).join(', '))],\n          ['Agendada', (x) => esc(x.agendada_para || '—')]], d.publicacoes)\n          : '<p class=\"explica\">Nada neste dia.</p>')).join('') +\n      '<h3>Fila por canal</h3>' + (fila.por_canal || []).map((g) =>\n        '<h4>' + esc(g.canal_nome) + ' (' + (g.total || 0) + ')</h4>' + tabela([\n          ['Publicação', (x) => esc(x.titulo || x.publicacao_titulo || x.publicacao_id)],\n          ['Estado', (x) => seloEstado(x.estado)],\n          ['Agendada', (x) => esc(x.agendada_para || '—')]], g.itens || [])).join('') +\n      '<h3>Registrar métrica manual</h3><form class=\"grade\" id=\"f-metrica\">' +\n      '<label>ID da publicação<input name=\"publicacao_id\" type=\"number\" required></label>' +\n      '<label>Visualizações<input name=\"visualizacoes\" type=\"number\" min=\"0\"></label>' +\n      '<label>Cliques<input name=\"cliques\" type=\"number\" min=\"0\"></label>' +\n      '<label>Respostas<input name=\"respostas\" type=\"number\" min=\"0\"></label>' +\n      '<label>Pedidos<input name=\"pedidos\" type=\"number\" min=\"0\"></label>' +\n      '<label>Receita R$<input name=\"receita\" type=\"number\" step=\"0.01\" min=\"0\"></label>' +\n      '<label class=\"largo\">Observação<input name=\"observacao\"></label>' +\n      '<div><button class=\"acao\">Registrar métrica</button></div></form><div id=\"metricas-lista\"></div>';\n    tela().querySelectorAll('[data-ver-cal]').forEach((b) =>\n      b.onclick = () => TELAS.orquestrador(b.dataset.verCal));\n    ligarFormulario('f-metrica', async (d) => {\n      const id = d.publicacao_id; delete d.publicacao_id;\n      await Transporte.chamar('/api/publicacoes/' + id + '/metricas',\n        { method: 'POST', body: JSON.stringify(d) });\n      const r = await Transporte.chamar('/api/publicacoes/' + id + '/metricas');\n      const t = r.totais || {};\n      document.getElementById('metricas-lista').innerHTML =\n        '<p class=\"explica\">Totais da publicação ' + esc(id) + ': ' + (t.visualizacoes || 0) +\n        ' visualizações, ' + (t.cliques || 0) + ' cliques, ' + (t.pedidos || 0) + ' pedidos, ' +\n        moeda(t.receita) + (t.conversao_percentual != null\n          ? ', conversão ' + Number(t.conversao_percentual).toFixed(2).replace('.', ',') + '%' : '') + '.</p>';\n      Mensagem.ok('Métrica registrada.');\n    });\n  },\n  async erp() {\n    let resumo, pedidos, compras, estoque, contas;\n    try {\n      [resumo, pedidos, compras, estoque, contas] = await Promise.all([\n        Transporte.chamar('/api/dinka02/erp/resumo'),\n        Transporte.chamar('/api/dinka02/erp/pedidos?limite=200'),\n        Transporte.chamar('/api/dinka02/erp/compras?limite=200'),\n        Transporte.chamar('/api/dinka02/erp/estoque?limite=200'),\n        ObjetoErp.contas()]);\n      pedidos = pedidos.pedidos || pedidos; compras = compras.compras || compras;\n      estoque = estoque.produtos || estoque.itens || estoque;\n    } catch (e) {\n      tela().innerHTML = cabecalho('ERP', 'Pedidos, compras, estoque e contas.') +\n        '<div class=\"trava\">Cole o token Admin na tela Admin. (' + esc(e.message) + ')</div>';\n      return;\n    }\n    tela().innerHTML = cabecalho('ERP — pedidos, compras e estoque reais',\n      'Pedidos e compras sincronizados do Motos03; estoque lido dos produtos. Detalhe do pedido pelo ID na API.') +\n      '<div class=\"cartoes\">' +\n      [['Pedidos', (resumo.totais || {}).pedidos ?? pedidos.length],\n       ['Compras', (resumo.totais || {}).compras ?? compras.length],\n       ['Estoque baixo', (resumo.estoque || {}).estoque_baixo ?? 0],\n       ['Contas abertas', contas.filter((c) => c.estado === 'aberta').length]]\n        .map(([rot, num]) => '<div class=\"cartao\"><div class=\"num\">' + num + '</div><div class=\"rot\">' + rot + '</div></div>').join('') + '</div>' +\n      '<h3>Pedidos (Motos03)</h3>' + tabela([\n        ['ID origem', (x) => esc(x.origem_id || x.id)],\n        ['Cliente', (x) => esc((x.dados && (x.dados.cliente_nome || x.dados.recipient)) || '—')],\n        ['Valor', (x) => moeda(x.valor)], ['Estado', (x) => seloEstado(x.estado)],\n        ['Data', (x) => esc(String(x.criado_em || '').slice(0, 10))]], pedidos) +\n      '<h3>Compras</h3>' + tabela([\n        ['ID origem', (x) => esc(x.origem_id || x.id)],\n        ['Fornecedor', (x) => esc(x.fornecedor || '—')],\n        ['Valor', (x) => moeda(x.valor)], ['Estado', (x) => seloEstado(x.estado)],\n        ['Prevista', (x) => esc(String(x.prevista_em || '').slice(0, 10) || '—')]], compras) +\n      '<h3>Estoque</h3>' + tabela([\n        ['Produto', (x) => '<strong>' + esc(x.nome) + '</strong>'],\n        ['Categoria', (x) => esc(x.categoria)],\n        ['Estoque', (x) => x.estoque ?? (x.dados && x.dados.stock) ?? '—'],\n        ['Alerta', (x) => x.alerta ? seloEstado('limitado') + ' ' + esc(x.alerta.replace(/_/g,' ')) : '']], estoque) +\n      '<h3>Contas</h3>' + tabela([['Tipo', (c) => esc(c.tipo)],\n        ['Descrição', (c) => esc(c.descricao)], ['Valor', (c) => moeda(c.valor)],\n        ['Estado', (c) => seloEstado(c.estado)]], contas) +\n      '<h3>Lançar conta</h3><form class=\"grade\" id=\"f-conta\">' +\n      '<label>Tipo<select name=\"tipo\"><option>receber</option><option>pagar</option></select></label>' +\n      '<label>Descrição<input name=\"descricao\" required></label>' +\n      '<label>Valor<input name=\"valor\" type=\"number\" step=\"0.01\" required></label>' +\n      '<label>Vencimento<input name=\"vencimento\" type=\"date\"></label>' +\n      '<div><button class=\"acao\">Salvar conta</button></div></form>';\n    ligarFormulario('f-conta', async (d) => { await ObjetoErp.salvarConta(d); TELAS.erp(); });\n  },\n  async crm() {\n    let funil, clientes;\n    try {\n      [funil, clientes] = await Promise.all([\n        Transporte.chamar('/api/dinka02/crm/funil'), ObjetoCrm.clientes()]);\n    } catch (e) {\n      tela().innerHTML = cabecalho('CRM', 'Funil a partir dos contatos do Inbox.') +\n        '<div class=\"trava\">Cole o token Admin na tela Admin. (' + esc(e.message) + ')</div>';\n      return;\n    }\n    const etapas = Object.entries(funil.contagens || {}).map(([etapa, total]) => ({ etapa, total }));\n    tela().innerHTML = cabecalho('CRM — funil dos contatos',\n      'Funil calculado dos contatos/conversas do Inbox e dos pedidos ligados. Cadastrar cliente manual continua abaixo.') +\n      '<div class=\"cartoes\">' + etapas.map((e) =>\n        '<div class=\"cartao\"><div class=\"num\">' + (e.total ?? e.quantidade ?? 0) +\n        '</div><div class=\"rot\">' + esc(e.etapa || e.nome) + '</div></div>').join('') + '</div>' +\n      '<h3>Clientes cadastrados</h3>' + tabela([\n        ['Nome', (c) => '<strong>' + esc(c.nome) + '</strong>'],\n        ['Contato', (c) => esc(c.contato)], ['Origem', (c) => esc(c.origem)],\n        ['Etapa', (c) => seloEstado(c.etapa)]], clientes) +\n      '<h3>Cadastrar cliente/lead</h3><form class=\"grade\" id=\"f-cliente\">' +\n      '<label>Nome<input name=\"nome\" required></label><label>Contato (WhatsApp/e-mail)<input name=\"contato\"></label>' +\n      '<label>Origem<input name=\"origem\"></label>' +\n      '<label>Etapa<select name=\"etapa\"><option>lead</option><option>conversando</option><option>cliente</option><option>recorrente</option><option>inativo</option></select></label>' +\n      '<div><button class=\"acao\">Salvar</button></div></form>';\n    ligarFormulario('f-cliente', async (d) => { await ObjetoCrm.salvarCliente(d); TELAS.crm(); });\n  },\n});\n\n\nTELAS.financeiro = async function () {\n  let dados;\n  try { dados = await ObjetoGestao.financeiro(); }\n  catch (e) { precisaToken('Financeiro', e); return; }\n  const r = dados.resumo || {};\n  tela().innerHTML = cabecalho('Financeiro',\n    'Fluxo de caixa unificado (absorvido do Dinka01): receitas, despesas, saldo, pendentes e despesas por categoria.') +\n    '<div class=\"cartoes\">' +\n    [['Receitas', moeda(r.receitas)], ['Despesas', moeda(r.despesas)],\n     ['Saldo', moeda(r.saldo)], ['A receber (pendente)', moeda(r.pendente_receber)],\n     ['A pagar (pendente)', moeda(r.pendente_pagar)]]\n      .map(([rot, num]) => '<div class=\"cartao\"><div class=\"num\">' + num + '</div><div class=\"rot\">' + rot + '</div></div>').join('') + '</div>' +\n    '<h3>Despesas por categoria</h3>' + tabela([\n      ['Categoria', (x) => esc(x.categoria)], ['Valor', (x) => moeda(x.valor)]],\n      r.despesas_por_categoria || []) +\n    '<h3>Movimentações</h3><p><button class=\"secundario\" id=\"exportar-financeiro\">Exportar CSV</button></p>' +\n    tabela([['Descrição', (x) => '<strong>' + esc(x.descricao) + '</strong><br><small>' + esc(x.conta) + '</small>'],\n      ['Tipo', (x) => seloEstado(x.tipo === 'receita' ? 'ativa' : 'bloqueado') + ' ' + esc(x.tipo)],\n      ['Categoria', (x) => esc(x.categoria)],\n      ['Data', (x) => esc(String(x.data || '').slice(0, 10))],\n      ['Situação', (x) => seloEstado(x.situacao === 'pago' ? 'entregue' : 'aberta') + ' ' + esc(x.situacao)],\n      ['Valor', (x) => (x.tipo === 'receita' ? '+ ' : '− ') + moeda(x.valor)],\n      ['', (x) => '<button class=\"secundario\" data-excluir-transacao=\"' + x.id + '\">Excluir</button>']],\n      dados.transacoes || []) +\n    '<h3>Nova movimentação</h3><form class=\"grade\" id=\"f-transacao\">' +\n    '<label>Descrição<input name=\"descricao\" required></label>' +\n    '<label>Tipo<select name=\"tipo\"><option>receita</option><option>despesa</option></select></label>' +\n    '<label>Categoria<select name=\"categoria\">' +\n      (dados.categorias || []).map((c) => '<option>' + esc(c) + '</option>').join('') + '</select></label>' +\n    '<label>Valor R$<input name=\"valor\" type=\"number\" step=\"0.01\" min=\"0\" required></label>' +\n    '<label>Data<input name=\"data\" type=\"date\"></label>' +\n    '<label>Conta<select name=\"conta\">' +\n      (dados.contas || []).map((c) => '<option>' + esc(c) + '</option>').join('') + '</select></label>' +\n    '<label>Situação<select name=\"situacao\"><option>pago</option><option>pendente</option></select></label>' +\n    '<div><button class=\"acao\">Salvar movimentação</button></div></form>';\n  ligarFormulario('f-transacao', async (d) => {\n    await ObjetoGestao.salvarTransacao(d);\n    Mensagem.ok('Movimentação registrada.'); TELAS.financeiro();\n  });\n  document.querySelectorAll('[data-excluir-transacao]').forEach((b) => {\n    b.onclick = async () => {\n      try { await ObjetoGestao.excluirTransacao(b.dataset.excluirTransacao);\n        Mensagem.ok('Movimentação excluída.'); TELAS.financeiro();\n      } catch (e) { Mensagem.erro(e.message); }\n    };\n  });\n  document.getElementById('exportar-financeiro').onclick = () => {\n    const linhas = [['Descrição','Tipo','Categoria','Data','Conta','Situação','Valor']]\n      .concat((dados.transacoes || []).map((x) =>\n        [x.descricao, x.tipo, x.categoria, String(x.data || '').slice(0, 10),\n         x.conta, x.situacao, x.valor]));\n    baixar('dinka02-financeiro.csv',\n      linhas.map((l) => l.map((v) => '\"' + String(v == null ? '' : v).replace(/\"/g, '\"\"') + '\"').join(';')).join('\\n'),\n      'text/csv;charset=utf-8');\n    Mensagem.ok('CSV exportado.');\n  };\n};\nTELAS.importacoes = async function () {\n  let dados;\n  try { dados = await ObjetoGestao.importacoes(); }\n  catch (e) { precisaToken('Importações', e); return; }\n  const r = dados.resumo || {};\n  const rotulo = { em_transito: 'Em trânsito', alfandega: 'Na alfândega',\n    liberado: 'Liberado', entregue: 'Entregue' };\n  tela().innerHTML = cabecalho('Importações',\n    'Cargas, alfândega e custo total (absorvido do Dinka01). Avance a etapa na própria linha.') +\n    '<div class=\"cartoes\">' +\n    [['Cargas ativas', r.ativas || 0], ['Na alfândega', r.na_alfandega || 0],\n     ['Valor em trânsito', moeda(r.valor_em_transito)],\n     ['Impostos estimados', moeda(r.impostos_estimados)]]\n      .map(([rot, num]) => '<div class=\"cartao\"><div class=\"num\">' + num + '</div><div class=\"rot\">' + rot + '</div></div>').join('') + '</div>' +\n    tabela([['ID', (x) => '<strong>' + esc(x.identificador) + '</strong>'],\n      ['Fornecedor', (x) => esc(x.fornecedor)], ['Origem', (x) => esc(x.origem)],\n      ['Porto', (x) => esc(x.porto)],\n      ['Previsão', (x) => esc(String(x.previsao || '').slice(0, 10) || '—')],\n      ['Estado', (x) => seloEstado(x.estado === 'entregue' ? 'entregue' : x.estado === 'alfandega' ? 'bloqueado' : 'aberta') + ' ' + esc(rotulo[x.estado] || x.estado)],\n      ['Custo total', (x) => moeda(x.custo_total)],\n      ['Avançar', (x) => '<select data-avancar-importacao=\"' + x.id + '\">' +\n        (dados.estados || []).map((s) => '<option value=\"' + s + '\"' +\n          (s === x.estado ? ' selected' : '') + '>' + esc(rotulo[s] || s) + '</option>').join('') + '</select>']],\n      dados.importacoes || []) +\n    '<h3>Nova importação</h3><form class=\"grade\" id=\"f-importacao\">' +\n    '<label>Identificador<input name=\"identificador\" placeholder=\"IMP-2050\" required></label>' +\n    '<label>Fornecedor<input name=\"fornecedor\" required></label>' +\n    '<label>Origem<input name=\"origem\" placeholder=\"Shenzhen, CN\"></label>' +\n    '<label>Porto de entrada<input name=\"porto\" placeholder=\"Santos, SP\"></label>' +\n    '<label>Valor da carga R$<input name=\"valor_carga\" type=\"number\" step=\"0.01\" min=\"0\"></label>' +\n    '<label>Impostos e taxas R$<input name=\"impostos\" type=\"number\" step=\"0.01\" min=\"0\"></label>' +\n    '<label>Itens<input name=\"itens\" type=\"number\" min=\"0\"></label>' +\n    '<label>Previsão de chegada<input name=\"previsao\" type=\"date\"></label>' +\n    '<label>Estado<select name=\"estado\">' +\n      (dados.estados || []).map((s) => '<option value=\"' + s + '\">' + esc(rotulo[s] || s) + '</option>').join('') + '</select></label>' +\n    '<div><button class=\"acao\">Salvar importação</button></div></form>';\n  ligarFormulario('f-importacao', async (d) => {\n    await ObjetoGestao.salvarImportacao(d);\n    Mensagem.ok('Importação cadastrada.'); TELAS.importacoes();\n  });\n  document.querySelectorAll('[data-avancar-importacao]').forEach((s) => {\n    s.onchange = async () => {\n      try { await ObjetoGestao.avancarImportacao(s.dataset.avancarImportacao, s.value);\n        Mensagem.ok('Etapa atualizada.'); TELAS.importacoes();\n      } catch (e) { Mensagem.erro(e.message); }\n    };\n  });\n};\nTELAS.assistente = async function () {\n  tela().innerHTML = cabecalho('Assistente IA',\n    'Consultas rápidas sobre os dados reais da operação (absorvido do Dinka01). Nenhum número é inventado.') +\n    '<p>' + ['Quais produtos estão com estoque baixo?', 'Resuma meus pedidos',\n      'Como está o financeiro?', 'Quais importações estão ativas?',\n      'Como estão as publicações?']\n      .map((s) => '<button class=\"secundario\" data-pergunta=\"' + esc(s) + '\">' + esc(s) + '</button>').join(' ') + '</p>' +\n    '<form class=\"grade\" id=\"f-assistente\"><label class=\"largo\">Pergunta' +\n    '<input name=\"pergunta\" placeholder=\"Pergunte sobre a sua operação...\" required></label>' +\n    '<div><button class=\"acao\">Perguntar</button></div></form><div id=\"resposta-ia\"></div>';\n  const perguntar = async (pergunta) => {\n    try {\n      const r = await ObjetoGestao.assistente(pergunta);\n      document.getElementById('resposta-ia').innerHTML =\n        '<div class=\"pacote\"><pre>' + esc(r.resposta) + '</pre><small>' +\n        esc(r.aviso || '') + '</small></div>';\n    } catch (e) { Mensagem.erro(e.message); }\n  };\n  ligarFormulario('f-assistente', async (d) => perguntar(d.pergunta));\n  document.querySelectorAll('[data-pergunta]').forEach((b) => {\n    b.onclick = () => perguntar(b.dataset.pergunta);\n  });\n};\nTELAS.auditoria = async function () {\n  let dados;\n  try { dados = await ObjetoGestao.auditoria(); }\n  catch (e) { precisaToken('Auditoria', e); return; }\n  tela().innerHTML = cabecalho('Auditoria',\n    'Registro das ações de gestão (financeiro, importações, backup), absorvido do Dinka01.') +\n    '<p><button class=\"acao\" id=\"baixar-backup\">Backup completo (banco + código)</button> ' +\n    '<button class=\"secundario\" id=\"exportar-auditoria\">Exportar CSV</button></p>' +\n    tabela([['Quando', (x) => esc(String(x.criado_em || '').slice(0, 19).replace('T', ' '))],\n      ['Ação', (x) => '<strong>' + esc(x.acao) + '</strong>'],\n      ['Detalhe', (x) => esc(x.detalhe)], ['Quem', (x) => esc(x.ator)]],\n      dados.entradas || []);\n  document.getElementById('baixar-backup').onclick = () => abrir('backup');\n  document.getElementById('exportar-auditoria').onclick = () => {\n    const linhas = [['Quando','Ação','Detalhe','Quem']].concat(\n      (dados.entradas || []).map((x) => [x.criado_em, x.acao, x.detalhe, x.ator]));\n    baixar('dinka02-auditoria.csv',\n      linhas.map((l) => l.map((v) => '\"' + String(v == null ? '' : v).replace(/\"/g, '\"\"') + '\"').join(';')).join('\\n'),\n      'text/csv;charset=utf-8');\n    Mensagem.ok('CSV exportado.');\n  };\n};\n\n\nTELAS.backup = async function () {\n  let diag;\n  try { diag = await ObjetoBackup.diagnose(); }\n  catch (e) { precisaToken('Backup', e); return; }\n  const ultimo = diag.ultimo_backup\n    ? new Date(diag.ultimo_backup).toLocaleString('pt-BR') : 'nunca';\n  tela().innerHTML = cabecalho('Backup — banco e código',\n    'Backup completo do Dinka02 (padrão Motos03): todas as tabelas de ' +\n    'dados do Neon, menos a configurar (chaves A–F) e credenciais ' +\n    '(sessões e senhas nunca vão no arquivo). Restaurar atualiza por ' +\n    'id e nunca apaga nada. Guarde os arquivos na pasta de backup da ' +\n    'sua máquina (letra F em Admin Configurações).') +\n    (diag.vencido\n      ? '<div class=\"trava\"><strong>Backup vencido.</strong> ' +\n        esc(diag.aviso) + '</div>'\n      : '<div class=\"trava\">' + esc(diag.aviso) + '</div>') +\n    '<p>Último backup do banco: <strong>' + esc(ultimo) + '</strong> · ' +\n    diag.total_tabelas + ' tabelas · ' + diag.total_registros +\n    ' registros hoje.</p>' +\n    '<p><button class=\"acao\" id=\"backup-banco\">Baixar backup do banco (.json)</button> ' +\n    (diag.codigo && diag.codigo.zip_url\n      ? '<a class=\"acao\" style=\"text-decoration:none\" href=\"' +\n        esc(diag.codigo.zip_url) + '\">Baixar código (.zip do GitHub)</a>'\n      : '') + '</p>' +\n    '<h3>Restaurar backup do banco</h3>' +\n    '<p class=\"explica\">Escolha o arquivo .json gerado aqui. A ' +\n    'restauração atualiza os registros pelo id, insere os que faltam ' +\n    'e não apaga nada. Chaves A–F se recadastram em Admin ' +\n    'Configurações; usuário restaurado redefine a senha.</p>' +\n    '<p><input type=\"file\" id=\"backup-arquivo\" accept=\".json,application/json\"> ' +\n    '<button class=\"secundario\" id=\"backup-restaurar\">Restaurar arquivo escolhido</button></p>' +\n    '<div id=\"backup-resultado\"></div>' +\n    '<h3>Contagens por tabela (diagnose)</h3>' +\n    tabela([['Tabela', (x) => '<strong>' + esc(x.tabela) + '</strong>'],\n      ['Registros', (x) => x.registros]], diag.tabelas || []) +\n    '<p class=\"explica\">Fora do backup de propósito: ' +\n    esc((diag.fora_do_backup || []).join(', ')) + '.</p>';\n  document.getElementById('backup-banco').onclick = async () => {\n    try {\n      const r = await ObjetoBackup.exportar();\n      const nome = 'dinka02-backup-' +\n        new Date().toISOString().slice(0, 10) + '.json';\n      baixar(nome, JSON.stringify(r, null, 2), 'application/json');\n      Mensagem.ok('Backup gerado: ' + r.total_tabelas + ' tabelas, ' +\n        r.total_registros + ' registros. Guarde na pasta da letra F.');\n      TELAS.backup();\n    } catch (e) { Mensagem.erro(e.message); }\n  };\n  document.getElementById('backup-restaurar').onclick = async () => {\n    const arquivo = document.getElementById('backup-arquivo').files[0];\n    if (!arquivo) { Mensagem.erro('Escolha primeiro o arquivo .json do backup.'); return; }\n    let payload;\n    try { payload = JSON.parse(await arquivo.text()); }\n    catch (e) { Mensagem.erro('Arquivo inválido: não é JSON de backup.'); return; }\n    if (!confirm('Restaurar \"' + arquivo.name + '\"? Atualiza por id, ' +\n        'insere o que falta e não apaga nada.')) return;\n    try {\n      const r = await ObjetoBackup.restaurar(payload);\n      const linhas = Object.entries(r.resultados || {}).map(([t, x]) =>\n        '<li>' + esc(t) + ': ' + x.restaurados + ' restaurado(s)' +\n        (x.erros ? ', ' + x.erros + ' com erro' : '') + '</li>').join('');\n      document.getElementById('backup-resultado').innerHTML =\n        '<div class=\"pacote\"><pre>Restauração concluída: ' +\n        r.total_restaurados + ' registro(s). ' + esc(r.aviso || '') +\n        '</pre><ul>' + linhas + '</ul></div>';\n      Mensagem.ok('Backup restaurado: ' + r.total_restaurados + ' registro(s).');\n    } catch (e) { Mensagem.erro(e.message); }\n  };\n};\n\n// ===== Absorção final do Dinka01: conta, marca, atalhos, notificações,\n// CRUD manual (vendas/compras/categorias/contatos).\nconst ObjetoConta = {\n  chamar: (caminho, metodo, corpo) => Transporte.chamar(caminho,\n    { method: metodo || 'GET',\n      body: corpo === undefined ? undefined : JSON.stringify(corpo) }),\n  marca: () => ObjetoConta.chamar('/api/dinka02/marca'),\n  salvarMarca: (d) => ObjetoConta.chamar('/api/dinka02/marca', 'PUT', d),\n  me: () => ObjetoConta.chamar('/api/dinka02/me'),\n  login: (d) => ObjetoConta.chamar('/api/dinka02/login', 'POST', d),\n  logout: () => ObjetoConta.chamar('/api/dinka02/logout', 'POST', {}),\n  redefinirSenha: (d) => ObjetoConta.chamar('/api/dinka02/redefinir-senha', 'POST', d),\n  trocarSenha: (d) => ObjetoConta.chamar('/api/dinka02/trocar-senha', 'POST', d),\n  usuarios: () => ObjetoConta.chamar('/api/dinka02/usuarios'),\n  salvarUsuario: (d, id) => ObjetoConta.chamar(\n    '/api/dinka02/usuarios' + (id ? '/' + id : ''), id ? 'PUT' : 'POST', d),\n  excluirUsuario: (id) => ObjetoConta.chamar('/api/dinka02/usuarios/' + id, 'DELETE'),\n  configuracoes: () => ObjetoConta.chamar('/api/dinka02/configuracoes'),\n  salvarConfiguracoes: (d) => ObjetoConta.chamar('/api/dinka02/configuracoes', 'PUT', d),\n  atalhos: () => ObjetoConta.chamar('/api/dinka02/atalhos'),\n  salvarAtalhos: (lista) => ObjetoConta.chamar('/api/dinka02/atalhos', 'PUT',\n    { atalhos: lista }),\n  notificacoes: () => ObjetoConta.chamar('/api/dinka02/notificacoes'),\n  marcarTodasLidas: () => ObjetoConta.chamar(\n    '/api/dinka02/notificacoes/marcar-todas-lidas', 'POST', {}),\n  manual: (recurso) => ObjetoConta.chamar('/api/dinka02/manual/' + recurso),\n  salvarManual: (recurso, d, id) => ObjetoConta.chamar(\n    '/api/dinka02/manual/' + recurso + (id ? '/' + id : ''),\n    id ? 'PUT' : 'POST', d),\n  excluirManual: (recurso, id) => ObjetoConta.chamar(\n    '/api/dinka02/manual/' + recurso + '/' + id, 'DELETE'),\n};\nasync function aplicarMarca() {\n  try {\n    const { marca } = await ObjetoConta.marca();\n    if (!marca) return;\n    document.getElementById('marca-nome').textContent =\n      marca.sigla + ' · ' + marca.nome;\n    document.getElementById('marca-slogan').textContent = marca.slogan || '';\n    document.title = marca.nome_completo || marca.nome;\n    if (marca.cor) document.documentElement.style\n      .setProperty('--destaque', marca.cor);\n  } catch (e) { /* marca padrão da página */ }\n}\nasync function atualizarCabecalhoConta() {\n  try {\n    const me = await ObjetoConta.me();\n    document.getElementById('usuario-atual').textContent = me.usuario\n      ? me.usuario.nome + ' (' + me.usuario.perfil + ')'\n      : (me.token_admin ? 'Admin (token)' : '');\n  } catch (e) { /* sem login */ }\n  try {\n    const n = await ObjetoConta.notificacoes();\n    document.getElementById('botao-notificacoes').textContent =\n      'Notificações' + (n.nao_lidas ? ' (' + n.nao_lidas + ')' : '');\n  } catch (e) { /* exige login/token */ }\n}\nfunction blocoManual(titulo, recurso, linhas, colunas, campos, ehManual, preencher) {\n  const formId = 'f-manual-' + recurso;\n  return '<h3>' + esc(titulo) + '</h3>' + tabela(colunas.concat([['Ações',\n    (x) => ehManual(x)\n      ? '<button class=\"secundario\" data-editar-' + recurso + '=\"' + x.id +\n        '\">Editar</button> <button class=\"secundario\" data-excluir-' +\n        recurso + '=\"' + x.id + '\">Excluir</button>'\n      : '<small>sincronizado</small>']]), linhas) +\n    '<form class=\"grade\" id=\"' + formId + '\"><input type=\"hidden\" name=\"id\">' +\n    campos + '<div><button class=\"acao\">Salvar</button></div></form>';\n}\nfunction ligarManual(recurso, linhas, preencher) {\n  const form = document.getElementById('f-manual-' + recurso);\n  form.onsubmit = async (ev) => {\n    ev.preventDefault();\n    const dados = Object.fromEntries(new FormData(form).entries());\n    const id = dados.id; delete dados.id;\n    try {\n      await ObjetoConta.salvarManual(recurso, dados, id || null);\n      Mensagem.ok('Salvo.'); TELAS.manual();\n    } catch (e) { Mensagem.erro(e.message); }\n  };\n  tela().querySelectorAll('[data-editar-' + recurso + ']').forEach((b) => {\n    b.onclick = () => {\n      const linha = linhas.find((x) => String(x.id) === b.dataset['editar' +\n        recurso[0].toUpperCase() + recurso.slice(1)]);\n      if (!linha) return;\n      const valores = preencher(linha);\n      for (const [nome, valor] of Object.entries(valores))\n        if (form.elements[nome]) form.elements[nome].value = valor == null ? '' : valor;\n      form.scrollIntoView({ behavior: 'smooth' });\n    };\n  });\n  tela().querySelectorAll('[data-excluir-' + recurso + ']').forEach((b) => {\n    b.onclick = async () => {\n      if (!confirm('Excluir este registro manual?')) return;\n      try { await ObjetoConta.excluirManual(recurso,\n          b.dataset['excluir' + recurso[0].toUpperCase() + recurso.slice(1)]);\n        Mensagem.ok('Excluído.'); TELAS.manual();\n      } catch (e) { Mensagem.erro(e.message); }\n    };\n  });\n}\nTELAS.manual = async function () {\n  let vendas, compras, categorias, contatos;\n  try {\n    [vendas, compras, categorias, contatos] = await Promise.all([\n      ObjetoConta.manual('vendas'), ObjetoConta.manual('compras'),\n      ObjetoConta.manual('categorias'), ObjetoConta.manual('contatos')]);\n  } catch (e) { precisaToken('Vendas e Compras (manual)', e); return; }\n  const opcoes = (lista) => lista.map((x) => '<option>' + x + '</option>').join('');\n  tela().innerHTML = cabecalho('Vendas, compras, categorias e contatos (manual)',\n    'CRUD manual absorvido do Dinka01, sobre as mesmas tabelas do ERP/CRM. ' +\n    'Registro sincronizado de loja aparece, mas só é editado na loja de origem. ' +\n    'Compra manual recebida soma no estoque uma única vez.') +\n    blocoManual('Vendas — total manual ' + moeda(vendas.total_manual), 'vendas',\n      vendas.vendas || [],\n      [['Cliente', (x) => '<strong>' + esc((x.dados || {}).cliente_nome || '—') + '</strong>'],\n       ['Canal', (x) => esc(x.canal)], ['Valor', (x) => moeda(x.valor)],\n       ['Estado', (x) => seloEstado(x.estado)], ['Fonte', (x) => esc(x.fonte || 'manual')]],\n      '<label>Cliente<input name=\"cliente_nome\" required></label>' +\n      '<label>Canal<input name=\"canal\" placeholder=\"whatsapp, loja própria\"></label>' +\n      '<label>Valor R$<input name=\"valor\" type=\"number\" step=\"0.01\" required></label>' +\n      '<label>Comissão R$<input name=\"comissao\" type=\"number\" step=\"0.01\"></label>' +\n      '<label>Pagamento<input name=\"pagamento\" placeholder=\"Pix, cartão, na entrega\"></label>' +\n      '<label>Quantidade<input name=\"quantidade\" type=\"number\" min=\"1\" value=\"1\"></label>' +\n      '<label>Estado<select name=\"estado\">' + opcoes(vendas.estados || []) + '</select></label>',\n      (x) => x.fonte === 'manual') +\n    blocoManual('Compras', 'compras', compras.compras || [],\n      [['Fornecedor', (x) => '<strong>' + esc(x.fornecedor) + '</strong>'],\n       ['Produto', (x) => esc((x.dados || {}).produto_nome || '—')],\n       ['Qtd', (x) => (x.dados || {}).quantidade || '—'],\n       ['Valor', (x) => moeda(x.valor)], ['Estado', (x) => seloEstado(x.estado)],\n       ['Fonte', (x) => esc(x.fonte || 'manual')]],\n      '<label>Fornecedor<input name=\"fornecedor\" required></label>' +\n      '<label>Produto (nome)<input name=\"produto_nome\"></label>' +\n      '<label>ID do produto (estoque)<input name=\"produto_id\" type=\"number\"></label>' +\n      '<label>Quantidade<input name=\"quantidade\" type=\"number\" min=\"1\" value=\"1\"></label>' +\n      '<label>Custo unitário R$<input name=\"custo_unitario\" type=\"number\" step=\"0.01\"></label>' +\n      '<label>Valor total R$<input name=\"valor\" type=\"number\" step=\"0.01\"></label>' +\n      '<label>Previsão<input name=\"prevista_em\" type=\"date\"></label>' +\n      '<label>Estado<select name=\"estado\">' + opcoes(compras.estados || []) + '</select></label>',\n      (x) => x.fonte === 'manual') +\n    blocoManual('Categorias', 'categorias', categorias.categorias || [],\n      [['Categoria', (x) => '<strong>' + esc(x.nome) + '</strong>'],\n       ['Departamento', (x) => esc(x.departamento || '—')],\n       ['Fonte', (x) => esc(x.fonte)], ['Ativa', (x) => x.ativo ? 'sim' : 'não']],\n      '<label>Nome<input name=\"nome\" required></label>' +\n      '<label>Departamento<input name=\"departamento\"></label>' +\n      '<label>Categoria pai<input name=\"pai\"></label>' +\n      '<label>Cor<input name=\"cor\" type=\"color\" value=\"#ffb020\"></label>',\n      (x) => x.fonte === 'manual') +\n    blocoManual('Contatos (CRM/Inbox)', 'contatos', contatos.contatos || [],\n      [['Nome', (x) => '<strong>' + esc(x.nome) + '</strong>'],\n       ['Telefone', (x) => esc(x.telefone || '—')],\n       ['E-mail', (x) => esc(x.email || '—')],\n       ['Tipo', (x) => esc((x.dados || {}).tipo || '—')],\n       ['Origem', (x) => esc(x.origem || x.canal)]],\n      '<label>Nome<input name=\"nome\" required></label>' +\n      '<label>Telefone/WhatsApp<input name=\"telefone\"></label>' +\n      '<label>E-mail<input name=\"email\" type=\"email\"></label>' +\n      '<label>Empresa<input name=\"empresa\"></label>' +\n      '<label>Tipo<select name=\"tipo\"><option>Cliente</option><option>Lead</option>' +\n      '<option>Fornecedor</option></select></label>' +\n      '<label>Cidade/UF<input name=\"cidade\"></label>' +\n      '<label>Tags<input name=\"tags\" placeholder=\"separadas por vírgula\"></label>',\n      (x) => x.origem === 'manual');\n  ligarManual('vendas', vendas.vendas || [], (x) => ({ id: x.id,\n    cliente_nome: (x.dados || {}).cliente_nome, canal: x.canal, valor: x.valor,\n    comissao: x.comissao, pagamento: (x.dados || {}).pagamento,\n    quantidade: (x.dados || {}).quantidade, estado: x.estado }));\n  ligarManual('compras', compras.compras || [], (x) => ({ id: x.id,\n    fornecedor: x.fornecedor, produto_nome: (x.dados || {}).produto_nome,\n    produto_id: (x.dados || {}).produto_id,\n    quantidade: (x.dados || {}).quantidade,\n    custo_unitario: (x.dados || {}).custo_unitario, valor: x.valor,\n    prevista_em: String(x.prevista_em || '').slice(0, 10), estado: x.estado }));\n  ligarManual('categorias', categorias.categorias || [], (x) => ({ id: x.id,\n    nome: x.nome, departamento: x.departamento, pai: (x.dados || {}).pai,\n    cor: (x.dados || {}).cor || '#ffb020' }));\n  ligarManual('contatos', contatos.contatos || [], (x) => ({ id: x.id,\n    nome: x.nome, telefone: x.telefone, email: x.email,\n    empresa: (x.dados || {}).empresa, tipo: (x.dados || {}).tipo || 'Cliente',\n    cidade: (x.dados || {}).cidade, tags: (x.dados || {}).tags }));\n};\nTELAS.configuracoes = async function () {\n  let me = { usuario: null, token_admin: false }, marca = {}, usuarios = [],\n    atalhos = [], telas = [], notificacoes = [];\n  try { marca = (await ObjetoConta.marca()).marca || {}; } catch (e) { /* padrão */ }\n  try { me = await ObjetoConta.me(); } catch (e) { /* sem login */ }\n  const logado = me.usuario || me.token_admin;\n  if (logado) {\n    try { usuarios = (await ObjetoConta.usuarios()).usuarios || []; } catch (e) { /* só admin */ }\n    try { const a = await ObjetoConta.atalhos(); atalhos = a.atalhos || []; telas = a.telas || []; } catch (e) { /* */ }\n    try { notificacoes = (await ObjetoConta.notificacoes()).notificacoes || []; } catch (e) { /* */ }\n  }\n  tela().innerHTML = cabecalho('Marca, usuários, atalhos e notificações',\n    'Absorvido do Dinka01: identidade visual, login com usuários/perfis, ' +\n    'atalhos do menu e notificações. Não existe senha padrão: o primeiro ' +\n    'usuário nasce com o token Admin (letra A, tela Admin) e a senha que você definir aqui.') +\n    '<h3>Acesso</h3>' + (me.usuario\n      ? '<p>Logado como <strong>' + esc(me.usuario.nome) + '</strong> (' +\n        esc(me.usuario.email) + ', ' + esc(me.usuario.perfil) + ') ' +\n        '<button class=\"secundario\" id=\"sair\">Sair</button></p>' +\n        '<form class=\"grade\" id=\"f-trocar-senha\">' +\n        '<label>Senha atual<input name=\"senha_atual\" type=\"password\" required></label>' +\n        '<label>Nova senha (mín. 8)<input name=\"nova_senha\" type=\"password\" required></label>' +\n        '<div><button class=\"acao\">Trocar minha senha</button></div></form>'\n      : '<form class=\"grade\" id=\"f-login\">' +\n        '<label>E-mail<input name=\"email\" type=\"email\" required></label>' +\n        '<label>Senha<input name=\"senha\" type=\"password\" required></label>' +\n        '<div><button class=\"acao\">Entrar</button></div></form>' +\n        '<p><small>Primeiro acesso ou esqueceu a senha? Com o token Admin ' +\n        'colado na tela Admin, defina a senha abaixo (cria o primeiro ' +\n        'administrador se ainda não existir).</small></p>' +\n        '<form class=\"grade\" id=\"f-redefinir\">' +\n        '<label>Nome (só no primeiro acesso)<input name=\"nome\"></label>' +\n        '<label>E-mail<input name=\"email\" type=\"email\" required></label>' +\n        '<label>Nova senha (mín. 8)<input name=\"nova_senha\" type=\"password\" required></label>' +\n        '<div><button class=\"acao\">Definir senha com token Admin</button></div></form>') +\n    '<h3>Usuários e perfis</h3>' +\n    (usuarios.length ? tabela([\n      ['Nome', (u) => '<strong>' + esc(u.nome) + '</strong>'],\n      ['E-mail', (u) => esc(u.email)], ['Perfil', (u) => esc(u.perfil)],\n      ['Ativo', (u) => u.ativo ? 'sim' : 'não'],\n      ['Ações', (u) => '<button class=\"secundario\" data-excluir-usuario=\"' +\n        u.id + '\">Excluir</button>']], usuarios)\n      : '<p class=\"explica\">Nenhum usuário ainda (ou falta login/token Admin).</p>') +\n    '<form class=\"grade\" id=\"f-usuario\">' +\n    '<label>Nome<input name=\"nome\" required></label>' +\n    '<label>E-mail<input name=\"email\" type=\"email\" required></label>' +\n    '<label>Senha (mín. 8)<input name=\"senha\" type=\"password\" required></label>' +\n    '<label>Perfil<select name=\"perfil\"><option value=\"usuario\">Usuário</option>' +\n    '<option value=\"admin\">Administrador</option></select></label>' +\n    '<div><button class=\"acao\">Criar usuário</button></div></form>' +\n    '<h3>Marca / identidade visual</h3><form class=\"grade\" id=\"f-marca\">' +\n    '<label>Nome curto<input name=\"nome\" value=\"' + esc(marca.nome || '') + '\" required></label>' +\n    '<label>Sigla<input name=\"sigla\" value=\"' + esc(marca.sigla || '') + '\"></label>' +\n    '<label>Nome completo<input name=\"nome_completo\" value=\"' + esc(marca.nome_completo || '') + '\"></label>' +\n    '<label class=\"largo\">Slogan<input name=\"slogan\" value=\"' + esc(marca.slogan || '') + '\"></label>' +\n    '<label>Cor principal<input name=\"cor\" type=\"color\" value=\"' + esc(marca.cor || '#ffb020') + '\"></label>' +\n    '<label>Cor escura<input name=\"cor_escura\" type=\"color\" value=\"' + esc(marca.cor_escura || '#b97a00') + '\"></label>' +\n    '<div><button class=\"acao\">Salvar marca</button></div></form>' +\n    '<h3>Meus atalhos</h3><p class=\"explica\">Telas da área “Meus ' +\n    'atalhos” no topo. Também dá para editar direto no topo: ' +\n    'adicionar pelo “+ Adicionar…”, remover no ×, arrastar para ' +\n    'reordenar ou arrastar uma tela do menu lateral para lá.</p>' +\n    '<form class=\"grade\" id=\"f-atalhos\">' +\n    (telas.length ? telas.map((t) => '<label><input type=\"checkbox\" name=\"atalho\" ' +\n      'value=\"' + esc(t) + '\" style=\"width:auto\"' +\n      (atalhos.includes(t) ? ' checked' : '') + '> ' +\n      esc((Object.fromEntries(MENU))[t] || t) + '</label>').join('')\n      : '<p>Faça login ou cole o token Admin para escolher atalhos.</p>') +\n    '<div><button class=\"acao\">Salvar atalhos</button></div></form>' +\n    '<h3>Notificações</h3><p><button class=\"secundario\" id=\"marcar-lidas\">' +\n    'Marcar todas como lidas</button></p>' +\n    tabela([['Texto', (n) => esc(n.texto)],\n      ['Quando', (n) => esc(String(n.criado_em || '').slice(0, 19).replace('T', ' '))],\n      ['Lida', (n) => n.lida ? 'sim' : 'não']], notificacoes);\n  const ligar = (id, fn) => { const f = document.getElementById(id);\n    if (f) ligarFormulario(id, fn); };\n  ligar('f-login', async (d) => { const r = await ObjetoConta.login(d);\n    Mensagem.ok('Bem-vindo, ' + r.usuario.nome + '.');\n    atualizarCabecalhoConta(); TELAS.configuracoes(); });\n  ligar('f-redefinir', async (d) => { const r = await ObjetoConta.redefinirSenha(d);\n    Mensagem.ok(r.mensagem); TELAS.configuracoes(); });\n  ligar('f-trocar-senha', async (d) => { await ObjetoConta.trocarSenha(d);\n    Mensagem.ok('Senha alterada.'); });\n  ligar('f-usuario', async (d) => { await ObjetoConta.salvarUsuario(d);\n    Mensagem.ok('Usuário criado.'); TELAS.configuracoes(); });\n  ligar('f-marca', async (d) => { await ObjetoConta.salvarMarca(d);\n    Mensagem.ok('Marca salva.'); aplicarMarca(); });\n  const fAtalhos = document.getElementById('f-atalhos');\n  if (fAtalhos) fAtalhos.onsubmit = async (ev) => {\n    ev.preventDefault();\n    const lista = [...fAtalhos.querySelectorAll('input[name=atalho]:checked')]\n      .map((i) => i.value);\n    try { await ObjetoConta.salvarAtalhos(lista);\n      Mensagem.ok('Atalhos salvos.'); desenharAtalhos(lista);\n    } catch (e) { Mensagem.erro(e.message); }\n  };\n  const sair = document.getElementById('sair');\n  if (sair) sair.onclick = async () => { await ObjetoConta.logout();\n    Mensagem.ok('Sessão encerrada.'); atualizarCabecalhoConta();\n    TELAS.configuracoes(); };\n  const marcar = document.getElementById('marcar-lidas');\n  if (marcar) marcar.onclick = async () => {\n    try { await ObjetoConta.marcarTodasLidas(); atualizarCabecalhoConta();\n      TELAS.configuracoes(); } catch (e) { Mensagem.erro(e.message); } };\n  tela().querySelectorAll('[data-excluir-usuario]').forEach((b) => {\n    b.onclick = async () => {\n      if (!confirm('Excluir este usuário? O acesso dele é removido.')) return;\n      try { await ObjetoConta.excluirUsuario(b.dataset.excluirUsuario);\n        Mensagem.ok('Usuário excluído.'); TELAS.configuracoes();\n      } catch (e) { Mensagem.erro(e.message); } };\n  });\n};\n// ===== Objetos MenuLateral/MenuSuperior (framework-renato/objetos/):\n// submenu por assunto recolhível (Dinka01 + Motos03) e área\n// \"Meus atalhos\" editável/persistente no topo. A lógica é a mesma\n// dos objetos do framework, copiada para a página única.\nlet ATALHOS_ATUAIS = ['dashboard', 'produtos', 'orquestrador', 'inbox'];\nlet ATALHOS_ONDE = '';\nfunction normalizarAtalhos(lista) {\n  const rotulos = Object.fromEntries(MENU);\n  const saida = [];\n  for (const id of lista || [])\n    if (rotulos[id] && !saida.includes(id)) saida.push(id);\n  return saida.slice(0, 12);\n}\nfunction desenharAtalhos(lista) {\n  if (lista) ATALHOS_ATUAIS = normalizarAtalhos(lista);\n  const rotulos = Object.fromEntries(MENU);\n  const caixa = document.getElementById('atalhos-topo');\n  if (!caixa) return;\n  const fora = MENU.map(([id]) => id)\n    .filter((id) => !ATALHOS_ATUAIS.includes(id));\n  caixa.innerHTML = '<div class=\"meus-atalhos\" id=\"meus-atalhos\">' +\n    '<span class=\"meus-atalhos-titulo\">★ Meus atalhos</span>' +\n    ATALHOS_ATUAIS.map((id) =>\n      '<span class=\"atalho-chip' + (id === TELA_ATIVA ? ' ativo' : '') +\n      '\" draggable=\"true\" data-atalho-chip=\"' + esc(id) + '\">' +\n      '<button type=\"button\" class=\"atalho-abrir\" data-atalho=\"' +\n      esc(id) + '\">' + esc(rotulos[id]) + '</button>' +\n      '<button type=\"button\" class=\"atalho-remover\" ' +\n      'data-atalho-remover=\"' + esc(id) + '\" title=\"Remover atalho\" ' +\n      'aria-label=\"Remover atalho ' + esc(rotulos[id]) +\n      '\">×</button></span>').join('') +\n    (fora.length\n      ? '<select class=\"atalho-adicionar\" id=\"atalho-adicionar\" ' +\n        'aria-label=\"Adicionar atalho\"><option value=\"\">+ Adicionar…</option>' +\n        fora.map((id) => '<option value=\"' + esc(id) + '\">' +\n          esc(rotulos[id]) + '</option>').join('') + '</select>'\n      : '') + '</div>';\n  const onde = document.getElementById('atalhos-onde');\n  if (onde) onde.textContent = ATALHOS_ONDE;\n  caixa.querySelectorAll('[data-atalho]').forEach((b) => {\n    b.onclick = () => abrir(b.dataset.atalho); });\n  caixa.querySelectorAll('[data-atalho-remover]').forEach((b) => {\n    b.onclick = () => persistirAtalhos(\n      ATALHOS_ATUAIS.filter((id) => id !== b.dataset.atalhoRemover)); });\n  const sel = document.getElementById('atalho-adicionar');\n  if (sel) sel.onchange = () => {\n    if (sel.value) persistirAtalhos(ATALHOS_ATUAIS.concat(sel.value));\n  };\n  // Arrastar: chip sobre chip reordena; tela do menu lateral solta\n  // aqui e vira atalho (Dinka01).\n  const zona = document.getElementById('meus-atalhos');\n  zona.addEventListener('dragstart', (ev) => {\n    const chip = ev.target.closest('[data-atalho-chip]');\n    if (chip) ev.dataTransfer.setData('text/plain',\n      'atalho:' + chip.dataset.atalhoChip);\n  });\n  zona.addEventListener('dragover', (ev) => {\n    ev.preventDefault(); zona.classList.add('arrastando');\n  });\n  zona.addEventListener('dragleave', () =>\n    zona.classList.remove('arrastando'));\n  zona.addEventListener('drop', (ev) => {\n    ev.preventDefault(); zona.classList.remove('arrastando');\n    const dado = ev.dataTransfer.getData('text/plain') || '';\n    const alvo = ev.target.closest('[data-atalho-chip]');\n    if (dado.startsWith('atalho:')) {\n      const id = dado.slice(7);\n      const lista = ATALHOS_ATUAIS.filter((x) => x !== id);\n      const pos = alvo ? lista.indexOf(alvo.dataset.atalhoChip) : -1;\n      if (pos < 0) lista.push(id); else lista.splice(pos, 0, id);\n      persistirAtalhos(lista);\n    } else if (dado && !ATALHOS_ATUAIS.includes(dado)) {\n      persistirAtalhos(ATALHOS_ATUAIS.concat(dado));\n    }\n  });\n}\n// Persiste na conta (API por usuário; token Admin = global). Sem\n// login/token (ou demonstração), guarda neste navegador e diz isso\n// — nunca finge que salvou no servidor.\nasync function persistirAtalhos(lista) {\n  ATALHOS_ATUAIS = normalizarAtalhos(lista);\n  desenharAtalhos();\n  try {\n    const r = await ObjetoConta.salvarAtalhos(ATALHOS_ATUAIS);\n    ATALHOS_ATUAIS = normalizarAtalhos(r.atalhos);\n    ATALHOS_ONDE = 'atalhos salvos na sua conta';\n    localStorage.removeItem('dinka02_atalhos');\n  } catch (e) {\n    ATALHOS_ONDE = 'atalhos guardados neste navegador ' +\n      '(entre com login/token para salvar na conta)';\n    try {\n      localStorage.setItem('dinka02_atalhos',\n        JSON.stringify(ATALHOS_ATUAIS));\n    } catch (e2) { /* sem armazenamento local */ }\n  }\n  desenharAtalhos();\n}\nasync function carregarAtalhos() {\n  try {\n    const a = await ObjetoConta.atalhos();\n    ATALHOS_ONDE = 'atalhos salvos na sua conta';\n    desenharAtalhos(a.atalhos);\n    return;\n  } catch (e) { /* cai para o guardado neste navegador */ }\n  let guardados = null;\n  try {\n    guardados = JSON.parse(\n      localStorage.getItem('dinka02_atalhos') || 'null');\n  } catch (e) { /* */ }\n  ATALHOS_ONDE = guardados\n    ? 'atalhos guardados neste navegador ' +\n      '(entre com login/token para salvar na conta)' : '';\n  desenharAtalhos(guardados || ATALHOS_ATUAIS);\n}\n\n\nObject.assign(TELAS, {\n  async relatorio() {\n    const inicio = sessionStorage.getItem('relatorio_inicio') || '';\n    let r;\n    try {\n      r = await Transporte.chamar('/api/dinka02/relatorio/semanal' +\n        (inicio ? '?inicio=' + inicio : ''));\n    } catch (e) {\n      tela().innerHTML = cabecalho('Relatório semanal — vendas e comissões',\n        'Pedidos do ERP, métricas de publicações e comissões Logzz conhecidas.') +\n        '<div class=\"trava\">Não consegui ler o relatório: ' + esc(e.message) + '</div>';\n      return;\n    }\n    const v = r.vendas || {}, pub = r.publicacoes || {}, lg = r.logzz || {};\n    const tm = pub.totais_metricas || {};\n    const somarSemana = (dias) => {\n      const d = new Date(r.semana.inicio + 'T12:00:00Z');\n      d.setUTCDate(d.getUTCDate() + dias);\n      sessionStorage.setItem('relatorio_inicio', d.toISOString().slice(0, 10));\n      TELAS.relatorio();\n    };\n    tela().innerHTML = cabecalho('Relatório semanal — vendas e comissões',\n      r.semana.rotulo + '. Só número registrado: pedido do ERP, métrica manual ' +\n      'de publicação e comissão Logzz conferida por venda. Sem venda registrada, ' +\n      'o relatório mostra zero — nenhuma venda é inventada.') +\n      '<div class=\"linha\"><button class=\"secundario\" id=\"rel-anterior\">← Semana anterior</button> ' +\n      '<button class=\"secundario\" id=\"rel-atual\">Semana atual</button> ' +\n      '<button class=\"secundario\" id=\"rel-proxima\">Próxima semana →</button></div>' +\n      '<div class=\"cartoes\">' +\n      [['Pedidos na semana', v.pedidos_na_semana || 0],\n       ['Valor registrado', moeda(v.valor_registrado)],\n       ['Comissão registrada (pedidos)', moeda(v.comissao_registrada)],\n       ['Publicações na semana', pub.na_semana || 0],\n       ['Cliques (métrica manual)', tm.cliques || 0],\n       ['Comissão Logzz registrada', moeda(lg.comissao_logzz_registrada_na_semana)]]\n        .map(([rot, num]) => '<div class=\"cartao\"><div class=\"num\">' + num +\n          '</div><div class=\"rot\">' + rot + '</div></div>').join('') + '</div>' +\n      '<h3>Vendas — pedidos do ERP</h3><p class=\"explica\">' + esc(v.aviso || '') + '</p>' +\n      tabela([['Data', (x) => esc(x.data)], ['Fonte', (x) => esc(x.fonte)],\n        ['Canal', (x) => esc(x.canal)], ['Produto', (x) => esc(x.produto || '—')],\n        ['Estado', (x) => seloEstado(x.estado)], ['Valor', (x) => moeda(x.valor)],\n        ['Comissão', (x) => moeda(x.comissao)]], v.pedidos || []) +\n      '<h3>Por fonte</h3>' + tabela([['Fonte', (x) => esc(x.fonte)],\n        ['Pedidos', (x) => x.pedidos], ['Valor', (x) => moeda(x.valor)],\n        ['Comissão', (x) => moeda(x.comissao)]], v.por_fonte || []) +\n      '<h3>Publicações e métricas da semana</h3><p class=\"explica\">' + esc(pub.aviso || '') + '</p>' +\n      '<p>Estados: ' + esc(Object.entries(pub.por_estado || {})\n        .map(([k, n]) => k.replace(/_/g, ' ') + ': ' + n).join(' · ') || 'nenhuma publicação na semana') + '</p>' +\n      tabela([['Canal', (x) => esc(x.canal)], ['Registros', (x) => x.registros],\n        ['Visualizações', (x) => x.visualizacoes], ['Cliques', (x) => x.cliques],\n        ['Respostas', (x) => x.respostas], ['Pedidos', (x) => x.pedidos],\n        ['Receita', (x) => moeda(x.receita)]], pub.metricas_por_canal || []) +\n      '<h3>Comissões Logzz conhecidas (por venda)</h3>' +\n      tabela([['Produto', (x) => '<strong>' + esc(x.produto) + '</strong>'],\n        ['Preço no checkout', (x) => moeda(x.preco)],\n        ['Comissão por venda', (x) => moeda(x.comissao_por_venda)],\n        ['Condição', (x) => esc(x.condicao)],\n        ['Checkout conferido em', (x) => esc(x.checkout_conferido_em || '—')]],\n        lg.comissoes_conhecidas_por_venda || []) +\n      '<div class=\"trava\">' + esc(lg.aviso || '') + '</div>' +\n      (r.inbox ? '<h3>Inbox na semana</h3><p>Conversas novas: ' +\n        (r.inbox.conversas_novas || 0) + ' · Rascunhos aguardando aprovação: ' +\n        (r.inbox.rascunhos || 0) + ' · Aprovadas sem enviar: ' +\n        (r.inbox.aprovadas_sem_enviar || 0) + '</p>' : '');\n    document.getElementById('rel-anterior').onclick = () => somarSemana(-7);\n    document.getElementById('rel-proxima').onclick = () => somarSemana(7);\n    document.getElementById('rel-atual').onclick = () => {\n      sessionStorage.removeItem('relatorio_inicio'); TELAS.relatorio();\n    };\n  },\n});\n\n\n// ===== Gestão das Lojas (absorção do Admin do Motos03): produtos,\n// categorias, variações, SKU, imagens, pedidos, clientes, compras,\n// financeiro e canais — escrevendo na origem (Neon motos), com\n// espelho completo no Dinka02. Vitrine e-motos.net.br não muda.\nconst ObjetoGestaoLojas = {\n  resumo: () => Transporte.chamar('/api/dinka02/gestao-lojas/resumo'),\n  sincronizarParte: (parte) => Transporte.chamar(\n    '/api/dinka02/gestao-lojas/sincronizar',\n    { method: 'POST', body: JSON.stringify({ parte }) }),\n  tabela: (nome, busca) => Transporte.chamar(\n    '/api/dinka02/gestao-lojas/tabela/' + nome +\n    '?limite=1000' + (busca ? '&busca=' + encodeURIComponent(busca) : '')),\n  produto: (id) => Transporte.chamar('/api/dinka02/gestao-lojas/produto/' + id),\n  salvarProduto: (d) => Transporte.chamar('/api/dinka02/gestao-lojas/produto',\n    { method: 'POST', body: JSON.stringify(d) }),\n  excluirProduto: (id) => Transporte.chamar(\n    '/api/dinka02/gestao-lojas/produto/' + id, { method: 'DELETE' }),\n  salvarCategoria: (d) => Transporte.chamar(\n    '/api/dinka02/gestao-lojas/categoria',\n    { method: 'POST', body: JSON.stringify(d) }),\n  excluirCategoria: (id, loja) => Transporte.chamar(\n    '/api/dinka02/gestao-lojas/categoria/' + id +\n    '?store_code=' + encodeURIComponent(loja || 'moto'),\n    { method: 'DELETE' }),\n  registro: (tabela, corpo) => Transporte.chamar(\n    '/api/dinka02/gestao-lojas/registro/' + tabela,\n    { method: 'POST', body: JSON.stringify(corpo) }),\n};\nfunction imagemProduto(p) {\n  const m = Array.isArray(p.media) ? p.media : [];\n  const primeira = m.find((x) => x && (x.url || x.src || typeof x === 'string'));\n  if (!primeira) return '';\n  return typeof primeira === 'string' ? primeira : (primeira.url || primeira.src);\n}\nObject.assign(TELAS, {\n  async gestao() {\n    const lojaSel = sessionStorage.getItem('gl_loja') || 'motos03';\n    if (lojaSel !== 'motos03') return renderGestaoOutraLoja(lojaSel);\n    const resumo = await ObjetoGestaoLojas.resumo();\n    const [produtosR, categoriasR] = await Promise.all([\n      ObjetoGestaoLojas.tabela('product_items'),\n      ObjetoGestaoLojas.tabela('product_categories')]);\n    const produtos = produtosR.registros;\n    const categorias = categoriasR.registros;\n    const nomeCat = (id) => {\n      const c = categorias.find((x) => String(x.id) === String(id));\n      return c ? c.name + ' (' + (c.store_code || '') + ')' : '—';\n    };\n    tela().innerHTML = cabecalho('Gestão das Lojas',\n      'Controle total absorvido do Motos03: produtos, categorias, ' +\n      'variações, SKU, imagens, preços, estoque, pedidos, clientes, ' +\n      'compras, financeiro e canais. Salvar aqui escreve na origem ' +\n      '(banco da loja); a vitrine e-motos.net.br continua vendendo.') +\n      seletorLojaGestao('motos03') +\n      '<p>Espelho no Dinka02: <strong>' + resumo.total_tabelas + '/' +\n      resumo.tabelas_esperadas + ' tabelas, ' + resumo.total_registros +\n      ' registros</strong>. <button id=\"gl-sincronizar\">Sincronizar tudo da origem</button> ' +\n      '<span id=\"gl-sinc-estado\"></span></p>' +\n      '<h3>Produtos (' + produtos.length + ')</h3>' +\n      '<p><span class=\"estado e-erro\">' +\n      produtos.filter((p) => p.stock != null && Number(p.stock) <= 0).length +\n      ' sem estoque</span> <span class=\"estado e-espera\">' +\n      produtos.filter((p) => p.stock != null && Number(p.stock) > 0 &&\n        Number(p.stock) <= 5).length + ' estoque baixo</span> ' +\n      produtos.filter((p) => !p.price).length + ' sem preço · ' +\n      'busca, filtro, ordenação, seleção em massa, duplicar e CSV ' +\n      'escrevem na origem.</p>' +\n      '<div style=\"display:flex;gap:8px;flex-wrap:wrap\">' +\n      '<input id=\"gl-busca\" placeholder=\"Buscar produto...\" style=\"flex:2;min-width:180px\"> ' +\n      '<select id=\"gl-filtro-categoria\"><option value=\"\">Todas as categorias</option>' +\n      categorias.map((c) => '<option value=\"' + c.id + '\">' +\n        esc(c.name) + ' (' + esc(c.store_code || '') + ')</option>').join('') +\n      '</select>' +\n      '<select id=\"gl-filtro-estado\"><option value=\"\">Qualquer estado</option>' +\n      ['active', 'draft', 'inactive'].map((s) =>\n        '<option>' + s + '</option>').join('') + '</select>' +\n      '<select id=\"gl-filtro-estoque\"><option value=\"\">Qualquer estoque</option>' +\n      '<option value=\"alerta\">Estoque em alerta</option>' +\n      '<option value=\"sem\">Sem estoque</option>' +\n      '<option value=\"baixo\">Estoque baixo</option>' +\n      '<option value=\"com\">Com estoque</option></select>' +\n      '<select id=\"gl-ordenar\"><option value=\"nome\">Ordenar: nome</option>' +\n      '<option value=\"preco-asc\">Preço: menor</option>' +\n      '<option value=\"preco-desc\">Preço: maior</option>' +\n      '<option value=\"estoque-asc\">Estoque: menor</option>' +\n      '<option value=\"estoque-desc\">Estoque: maior</option></select>' +\n      '<button id=\"gl-novo\">Novo produto</button>' +\n      '<button class=\"secundario\" id=\"gl-exportar\">Exportar CSV</button>' +\n      '<label class=\"secundario\" style=\"display:inline-block;padding:8px 12px;border:1px solid var(--linha);border-radius:8px;cursor:pointer\">' +\n      'Importar CSV<input type=\"file\" id=\"gl-importar\" accept=\".csv,text/csv\" hidden></label></div>' +\n      '<div class=\"trava\"><strong>Edição em massa na origem</strong> ' +\n      'nos selecionados (<span id=\"gl-selecionados\">0</span>): ' +\n      '<select id=\"gl-massa-acao\">' +\n      '<option value=\"preco_percentual\">Preço: ajustar %</option>' +\n      '<option value=\"preco_fixo\">Preço: valor fixo</option>' +\n      '<option value=\"estoque_fixo\">Estoque: valor fixo</option>' +\n      '<option value=\"estoque_somar\">Estoque: somar</option>' +\n      '<option value=\"ativar\">Ativar</option>' +\n      '<option value=\"desativar\">Desativar (inactive)</option></select> ' +\n      '<input id=\"gl-massa-valor\" placeholder=\"valor\" style=\"width:120px;display:inline-block\"> ' +\n      '<button class=\"acao\" id=\"gl-massa-aplicar\">Aplicar na origem</button> ' +\n      '<span id=\"gl-massa-estado\"></span></div>' +\n      '<div id=\"gl-lista\"></div>' +\n      '<div id=\"gl-detalhe\"></div>' +\n      '<h3>Categorias (' + categorias.length + ')</h3>' +\n      tabela([['Nome', (c) => '<strong>' + esc(c.name) + '</strong>'],\n        ['Departamento', (c) => esc(c.store_code || '')],\n        ['Ordem', (c) => c.sort_order == null ? '—' : c.sort_order],\n        ['', (c) => '<button data-gl-cat-editar=\"' + c.id + '\">Editar</button> ' +\n          '<button data-gl-cat-excluir=\"' + c.id + '\" data-loja=\"' +\n          esc(c.store_code || 'moto') + '\">Excluir</button>']], categorias) +\n      '<form class=\"grade\" id=\"gl-cat-form\"><input type=\"hidden\" name=\"id\">' +\n      '<label>Nome da categoria <input name=\"name\" required></label>' +\n      '<label>Departamento <input name=\"store_code\" value=\"moto\"></label>' +\n      '<label>Ordem <input name=\"sort_order\" type=\"number\" value=\"0\"></label>' +\n      '<button>Salvar categoria</button></form>' +\n      '<h3>Todas as tabelas da loja</h3>' +\n      '<p>Pedidos, clientes, compras, financeiro, canais e o resto: ' +\n      'escolha a tabela, veja os registros e ajuste o registro ' +\n      'selecionado (grava na origem).</p>' +\n      '<p><select id=\"gl-tabela\">' + resumo.tabelas.map((t) =>\n        '<option value=\"' + esc(t.tabela) + '\">' + esc(t.tabela) +\n        ' (' + t.registros + ')</option>').join('') + '</select> ' +\n      '<input id=\"gl-tabela-busca\" placeholder=\"Buscar...\"> ' +\n      '<button id=\"gl-tabela-ver\">Ver registros</button></p>' +\n      '<div id=\"gl-tabela-lista\"></div><div id=\"gl-registro\"></div>';\n\n    ligarSeletorLojaGestao();\n    document.getElementById('gl-sincronizar').onclick = async () => {\n      const estado = document.getElementById('gl-sinc-estado');\n      try {\n        for (let parte = 1; parte <= resumo.partes; parte++) {\n          estado.textContent = 'sincronizando parte ' + parte + '/' +\n            resumo.partes + '...';\n          await ObjetoGestaoLojas.sincronizarParte(parte);\n        }\n        Mensagem.ok('Sincronização completa da origem para o Dinka02.');\n        TELAS.gestao();\n      } catch (e) { Mensagem.erro(e.message); }\n    };\n    let filtradosGl = produtos.slice();\n    const desenharListaGl = () => {\n      const busca = document.getElementById('gl-busca').value.toLowerCase();\n      const fCat = document.getElementById('gl-filtro-categoria').value;\n      const fEstado = document.getElementById('gl-filtro-estado').value;\n      const fEstoque = document.getElementById('gl-filtro-estoque').value;\n      const ordenar = document.getElementById('gl-ordenar').value;\n      filtradosGl = produtos.filter((p) =>\n        (!busca || [p.name, p.reference, p.store_code]\n          .some((x) => String(x || '').toLowerCase().includes(busca))) &&\n        (!fCat || String(p.category_id) === fCat) &&\n        (!fEstado || p.status === fEstado) &&\n        (!fEstoque || (fEstoque === 'alerta'\n          ? p.stock != null && Number(p.stock) <= 5\n          : fEstoque === 'sem' ? p.stock != null && Number(p.stock) <= 0\n          : fEstoque === 'baixo'\n            ? p.stock != null && Number(p.stock) > 0 && Number(p.stock) <= 5\n            : p.stock != null && Number(p.stock) > 5)));\n      const preco = (p) => Number(p.discount_enabled && p.discount_price\n        ? p.discount_price : p.price) || 0;\n      filtradosGl.sort((a, b) =>\n        ordenar === 'preco-asc' ? preco(a) - preco(b)\n        : ordenar === 'preco-desc' ? preco(b) - preco(a)\n        : ordenar === 'estoque-asc'\n          ? (a.stock ?? 1e18) - (b.stock ?? 1e18)\n        : ordenar === 'estoque-desc'\n          ? (b.stock ?? -1) - (a.stock ?? -1)\n        : String(a.name).localeCompare(String(b.name), 'pt-BR'));\n      document.getElementById('gl-lista').innerHTML =\n        '<p>' + filtradosGl.length + ' produto(s) filtrado(s)</p>' +\n        tabela([['<input type=\"checkbox\" id=\"gl-todos\">', (p) =>\n            '<input type=\"checkbox\" class=\"gl-sel\" value=\"' + p.id + '\">'],\n          ['Foto', (p) => imagemProduto(p)\n            ? '<img src=\"' + esc(imagemProduto(p)) + '\" alt=\"\" style=\"width:48px;height:48px;object-fit:cover;border-radius:6px\">'\n            : '—'],\n          ['Nome', (p) => '<strong>' + esc(p.name) + '</strong><br><small>' +\n            esc(p.reference || '') + ' · ' + esc(p.store_code || '') + '</small>'],\n          ['Categoria', (p) => esc(nomeCat(p.category_id))],\n          ['Preço', (p) => moeda(preco(p) || null)],\n          ['Estoque', (p) => seloEstoque(\n            p.stock == null ? null : Number(p.stock))],\n          ['Estado', (p) => seloEstado(p.status)],\n          ['', (p) => '<button data-gl-editar=\"' + p.id +\n            '\">Ver e ajustar</button> <button class=\"secundario\" ' +\n            'data-gl-duplicar=\"' + p.id + '\">Duplicar</button>']],\n          filtradosGl);\n      document.querySelectorAll('[data-gl-editar]').forEach((b) => {\n        b.onclick = () => editarProdutoGestao(Number(b.dataset.glEditar));\n      });\n      document.querySelectorAll('[data-gl-duplicar]').forEach((b) => {\n        b.onclick = async () => {\n          if (!confirm('Duplicar este produto na origem como rascunho?'))\n            return;\n          try {\n            const d = await ObjetoGestaoLojas.produto(b.dataset.glDuplicar);\n            const copia = Object.assign({}, d.produto);\n            delete copia.id; delete copia.created_at;\n            delete copia.updated_at;\n            copia.name = String(copia.name) + ' (cópia)';\n            copia.status = 'draft';\n            if (copia.reference) copia.reference += '-copia';\n            await ObjetoGestaoLojas.salvarProduto({\n              store_code: copia.store_code || 'moto', product: copia,\n              variants: [], skus: [] });\n            Mensagem.ok('Cópia criada como rascunho na origem ' +\n              '(sem variações/SKU: ajuste antes de ativar).');\n            TELAS.gestao();\n          } catch (e) { Mensagem.erro(e.message); }\n        };\n      });\n      const contar = () => {\n        document.getElementById('gl-selecionados').textContent =\n          document.querySelectorAll('.gl-sel:checked').length;\n      };\n      document.querySelectorAll('.gl-sel').forEach((c) => {\n        c.onchange = contar;\n      });\n      const todosGl = document.getElementById('gl-todos');\n      if (todosGl) todosGl.onchange = () => {\n        document.querySelectorAll('.gl-sel').forEach((c) => {\n          c.checked = todosGl.checked;\n        });\n        contar();\n      };\n      contar();\n    };\n    desenharListaGl();\n    for (const id of ['gl-busca', 'gl-filtro-categoria',\n      'gl-filtro-estado', 'gl-filtro-estoque', 'gl-ordenar'])\n      document.getElementById(id).oninput = desenharListaGl;\n    document.getElementById('gl-novo').onclick = () =>\n      editarProdutoGestao(null);\n    document.getElementById('gl-exportar').onclick = () => {\n      baixar('produtos-motos03.csv', csvProdutosDia(filtradosGl.map((p) => ({\n        id: p.id, nome: p.name, categoria: nomeCat(p.category_id),\n        preco: p.price, fonte: 'motos03', estoque: p.stock,\n        ativo: p.status === 'active', condicao: p.store_code || '' }))),\n        'text/csv;charset=utf-8');\n      Mensagem.ok(filtradosGl.length + ' produto(s) exportado(s).');\n    };\n    const aplicarNaOrigem = async (id, transformar) => {\n      const d = await ObjetoGestaoLojas.produto(id);\n      const produto = transformar(Object.assign({}, d.produto));\n      await ObjetoGestaoLojas.salvarProduto({ id: Number(id),\n        store_code: produto.store_code || 'moto', product: produto,\n        variants: d.variantes || [], skus: d.skus || [],\n        custom_values: d.valores_personalizados || [] });\n    };\n    document.getElementById('gl-massa-aplicar').onclick = async () => {\n      const ids = [...document.querySelectorAll('.gl-sel:checked')]\n        .map((c) => c.value);\n      if (!ids.length) {\n        Mensagem.erro('Selecione ao menos um produto.');\n        return;\n      }\n      if (ids.length > 100) {\n        Mensagem.erro('Máximo de 100 produtos por vez na origem.');\n        return;\n      }\n      const acao = document.getElementById('gl-massa-acao').value;\n      const valor = Number(String(\n        document.getElementById('gl-massa-valor').value)\n        .replace(',', '.'));\n      if (!['ativar', 'desativar'].includes(acao) &&\n          !Number.isFinite(valor)) {\n        Mensagem.erro('Informe o valor da edição em massa.');\n        return;\n      }\n      if (!confirm('Aplicar \"' + acao + '\" em ' + ids.length +\n          ' produto(s) NA ORIGEM (vitrine muda)?')) return;\n      const estadoGl = document.getElementById('gl-massa-estado');\n      let feitos = 0; const erros = [];\n      for (const id of ids) {\n        estadoGl.textContent = 'aplicando ' + (feitos + 1) + '/' +\n          ids.length + '...';\n        try {\n          await aplicarNaOrigem(id, (p) => {\n            if (acao === 'preco_percentual')\n              p.price = Math.round(Number(p.price || 0) *\n                (1 + valor / 100) * 100) / 100;\n            if (acao === 'preco_fixo') p.price = valor;\n            if (acao === 'estoque_fixo') p.stock = Math.trunc(valor);\n            if (acao === 'estoque_somar')\n              p.stock = Math.max(0, Number(p.stock || 0) + Math.trunc(valor));\n            if (acao === 'ativar') p.status = 'active';\n            if (acao === 'desativar') p.status = 'inactive';\n            return p;\n          });\n          feitos++;\n        } catch (e) { erros.push(id + ': ' + e.message); }\n      }\n      Mensagem.ok(feitos + ' produto(s) atualizado(s) na origem.' +\n        (erros.length ? ' Erros: ' + erros.join(' | ') : ''));\n      TELAS.gestao();\n    };\n    document.getElementById('gl-importar').onchange = async (e) => {\n      const arquivo = e.target.files[0];\n      if (!arquivo) return;\n      const linhas = (await arquivo.text()).split(/\\r\\n|\\n|\\r/)\n        .filter((l) => l.trim());\n      const sep = linhas[0] && linhas[0].includes(';') ? ';' : ',';\n      const cab = linhas[0].split(sep).map((h) => h.trim().toLowerCase());\n      const registros = linhas.slice(1).map((l) => {\n        const campos = l.split(sep);\n        return Object.fromEntries(cab.map((h, i) =>\n          [h, (campos[i] || '').trim()]));\n      }).filter((r) => r.nome);\n      if (!registros.length || registros.length > 100) {\n        Mensagem.erro('CSV precisa de coluna nome e até 100 linhas.');\n        return;\n      }\n      if (!confirm('Importar ' + registros.length +\n          ' linha(s) NA ORIGEM? Id existente atualiza preço/estoque/' +\n          'nome; sem id cria rascunho.')) return;\n      let feitos = 0; const erros = [];\n      for (const r of registros) {\n        try {\n          const precoCsv = r.preco === '' ? null\n            : Number(r.preco.replace(',', '.'));\n          const estoqueCsv = r.estoque === '' ? null\n            : Math.trunc(Number(r.estoque));\n          if (r.id && produtos.some((p) => String(p.id) === r.id)) {\n            await aplicarNaOrigem(r.id, (p) => {\n              p.name = r.nome;\n              if (precoCsv != null) p.price = precoCsv;\n              if (estoqueCsv != null) p.stock = estoqueCsv;\n              return p;\n            });\n          } else {\n            await ObjetoGestaoLojas.salvarProduto({\n              store_code: 'moto',\n              product: { name: r.nome, price: precoCsv || 0,\n                stock: estoqueCsv, status: 'draft' },\n              variants: [], skus: [] });\n          }\n          feitos++;\n        } catch (err) { erros.push(r.nome + ': ' + err.message); }\n      }\n      Mensagem.ok(feitos + ' linha(s) importada(s) na origem.' +\n        (erros.length ? ' Erros: ' + erros.join(' | ') : ''));\n      TELAS.gestao();\n    };\n    document.querySelectorAll('[data-gl-cat-editar]').forEach((b) => {\n      b.onclick = () => {\n        const c = categorias.find((x) => String(x.id) === b.dataset.glCatEditar);\n        const f = document.getElementById('gl-cat-form');\n        f.id.value = c.id; f.name.value = c.name;\n        f.store_code.value = c.store_code || 'moto';\n        f.sort_order.value = c.sort_order || 0;\n        f.scrollIntoView();\n      };\n    });\n    document.querySelectorAll('[data-gl-cat-excluir]').forEach((b) => {\n      b.onclick = async () => {\n        if (!confirm('Excluir esta categoria na origem? Produtos dela ficam sem categoria.')) return;\n        try {\n          await ObjetoGestaoLojas.excluirCategoria(b.dataset.glCatExcluir, b.dataset.loja);\n          Mensagem.ok('Categoria excluída na origem.'); TELAS.gestao();\n        } catch (e) { Mensagem.erro(e.message); }\n      };\n    });\n    ligarFormulario('gl-cat-form', async (d) => {\n      await ObjetoGestaoLojas.salvarCategoria({\n        id: d.id ? Number(d.id) : undefined, name: d.name,\n        store_code: d.store_code || 'moto',\n        sort_order: Number(d.sort_order) || 0 });\n      Mensagem.ok('Categoria salva na origem.'); TELAS.gestao();\n    });\n    document.getElementById('gl-tabela-ver').onclick = async () => {\n      const nome = document.getElementById('gl-tabela').value;\n      const busca = document.getElementById('gl-tabela-busca').value;\n      try {\n        const r = await ObjetoGestaoLojas.tabela(nome, busca);\n        document.getElementById('gl-tabela-lista').innerHTML =\n          '<p>' + r.total + ' registro(s) em ' + esc(nome) + '</p>' +\n          tabela([['ID', (x) => esc(x.id ?? x.key ?? '—')],\n            ['Resumo', (x) => esc(String(x.name || x.nome || x.title ||\n              x.status || x.estado || x.email || '').slice(0, 80))],\n            ['', (x) => '<button data-gl-registro=\"' +\n              esc(x.id ?? '') + '\">Ver e ajustar</button>']], r.registros);\n        document.querySelectorAll('[data-gl-registro]').forEach((b) => {\n          b.onclick = () => {\n            const reg = r.registros.find(\n              (x) => String(x.id) === b.dataset.glRegistro);\n            document.getElementById('gl-registro').innerHTML =\n              '<h4>Registro ' + esc(reg.id) + ' de ' + esc(nome) + '</h4>' +\n              '<textarea id=\"gl-registro-json\" rows=\"14\" style=\"width:100%\">' +\n              esc(JSON.stringify(reg, null, 2)) + '</textarea>' +\n              '<p><button id=\"gl-registro-salvar\">Salvar na origem</button> ' +\n              '<button id=\"gl-registro-excluir\">Excluir na origem</button></p>';\n            document.getElementById('gl-registro-salvar').onclick = async () => {\n              try {\n                const dados = JSON.parse(\n                  document.getElementById('gl-registro-json').value);\n                await ObjetoGestaoLojas.registro(nome,\n                  { acao: 'update', dados, match: { id: reg.id } });\n                Mensagem.ok('Registro salvo na origem.'); TELAS.gestao();\n              } catch (e) { Mensagem.erro(e.message); }\n            };\n            document.getElementById('gl-registro-excluir').onclick = async () => {\n              if (!confirm('Excluir este registro na origem?')) return;\n              try {\n                await ObjetoGestaoLojas.registro(nome,\n                  { acao: 'delete', match: { id: reg.id } });\n                Mensagem.ok('Registro excluído na origem.'); TELAS.gestao();\n              } catch (e) { Mensagem.erro(e.message); }\n            };\n          };\n        });\n      } catch (e) { Mensagem.erro(e.message); }\n    };\n  },\n});\nasync function editarProdutoGestao(id) {\n  const caixa = document.getElementById('gl-detalhe');\n  let p = { name: '', price: 0, stock: '', status: 'draft',\n    store_code: 'moto', description: '', media: [] };\n  let variantes = []; let skus = [];\n  if (id) {\n    const d = await ObjetoGestaoLojas.produto(id);\n    p = d.produto; variantes = d.variantes || []; skus = d.skus || [];\n  }\n  const imagens = (Array.isArray(p.media) ? p.media : [])\n    .map((m) => typeof m === 'string' ? m : (m.url || m.src || ''))\n    .filter(Boolean).join('\\n');\n  caixa.innerHTML = '<h3>' + (id ? 'Produto ' + id : 'Novo produto') + '</h3>' +\n    (imagemProduto(p) ? '<p><img src=\"' + esc(imagemProduto(p)) +\n      '\" alt=\"\" style=\"max-width:220px;border-radius:8px\"></p>' : '') +\n    '<form class=\"grade\" id=\"gl-produto-form\">' +\n    '<label>Nome <input name=\"name\" required value=\"' + esc(p.name || '') + '\"></label>' +\n    '<label>Referência/SKU <input name=\"reference\" value=\"' + esc(p.reference || '') + '\"></label>' +\n    '<label>Departamento <input name=\"store_code\" value=\"' + esc(p.store_code || 'moto') + '\"></label>' +\n    '<label>ID da categoria <input name=\"category_id\" type=\"number\" value=\"' + esc(p.category_id ?? '') + '\"></label>' +\n    '<label>Preço <input name=\"price\" type=\"number\" step=\"0.01\" value=\"' + esc(p.price ?? 0) + '\"></label>' +\n    '<label>Preço com desconto <input name=\"discount_price\" type=\"number\" step=\"0.01\" value=\"' + esc(p.discount_price ?? '') + '\"></label>' +\n    '<label>Desconto ligado <select name=\"discount_enabled\">' +\n      '<option value=\"\">não</option><option value=\"1\"' +\n      (p.discount_enabled ? ' selected' : '') + '>sim</option></select></label>' +\n    '<label>Estoque <input name=\"stock\" type=\"number\" value=\"' + esc(p.stock ?? '') + '\"></label>' +\n    '<label>Estado <select name=\"status\">' +\n      ['active', 'draft', 'inactive'].map((s) => '<option' +\n        (p.status === s ? ' selected' : '') + '>' + s + '</option>').join('') +\n      '</select></label>' +\n    '<label>Descrição <textarea name=\"description\" rows=\"4\">' +\n      esc(p.description || '') + '</textarea></label>' +\n    '<label>Imagens (uma URL por linha) <textarea name=\"media\" rows=\"3\">' +\n      esc(imagens) + '</textarea></label>' +\n    '<label>Variações (JSON) <textarea name=\"variants\" rows=\"3\">' +\n      esc(JSON.stringify(variantes)) + '</textarea></label>' +\n    '<label>SKUs (JSON) <textarea name=\"skus\" rows=\"3\">' +\n      esc(JSON.stringify(skus)) + '</textarea></label>' +\n    '<button>Salvar produto na origem</button>' +\n    (id ? ' <button type=\"button\" id=\"gl-produto-excluir\">Excluir produto</button>' : '') +\n    '</form>';\n  caixa.scrollIntoView();\n  ligarFormulario('gl-produto-form', async (d) => {\n    const produto = Object.assign({}, p, {\n      name: d.name, reference: d.reference || null,\n      store_code: d.store_code || 'moto',\n      category_id: d.category_id ? Number(d.category_id) : null,\n      price: Number(d.price) || 0,\n      discount_price: d.discount_price ? Number(d.discount_price) : null,\n      discount_enabled: !!d.discount_enabled,\n      stock: d.stock === '' ? null : Number(d.stock),\n      status: d.status, description: d.description,\n      media: d.media.split('\\n').map((u) => u.trim()).filter(Boolean)\n        .map((url) => ({ url })) });\n    await ObjetoGestaoLojas.salvarProduto({\n      id: id || undefined, store_code: produto.store_code, product: produto,\n      variants: JSON.parse(d.variants || '[]'),\n      skus: JSON.parse(d.skus || '[]') });\n    Mensagem.ok('Produto salvo na origem (vitrine atualiza).');\n    TELAS.gestao();\n  });\n  const btnExcluir = document.getElementById('gl-produto-excluir');\n  if (btnExcluir) btnExcluir.onclick = async () => {\n    if (!confirm('Excluir este produto na origem?')) return;\n    try {\n      await ObjetoGestaoLojas.excluirProduto(id);\n      Mensagem.ok('Produto excluído na origem.'); TELAS.gestao();\n    } catch (e) { Mensagem.erro(e.message); }\n  };\n}\n\n// ===== Gestão das outras lojas (Kaiross01, Logzz02, Casa Prática, InvistaTop01):\n// mesmo padrão do Motos03 — salvar aqui escreve na origem (Worker +\n// Neon de cada loja), espelho no Dinka02, vitrines intactas.\nconst ObjetoGestaoOutras = {\n  lojas: () => Transporte.chamar('/api/dinka02/gestao-outras/lojas'),\n  resumo: (loja) => Transporte.chamar(\n    '/api/dinka02/gestao-outras/' + loja + '/resumo'),\n  sincronizar: (loja) => Transporte.chamar(\n    '/api/dinka02/gestao-outras/' + loja + '/sincronizar',\n    { method: 'POST', body: '{}' }),\n  tabela: (loja, nome, busca) => Transporte.chamar(\n    '/api/dinka02/gestao-outras/' + loja + '/tabela/' + nome +\n    '?limite=1000' + (busca ? '&busca=' + encodeURIComponent(busca) : '')),\n  salvarProduto: (loja, d) => Transporte.chamar(\n    '/api/dinka02/gestao-outras/' + loja + '/produto',\n    { method: 'POST', body: JSON.stringify(d) }),\n  excluirProduto: (loja, id) => Transporte.chamar(\n    '/api/dinka02/gestao-outras/' + loja + '/produto/' +\n    encodeURIComponent(id), { method: 'DELETE' }),\n  salvarCategoria: (loja, d) => Transporte.chamar(\n    '/api/dinka02/gestao-outras/' + loja + '/categoria',\n    { method: 'POST', body: JSON.stringify(d) }),\n  excluirCategoria: (loja, id) => Transporte.chamar(\n    '/api/dinka02/gestao-outras/' + loja + '/categoria/' +\n    encodeURIComponent(id), { method: 'DELETE' }),\n  registro: (loja, tabela, corpo) => Transporte.chamar(\n    '/api/dinka02/gestao-outras/' + loja + '/registro/' + tabela,\n    { method: 'POST', body: JSON.stringify(corpo) }),\n};\nconst LOJAS_GESTAO = [['motos03', 'Motos03'], ['kaiross01', 'Kaiross01'],\n  ['logzz02', 'Logzz02 (plataforma interna)'],\n  ['casapratica01', 'Casa Prática'],\n  ['invistatop01', 'InvistaTop01 (imóveis)']];\nfunction seletorLojaGestao(atual) {\n  return '<p><label>Loja <select id=\"gl-loja\">' + LOJAS_GESTAO.map(\n    ([v, rotulo]) => '<option value=\"' + v + '\"' +\n      (v === atual ? ' selected' : '') + '>' + rotulo + '</option>')\n    .join('') + '</select></label></p>';\n}\nfunction ligarSeletorLojaGestao() {\n  const sel = document.getElementById('gl-loja');\n  if (sel) sel.onchange = () => {\n    sessionStorage.setItem('gl_loja', sel.value);\n    TELAS.gestao();\n  };\n}\nconst MODELO_NOVO_GESTAO = {\n  kaiross01: { name: '', category_id: null, subcategory: '',\n    price_cents: 0, old_price_cents: null, stock: 0, origin: 'national',\n    tag: '', active: true, description: '', image_url: '' },\n  logzz02: { nome: '', descricao: '', preco: 0, preco_promocional: null,\n    estoque: 0, categoria: '', imagem_url: '', ativo: true,\n    comissao_percentual: null },\n  casapratica01: { slug: '', nome: '', codigo_produto: '',\n    categoria: '', descricao: '', preco: 0, preco_original: null,\n    frete_gratis: true, pagamento: 'na entrega', checkout_url: '',\n    imagem_url: '', ativo: true, ordem: 0 },\n  invistatop01: { title: '', location: '', type: 'residential',\n    description: '', image_url: '', total_value: 0, token_price: 0,\n    total_tokens: 1, tokens_sold: 0, yield_annual: 0, appreciation: 0,\n    term_months: 12, status: 'active' },\n};\nfunction nomeRegistroGestao(x) {\n  return x.name || x.nome || x.title || x.status || x.estado ||\n    x.email || '';\n}\nfunction precoRegistroGestao(loja, x) {\n  if (loja === 'kaiross01')\n    return x.price_cents == null ? '—' : moeda(x.price_cents / 100);\n  if (loja === 'invistatop01')\n    return x.total_value == null ? '—' : moeda(x.total_value) +\n      ' (token ' + moeda(x.token_price) + ')';\n  return x.preco == null ? '—' : moeda(x.preco);\n}\n// Casa Prática (Admin absorvido v1.7.0; código v1.7.1): o valor do\n// Código Logzz mora na configurar da origem e nunca vem p/ cá —\n// a lista mostra só o estado (AdminCasa.produtos): \"Código\n// cadastrado ✓\" / falta cadastrar. Margem vem de margem_produtos\n// (join por slug curto/slug/nome) ou dos campos do produto.\nfunction estadoCodigoCasa(x) {\n  if (x && x.codigo_configurado === true)\n    return '<span class=\"estado e-ok\">Código cadastrado ✓</span>';\n  if (x && x.codigo_configurado === false)\n    return '<span class=\"estado e-espera\">falta cadastrar</span>';\n  return '<span class=\"estado e-espera\">estado do código ' +\n    'indisponível (sincronize da origem)</span>';\n}\nfunction margemProdutoCasa(x, margens) {\n  const m = (margens || []).find((r) =>\n    (r.produto_id != null && String(r.produto_id) === String(x.id)) ||\n    (r.produto_slug && (r.produto_slug === x.slug ||\n      r.produto_slug === x.codigo_slug)) ||\n    (r.slug && (r.slug === x.slug || r.slug === x.codigo_slug)) ||\n    ((r.produto_nome || r.produto || r.nome) &&\n      (r.produto_nome || r.produto || r.nome) === x.nome)) || x;\n  const valor = m.margem_valor ?? m.comissao_valor ?? m.comissao ??\n    m.margem;\n  let pct = m.margem_percentual ?? m.comissao_percentual ??\n    m.percentual ?? m.margem_porcentagem;\n  if ((pct == null || pct === '') && valor != null && valor !== '' &&\n      Number(m.preco || x.preco) > 0)\n    pct = Number(valor) / Number(m.preco || x.preco) * 100;\n  const custosCasa = ['custo_fornecedor', 'frete', 'taxa',\n    'devolucao', 'anuncio'].reduce(\n    (soma, k) => soma + (Number(m[k]) || 0), 0);\n  if (String(m.tipo_venda || '') === 'proprio' && custosCasa === 0 &&\n      !(Number(valor) > 0))\n    return '<span class=\"estado e-espera\">margem a levantar</span>';\n  const partes = [];\n  if (pct != null && pct !== '') partes.push(fmtPct(pct));\n  if (valor != null && valor !== '') partes.push(moeda(valor));\n  return partes.length ? partes.join(' · ')\n    : '<span class=\"estado e-espera\">sem margem cadastrada</span>';\n}\nasync function renderGestaoOutraLoja(loja) {\n  const [lojasR, resumo] = await Promise.all([\n    ObjetoGestaoOutras.lojas(), ObjetoGestaoOutras.resumo(loja)]);\n  const meta = lojasR.lojas.find((l) => l.loja === loja) || {};\n  const principalR = await ObjetoGestaoOutras.tabela(loja, meta.principal);\n  const produtos = principalR.registros;\n  const categoriasR = meta.categorias\n    ? await ObjetoGestaoOutras.tabela(loja, meta.categorias)\n    : { registros: [] };\n  const ehCasa = loja === 'casapratica01';\n  const margensCasa = ehCasa\n    ? (await ObjetoGestaoOutras.tabela(loja, 'margem_produtos')\n        .catch(() => ({ registros: [] }))).registros : [];\n  tela().innerHTML = cabecalho('Gestão das Lojas — ' + meta.nome,\n    'Controle absorvido da ' + meta.nome + ' (' + meta.versao_origem +\n    '): ' + (ehCasa\n      ? 'Produtos, Configurações, Margem e Pedidos (tabelas ' +\n        'produtos, loja_config, margem_produtos e pedidos_casa), ' +\n        'com estado do código (cadastrado ✓) e margem visíveis. '\n      : String(meta.rotulo_principal || '').toLowerCase() +\n        ', categorias e pedidos. ') +\n    'Salvar aqui escreve na origem (banco da loja); a vitrine ' +\n    'continua vendendo e o Admin antigo segue no ar (não foi ' +\n    'desativado).') +\n    seletorLojaGestao(loja) +\n    (ehCasa && meta.assuntos\n      ? '<p class=\"explica\">Assuntos: ' + meta.assuntos.map((a) =>\n          '<a href=\"#glo-assunto-' + esc(a.chave) + '\">' +\n          esc(a.rotulo) + '</a> (' + esc(a.tabela) + ')')\n          .join(' · ') + '</p>' : '') +\n    (meta.token_configurado ? '' : meta.leitura_publica\n      ? '<p class=\"explica\">Leitura dos produtos do catálogo ' +\n        'público real do site casapratica01 (a reserva verificada ' +\n        'só entra se o site não responder). Salvar na origem ' +\n        'espera o secret ' + esc(meta.secret) + ' gravado na ' +\n        'publicação do Dinka02.</p>'\n      : '<p class=\"explica\">Token Admin desta loja ainda não chegou ' +\n        'ao Dinka02 (secret ' + esc(meta.secret) + '): publicar o ' +\n        'Dinka02 grava por dentro a partir da configurar do Neon ' +\n        'dela. Até lá, sincronizar/salvar mostra essa falta exata.</p>') +\n    '<p>Espelho no Dinka02: <strong>' + resumo.total_tabelas +\n    ' tabelas, ' + resumo.total_registros + ' registros</strong>. ' +\n    '<button id=\"glo-sincronizar\">Sincronizar tudo da origem</button> ' +\n    '<span id=\"glo-sinc-estado\"></span></p>' +\n    '<h3 id=\"glo-assunto-produtos\">' + esc(meta.rotulo_principal) +\n    ' (' + produtos.length + ')</h3>' +\n    '<p>Busca, filtro de estoque, ordenação, seleção em massa, ' +\n    'duplicar e exportar CSV — escrevendo na origem. Importar CSV ' +\n    'fica na tela Produtos (catálogo) e na Gestão Motos03.</p>' +\n    '<div style=\"display:flex;gap:8px;flex-wrap:wrap\">' +\n    '<input id=\"glo-busca\" placeholder=\"Buscar...\" style=\"flex:2;min-width:180px\"> ' +\n    '<select id=\"glo-filtro-estoque\"><option value=\"\">Qualquer estoque</option>' +\n    '<option value=\"alerta\">Estoque em alerta</option>' +\n    '<option value=\"sem\">Sem estoque</option>' +\n    '<option value=\"baixo\">Estoque baixo</option>' +\n    '<option value=\"com\">Com estoque</option></select>' +\n    '<select id=\"glo-ordenar\"><option value=\"nome\">Ordenar: nome</option>' +\n    '<option value=\"preco-asc\">Preço: menor</option>' +\n    '<option value=\"preco-desc\">Preço: maior</option>' +\n    '<option value=\"estoque-asc\">Estoque: menor</option>' +\n    '<option value=\"estoque-desc\">Estoque: maior</option></select>' +\n    '<button id=\"glo-novo\">Novo</button>' +\n    '<button class=\"secundario\" id=\"glo-exportar\">Exportar CSV</button></div>' +\n    '<div class=\"trava\"><strong>Edição em massa na origem</strong> ' +\n    'nos selecionados (<span id=\"glo-selecionados\">0</span>): ' +\n    '<select id=\"glo-massa-acao\">' +\n    '<option value=\"preco_percentual\">Preço: ajustar %</option>' +\n    '<option value=\"preco_fixo\">Preço: valor fixo</option>' +\n    '<option value=\"estoque_fixo\">Estoque: valor fixo</option>' +\n    '<option value=\"estoque_somar\">Estoque: somar</option>' +\n    '<option value=\"ativar\">Ativar</option>' +\n    '<option value=\"desativar\">Desativar</option></select> ' +\n    '<input id=\"glo-massa-valor\" placeholder=\"valor\" style=\"width:120px;display:inline-block\"> ' +\n    '<button class=\"acao\" id=\"glo-massa-aplicar\">Aplicar na origem</button> ' +\n    '<span id=\"glo-massa-estado\"></span></div>' +\n    '<div id=\"glo-lista\"></div>' +\n    '<div id=\"glo-detalhe\"></div>' +\n    (ehCasa\n      ? '<h3 id=\"glo-assunto-configuracoes\">Configurações ' +\n        '(loja_config)</h3><p class=\"explica\">Configuração da ' +\n        'loja em campos (sem JSON cru): salvar escreve na origem ' +\n        'casapratica01. Chave com cara de segredo não mostra o ' +\n        'valor aqui.</p><div id=\"glo-casa-config\"></div>' +\n        '<h3 id=\"glo-assunto-margem\">Margem (margem_produtos)</h3>' +\n        '<p class=\"explica\">Margem/comissão por produto em campos ' +\n        '(sem JSON cru), comparação interna — nunca vai para a ' +\n        'vitrine. Salvar escreve na origem.</p>' +\n        '<div id=\"glo-casa-margem\"></div>' +\n        '<h3 id=\"glo-assunto-pedidos\">Pedidos (pedidos_casa)</h3>' +\n        '<p class=\"explica\">Pedidos da loja em campos; ajustar o ' +\n        'estado aqui grava na origem.</p>' +\n        '<div id=\"glo-casa-pedidos\"></div>'\n      : '<h3>Categorias</h3>') + (meta.categorias\n      ? tabela([['Nome', (c) => '<strong>' + esc(c.name) + '</strong>'],\n          ['Slug', (c) => esc(c.slug || '')],\n          ['', (c) => '<button data-glo-cat-editar=\"' + esc(c.id) +\n            '\">Editar</button> <button data-glo-cat-excluir=\"' +\n            esc(c.id) + '\">Excluir</button>']],\n          categoriasR.registros) +\n        '<form class=\"grade\" id=\"glo-cat-form\">' +\n        '<input type=\"hidden\" name=\"id\">' +\n        '<label>Nome da categoria <input name=\"name\" required></label>' +\n        '<label>Slug (vazio = automático) <input name=\"slug\"></label>' +\n        '<button>Salvar categoria na origem</button></form>'\n      : ehCasa ? ''\n      : '<p class=\"explica\">' + esc(meta.nota_categorias || '') + '</p>') +\n    '<h3>Todas as tabelas da loja</h3>' +\n    '<p>Pedidos (' + esc(meta.pedidos) + ') e o resto: escolha a ' +\n    'tabela, veja os registros e ajuste o selecionado (grava na ' +\n    'origem; lista somente leitura avisa o motivo).</p>' +\n    '<p><select id=\"glo-tabela\">' + resumo.tabelas.map((t) =>\n      '<option value=\"' + esc(t.tabela) + '\"' +\n      (t.tabela === meta.pedidos ? ' selected' : '') + '>' +\n      esc(t.tabela) + ' (' + t.registros + ')</option>').join('') +\n    '</select> <input id=\"glo-tabela-busca\" placeholder=\"Buscar...\"> ' +\n    '<button id=\"glo-tabela-ver\">Ver registros</button> ' +\n    '<button id=\"glo-registro-novo\">Novo registro</button></p>' +\n    '<div id=\"glo-tabela-lista\"></div><div id=\"glo-registro\"></div>';\n  ligarSeletorLojaGestao();\n  document.getElementById('glo-sincronizar').onclick = async () => {\n    const estado = document.getElementById('glo-sinc-estado');\n    try {\n      estado.textContent = 'sincronizando da origem...';\n      const r = await ObjetoGestaoOutras.sincronizar(loja);\n      const faltas = Object.entries(r.erros || {});\n      if (faltas.length)\n        Mensagem.erro('Sincronização parcial: ' + r.total_registros +\n          ' registros da ' + meta.nome + '. Não sincronizou: ' +\n          faltas.map(([t, e]) => t + ' (' + e + ')').join(' | '));\n      else Mensagem.ok('Sincronização completa: ' +\n        r.total_registros + ' registros da ' + meta.nome + '.');\n      TELAS.gestao();\n    } catch (e) { estado.textContent = ''; Mensagem.erro(e.message); }\n  };\n  const editarCasa = (registro) => {\n    const caixa = document.getElementById('glo-detalhe');\n    const x = Object.assign({}, MODELO_NOVO_GESTAO.casapratica01,\n      registro || {});\n    const campo = (nome, rotulo, valor, tipo, extra) =>\n      '<label>' + rotulo + ' <input name=\"' + nome + '\" type=\"' +\n      (tipo || 'text') + '\" value=\"' + esc(valor ?? '') + '\"' +\n      (extra || '') + '></label>';\n    const simNao = (nome, rotulo, valor) =>\n      '<label>' + rotulo + ' <select name=\"' + nome + '\">' +\n      '<option value=\"sim\"' + (valor ? ' selected' : '') +\n      '>sim</option><option value=\"nao\"' + (!valor ? ' selected' : '') +\n      '>não</option></select></label>';\n    caixa.innerHTML = '<h4>' + (registro && registro.id\n      ? 'Produto ' + esc(registro.id) + ' — ' + esc(x.nome)\n      : 'Novo produto') + ' (Casa Prática)</h4>' +\n      '<form class=\"grade\" id=\"glo-casa-produto-form\">' +\n      campo('nome', 'Nome', x.nome, 'text', ' required') +\n      campo('slug', 'Slug (endereço)', x.slug) +\n      '<p class=\"explica\">Código do produto (Código Logzz): ' +\n      estadoCodigoCasa(x) + ' — o valor fica guardado na origem, ' +\n      'não aparece aqui.</p>' +\n      campo('codigo_produto',\n        'Código Logzz novo (só cole se for trocar; vazio mantém ' +\n        'o atual)', '', 'text',\n        ' autocomplete=\"off\" placeholder=\"Cole o Código Logzz ' +\n        'deste produto\"') +\n      campo('categoria', 'Categoria', x.categoria) +\n      '<label class=\"largo\">Descrição <textarea name=\"descricao\" ' +\n      'rows=\"3\">' + esc(x.descricao || '') + '</textarea></label>' +\n      campo('preco', 'Preço (R$)', x.preco, 'number',\n        ' step=\"0.01\" min=\"0\"') +\n      campo('preco_original', 'Preço original (R$)',\n        x.preco_original, 'number', ' step=\"0.01\" min=\"0\"') +\n      simNao('frete_gratis', 'Frete grátis', x.frete_gratis) +\n      campo('pagamento', 'Pagamento', x.pagamento) +\n      campo('checkout_url', 'Link do checkout', x.checkout_url,\n        'url') +\n      campo('imagem_url', 'Imagem (URL)', x.imagem_url, 'url') +\n      campo('ordem', 'Ordem na vitrine', x.ordem, 'number') +\n      simNao('ativo', 'Ativo (vendendo)', x.ativo !== false) +\n      '<p class=\"explica\">Margem/comissão deste produto: ' +\n      margemProdutoCasa(x, margensCasa) +\n      ' — ajuste no assunto Margem (margem_produtos), logo abaixo.' +\n      '</p><div class=\"largo\"><button>Salvar produto na origem' +\n      '</button>' + (registro && registro.id\n        ? ' <button type=\"button\" id=\"glo-casa-excluir\">Excluir ' +\n          'produto na origem</button>' : '') + '</div></form>';\n    caixa.scrollIntoView();\n    ligarFormulario('glo-casa-produto-form', async (d) => {\n      const numero = (v) => v === '' || v == null ? null\n        : Number(String(v).replace(',', '.'));\n      const salvoCasa = await ObjetoGestaoOutras.salvarProduto(loja, {\n        id: (registro && registro.id) || undefined,\n        dados: { nome: d.nome, slug: d.slug,\n          codigo_produto: d.codigo_produto,\n          categoria: d.categoria, descricao: d.descricao,\n          preco: numero(d.preco),\n          preco_original: numero(d.preco_original),\n          frete_gratis: d.frete_gratis === 'sim',\n          pagamento: d.pagamento, checkout_url: d.checkout_url,\n          imagem_url: d.imagem_url,\n          ordem: Math.trunc(numero(d.ordem) || 0),\n          ativo: d.ativo === 'sim' } });\n      if (salvoCasa.aviso_codigo) Mensagem.erro(salvoCasa.aviso_codigo);\n      else Mensagem.ok('Produto salvo na origem (vitrine atualiza).' +\n        (salvoCasa.codigo_salvo\n          ? ' Código testado e salvo na origem ✓' : ''));\n      TELAS.gestao();\n    });\n    const btnExcluirCasa = document.getElementById('glo-casa-excluir');\n    if (btnExcluirCasa) btnExcluirCasa.onclick = async () => {\n      if (!confirm('Excluir este produto na origem (Casa Prática)?'))\n        return;\n      try {\n        await ObjetoGestaoOutras.excluirProduto(loja, registro.id);\n        Mensagem.ok('Produto excluído na origem.'); TELAS.gestao();\n      } catch (e) { Mensagem.erro(e.message); }\n    };\n  };\n  const editar = (registro) => {\n    if (ehCasa) return editarCasa(registro);\n    const caixa = document.getElementById('glo-detalhe');\n    caixa.innerHTML = '<h4>' + (registro && registro.id\n      ? esc(meta.rotulo_principal) + ' ' + esc(registro.id)\n      : 'Novo registro') + '</h4>' +\n      '<textarea id=\"glo-json\" rows=\"14\" style=\"width:100%\">' +\n      esc(JSON.stringify(registro || MODELO_NOVO_GESTAO[loja] || {},\n        null, 2)) + '</textarea>' +\n      '<p><button id=\"glo-salvar\">Salvar na origem</button>' +\n      (registro && registro.id\n        ? ' <button id=\"glo-excluir\">' +\n          (loja === 'invistatop01' ? 'Desativar na origem'\n            : 'Excluir na origem') + '</button>' : '') + '</p>';\n    caixa.scrollIntoView();\n    document.getElementById('glo-salvar').onclick = async () => {\n      try {\n        const dados = JSON.parse(\n          document.getElementById('glo-json').value);\n        const id = registro && registro.id;\n        delete dados.id;\n        await ObjetoGestaoOutras.salvarProduto(loja,\n          { id: id || undefined, dados });\n        Mensagem.ok('Salvo na origem (vitrine atualiza).');\n        TELAS.gestao();\n      } catch (e) { Mensagem.erro(e.message); }\n    };\n    const btnExcluir = document.getElementById('glo-excluir');\n    if (btnExcluir) btnExcluir.onclick = async () => {\n      if (!confirm('Confirmar na origem (' + meta.nome + ')?')) return;\n      try {\n        await ObjetoGestaoOutras.excluirProduto(loja, registro.id);\n        Mensagem.ok('Feito na origem.'); TELAS.gestao();\n      } catch (e) { Mensagem.erro(e.message); }\n    };\n  };\n  const precoNumGlo = (x) => loja === 'kaiross01'\n    ? (x.price_cents == null ? null : x.price_cents / 100)\n    : loja === 'invistatop01' ? x.total_value : x.preco;\n  const estoqueNumGlo = (x) => loja === 'invistatop01'\n    ? (x.total_tokens == null ? null\n      : Number(x.total_tokens) - Number(x.tokens_sold || 0))\n    : (x.stock ?? x.estoque ?? null);\n  let filtradosGlo = produtos.slice();\n  const desenharListaGlo = () => {\n    const busca = document.getElementById('glo-busca').value.toLowerCase();\n    const fEstoque = document.getElementById('glo-filtro-estoque').value;\n    const ordenar = document.getElementById('glo-ordenar').value;\n    filtradosGlo = produtos.filter((x) => {\n      const est = estoqueNumGlo(x);\n      return (!busca || String(nomeRegistroGestao(x)).toLowerCase()\n          .includes(busca) ||\n          String(x.codigo_slug || '').includes(busca) ||\n          String(x.slug || '').toLowerCase().includes(busca)) &&\n        (!fEstoque || (fEstoque === 'alerta' ? est != null && est <= 5\n          : fEstoque === 'sem' ? est != null && est <= 0\n          : fEstoque === 'baixo' ? est != null && est > 0 && est <= 5\n          : est != null && est > 5));\n    });\n    filtradosGlo.sort((a, b) =>\n      ordenar === 'preco-asc'\n        ? (precoNumGlo(a) ?? 1e18) - (precoNumGlo(b) ?? 1e18)\n      : ordenar === 'preco-desc'\n        ? (precoNumGlo(b) ?? -1) - (precoNumGlo(a) ?? -1)\n      : ordenar === 'estoque-asc'\n        ? (estoqueNumGlo(a) ?? 1e18) - (estoqueNumGlo(b) ?? 1e18)\n      : ordenar === 'estoque-desc'\n        ? (estoqueNumGlo(b) ?? -1) - (estoqueNumGlo(a) ?? -1)\n      : String(nomeRegistroGestao(a))\n          .localeCompare(String(nomeRegistroGestao(b)), 'pt-BR'));\n    document.getElementById('glo-lista').innerHTML =\n      '<p>' + filtradosGlo.length + ' registro(s) filtrado(s) · ' +\n      '<span class=\"estado e-erro\">' + produtos.filter((x) => {\n        const e = estoqueNumGlo(x); return e != null && e <= 0;\n      }).length + ' sem estoque</span> <span class=\"estado e-espera\">' +\n      produtos.filter((x) => {\n        const e = estoqueNumGlo(x); return e != null && e > 0 && e <= 5;\n      }).length + ' estoque baixo</span></p>' +\n      tabela([['<input type=\"checkbox\" id=\"glo-todos\">', (x) =>\n          '<input type=\"checkbox\" class=\"glo-sel\" value=\"' +\n          esc(x.id) + '\">'],\n        ['Nome', (x) => '<strong>' + esc(nomeRegistroGestao(x)) +\n          '</strong><br><small>' + esc(x.categoria || x.category ||\n          x.type || x.subcategory || '') + '</small>'],\n        ...(ehCasa ? [\n          ['Código do produto', (x) => estadoCodigoCasa(x)],\n          ['Margem', (x) => margemProdutoCasa(x, margensCasa)],\n        ] : []),\n        ['Preço', (x) => precoRegistroGestao(loja, x)],\n        ['Estoque/tokens', (x) => seloEstoque(\n          estoqueNumGlo(x) == null ? null : Number(estoqueNumGlo(x)))],\n        ['Estado', (x) => seloEstado(x.status ||\n          (x.active === false || x.ativo === false\n            ? 'inactive' : 'active'))],\n        ['', (x) => '<button data-glo-editar=\"' + esc(x.id) +\n          '\">Ver e ajustar</button> <button class=\"secundario\" ' +\n          'data-glo-duplicar=\"' + esc(x.id) + '\">Duplicar</button>']],\n        filtradosGlo);\n    document.querySelectorAll('[data-glo-editar]').forEach((b) => {\n      b.onclick = () => editar(produtos.find(\n        (x) => String(x.id) === b.dataset.gloEditar));\n    });\n    document.querySelectorAll('[data-glo-duplicar]').forEach((b) => {\n      b.onclick = async () => {\n        const original = produtos.find(\n          (x) => String(x.id) === b.dataset.gloDuplicar);\n        if (!original || !confirm('Duplicar na origem como inativo?'))\n          return;\n        try {\n          const copia = Object.assign({}, original);\n          delete copia.id; delete copia.created_at;\n          delete copia.updated_at; delete copia.criado_em;\n          delete copia.atualizado_em;\n          if (loja === 'logzz02') {\n            copia.nome = String(copia.nome) + ' (cópia)';\n            copia.ativo = false;\n          } else if (loja === 'casapratica01') {\n            copia.nome = String(copia.nome) + ' (cópia)';\n            copia.slug = String(copia.slug || '') + '-copia';\n            copia.codigo_produto = ''; copia.codigo_logzz = '';\n            copia.codigo_configurado = false;\n            copia.ativo = false;\n          } else if (loja === 'invistatop01') {\n            copia.title = String(copia.title) + ' (cópia)';\n            copia.status = 'inactive'; copia.tokens_sold = 0;\n          } else {\n            copia.name = String(copia.name) + ' (cópia)';\n            copia.active = false;\n          }\n          await ObjetoGestaoOutras.salvarProduto(loja, { dados: copia });\n          Mensagem.ok('Cópia criada inativa na origem.');\n          TELAS.gestao();\n        } catch (e) { Mensagem.erro(e.message); }\n      };\n    });\n    const contar = () => {\n      document.getElementById('glo-selecionados').textContent =\n        document.querySelectorAll('.glo-sel:checked').length;\n    };\n    document.querySelectorAll('.glo-sel').forEach((c) => {\n      c.onchange = contar;\n    });\n    const todosGlo = document.getElementById('glo-todos');\n    if (todosGlo) todosGlo.onchange = () => {\n      document.querySelectorAll('.glo-sel').forEach((c) => {\n        c.checked = todosGlo.checked;\n      });\n      contar();\n    };\n    contar();\n  };\n  desenharListaGlo();\n  for (const id of ['glo-busca', 'glo-filtro-estoque', 'glo-ordenar'])\n    document.getElementById(id).oninput = desenharListaGlo;\n  document.getElementById('glo-novo').onclick = () => editar(null);\n  document.getElementById('glo-exportar').onclick = () => {\n    baixar('produtos-' + loja + '.csv',\n      csvProdutosDia(filtradosGlo.map((x) => ({\n        id: x.id, nome: nomeRegistroGestao(x),\n        categoria: x.categoria || x.type || x.subcategory || '',\n        preco: precoNumGlo(x), fonte: loja,\n        estoque: estoqueNumGlo(x),\n        ativo: !(x.active === false || x.ativo === false ||\n          x.status === 'inactive') }))),\n      'text/csv;charset=utf-8');\n    Mensagem.ok(filtradosGlo.length + ' registro(s) exportado(s).');\n  };\n  document.getElementById('glo-massa-aplicar').onclick = async () => {\n    const ids = [...document.querySelectorAll('.glo-sel:checked')]\n      .map((c) => c.value);\n    if (!ids.length) {\n      Mensagem.erro('Selecione ao menos um registro.');\n      return;\n    }\n    if (ids.length > 100) {\n      Mensagem.erro('Máximo de 100 por vez na origem.');\n      return;\n    }\n    const acao = document.getElementById('glo-massa-acao').value;\n    const valor = Number(String(\n      document.getElementById('glo-massa-valor').value)\n      .replace(',', '.'));\n    if (loja === 'invistatop01' && acao.startsWith('estoque')) {\n      Mensagem.erro('Imóvel não tem estoque editável em massa: ' +\n        'tokens vendidos nascem da compra. Use preço ou ativar/desativar.');\n      return;\n    }\n    if (loja === 'casapratica01' && acao.startsWith('estoque')) {\n      Mensagem.erro('Casa Prática não tem estoque na origem ' +\n        '(paga na entrega, sem estoque próprio). Use preço ou ' +\n        'ativar/desativar.');\n      return;\n    }\n    if (!['ativar', 'desativar'].includes(acao) &&\n        !Number.isFinite(valor)) {\n      Mensagem.erro('Informe o valor da edição em massa.');\n      return;\n    }\n    if (!confirm('Aplicar \"' + acao + '\" em ' + ids.length +\n        ' registro(s) NA ORIGEM (' + meta.nome + ')?')) return;\n    const estadoGlo = document.getElementById('glo-massa-estado');\n    let feitos = 0; const erros = [];\n    for (const id of ids) {\n      estadoGlo.textContent = 'aplicando ' + (feitos + 1) + '/' +\n        ids.length + '...';\n      const original = produtos.find((x) => String(x.id) === id);\n      if (!original) continue;\n      const dados = Object.assign({}, original);\n      delete dados.id;\n      try {\n        if (acao === 'preco_percentual' || acao === 'preco_fixo') {\n          const novo = acao === 'preco_fixo' ? valor\n            : Math.round(Number(precoNumGlo(original) || 0) *\n                (1 + valor / 100) * 100) / 100;\n          if (loja === 'kaiross01')\n            dados.price_cents = Math.round(novo * 100);\n          else if (loja === 'invistatop01') dados.total_value = novo;\n          else dados.preco = novo;\n        }\n        if (acao === 'estoque_fixo' || acao === 'estoque_somar') {\n          const campo = loja === 'logzz02' ? 'estoque' : 'stock';\n          dados[campo] = acao === 'estoque_fixo' ? Math.trunc(valor)\n            : Math.max(0, Number(original[campo] || 0) + Math.trunc(valor));\n        }\n        if (acao === 'ativar' || acao === 'desativar') {\n          const ligar = acao === 'ativar';\n          if (loja === 'logzz02' || loja === 'casapratica01')\n            dados.ativo = ligar;\n          else if (loja === 'invistatop01')\n            dados.status = ligar ? 'active' : 'inactive';\n          else dados.active = ligar;\n        }\n        await ObjetoGestaoOutras.salvarProduto(loja, { id, dados });\n        feitos++;\n      } catch (e) { erros.push(id + ': ' + e.message); }\n    }\n    Mensagem.ok(feitos + ' registro(s) atualizado(s) na origem.' +\n      (erros.length ? ' Erros: ' + erros.join(' | ') : ''));\n    TELAS.gestao();\n  };\n  if (meta.categorias) {\n    document.querySelectorAll('[data-glo-cat-editar]').forEach((b) => {\n      b.onclick = () => {\n        const c = categoriasR.registros.find(\n          (x) => String(x.id) === b.dataset.gloCatEditar);\n        const f = document.getElementById('glo-cat-form');\n        f.id.value = c.id; f.name.value = c.name;\n        f.slug.value = c.slug || ''; f.scrollIntoView();\n      };\n    });\n    document.querySelectorAll('[data-glo-cat-excluir]').forEach((b) => {\n      b.onclick = async () => {\n        if (!confirm('Excluir esta categoria na origem?')) return;\n        try {\n          await ObjetoGestaoOutras.excluirCategoria(\n            loja, b.dataset.gloCatExcluir);\n          Mensagem.ok('Categoria excluída na origem.'); TELAS.gestao();\n        } catch (e) { Mensagem.erro(e.message); }\n      };\n    });\n    ligarFormulario('glo-cat-form', async (d) => {\n      await ObjetoGestaoOutras.salvarCategoria(loja, {\n        id: d.id || undefined, name: d.name,\n        slug: d.slug || undefined });\n      Mensagem.ok('Categoria salva na origem.'); TELAS.gestao();\n    });\n  }\n  const abrirRegistro = (nomeTabela, registro) => {\n    const caixa = document.getElementById('glo-registro');\n    caixa.innerHTML = '<h4>Registro ' +\n      esc((registro && registro.id) ?? 'novo') + ' de ' +\n      esc(nomeTabela) + '</h4>' +\n      '<textarea id=\"glo-registro-json\" rows=\"14\" style=\"width:100%\">' +\n      esc(JSON.stringify(registro || {}, null, 2)) + '</textarea>' +\n      '<p><button id=\"glo-registro-salvar\">Salvar na origem</button>' +\n      (registro && registro.id\n        ? ' <button id=\"glo-registro-excluir\">Excluir na origem</button>'\n        : '') + '</p>';\n    document.getElementById('glo-registro-salvar').onclick = async () => {\n      try {\n        const dados = JSON.parse(\n          document.getElementById('glo-registro-json').value);\n        await ObjetoGestaoOutras.registro(loja, nomeTabela, registro\n          ? { acao: 'update', dados, match: { id: registro.id } }\n          : { acao: 'insert', dados });\n        Mensagem.ok('Registro salvo na origem.'); TELAS.gestao();\n      } catch (e) { Mensagem.erro(e.message); }\n    };\n    const btn = document.getElementById('glo-registro-excluir');\n    if (btn) btn.onclick = async () => {\n      if (!confirm('Excluir este registro na origem?')) return;\n      try {\n        await ObjetoGestaoOutras.registro(loja, nomeTabela,\n          { acao: 'delete', match: { id: registro.id } });\n        Mensagem.ok('Registro excluído na origem.'); TELAS.gestao();\n      } catch (e) { Mensagem.erro(e.message); }\n    };\n  };\n  document.getElementById('glo-tabela-ver').onclick = async () => {\n    const nomeTabela = document.getElementById('glo-tabela').value;\n    const busca = document.getElementById('glo-tabela-busca').value;\n    try {\n      const r = await ObjetoGestaoOutras.tabela(loja, nomeTabela, busca);\n      document.getElementById('glo-tabela-lista').innerHTML =\n        '<p>' + r.total + ' registro(s) em ' + esc(nomeTabela) + '</p>' +\n        tabela([['ID', (x) => esc(x.id ?? x.key ?? '—')],\n          ['Resumo', (x) => esc(String(nomeRegistroGestao(x))\n            .slice(0, 80))],\n          ['', (x) => '<button data-glo-registro=\"' + esc(x.id ?? '') +\n            '\">Ver e ajustar</button>']], r.registros);\n      document.querySelectorAll('[data-glo-registro]').forEach((b) => {\n        b.onclick = () => abrirRegistro(nomeTabela, r.registros.find(\n          (x) => String(x.id) === b.dataset.gloRegistro));\n      });\n    } catch (e) { Mensagem.erro(e.message); }\n  };\n  document.getElementById('glo-registro-novo').onclick = () =>\n    abrirRegistro(document.getElementById('glo-tabela').value, null);\n  if (ehCasa) {\n    // Assuntos Configurações/Margem/Pedidos: CRUD genérico em\n    // campos (montarCrud) escrevendo na origem casapratica01\n    // pelas rotas genéricas existentes da gestão.\n    const adaptadorCasa = {\n      tabela: (nome) => ObjetoGestaoOutras.tabela(loja, nome),\n      registro: (nome, corpo) =>\n        ObjetoGestaoOutras.registro(loja, nome, corpo),\n    };\n    const baseCasa = { adaptador: adaptadorCasa,\n      origemNome: 'Casa Prática (casapratica01)',\n      camposDinamicos: true, colunasDinamicas: true,\n      somentePreenchidos: true };\n    montarCrud(Object.assign({}, baseCasa, {\n      tabela: 'loja_config', titulo: 'Configurações da loja',\n      rotuloNovo: 'Nova configuração',\n      campos: [['nome', 'Nome da loja', 'texto'],\n        ['site', 'Site', 'url'], ['email', 'E-mail', 'email'],\n        ['telefone', 'Telefone/WhatsApp', 'texto'],\n        ['endereco', 'Endereço', 'texto'],\n        ['cidade', 'Cidade', 'texto'], ['estado', 'Estado', 'texto'],\n        ['cep', 'CEP', 'texto'],\n        ['observacoes', 'Observações', 'textarea']],\n      novo: { nome: '' },\n      colunas: [['Nome', (x) => esc(x.nome || x.chave || '')],\n        ['Site', (x) => esc(x.site || '')],\n        ['E-mail', (x) => esc(x.email || '')],\n        ['Cidade/UF', (x) => esc([x.cidade, x.estado]\n          .filter(Boolean).join('/'))]],\n    }), 'glo-casa-config');\n    montarCrud(Object.assign({}, baseCasa, {\n      tabela: 'margem_produtos', titulo: 'Margem dos produtos',\n      rotuloNovo: 'Nova margem',\n      campos: [['slug', 'Slug do produto', 'texto'],\n        ['produto', 'Produto', 'texto'],\n        ['preco', 'Preço (R$)', 'moeda'],\n        ['comissao', 'Comissão (R$)', 'moeda'],\n        ['custo_fornecedor', 'Custo do fornecedor (R$)', 'moeda'],\n        ['frete', 'Frete (R$)', 'moeda'],\n        ['taxa', 'Taxa (R$)', 'moeda'],\n        ['devolucao', 'Devolução (R$)', 'moeda'],\n        ['anuncio', 'Anúncio (R$)', 'moeda'],\n        ['tipo_venda', 'Tipo de venda', 'texto'],\n        ['decisao', 'Decisão', 'texto'],\n        ['observacao', 'Observação', 'texto']],\n      novo: { slug: '', produto: '' },\n      colunas: [['Produto', (x) => esc(x.produto || x.produto_nome ||\n          x.nome || x.slug || '')],\n        ['Slug', (x) => esc(x.slug || '')],\n        ['Comissão', (x) => x.comissao == null ? '—'\n          : moeda(x.comissao)],\n        ['Custo fornecedor', (x) => x.custo_fornecedor == null\n          ? '—' : moeda(x.custo_fornecedor)],\n        ['Margem', (x) => margemProdutoCasa(x, [x])]],\n    }), 'glo-casa-margem');\n    montarCrud(Object.assign({}, baseCasa, {\n      tabela: 'pedidos_casa', titulo: 'Pedidos',\n      rotuloNovo: 'Novo pedido',\n      campos: [['produto_nome', 'Produto', 'texto'],\n        ['cliente_nome', 'Cliente', 'texto'],\n        ['telefone', 'Telefone/WhatsApp', 'texto'],\n        ['valor', 'Valor (R$)', 'moeda'],\n        ['estado', 'Estado', 'texto'],\n        ['observacao', 'Observação', 'textarea']],\n      novo: { estado: 'novo' },\n      colunas: [['Pedido', (x) => esc(x.id ?? '')],\n        ['Produto', (x) => esc(x.produto_nome || x.produto || '')],\n        ['Cliente', (x) => esc(x.cliente_nome || x.nome || '')],\n        ['Valor', (x) => x.valor == null ? '—' : moeda(x.valor)],\n        ['Estado', (x) => seloEstado(x.estado || x.status || '')]],\n    }), 'glo-casa-pedidos');\n  }\n}\n\n\n// ===== Telas próprias do Motos03 (absorção do Admin antigo):\n// impostos, custos/margem, cupons/promoções, blog/vídeos, SEO,\n// indicações, concorrentes, prospecção, lembretes e tarefas CRM.\n// Lista vem do espelho (gestao-lojas/tabela); salvar/excluir escreve\n// NA ORIGEM (gestao-lojas/registro). Resumos vêm de /telas/* (se a\n// rota falhar, a tela mostra a falta e o CRUD do espelho segue).\n// blog_posts/videos/coupons/promotions não têm exclusão na origem\n// (422): a mensagem aparece fixa/copiável e a tela oferece desativar.\nconst ObjetoTelas = {\n  tabela: (nome, busca) => Transporte.chamar(\n    '/api/dinka02/gestao-lojas/tabela/' + nome + '?limite=1000' +\n    (busca ? '&busca=' + encodeURIComponent(busca) : '')),\n  registro: (tabela, corpo) => Transporte.chamar(\n    '/api/dinka02/gestao-lojas/registro/' + tabela,\n    { method: 'POST', body: JSON.stringify(corpo) }),\n  graficos: () => Transporte.chamar('/api/dinka02/telas/graficos?dias=30'),\n  custos: () => Transporte.chamar('/api/dinka02/telas/custos'),\n  impostos: () => Transporte.chamar('/api/dinka02/telas/impostos'),\n  lembretes: () => Transporte.chamar('/api/dinka02/telas/lembretes'),\n  prospeccao: () => Transporte.chamar('/api/dinka02/telas/prospeccao'),\n};\nconst ROTULOS_CAMPOS = {\n  name: 'Nome', nome: 'Nome', title: 'Título', titulo: 'Título',\n  email: 'E-mail', phone: 'Telefone/WhatsApp', telefone: 'Telefone',\n  website_url: 'Site (URL)', url: 'Link (URL)', notes: 'Observações',\n  observacao: 'Observação', description: 'Descrição',\n  price: 'Preço', preco: 'Preço', custo: 'Custo', valor: 'Valor',\n  status: 'Estado', estado: 'Estado', active: 'Ativo', ativo: 'Ativo',\n  code: 'Código', codigo: 'Código', category: 'Categoria',\n  categoria: 'Categoria', departamento: 'Departamento',\n  store_code: 'Departamento', supplier_id: 'ID do fornecedor',\n  competitor_id: 'ID do concorrente', contact_id: 'ID do contato',\n  product_name: 'Produto', due_date: 'Vencimento', data: 'Data',\n  created_at: 'Criado em', updated_at: 'Atualizado em',\n  rate_percent: 'Alíquota (%)', commission_percent: 'Comissão (%)',\n  discount_type: 'Tipo de desconto', discount_value: 'Valor do desconto',\n  valid_from: 'Válido de', valid_until: 'Válido até',\n  applies_to: 'Aplica-se a', slug: 'Slug (endereço da página)',\n  excerpt: 'Resumo', content: 'Conteúdo', author: 'Autor',\n  cover_image: 'Imagem de capa (URL)', video_url: 'Vídeo (URL)',\n  thumbnail: 'Miniatura (URL)', sort_order: 'Ordem',\n  is_default: 'É o padrão', key: 'Chave', value: 'Valor',\n  estoque: 'Estoque', stock: 'Estoque', total: 'Total',\n  codigo_produto: 'Código do produto (Código Logzz)',\n  codigo_logzz: 'Código do produto (Código Logzz)',\n  produto_slug: 'Slug do produto', produto_id: 'ID do produto',\n  produto_nome: 'Produto', cliente_nome: 'Cliente',\n  margem: 'Margem', margem_percentual: 'Margem (%)',\n  margem_valor: 'Margem (R$)', comissao: 'Comissão (R$)',\n  comissao_percentual: 'Comissão (%)',\n  comissao_valor: 'Comissão (R$)', chave: 'Chave',\n  frete_gratis: 'Frete grátis', pagamento: 'Pagamento',\n  custo_fornecedor: 'Custo do fornecedor (R$)',\n  tipo_venda: 'Tipo de venda', decisao: 'Decisão',\n  devolucao: 'Devolução (R$)', anuncio: 'Anúncio (R$)',\n  taxa: 'Taxa (R$)', frete: 'Frete (R$)', produto: 'Produto',\n  razao_social: 'Razão social', cnpj_cpf: 'CNPJ/CPF',\n  inscricao_estadual: 'Inscrição estadual',\n  inscricao_municipal: 'Inscrição municipal',\n  regime_tributario: 'Regime tributário', nf_emitir: 'Emitir NF',\n  nf_ambiente: 'Ambiente NF', nf_serie: 'Série NF',\n  observacoes: 'Observações', cidade: 'Cidade', cep: 'CEP',\n  checkout_url: 'Link do checkout', ordem: 'Ordem',\n  pedidos: 'Pedidos', produtos: 'Produtos', fornecedor: 'Fornecedor',\n};\nfunction rotuloCampo(chave) {\n  return ROTULOS_CAMPOS[chave] ||\n    String(chave).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());\n}\nfunction fmtData(v) {\n  if (v == null || v === '') return '—';\n  return esc(String(v).slice(0, 19).replace('T', ' '));\n}\nfunction fmtPct(v) {\n  if (v == null || v === '' || !Number.isFinite(Number(v))) return '—';\n  return Number(v).toFixed(2).replace('.', ',') + '%';\n}\nfunction fmtSimNao(v) {\n  if (v == null || v === '') return '—';\n  return (v === true || v === 1 || v === '1' || v === 'true' ||\n    v === 'sim') ? 'sim' : 'não';\n}\nfunction valorGenerico(chave, v) {\n  if (v == null || v === '') return '—';\n  if (typeof v === 'boolean') return v ? 'sim' : 'não';\n  if (typeof v === 'object')\n    return esc(JSON.stringify(v).slice(0, 90));\n  const k = String(chave).toLowerCase();\n  if (/(^|_)(url|link|site|imagem|image|thumbnail)/.test(k) &&\n      /^https?:\\/\\//.test(String(v)))\n    return '<a href=\"' + esc(v) + '\" target=\"_blank\" rel=\"noopener\">' +\n      esc(String(v).slice(0, 60)) + '</a>';\n  if (/(percent|aliquota|rate)/.test(k) && Number.isFinite(Number(v)))\n    return fmtPct(v);\n  if (/(preco|price|valor|custo|total|comissao|receita|margem_valor)/.test(k) &&\n      Number.isFinite(Number(v))) return moeda(v);\n  if (/(data|_at$|date|vencimento|valid)/.test(k)) return fmtData(v);\n  return esc(String(v).slice(0, 120));\n}\n// Tabela a partir de objetos de forma não conhecida (resumos /telas/*):\n// colunas são as chaves que vierem, formatadas pelo nome da chave.\nfunction tabelaGenerica(lista) {\n  if (lista == null) return '<p class=\"explica\">Sem registro.</p>';\n  if (!Array.isArray(lista)) {\n    if (typeof lista === 'object') {\n      const entradas = Object.entries(lista);\n      if (!entradas.length) return '<p class=\"explica\">Sem registro.</p>';\n      return tabela([['Item', (e) => esc(rotuloCampo(e[0]))],\n        ['Valor', (e) => valorGenerico(e[0], e[1])]], entradas);\n    }\n    return '<p>' + esc(lista) + '</p>';\n  }\n  if (!lista.length) return '<p class=\"explica\">Nada cadastrado ainda.</p>';\n  const achatar = (x) => (x && typeof x === 'object' &&\n    x.dados && typeof x.dados === 'object' && !Array.isArray(x.dados))\n    ? Object.assign({}, x.dados, x) : x;\n  const itens = lista.map(achatar);\n  const chaves = [];\n  for (const item of itens) {\n    if (!item || typeof item !== 'object') continue;\n    for (const k of Object.keys(item))\n      if (!chaves.includes(k) && k !== 'dados') chaves.push(k);\n  }\n  const usar = chaves.slice(0, 8);\n  if (!usar.length)\n    return tabela([['Valor', (x) => esc(x)]], itens);\n  return tabela(usar.map((k) => [rotuloCampo(k),\n    (x) => valorGenerico(k, x ? x[k] : null)]), itens);\n}\nfunction cartoesResumo(resumo, maximo) {\n  if (!resumo || typeof resumo !== 'object' || Array.isArray(resumo))\n    return '';\n  const entradas = Object.entries(resumo)\n    .filter((e) => e[1] == null || typeof e[1] !== 'object')\n    .slice(0, maximo || 8);\n  if (!entradas.length) return '';\n  return '<div class=\"cartoes\">' + entradas.map(([k, v]) =>\n    '<div class=\"cartao\"><div class=\"num\" style=\"font-size:22px\">' +\n    valorGenerico(k, v) + '</div><div class=\"rot\">' +\n    esc(rotuloCampo(k)) + '</div></div>').join('') + '</div>';\n}\nfunction contarValor(v) {\n  if (Array.isArray(v)) return v.length;\n  if (v && typeof v === 'object') return Object.keys(v).length;\n  return v == null ? '—' : v;\n}\n\n// ----- Gráficos SVG sem biblioteca (Dashboard) -----\nfunction serieGrafico(dados, chavesRotulo, chavesValor, ordenar) {\n  let serie = [];\n  if (Array.isArray(dados)) {\n    serie = dados.map((x) => {\n      if (!x || typeof x !== 'object') return null;\n      const rotulo = chavesRotulo.map((c) => x[c])\n        .find((v) => v != null && v !== '');\n      const bruto = chavesValor.map((c) => x[c])\n        .find((v) => v != null && v !== '');\n      return rotulo == null ? null\n        : { rotulo: String(rotulo), valor: Number(bruto) || 0, bruto: x };\n    }).filter(Boolean);\n  } else if (dados && typeof dados === 'object') {\n    serie = Object.entries(dados).map(([rotulo, v]) => ({\n      rotulo, bruto: v,\n      valor: Number(v && typeof v === 'object'\n        ? chavesValor.map((c) => v[c]).find((n) => n != null) : v) || 0 }));\n  }\n  if (ordenar) serie.sort((a, b) => b.valor - a.valor);\n  return serie;\n}\nfunction graficoBarras(titulo, serie, formatar) {\n  if (!serie.length) return '';\n  const fmt = formatar || ((v) => String(v));\n  const maximo = Math.max(...serie.map((s) => s.valor), 0);\n  const alturaLinha = 26, largura = 680, rotuloW = 190, valorW = 110;\n  const barraW = largura - rotuloW - valorW;\n  const altura = serie.length * alturaLinha + 8;\n  const linhas = serie.map((s, i) => {\n    const y = 4 + i * alturaLinha;\n    const w = maximo > 0 ? Math.max(2, s.valor / maximo * barraW) : 0;\n    return '<text x=\"' + (rotuloW - 8) + '\" y=\"' + (y + 15) +\n      '\" text-anchor=\"end\" fill=\"var(--suave)\" font-size=\"12\">' +\n      esc(s.rotulo.slice(0, 30)) + '</text>' +\n      '<rect x=\"' + rotuloW + '\" y=\"' + y + '\" width=\"' + w +\n      '\" height=\"17\" rx=\"4\" fill=\"var(--destaque)\"><title>' +\n      esc(s.rotulo) + ': ' + esc(fmt(s.valor)) + '</title></rect>' +\n      '<text x=\"' + (rotuloW + w + 8) + '\" y=\"' + (y + 15) +\n      '\" fill=\"var(--texto)\" font-size=\"12\">' + esc(fmt(s.valor)) +\n      '</text>';\n  }).join('');\n  return '<div class=\"pacote\"><h3 style=\"margin-top:0\">' + esc(titulo) +\n    '</h3><svg viewBox=\"0 0 ' + largura + ' ' + altura +\n    '\" width=\"100%\" role=\"img\" aria-label=\"' + esc(titulo) + '\">' +\n    linhas + '</svg></div>';\n}\nfunction graficoVendasDia(dados) {\n  const serie = serieGrafico(dados, ['dia', 'data'],\n    ['valor', 'total', 'receita'], false);\n  if (!serie.length) return '';\n  const largura = 720, altura = 230, base = 195, topo = 28;\n  const maximo = Math.max(...serie.map((s) => s.valor), 0);\n  const passo = (largura - 30) / serie.length;\n  const barras = serie.map((s, i) => {\n    const h = maximo > 0 ? s.valor / maximo * (base - topo) : 0;\n    const pedidos = s.bruto && s.bruto.pedidos != null\n      ? ', ' + s.bruto.pedidos + ' pedido(s)' : '';\n    return '<rect x=\"' + (15 + i * passo + 1) + '\" y=\"' + (base - h) +\n      '\" width=\"' + Math.max(2, passo - 3) + '\" height=\"' + h +\n      '\" rx=\"2\" fill=\"var(--info)\"><title>' + esc(s.rotulo) + ': ' +\n      esc(moeda(s.valor)) + esc(pedidos) + '</title></rect>';\n  }).join('');\n  const diaCurto = (d) => {\n    const m = String(d).match(/(\\d{4})-(\\d{2})-(\\d{2})/);\n    return m ? m[3] + '/' + m[2] : String(d).slice(0, 10);\n  };\n  return '<div class=\"pacote\"><h3 style=\"margin-top:0\">' +\n    'Vendas por dia (últimos 30 dias)</h3>' +\n    '<svg viewBox=\"0 0 ' + largura + ' ' + altura +\n    '\" width=\"100%\" role=\"img\" aria-label=\"Vendas por dia\">' +\n    '<text x=\"15\" y=\"16\" fill=\"var(--suave)\" font-size=\"12\">máx. ' +\n    esc(moeda(maximo)) + ' num dia</text>' + barras +\n    '<line x1=\"15\" y1=\"' + base + '\" x2=\"' + (largura - 15) +\n    '\" y2=\"' + base + '\" stroke=\"var(--linha)\"/>' +\n    '<text x=\"15\" y=\"' + (base + 18) +\n    '\" fill=\"var(--suave)\" font-size=\"12\">' +\n    esc(diaCurto(serie[0].rotulo)) + '</text>' +\n    '<text x=\"' + (largura - 15) + '\" y=\"' + (base + 18) +\n    '\" text-anchor=\"end\" fill=\"var(--suave)\" font-size=\"12\">' +\n    esc(diaCurto(serie[serie.length - 1].rotulo)) + '</text></svg>' +\n    (maximo > 0 ? '' : '<p class=\"explica\">Sem venda registrada no ' +\n      'período: as barras ficam em zero, nada é inventado.</p>') +\n    '</div>';\n}\nfunction graficosDashboardHtml(g) {\n  if (!g || typeof g !== 'object') return '';\n  const partes = [\n    graficoVendasDia(g.vendas_por_dia),\n    graficoBarras('Produtos por departamento',\n      serieGrafico(g.produtos_por_departamento,\n        ['departamento', 'store_code', 'nome', 'name'],\n        ['produtos', 'total', 'quantidade', 'qtd'], true)),\n    graficoBarras('Pedidos por estado',\n      serieGrafico(g.pedidos_por_estado,\n        ['estado', 'status', 'nome', 'name'],\n        ['pedidos', 'total', 'quantidade', 'qtd'], true)),\n    graficoBarras('Estoque por departamento',\n      serieGrafico(g.estoque_por_departamento,\n        ['departamento', 'store_code', 'nome', 'name'],\n        ['estoque', 'total', 'quantidade', 'qtd'], true)),\n    graficoBarras('Categorias com mais produtos',\n      serieGrafico(g.top_categorias,\n        ['categoria', 'category', 'nome', 'name'],\n        ['produtos', 'total', 'quantidade', 'qtd'], true)),\n  ].filter(Boolean);\n  if (!partes.length) return '';\n  return '<h3>Gráficos (Motos03)</h3>' + partes.join('');\n}\n\n// ----- CRUD genérico escrevendo na origem -----\n// cfg: { tabela, titulo, rotuloNovo, colunas:[[rotulo,fn]], campos:\n// [[campo,rotulo,tipo,{opcoes,obrigatorio,largo,ajuda}]], novo:{},\n// desativar:{campo,valor,rotulo}, somentePreenchidos, normalizar,\n// camposDinamicos, colunasDinamicas }\n// tipo: texto|numero|moeda|percentual|data|datahora|textarea|select|\n// simnao|url|email\nfunction camposDinamicosDe(registros, reserva) {\n  const chaves = [];\n  for (const r of registros)\n    for (const k of Object.keys(r || {}))\n      if (!chaves.includes(k) &&\n          !['id', 'created_at', 'updated_at', 'criado_em',\n            'atualizado_em', 'dados', 'valor_oculto'].includes(k) &&\n          !/(token|secret|senha|password|api_?key)/i.test(k))\n        chaves.push(k);\n  if (!chaves.length) return reserva || [];\n  return chaves.slice(0, 14).map((k) => {\n    const exemplo = registros.map((r) => r[k])\n      .find((v) => v != null && v !== '');\n    const tipo = exemplo && typeof exemplo === 'object' ? 'json'\n      : typeof exemplo === 'boolean' ? 'simnao'\n      : typeof exemplo === 'number' ? 'numero'\n      : typeof exemplo === 'string' && exemplo.length > 90 ? 'textarea'\n      : /(_at$|date|data|_em$)/.test(k) ? 'data'\n      : /(url|link|site)/.test(k) ? 'url'\n      : /(percentual|porcentagem)/.test(k) ? 'percentual'\n      : /(preco|valor|custo|comissao|margem)/.test(k) ? 'moeda'\n      : k.includes('email') ? 'email' : 'texto';\n    return [k, rotuloCampo(k), tipo];\n  });\n}\nfunction identidadeRegistroCrud(cfg, r) {\n  // Registro nem sempre tem id (loja_config pode ser chave/valor):\n  // identidade é id, senão chave/key, senão slug/nome.\n  for (const campo of ['id', 'chave', 'key', 'slug', 'nome'])\n    if (r && r[campo] != null && r[campo] !== '')\n      return { campo, valor: r[campo] };\n  return { campo: 'id', valor: r && r.id };\n}\nasync function montarCrud(cfg, prefixo) {\n  const caixa = document.getElementById(prefixo);\n  if (!caixa) return;\n  const adaptador = cfg.adaptador || ObjetoTelas;\n  const origemNome = cfg.origemNome || 'Motos03';\n  caixa.innerHTML = '<p class=\"explica\">Carregando ' +\n    esc(cfg.titulo.toLowerCase()) + ' do espelho…</p>';\n  let registros = [];\n  try {\n    const r = await adaptador.tabela(cfg.tabela);\n    registros = (r.registros || []).map((x) =>\n      cfg.normalizar ? cfg.normalizar(x) : x);\n  } catch (e) {\n    caixa.innerHTML = '<div class=\"trava\">Não consegui ler ' +\n      esc(cfg.tabela) + ' do espelho: ' + esc(e.message) +\n      ' Sincronize na Gestão das Lojas e tente de novo.</div>';\n    return;\n  }\n  const campos = cfg.camposDinamicos\n    ? camposDinamicosDe(registros, cfg.campos) : cfg.campos;\n  const colunas = cfg.colunasDinamicas && registros.length\n    ? Object.keys(registros[0])\n        .filter((k) => !['dados'].includes(k)).slice(0, 6)\n        .map((k) => [rotuloCampo(k), (x) => valorGenerico(k, x[k])])\n    : cfg.colunas;\n  let editando = null;\n  caixa.innerHTML =\n    '<div style=\"display:flex;gap:8px;flex-wrap:wrap;margin:10px 0\">' +\n    '<input id=\"' + prefixo + '-busca\" placeholder=\"Buscar em ' +\n    esc(cfg.titulo.toLowerCase()) + '...\" style=\"flex:2;min-width:180px\">' +\n    '<button class=\"acao\" id=\"' + prefixo + '-novo\">' +\n    esc(cfg.rotuloNovo || 'Novo') + '</button></div>' +\n    '<div id=\"' + prefixo + '-lista\"></div>' +\n    '<div id=\"' + prefixo + '-form\"></div>';\n  const recarregar = async () => {\n    const buscaAtual = document.getElementById(prefixo + '-busca');\n    const textoBusca = buscaAtual ? buscaAtual.value : '';\n    await montarCrud(cfg, prefixo);\n    const novaBusca = document.getElementById(prefixo + '-busca');\n    if (novaBusca && textoBusca) {\n      novaBusca.value = textoBusca;\n      novaBusca.oninput();\n    }\n  };\n  const desativarRegistro = async (registro) => {\n    const dados = Object.assign({}, registro);\n    delete dados.id; delete dados.created_at; delete dados.updated_at;\n    if (dados.dados && typeof dados.dados === 'object')\n      delete dados.dados;\n    dados[cfg.desativar.campo] = cfg.desativar.valor;\n    const identDes = identidadeRegistroCrud(cfg, registro);\n    await adaptador.registro(cfg.tabela,\n      { acao: 'update', dados,\n        match: { [identDes.campo]: identDes.valor } });\n    Mensagem.ok('Desativado na origem. O registro continua guardado; ' +\n      'reative editando quando quiser.');\n    recarregar();\n  };\n  const excluirRegistro = async (registro) => {\n    if (!confirm('Excluir este registro NA ORIGEM (' + origemNome +\n        ')?')) return;\n    try {\n      const identExc = identidadeRegistroCrud(cfg, registro);\n      await adaptador.registro(cfg.tabela,\n        { acao: 'delete',\n          match: { [identExc.campo]: identExc.valor } });\n      Mensagem.ok('Excluído na origem.');\n      recarregar();\n    } catch (e) {\n      // blog/vídeos/cupons/promoções: origem recusa excluir (422).\n      Mensagem.erro(e.message + (cfg.desativar\n        ? ' Você pode desativar em vez de excluir: o registro sai ' +\n          'do ar e continua guardado.' : ''));\n      if (cfg.desativar && confirm(e.message +\n          '\\n\\nQuer desativar este registro agora em vez de excluir?')) {\n        try { await desativarRegistro(registro); }\n        catch (e2) { Mensagem.erro(e2.message); }\n      }\n    }\n  };\n  const desenharLista = () => {\n    const busca = document.getElementById(prefixo + '-busca')\n      .value.toLowerCase();\n    const filtrados = registros.filter((r) => !busca ||\n      JSON.stringify(r).toLowerCase().includes(busca));\n    document.getElementById(prefixo + '-lista').innerHTML =\n      '<p>' + filtrados.length + ' registro(s)' +\n      (busca ? ' na busca' : '') + ' · lista do espelho, ' +\n      'salvar/excluir escreve na origem.</p>' +\n      tabela(colunas.concat([['', (r) => {\n        const ident = identidadeRegistroCrud(cfg, r).valor;\n        return '<button data-crud-editar=\"' + esc(ident) +\n          '\">Editar</button> ' +\n          (cfg.desativar\n            ? '<button class=\"secundario\" data-crud-desativar=\"' +\n              esc(ident) + '\">' +\n              esc(cfg.desativar.rotulo || 'Desativar') +\n              '</button> ' : '') +\n          '<button class=\"secundario\" data-crud-excluir=\"' +\n          esc(ident) + '\">Excluir</button>';\n      }]]), filtrados);\n    const porId = (id) => registros.find((r) =>\n      String(identidadeRegistroCrud(cfg, r).valor) === String(id));\n    caixa.querySelectorAll('[data-crud-editar]').forEach((b) => {\n      b.onclick = () => abrirFormulario(porId(b.dataset.crudEditar));\n    });\n    caixa.querySelectorAll('[data-crud-excluir]').forEach((b) => {\n      b.onclick = () => excluirRegistro(porId(b.dataset.crudExcluir));\n    });\n    caixa.querySelectorAll('[data-crud-desativar]').forEach((b) => {\n      b.onclick = async () => {\n        if (!confirm('Desativar este registro na origem?')) return;\n        try { await desativarRegistro(porId(b.dataset.crudDesativar)); }\n        catch (e) { Mensagem.erro(e.message); }\n      };\n    });\n  };\n  const campoHtml = (campo, registro) => {\n    const [nome, rotulo, tipo, opts] = campo;\n    const o = opts || {};\n    const valor = registro ? registro[nome] : undefined;\n    const largo = o.largo || tipo === 'textarea' || tipo === 'json';\n    let controle;\n    if (tipo === 'textarea' || tipo === 'json') {\n      controle = '<textarea data-campo=\"' + nome + '\" rows=\"5\">' +\n        esc(valor == null ? '' : tipo === 'json'\n          ? JSON.stringify(valor, null, 2) : valor) + '</textarea>';\n    } else if (tipo === 'select' || tipo === 'simnao') {\n      let opcoes = tipo === 'simnao'\n        ? [['sim', 'sim'], ['nao', 'não']]\n        : (o.opcoes || []).map((op) =>\n            Array.isArray(op) ? op : [op, String(op).replace(/_/g, ' ')]);\n      const atual = tipo === 'simnao'\n        ? (valor == null || valor === '' ? ''\n          : fmtSimNao(valor) === 'sim' ? 'sim' : 'nao')\n        : (valor == null ? '' : String(valor));\n      if (atual && !opcoes.some((op) => String(op[0]) === atual))\n        opcoes = opcoes.concat([[atual, atual.replace(/_/g, ' ') +\n          ' (atual)']]);\n      controle = '<select data-campo=\"' + nome + '\">' +\n        '<option value=\"\">—</option>' + opcoes.map(([v, rot]) =>\n          '<option value=\"' + esc(v) + '\"' +\n          (String(v) === atual ? ' selected' : '') + '>' + esc(rot) +\n          '</option>').join('') + '</select>';\n    } else {\n      const tipoInput = tipo === 'data' ? 'date'\n        : tipo === 'datahora' ? 'datetime-local'\n        : tipo === 'email' ? 'email' : 'text';\n      let v = valor == null ? '' : String(valor);\n      if (tipo === 'data') v = v.slice(0, 10);\n      if (tipo === 'datahora') v = v.slice(0, 16).replace(' ', 'T');\n      controle = '<input data-campo=\"' + nome + '\" type=\"' + tipoInput +\n        '\"' + (['numero', 'moeda', 'percentual'].includes(tipo)\n          ? ' inputmode=\"decimal\"' : '') +\n        ' value=\"' + esc(v) + '\"' +\n        (o.placeholder ? ' placeholder=\"' + esc(o.placeholder) + '\"' : '') +\n        '>';\n    }\n    return '<label' + (largo ? ' class=\"largo\"' : '') + '>' +\n      esc(rotulo) + (o.obrigatorio ? ' *' : '') + controle +\n      (o.ajuda ? '<small>' + esc(o.ajuda) + '</small>' : '') + '</label>';\n  };\n  const abrirFormulario = (registro) => {\n    editando = registro || null;\n    const base = registro || cfg.novo || {};\n    const caixaForm = document.getElementById(prefixo + '-form');\n    caixaForm.innerHTML = '<h4>' + (registro\n      ? 'Editar registro ' +\n        esc(identidadeRegistroCrud(cfg, registro).valor) +\n        ' — ' + esc(cfg.titulo)\n      : esc(cfg.rotuloNovo || 'Novo') + ' — ' + esc(cfg.titulo)) +\n      '</h4><form class=\"grade\" id=\"' + prefixo + '-formulario\">' +\n      campos.map((c) => campoHtml(c, base)).join('') +\n      '<div class=\"largo\"><button class=\"acao\">Salvar na origem</button> ' +\n      '<button type=\"button\" class=\"secundario\" id=\"' + prefixo +\n      '-cancelar\">Cancelar</button>' +\n      (registro && cfg.desativar\n        ? ' <button type=\"button\" class=\"secundario\" id=\"' + prefixo +\n          '-desativar-form\">' +\n          esc(cfg.desativar.rotulo || 'Desativar') + '</button>' : '') +\n      (registro\n        ? ' <button type=\"button\" class=\"secundario\" id=\"' + prefixo +\n          '-excluir-form\">Excluir na origem</button>' : '') +\n      '</div></form>';\n    caixaForm.scrollIntoView();\n    document.getElementById(prefixo + '-cancelar').onclick = () => {\n      caixaForm.innerHTML = ''; editando = null;\n    };\n    const btnDesativar = document.getElementById(prefixo + '-desativar-form');\n    if (btnDesativar) btnDesativar.onclick = async () => {\n      if (!confirm('Desativar este registro na origem?')) return;\n      try { await desativarRegistro(editando); }\n      catch (e) { Mensagem.erro(e.message); }\n    };\n    const btnExcluir = document.getElementById(prefixo + '-excluir-form');\n    if (btnExcluir) btnExcluir.onclick = () => excluirRegistro(editando);\n    document.getElementById(prefixo + '-formulario').onsubmit =\n      async (ev) => {\n        ev.preventDefault();\n        try {\n          const dados = Object.assign({}, editando || {});\n          delete dados.id; delete dados.created_at;\n          delete dados.updated_at; delete dados.criado_em;\n          delete dados.atualizado_em; delete dados.valor_oculto;\n          if (dados.dados && typeof dados.dados === 'object')\n            delete dados.dados;\n          for (const campo of campos) {\n            const [nome, rotulo, tipo, opts] = campo;\n            const el = caixaForm.querySelector(\n              '[data-campo=\"' + nome + '\"]');\n            const bruto = el ? el.value.trim() : '';\n            if ((opts || {}).obrigatorio && !bruto)\n              throw new Error('Preencha \"' + rotulo + '\".');\n            if (!bruto) {\n              if (cfg.somentePreenchidos && !editando) delete dados[nome];\n              else dados[nome] = null;\n              continue;\n            }\n            if (['numero', 'moeda', 'percentual'].includes(tipo)) {\n              const n = Number(bruto.replace(/\\./g, '')\n                .replace(',', '.'));\n              const simples = Number(bruto.replace(',', '.'));\n              const valor = Number.isFinite(simples) ? simples : n;\n              if (!Number.isFinite(valor))\n                throw new Error('\"' + rotulo + '\" precisa ser número.');\n              dados[nome] = valor;\n            } else if (tipo === 'json') {\n              try { dados[nome] = JSON.parse(bruto); }\n              catch { throw new Error('\"' + rotulo +\n                '\" precisa ser JSON válido.'); }\n            } else if (tipo === 'simnao') {\n              dados[nome] = bruto === 'sim';\n            } else {\n              dados[nome] = bruto;\n            }\n          }\n          if (cfg.somentePreenchidos)\n            for (const k of Object.keys(dados))\n              if (dados[k] == null) delete dados[k];\n          const identSalvar = editando\n            ? identidadeRegistroCrud(cfg, editando) : null;\n          await adaptador.registro(cfg.tabela, editando\n            ? { acao: 'update', dados,\n                match: { [identSalvar.campo]: identSalvar.valor } }\n            : { acao: 'insert', dados });\n          Mensagem.ok('Salvo na origem (' + origemNome +\n            '). A lista foi ' +\n            'relida do espelho atualizado.');\n          recarregar();\n        } catch (e) { Mensagem.erro(e.message); }\n      };\n  };\n  document.getElementById(prefixo + '-busca').oninput = desenharLista;\n  document.getElementById(prefixo + '-novo').onclick =\n    () => abrirFormulario(null);\n  desenharLista();\n}\nasync function extraTela(buscar, montar) {\n  try { return montar(await buscar()); }\n  catch (e) {\n    return '<div class=\"trava\">Resumo não carregou: ' + esc(e.message) +\n      ' A lista abaixo (espelho) continua utilizável.</div>';\n  }\n}\nconst STATUS_CONTEUDO = [['draft', 'rascunho'], ['published', 'publicado'],\n  ['inactive', 'inativo']];\n\nObject.assign(TELAS, {\n  async impostos() {\n    tela().innerHTML = cabecalho('Impostos — Motos03',\n      'Perfis de imposto da loja: alíquota de cada perfil, qual é o ' +\n      'padrão e quantos produtos estão em cada um. Salvar escreve na ' +\n      'origem (tax_profiles).') +\n      '<div id=\"imp-extra\"><p class=\"explica\">Carregando resumo…</p></div>' +\n      '<h3>Perfis de imposto</h3><div id=\"imp-crud\"></div>';\n    document.getElementById('imp-extra').innerHTML =\n      await extraTela(ObjetoTelas.impostos, (r) =>\n        '<div class=\"cartoes\">' +\n        '<div class=\"cartao\"><div class=\"num\">' +\n        contarValor(r.perfis) + '</div><div class=\"rot\">Perfis de ' +\n        'imposto</div></div>' +\n        '<div class=\"cartao\"><div class=\"num\">' +\n        contarValor(r.sem_perfil) + '</div><div class=\"rot\">Produtos ' +\n        'sem perfil</div></div>' +\n        '<div class=\"cartao\"><div class=\"num\" style=\"font-size:22px\">' +\n        moeda(r.imposto_pedidos_total) + '</div><div class=\"rot\">' +\n        'Imposto somado nos pedidos</div></div></div>' +\n        (r.produtos_por_perfil\n          ? '<h3>Produtos por perfil</h3>' +\n            tabelaGenerica(r.produtos_por_perfil) : '') +\n        (Array.isArray(r.sem_perfil) && r.sem_perfil.length\n          ? '<h3>Produtos sem perfil de imposto</h3>' +\n            tabelaGenerica(r.sem_perfil) : ''));\n    await montarCrud({\n      tabela: 'tax_profiles', titulo: 'Perfis de imposto',\n      rotuloNovo: 'Novo perfil',\n      colunas: [['Nome', (x) => '<strong>' + esc(x.name) + '</strong>'],\n        ['Alíquota', (x) => fmtPct(x.rate_percent)],\n        ['Padrão', (x) => fmtSimNao(x.is_default)],\n        ['Observações', (x) => esc(x.notes || '')]],\n      campos: [['name', 'Nome do perfil', 'texto', { obrigatorio: true }],\n        ['rate_percent', 'Alíquota (%)', 'percentual',\n          { obrigatorio: true, placeholder: 'ex.: 8,5' }],\n        ['is_default', 'É o perfil padrão', 'simnao'],\n        ['notes', 'Observações', 'textarea']],\n      novo: { is_default: false },\n    }, 'imp-crud');\n  },\n\n  async custos() {\n    tela().innerHTML = cabecalho('Custos e Margem — Motos03',\n      'Preço, custo e margem de cada produto. Margem negativa aparece ' +\n      'em vermelho. Ajustar o preço escreve na origem; o custo vem ' +\n      'do cadastro do produto.') +\n      '<div id=\"cus-corpo\"><p class=\"explica\">Carregando…</p></div>';\n    let r;\n    try { r = await ObjetoTelas.custos(); }\n    catch (e) {\n      document.getElementById('cus-corpo').innerHTML =\n        '<div class=\"trava\">Não consegui ler custos/margem: ' +\n        esc(e.message) + '</div><p><button class=\"secundario\" ' +\n        'id=\"cus-gestao\">Abrir Gestão das Lojas</button></p>';\n      document.getElementById('cus-gestao').onclick =\n        () => abrir('gestao');\n      return;\n    }\n    const produtos = r.produtos || [];\n    document.getElementById('cus-corpo').innerHTML =\n      cartoesResumo(r.resumo) +\n      '<div style=\"display:flex;gap:8px;flex-wrap:wrap;margin:10px 0\">' +\n      '<input id=\"cus-busca\" placeholder=\"Buscar produto ou ' +\n      'departamento...\" style=\"flex:2;min-width:180px\">' +\n      '<select id=\"cus-ordenar\">' +\n      '<option value=\"margem-asc\">Ordenar: menor margem %</option>' +\n      '<option value=\"margem-desc\">Ordenar: maior margem %</option>' +\n      '<option value=\"nome\">Ordenar: nome</option>' +\n      '<option value=\"preco-desc\">Ordenar: maior preço</option>' +\n      '<option value=\"estoque-asc\">Ordenar: menor estoque</option>' +\n      '</select>' +\n      '<button class=\"acao\" id=\"cus-novo\">Novo produto (Gestão)</button>' +\n      '</div><div id=\"cus-lista\"></div><div id=\"cus-form\"></div>' +\n      ((r.fechamentos || []).length\n        ? '<h3>Fechamentos de custo</h3>' +\n          tabelaGenerica(r.fechamentos) : '') +\n      ((r.reavaliacoes || []).length\n        ? '<h3>Reavaliações de estoque</h3>' +\n          tabelaGenerica(r.reavaliacoes) : '');\n    const desenhar = () => {\n      const busca = document.getElementById('cus-busca')\n        .value.toLowerCase();\n      const ordenar = document.getElementById('cus-ordenar').value;\n      const lista = produtos.filter((p) => !busca ||\n        (String(p.nome || '') + ' ' + String(p.departamento || ''))\n          .toLowerCase().includes(busca));\n      const margem = (p) => p.margem_percentual == null\n        ? -1e18 : Number(p.margem_percentual);\n      lista.sort((a, b) => ordenar === 'nome'\n        ? String(a.nome).localeCompare(String(b.nome), 'pt-BR')\n        : ordenar === 'margem-desc' ? margem(b) - margem(a)\n        : ordenar === 'preco-desc'\n          ? Number(b.preco || 0) - Number(a.preco || 0)\n        : ordenar === 'estoque-asc'\n          ? Number(a.estoque ?? 1e18) - Number(b.estoque ?? 1e18)\n        : margem(a) - margem(b));\n      document.getElementById('cus-lista').innerHTML =\n        '<p>' + lista.length + ' produto(s) · ' +\n        lista.filter((p) => Number(p.margem_valor) < 0).length +\n        ' com margem negativa</p>' + tabela([\n          ['Produto', (p) => '<strong>' + esc(p.nome) + '</strong>'],\n          ['Departamento', (p) => esc(p.departamento || '—')],\n          ['Preço', (p) => moeda(p.preco)],\n          ['Custo', (p) => moeda(p.custo)],\n          ['Margem', (p) => p.margem_valor == null ? '—'\n            : '<span class=\"estado ' +\n              (Number(p.margem_valor) < 0 ? 'e-erro' : 'e-ok') + '\">' +\n              moeda(p.margem_valor) + ' (' +\n              fmtPct(p.margem_percentual) + ')</span>'],\n          ['Estoque', (p) => seloEstoque(\n            p.estoque == null ? null : Number(p.estoque))],\n          ['', (p) => '<button data-cus-preco=\"' + esc(p.id) +\n            '\">Ajustar preço</button>']], lista);\n      document.querySelectorAll('[data-cus-preco]').forEach((b) => {\n        b.onclick = () => {\n          const p = produtos.find(\n            (x) => String(x.id) === b.dataset.cusPreco);\n          const caixa = document.getElementById('cus-form');\n          caixa.innerHTML = '<h4>Ajustar preço — ' + esc(p.nome) +\n            '</h4><p>Preço atual ' + moeda(p.preco) + ' · custo ' +\n            moeda(p.custo) + ' · margem ' + moeda(p.margem_valor) +\n            ' (' + fmtPct(p.margem_percentual) + ')</p>' +\n            '<form class=\"grade\" id=\"cus-preco-form\">' +\n            '<label>Novo preço (R$) <input name=\"preco\" ' +\n            'inputmode=\"decimal\" required value=\"' +\n            esc(p.preco == null ? '' : String(p.preco).replace('.', ',')) +\n            '\"></label><div><button class=\"acao\">' +\n            'Salvar preço na origem</button></div></form>';\n          caixa.scrollIntoView();\n          ligarFormulario('cus-preco-form', async (d) => {\n            const preco = Number(String(d.preco).replace(',', '.'));\n            if (!Number.isFinite(preco) || preco < 0)\n              throw new Error('Informe um preço válido.');\n            await ObjetoTelas.registro('product_items',\n              { acao: 'update', dados: { price: preco },\n                match: { id: p.id } });\n            Mensagem.ok('Preço salvo na origem (vitrine atualiza).');\n            TELAS.custos();\n          });\n        };\n      });\n    };\n    document.getElementById('cus-busca').oninput = desenhar;\n    document.getElementById('cus-ordenar').oninput = desenhar;\n    document.getElementById('cus-novo').onclick = () => abrir('gestao');\n    desenhar();\n  },\n\n  async cupons() {\n    tela().innerHTML = cabecalho('Cupons e Promoções — Motos03',\n      'Cupons de desconto e promoções da loja. Salvar escreve na ' +\n      'origem. Excluir não existe na origem para cupom/promoção: ' +\n      'desative para tirar do ar sem apagar o registro.') +\n      '<h3>Cupons</h3><div id=\"cup-crud\"></div>' +\n      '<h3>Promoções</h3><div id=\"pro-crud\"></div>';\n    await montarCrud({\n      tabela: 'coupons', titulo: 'Cupons', rotuloNovo: 'Novo cupom',\n      somentePreenchidos: true,\n      normalizar: (x) => (x && x.dados && typeof x.dados === 'object' &&\n        !Array.isArray(x.dados)) ? Object.assign({}, x.dados, x) : x,\n      desativar: { campo: 'active', valor: false,\n        rotulo: 'Desativar' },\n      colunas: [['Código', (x) => '<strong>' + esc(x.code) + '</strong>'],\n        ['Tipo', (x) => esc(x.discount_type || '—')],\n        ['Desconto', (x) => x.discount_value == null ? '—'\n          : esc(x.discount_value)],\n        ['Ativo', (x) => fmtSimNao(x.active)],\n        ['Válido até', (x) => fmtData(x.valid_until || x.expires_at)]],\n      campos: [['code', 'Código do cupom', 'texto',\n          { obrigatorio: true, placeholder: 'ex.: BEMVINDO10' }],\n        ['discount_type', 'Tipo de desconto', 'select',\n          { opcoes: [['percentage', 'percentual (%)'],\n            ['fixed', 'valor fixo (R$)']] }],\n        ['discount_value', 'Valor do desconto', 'numero'],\n        ['active', 'Ativo', 'simnao'],\n        ['valid_until', 'Válido até', 'data'],\n        ['description', 'Descrição', 'textarea']],\n      novo: { active: true, discount_type: 'percentage' },\n    }, 'cup-crud');\n    await montarCrud({\n      tabela: 'promotions', titulo: 'Promoções',\n      rotuloNovo: 'Nova promoção',\n      desativar: { campo: 'active', valor: false,\n        rotulo: 'Desativar' },\n      colunas: [['Nome', (x) => '<strong>' + esc(x.name) + '</strong>'],\n        ['Desconto', (x) => esc((x.discount_type || '') + ' ' +\n          (x.discount_value == null ? '' : x.discount_value))],\n        ['Aplica-se a', (x) => esc(x.applies_to || '—')],\n        ['Vigência', (x) => fmtData(x.valid_from) + ' → ' +\n          fmtData(x.valid_until)],\n        ['Ativa', (x) => fmtSimNao(x.active)]],\n      campos: [['name', 'Nome da promoção', 'texto',\n          { obrigatorio: true }],\n        ['description', 'Descrição', 'textarea'],\n        ['discount_type', 'Tipo de desconto', 'select',\n          { opcoes: [['percentage', 'percentual (%)'],\n            ['fixed', 'valor fixo (R$)']] }],\n        ['discount_value', 'Valor do desconto', 'numero'],\n        ['applies_to', 'Aplica-se a', 'texto',\n          { placeholder: 'ex.: toda a loja, categoria, produto' }],\n        ['valid_from', 'Válido de', 'datahora'],\n        ['valid_until', 'Válido até', 'datahora'],\n        ['active', 'Ativa', 'simnao']],\n      novo: { active: true, discount_type: 'percentage' },\n    }, 'pro-crud');\n  },\n\n  async blog() {\n    tela().innerHTML = cabecalho('Blog e Vídeos — Motos03',\n      'Posts do blog e vídeos da loja. Salvar escreve na origem. ' +\n      'Excluir não existe na origem: volte para rascunho para tirar ' +\n      'do ar sem apagar.') +\n      '<h3>Posts do blog</h3><div id=\"blog-crud\"></div>' +\n      '<h3>Vídeos</h3><div id=\"vid-crud\"></div>';\n    await montarCrud({\n      tabela: 'blog_posts', titulo: 'Posts do blog',\n      rotuloNovo: 'Novo post',\n      desativar: { campo: 'status', valor: 'draft',\n        rotulo: 'Voltar a rascunho' },\n      colunas: [['Título', (x) => '<strong>' + esc(x.title) +\n          '</strong><br><small>' + esc(x.slug || '') + '</small>'],\n        ['Categoria', (x) => esc(x.category || '—')],\n        ['Autor', (x) => esc(x.author || '—')],\n        ['Estado', (x) => seloEstado(x.status)]],\n      campos: [['title', 'Título', 'texto', { obrigatorio: true }],\n        ['slug', 'Slug (endereço da página)', 'texto',\n          { placeholder: 'ex.: como-escolher-sua-moto' }],\n        ['category', 'Categoria', 'texto'],\n        ['author', 'Autor', 'texto'],\n        ['status', 'Estado', 'select', { opcoes: STATUS_CONTEUDO }],\n        ['cover_image', 'Imagem de capa (URL)', 'url'],\n        ['excerpt', 'Resumo', 'textarea'],\n        ['content', 'Conteúdo', 'textarea']],\n      novo: { status: 'draft' },\n    }, 'blog-crud');\n    await montarCrud({\n      tabela: 'videos', titulo: 'Vídeos', rotuloNovo: 'Novo vídeo',\n      desativar: { campo: 'status', valor: 'draft',\n        rotulo: 'Voltar a rascunho' },\n      colunas: [['Título', (x) => '<strong>' + esc(x.title) +\n          '</strong>'],\n        ['Vídeo', (x) => x.video_url\n          ? '<a href=\"' + esc(x.video_url) +\n            '\" target=\"_blank\" rel=\"noopener\">abrir</a>' : '—'],\n        ['Ordem', (x) => x.sort_order == null ? '—' : x.sort_order],\n        ['Estado', (x) => seloEstado(x.status)]],\n      campos: [['title', 'Título', 'texto', { obrigatorio: true }],\n        ['video_url', 'Vídeo (URL)', 'url'],\n        ['thumbnail', 'Miniatura (URL)', 'url'],\n        ['sort_order', 'Ordem de exibição', 'numero'],\n        ['status', 'Estado', 'select', { opcoes: STATUS_CONTEUDO }],\n        ['description', 'Descrição', 'textarea']],\n      novo: { status: 'draft', sort_order: 0 },\n    }, 'vid-crud');\n  },\n\n  async seo() {\n    tela().innerHTML = cabecalho('SEO — Motos03',\n      'Título, descrição e palavras-chave que o Google e as redes ' +\n      'sociais leem da loja (chaves seo_* das configurações da ' +\n      'origem). Salvar grava cada chave na origem.') +\n      '<div id=\"seo-corpo\"><p class=\"explica\">Carregando…</p></div>';\n    let registros = [];\n    try {\n      registros = (await ObjetoTelas.tabela('settings')).registros || [];\n    } catch (e) {\n      document.getElementById('seo-corpo').innerHTML =\n        '<div class=\"trava\">Não consegui ler as configurações ' +\n        '(settings) do espelho: ' + esc(e.message) + '</div>';\n      return;\n    }\n    const porChave = {};\n    for (const r of registros) if (r && r.key) porChave[r.key] = r;\n    const camposSeo = [\n      ['seo_titulo', 'Título do site (aparece no Google)', 'texto'],\n      ['seo_descricao', 'Descrição do site (resumo no Google)',\n        'textarea'],\n      ['seo_palavras_chave', 'Palavras-chave (separadas por vírgula)',\n        'texto'],\n      ['seo_imagem_compartilhamento',\n        'Imagem ao compartilhar (URL)', 'url'],\n      ['seo_url_canonica', 'Endereço principal (URL canônica)', 'url'],\n      ['seo_robots', 'Robôs de busca (robots)', 'texto'],\n      ['seo_autor', 'Autor', 'texto'],\n    ];\n    const conhecidas = camposSeo.map((c) => c[0]);\n    for (const chave of Object.keys(porChave).sort())\n      if (chave.startsWith('seo_') && !conhecidas.includes(chave))\n        camposSeo.push([chave, rotuloCampo(chave) + ' (' + chave + ')',\n          String(porChave[chave].value || '').length > 90\n            ? 'textarea' : 'texto']);\n    const valorDe = (chave) => porChave[chave] &&\n      porChave[chave].value != null\n      ? (typeof porChave[chave].value === 'object'\n        ? JSON.stringify(porChave[chave].value)\n        : String(porChave[chave].value)) : '';\n    document.getElementById('seo-corpo').innerHTML =\n      '<div class=\"pacote\"><strong>Prévia no Google</strong>' +\n      '<div id=\"seo-previa\" style=\"margin-top:8px\"></div></div>' +\n      '<form class=\"grade\" id=\"seo-form\">' + camposSeo.map(\n        ([chave, rotulo, tipo]) => '<label' +\n          (tipo === 'textarea' ? ' class=\"largo\"' : '') + '>' +\n          esc(rotulo) + '<small> chave ' + esc(chave) +\n          (porChave[chave] ? ' · já existe na origem'\n            : ' · ainda não existe, será criada') + '</small>' +\n          (tipo === 'textarea'\n            ? '<textarea data-seo=\"' + chave + '\" rows=\"4\">' +\n              esc(valorDe(chave)) + '</textarea>'\n            : '<input data-seo=\"' + chave + '\" value=\"' +\n              esc(valorDe(chave)) + '\">') + '</label>').join('') +\n      '<div class=\"largo\"><button class=\"acao\">' +\n      'Salvar SEO na origem</button></div></form>' +\n      '<p><small>' + registros.length + ' chave(s) de configuração ' +\n      'no espelho; esta tela mexe só nas seo_*.</small></p>';\n    const previa = () => {\n      const titulo = document.querySelector('[data-seo=\"seo_titulo\"]')\n        .value || 'Título do site';\n      const descricao = document\n        .querySelector('[data-seo=\"seo_descricao\"]').value ||\n        'Descrição do site…';\n      const url = document.querySelector('[data-seo=\"seo_url_canonica\"]')\n        .value || 'e-motos.net.br';\n      document.getElementById('seo-previa').innerHTML =\n        '<div style=\"color:var(--info);font-size:18px\">' + esc(titulo) +\n        '</div><div style=\"color:var(--ok);font-size:13px\">' + esc(url) +\n        '</div><div style=\"color:var(--suave)\">' + esc(descricao) +\n        '</div>';\n    };\n    document.querySelectorAll('[data-seo]').forEach((el) => {\n      el.oninput = previa;\n    });\n    previa();\n    document.getElementById('seo-form').onsubmit = async (ev) => {\n      ev.preventDefault();\n      const erros = [];\n      let salvas = 0;\n      for (const [chave] of camposSeo) {\n        const valor = document.querySelector(\n          '[data-seo=\"' + chave + '\"]').value.trim();\n        if (!porChave[chave] && !valor) continue;\n        if (porChave[chave] && valor === valorDe(chave)) continue;\n        try {\n          await ObjetoTelas.registro('settings', porChave[chave]\n            ? { acao: 'update', dados: { key: chave, value: valor },\n                match: { key: chave } }\n            : { acao: 'insert', dados: { key: chave, value: valor } });\n          salvas++;\n        } catch (e) { erros.push(chave + ': ' + e.message); }\n      }\n      if (erros.length)\n        Mensagem.erro('SEO: ' + salvas + ' chave(s) salva(s). ' +\n          'Erros: ' + erros.join(' | '));\n      else Mensagem.ok(salvas\n        ? 'SEO salvo na origem (' + salvas + ' chave(s)).'\n        : 'Nada mudou: nenhuma chave precisou ser salva.');\n      TELAS.seo();\n    };\n  },\n\n  async indicacoes() {\n    tela().innerHTML = cabecalho('Indicações — Motos03',\n      'Quem indica a loja e ganha comissão: nome, contato, código ' +\n      'de indicação e percentual. Salvar escreve na origem ' +\n      '(referrals).') + '<div id=\"ind-crud\"></div>';\n    await montarCrud({\n      tabela: 'referrals', titulo: 'Indicações',\n      rotuloNovo: 'Nova indicação',\n      desativar: { campo: 'status', valor: 'inactive',\n        rotulo: 'Desativar' },\n      colunas: [['Nome', (x) => '<strong>' + esc(x.name) + '</strong>'],\n        ['Contato', (x) => esc([x.email, x.phone].filter(Boolean)\n          .join(' · ') || '—')],\n        ['Código', (x) => esc(x.code || '—')],\n        ['Comissão', (x) => fmtPct(x.commission_percent)],\n        ['Estado', (x) => seloEstado(x.status)]],\n      campos: [['name', 'Nome', 'texto', { obrigatorio: true }],\n        ['email', 'E-mail', 'email'],\n        ['phone', 'Telefone/WhatsApp', 'texto'],\n        ['code', 'Código de indicação', 'texto'],\n        ['commission_percent', 'Comissão (%)', 'percentual'],\n        ['status', 'Estado', 'select', { opcoes: [\n          ['pending', 'pendente'], ['active', 'ativo'],\n          ['inactive', 'inativo']] }],\n        ['notes', 'Observações', 'textarea']],\n      novo: { status: 'pending' },\n    }, 'ind-crud');\n  },\n\n  async concorrentes() {\n    tela().innerHTML = cabecalho('Concorrentes — Motos03',\n      'Lojas concorrentes acompanhadas, produtos e preços delas e o ' +\n      'histórico de preços coletado. Salvar escreve na origem.') +\n      '<h3>Concorrentes</h3><div id=\"con-crud\"></div>' +\n      '<h3>Produtos dos concorrentes</h3><div id=\"conp-crud\"></div>' +\n      '<h3>Histórico de preços</h3><div id=\"conh-lista\">' +\n      '<p class=\"explica\">Carregando…</p></div>';\n    await montarCrud({\n      tabela: 'competitors', titulo: 'Concorrentes',\n      rotuloNovo: 'Novo concorrente',\n      colunas: [['Nome', (x) => '<strong>' + esc(x.name) + '</strong>'],\n        ['Site', (x) => x.website_url\n          ? '<a href=\"' + esc(x.website_url) +\n            '\" target=\"_blank\" rel=\"noopener\">' + esc(x.website_url) +\n            '</a>' : '—']],\n      campos: [['name', 'Nome do concorrente', 'texto',\n          { obrigatorio: true }],\n        ['website_url', 'Site (URL)', 'url']],\n    }, 'con-crud');\n    await montarCrud({\n      tabela: 'competitor_products',\n      titulo: 'Produtos dos concorrentes',\n      rotuloNovo: 'Novo produto de concorrente',\n      colunas: [['Produto', (x) => '<strong>' +\n          esc(x.product_name) + '</strong>'],\n        ['Concorrente (ID)', (x) => esc(x.competitor_id ?? '—')],\n        ['Preço', (x) => moeda(x.price)],\n        ['Link', (x) => x.url\n          ? '<a href=\"' + esc(x.url) +\n            '\" target=\"_blank\" rel=\"noopener\">abrir</a>' : '—']],\n      campos: [['competitor_id', 'ID do concorrente', 'numero',\n          { obrigatorio: true,\n            ajuda: 'número que aparece ao editar o concorrente acima' }],\n        ['product_name', 'Nome do produto', 'texto',\n          { obrigatorio: true }],\n        ['price', 'Preço (R$)', 'moeda'],\n        ['url', 'Link do produto (URL)', 'url']],\n    }, 'conp-crud');\n    try {\n      const historico = (await ObjetoTelas\n        .tabela('competitor_price_history')).registros || [];\n      document.getElementById('conh-lista').innerHTML =\n        '<p>' + historico.length + ' preço(s) coletado(s). O ' +\n        'histórico nasce das coletas; aqui é só leitura.</p>' +\n        tabelaGenerica(historico.slice(-100).reverse());\n    } catch (e) {\n      document.getElementById('conh-lista').innerHTML =\n        '<div class=\"trava\">Histórico não carregou: ' +\n        esc(e.message) + '</div>';\n    }\n  },\n\n  async prospeccao() {\n    tela().innerHTML = cabecalho('Prospecção — Motos03',\n      'Fornecedores e anúncios/ofertas encontrados para comprar ' +\n      'melhor, com o resumo dos concorrentes. Salvar escreve na ' +\n      'origem (suppliers / supplier_listings).') +\n      '<div id=\"pros-extra\"><p class=\"explica\">Carregando resumo…</p>' +\n      '</div><h3>Fornecedores</h3><div id=\"pros-forn\"></div>' +\n      '<h3>Anúncios/ofertas de fornecedores</h3>' +\n      '<div id=\"pros-list\"></div>';\n    document.getElementById('pros-extra').innerHTML =\n      await extraTela(ObjetoTelas.prospeccao, (r) =>\n        '<div class=\"cartoes\">' +\n        '<div class=\"cartao\"><div class=\"num\">' +\n        contarValor(r.fornecedores) + '</div><div class=\"rot\">' +\n        'Fornecedores</div></div>' +\n        '<div class=\"cartao\"><div class=\"num\">' +\n        contarValor(r.listagens) + '</div><div class=\"rot\">' +\n        'Anúncios/ofertas</div></div></div>' +\n        (r.concorrentes_resumo\n          ? '<h3>Concorrentes (resumo)</h3>' +\n            tabelaGenerica(r.concorrentes_resumo) : ''));\n    await montarCrud({\n      tabela: 'suppliers', titulo: 'Fornecedores',\n      rotuloNovo: 'Novo fornecedor',\n      camposDinamicos: true, colunasDinamicas: true,\n      colunas: [['Nome', (x) => '<strong>' +\n          esc(x.name || x.nome || x.company_name || '—') + '</strong>'],\n        ['Contato', (x) => esc([x.email, x.phone].filter(Boolean)\n          .join(' · ') || '—')],\n        ['Site', (x) => esc(x.website_url || x.website || '—')]],\n      campos: [['name', 'Nome do fornecedor', 'texto',\n          { obrigatorio: true }],\n        ['email', 'E-mail', 'email'],\n        ['phone', 'Telefone/WhatsApp', 'texto'],\n        ['website_url', 'Site (URL)', 'url'],\n        ['notes', 'Observações', 'textarea']],\n    }, 'pros-forn');\n    await montarCrud({\n      tabela: 'supplier_listings',\n      titulo: 'Anúncios/ofertas de fornecedores',\n      rotuloNovo: 'Novo anúncio/oferta',\n      camposDinamicos: true, colunasDinamicas: true,\n      colunas: [['Produto', (x) => '<strong>' +\n          esc(x.product_name || x.title || x.name || '—') + '</strong>'],\n        ['Fornecedor (ID)', (x) => esc(x.supplier_id ?? '—')],\n        ['Preço', (x) => moeda(x.price)],\n        ['Link', (x) => x.url\n          ? '<a href=\"' + esc(x.url) +\n            '\" target=\"_blank\" rel=\"noopener\">abrir</a>' : '—']],\n      campos: [['supplier_id', 'ID do fornecedor', 'numero'],\n        ['product_name', 'Nome do produto', 'texto',\n          { obrigatorio: true }],\n        ['price', 'Preço (R$)', 'moeda'],\n        ['url', 'Link do anúncio (URL)', 'url'],\n        ['notes', 'Observações', 'textarea']],\n    }, 'pros-list');\n  },\n\n  async lembretes() {\n    tela().innerHTML = cabecalho('Lembretes — Motos03',\n      'O que pede atenção: tarefas vencidas e de hoje, pedidos ' +\n      'abertos há muito tempo, estoque baixo e contas vencendo. ' +\n      'Cada bloco leva à tela onde se resolve.') +\n      '<div style=\"display:flex;gap:8px;flex-wrap:wrap;margin:10px 0\">' +\n      '<input id=\"lem-busca\" placeholder=\"Buscar nos lembretes...\" ' +\n      'style=\"flex:2;min-width:180px\">' +\n      '<button class=\"acao\" id=\"lem-nova\">Nova tarefa (CRM)</button>' +\n      '</div><div id=\"lem-corpo\"><p class=\"explica\">Carregando…</p>' +\n      '</div>';\n    document.getElementById('lem-nova').onclick =\n      () => abrir('tarefas_crm');\n    let r;\n    try { r = await ObjetoTelas.lembretes(); }\n    catch (e) {\n      document.getElementById('lem-corpo').innerHTML =\n        '<div class=\"trava\">Não consegui ler os lembretes: ' +\n        esc(e.message) + '</div>';\n      return;\n    }\n    const secoes = [\n      ['tarefas_vencidas', 'Tarefas vencidas', 'tarefas_crm',\n        'Abrir Tarefas CRM'],\n      ['tarefas_hoje', 'Tarefas de hoje', 'tarefas_crm',\n        'Abrir Tarefas CRM'],\n      ['tarefas_proximas', 'Próximas tarefas', 'tarefas_crm',\n        'Abrir Tarefas CRM'],\n      ['pedidos_abertos_antigos', 'Pedidos abertos há muito tempo',\n        'erp', 'Abrir ERP'],\n      ['estoque_baixo', 'Estoque baixo', 'produtos',\n        'Abrir Produtos'],\n      ['contas_vencendo', 'Contas vencendo', 'financeiro',\n        'Abrir Financeiro'],\n    ];\n    const desenhar = () => {\n      const busca = document.getElementById('lem-busca')\n        .value.toLowerCase();\n      document.getElementById('lem-corpo').innerHTML = secoes.map(\n        ([chave, titulo, alvo, rotulo]) => {\n          const itens = (Array.isArray(r[chave]) ? r[chave] : [])\n            .filter((x) => !busca ||\n              JSON.stringify(x).toLowerCase().includes(busca));\n          return '<h3>' + esc(titulo) + ' (' + itens.length + ') ' +\n            '<button class=\"secundario\" data-lem-alvo=\"' + alvo + '\">' +\n            esc(rotulo) + '</button></h3>' + tabelaGenerica(itens);\n        }).join('');\n      document.querySelectorAll('[data-lem-alvo]').forEach((b) => {\n        b.onclick = () => abrir(b.dataset.lemAlvo);\n      });\n    };\n    document.getElementById('lem-busca').oninput = desenhar;\n    desenhar();\n  },\n\n  async tarefas_crm() {\n    tela().innerHTML = cabecalho('Tarefas CRM — Motos03',\n      'Tarefas de relacionamento com clientes: o que fazer, para ' +\n      'quando e com quem. Salvar escreve na origem (crm_tasks). ' +\n      'Vencidas e de hoje também aparecem em Lembretes.') +\n      '<div id=\"tar-crud\"></div>';\n    await montarCrud({\n      tabela: 'crm_tasks', titulo: 'Tarefas CRM',\n      rotuloNovo: 'Nova tarefa',\n      colunas: [['Tarefa', (x) => '<strong>' + esc(x.title) +\n          '</strong>'],\n        ['Vencimento', (x) => fmtData(x.due_date)],\n        ['Estado', (x) => seloEstado(x.status)],\n        ['Contato (ID)', (x) => esc(x.contact_id ?? '—')],\n        ['Observações', (x) => esc(x.notes || '')]],\n      campos: [['title', 'Tarefa', 'texto', { obrigatorio: true }],\n        ['due_date', 'Vencimento', 'data'],\n        ['status', 'Estado', 'select', { opcoes: [\n          ['pending', 'pendente'], ['in_progress', 'em andamento'],\n          ['completed', 'concluída'], ['cancelled', 'cancelada']] }],\n        ['contact_id', 'ID do contato (opcional)', 'numero'],\n        ['notes', 'Observações', 'textarea']],\n      novo: { status: 'pending' },\n    }, 'tar-crud');\n  },\n});\n\nconst MENU = [['dashboard','Dashboard'],['lojas','Lojas'],['marketplaces','Marketplaces'],\n  ['produtos','Produtos'],['gestao','Gestão das Lojas'],\n  ['impostos','Impostos'],['custos','Custos e Margem'],['cupons','Cupons e Promoções'],\n  ['blog','Blog e Vídeos'],['seo','SEO'],['indicacoes','Indicações'],\n  ['concorrentes','Concorrentes'],['prospeccao','Prospecção'],['lembretes','Lembretes'],\n  ['tarefas_crm','Tarefas CRM'],['crm','CRM'],['erp','ERP'],['relatorio','Relatório semanal'],['financeiro','Financeiro'],['importacoes','Importações'],['assistente','Assistente IA'],['auditoria','Auditoria'],['backup','Backup'],['orquestrador','Orquestrador de Publicações'],['calendario','Calendário e Métricas'],\n  ['canais','Canais'],['contencao','Contenção'],['inbox','Inbox'],['manual','Vendas e Compras (manual)'],\n  ['configuracoes','Marca, Usuários e Atalhos'],['admin','Admin Configurações']];\n// Submenu por assunto (objeto MenuLateral): assuntos do Dinka01\n// (Principal, Comércio, Relacionamento, Canais & Operações, Gestão,\n// Sistema) com as telas Motos03 no assunto delas.\nconst MENU_GRUPOS = [\n  ['Principal', ['dashboard']],\n  ['Lojas e Marketplaces', ['lojas', 'marketplaces', 'produtos', 'gestao']],\n  ['Motos03', ['impostos', 'custos', 'cupons', 'blog', 'seo',\n    'indicacoes', 'concorrentes', 'prospeccao', 'lembretes',\n    'tarefas_crm']],\n  ['Operação', ['crm', 'erp', 'relatorio', 'financeiro',\n    'importacoes', 'manual']],\n  ['Publicações e Atendimento', ['orquestrador', 'calendario',\n    'canais', 'contencao', 'inbox']],\n  ['Sistema', ['assistente', 'auditoria', 'backup', 'configuracoes',\n    'admin']],\n];\nlet TELA_ATIVA = 'dashboard';\nlet MENU_ABERTOS = null;\ntry {\n  MENU_ABERTOS = JSON.parse(\n    localStorage.getItem('dinka02_menu_abertos') || 'null');\n} catch (e) { MENU_ABERTOS = null; }\nfunction grupoDaTela(id) {\n  const g = MENU_GRUPOS.find(([, telas]) => telas.includes(id));\n  return g ? g[0] : '';\n}\nfunction desenharMenu() {\n  const rotulos = Object.fromEntries(MENU);\n  const busca = (document.getElementById('menu-busca').value || '')\n    .toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '');\n  const semAcento = (t) => String(t).toLowerCase().normalize('NFD')\n    .replace(/[\\u0300-\\u036f]/g, '');\n  if (!Array.isArray(MENU_ABERTOS))\n    MENU_ABERTOS = [grupoDaTela(TELA_ATIVA) || 'Principal'];\n  const abertos = busca\n    ? MENU_GRUPOS.map(([g]) => g) : MENU_ABERTOS;\n  const grupos = MENU_GRUPOS.map(([grupo, telas]) => [grupo,\n    telas.filter((id) => !busca ||\n      semAcento(rotulos[id]).includes(busca) ||\n      semAcento(grupo).includes(busca))])\n    .filter(([, telas]) => telas.length);\n  document.getElementById('menu-grupos').innerHTML = grupos.length\n    ? grupos.map(([grupo, telas]) =>\n      '<div class=\"menu-grupo-bloco' +\n      (abertos.includes(grupo) ? ' aberto' : '') +\n      (telas.includes(TELA_ATIVA) ? ' com-ativa' : '') + '\">' +\n      '<button type=\"button\" class=\"menu-grupo-titulo\" ' +\n      'data-menu-grupo=\"' + esc(grupo) + '\" aria-expanded=\"' +\n      abertos.includes(grupo) + '\"><span>' + esc(grupo) + '</span>' +\n      '<span class=\"menu-chevron\" aria-hidden=\"true\">▾</span></button>' +\n      '<div class=\"menu-itens\">' + telas.map((id) =>\n        '<button type=\"button\" class=\"menu-item' +\n        (id === TELA_ATIVA ? ' ativo' : '') + '\" data-menu-tela=\"' +\n        esc(id) + '\" draggable=\"true\" title=\"Arraste para ' +\n        'Meus atalhos\">' + esc(rotulos[id]) + '</button>').join('') +\n      '</div></div>').join('')\n    : '<p class=\"menu-vazio\">Nenhuma tela com esse nome.</p>';\n  const caixa = document.getElementById('menu-grupos');\n  caixa.querySelectorAll('[data-menu-grupo]').forEach((b) => {\n    b.onclick = () => {\n      const grupo = b.dataset.menuGrupo;\n      MENU_ABERTOS = MENU_ABERTOS.includes(grupo)\n        ? MENU_ABERTOS.filter((g) => g !== grupo)\n        : MENU_ABERTOS.concat(grupo);\n      try {\n        localStorage.setItem('dinka02_menu_abertos',\n          JSON.stringify(MENU_ABERTOS));\n      } catch (e) { /* */ }\n      desenharMenu();\n    };\n  });\n  caixa.querySelectorAll('[data-menu-tela]').forEach((b) => {\n    b.onclick = () => abrir(b.dataset.menuTela);\n    b.addEventListener('dragstart', (ev) =>\n      ev.dataTransfer.setData('text/plain', b.dataset.menuTela));\n  });\n  const caminho = document.getElementById('caminho-tela');\n  if (caminho) caminho.innerHTML = esc(grupoDaTela(TELA_ATIVA)) +\n    ' › <strong>' + esc(rotulos[TELA_ATIVA] || TELA_ATIVA) + '</strong>';\n}\ndocument.getElementById('menu-busca').addEventListener('input',\n  desenharMenu);\nasync function abrir(id) {\n  TELA_ATIVA = id;\n  const grupo = grupoDaTela(id);\n  if (grupo && Array.isArray(MENU_ABERTOS) &&\n      !MENU_ABERTOS.includes(grupo)) MENU_ABERTOS.push(grupo);\n  desenharMenu();\n  desenharAtalhos();\n  try { await TELAS[id](); } catch (e) { Mensagem.erro(e.message); }\n}\ndesenharMenu();\nfetch('/api/versao').then((r) => r.json()).then((d) => {\n  if (d.versao) document.getElementById('selo-versao').textContent = 'v' + d.versao;\n}).catch(() => { MODO_DEMO = true; document.getElementById('selo-modo').hidden = false; });\ndocument.getElementById('botao-notificacoes').onclick = () => abrir('configuracoes');\nasync function atualizarModo() {\n  try {\n    const modo = await Transporte.chamar('/api/modo');\n    const ativo = !!sessionStorage.getItem('acesso_desenvolvimento');\n    document.getElementById('acesso-direto').hidden =\n      !modo.acessoDireto || ativo;\n    document.getElementById('selo-desenvolvimento').hidden =\n      !(modo.acessoDireto && ativo);\n    if (modo.producao) sessionStorage.removeItem('acesso_desenvolvimento');\n  } catch (e) { /* sem API */ }\n}\ndocument.getElementById('acesso-direto').onclick = async () => {\n  try {\n    const r = await Transporte.chamar('/api/acesso-direto',\n      { method: 'POST', body: '{}' });\n    sessionStorage.setItem('acesso_desenvolvimento', r.acesso);\n    Mensagem.ok(r.mensagem || 'Acesso direto liberado.');\n    atualizarModo(); atualizarCabecalhoConta();\n    garantirAcessoDireto().then(() =>\n  abrir(location.pathname.startsWith('/admin') ? 'admin' : 'dashboard'));\n  } catch (e) { Mensagem.erro(e.message); }\n};\naplicarMarca(); atualizarCabecalhoConta();\ngarantirAcessoDireto().then(() => { atualizarModo(); atualizarCabecalhoConta(); });\ncarregarAtalhos();\nabrir(location.pathname.startsWith('/admin') ? 'admin' : 'dashboard');\n</script>\n<script>\n// Olhinho mostrar/ocultar senha — padrão Renato (27/12/2026):\n// todo campo de senha (login, token Admin, chave A–F, credencial)\n// ganha um botão de olho ao lado para conferir o que foi digitado/\n// colado. Mostra só o que a pessoa acabou de digitar na caixa —\n// valor já salvo nunca volta do servidor, então nunca aparece aqui.\n//\n// Uso: incluir este script na página (ou embutir o código) e pronto:\n// ele liga sozinho, inclusive em campos criados depois (telas que\n// desenham formulários por JavaScript), via MutationObserver.\n// Manual: window.Olhinho.ligar(raizOpcional).\n(function () {\n  'use strict';\n  var OLHO = '<svg viewBox=\"0 0 24 24\" width=\"18\" height=\"18\" fill=\"none\" ' +\n    'stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" ' +\n    'stroke-linejoin=\"round\" aria-hidden=\"true\">' +\n    '<path d=\"M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z\"/>' +\n    '<circle cx=\"12\" cy=\"12\" r=\"3\"/></svg>';\n  var OLHO_FECHADO = '<svg viewBox=\"0 0 24 24\" width=\"18\" height=\"18\" ' +\n    'fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" ' +\n    'stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\">' +\n    '<path d=\"M17.94 17.94A10.6 10.6 0 0 1 12 19c-7 0-11-7-11-7a17.6 ' +\n    '17.6 0 0 1 4.06-4.94M9.9 4.24A9.5 9.5 0 0 1 12 5c7 0 11 7 11 7a17.7 ' +\n    '17.7 0 0 1-2.16 3.19M14.12 14.12A3 3 0 1 1 9.88 9.88\"/>' +\n    '<line x1=\"1\" y1=\"1\" x2=\"23\" y2=\"23\"/></svg>';\n\n  function estilo() {\n    if (document.getElementById('olhinho-estilo')) return;\n    var s = document.createElement('style');\n    s.id = 'olhinho-estilo';\n    s.textContent =\n      '.campo-senha{position:relative;display:block;flex:1}' +\n      '.campo-senha>input{width:100%;box-sizing:border-box;padding-right:42px}' +\n      '.olhinho{position:absolute;right:4px;top:50%;transform:translateY(-50%);' +\n      'background:none;border:0;cursor:pointer;padding:6px;line-height:0;' +\n      'color:inherit;opacity:.75;border-radius:6px}' +\n      '.olhinho:hover{opacity:1}';\n    document.head.appendChild(s);\n  }\n\n  function ligarUm(campo) {\n    if (!campo || campo.dataset.olhinho) return;\n    campo.dataset.olhinho = '1';\n    estilo();\n    var caixa = document.createElement('span');\n    caixa.className = 'campo-senha';\n    campo.parentNode.insertBefore(caixa, campo);\n    caixa.appendChild(campo);\n    var botao = document.createElement('button');\n    botao.type = 'button';\n    botao.className = 'olhinho';\n    botao.innerHTML = OLHO;\n    botao.title = 'Mostrar senha';\n    botao.setAttribute('aria-label', 'Mostrar senha');\n    botao.onclick = function () {\n      var mostrar = campo.type === 'password';\n      campo.type = mostrar ? 'text' : 'password';\n      botao.innerHTML = mostrar ? OLHO_FECHADO : OLHO;\n      botao.title = mostrar ? 'Ocultar senha' : 'Mostrar senha';\n      botao.setAttribute('aria-label', botao.title);\n      campo.focus();\n    };\n    caixa.appendChild(botao);\n  }\n\n  function ligar(raiz) {\n    (raiz || document).querySelectorAll('input[type=\"password\"]')\n      .forEach(ligarUm);\n  }\n\n  function iniciar() {\n    ligar(document);\n    new MutationObserver(function () { ligar(document); })\n      .observe(document.body, { childList: true, subtree: true });\n  }\n  if (document.readyState === 'loading')\n    document.addEventListener('DOMContentLoaded', iniciar);\n  else iniciar();\n\n  window.Olhinho = { ligar: ligar };\n})();\n\n</script>\n</body>\n</html>\n";
const __api = __generica.criarApiGenerica(Object.assign({}, __config, { objetos: __objetos.objetos }), { criarApi: __nucleo.criarApi, criarConfigurar: __configurar.criarConfigurar, lojaSql: __configurar.lojaSql, sqlNeon: __neon.sqlNeon, criarAcesso: __acessoMod.criarAcesso });
const __cfg = __configurar.criarConfigurar({ loja: __configurar.lojaSql(__neon.sqlNeon), workerNome: __config.servico });
const __acesso = __acessoMod.criarAcesso({ loja: __configurar.lojaSql(__neon.sqlNeon), configurar: __cfg });
const __d02 = __dinka02.criarDinka02({ sqlNeon: __neon.sqlNeon, orquestrador: __orq, sincronizar: __sinc, catalogo: __catalogo });
const __inboxApi = __inbox.criarInbox({ sql: __neon.sqlNeon });
const __calApi = __calendario.criarCalendario({ sql: __neon.sqlNeon });
const __erpApi = __erp.criarErp({ sql: __neon.sqlNeon });
const __gestaoApi = __gestao.criarGestao({ sql: __neon.sqlNeon });
const __backupApi = __backup.criarBackup({ sql: __neon.sqlNeon, servico: __config.servico, versao: __config.versao, caminhoBase: "/api/dinka02/backup", exigirAdmin: (req, env) => { if (!env.ADMIN_TOKEN) throw Object.assign(new Error("ADMIN_TOKEN não configurado no servidor; backup desligado"), { status: 503 }); const cab = req.headers.get("x-admin-token") || (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""); if (!cab || cab !== env.ADMIN_TOKEN) throw Object.assign(new Error("Backup exige Admin: em desenvolvimento a tela abre sozinha com acesso direto; em produção, cole o token do Admin (letra A)."), { status: 401 }); }, auditar: async (env, acao, detalhe) => { await __neon.sqlNeon(env, "insert into auditoria (acao, detalhe) values ($1,$2)", [acao, detalhe || ""]); }, codigo: { repo: "linkportal/Dinka", branch: "main" } });
const __contencaoApi = __contencao.criarContencao({ sql: __neon.sqlNeon });
const __inventarioLojasApi = __inventarioLojas.criarInventarioLojas({ sql: __neon.sqlNeon });
const __contaApi = __conta.criarConta({ sql: __neon.sqlNeon, acesso: __acesso });
const __mktApi = __marketplaces.criarMarketplaces({ sql: __neon.sqlNeon });
const __anunciosMktApi = __anunciosMkt.criarAnunciosMarketplace({ sql: __neon.sqlNeon, estadoCanais: (env) => __mktApi.estado(env) });
const __relApi = __relatorio.criarRelatorio({ sql: __neon.sqlNeon });
const __gestaoLojasApi = __gestaoLojas.criarGestaoLojas({ sql: __neon.sqlNeon });
const __gestaoOutrasApi = __gestaoOutras.criarGestaoOutrasLojas({ sql: __neon.sqlNeon, produtosVerificadosCasa: __sinc.PRODUTOS_LOGZZ_VERIFICADOS });
const __produtosDiaApi = __produtosDia.criarProdutosDia({ sql: __neon.sqlNeon });
const __telasMotosApi = __telasMotos.criarTelasMotos({ sql: __neon.sqlNeon });
export default { async fetch(reqOriginal, env) {
  const req = await __acesso.traduzirDesenvolvimento(reqOriginal, env, ["/api/configurar", "/api/modo", "/api/acesso-direto", "/api/dados", "/api/objeto", "/api/dinka02/redefinir-senha", "/api/dinka02/usuarios", "/api/dinka02/trocar-senha"]);
  const caminho = new URL(req.url).pathname;
  if (caminho === "/api/modo" || caminho === "/api/acesso-direto") { const rModo = await __acesso.tratar(req, env, { autenticadoReal: async (r2, env2) => { const u = await __contaApi.usuarioDaSessao(r2, env2).catch(() => null); return Boolean(u && u.perfil === "admin"); } }); if (rModo) return rModo; }
  let r = await __cfg.tratar(req, env); if (r) return r;
  r = await __calApi.tratar(req, env); if (r) return r;
  r = await __erpApi.tratar(req, env); if (r) return r;
  r = await __contencaoApi.tratar(req, env); if (r) return r;
  r = await __inventarioLojasApi.tratar(req, env); if (r) return r;
  r = await __backupApi.tratar(req, env); if (r) return r;
  r = await __gestaoApi.tratar(req, env); if (r) return r;
  r = await __contaApi.tratar(req, env); if (r) return r;
  r = await __mktApi.tratar(req, env); if (r) return r;
  r = await __anunciosMktApi.tratar(req, env); if (r) return r;
  r = await __relApi.tratar(req, env); if (r) return r;
  r = await __gestaoLojasApi.tratar(req, env); if (r) return r;
  r = await __gestaoOutrasApi.tratar(req, env); if (r) return r;
  r = await __produtosDiaApi.tratar(req, env); if (r) return r;
  r = await __telasMotosApi.tratar(req, env); if (r) return r;
  r = await __d02.tratar(req, env); if (r) return r;
  r = await __inboxApi.tratar(req, env); if (r) return r;
  if (caminho.startsWith('/api/')) return __api.tratar(req, env);
  return new Response(__pagina, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
} };
