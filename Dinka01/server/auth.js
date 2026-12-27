/* Autenticação: scrypt + sessão em cookie HttpOnly. */
const crypto = require('crypto');
const db = require('./db');

const COOKIE = 'dinka01_session';
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;

function credentials(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, hash: crypto.scryptSync(String(password), salt, 64).toString('hex') };
}

function verify(user, password) {
  if (!user || !user.hash || !user.salt) return false;
  const actual = Buffer.from(crypto.scryptSync(String(password), user.salt, 64).toString('hex'), 'hex');
  const expected = Buffer.from(user.hash, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function createSession(userId, res) {
  const token = crypto.randomBytes(32).toString('hex');
  db.insertSession(tokenHash(token), userId, Date.now() + SESSION_MS);
  res.setHeader('Set-Cookie',
    `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_MS / 1000)}`);
  return token;
}

function destroySession(req, res) {
  const token = parseCookies(req)[COOKIE];
  if (token) db.deleteSession(tokenHash(token));
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function currentUser(req) {
  const token = parseCookies(req)[COOKIE];
  return token ? db.sessionUser(tokenHash(token)) : null;
}

function publicUser(user) {
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

function ensureAdmin() {
  // Sem senha padrao: o primeiro admin so nasce se o dono definir
  // DINKA01_ADMIN_EMAIL e DINKA01_ADMIN_SENHA no ambiente local.
  if (db.listUsers().length) return;
  const email = process.env.DINKA01_ADMIN_EMAIL;
  const senha = process.env.DINKA01_ADMIN_SENHA;
  if (!email || !senha || senha.length < 8) {
    console.log('[DINKA01] Sem usuarios e sem DINKA01_ADMIN_EMAIL/' +
      'DINKA01_ADMIN_SENHA no ambiente: nenhum admin criado.');
    return;
  }
  const c = credentials(senha);
  db.createUser({ name: 'Administrador', email, ...c, role: 'admin', active: 1 });
  console.log('[DINKA01] Usuario inicial criado a partir do ambiente.');
}

module.exports = {
  COOKIE, credentials, verify, createSession, destroySession,
  parseCookies, currentUser, publicUser, ensureAdmin
};
