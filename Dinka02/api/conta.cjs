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

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { criarConta, SQL_CONTA, TELAS, ATALHOS_PADRAO,
    MARCA_PADRAO, ESTADOS_VENDA, ESTADOS_COMPRA, validarMarca,
    validarAtalhos, validarSettings, validarUsuario, validarVenda,
    validarCompra, validarCategoria, validarContato, normalizarTelefone,
    novaSenhaHash, conferirSenhaHash };
}
