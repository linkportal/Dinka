// Testes da absorção final do Dinka01 (usuários/sessões, marca/settings,
// atalhos, notificações, CRUD manual) com SQL falso em memória.
'use strict';
const assert = require('assert');
const { criarConta, validarMarca, validarAtalhos, validarSettings,
  validarVenda, validarCompra, validarContato, novaSenhaHash,
  conferirSenhaHash } = require('../api/conta.cjs');

let testes = 0;
const ok = (nome, cond) => { testes++; assert(cond, nome); console.log('ok -', nome); };

async function principal() {
  // lógica pura
  ok('marca valida cor e sigla', validarMarca({ nome: 'Casa', cor: 'vermelho' }).cor === '#ffb020');
  assert.throws(() => validarMarca({})); ok('marca sem nome recusada', true);
  ok('atalhos deduplicam', validarAtalhos(['inbox', 'inbox', 'erp']).length === 2);
  assert.throws(() => validarAtalhos(['nao-existe'])); ok('atalho inválido recusado', true);
  assert.throws(() => validarSettings({ geral: { api_key: 'x' } }));
  ok('settings recusa segredo', true);
  assert.throws(() => validarSettings({ configurar: {} }));
  ok('settings recusa chave fora da lista', true);
  ok('venda valida', validarVenda({ cliente_nome: 'Ana', valor: '10,50' }).valor === 10.5);
  assert.throws(() => validarVenda({ cliente_nome: 'Ana', valor: 0 }));
  ok('venda valor zero recusada', true);
  ok('compra calcula total', validarCompra(
    { fornecedor: 'F', quantidade: 3, custo_unitario: 10 }).valor === 30);
  ok('telefone normalizado com DDI',
    validarContato({ nome: 'Ana', telefone: '(11) 98765-4321' }).telefone ===
      '5511987654321');
  const hash = await novaSenhaHash('senha-de-teste-123');
  ok('hash PBKDF2 confere e não expõe senha',
    hash.startsWith('pbkdf2$') && !hash.includes('senha-de-teste') &&
    await conferirSenhaHash(hash, 'senha-de-teste-123') &&
    !(await conferirSenhaHash(hash, 'outra-senha')));

  // banco falso
  const db = { usuarios: [], sessoes: [], preferencias: {}, notificacoes: [],
    pedidos: [{ id: 90, fonte: 'motos03', canal: 'site', valor: 100,
      comissao: 0, estado: 'novo', dados: { cliente_nome: 'Sync' } }],
    compras: [], categorias: [{ id: 91, fonte: 'motos03', nome: 'SyncCat',
      departamento: '', ativo: true, dados: {} }],
    contatos: [{ id: 92, nome: 'Importado', canal: 'motos', telefone: '',
      email: '', origem: 'motos', dados: {} }],
    estoque: [], auditoria: [], seq: 100 };
  async function sql(env, query, params) {
    const q = query.replace(/\s+/g, ' ').trim().toLowerCase();
    const p = params || [];
    if (q.startsWith('create table') || q.startsWith('create index')) return [];
    if (q.startsWith('insert into auditoria')) { db.auditoria.push(p); return []; }
    if (q.startsWith('insert into notificacoes')) {
      const n = { id: ++db.seq, texto: p[0], icone: p[1], lida: false,
        criado_em: new Date().toISOString() };
      db.notificacoes.push(n); return [n];
    }
    if (q.startsWith('select valor from preferencias'))
      return db.preferencias[p[0]] !== undefined
        ? [{ valor: db.preferencias[p[0]] }] : [];
    if (q.startsWith('insert into preferencias')) {
      db.preferencias[p[0]] = JSON.parse(p[1]); return [];
    }
    if (q.startsWith('select * from usuarios where email'))
      return db.usuarios.filter((u) => u.email === p[0]);
    if (q.startsWith('select id from usuarios where email') && q.includes('id <>'))
      return db.usuarios.filter((u) => u.email === p[0] && u.id !== p[1]);
    if (q.startsWith('select id from usuarios where email'))
      return db.usuarios.filter((u) => u.email === p[0]);
    if (q.startsWith('select * from usuarios where id'))
      return db.usuarios.filter((u) => u.id === p[0]);
    if (q.startsWith('select id, nome, email, perfil'))
      return db.usuarios.slice();
    if (q.startsWith('select count(*)::int as total from usuarios'))
      return [{ total: db.usuarios.filter(
        (u) => u.perfil === 'admin' && u.ativo).length }];
    if (q.startsWith('insert into usuarios')) {
      const u = { id: ++db.seq, nome: p[0], email: p[1], senha_hash: p[2],
        perfil: p[3] || 'admin', ativo: p[4] !== false,
        precisa_trocar: false, criado_em: new Date().toISOString() };
      db.usuarios.push(u); return [u];
    }
    if (q.startsWith('update usuarios set senha_hash')) {
      const u = db.usuarios.find((x) => x.email === p[0]);
      if (!u) return [];
      u.senha_hash = p[1]; u.precisa_trocar = false; return [u];
    }
    if (q.startsWith('update usuarios set nome')) {
      const u = db.usuarios.find((x) => x.id === p[0]);
      Object.assign(u, { nome: p[1], email: p[2], senha_hash: p[3],
        perfil: p[4], ativo: p[5] }); return [u];
    }
    if (q.startsWith('delete from usuarios')) {
      db.usuarios = db.usuarios.filter((u) => u.id !== p[0]); return [];
    }
    if (q.startsWith('insert into sessoes')) {
      db.sessoes.push({ token_hash: p[0], usuario_id: p[1], expira_em: p[2] });
      return [];
    }
    if (q.includes('from sessoes s join usuarios')) {
      const s = db.sessoes.find((x) => x.token_hash === p[0] &&
        x.expira_em > p[1]);
      if (!s) return [];
      const u = db.usuarios.find((x) => x.id === s.usuario_id);
      return u ? [u] : [];
    }
    if (q.startsWith('delete from sessoes where token_hash')) {
      db.sessoes = db.sessoes.filter((s) => s.token_hash !== p[0]); return [];
    }
    if (q.startsWith('delete from sessoes where usuario_id')) {
      db.sessoes = db.sessoes.filter((s) => s.usuario_id !== p[0]); return [];
    }
    if (q.startsWith('select id, texto, icone, lida'))
      return db.notificacoes.slice().reverse();
    if (q.startsWith('update notificacoes set lida = true where not lida')) {
      db.notificacoes.forEach((n) => { n.lida = true; }); return [];
    }
    if (q.startsWith('update notificacoes set lida')) {
      const n = db.notificacoes.find((x) => x.id === p[0]);
      if (n) n.lida = true; return n ? [{ id: n.id }] : [];
    }
    if (q.startsWith('delete from notificacoes')) {
      const i = db.notificacoes.findIndex((x) => x.id === p[0]);
      return i < 0 ? [] : db.notificacoes.splice(i, 1);
    }
    // manual genérico por tabela
    const tabelas = { pedidos: db.pedidos, compras: db.compras,
      categorias: db.categorias, inbox_contatos: db.contatos };
    for (const [nome, linhas] of Object.entries(tabelas)) {
      if (q.startsWith('select * from ' + nome + ' where id'))
        return linhas.filter((r) => r.id === p[0]);
      if (q.startsWith('delete from ' + nome + ' where id')) {
        const i = linhas.findIndex((r) => r.id === p[0]);
        if (i >= 0) linhas.splice(i, 1); return [];
      }
    }
    if (q.startsWith('select id, canal, valor')) return db.pedidos.slice();
    if (q.startsWith('insert into pedidos')) {
      const r = { id: ++db.seq, canal: p[0], valor: p[1], comissao: p[2],
        estado: p[3], fonte: 'manual', produto_id: p[4],
        dados: JSON.parse(p[5]) };
      db.pedidos.push(r); return [r];
    }
    if (q.startsWith('update pedidos')) {
      const r = db.pedidos.find((x) => x.id === p[0]);
      Object.assign(r, { canal: p[1], valor: p[2], comissao: p[3],
        estado: p[4], produto_id: p[5], dados: JSON.parse(p[6]) });
      return [r];
    }
    if (q.startsWith('select id, fonte, origem_id, fornecedor'))
      return db.compras.slice();
    if (q.startsWith('insert into compras')) {
      const r = { id: ++db.seq, fonte: 'manual', fornecedor: p[0],
        estado: p[1], valor: p[2], prevista_em: p[3],
        dados: JSON.parse(p[4]) };
      db.compras.push(r); return [r];
    }
    if (q.startsWith('update compras set fornecedor')) {
      const r = db.compras.find((x) => x.id === p[0]);
      Object.assign(r, { fornecedor: p[1], estado: p[2], valor: p[3],
        prevista_em: p[4], dados: JSON.parse(p[5]) }); return [r];
    }
    if (q.startsWith('update compras set recebida_em')) {
      const r = db.compras.find((x) => x.id === p[0]);
      r.dados.estoque_registrado = true; return [r];
    }
    if (q.startsWith('update estoque')) {
      const e = db.estoque.find((x) => x.produto_id === p[0]);
      if (!e) return [];
      e.quantidade += p[1]; return [{ id: e.id }];
    }
    if (q.startsWith('insert into estoque')) {
      db.estoque.push({ id: ++db.seq, produto_id: p[0], quantidade: p[1] });
      return [];
    }
    if (q.startsWith('select id, fonte, origem_id, nome'))
      return db.categorias.slice();
    if (q.startsWith('insert into categorias')) {
      const r = { id: ++db.seq, fonte: 'manual', origem_id: p[0],
        nome: p[1], departamento: p[2], ativo: p[3],
        dados: JSON.parse(p[4]) };
      db.categorias.push(r); return [r];
    }
    if (q.startsWith('update categorias')) {
      const r = db.categorias.find((x) => x.id === p[0]);
      Object.assign(r, { nome: p[1], departamento: p[2], ativo: p[3],
        dados: JSON.parse(p[4]) }); return [r];
    }
    if (q.startsWith('select id, nome, canal, telefone'))
      return db.contatos.slice();
    if (q.startsWith('select id from inbox_contatos where telefone'))
      return db.contatos.filter((c) => c.telefone === p[0] && c.id !== p[1]);
    if (q.startsWith('select id from inbox_contatos where email'))
      return db.contatos.filter((c) => c.email === p[0] && c.id !== p[1]);
    if (q.startsWith('insert into inbox_contatos')) {
      const r = { id: ++db.seq, nome: p[0], canal: 'manual',
        telefone: p[1], email: p[2], origem: 'manual',
        dados: JSON.parse(p[3]) };
      db.contatos.push(r); return [r];
    }
    if (q.startsWith('update inbox_contatos')) {
      const r = db.contatos.find((x) => x.id === p[0]);
      Object.assign(r, { nome: p[1], telefone: p[2], email: p[3],
        dados: JSON.parse(p[4]) }); return [r];
    }
    throw new Error('SQL falso não cobre: ' + q.slice(0, 120));
  }

  const conta = criarConta({ sql });
  const env = { DATABASE_URL: 'postgres://falso', ADMIN_TOKEN: 'token-teste' };
  const chamar = async (metodo, caminho, corpo, cab) => {
    const r = await conta.tratar(new Request('http://localhost' + caminho, {
      method: metodo,
      headers: Object.assign({ 'Content-Type': 'application/json' }, cab || {}),
      body: metodo === 'GET' ? undefined : JSON.stringify(corpo || {}),
    }), env);
    return { status: r.status, dados: await r.json(),
      cookie: r.headers.get('set-cookie') || '' };
  };
  const admin = { 'X-Admin-Token': 'token-teste' };

  let r = await chamar('GET', '/api/dinka02/marca');
  ok('marca pública sem login', r.status === 200 && r.dados.marca.nome === 'Dinka02');
  r = await chamar('GET', '/api/dinka02/usuarios');
  ok('usuários sem token 401', r.status === 401);
  r = await chamar('POST', '/api/dinka02/redefinir-senha',
    { nome: 'Renato', email: 'renato@exemplo.com', nova_senha: 'minha-senha-1' });
  ok('bootstrap sem token 401', r.status === 401);
  r = await chamar('POST', '/api/dinka02/redefinir-senha',
    { nome: 'Renato', email: 'renato@exemplo.com', nova_senha: 'minha-senha-1' },
    admin);
  ok('primeiro admin nasce com token + senha definida por ele',
    r.status === 200 && r.dados.usuario.perfil === 'admin' &&
    !JSON.stringify(r.dados).includes('pbkdf2'));
  r = await chamar('POST', '/api/dinka02/login',
    { email: 'renato@exemplo.com', senha: 'errada-123' });
  ok('login senha errada 401', r.status === 401);
  r = await chamar('POST', '/api/dinka02/login',
    { email: 'renato@exemplo.com', senha: 'minha-senha-1' });
  ok('login ok com cookie HttpOnly', r.status === 200 &&
    r.cookie.includes('HttpOnly') && !JSON.stringify(r.dados).includes('pbkdf2'));
  const cookie = { Cookie: r.cookie.split(';')[0] };
  const cookieCsrf = Object.assign({ 'X-Requested-With': 'XMLHttpRequest' }, cookie);
  r = await chamar('GET', '/api/dinka02/me', null, cookie);
  ok('me pela sessão', r.dados.usuario.email === 'renato@exemplo.com');
  r = await chamar('PUT', '/api/dinka02/marca',
    { nome: 'Casa Prática', sigla: 'CP', cor: '#00aa55' }, cookie);
  ok('escrita por cookie sem CSRF 403', r.status === 403);
  r = await chamar('PUT', '/api/dinka02/marca',
    { nome: 'Casa Prática', sigla: 'CP', cor: '#00aa55' }, cookieCsrf);
  ok('marca salva pelo admin logado', r.status === 200 &&
    r.dados.marca.nome === 'Casa Prática');
  r = await chamar('PUT', '/api/dinka02/atalhos',
    { atalhos: ['dashboard', 'manual', 'inbox'] }, cookieCsrf);
  ok('atalhos do usuário salvos', r.status === 200 && r.dados.atalhos.length === 3);
  r = await chamar('GET', '/api/dinka02/atalhos', null, cookie);
  ok('atalhos lidos', r.dados.atalhos.includes('manual'));
  r = await chamar('POST', '/api/dinka02/usuarios',
    { nome: 'Ajudante', email: 'ajuda@exemplo.com', senha: 'senha-ajuda-1',
      perfil: 'usuario' }, admin);
  const idAjudante = r.dados.usuario.id;
  ok('usuário comum criado sem hash na resposta', r.status === 201 &&
    !JSON.stringify(r.dados).includes('pbkdf2'));
  r = await chamar('DELETE', '/api/dinka02/usuarios/' + db.usuarios[0].id,
    {}, admin);
  ok('único admin não é excluído', r.status === 409);
  r = await chamar('DELETE', '/api/dinka02/usuarios/' + idAjudante, {}, admin);
  ok('usuário comum excluído', r.status === 200);

  // CRUD manual
  r = await chamar('POST', '/api/dinka02/manual/vendas',
    { cliente_nome: 'Ana', valor: 150, canal: 'whatsapp' });
  ok('venda manual sem token 401', r.status === 401);
  r = await chamar('POST', '/api/dinka02/manual/vendas',
    { cliente_nome: 'Ana', valor: 150, canal: 'whatsapp' }, admin);
  const idVenda = r.dados.venda.id;
  ok('venda manual criada', r.status === 201 && r.dados.venda.fonte === 'manual');
  r = await chamar('PUT', '/api/dinka02/manual/vendas/90',
    { cliente_nome: 'X', valor: 1 }, admin);
  ok('venda sincronizada protegida 409', r.status === 409);
  r = await chamar('PUT', '/api/dinka02/manual/vendas/' + idVenda,
    { estado: 'enviado' }, admin);
  ok('venda manual editada', r.status === 200 && r.dados.venda.estado === 'enviado');
  r = await chamar('POST', '/api/dinka02/manual/compras',
    { fornecedor: 'Fornecedor X', quantidade: 5, custo_unitario: 20,
      produto_id: 7, estado: 'pedida' }, admin);
  const idCompra = r.dados.compra.id;
  ok('compra manual criada com total', r.status === 201 && r.dados.compra.valor === 100);
  r = await chamar('PUT', '/api/dinka02/manual/compras/' + idCompra,
    { estado: 'recebida' }, admin);
  ok('recebimento soma estoque uma vez', r.status === 200 &&
    db.estoque[0].quantidade === 5);
  r = await chamar('PUT', '/api/dinka02/manual/compras/' + idCompra,
    { estado: 'recebida' }, admin);
  ok('recebimento repetido não duplica estoque', db.estoque[0].quantidade === 5);
  r = await chamar('POST', '/api/dinka02/manual/categorias',
    { nome: 'Utilidades', cor: '#123456' }, admin);
  const idCategoria = r.dados.categoria.id;
  ok('categoria manual criada', r.status === 201);
  r = await chamar('DELETE', '/api/dinka02/manual/categorias/91', {}, admin);
  ok('categoria sincronizada protegida 409', r.status === 409);
  r = await chamar('POST', '/api/dinka02/manual/contatos',
    { nome: 'Bia', telefone: '11987654321', tipo: 'Lead' }, admin);
  const idContato = r.dados.contato.id;
  ok('contato manual criado', r.status === 201 &&
    r.dados.contato.telefone === '5511987654321');
  r = await chamar('POST', '/api/dinka02/manual/contatos',
    { nome: 'Outra', telefone: '5511987654321' }, admin);
  ok('contato duplicado 409', r.status === 409);
  r = await chamar('DELETE', '/api/dinka02/manual/contatos/92', {}, admin);
  ok('contato importado não é excluído 409', r.status === 409);
  r = await chamar('GET', '/api/dinka02/notificacoes', null, admin);
  ok('notificações geradas por venda/compra', r.dados.nao_lidas >= 2);
  r = await chamar('POST', '/api/dinka02/notificacoes/marcar-todas-lidas',
    {}, admin);
  r = await chamar('GET', '/api/dinka02/notificacoes', null, admin);
  ok('marcar todas lidas', r.dados.nao_lidas === 0);
  for (const [recurso, id] of [['vendas', idVenda], ['compras', idCompra],
      ['categorias', idCategoria], ['contatos', idContato]]) {
    r = await chamar('DELETE', '/api/dinka02/manual/' + recurso + '/' + id,
      {}, admin);
    ok('excluir manual ' + recurso, r.status === 200);
  }
  r = await chamar('POST', '/api/dinka02/logout', {}, cookieCsrf);
  ok('logout ok', r.status === 200);
  r = await chamar('GET', '/api/dinka02/me', null, cookie);
  ok('sessão encerrada', r.dados.usuario === null);
  const fora = await conta.tratar(
    new Request('http://localhost/api/dinka02/financeiro'), env);
  ok('conta não captura rota da gestão', fora === null);

  console.log(testes + ' testes conta Dinka02');
}
principal().catch((e) => { console.error(e); process.exit(1); });
