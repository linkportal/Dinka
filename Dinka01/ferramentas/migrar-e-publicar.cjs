#!/usr/bin/env node
// Migra o SQLite local do Dinka01 (data/nexo.db na cópia de trabalho)
// para o Neon próprio "dinka01" preservando ids, preenche a
// Configurar A–F, publica o Worker "dinka01" e verifica ao vivo.
// Idempotente. Nenhum valor de chave/senha é impresso ou gravado em
// arquivo: valores vivem só em memória e na configurar criptografada.
// Sessões do SQLite NÃO são migradas (segurança: login novo na nuvem).
// Usuário cuja senha ainda era a padrão antiga entra marcado
// senha_precisa_trocar — a senha antiga não vale na nuvem.
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const { criptografar, descriptografar } = require('../api/configurar.cjs');
const { sqlNeon } = require('../api/neon.cjs');

const RAIZ = path.join(__dirname, '..');
const SQLITE = process.env.DINKA01_SQLITE ||
  path.join(RAIZ, '..', 'Dinka01-original', 'data', 'nexo.db');
const NEON_AJUDANTE = path.join(RAIZ, '..', 'framework-renato',
  'ferramentas', 'neon-conector.py');
const PASTA_BACKUP =
  'C:\\Dados\\OneDrive\\Codigo\\MeuCodigo\\Dinka\\Dinka01\\_Bak';

function neonApi(metodo, caminho, corpo) {
  const r = spawnSync('python3', [NEON_AJUDANTE], {
    input: JSON.stringify({ metodo, caminho, corpo }),
    encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
  let saida = null;
  try { saida = JSON.parse(r.stdout); } catch { /* abaixo */ }
  if (!saida) throw new Error('conector Neon não respondeu (' + r.status + ')');
  if (saida.status >= 400)
    throw Object.assign(new Error((saida.dados && saida.dados.erro) ||
      ('Neon HTTP ' + saida.status)), { status: saida.status });
  return saida.dados;
}
async function neonComEspera(fn) {
  let ultimo;
  for (let i = 0; i < 24; i++) {
    try { return await fn(); } catch (e) {
      ultimo = e;
      if (!/conflicting operations|running operations|provision/i.test(e.message))
        throw e;
      await new Promise((res) => setTimeout(res, 5000));
    }
  }
  throw ultimo;
}
async function uriDoBanco(projetoId, branchId, banco) {
  const q = '?branch_id=' + encodeURIComponent(branchId) +
    '&database_name=' + encodeURIComponent(banco.name) +
    '&role_name=' + encodeURIComponent(banco.owner_name || 'neondb_owner');
  const d = neonApi('GET', '/projects/' + projetoId + '/connection_uri' + q);
  if (!d.uri) throw new Error('Neon não devolveu connection string');
  return d.uri;
}
async function projetoEBanco(nomeProjeto, nomeBanco, criar) {
  const lista = neonApi('GET', '/projects?limit=100');
  let projeto = (lista.projects || []).find(
    (p) => String(p.name).toLowerCase() === nomeProjeto.toLowerCase());
  let criado = false;
  if (!projeto) {
    if (!criar) throw new Error('projeto Neon não encontrado: ' + nomeProjeto);
    const r = await neonComEspera(() =>
      neonApi('POST', '/projects', { project: { name: nomeProjeto } }));
    projeto = r.project;
    criado = true;
  }
  const branches = (await neonComEspera(() =>
    neonApi('GET', '/projects/' + projeto.id + '/branches'))).branches || [];
  const branch = branches.find((b) => b.primary) || branches[0];
  let bancos = (await neonComEspera(() => neonApi('GET',
    '/projects/' + projeto.id + '/branches/' + branch.id + '/databases'))
    ).databases || [];
  let banco = bancos.find((b) => b.name === nomeBanco);
  if (!banco) {
    if (!criar) banco = bancos[0];
    else {
      const dono = (bancos[0] && bancos[0].owner_name) || 'neondb_owner';
      await neonComEspera(() => neonApi('POST',
        '/projects/' + projeto.id + '/branches/' + branch.id + '/databases',
        { database: { name: nomeBanco, owner_name: dono } }));
      banco = { name: nomeBanco, owner_name: dono };
    }
  }
  const uri = await uriDoBanco(projeto.id, branch.id, banco);
  return { projeto, branch, banco, uri, criado };
}
async function lerConfigurar(uri) {
  const rows = await sqlNeon({ DATABASE_URL: uri },
    'select chave, valor from configurar', []).catch(() => []);
  const mapa = {};
  for (const r of rows)
    if (r.valor) {
      try { mapa[r.chave] = await descriptografar({ DATABASE_URL: uri }, r.valor); }
      catch { mapa[r.chave] = null; }
    }
  return mapa;
}
// Publica pela API Cloudflare com o token D + conta E da Configurar
// (valores só em memória), preservando secrets/bindings existentes.
async function publicarWorker(worker, codigo, segredos, bindings, conta, token) {
  const base = 'https://api.cloudflare.com/client/v4/accounts/' + conta +
    '/workers/scripts/' + worker;
  const cab = { Authorization: 'Bearer ' + token };
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify({
    main_module: 'worker.js', compatibility_date: '2025-01-01',
    bindings: bindings || [], keep_bindings: ['secret_text', 'service'] })],
    { type: 'application/json' }));
  form.append('worker.js', new Blob([codigo],
    { type: 'application/javascript+module' }), 'worker.js');
  let r = await fetch(base, { method: 'PUT', headers: cab, body: form });
  let d = await r.json().catch(() => ({}));
  if (!r.ok || d.success === false)
    throw new Error('Cloudflare recusou publicar ' + worker + ': ' +
      ((d.errors && d.errors[0] && d.errors[0].message) || ('HTTP ' + r.status)));
  for (const [nome, texto] of Object.entries(segredos || {})) {
    r = await fetch(base + '/secrets', { method: 'PUT',
      headers: Object.assign({ 'Content-Type': 'application/json' }, cab),
      body: JSON.stringify({ name: nome, text: texto, type: 'secret_text' }) });
    d = await r.json().catch(() => ({}));
    if (!r.ok || d.success === false)
      throw new Error('Cloudflare recusou secret ' + nome + ': ' +
        ((d.errors && d.errors[0] && d.errors[0].message) || ('HTTP ' + r.status)));
  }
  r = await fetch(base + '/subdomain', { method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, cab),
    body: JSON.stringify({ enabled: true }) });
  d = await r.json().catch(() => ({}));
  if (!r.ok || d.success === false)
    throw new Error('Cloudflare recusou ligar rota de ' + worker + ': ' +
      ((d.errors && d.errors[0] && d.errors[0].message) || ('HTTP ' + r.status)));
  r = await fetch('https://api.cloudflare.com/client/v4/accounts/' + conta +
    '/workers/subdomain', { headers: cab });
  d = await r.json().catch(() => ({}));
  const sub = d.result && d.result.subdomain;
  if (!sub) throw new Error('Cloudflare não devolveu o subdomínio workers.dev');
  return 'https://' + worker + '.' + sub + '.workers.dev';
}

async function principal() {
  if (!fs.existsSync(SQLITE)) throw new Error('SQLite não encontrado: ' + SQLITE);
  const db = new DatabaseSync(SQLITE, { readOnly: true });
  const meta = db.prepare('select key, value from meta').all();
  const registros = db.prepare(
    'select collection, id, data from records order by collection, id').all();
  const usuarios = db.prepare('select * from users order by id').all();
  const auditoria = db.prepare('select * from audit order by id').all();
  const sessoes = db.prepare('select count(*) as n from sessions').get().n;
  console.log('SQLite: ' + registros.length + ' registros, ' +
    usuarios.length + ' usuário(s), ' + auditoria.length +
    ' auditoria, ' + sessoes + ' sessão(ões) não migrada(s)');

  // Senha ainda é a padrão antiga? Comparação só em memória, sem imprimir.
  const authOriginal = fs.readFileSync(
    path.join(RAIZ, '..', 'Dinka01-original', 'server', 'auth.js'), 'utf8');
  const m = authOriginal.match(/credentials\('([^']+)'\)/);
  const senhaPadrao = m && m[1];

  const destino = await projetoEBanco('dinka01', 'dinka01', true);
  console.log('Neon: projeto dinka01 (' + destino.projeto.id + ')' +
    (destino.criado ? ' criado' : ' já existia') +
    ', banco ' + destino.banco.name);
  const env = { DATABASE_URL: destino.uri };
  const sql = (q, p) => sqlNeon(env, q, p || []);

  for (const comando of fs.readFileSync(path.join(RAIZ, 'db', 'schema.sql'), 'utf8')
      .split(/;\s*\n/).map((s) => s.replace(/--.*$/gm, '').trim()).filter(Boolean))
    await sql(comando, []);

  // Migração preservando ids (upsert; usuário já redefinido não volta).
  for (const r of registros)
    await sql(`insert into records (collection, id, data) values ($1,$2,$3::jsonb)
               on conflict (collection, id) do update set data = excluded.data`,
      [r.collection, r.id, r.data]);
  for (const r of meta)
    await sql(`insert into meta (chave, valor) values ($1,$2)
               on conflict (chave) do update set valor = excluded.valor`,
      [r.key, r.value]);
  let precisaTrocar = 0;
  for (const u of usuarios) {
    let padrao = false;
    if (senhaPadrao) {
      const calc = crypto.scryptSync(senhaPadrao, u.salt, 64).toString('hex');
      padrao = crypto.timingSafeEqual(
        Buffer.from(calc, 'hex'), Buffer.from(u.hash, 'hex'));
    }
    if (padrao) precisaTrocar++;
    await sql(`insert into users
                 (id, name, email, salt, hash, role, active,
                  senha_precisa_trocar, created_at)
               values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
               on conflict (id) do update set
                 name = excluded.name, email = excluded.email,
                 role = excluded.role, active = excluded.active,
                 senha_precisa_trocar = users.senha_precisa_trocar
                   and excluded.senha_precisa_trocar`,
      [u.id, u.name, u.email, u.salt, u.hash, u.role, !!u.active,
       padrao, u.created_at.replace(' ', 'T') + 'Z']);
  }
  for (const a of auditoria)
    await sql(`insert into audit (id, at, user_id, user_name, action, detail)
               values ($1,$2,$3,$4,$5,$6) on conflict (id) do nothing`,
      [a.id, a.at.replace(' ', 'T') + 'Z', a.user_id, a.user_name,
       a.action, a.detail]);
  await sql(`select setval(pg_get_serial_sequence('users','id'),
              coalesce((select max(id) from users),1))`, []);
  await sql(`select setval(pg_get_serial_sequence('audit','id'),
              coalesce((select max(id) from audit),1))`, []);
  console.log('migrado: ids preservados; usuários com senha padrão ' +
    'marcados para trocar: ' + precisaTrocar);

  // Configurar A–F: A gerada (ou a existente), B deste banco,
  // C/D/E copiados da configurar do dinka02, F pasta de backup.
  const atuais = await lerConfigurar(destino.uri);
  const fonte = await projetoEBanco('dinka02', 'dinka02', false);
  const daFonte = await lerConfigurar(fonte.uri);
  const valores = {
    ADMIN_TOKEN: atuais.ADMIN_TOKEN ||
      crypto.randomBytes(32).toString('hex'),
    DATABASE_URL: destino.uri,
    NEON_API_KEY: atuais.NEON_API_KEY || daFonte.NEON_API_KEY || '',
    CLOUDFLARE_API_TOKEN: atuais.CLOUDFLARE_API_TOKEN ||
      daFonte.CLOUDFLARE_API_TOKEN || '',
    CLOUDFLARE_ACCOUNT_ID: atuais.CLOUDFLARE_ACCOUNT_ID ||
      daFonte.CLOUDFLARE_ACCOUNT_ID || '',
    PASTA_BACKUP: PASTA_BACKUP,
  };
  const segredos = new Set(['ADMIN_TOKEN', 'DATABASE_URL',
    'NEON_API_KEY', 'CLOUDFLARE_API_TOKEN']);
  for (const [nome, valor] of Object.entries(valores)) {
    if (!valor) { console.log('configurar: ' + nome + ' SEM valor na fonte'); continue; }
    await sql(`insert into configurar (chave, valor, atualizado_em)
               values ($1,$2,now())
               on conflict (chave) do update set valor = excluded.valor,
                 atualizado_em = now()`,
      [nome, segredos.has(nome) ? await criptografar(env, valor) : valor]);
  }
  const conferida = await lerConfigurar(destino.uri);
  console.log('configurar A–F: ' + Object.keys(valores)
    .map((n) => n + '=' + (conferida[n] ? 'sim' : 'não')).join(' · '));

  // Publicar Worker dinka01 (site+API) com secrets A/B.
  const codigo = fs.readFileSync(path.join(RAIZ, 'worker.js'), 'utf8');
  const url = await publicarWorker('dinka01', codigo, {
    DATABASE_URL: valores.DATABASE_URL, ADMIN_TOKEN: valores.ADMIN_TOKEN },
    [], valores.CLOUDFLARE_ACCOUNT_ID, valores.CLOUDFLARE_API_TOKEN);
  console.log('Worker publicado: ' + url);

  // Verificação ao vivo (sem expor segredo; usuário de teste removido).
  const esperar = async (fn, tentativas) => {
    let ultimo;
    for (let i = 0; i < (tentativas || 12); i++) {
      try { return await fn(); } catch (e) {
        ultimo = e; await new Promise((res) => setTimeout(res, 3000));
      }
    }
    throw ultimo;
  };
  const health = await esperar(async () => {
    const r = await fetch(url + '/api/health');
    const d = await r.json();
    if (!r.ok || d.database !== 'neon conectado')
      throw new Error('health ainda não verde: ' + JSON.stringify(d));
    return d;
  });
  console.log('health ao vivo: ' + JSON.stringify(health));

  const loginPadrao = await fetch(url + '/api/login', { method: 'POST',
    headers: { 'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ email: usuarios[0].email, password: 'teste' }) });
  console.log('login usuário migrado (esperado 403 trocar senha): HTTP ' +
    loginPadrao.status);

  const cfg = await fetch(url + '/api/configurar',
    { headers: { 'X-Admin-Token': valores.ADMIN_TOKEN } });
  const cfgDados = await cfg.json();
  console.log('configurar ao vivo: ' + (cfgDados.chaves || [])
    .map((c) => c.letra + '=' + (c.configurada ? 'sim' : 'não')).join(' · '));
  const aplicar = await fetch(url + '/api/configurar/aplicar',
    { method: 'POST', headers: { 'X-Admin-Token': valores.ADMIN_TOKEN,
      'Content-Type': 'application/json' }, body: '{}' });
  console.log('aplicar nas plataformas: HTTP ' + aplicar.status);

  // Usuário de teste temporário: login + bootstrap + 409, depois apaga.
  const maxAudit = (await sql('select coalesce(max(id),0)::int as m from audit', []))[0].m;
  const senhaTeste = crypto.randomBytes(18).toString('hex');
  const emailTeste = 'teste-migracao@dinka01.local';
  await sql('delete from users where email = $1', [emailTeste]);
  // hash PBKDF2 igual ao da API
  const salt = crypto.randomBytes(16);
  const hash = crypto.pbkdf2Sync(senhaTeste, salt, 100000, 32, 'sha256');
  const hashTexto = 'pbkdf2$100000$' + salt.toString('base64') + '$' +
    hash.toString('base64');
  const teste = (await sql(
    `insert into users (name, email, salt, hash, role, active)
     values ('Teste migração', $1, '', $2, 'admin', true) returning id`,
    [emailTeste, hashTexto]))[0];
  try {
    const login = await fetch(url + '/api/login', { method: 'POST',
      headers: { 'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ email: emailTeste, password: senhaTeste }) });
    const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    const boot = await fetch(url + '/api/bootstrap',
      { headers: { Cookie: cookie } });
    const bootDados = await boot.json();
    const total = Object.values(bootDados.data || {})
      .filter(Array.isArray).reduce((a, v) => a + v.length, 0);
    console.log('login teste HTTP ' + login.status + '; bootstrap HTTP ' +
      boot.status + ' revisão ' + bootDados.revision +
      ' itens nas coleções ' + total);
    const conflito = await fetch(url + '/api/state', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie,
        'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ revision: 1, products: [] }) });
    console.log('state revisão velha (esperado 409): HTTP ' + conflito.status);
    const raiz = await fetch(url + '/', { headers: { Cookie: cookie } });
    const pagina = await raiz.text();
    console.log('página logada HTTP ' + raiz.status +
      ' contém Dinka01: ' + pagina.includes('Dinka01'));
  } finally {
    await sql('delete from sessions where user_id = $1', [teste.id]);
    await sql('delete from users where id = $1', [teste.id]);
    await sql('delete from audit where id > $1', [maxAudit]);
    console.log('usuário de teste e auditoria do teste removidos');
  }
  const contagens = await sql(`
    select (select count(*) from records)::int as registros,
           (select count(*) from users)::int as usuarios,
           (select count(*) from audit)::int as auditoria,
           (select count(*) from configurar)::int as configurar`, []);
  console.log('contagens finais Neon: ' + JSON.stringify(contagens[0]));
  console.log(JSON.stringify({ url, neonProjeto: destino.projeto.id,
    banco: destino.banco.name }));
}
principal().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
