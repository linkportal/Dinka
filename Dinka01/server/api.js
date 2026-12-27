/* Rotas da API REST. */
const db = require('./db');
const auth = require('./auth');

function json(res, status, obj, extra) {
  const body = JSON.stringify(obj);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  }, extra || {}));
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 8 * 1024 * 1024) { reject(new Error('Payload muito grande')); req.destroy(); }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); }
      catch (e) { reject(new Error('JSON inválido')); }
    });
    req.on('error', reject);
  });
}

const isWrite = (m) => ['POST', 'PUT', 'DELETE'].includes(m);

async function handle(req, res, pathname, user) {
  const method = req.method;

  if (pathname === '/api/login' && method === 'POST') {
    let body;
    try { body = await readBody(req); } catch (e) { return json(res, 400, { error: e.message }); }
    const found = db.getUserByEmail(body.email || '');
    if (!auth.verify(found, body.password || '')) return json(res, 401, { error: 'E-mail ou senha incorretos.' });
    if (!found.active) return json(res, 403, { error: 'Usuário desativado.' });
    auth.createSession(found.id, res);
    db.addAudit({ user: found, action: 'auth.login', detail: 'Entrada no sistema' });
    return json(res, 200, { user: auth.publicUser(found) });
  }

  if (pathname === '/api/logout' && method === 'POST') {
    if (user) db.addAudit({ user, action: 'auth.logout', detail: 'Saída do sistema' });
    auth.destroySession(req, res);
    return json(res, 200, { ok: true });
  }

  if (pathname === '/api/me' && method === 'GET') {
    return user ? json(res, 200, { user: auth.publicUser(user) }) : json(res, 401, { error: 'Não autenticado.' });
  }

  if (!user) return json(res, 401, { error: 'Não autenticado.' });

  if (isWrite(method) && req.headers['x-requested-with'] !== 'XMLHttpRequest') {
    return json(res, 403, { error: 'Requisição não autorizada (CSRF).' });
  }

  if (pathname === '/api/bootstrap' && method === 'GET') {
    return json(res, 200, { user: auth.publicUser(user), data: db.allData(), revision: db.getRevision() });
  }

  if (pathname === '/api/audit' && method === 'GET') {
    if (user.role !== 'admin') return json(res, 403, { error: 'Acesso restrito a administradores.' });
    const limit = Math.min(Math.max(Number(new URL(req.url, 'http://localhost').searchParams.get('limit')) || 200, 1), 500);
    const prefix = new URL(req.url, 'http://localhost').searchParams.get('prefix') || '';
    return json(res, 200, { entries: db.listAudit({ limit, prefix }) });
  }

  if (pathname === '/api/state' && method === 'POST') {
    let body;
    try { body = await readBody(req); } catch (e) { return json(res, 400, { error: e.message }); }
    if (!body || typeof body !== 'object' || !Array.isArray(body.products)) {
      return json(res, 400, { error: 'Estrutura de dados inválida.' });
    }
    const current = db.getRevision();
    if (Number(body.revision) !== current) {
      return json(res, 409, {
        error: 'Outro usuário alterou os dados. Os dados mais recentes foram carregados.',
        revision: current,
        data: db.allData()
      });
    }
    try {
      db.replaceAllData(body);
      const revision = db.bumpRevision();
      const counts = db.COLLECTIONS.map((name) => name + '=' + (Array.isArray(body[name]) ? body[name].length : 0)).join(' ');
      db.addAudit({ user, action: 'data.save', detail: counts });
      return json(res, 200, { ok: true, revision, savedAt: new Date().toISOString() });
    } catch (e) {
      return json(res, 500, { error: 'Falha ao salvar: ' + e.message });
    }
  }

  if (pathname === '/api/reset' && method === 'POST') {
    db.resetData();
    const revision = db.bumpRevision();
    db.addAudit({ user, action: 'data.reset', detail: 'Dados restaurados para a demonstração' });
    return json(res, 200, { ok: true, data: db.allData(), revision });
  }

  if (pathname === '/api/change-password' && method === 'POST') {
    let body;
    try { body = await readBody(req); } catch (e) { return json(res, 400, { error: e.message }); }
    const full = db.getUserById(user.id);
    if (!auth.verify(full, body.current || '')) return json(res, 400, { error: 'Senha atual incorreta.' });
    if (!body.password || String(body.password).length < 6) return json(res, 400, { error: 'A nova senha deve ter ao menos 6 caracteres.' });
    const c = auth.credentials(body.password);
    db.updateUser(user.id, { salt: c.salt, hash: c.hash });
    db.addAudit({ user, action: 'auth.password', detail: 'Senha alterada' });
    return json(res, 200, { ok: true });
  }

  const userMatch = pathname.match(/^\/api\/users(?:\/(\d+))?$/);
  if (userMatch) {
    if (user.role !== 'admin') return json(res, 403, { error: 'Acesso restrito a administradores.' });
    const id = userMatch[1] ? Number(userMatch[1]) : null;

    if (method === 'GET' && !id) return json(res, 200, { users: db.listUsers() });

    if (method === 'POST' && !id) {
      let body;
      try { body = await readBody(req); } catch (e) { return json(res, 400, { error: e.message }); }
      if (!body.name || !body.email || !body.password) return json(res, 400, { error: 'Nome, e-mail e senha são obrigatórios.' });
      if (db.getUserByEmail(body.email)) return json(res, 409, { error: 'E-mail já cadastrado.' });
      const c = auth.credentials(body.password);
      const created = db.createUser({
        name: body.name, email: body.email, ...c,
        role: body.role === 'admin' ? 'admin' : 'user', active: body.active !== false
      });
      db.addAudit({ user, action: 'user.create', detail: created.email + ' (' + created.role + ')' });
      return json(res, 201, { user: created });
    }

    if (method === 'PUT' && id) {
      let body;
      try { body = await readBody(req); } catch (e) { return json(res, 400, { error: e.message }); }
      const patch = {};
      if (body.name !== undefined) patch.name = String(body.name).slice(0, 120);
      if (body.email !== undefined) {
        const other = db.getUserByEmail(body.email);
        if (other && other.id !== id) return json(res, 409, { error: 'E-mail já cadastrado.' });
        patch.email = body.email;
      }
      if (body.role !== undefined) patch.role = body.role === 'admin' ? 'admin' : 'user';
      if (body.active !== undefined) patch.active = !!body.active;
      if (body.password) {
        if (String(body.password).length < 6) return json(res, 400, { error: 'Senha muito curta.' });
        const c = auth.credentials(body.password);
        patch.salt = c.salt;
        patch.hash = c.hash;
      }
      const updated = db.updateUser(id, patch);
      if (!updated) return json(res, 404, { error: 'Usuário não encontrado.' });
      db.addAudit({ user, action: 'user.update', detail: updated.email + ' — ' + Object.keys(patch).join(', ') });
      return json(res, 200, { user: updated });
    }

    if (method === 'DELETE' && id) {
      if (id === user.id) return json(res, 400, { error: 'Você não pode excluir a si mesmo.' });
      db.deleteUser(id);
      db.addAudit({ user, action: 'user.delete', detail: 'Usuário #' + id + ' removido' });
      return json(res, 200, { ok: true });
    }
  }

  return json(res, 404, { error: 'Rota não encontrada.' });
}

module.exports = { handle, json };
