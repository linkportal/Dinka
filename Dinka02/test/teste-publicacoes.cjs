// Detalhe/edição de post + aprovar a partir de rascunho (27/12/2026).
// Banco falso em memória; nada posta, nada sai da máquina.
'use strict';
const assert = require('assert');
const orq = require('../api/orquestrador.cjs');
const { criarDinka02 } = require('../api/dinka02.cjs');

let pub = { id: 7, titulo: 'Casa Prática chegou', texto: 'Oi!',
  categoria: 'casa', produto_id: null, preco_checkout: null, condicao: '',
  link_checkout: '', agendada_para: null, canal_ids: [1],
  estado: 'aprovada', aprovada_em: '2026-12-27T10:00:00Z',
  aprovada_por: 'Renato', dados: {} };
const sqlFalso = async (env, query, params) => {
  if (query.includes('from publicacao_canais')) return [];
  if (query.includes('from canais')) return [{ id: 1, nome: 'FB', tipo: 'facebook', estado: 'a_criar' }];
  if (query.includes('select id, texto from publicacoes')) return [];
  if (query.startsWith('select * from publicacoes')) return [Object.assign({}, pub)];
  if (query.includes('update publicacoes set titulo')) {
    pub = Object.assign({}, pub, { titulo: params[1], texto: params[2],
      dados: JSON.parse(params[10]),
      estado: params[11] ? 'aguardando_aprovacao' : pub.estado,
      aprovada_em: params[11] ? null : pub.aprovada_em });
    return [Object.assign({}, pub)];
  }
  if (query.includes('update publicacoes set estado')) {
    pub = Object.assign({}, pub, { estado: params[1] });
    return [Object.assign({}, pub)];
  }
  return [];
};
const api = criarDinka02({ sqlNeon: sqlFalso, orquestrador: orq,
  sincronizar: {}, catalogo: {} });
const env = { ADMIN_TOKEN: 'token-teste' };
const chamar = (metodo, caminho, corpo, token) => api.tratar(new Request(
  'http://localhost' + caminho, { method: metodo,
    headers: Object.assign({ 'Content-Type': 'application/json' },
      token ? { 'X-Admin-Token': token } : {}),
    body: corpo === undefined ? undefined : JSON.stringify(corpo) }), env);

(async () => {
  let r = await chamar('GET', '/api/publicacoes/7', undefined, 'token-teste');
  assert.strictEqual(r.status, 200, 'detalhe com Admin');
  assert.strictEqual((await r.json()).publicacao.titulo, 'Casa Prática chegou');

  r = await chamar('GET', '/api/publicacoes/7');
  assert.strictEqual(r.status, 401, 'detalhe sem Admin (produção) barra');

  r = await chamar('POST', '/api/publicacoes/7/editar',
    { texto: 'Texto ajustado', textos_por_canal: { 1: 'Oi, Facebook!' } },
    'token-teste');
  assert.strictEqual(r.status, 200, 'editar');
  const d = await r.json();
  assert.strictEqual(d.publicacao.estado, 'aguardando_aprovacao',
    'editar aprovada devolve para aguardando aprovação');
  assert.strictEqual(d.publicacao.dados.textos_por_canal['1'], 'Oi, Facebook!');

  pub.estado = 'rascunho';
  r = await chamar('POST', '/api/publicacoes/7/aprovar', {}, 'token-teste');
  assert.strictEqual(r.status, 200, 'aprovar rascunho direto');
  assert.strictEqual(pub.estado, 'aprovada');

  console.log('ok - publicações: detalhe, editar, aprovar (4 verificações)');
})().catch((e) => { console.error(e); process.exit(1); });
