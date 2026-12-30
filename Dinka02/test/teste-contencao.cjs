'use strict';
const assert = require('assert');
const { criarContencao, PLANOS, ESCRITORIO } = require('../api/contencao.cjs');
(async () => {
  for (const t of ['email','facebook','instagram','tiktok','youtube','whatsapp'])
    assert(PLANOS[t] && PLANOS[t].passos.length >= 3, t);
  assert(PLANOS.whatsapp.observacao.includes('só e-mail') ||
    PLANOS.whatsapp.rotulo.includes('só e-mail'));
  assert(PLANOS.whatsapp.observacao.includes('segundo fator'));
  assert(ESCRITORIO.travas.join(' ').includes('sem aprovação'));
  const db = { lojas: [], canais: [], seq: 0 };
  const sql = async (env, q, params) => {
    if (q.includes('from lojas order')) return db.lojas;
    if (q.includes('from canais order')) return db.canais;
    if (q.includes('select id from lojas')) return db.lojas.filter(
      (l) => l.nome.toLowerCase() === params[0].toLowerCase());
    if (q.startsWith('\n              insert into lojas') ||
        q.includes('insert into lojas')) {
      const l = { id: ++db.seq, nome: params[0] }; db.lojas.push(l);
      return [l];
    }
    if (q.includes('select * from canais where tipo'))
      return db.canais.filter((c) =>
        (c.loja_id === params[0] || c.loja_id == null) &&
        c.tipo === params[1] && c.papel === params[2]);
    if (q.includes('insert into canais')) {
      const c = { id: ++db.seq, nome: params[0], tipo: params[1],
        grupo: 'redes_sociais', loja_id: params[2], papel: params[3],
        estado: 'a_criar', observacao: params[4],
        dados: JSON.parse(params[5]) };
      db.canais.push(c); return [c];
    }
    if (q.includes('select * from canais where id'))
      return db.canais.filter((c) => c.id === params[0]);
    if (q.includes('update canais set estado')) {
      const c = db.canais.find((x) => x.id === params[0]);
      c.estado = params[1]; c.dados = JSON.parse(params[4]); return [c];
    }
    if (q.includes('update canais set loja_id')) {
      const c = db.canais.find((x) => x.id === params[0]);
      c.dados = JSON.parse(params[2]); return [c];
    }
    throw new Error('sql? ' + q.slice(0, 60));
  };
  const api = criarContencao({ sql });
  const env = { ADMIN_TOKEN: 't' };
  const req = (m, u, b, tok = 't') => new Request('http://x' + u,
    { method: m, headers: { 'x-admin-token': tok,
      'content-type': 'application/json' },
      body: b ? JSON.stringify(b) : undefined });
  let r = await api.tratar(req('GET', '/api/contencao', null, ''), env);
  assert.strictEqual(r.status, 401);
  r = await api.tratar(req('POST', '/api/contencao/preparar',
    { tipo: 'facebook', loja_nome: 'Casa Prática' }), env);
  assert.strictEqual(r.status, 200);
  const d = await r.json();
  assert.strictEqual(d.canal.estado, 'a_criar');
  assert(d.canal.dados.sem_cnpj_cpf);
  assert(d.canal.dados.passos.some((p) => p.dono === 'renato' && !p.feito));
  r = await api.tratar(req('POST', '/api/contencao/preparar',
    { tipo: 'facebook', loja_nome: 'Casa Prática' }), env);
  assert.strictEqual(db.canais.length, 1, 'não duplica');
  r = await api.tratar(req('GET', '/api/contencao'), env);
  const inv = await r.json();
  assert.strictEqual(inv.canais.length, 1);
  assert(inv.escritorio.papeis.length >= 4);
  console.log('teste-contencao OK');
})().catch((e) => { console.error(e); process.exit(1); });
