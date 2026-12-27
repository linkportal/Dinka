// Dinka01 (antes Nexo) — API na nuvem sobre Neon Postgres.
// Mesmas rotas do servidor local original (server/api.js), sem SQLite:
// login/sessão, bootstrap, state com revisão+409, reset, auditoria,
// usuários e troca de senha. Senhas novas com PBKDF2-SHA256 (WebCrypto,
// igual no Node e no Worker). Usuário migrado do SQLite cuja senha era
// a padrão antiga entra com senha_precisa_trocar: a senha antiga NÃO
// vale na nuvem; a nova é definida com o token Admin (letra A) em
// POST /api/redefinir-senha. Nenhuma senha padrão existe neste código.
'use strict';

const CONFIG = { servico: 'dinka01', versao: '1.2.1' };
const COLECOES = ['shortcuts', 'notifications', 'categories', 'products',
  'contacts', 'sales', 'purchases', 'conversations', 'channels',
  'marketplaces', 'imports', 'transactions'];
const COOKIE = 'dinka01_session';
const SESSAO_MS = 7 * 24 * 60 * 60 * 1000;

function criarDinka01(deps) {
  const sql = deps.sqlNeon;
  const seed = deps.seed || {};
  // Acesso direto de desenvolvimento + interruptor de produção
  // (padrão 27/12/2026, api/acesso.cjs do framework-renato).
  const acesso = deps.acesso || null;
  // Backup padrão (Motos03): api/backup.cjs + zip do código embutido.
  const criarBackup = deps.criarBackup || null;
  const montarZip = deps.montarZip || null;
  const fonteCodigo = deps.fonteCodigo || null;

  function json(status, corpo, extra) {
    return new Response(JSON.stringify(corpo), {
      status,
      headers: Object.assign({
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token, X-Requested-With',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      }, extra || {}),
    });
  }
  const erro = (status, msg) => Object.assign(new Error(msg), { status });

  // ---- senha PBKDF2 (WebCrypto) ----
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function derivar(senha, salt, iteracoes) {
    const chave = await crypto.subtle.importKey('raw',
      new TextEncoder().encode(String(senha)), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations: iteracoes, hash: 'SHA-256' }, chave, 256);
    return new Uint8Array(bits);
  }
  async function novaSenha(senha) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await derivar(senha, salt, 100000);
    return 'pbkdf2$100000$' + b64(salt) + '$' + b64(hash);
  }
  async function conferirSenha(usuario, senha) {
    if (!usuario || !usuario.hash || !String(usuario.hash).startsWith('pbkdf2$'))
      return false;
    const [, iter, saltB64, hashB64] = String(usuario.hash).split('$');
    const calc = await derivar(senha, deB64(saltB64), parseInt(iter, 10) || 100000);
    const esperado = deB64(hashB64);
    if (calc.length !== esperado.length) return false;
    let dif = 0;
    for (let i = 0; i < calc.length; i++) dif |= calc[i] ^ esperado[i];
    return dif === 0;
  }
  async function sha256(texto) {
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
    return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  function tokenAleatorio() {
    return [...crypto.getRandomValues(new Uint8Array(32))]
      .map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  function cookies(req) {
    const out = {};
    for (const parte of (req.headers.get('cookie') || '').split(';')) {
      const i = parte.indexOf('=');
      if (i > 0) out[parte.slice(0, i).trim()] = decodeURIComponent(parte.slice(i + 1).trim());
    }
    return out;
  }
  const publico = (u) => ({ id: Number(u.id), name: u.name, email: u.email,
    role: u.role, desenvolvimento: Boolean(u.desenvolvimento) });

  async function usuarioRealDaSessao(req, env) {
    const token = cookies(req)[COOKIE];
    if (!token || !env.DATABASE_URL) return null;
    const rows = await sql(env,
      `select u.id, u.name, u.email, u.role, u.active
         from sessions s join users u on u.id = s.user_id
        where s.token_hash = $1 and s.expires_at > $2`,
      [await sha256(token), Date.now()]);
    const u = rows[0];
    return u && u.active ? u : null;
  }
  // Sessão de verdade ou, em desenvolvimento, o passe de acesso
  // direto como Admin sintético. Em produção o passe não vale.
  async function usuarioDaSessao(req, env) {
    const real = await usuarioRealDaSessao(req, env);
    if (real) return real;
    if (acesso && await acesso.ehDesenvolvimento(req, env).catch(() => false))
      return { id: 0, name: 'Desenvolvimento', email: '', role: 'admin',
        active: true, desenvolvimento: true };
    return null;
  }
  // Rotas que a sessão de desenvolvimento nunca faz: exigem senha/
  // token real (segredo não enfraquece, ninguém trava o Renato fora).
  function barrarDesenvolvimento(usuario, oQue) {
    if (usuario && usuario.desenvolvimento)
      throw erro(403, oQue + ' exige login com senha ou token Admin ' +
        '(letra A) — o acesso direto de desenvolvimento não faz isso.');
  }
  async function auditar(env, usuario, action, detail) {
    try {
      await sql(env,
        'insert into audit (user_id, user_name, action, detail) values ($1,$2,$3,$4)',
        [usuario ? usuario.id : null, usuario ? usuario.name : 'Sistema',
         action, detail || '']);
    } catch { /* auditoria nunca derruba a operação */ }
  }
  async function todosDados(env) {
    const rows = await sql(env, `
      select
        (select coalesce(jsonb_object_agg(chave, valor), '{}'::jsonb) from meta) as meta,
        (select coalesce(jsonb_agg(jsonb_build_object(
           'collection', collection, 'id', id, 'data', data) order by collection, id),
           '[]'::jsonb) from records) as registros`, []);
    const meta = (rows[0] && rows[0].meta) || {};
    const resultado = { seq: Number(meta.seq) || seed.seq || 200 };
    for (const nome of COLECOES) resultado[nome] = [];
    for (const r of (rows[0] && rows[0].registros) || [])
      if (resultado[r.collection]) resultado[r.collection].push(r.data);
    if (meta.brand) {
      try { resultado.brand = JSON.parse(meta.brand); } catch { /* ignora */ }
    }
    return { dados: resultado, revisao: Number(meta.revision) || 1 };
  }
  async function gravarEstado(env, dados) {
    const linhas = [];
    for (const nome of COLECOES) {
      const itens = Array.isArray(dados[nome]) ? dados[nome] : [];
      itens.forEach((item, indice) => {
        const objeto = item && typeof item === 'object' && !Array.isArray(item);
        const id = objeto && Number.isFinite(Number(item.id))
          ? Number(item.id) : indice + 1;
        linhas.push({ collection: nome, id,
          data: objeto ? Object.assign({}, item, { id }) : item });
      });
    }
    await sql(env, `
      with entrada as (
        select collection, id, data
          from jsonb_to_recordset($1::jsonb)
            as x(collection text, id bigint, data jsonb)),
      removidos as (
        delete from records r
         where r.collection = any($2::text[])
           and not exists (select 1 from entrada e
                            where e.collection = r.collection and e.id = r.id)
        returning 1),
      gravados as (
        insert into records (collection, id, data)
        select collection, id, data from entrada
        on conflict (collection, id) do update set data = excluded.data
        returning 1)
      select (select count(*) from gravados)::int as gravados`,
      [JSON.stringify(linhas), '{' + COLECOES.join(',') + '}']);
    await sql(env,
      `insert into meta (chave, valor) values ('seq', $1)
       on conflict (chave) do update set valor = excluded.valor`,
      [String(Number(dados.seq) || seed.seq || 200)]);
    if (dados.brand)
      await sql(env,
        `insert into meta (chave, valor) values ('brand', $1)
         on conflict (chave) do update set valor = excluded.valor`,
        [JSON.stringify(dados.brand)]);
  }
  function ehTokenAdmin(req, env) {
    if (!env.ADMIN_TOKEN) return false;
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    return cab !== '' && cab === env.ADMIN_TOKEN;
  }

  async function tratar(req, env) {
    const url = new URL(req.url);
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    if (!caminho.startsWith('/api/')) return null;
    const metodo = req.method;
    try {
      if (metodo === 'OPTIONS') return json(204, {});
      if (caminho === '/api/versao')
        return json(200, { versao: CONFIG.versao, servico: CONFIG.servico });
      if (caminho === '/api/health') {
        let banco = 'sem DATABASE_URL';
        let contagens = null;
        if (env.DATABASE_URL) {
          try {
            const rows = await sql(env, `
              select (select count(*) from records)::int as registros,
                     (select count(*) from users)::int as usuarios,
                     (select count(*) from audit)::int as auditoria,
                     (select valor from meta where chave='revision') as revisao`, []);
            banco = 'neon conectado';
            contagens = rows[0];
          } catch (e) { banco = 'erro: ' + e.message; }
        }
        return json(200, { ok: true, versao: CONFIG.versao, database: banco,
          escrita: env.ADMIN_TOKEN ? 'com token Admin' : 'desligada (sem ADMIN_TOKEN)',
          contagens });
      }

      if (acesso && (caminho === '/api/modo' ||
          caminho === '/api/acesso-direto')) {
        const rModo = await acesso.tratar(req, env, {
          autenticadoReal: async (r2, env2) => {
            const u = await usuarioRealDaSessao(r2, env2);
            return Boolean(u && u.role === 'admin');
          } });
        if (rModo) return rModo;
      }

      const corpo = metodo === 'GET' ? {} : await req.json().catch(() => ({}));

      if (caminho === '/api/login' && metodo === 'POST') {
        const rows = await sql(env,
          'select * from users where email = $1',
          [String(corpo.email || '').toLowerCase()]);
        const achado = rows[0];
        if (achado && achado.senha_precisa_trocar)
          throw erro(403, 'Primeiro acesso na nuvem: a senha antiga do ' +
            'computador não vale aqui. Defina uma nova senha com o token ' +
            'Admin (letra A) pela tela de redefinição, ou peça ao Muse.');
        if (!achado || !(await conferirSenha(achado, corpo.password || '')))
          throw erro(401, 'E-mail ou senha incorretos.');
        if (!achado.active) throw erro(403, 'Usuário desativado.');
        const token = tokenAleatorio();
        await sql(env,
          'insert into sessions (token_hash, user_id, expires_at) values ($1,$2,$3)',
          [await sha256(token), achado.id, Date.now() + SESSAO_MS]);
        await auditar(env, achado, 'auth.login', 'Entrada no sistema (nuvem)');
        const seguro = url.protocol === 'https:' ? '; Secure' : '';
        return json(200, { user: publico(achado) }, {
          'Set-Cookie': COOKIE + '=' + token +
            '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
            Math.floor(SESSAO_MS / 1000) + seguro });
      }

      // Redefinir senha com o token Admin (letra A) — sem senha padrão.
      if (caminho === '/api/redefinir-senha' && metodo === 'POST') {
        if (!ehTokenAdmin(req, env))
          throw erro(401, 'Token Admin (letra A) ausente ou inválido');
        if (!corpo.email || String(corpo.nova_senha || '').length < 8)
          throw erro(400, 'Informe e-mail e nova senha com ao menos 8 caracteres');
        const rows = await sql(env,
          `update users set hash = $2, salt = '', senha_precisa_trocar = false
            where email = $1 returning id, name, email, role`,
          [String(corpo.email).toLowerCase(), await novaSenha(corpo.nova_senha)]);
        if (!rows.length) throw erro(404, 'Usuário não encontrado: ' + corpo.email);
        await sql(env, 'delete from sessions where user_id = $1', [rows[0].id]);
        await auditar(env, rows[0], 'auth.password.reset',
          'Senha redefinida com token Admin');
        return json(200, { ok: true, user: publico(rows[0]),
          mensagem: 'Senha definida. Entre pela tela de login.' });
      }

      const usuario = await usuarioDaSessao(req, env);

      if (caminho === '/api/logout' && metodo === 'POST') {
        if (usuario) await auditar(env, usuario, 'auth.logout', 'Saída do sistema');
        const token = cookies(req)[COOKIE];
        if (token)
          await sql(env, 'delete from sessions where token_hash = $1',
            [await sha256(token)]);
        return json(200, { ok: true }, {
          'Set-Cookie': COOKIE + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
      }
      if (caminho === '/api/me' && metodo === 'GET')
        return usuario ? json(200, { user: publico(usuario) })
          : json(401, { error: 'Não autenticado.' });

      if (!usuario) throw erro(401, 'Não autenticado.');
      if (['POST', 'PUT', 'DELETE'].includes(metodo) &&
          req.headers.get('x-requested-with') !== 'XMLHttpRequest')
        throw erro(403, 'Requisição não autorizada (CSRF).');

      // Backup padrão: todas as tabelas de dados (menos configurar/
      // users/sessions), restaurar por id sem apagar, aviso 7 dias.
      // Admin de verdade ou acesso direto de desenvolvimento.
      if (caminho === '/api/admin/backup' && metodo === 'POST') {
        if (usuario.role !== 'admin')
          throw erro(403, 'Backup exige administrador.');
        if (!criarBackup) throw erro(501, 'Backup não montado neste servidor.');
        const bk = criarBackup({ app: 'dinka01',
          sql: (q, params) => sql(env, q, params || []) });
        const r = await bk.acao(corpo);
        await auditar(env, usuario, 'backup.' + (corpo.action || '?'),
          r.total_rows !== undefined
            ? r.total_tables + ' tabelas, ' + r.total_rows + ' registros' : '');
        return json(200, r);
      }
      if (caminho === '/api/admin/backup-codigo' && metodo === 'GET') {
        if (usuario.role !== 'admin')
          throw erro(403, 'Backup do código exige administrador.');
        if (!montarZip || !fonteCodigo)
          throw erro(501, 'Código-fonte não embutido neste servidor.');
        const arquivos = Object.entries(fonteCodigo)
          .map(([nome, conteudo]) => ({ nome, conteudo }));
        return new Response(montarZip(arquivos), { headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': 'attachment; filename="dinka01-codigo-v' +
            CONFIG.versao + '.zip"' } });
      }
      if (caminho === '/api/bootstrap' && metodo === 'GET') {
        const { dados, revisao } = await todosDados(env);
        return json(200, { user: publico(usuario), data: dados, revision: revisao });
      }
      if (caminho === '/api/audit' && metodo === 'GET') {
        if (usuario.role !== 'admin')
          throw erro(403, 'Acesso restrito a administradores.');
        const limite = Math.min(Math.max(
          Number(url.searchParams.get('limit')) || 200, 1), 500);
        const prefixo = url.searchParams.get('prefix') || '';
        const rows = await sql(env,
          `select id, at, user_id, user_name, action, detail from audit
            where action like $1 order by id desc limit $2`,
          [prefixo + '%', limite]);
        return json(200, { entries: rows.map((r) => Object.assign({}, r, {
          id: Number(r.id),
          at: new Date(r.at).toISOString() })) });
      }
      if (caminho === '/api/state' && metodo === 'POST') {
        if (!corpo || typeof corpo !== 'object' || !Array.isArray(corpo.products))
          throw erro(400, 'Estrutura de dados inválida.');
        const atual = await sql(env,
          "select valor from meta where chave = 'revision'", []);
        const revisaoAtual = Number(atual[0] && atual[0].valor) || 1;
        if (Number(corpo.revision) !== revisaoAtual) {
          const { dados } = await todosDados(env);
          return json(409, {
            error: 'Outro usuário alterou os dados. Os dados mais recentes foram carregados.',
            revision: revisaoAtual, data: dados });
        }
        await gravarEstado(env, corpo);
        const nova = revisaoAtual + 1;
        await sql(env,
          `insert into meta (chave, valor) values ('revision', $1)
           on conflict (chave) do update set valor = excluded.valor`,
          [String(nova)]);
        const contagens = COLECOES.map((n) =>
          n + '=' + (Array.isArray(corpo[n]) ? corpo[n].length : 0)).join(' ');
        await auditar(env, usuario, 'data.save', contagens);
        return json(200, { ok: true, revision: nova,
          savedAt: new Date().toISOString() });
      }
      if (caminho === '/api/reset' && metodo === 'POST') {
        barrarDesenvolvimento(usuario, 'Restaurar a demonstração');
        if (usuario.role !== 'admin')
          throw erro(403, 'Restaurar a demonstração exige administrador.');
        await gravarEstado(env, JSON.parse(JSON.stringify(seed)));
        const atual = await sql(env,
          "select valor from meta where chave = 'revision'", []);
        const nova = (Number(atual[0] && atual[0].valor) || 1) + 1;
        await sql(env,
          `insert into meta (chave, valor) values ('revision', $1)
           on conflict (chave) do update set valor = excluded.valor`,
          [String(nova)]);
        await auditar(env, usuario, 'data.reset',
          'Dados restaurados para a demonstração');
        const { dados } = await todosDados(env);
        return json(200, { ok: true, data: dados, revision: nova });
      }
      if (caminho === '/api/change-password' && metodo === 'POST') {
        barrarDesenvolvimento(usuario, 'Trocar senha');
        const rows = await sql(env, 'select * from users where id = $1', [usuario.id]);
        if (!(await conferirSenha(rows[0], corpo.current || '')))
          throw erro(400, 'Senha atual incorreta.');
        if (String(corpo.password || '').length < 8)
          throw erro(400, 'A nova senha deve ter ao menos 8 caracteres.');
        await sql(env,
          `update users set hash = $2, salt = '', senha_precisa_trocar = false
            where id = $1`,
          [usuario.id, await novaSenha(corpo.password)]);
        await auditar(env, usuario, 'auth.password', 'Senha alterada');
        return json(200, { ok: true });
      }

      const mUsuarios = caminho.match(/^\/api\/users(?:\/(\d+))?$/);
      if (mUsuarios) {
        barrarDesenvolvimento(usuario, 'Gerenciar usuários');
        if (usuario.role !== 'admin')
          throw erro(403, 'Acesso restrito a administradores.');
        const id = mUsuarios[1] ? Number(mUsuarios[1]) : null;
        if (metodo === 'GET' && !id) {
          const rows = await sql(env,
            `select id, name, email, role, active, created_at
               from users order by id`, []);
          return json(200, { users: rows.map((u) => Object.assign({}, u,
            { id: Number(u.id), active: !!u.active })) });
        }
        if (metodo === 'POST' && !id) {
          if (!corpo.name || !corpo.email || !corpo.password)
            throw erro(400, 'Nome, e-mail e senha são obrigatórios.');
          if (String(corpo.password).length < 8)
            throw erro(400, 'Senha muito curta (mínimo 8 caracteres).');
          const existe = await sql(env,
            'select id from users where email = $1',
            [String(corpo.email).toLowerCase()]);
          if (existe.length) throw erro(409, 'E-mail já cadastrado.');
          const rows = await sql(env,
            `insert into users (name, email, salt, hash, role, active)
             values ($1,$2,'',$3,$4,$5)
             returning id, name, email, role, active, created_at`,
            [corpo.name, String(corpo.email).toLowerCase(),
             await novaSenha(corpo.password),
             corpo.role === 'admin' ? 'admin' : 'user', corpo.active !== false]);
          await auditar(env, usuario, 'user.create',
            rows[0].email + ' (' + rows[0].role + ')');
          return json(201, { user: Object.assign({}, rows[0],
            { id: Number(rows[0].id), active: !!rows[0].active }) });
        }
        if (metodo === 'PUT' && id) {
          const sets = [];
          const params = [id];
          const por = (coluna, valor) => {
            params.push(valor); sets.push(coluna + ' = $' + params.length);
          };
          if (corpo.name !== undefined) por('name', String(corpo.name).slice(0, 120));
          if (corpo.email !== undefined) {
            const outro = await sql(env,
              'select id from users where email = $1 and id <> $2',
              [String(corpo.email).toLowerCase(), id]);
            if (outro.length) throw erro(409, 'E-mail já cadastrado.');
            por('email', String(corpo.email).toLowerCase());
          }
          if (corpo.role !== undefined)
            por('role', corpo.role === 'admin' ? 'admin' : 'user');
          if (corpo.active !== undefined) por('active', !!corpo.active);
          if (corpo.password) {
            if (String(corpo.password).length < 8)
              throw erro(400, 'Senha muito curta (mínimo 8 caracteres).');
            por('hash', await novaSenha(corpo.password));
            por('salt', '');
            por('senha_precisa_trocar', false);
          }
          if (!sets.length) throw erro(400, 'Nada para atualizar.');
          const rows = await sql(env,
            'update users set ' + sets.join(', ') +
            ' where id = $1 returning id, name, email, role, active, created_at',
            params);
          if (!rows.length) throw erro(404, 'Usuário não encontrado.');
          await auditar(env, usuario, 'user.update',
            rows[0].email + ' — ' + Object.keys(corpo).join(', '));
          return json(200, { user: Object.assign({}, rows[0],
            { id: Number(rows[0].id), active: !!rows[0].active }) });
        }
        if (metodo === 'DELETE' && id) {
          if (id === Number(usuario.id))
            throw erro(400, 'Você não pode excluir a si mesmo.');
          await sql(env, 'delete from sessions where user_id = $1', [id]);
          await sql(env, 'delete from users where id = $1', [id]);
          await auditar(env, usuario, 'user.delete',
            'Usuário #' + id + ' removido');
          return json(200, { ok: true });
        }
      }
      return json(404, { error: 'Rota não encontrada.' });
    } catch (e) {
      return json(e.status || 500, { error: e.message || 'Erro interno' });
    }
  }

  return { tratar, usuarioDaSessao, CONFIG, COLECOES };
}

if (typeof module !== 'undefined' && module.exports)
  module.exports = { criarDinka01, CONFIG, COLECOES };
