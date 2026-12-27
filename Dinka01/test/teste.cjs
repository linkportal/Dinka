// Testes Dinka01 sem banco real: SQL falso em memória.
'use strict';
const assert = require('assert');
const { criarDinka01 } = require('../api/dinka01.cjs');
const { criarBackup } = require('../api/backup.cjs');
const { montarZip } = require('../api/zip.cjs');
const seed = require('../shared/seed.js');

let testes = 0;
const ok = (nome, cond) => { testes++; assert(cond, nome); console.log('ok -', nome); };

function bancoFalso() {
  const estado = {
    meta: { revision: '6', seq: '200' },
    records: [{ collection: 'products', id: 1, data: { id: 1, name: 'P1' } }],
    users: [{ id: 1, name: 'Administrador', email: 'admin@exemplo.local',
      salt: 'x', hash: 'scrypt-antigo', role: 'admin', active: true,
      senha_precisa_trocar: true }],
    sessions: [], audit: [],
  };
  async function sql(env, query, params) {
    const q = query.replace(/\s+/g, ' ');
    if (q.includes('from records') && q.includes('count(*)') && !q.includes('jsonb_to_recordset'))
      return [{ registros: estado.records.length, usuarios: 1,
        auditoria: estado.audit.length, revisao: estado.meta.revision }];
    if (q.startsWith('select * from users where email'))
      return estado.users.filter((u) => u.email === params[0]);
    if (q.includes('update users set hash') && q.includes('where email')) {
      const u = estado.users.find((x) => x.email === params[0]);
      if (!u) return [];
      u.hash = params[1]; u.senha_precisa_trocar = false;
      return [{ id: u.id, name: u.name, email: u.email, role: u.role }];
    }
    if (q.startsWith('delete from sessions where user_id')) {
      estado.sessions = estado.sessions.filter((s) => s.user_id !== params[0]);
      return [];
    }
    if (q.startsWith('insert into sessions')) {
      estado.sessions.push({ token_hash: params[0], user_id: params[1],
        expires_at: params[2] });
      return [];
    }
    if (q.includes('from sessions s join users')) {
      const s = estado.sessions.find((x) => x.token_hash === params[0] &&
        x.expires_at > params[1]);
      if (!s) return [];
      const u = estado.users.find((x) => x.id === s.user_id);
      return [{ id: u.id, name: u.name, email: u.email, role: u.role,
        active: u.active }];
    }
    if (q.startsWith('insert into audit')) {
      estado.audit.push({ id: estado.audit.length + 1, at: new Date(),
        user_id: params[0], user_name: params[1], action: params[2],
        detail: params[3] });
      return [];
    }
    if (q.includes('jsonb_object_agg'))
      return [{ meta: estado.meta, registros: estado.records }];
    if (q.includes("select valor from meta where chave = 'revision'"))
      return [{ valor: estado.meta.revision }];
    if (q.includes('jsonb_to_recordset')) {
      estado.records = JSON.parse(params[0]);
      return [{ gravados: estado.records.length }];
    }
    if (q.includes("insert into meta")) {
      const chave = q.includes("'seq'") ? 'seq'
        : q.includes("'brand'") ? 'brand' : 'revision';
      estado.meta[chave] = params[0];
      return [];
    }
    if (q.includes('information_schema.tables'))
      return ['records','meta','audit','users','sessions','configurar']
        .map((table_name) => ({ table_name }));
    if (q.includes('json_agg'))
      return [{ tabela: 'records', linhas: estado.records },
              { tabela: 'meta', linhas: [{ chave: 'revision', valor: '6' }] },
              { tabela: 'audit', linhas: estado.audit }];
    if (q.includes('pg_index'))
      return [{ coluna: 'collection' }, { coluna: 'id' }];
    if (q.includes('information_schema.columns'))
      return ['collection','id','data'].map((column_name) => ({ column_name }));
    if (q.includes('from backup_registro')) return [];
    if (q.startsWith('create table')) return [];
    if (q.startsWith('insert into backup_registro')) return [];
    if (q.includes('jsonb_populate_recordset')) {
      estado.importSql = query; return [];
    }
    if (q.includes('from audit where action like'))
      return estado.audit.slice().reverse();
    throw new Error('SQL falso não conhece: ' + q.slice(0, 90));
  }
  return { sql, estado };
}

async function principal() {
  const { sql, estado } = bancoFalso();
  const api = criarDinka01({ sqlNeon: sql, seed, criarBackup, montarZip,
    fonteCodigo: { 'api/dinka01.cjs': '// fonte', 'index.html': '<html>' } });
  const env = { DATABASE_URL: 'postgres://falso', ADMIN_TOKEN: 'token-teste' };
  const chamar = (metodo, caminho, corpo, cab) => api.tratar(new Request(
    'http://localhost' + caminho, { method: metodo,
      headers: Object.assign({ 'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest' }, cab || {}),
      body: corpo === undefined ? undefined : JSON.stringify(corpo) }), env);

  let r = await chamar('GET', '/api/versao');
  ok('versão', (await r.json()).servico === 'dinka01');
  r = await chamar('GET', '/api/health');
  const health = await r.json();
  ok('health neon + contagens', health.database === 'neon conectado' &&
    health.contagens.registros === 1);

  r = await chamar('POST', '/api/login',
    { email: 'admin@exemplo.local', password: 'qualquer' });
  ok('senha antiga/padrão não vale na nuvem', r.status === 403);

  r = await chamar('POST', '/api/redefinir-senha',
    { email: 'admin@exemplo.local', nova_senha: 'nova-senha-forte' });
  ok('redefinir sem token Admin é recusado', r.status === 401);
  r = await chamar('POST', '/api/redefinir-senha',
    { email: 'admin@exemplo.local', nova_senha: 'curta' },
    { 'X-Admin-Token': 'token-teste' });
  ok('senha curta recusada', r.status === 400);
  r = await chamar('POST', '/api/redefinir-senha',
    { email: 'admin@exemplo.local', nova_senha: 'nova-senha-forte' },
    { 'X-Admin-Token': 'token-teste' });
  ok('redefinir com token Admin funciona', r.status === 200 &&
    !estado.users[0].senha_precisa_trocar);

  r = await chamar('POST', '/api/login',
    { email: 'admin@exemplo.local', password: 'errada' });
  ok('login senha errada 401', r.status === 401);
  r = await chamar('POST', '/api/login',
    { email: 'admin@exemplo.local', password: 'nova-senha-forte' });
  ok('login com nova senha', r.status === 200);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  ok('cookie HttpOnly', r.headers.get('set-cookie').includes('HttpOnly'));

  r = await chamar('GET', '/api/bootstrap', undefined, { Cookie: cookie });
  const boot = await r.json();
  ok('bootstrap com revisão migrada', boot.revision === 6 &&
    boot.data.products.length === 1);

  r = await chamar('POST', '/api/state',
    { revision: 5, products: [] }, { Cookie: cookie });
  ok('state revisão velha = 409', r.status === 409);
  r = await chamar('POST', '/api/state',
    { revision: 6, seq: 200, products: [{ id: 7, name: 'Novo' }] },
    { Cookie: cookie });
  const salvo = await r.json();
  ok('state salva e sobe revisão', r.status === 200 && salvo.revision === 7 &&
    estado.records[0].id === 7);

  r = await chamar('GET', '/api/audit', undefined, { Cookie: cookie });
  ok('auditoria registra login/save', (await r.json()).entries
    .some((e) => e.action === 'data.save'));
  r = await chamar('GET', '/api/bootstrap');
  ok('sem sessão 401', r.status === 401);

  // Backup padrão: export sem users/sessions/configurar; import por
  // id (records sem id único: on conflict do nothing); zip do código.
  r = await chamar('POST', '/api/admin/backup', { action: 'status' },
    { Cookie: cookie });
  ok('backup status vencido', r.status === 200 && (await r.json()).vencido);
  r = await chamar('POST', '/api/admin/backup', { action: 'export' },
    { Cookie: cookie });
  const exp = await r.json();
  ok('backup export sem credenciais', r.status === 200 &&
    exp.total_tables === 3 && !('users' in exp.payload.tables) &&
    !('sessions' in exp.payload.tables) &&
    !('configurar' in exp.payload.tables));
  r = await chamar('POST', '/api/admin/backup', { action: 'import',
    payload: { tables: { records: estado.records,
      users: [{ id: 9, email: 'x@x' }] } } }, { Cookie: cookie });
  const imp = await r.json();
  ok('backup import sem apagar, users ignorada', r.status === 200 &&
    imp.results.records.inserted === estado.records.length &&
    imp.ignoradas.includes('users') &&
    /on conflict \("collection", "id"\) do update/.test(estado.importSql || ''));
  r = await chamar('POST', '/api/admin/backup', { action: 'export' });
  ok('backup sem sessão 401', r.status === 401);
  r = await chamar('GET', '/api/admin/backup-codigo', undefined,
    { Cookie: cookie });
  const zip = Buffer.from(await r.arrayBuffer());
  ok('backup código zip válido', r.status === 200 &&
    zip.readUInt32LE(0) === 0x04034b50 &&
    zip.includes(Buffer.from('api/dinka01.cjs')));

  console.log('\n' + testes + '/' + testes + ' testes Dinka01');
}
principal().catch((e) => { console.error(e); process.exit(1); });
