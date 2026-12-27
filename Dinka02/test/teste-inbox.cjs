// Testes do Inbox do Dinka02 — sem banco, sem rede, sem enviar nada.
// SQL mockado em memória (simula as consultas do api/inbox.cjs).
// Rodar: node test/teste-inbox.cjs
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const inbox = require('../api/inbox.cjs');

let passou = 0;
function ok(nome, fn) {
  return Promise.resolve().then(fn).then(() => { passou++; console.log('ok -', nome); });
}

// ---------- banco falso em memória ----------
function criarBancoFalso() {
  const db = {
    canais: [
      { id: 1, nome: 'Casa Prática — WhatsApp', tipo: 'whatsapp', grupo: 'redes_sociais',
        estado: 'a_criar', papel: 'principal', identificador: '', adaptador: '',
        leitura: false, escrita: false },
      { id: 2, nome: 'E-mail da loja', tipo: 'email', grupo: 'redes_sociais',
        estado: 'vinculado', papel: 'principal', identificador: '', adaptador: 'smtp',
        leitura: true, escrita: true },
      { id: 3, nome: 'Casa Prática — Facebook', tipo: 'facebook', grupo: 'redes_sociais',
        estado: 'aquecendo', papel: 'principal', identificador: '', adaptador: '',
        leitura: false, escrita: false },
    ],
    inbox_contatos: [], inbox_conversas: [], inbox_mensagens: [],
    inbox_modelos: [], inbox_etiquetas: [], inbox_conversa_etiquetas: [],
    inbox_importacoes: [],
  };
  const seq = {};
  const agora = () => new Date().toISOString();
  const copia = (r) => JSON.parse(JSON.stringify(r));
  function inserir(tabela, campos) {
    seq[tabela] = (seq[tabela] || 0) + 1;
    const row = Object.assign({ id: seq[tabela], criado_em: agora(),
      atualizado_em: agora() }, campos);
    db[tabela].push(row);
    return copia(row);
  }
  const json = (v) => (typeof v === 'string' ? JSON.parse(v || '{}') : (v || {}));

  async function sql(env, query, params) {
    const q = query.replace(/\s+/g, ' ').toLowerCase();
    const p = params || [];

    if (q.includes('from inbox_conversas group by canal, estado')) {
      const mapa = {};
      for (const c of db.inbox_conversas) {
        const k = c.canal + '|' + c.estado;
        mapa[k] = mapa[k] || { canal: c.canal, estado: c.estado, total: 0, nao_lidas: 0 };
        mapa[k].total++; mapa[k].nao_lidas += c.nao_lidas || 0;
      }
      return Object.values(mapa);
    }
    if (q.includes('from inbox_mensagens group by direcao, estado')) {
      const mapa = {};
      for (const m of db.inbox_mensagens) {
        const k = m.direcao + '|' + m.estado;
        mapa[k] = mapa[k] || { direcao: m.direcao, estado: m.estado, total: 0 };
        mapa[k].total++;
      }
      return Object.values(mapa);
    }
    if (q.includes('as rascunhos_aguardando_aprovacao')) {
      return [{ contatos: db.inbox_contatos.length, conversas: db.inbox_conversas.length,
        nao_lidas: db.inbox_conversas.reduce((s, c) => s + (c.nao_lidas || 0), 0),
        rascunhos_aguardando_aprovacao: db.inbox_mensagens.filter((m) => m.estado === 'rascunho').length,
        aprovadas_sem_enviar: db.inbox_mensagens.filter((m) => m.estado === 'aprovada_sem_enviar').length,
        modelos_ativos: db.inbox_modelos.filter((m) => m.ativo).length,
        etiquetas: db.inbox_etiquetas.length }];
    }
    if (q.includes('count(*)::int as total from inbox_mensagens where direcao')) {
      return [{ total: db.inbox_mensagens.filter((m) =>
        m.direcao === 'saida' && m.texto === p[0]).length }];
    }
    if (q.includes('from canais order by grupo')) return db.canais.map(copia);
    if (q.includes('from canais where tipo')) {
      return db.canais.filter((c) => c.tipo === p[0]).map(copia);
    }
    if (q.includes('from canais where id')) {
      return db.canais.filter((c) => c.id === p[0]).map(copia);
    }
    if (q.includes('from inbox_conversas c join inbox_contatos') && q.includes('where c.id')) {
      return db.inbox_conversas.filter((c) => c.id === p[0]).map((c) => {
        const ct = db.inbox_contatos.find((x) => x.id === c.contato_id) || {};
        return Object.assign(copia(c), { contato_nome: ct.nome,
          contato_telefone: ct.telefone, contato_email: ct.email,
          contato_canal: ct.canal, contato_identificador: ct.identificador_externo });
      });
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
    if (q.includes('from inbox_mensagens where conversa_id')) {
      return db.inbox_mensagens.filter((m) => m.conversa_id === p[0]).map(copia);
    }
    if (q.includes('from inbox_conversa_etiquetas ce join')) {
      return db.inbox_conversa_etiquetas.filter((ce) => ce.conversa_id === p[0])
        .map((ce) => db.inbox_etiquetas.find((e) => e.id === ce.etiqueta_id))
        .filter(Boolean).map(copia);
    }
    if (q.includes('from inbox_contatos where (canal')) {
      const [canal, ident, tel, email] = p;
      const achado = db.inbox_contatos.find((c) =>
        (ident && c.canal === canal && c.identificador_externo === ident) ||
        (tel && c.telefone === tel) || (email && c.email === email));
      return achado ? [copia(achado)] : [];
    }
    if (q.includes('from inbox_contatos where 1=1')) {
      let i = 0, busca = '', canal = '';
      if (q.includes('nome ilike')) busca = String(p[i++]).replace(/%/g, '').toLowerCase();
      if (q.includes('and canal =')) canal = p[i++];
      const limite = p[i++], desloc = p[i++];
      return db.inbox_contatos.filter((c) =>
        (!busca || [c.nome, c.telefone, c.email]
          .some((v) => String(v || '').toLowerCase().includes(busca))) &&
        (!canal || c.canal === canal))
        .slice(desloc, desloc + limite).map(copia);
    }
    if (q.includes('insert into inbox_contatos')) {
      return [inserir('inbox_contatos', { nome: p[0], canal: p[1],
        identificador_externo: p[2], telefone: p[3], email: p[4],
        origem: p[5], dados: json(p[6]) })];
    }
    if (q.includes('update inbox_contatos')) {
      const c = db.inbox_contatos.find((x) => x.id === p[0]);
      if (!c) return [];
      Object.assign(c, { nome: p[1], canal: p[2], identificador_externo: p[3],
        telefone: p[4], email: p[5], origem: p[6], dados: json(p[7]),
        atualizado_em: agora() });
      return [copia(c)];
    }
    if (q.includes('from inbox_contatos where id')) {
      return db.inbox_contatos.filter((c) => c.id === p[0]).map(copia);
    }
    if (q.includes('insert into inbox_conversas')) {
      return [inserir('inbox_conversas', { contato_id: p[0], canal: p[1],
        canal_id: p[2], identificador_externo: p[3], estado: 'aberta',
        nao_lidas: 0, ultima_mensagem_em: p[4] ? agora() : null,
        ultima_mensagem_resumo: p[4] || '', dados: {} })];
    }
    if (q.includes('from inbox_conversas where canal')) {
      return db.inbox_conversas.filter((c) =>
        c.canal === p[0] && c.identificador_externo === p[1]).map(copia);
    }
    if (q.includes('update inbox_conversas set canal_id')) {
      const c = db.inbox_conversas.find((x) => x.id === p[0]);
      if (!c) return [];
      c.canal_id = p[1]; return [copia(c)];
    }
    if (q.includes('update inbox_conversas set nao_lidas = nao_lidas')) {
      const c = db.inbox_conversas.find((x) => x.id === p[0]);
      if (!c) return [];
      c.nao_lidas = (c.nao_lidas || 0) + p[1];
      c.ultima_mensagem_em = agora(); c.ultima_mensagem_resumo = p[2];
      c.estado = p[3]; return [copia(c)];
    }
    if (q.includes('update inbox_conversas set nao_lidas = 0')) {
      const c = db.inbox_conversas.find((x) => x.id === p[0]);
      if (!c) return [];
      c.nao_lidas = 0; return [copia(c)];
    }
    if (q.includes('update inbox_conversas set estado')) {
      const c = db.inbox_conversas.find((x) => x.id === p[0]);
      if (!c) return [];
      c.estado = p[1]; return [copia(c)];
    }
    if (q.includes('from inbox_conversas where id')) {
      return db.inbox_conversas.filter((c) => c.id === p[0]).map(copia);
    }
    if (q.includes('insert into inbox_mensagens')) {
      if (p[3] && db.inbox_mensagens.some((m) =>
          m.canal === p[2] && m.external_id === p[3])) return []; // idempotência
      return [inserir('inbox_mensagens', { conversa_id: p[0], contato_id: p[1],
        canal: p[2], external_id: p[3], direcao: p[4], estado: p[5],
        autor: p[6], texto: p[7], tipo: p[8], modelo_id: p[9],
        aprovada_em: null, aprovada_por: '', rejeitada_motivo: '',
        dados: json(p[10]) })];
    }
    if (q.includes('update inbox_mensagens set estado')) {
      const m = db.inbox_mensagens.find((x) => x.id === p[0]);
      if (!m) return [];
      m.estado = p[1];
      if (p[1] === 'aprovada_sem_enviar') m.aprovada_em = agora();
      m.aprovada_por = p[2]; m.rejeitada_motivo = p[3];
      m.dados = Object.assign({}, m.dados, json(p[4]));
      return [copia(m)];
    }
    if (q.includes('update inbox_mensagens set dados')) {
      const m = db.inbox_mensagens.find((x) =>
        x.canal === p[0] && x.external_id === p[1]);
      if (!m) return [];
      m.dados = Object.assign({}, m.dados, json(p[2]));
      return [{ id: m.id }];
    }
    if (q.includes('from inbox_mensagens where id')) {
      return db.inbox_mensagens.filter((m) => m.id === p[0]).map(copia);
    }
    if (q.includes('insert into inbox_modelos')) {
      const ex = db.inbox_modelos.find((m) => m.nome === p[0] && m.canal === p[1]);
      if (ex) { ex.texto = p[2]; ex.ativo = p[3]; return [copia(ex)]; }
      return [inserir('inbox_modelos', { nome: p[0], canal: p[1], texto: p[2], ativo: p[3] })];
    }
    if (q.includes('update inbox_modelos')) {
      const m = db.inbox_modelos.find((x) => x.id === p[0]);
      if (!m) return [];
      Object.assign(m, { nome: p[1], canal: p[2], texto: p[3], ativo: p[4] });
      return [copia(m)];
    }
    if (q.includes('delete from inbox_modelos')) {
      const i = db.inbox_modelos.findIndex((x) => x.id === p[0]);
      if (i < 0) return [];
      db.inbox_modelos.splice(i, 1); return [{ id: p[0] }];
    }
    if (q.includes('from inbox_modelos where ($1')) {
      return db.inbox_modelos.filter((m) => !p[0] || m.canal === p[0] || m.canal === '')
        .map(copia);
    }
    if (q.includes('from inbox_modelos where id')) {
      return db.inbox_modelos.filter((m) => m.id === p[0]).map(copia);
    }
    if (q.includes('insert into inbox_etiquetas')) {
      const ex = db.inbox_etiquetas.find((e) =>
        e.nome.toLowerCase() === String(p[0]).toLowerCase());
      if (ex) { ex.cor = p[1]; ex.descricao = p[2]; return [copia(ex)]; }
      return [inserir('inbox_etiquetas', { nome: p[0], cor: p[1], descricao: p[2] })];
    }
    if (q.includes('update inbox_etiquetas')) {
      const e = db.inbox_etiquetas.find((x) => x.id === p[0]);
      if (!e) return [];
      Object.assign(e, { nome: p[1], cor: p[2], descricao: p[3] });
      return [copia(e)];
    }
    if (q.includes('delete from inbox_etiquetas')) {
      const i = db.inbox_etiquetas.findIndex((x) => x.id === p[0]);
      if (i < 0) return [];
      db.inbox_etiquetas.splice(i, 1);
      db.inbox_conversa_etiquetas = db.inbox_conversa_etiquetas
        .filter((ce) => ce.etiqueta_id !== p[0]);
      return [{ id: p[0] }];
    }
    if (q.includes('from inbox_etiquetas order by nome')) {
      return db.inbox_etiquetas.map(copia);
    }
    if (q.includes('from inbox_etiquetas where id')) {
      return db.inbox_etiquetas.filter((e) => e.id === p[0]).map(copia);
    }
    if (q.includes('insert into inbox_conversa_etiquetas')) {
      if (db.inbox_conversa_etiquetas.some((ce) =>
          ce.conversa_id === p[0] && ce.etiqueta_id === p[1])) return [];
      db.inbox_conversa_etiquetas.push({ conversa_id: p[0], etiqueta_id: p[1] });
      return [{ conversa_id: p[0], etiqueta_id: p[1] }];
    }
    if (q.includes('delete from inbox_conversa_etiquetas')) {
      db.inbox_conversa_etiquetas = db.inbox_conversa_etiquetas.filter((ce) =>
        !(ce.conversa_id === p[0] && ce.etiqueta_id === p[1]));
      return [{ etiqueta_id: p[1] }];
    }
    if (q.includes('insert into inbox_importacoes')) {
      return [inserir('inbox_importacoes', { formato: p[0], total_recebidos: p[1],
        novos: p[2], atualizados: p[3], duplicados: p[4], ignorados: p[5],
        enviados: 0 })];
    }
    throw new Error('SQL não simulado no mock: ' + q.slice(0, 120));
  }
  return { db, sql };
}

// ---------- testes ----------
(async () => {
  await ok('normalizarTelefone/e-mail: formatos viram um só (dedupe)', () => {
    assert.strictEqual(inbox.normalizarTelefone('(11) 98765-4321'), '5511987654321');
    assert.strictEqual(inbox.normalizarTelefone('+55 11 98765-4321'), '5511987654321');
    assert.strictEqual(inbox.normalizarTelefone('005511987654321'), '5511987654321');
    assert.strictEqual(inbox.normalizarTelefone('11 3456-7890'), '551134567890');
    assert.strictEqual(inbox.normalizarTelefone('123'), '');
    assert.strictEqual(inbox.normalizarEmail('  Maria@Exemplo.COM '), 'maria@exemplo.com');
    assert.strictEqual(inbox.normalizarEmail('sem-arroba'), '');
  });
  await ok('parseCsv: ; com aspas e cabeçalho; parseVcard: vários cartões', () => {
    const csv = 'nome;telefone;email;cidade\n"Ana; Maria";(11) 98765-4321;ana@exemplo.com;SP\nBeto;;beto@exemplo.com;RJ';
    const lista = inbox.parseCsv(csv);
    assert.strictEqual(lista.length, 2);
    assert.strictEqual(lista[0].nome, 'Ana; Maria');
    assert.strictEqual(lista[0].dados.cidade, 'SP');
    const vcf = 'BEGIN:VCARD\nVERSION:3.0\nFN:Carla Souza\nTEL;TYPE=CELL:+55 21 97654-3210\nEMAIL:carla@exemplo.com\nEND:VCARD\n' +
      'BEGIN:VCARD\nN:Lima;Diego;;;\nTEL:21976540000\nEND:VCARD';
    const cards = inbox.parseVcard(vcf);
    assert.strictEqual(cards.length, 2);
    assert.strictEqual(cards[1].nome, 'Diego Lima');
  });
  await ok('validarRascunho: promessa proibida e preço divergente barram', () => {
    assert(inbox.validarRascunho('Emagreça com milagre!', {}).length >= 1);
    assert(inbox.validarRascunho('Sai por R$ 99,90 hoje', { preco_checkout: 139.99 })
      .some((x) => x.includes('checkout')));
    assert.strictEqual(inbox.validarRascunho(
      'Sai por R$ 139,99, paga na entrega', { preco_checkout: 139.99 }).length, 0);
    assert(inbox.validarRascunho('oi', { identicos_recentes: 25 })
      .some((x) => x.includes('massa')));
    assert.strictEqual(inbox.aplicarModelo('Olá {{primeiro_nome}}!',
      { nome: 'Ana Maria' }), 'Olá Ana!');
  });
  await ok('extrairWebhookWhatsApp + estadoCanalInbox', () => {
    const payload = { entry: [{ changes: [{ value: {
      metadata: { phone_number_id: '123', display_phone_number: '5511000000000' },
      contacts: [{ wa_id: '5511987654321', profile: { name: 'Ana' } }],
      messages: [{ id: 'wamid.1', from: '5511987654321', type: 'text',
        timestamp: '1767225600', text: { body: 'Oi, ainda tem?' } }],
      statuses: [{ id: 'wamid.0', status: 'delivered', recipient_id: '5511987654321' }],
    } }] }] };
    const ex = inbox.extrairWebhookWhatsApp(payload);
    assert.strictEqual(ex.mensagens[0].texto, 'Oi, ainda tem?');
    assert.strictEqual(ex.mensagens[0].nome, 'Ana');
    assert.strictEqual(ex.statuses[0].status, 'delivered');
    assert.strictEqual(inbox.estadoCanalInbox(
      { estado: 'a_criar', escrita: false, tipo: 'whatsapp' }).conectado, false);
    assert.strictEqual(inbox.estadoCanalInbox(
      { estado: 'vinculado', escrita: false, tipo: 'whatsapp' }).conectado, false);
    assert.strictEqual(inbox.estadoCanalInbox(
      { estado: 'vinculado', escrita: true, tipo: 'whatsapp' }).conectado, true);
    assert.strictEqual(inbox.estadoCanalInbox(null, 'instagram').estado, 'nao_cadastrado');
  });
  await ok('schema inbox.sql: tabelas e índices únicos de idempotência', () => {
    const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'inbox.sql'), 'utf8');
    for (const t of ['inbox_contatos', 'inbox_conversas', 'inbox_mensagens',
      'inbox_modelos', 'inbox_etiquetas', 'inbox_conversa_etiquetas',
      'inbox_contato_etiquetas', 'inbox_importacoes'])
      assert(schema.includes('create table if not exists ' + t), t);
    assert(schema.includes('inbox_contatos_canal_externo_idx'));
    assert(schema.includes('inbox_mensagens_canal_externo_idx'));
    assert(schema.includes("'aprovada_sem_enviar'"));
  });

  // Rotas com mock
  const { db, sql } = criarBancoFalso();
  const api = inbox.criarInbox({ sql });
  const env = { ADMIN_TOKEN: 'token-teste', WHATSAPP_VERIFY_TOKEN: 'verifica-teste' };
  const chamar = async (metodo, rota, corpo, extraEnv, semAdmin) => {
    const headers = { 'Content-Type': 'application/json' };
    if (!semAdmin) headers['x-admin-token'] = 'token-teste';
    const req = new Request('http://x' + rota, { method: metodo, headers,
      body: corpo == null ? undefined
        : (typeof corpo === 'string' ? corpo : JSON.stringify(corpo)) });
    const r = await api.tratar(req, Object.assign({}, env, extraEnv || {}));
    return r;
  };
  const chamarJson = async (...args) => {
    const r = await chamar(...args);
    return { status: r.status, dados: await r.json() };
  };

  await ok('rotas: fora do Inbox devolve null; sem Admin é 401', async () => {
    const fora = await api.tratar(new Request('http://x/api/resumo'), env);
    assert.strictEqual(fora, null);
    const sem = await chamarJson('GET', '/api/inbox/resumo', null, null, true);
    assert.strictEqual(sem.status, 401);
  });

  const csv = 'nome,telefone,email\nAna Maria,(11) 98765-4321,ana@exemplo.com\n' +
    'Ana de novo,+55 11 98765-4321,ana@exemplo.com\nBeto,,beto@exemplo.com\nSem contato,,';
  await ok('importar CSV: dedupe, ignorado sem contato, enviados=0', async () => {
    const r = await chamarJson('POST', '/api/inbox/importar-contatos',
      { formato: 'csv', conteudo: csv });
    assert.strictEqual(r.status, 200, JSON.stringify(r.dados));
    assert.strictEqual(r.dados.novos, 2);
    assert.strictEqual(r.dados.duplicados_no_arquivo, 1);
    assert.strictEqual(r.dados.ignorados, 1);
    assert.strictEqual(r.dados.enviados, 0);
    assert.strictEqual(db.inbox_mensagens.length, 0, 'importação criou mensagem!');
    assert.strictEqual(db.inbox_contatos.length, 2);
    assert.strictEqual(db.inbox_contatos[0].telefone, '5511987654321');
  });
  await ok('importar de novo é idempotente (atualiza, não duplica)', async () => {
    const r = await chamarJson('POST', '/api/inbox/importar-contatos',
      { formato: 'csv', conteudo: csv });
    assert.strictEqual(r.dados.novos, 0);
    assert.strictEqual(db.inbox_contatos.length, 2);
    assert.strictEqual(db.inbox_conversas.length, 2);
  });
  await ok('importar Motos (contatos[]) e vCard; limite anti-massa 413', async () => {
    const r = await chamarJson('POST', '/api/inbox/importar-contatos', {
      formato: 'motos',
      contatos: [{ id: 7, name: 'Cliente Motos', phone: '21 97654-3210',
        email: 'motos@exemplo.com' }] });
    assert.strictEqual(r.dados.novos, 1);
    const v = await chamarJson('POST', '/api/inbox/importar-contatos', {
      formato: 'vcard',
      conteudo: 'BEGIN:VCARD\nFN:Eva\nTEL:+55 31 96543-2109\nEND:VCARD' });
    assert.strictEqual(v.dados.novos, 1);
    const muitos = Array.from({ length: 501 }, (_, i) =>
      ({ nome: 'P' + i, telefone: '1190000' + String(1000 + i) }));
    const limite = await chamarJson('POST', '/api/inbox/importar-contatos',
      { formato: 'motos', contatos: muitos });
    assert.strictEqual(limite.status, 413);
  });

  let conversaAna, modeloId;
  await ok('resumo + conversas com busca/canal; canal WhatsApp não conectado', async () => {
    const resumo = await chamarJson('GET', '/api/inbox/resumo');
    assert.strictEqual(resumo.dados.contatos, 4);
    assert(resumo.dados.por_canal_estado.some((x) => x.canal === 'whatsapp'));
    const wa = resumo.dados.canais.find((c) => c.tipo === 'whatsapp');
    assert.strictEqual(wa.conectado, false);
    assert(wa.motivo.includes('a_criar'));
    const lista = await chamarJson('GET', '/api/inbox/conversas?busca=Ana&canal=whatsapp');
    assert.strictEqual(lista.dados.conversas.length, 1);
    conversaAna = lista.dados.conversas[0].id;
    assert.strictEqual(lista.dados.conversas[0].contato_nome, 'Ana Maria');
  });
  await ok('modelos/etiquetas CRUD + etiqueta na conversa filtra a lista', async () => {
    const mod = await chamarJson('POST', '/api/inbox/modelos', {
      nome: 'Saudação', canal: 'whatsapp',
      texto: 'Olá {{primeiro_nome}}! Posso ajudar?' });
    assert.strictEqual(mod.status, 201);
    modeloId = mod.dados.modelo.id;
    const proibido = await chamarJson('POST', '/api/inbox/modelos',
      { nome: 'Ruim', texto: 'Emagreça já' });
    assert.strictEqual(proibido.status, 422);
    const et = await chamarJson('POST', '/api/inbox/etiquetas',
      { nome: 'lead-quente', cor: 'verde' });
    assert.strictEqual(et.status, 201);
    const lig = await chamarJson('POST',
      '/api/inbox/conversa/' + conversaAna + '/etiquetas', { nome: 'lead-quente' });
    assert.strictEqual(lig.dados.etiquetas.length, 1);
    const filtrada = await chamarJson('GET', '/api/inbox/conversas?etiqueta=lead');
    assert.strictEqual(filtrada.dados.conversas.length, 1);
    const upd = await chamarJson('POST', '/api/inbox/modelos/' + modeloId,
      { texto: 'Olá {{primeiro_nome}}! Tudo bem?' });
    assert.strictEqual(upd.dados.modelo.texto, 'Olá {{primeiro_nome}}! Tudo bem?');
  });
  await ok('rascunho por modelo -> aprovar = aprovada_sem_enviar (não finge envio)', async () => {
    const r = await chamarJson('POST',
      '/api/inbox/conversa/' + conversaAna + '/rascunho', { modelo_id: modeloId });
    assert.strictEqual(r.status, 201, JSON.stringify(r.dados));
    assert.strictEqual(r.dados.mensagem.texto, 'Olá Ana! Tudo bem?');
    assert.strictEqual(r.dados.mensagem.estado, 'rascunho');
    assert.strictEqual(r.dados.enviado, false);
    const ap = await chamarJson('POST',
      '/api/inbox/mensagem/' + r.dados.mensagem.id + '/aprovar', {});
    assert.strictEqual(ap.dados.estado, 'aprovada_sem_enviar');
    assert.strictEqual(ap.dados.enviado, false);
    assert.strictEqual(ap.dados.canal.conectado, false);
    assert(ap.dados.aviso.includes('NÃO enviada'));
    const deNovo = await chamarJson('POST',
      '/api/inbox/mensagem/' + r.dados.mensagem.id + '/aprovar', {});
    assert.strictEqual(deNovo.status, 409);
  });
  await ok('rascunho barrado: promessa proibida e preço divergente; rejeitar ok', async () => {
    const ruim = await chamarJson('POST',
      '/api/inbox/conversa/' + conversaAna + '/rascunho',
      { texto: 'Milagre garantido 100%!' });
    assert.strictEqual(ruim.status, 422);
    const preco = await chamarJson('POST',
      '/api/inbox/conversa/' + conversaAna + '/rascunho',
      { texto: 'Sai por R$ 99,90', preco_checkout: 139.99 });
    assert.strictEqual(preco.status, 422);
    assert(preco.dados.erro.includes('checkout'));
    const certo = await chamarJson('POST',
      '/api/inbox/conversa/' + conversaAna + '/rascunho',
      { texto: 'Sai por R$ 139,99, paga na entrega', preco_checkout: 139.99 });
    assert.strictEqual(certo.status, 201);
    const rej = await chamarJson('POST',
      '/api/inbox/mensagem/' + certo.dados.mensagem.id + '/rejeitar',
      { motivo: 'mudar abordagem' });
    assert.strictEqual(rej.dados.mensagem.estado, 'rejeitada');
    assert.strictEqual(rej.dados.enviado, false);
  });

  const payloadWa = { object: 'whatsapp_business_account', entry: [{ changes: [{ value: {
    metadata: { phone_number_id: '123' },
    contacts: [{ wa_id: '5511912345678', profile: { name: 'Fábio' } }],
    messages: [{ id: 'wamid.abc', from: '5511912345678', type: 'text',
      timestamp: '1767225600', text: { body: 'Quero o aspirador' } }],
  } }] }] };
  await ok('webhook WhatsApp: GET challenge, POST grava e repetido não duplica', async () => {
    const getOk = await chamar('GET',
      '/api/inbox/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=verifica-teste&hub.challenge=desafio-42',
      null, null, true);
    assert.strictEqual(getOk.status, 200);
    assert.strictEqual(await getOk.text(), 'desafio-42');
    const getRuim = await chamar('GET',
      '/api/inbox/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=x',
      null, null, true);
    assert.strictEqual(getRuim.status, 403);

    const post = await chamarJson('POST', '/api/inbox/webhook/whatsapp',
      payloadWa, null, true);
    assert.strictEqual(post.dados.recebidas, 1);
    const repetido = await chamarJson('POST', '/api/inbox/webhook/whatsapp',
      payloadWa, null, true);
    assert.strictEqual(repetido.dados.recebidas, 0);
    assert.strictEqual(repetido.dados.duplicadas, 1);
    const conv = db.inbox_conversas.find((c) => c.identificador_externo === '5511912345678');
    assert(conv && conv.nao_lidas === 1, 'nao_lidas devia ser 1');
    const detalhe = await chamarJson('GET', '/api/inbox/conversa/' + conv.id);
    assert.strictEqual(detalhe.dados.mensagens.length, 1);
    assert.strictEqual(detalhe.dados.mensagens[0].estado, 'recebida');
    assert.strictEqual(detalhe.dados.canal.conectado, false);
    const lida = await chamarJson('POST',
      '/api/inbox/conversa/' + conv.id + '/marcar-lida', {});
    assert.strictEqual(lida.dados.conversa.nao_lidas, 0);
  });
  await ok('webhook com segredo: assinatura inválida é 401, válida passa', async () => {
    const corpo = JSON.stringify({ entry: [{ changes: [{ value: {
      statuses: [{ id: 'wamid.abc', status: 'read', recipient_id: '5511912345678' }],
    } }] }] });
    const semAssinatura = await chamar('POST', '/api/inbox/webhook/whatsapp',
      corpo, { WHATSAPP_APP_SECRET: 'segredo-app' }, true);
    assert.strictEqual(semAssinatura.status, 401);
    const assinatura = 'sha256=' + crypto.createHmac('sha256', 'segredo-app')
      .update(corpo).digest('hex');
    const req = new Request('http://x/api/inbox/webhook/whatsapp', {
      method: 'POST', headers: { 'x-hub-signature-256': assinatura }, body: corpo });
    const r = await api.tratar(req,
      Object.assign({}, env, { WHATSAPP_APP_SECRET: 'segredo-app' }));
    assert.strictEqual(r.status, 200);
    const dados = await r.json();
    assert.strictEqual(dados.statusesAtualizados, 1);
    assert.strictEqual(dados.assinatura_verificada, true);
  });
  await ok('excluir modelo/etiqueta e arquivar conversa', async () => {
    const delMod = await chamarJson('DELETE', '/api/inbox/modelos/' + modeloId);
    assert.strictEqual(delMod.dados.ok, true);
    const listaEt = await chamarJson('GET', '/api/inbox/etiquetas');
    const etId = listaEt.dados.etiquetas[0].id;
    const delEt = await chamarJson('POST', '/api/inbox/etiquetas/' + etId + '/excluir', {});
    assert.strictEqual(delEt.dados.ok, true);
    const arq = await chamarJson('POST',
      '/api/inbox/conversa/' + conversaAna + '/estado', { estado: 'arquivada' });
    assert.strictEqual(arq.dados.conversa.estado, 'arquivada');
    const invalido = await chamarJson('POST',
      '/api/inbox/conversa/' + conversaAna + '/estado', { estado: 'voando' });
    assert.strictEqual(invalido.status, 400);
  });

  console.log('\n' + passou + ' testes passaram.');
})().catch((e) => { console.error('FALHOU:', e.stack || e.message); process.exit(1); });
