// Testes extras do Inbox do Dinka02 — deduplicar, enriquecer, filtro
// por etiqueta e modelos padrão de WhatsApp. Sem banco, sem rede, sem
// enviar nada. SQL mockado em memória, no estilo de teste-inbox.cjs.
// Rodar: node test/teste-inbox-extra.cjs
'use strict';
const assert = require('assert');
const inbox = require('../api/inbox.cjs');

let passou = 0;
function ok(nome, fn) {
  return Promise.resolve().then(fn).then(() => { passou++; console.log('ok -', nome); });
}

// ---------- banco falso em memória ----------
function criarBancoFalso() {
  const db = {
    inbox_contatos: [], inbox_conversas: [], inbox_mensagens: [],
    inbox_modelos: [], inbox_etiquetas: [], inbox_conversa_etiquetas: [],
    inbox_contato_etiquetas: [],
  };
  const seq = {};
  const agora = () => new Date().toISOString();
  const copia = (r) => JSON.parse(JSON.stringify(r));
  function inserir(tabela, campos) {
    seq[tabela] = Math.max(seq[tabela] || 0, campos.id || 0) + (campos.id ? 0 : 1);
    const row = Object.assign({ id: campos.id || seq[tabela],
      criado_em: agora(), atualizado_em: agora() }, campos);
    db[tabela].push(row);
    return copia(row);
  }
  const json = (v) => (typeof v === 'string' ? JSON.parse(v || '{}') : (v || {}));

  async function sql(env, query, params) {
    const q = query.replace(/\s+/g, ' ').toLowerCase();
    const p = params || [];

    if (q.includes('select * from inbox_contatos order by id')) {
      return db.inbox_contatos.slice().sort((a, b) => a.id - b.id).map(copia);
    }
    if (q.includes('update inbox_conversas set contato_id')) {
      const movidas = db.inbox_conversas.filter((c) => c.contato_id === p[0]);
      movidas.forEach((c) => { c.contato_id = p[1]; });
      return movidas.map((c) => ({ id: c.id }));
    }
    if (q.includes('update inbox_mensagens set contato_id')) {
      const movidas = db.inbox_mensagens.filter((m) => m.contato_id === p[0]);
      movidas.forEach((m) => { m.contato_id = p[1]; });
      return movidas.map((m) => ({ id: m.id }));
    }
    if (q.includes('insert into inbox_contato_etiquetas')) {
      const novas = [];
      for (const ce of db.inbox_contato_etiquetas.filter((x) => x.contato_id === p[0])) {
        if (!db.inbox_contato_etiquetas.some((x) =>
            x.contato_id === p[1] && x.etiqueta_id === ce.etiqueta_id)) {
          db.inbox_contato_etiquetas.push(
            { contato_id: p[1], etiqueta_id: ce.etiqueta_id });
          novas.push({ etiqueta_id: ce.etiqueta_id });
        }
      }
      return novas;
    }
    if (q.includes('delete from inbox_contato_etiquetas')) {
      const removidas = db.inbox_contato_etiquetas
        .filter((ce) => ce.contato_id === p[0]);
      db.inbox_contato_etiquetas = db.inbox_contato_etiquetas
        .filter((ce) => ce.contato_id !== p[0]);
      return removidas.map((ce) => ({ etiqueta_id: ce.etiqueta_id }));
    }
    if (q.includes("update inbox_contatos set telefone = ''")) {
      const c = db.inbox_contatos.find((x) => x.id === p[0]);
      if (!c) return [];
      Object.assign(c, { telefone: '', email: '', identificador_externo: null,
        dados: json(p[1]), atualizado_em: agora() });
      return [copia(c)];
    }
    if (q.includes('update inbox_contatos set nome')) {
      const c = db.inbox_contatos.find((x) => x.id === p[0]);
      if (!c) return [];
      Object.assign(c, { nome: p[1], telefone: p[2], email: p[3],
        identificador_externo: p[4], dados: json(p[5]),
        atualizado_em: agora() });
      return [copia(c)];
    }
    if (q.includes('update inbox_contatos set telefone = $2')) {
      const c = db.inbox_contatos.find((x) => x.id === p[0]);
      if (!c) return [];
      Object.assign(c, { telefone: p[1], email: p[2], atualizado_em: agora() });
      return [copia(c)];
    }
    if (q.includes('insert into inbox_modelos')) {
      const ex = db.inbox_modelos.find((m) => m.nome === p[0] && m.canal === p[1]);
      if (ex) return []; // on conflict do nothing
      return [inserir('inbox_modelos',
        { nome: p[0], canal: p[1], texto: p[2], ativo: p[3] })];
    }
    if (q.includes('from inbox_modelos where ($1')) {
      return db.inbox_modelos.filter((m) => !p[0] || m.canal === p[0] || m.canal === '')
        .map(copia);
    }
    if (q.includes('from inbox_conversas c join inbox_contatos')) {
      let i = 0, busca = '', canal = '', estado = '', etiqueta = '';
      if (q.includes('ct.nome ilike')) busca = String(p[i++]).replace(/%/g, '').toLowerCase();
      if (q.includes('c.canal =')) canal = p[i++];
      if (q.includes('c.estado =')) estado = p[i++];
      if (q.includes('e2.nome ilike')) etiqueta = String(p[i++]).replace(/%/g, '').toLowerCase();
      const limite = p[i++], desloc = p[i++];
      return db.inbox_conversas
        .filter((c) => {
          const ct = db.inbox_contatos.find((x) => x.id === c.contato_id) || {};
          if (busca && ![ct.nome, ct.telefone, ct.email, c.ultima_mensagem_resumo]
            .some((v) => String(v || '').toLowerCase().includes(busca))) return false;
          if (canal && c.canal !== canal) return false;
          if (estado && c.estado !== estado) return false;
          if (etiqueta) {
            const nomes = db.inbox_conversa_etiquetas
              .filter((ce) => ce.conversa_id === c.id)
              .map((ce) => (db.inbox_etiquetas.find((e) => e.id === ce.etiqueta_id) || {}).nome || '');
            if (!nomes.some((n) => n.toLowerCase().includes(etiqueta))) return false;
          }
          return true;
        })
        .sort((a, b) => b.id - a.id).slice(desloc, desloc + limite)
        .map((c) => {
          const ct = db.inbox_contatos.find((x) => x.id === c.contato_id) || {};
          return Object.assign(copia(c), { contato_nome: ct.nome,
            contato_telefone: ct.telefone, contato_email: ct.email,
            etiquetas: db.inbox_conversa_etiquetas
              .filter((ce) => ce.conversa_id === c.id)
              .map((ce) => (db.inbox_etiquetas.find((e) => e.id === ce.etiqueta_id) || {}).nome) });
        });
    }
    throw new Error('SQL não simulado no mock: ' + q.slice(0, 120));
  }
  return { db, sql, inserir };
}

function criarApi(banco) {
  const api = inbox.criarInbox({ sql: banco.sql });
  const env = { ADMIN_TOKEN: 'token-teste' };
  const chamarJson = async (metodo, rota, corpo, semAdmin) => {
    const headers = { 'Content-Type': 'application/json' };
    if (!semAdmin) headers['x-admin-token'] = 'token-teste';
    const req = new Request('http://x' + rota, { method: metodo, headers,
      body: corpo == null ? undefined : JSON.stringify(corpo) });
    const r = await api.tratar(req, env);
    return { status: r.status, dados: await r.json() };
  };
  return chamarJson;
}

(async () => {
  await ok('agruparDuplicados: transitivo tel+e-mail, mais antigo é o principal', () => {
    const contatos = [
      { id: 3, nome: 'Ana M.', telefone: '5521976543210', email: 'ANA@exemplo.com' },
      { id: 1, nome: 'Ana', telefone: '5511987654321', email: '' },
      { id: 2, nome: 'Ana Maria', telefone: '(11) 98765-4321', email: 'ana@exemplo.com' },
      { id: 4, nome: 'Beto', telefone: '5531965432109', email: 'beto@exemplo.com' },
    ];
    const antes = JSON.stringify(contatos);
    const grupos = inbox.agruparDuplicados(contatos);
    assert.strictEqual(JSON.stringify(contatos), antes, 'função pura alterou a entrada');
    assert.strictEqual(grupos.length, 1);
    assert.strictEqual(grupos[0].principal.id, 1);
    assert.deepStrictEqual(grupos[0].duplicados.map((c) => c.id), [2, 3]);
    assert(grupos[0].chaves.includes('telefone:5511987654321'));
    assert(grupos[0].chaves.includes('email:ana@exemplo.com'));
  });
  await ok('agruparDuplicados: vazio não agrupa e mesclado fica fora', () => {
    const grupos = inbox.agruparDuplicados([
      { id: 1, nome: 'Sem contato', telefone: '', email: '' },
      { id: 2, nome: 'Outro sem contato', telefone: '', email: '' },
      { id: 3, nome: 'Beto', telefone: '5531965432109', email: '' },
      { id: 4, nome: 'Beto dup', telefone: '+55 31 96543-2109', email: '',
        dados: { estado: 'mesclado', mesclado_para_id: 3 } },
    ]);
    assert.strictEqual(grupos.length, 0);
  });

  await ok('modelos WhatsApp padrão: sem preço fixo, sem promessa, com variáveis', () => {
    const modelos = inbox.MODELOS_WHATSAPP_PADRAO;
    assert(modelos.length >= 5);
    for (const m of modelos) {
      assert.strictEqual(m.canal, 'whatsapp', m.nome);
      assert(!/R\$\s*\d/.test(m.texto), 'preço fixo em ' + m.nome);
      assert.strictEqual(inbox.validarRascunho(m.texto, {}).length, 0, m.nome);
      const baixo = m.texto.toLowerCase();
      for (const p of inbox.PROMESSAS_PROIBIDAS)
        assert(!baixo.includes(p), 'promessa "' + p + '" em ' + m.nome);
    }
    const preco = modelos.find((m) => m.nome.includes('Preço'));
    assert(preco.texto.includes('{{produto}}') && preco.texto.includes('{{preco}}'));
    assert(modelos.some((m) => m.nome.includes('Saudação')));
    assert(modelos.some((m) => m.nome.includes('pagamento na entrega')));
    assert(modelos.some((m) => m.nome.includes('Pós-venda')));
    assert(modelos.some((m) => m.nome.includes('Contenção')));
    // Variável preenchida entra; sem valor, continua visível (não inventa).
    assert.strictEqual(
      inbox.aplicarModelo(preco.texto, { nome: 'Ana', produto: 'Aspirador', preco: 139.99 })
        .includes('Aspirador está por R$ 139,99'), true);
    assert(inbox.aplicarModelo(preco.texto, { nome: 'Ana' }).includes('{{preco}}'));
  });

  // ----- deduplicar pela rota -----
  const banco = criarBancoFalso();
  const { db, inserir } = banco;
  inserir('inbox_contatos', { id: 1, nome: 'Ana', canal: 'whatsapp',
    identificador_externo: '5511987654321', telefone: '5511987654321',
    email: '', origem: 'whatsapp_webhook', dados: { cidade: 'SP' } });
  inserir('inbox_contatos', { id: 2, nome: 'Ana Maria', canal: 'manual',
    identificador_externo: null, telefone: '(11) 98765-4321',
    email: 'ana@exemplo.com', origem: 'csv', dados: { bairro: 'Centro' } });
  inserir('inbox_contatos', { id: 3, nome: 'Ana M.', canal: 'email',
    identificador_externo: null, telefone: '5521976543210',
    email: 'ANA@exemplo.com', origem: 'csv', dados: {} });
  inserir('inbox_contatos', { id: 4, nome: 'Beto', canal: 'whatsapp',
    identificador_externo: '5531965432109', telefone: '5531965432109',
    email: 'beto@exemplo.com', origem: 'csv', dados: {} });
  inserir('inbox_etiquetas', { id: 1, nome: 'lead-quente', cor: '', descricao: '' });
  inserir('inbox_etiquetas', { id: 2, nome: 'paga-na-entrega', cor: '', descricao: '' });
  inserir('inbox_conversas', { id: 10, contato_id: 2, canal: 'manual',
    estado: 'aberta', nao_lidas: 0, ultima_mensagem_resumo: '' });
  inserir('inbox_conversas', { id: 11, contato_id: 3, canal: 'email',
    estado: 'aberta', nao_lidas: 0, ultima_mensagem_resumo: '' });
  inserir('inbox_conversas', { id: 12, contato_id: 4, canal: 'whatsapp',
    estado: 'aberta', nao_lidas: 0, ultima_mensagem_resumo: '' });
  inserir('inbox_mensagens', { id: 20, conversa_id: 10, contato_id: 2,
    canal: 'manual', direcao: 'entrada', estado: 'recebida', texto: 'oi' });
  db.inbox_conversa_etiquetas.push({ conversa_id: 10, etiqueta_id: 1 });
  db.inbox_contato_etiquetas.push({ contato_id: 2, etiqueta_id: 1 },
    { contato_id: 3, etiqueta_id: 2 });
  const chamar = criarApi(banco);

  await ok('deduplicar: sem Admin é 401; funde no mais antigo sem apagar linha', async () => {
    const sem = await chamar('POST', '/api/inbox/deduplicar', {}, true);
    assert.strictEqual(sem.status, 401);
    const r = await chamar('POST', '/api/inbox/deduplicar', {});
    assert.strictEqual(r.status, 200, JSON.stringify(r.dados));
    assert.strictEqual(r.dados.grupos, 1);
    assert.strictEqual(r.dados.mesclados, 2);
    assert.strictEqual(db.inbox_contatos.length, 4, 'apagou linha!');
    const principal = db.inbox_contatos.find((c) => c.id === 1);
    assert.strictEqual(principal.nome, 'Ana', 'sobrescreveu nome do principal');
    assert.strictEqual(principal.email, 'ana@exemplo.com', 'não preencheu e-mail vazio');
    assert.strictEqual(principal.dados.cidade, 'SP');
    assert.strictEqual(principal.dados.bairro, 'Centro', 'não herdou dados do duplicado');
    for (const id of [2, 3]) {
      const dup = db.inbox_contatos.find((c) => c.id === id);
      assert.strictEqual(dup.dados.estado, 'mesclado');
      assert.strictEqual(dup.dados.mesclado_para_id, 1);
      assert.strictEqual(dup.telefone, '', 'telefone do mesclado devia liberar o índice único');
      assert(dup.dados.telefone_original, 'telefone original não guardado em dados');
    }
    assert.strictEqual(db.inbox_conversas.find((c) => c.id === 10).contato_id, 1);
    assert.strictEqual(db.inbox_conversas.find((c) => c.id === 11).contato_id, 1);
    assert.strictEqual(db.inbox_conversas.find((c) => c.id === 12).contato_id, 4);
    assert.strictEqual(db.inbox_mensagens[0].contato_id, 1);
    assert.deepStrictEqual(
      db.inbox_contato_etiquetas.filter((ce) => ce.contato_id === 1)
        .map((ce) => ce.etiqueta_id).sort(), [1, 2]);
  });
  await ok('deduplicar de novo é idempotente (grupos=0, mesclados=0)', async () => {
    const r = await chamar('POST', '/api/inbox/deduplicar', {});
    assert.strictEqual(r.dados.grupos, 0);
    assert.strictEqual(r.dados.mesclados, 0);
  });
  await ok('conversas ?etiqueta= filtra sem quebrar canal/estado', async () => {
    const todas = await chamar('GET', '/api/inbox/conversas');
    assert.strictEqual(todas.dados.conversas.length, 3);
    const filtrada = await chamar('GET', '/api/inbox/conversas?etiqueta=lead-quente');
    assert.strictEqual(filtrada.dados.conversas.length, 1);
    assert.strictEqual(filtrada.dados.conversas[0].id, 10);
    assert.deepStrictEqual(filtrada.dados.conversas[0].etiquetas, ['lead-quente']);
    const combinada = await chamar('GET',
      '/api/inbox/conversas?etiqueta=lead&canal=email');
    assert.strictEqual(combinada.dados.conversas.length, 0);
    const porEstado = await chamar('GET',
      '/api/inbox/conversas?etiqueta=lead&estado=aberta');
    assert.strictEqual(porEstado.dados.conversas.length, 1);
  });

  // ----- enriquecer pela rota -----
  const banco2 = criarBancoFalso();
  const ins2 = banco2.inserir;
  ins2('inbox_contatos', { id: 1, nome: 'Carla Souza', canal: 'email',
    identificador_externo: null, telefone: '', email: 'carla@antigo.com',
    origem: 'csv', dados: {} });
  ins2('inbox_contatos', { id: 2, nome: 'Diego Lima', canal: 'motos',
    identificador_externo: 'motos:7', telefone: '5531965432109', email: '',
    origem: 'motos', dados: {} });
  ins2('inbox_contatos', { id: 3, nome: 'João Silva', canal: 'manual',
    identificador_externo: null, telefone: '', email: '', origem: 'csv', dados: {} });
  ins2('inbox_contatos', { id: 4, nome: 'Joao Silva', canal: 'manual',
    identificador_externo: null, telefone: '', email: '', origem: 'csv', dados: {} });
  ins2('inbox_contatos', { id: 5, nome: 'Eva Prado', canal: 'manual',
    identificador_externo: null, telefone: '', email: '', origem: 'csv', dados: {} });
  const chamar2 = criarApi(banco2);

  await ok('enriquecer: preenche vazio, nunca sobrescreve, conta sem casamento', async () => {
    const sem = await chamar2('POST', '/api/inbox/enriquecer',
      { contatos: [] }, true);
    assert.strictEqual(sem.status, 401);
    const r = await chamar2('POST', '/api/inbox/enriquecer', { contatos: [
      // Casa por nome normalizado: telefone entra, e-mail existente fica.
      { nome: 'carla souza', telefone: '21 97654-3210', email: 'nova@exemplo.com' },
      // Casa por id de origem (motos:7): e-mail entra, telefone fica.
      { id: 7, nome: 'Outro Nome', telefone: '11 91111-2222', email: 'diego@exemplo.com' },
      // Nome ambíguo (dois João Silva): não chuta.
      { nome: 'João Silva', telefone: '11 93333-4444', email: 'joao@exemplo.com' },
      // Sem casamento nenhum.
      { nome: 'Ninguém Conhecido', telefone: '11 95555-6666' },
      // Telefone já é da Carla: não rouba (índice único); e-mail entra.
      { nome: 'Eva Prado', telefone: '+55 21 97654-3210', email: 'eva@exemplo.com' },
    ] });
    assert.strictEqual(r.status, 200, JSON.stringify(r.dados));
    assert.strictEqual(r.dados.atualizados, 3);
    assert.strictEqual(r.dados.sem_casamento, 2);
    const porId = (id) => banco2.db.inbox_contatos.find((c) => c.id === id);
    assert.strictEqual(porId(1).telefone, '5521976543210');
    assert.strictEqual(porId(1).email, 'carla@antigo.com', 'sobrescreveu e-mail!');
    assert.strictEqual(porId(2).telefone, '5531965432109', 'sobrescreveu telefone!');
    assert.strictEqual(porId(2).email, 'diego@exemplo.com');
    assert.strictEqual(porId(3).telefone, '', 'nome ambíguo não devia casar');
    assert.strictEqual(porId(4).telefone, '');
    assert.strictEqual(porId(5).telefone, '', 'telefone de outro contato não entra');
    assert.strictEqual(porId(5).email, 'eva@exemplo.com');
    assert.strictEqual(banco2.db.inbox_contatos.length, 5, 'criou contato novo!');
    const invalido = await chamar2('POST', '/api/inbox/enriquecer', {});
    assert.strictEqual(invalido.status, 400);
  });

  // ----- modelos padrão pela rota -----
  await ok('modelos/padrao-whatsapp: semeia, idempotente e aparece na lista', async () => {
    const sem = await chamar2('POST', '/api/inbox/modelos/padrao-whatsapp', {}, true);
    assert.strictEqual(sem.status, 401);
    const total = inbox.MODELOS_WHATSAPP_PADRAO.length;
    const r = await chamar2('POST', '/api/inbox/modelos/padrao-whatsapp', {});
    assert.strictEqual(r.status, 200, JSON.stringify(r.dados));
    assert.strictEqual(r.dados.criados, total);
    assert.strictEqual(r.dados.existentes, 0);
    const deNovo = await chamar2('POST', '/api/inbox/modelos/padrao-whatsapp', {});
    assert.strictEqual(deNovo.dados.criados, 0);
    assert.strictEqual(deNovo.dados.existentes, total);
    assert.strictEqual(banco2.db.inbox_modelos.length, total, 'duplicou modelo');
    const lista = await chamar2('GET', '/api/inbox/modelos?canal=whatsapp');
    assert.strictEqual(lista.dados.modelos.length, total);
    assert(lista.dados.modelos.every((m) => m.canal === 'whatsapp'));
    assert(lista.dados.modelos.some((m) => m.nome.includes('Contenção')));
  });

  console.log('\n' + passou + ' testes passaram.');
})().catch((e) => { console.error('FALHOU:', e.stack || e.message); process.exit(1); });
