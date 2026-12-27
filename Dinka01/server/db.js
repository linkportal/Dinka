/* Banco SQLite embutido (node:sqlite). Sem dependências externas. */
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');
const seed = require('../shared/seed.js');

const DB_PATH = process.env.DINKA01_DB || path.join(__dirname, '..', 'data', 'nexo.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS records (
    collection TEXT NOT NULL,
    id INTEGER NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (collection, id)
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    salt TEXT NOT NULL,
    hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL DEFAULT (datetime('now')),
    user_id INTEGER,
    user_name TEXT NOT NULL,
    action TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT ''
  );
`);

const COLLECTIONS = Object.keys(seed).filter((k) => k !== 'seq' && k !== 'brand');

function getMeta(key, fallback) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

function setMeta(key, value) {
  db.prepare('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, String(value));
}

function getRevision() {
  return Number(getMeta('revision', 1));
}

function bumpRevision() {
  const next = getRevision() + 1;
  setMeta('revision', next);
  return next;
}

function addAudit({ user, action, detail }) {
  db.prepare('INSERT INTO audit(user_id, user_name, action, detail) VALUES(?, ?, ?, ?)')
    .run(user ? user.id : null, user ? user.name : 'Sistema', action, detail || '');
}

function listAudit({ limit = 200, prefix } = {}) {
  const rows = prefix
    ? db.prepare('SELECT * FROM audit WHERE action LIKE ? ORDER BY id DESC LIMIT ?').all(prefix + '%', limit)
    : db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT ?').all(limit);
  return rows.map((r) => ({ ...r, at: r.at.replace(' ', 'T') + 'Z' }));
}

function allData() {
  const result = { seq: Number(getMeta('seq', seed.seq)), brand: JSON.parse(getMeta('brand', 'null') || 'null') || undefined };
  for (const name of COLLECTIONS) {
    result[name] = db.prepare('SELECT data FROM records WHERE collection = ? ORDER BY id').all(name)
      .map((r) => JSON.parse(r.data));
  }
  if (!result.brand) delete result.brand;
  return result;
}

function replaceAllData(data) {
  const write = db.prepare('INSERT INTO records(collection, id, data) VALUES(?, ?, ?)');
  const update = db.prepare('UPDATE records SET data = ? WHERE collection = ? AND id = ?');
  const remove = db.prepare('DELETE FROM records WHERE collection = ? AND id = ?');

  db.exec('BEGIN');
  try {
    const existing = new Set(
      db.prepare("SELECT collection || ':' || id AS k FROM records").all().map((r) => r.k)
    );
    for (const name of COLLECTIONS) {
      const items = Array.isArray(data[name]) ? data[name] : [];
      const wanted = new Set();
      for (let index = 0; index < items.length; index++) {
        const item = items[index];
        const isObject = item && typeof item === 'object' && !Array.isArray(item);
        const explicitId = isObject ? Number(item.id) : NaN;
        const id = Number.isFinite(explicitId) ? explicitId : index + 1;
        const key = name + ':' + id;
        wanted.add(key);
        const json = JSON.stringify(isObject ? { ...item, id } : item);
        if (existing.has(key)) update.run(json, name, id);
        else write.run(name, id, json);
      }
      for (const key of existing) {
        if (key.startsWith(name + ':') && !wanted.has(key)) {
          remove.run(name, Number(key.split(':')[1]));
        }
      }
    }
    setMeta('seq', Number(data.seq) || seed.seq);
    if (data.brand) setMeta('brand', JSON.stringify(data.brand));
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function resetData() {
  replaceAllData(JSON.parse(JSON.stringify(seed)));
}

function bootstrapIfEmpty() {
  const count = db.prepare('SELECT COUNT(*) AS n FROM records').get().n;
  if (count === 0) resetData();
}

function listUsers() {
  return db.prepare('SELECT id, name, email, role, active, created_at FROM users ORDER BY id').all()
    .map((u) => ({ ...u, active: !!u.active }));
}

function getUserByEmail(email) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).toLowerCase());
}

function getUserById(id) {
  return db.prepare('SELECT id, name, email, role, active, salt, hash FROM users WHERE id = ?').get(id);
}

function createUser({ name, email, salt, hash, role, active = 1 }) {
  const r = db.prepare('INSERT INTO users(name, email, salt, hash, role, active) VALUES(?, ?, ?, ?, ?, ?)')
    .run(name, String(email).toLowerCase(), salt, hash, role || 'user', active ? 1 : 0);
  return listUsers().find((u) => u.id === Number(r.lastInsertRowid));
}

function updateUser(id, patch) {
  const fields = [];
  const values = [];
  if (patch.name !== undefined) { fields.push('name = ?'); values.push(patch.name); }
  if (patch.email !== undefined) { fields.push('email = ?'); values.push(String(patch.email).toLowerCase()); }
  if (patch.role !== undefined) { fields.push('role = ?'); values.push(patch.role); }
  if (patch.active !== undefined) { fields.push('active = ?'); values.push(patch.active ? 1 : 0); }
  if (patch.salt !== undefined) { fields.push('salt = ?'); values.push(patch.salt); }
  if (patch.hash !== undefined) { fields.push('hash = ?'); values.push(patch.hash); }
  if (!fields.length) return listUsers().find((u) => u.id === Number(id));
  values.push(id);
  db.prepare('UPDATE users SET ' + fields.join(', ') + ' WHERE id = ?').run(...values);
  return listUsers().find((u) => u.id === Number(id));
}

function deleteUser(id) {
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
}

function insertSession(tokenHash, userId, expiresAt) {
  db.prepare('INSERT INTO sessions(token_hash, user_id, expires_at) VALUES(?, ?, ?)')
    .run(tokenHash, userId, expiresAt);
}

function sessionUser(tokenHash) {
  const row = db.prepare(`SELECT u.id, u.name, u.email, u.role, u.active
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?`).get(tokenHash, Date.now());
  return row && row.active ? { ...row, active: !!row.active } : null;
}

function deleteSession(tokenHash) {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

function purgeSessions() {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
}

bootstrapIfEmpty();
purgeSessions();

module.exports = {
  db, seed, COLLECTIONS, allData, replaceAllData, resetData,
  getRevision, bumpRevision, addAudit, listAudit,
  listUsers, getUserByEmail, getUserById, createUser, updateUser, deleteUser,
  insertSession, sessionUser, deleteSession
};
