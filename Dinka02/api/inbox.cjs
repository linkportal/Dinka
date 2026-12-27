// Inbox concentrador do Dinka02 — contatos e conversas de todos os
// canais num lugar só (WhatsApp oficial, Facebook, Instagram, e-mail,
// importação CSV/vCard/Motos). Módulo novo, sem dependências: mesmo
// código no Node local e no Cloudflare Worker (gerar-worker embute).
//
// Travas de contenção (regras do Renato, iguais às do orquestrador):
// - NADA é enviado por este módulo. Rascunho nasce aguardando aprovação;
//   aprovado fica 'aprovada_sem_enviar' — com canal não conectado, e
//   também com canal conectado enquanto o adaptador de envio não for
//   ligado numa etapa própria. Nunca finge envio.
// - Importar contato é só cadastro: não cria mensagem, não dispara
//   nada (anti-massa). Limite por importação para não virar disparo.
// - Rascunho com promessa proibida ou preço divergente do checkout é
//   barrado com o motivo, na criação e de novo na aprovação.
// - Idempotência: contato por canal+identificador/telefone/e-mail e
//   mensagem por canal+external_id (índices únicos em db/inbox.sql).
// - Estado "conectado" vem da tabela canais (vinculado/ativo E escrita
//   ligada). Sem isso, o canal é tratado como não conectado.
// Leitura e escrita do Inbox são só Admin (x-admin-token), exceto o
// webhook do WhatsApp, que é chamado pela Meta: GET valida o
// hub.challenge com env.WHATSAPP_VERIFY_TOKEN e o POST valida a
// assinatura X-Hub-Signature-256 quando env.WHATSAPP_APP_SECRET existe.
'use strict';

const LIMITE_IMPORTACAO = 500;      // contatos por chamada (anti-massa)
const LIMITE_TEXTO = 4096;          // teto do WhatsApp p/ texto
const LIMITE_IDENTICOS = 20;        // mesmo rascunho p/ muita gente = massa
const ESTADOS_CONVERSA = ['aberta', 'aguardando', 'respondida', 'arquivada', 'bloqueada'];

// Mesma lista do orquestrador.cjs (promessa proibida = risco de bloqueio).
const PROMESSAS_PROIBIDAS = [
  'emagreça', 'emagrece', 'emagreca', 'cura ', 'milagre', 'garantido 100%',
  '100% garantido', 'renda garantida', 'lucro garantido', 'fique rico',
  'antes e depois', 'sem risco nenhum',
];

// Modelos padrão de resposta WhatsApp (pt-BR). Sem preço fixo nem
// promessa irreal: preço/produto/link entram por variável na hora do
// rascunho, e o rascunho ainda passa pela validação e pela aprovação.
const MODELOS_WHATSAPP_PADRAO = [
  { nome: 'WhatsApp — Saudação', canal: 'whatsapp',
    texto: 'Olá, {{primeiro_nome}}! Tudo bem? Obrigado pelo contato. ' +
      'Como posso ajudar você hoje?' },
  { nome: 'WhatsApp — Preço e condição', canal: 'whatsapp',
    texto: 'Olá, {{primeiro_nome}}! O {{produto}} está por {{preco}}. ' +
      'Esse é o valor que aparece na finalização do pedido; se quiser, ' +
      'te passo o link para você conferir com calma antes de confirmar.' },
  { nome: 'WhatsApp — Link do pedido', canal: 'whatsapp',
    texto: 'Te passo o link do {{produto}} para você ver preço, prazo e ' +
      'condições direto na página, sem compromisso: {{link}}' },
  { nome: 'WhatsApp — Entrega e pagamento na entrega', canal: 'whatsapp',
    texto: 'Funciona assim: você faz o pedido pelo link e, quando essa ' +
      'opção estiver disponível para o seu endereço, o pagamento é feito ' +
      'na entrega. Confira o valor total e as condições na finalização ' +
      'antes de confirmar, por favor.' },
  { nome: 'WhatsApp — Pós-venda', canal: 'whatsapp',
    texto: 'Olá, {{primeiro_nome}}! Passando para saber se chegou tudo ' +
      'certinho com o {{produto}} e se precisa de alguma ajuda. Se tiver ' +
      'qualquer problema, me conta por aqui que eu verifico para você.' },
  { nome: 'WhatsApp — Contenção e recuperação', canal: 'whatsapp',
    texto: 'Olá, {{primeiro_nome}}! Tivemos um problema técnico no nosso ' +
      'canal anterior e este é o nosso número oficial de atendimento. Se ' +
      'você estava falando com a gente, pode continuar por aqui. ' +
      'Desculpe o transtorno.' },
];

// ---------- lógica pura (testável sem banco) ----------

function normalizarTelefone(valor) {
  let d = String(valor == null ? '' : valor).replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);            // 0055... -> 55...
  if (d.startsWith('0') && (d.length === 11 || d.length === 12)) d = d.slice(1); // tronco 0
  if (d.length === 10 || d.length === 11) d = '55' + d; // BR sem DDI
  if (d.length < 8) return '';
  return d;
}

function normalizarEmail(valor) {
  const e = String(valor == null ? '' : valor).trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : '';
}

function semAcento(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

// CSV com aspas, delimitador ; , ou tab detectado pelo cabeçalho.
// Cabeçalho conhecido (nome/telefone/whatsapp/email...) mapeia as
// colunas; sem cabeçalho, assume nome,telefone,email nesta ordem.
function parseCsv(conteudo) {
  const texto = String(conteudo || '').replace(/^﻿/, '');
  if (!texto.trim()) return [];
  const primeiraLinha = texto.split(/\r?\n/)[0] || '';
  const conta = (c) => primeiraLinha.split(c).length - 1;
  const delim = [';', ',', '\t'].sort((a, b) => conta(b) - conta(a))[0];

  const linhas = [];
  let campo = '', linha = [], dentroAspas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (dentroAspas) {
      if (ch === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (ch === '"') dentroAspas = false;
      else campo += ch;
    } else if (ch === '"') dentroAspas = true;
    else if (ch === delim) { linha.push(campo); campo = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && texto[i + 1] === '\n') i++;
      linha.push(campo); campo = '';
      if (linha.some((c) => c.trim() !== '')) linhas.push(linha);
      linha = [];
    } else campo += ch;
  }
  linha.push(campo);
  if (linha.some((c) => c.trim() !== '')) linhas.push(linha);
  if (!linhas.length) return [];

  const ALIASES = {
    nome: ['nome', 'name', 'nome completo', 'contato', 'cliente'],
    telefone: ['telefone', 'phone', 'whatsapp', 'celular', 'fone', 'tel'],
    email: ['email', 'e-mail', 'mail'],
  };
  const cab = linhas[0].map(semAcento);
  const idx = {};
  let temCabecalho = false;
  for (const campoNome of Object.keys(ALIASES)) {
    idx[campoNome] = cab.findIndex((h) => ALIASES[campoNome].includes(h));
    if (idx[campoNome] >= 0) temCabecalho = true;
  }
  const dadosLinhas = temCabecalho ? linhas.slice(1) : linhas;
  if (!temCabecalho) { idx.nome = 0; idx.telefone = 1; idx.email = 2; }

  return dadosLinhas.map((cols) => {
    const pega = (i) => (i >= 0 && cols[i] != null ? String(cols[i]).trim() : '');
    const extras = {};
    if (temCabecalho) {
      cab.forEach((h, i) => {
        if (h && !Object.values(idx).includes(i) && pega(i)) extras[h] = pega(i);
      });
    }
    return { nome: pega(idx.nome), telefone: pega(idx.telefone),
      email: pega(idx.email), dados: extras };
  }).filter((c) => c.nome || c.telefone || c.email);
}

// vCard (.vcf): vários cartões, FN/N, TEL e EMAIL com parâmetros.
function parseVcard(conteudo) {
  const texto = String(conteudo || '').replace(/\r?\n[ \t]/g, ''); // desdobra linhas
  const contatos = [];
  let atual = null;
  for (const linhaBruta of texto.split(/\r?\n/)) {
    const linha = linhaBruta.trim();
    if (/^BEGIN:VCARD$/i.test(linha)) { atual = { nome: '', telefone: '', email: '', dados: {} }; continue; }
    if (/^END:VCARD$/i.test(linha)) {
      if (atual && (atual.nome || atual.telefone || atual.email)) contatos.push(atual);
      atual = null; continue;
    }
    if (!atual) continue;
    const sep = linha.indexOf(':');
    if (sep < 0) continue;
    const chave = linha.slice(0, sep).split(';')[0].toUpperCase();
    const valor = linha.slice(sep + 1).trim().replace(/\\,/g, ',').replace(/\\;/g, ';');
    if (chave === 'FN' && valor) atual.nome = valor;
    else if (chave === 'N' && valor && !atual.nome) {
      const partes = valor.split(';').map((p) => p.trim()).filter(Boolean);
      atual.nome = [partes[1], partes[0]].filter(Boolean).join(' ') || partes.join(' ');
    } else if (chave === 'TEL' && valor && !atual.telefone) atual.telefone = valor;
    else if (chave === 'EMAIL' && valor && !atual.email) atual.email = valor;
    else if (chave === 'UID' && valor) atual.identificador_externo = valor;
  }
  return contatos;
}

// Aceita contato bruto de qualquer origem (CSV/vCard já mapeados,
// clientes do Motos com name/phone/... ou dados aninhados).
function normalizarContatoBruto(bruto, origem, canalForcado) {
  const b = bruto || {};
  const d = (b.dados && typeof b.dados === 'object') ? b.dados : {};
  const pega = (...chaves) => {
    for (const k of chaves) {
      if (b[k] != null && String(b[k]).trim() !== '') return String(b[k]).trim();
      if (d[k] != null && String(d[k]).trim() !== '') return String(d[k]).trim();
    }
    return '';
  };
  const telefone = normalizarTelefone(pega('telefone', 'phone', 'whatsapp', 'celular', 'fone', 'contato_telefone'));
  const email = normalizarEmail(pega('email', 'e-mail', 'mail'));
  let identificador = pega('identificador_externo', 'external_id', 'wa_id', 'uid');
  if (!identificador && origem === 'motos' && (b.id != null || b.origem_id != null)) {
    identificador = 'motos:' + (b.id != null ? b.id : b.origem_id);
  }
  const canal = canalForcado ||
    (telefone ? 'whatsapp' : email ? 'email' : (origem === 'motos' ? 'motos' : 'manual'));
  return {
    nome: pega('nome', 'name', 'nome_completo', 'full_name', 'cliente'),
    canal, identificador_externo: identificador, telefone, email,
    origem: origem || 'manual',
    dados: Object.assign({}, d, b.dados_extras || {}),
  };
}

function extrairPrecos(texto) {
  const precos = [];
  const re = /R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+(?:[.,]\d{2})?)/g;
  let m;
  while ((m = re.exec(String(texto || ''))) !== null) {
    precos.push(Number(m[1].replace(/\./g, '').replace(',', '.')));
  }
  return precos;
}

// Validação de contenção do rascunho. Devolve lista de problemas;
// lista vazia = pode gravar/aprovar. Preço citado tem de ser o do
// checkout (quando o preço do checkout é conhecido).
function validarRascunho(texto, opcoes) {
  const o = opcoes || {};
  const problemas = [];
  const t = String(texto || '').trim();
  if (!t) problemas.push('Texto vazio: escreva a mensagem ou escolha um modelo.');
  if (t.length > LIMITE_TEXTO) {
    problemas.push('Texto com ' + t.length + ' caracteres passa do limite de ' +
      LIMITE_TEXTO + ' do canal. Encurte.');
  }
  const baixo = t.toLowerCase();
  for (const p of PROMESSAS_PROIBIDAS) {
    if (baixo.includes(p)) {
      problemas.push('Promessa proibida detectada ("' + p.trim() +
        '"): risco de bloqueio e de propaganda enganosa. Reescreva.');
    }
  }
  const precoCheckout = o.preco_checkout != null ? Number(o.preco_checkout)
    : (o.precoCheckout != null ? Number(o.precoCheckout) : null);
  if (precoCheckout != null && !Number.isNaN(precoCheckout)) {
    for (const citado of extrairPrecos(t)) {
      if (Math.abs(citado - precoCheckout) > 0.005) {
        problemas.push('Preço citado (R$ ' + citado.toFixed(2).replace('.', ',') +
          ') difere do preço do checkout (R$ ' +
          precoCheckout.toFixed(2).replace('.', ',') +
          '): a condição anunciada tem de ser a do checkout.');
      }
    }
    if (o.preco_informado != null &&
        Math.abs(Number(o.preco_informado) - precoCheckout) > 0.005) {
      problemas.push('Preço informado difere do preço do checkout.');
    }
  }
  if (o.canal_estado === 'bloqueado') {
    problemas.push('Canal bloqueado: recorrer pelos canais oficiais e ' +
      'corrigir a causa antes de usar o reserva (contenção).');
  }
  const limite = o.limite_identicos || LIMITE_IDENTICOS;
  if ((o.identicos_recentes || 0) >= limite) {
    problemas.push('Mesmo texto já usado em ' + o.identicos_recentes +
      ' rascunhos recentes: variar o texto para não repetir em massa ' +
      '(regra anti-bloqueio).');
  }
  return problemas;
}

function aplicarModelo(textoModelo, contato) {
  const c = contato || {};
  const d = (c.dados && typeof c.dados === 'object') ? c.dados : {};
  const primeiro = String(c.nome || '').trim().split(/\s+/)[0] || '';
  // Produto/preço/link: sem valor conhecido, mantém a variável visível
  // para o Renato preencher — nunca inventa preço nem apaga a lacuna.
  const produto = c.produto || d.produto || '';
  const link = c.link || d.link || '';
  const condicao = c.condicao || d.condicao || '';
  let preco = c.preco != null ? c.preco : d.preco;
  if (typeof preco === 'number' && !Number.isNaN(preco)) {
    preco = 'R$ ' + preco.toFixed(2).replace('.', ',');
  }
  preco = preco == null ? '' : String(preco).trim();
  return String(textoModelo || '')
    .replace(/\{\{\s*nome\s*\}\}/gi, c.nome || '')
    .replace(/\{\{\s*primeiro_nome\s*\}\}/gi, primeiro)
    .replace(/\{\{\s*telefone\s*\}\}/gi, c.telefone || '')
    .replace(/\{\{\s*email\s*\}\}/gi, c.email || '')
    .replace(/\{\{\s*produto\s*\}\}/gi, produto || '{{produto}}')
    .replace(/\{\{\s*preco\s*\}\}/gi, preco || '{{preco}}')
    .replace(/\{\{\s*link\s*\}\}/gi, link || '{{link}}')
    .replace(/\{\{\s*condicao\s*\}\}/gi, condicao || '{{condicao}}');
}

// ---- Modelos por produto (v0.8.0) ----
// Preço/link/condição NÃO ficam escritos no modelo: entram por
// variável, preenchidos do catálogo (tabela produtos) na hora da
// prévia/rascunho. Produto sem preço/link conferido no catálogo não
// gera texto de venda: a falta aparece exata e o rascunho é barrado.
// Sem promessa irreal: nada de resultado garantido, cura, milagre.
const MODELOS_PRODUTO_GENERICOS = [
  { sufixo: 'preço e link',
    texto: 'Olá, {{primeiro_nome}}! O {{produto}} está por {{preco}}' +
      ' ({{condicao}}). Esse é o valor da finalização do pedido. ' +
      'Te passo o link para você conferir com calma, sem compromisso: {{link}}' },
  { sufixo: 'como funciona',
    texto: 'Funciona assim, {{primeiro_nome}}: você abre o link do ' +
      '{{produto}}, confere preço ({{preco}}), condição ({{condicao}}) ' +
      'e prazo para o seu endereço, e só confirma se estiver tudo ' +
      'certo para você: {{link}}' },
  { sufixo: 'dúvida de preço',
    texto: 'Entendo, {{primeiro_nome}}. O preço que consigo te passar ' +
      'é o do checkout: {{preco}} ({{condicao}}). Não consigo prometer ' +
      'desconto além do que aparece na página. Se quiser conferir: {{link}}' },
  { sufixo: 'pós-venda',
    texto: 'Olá, {{primeiro_nome}}! Passando para saber se chegou tudo ' +
      'certinho com o {{produto}} e se precisa de alguma ajuda. Se ' +
      'tiver qualquer problema, me conta por aqui que eu verifico.' },
];
// Textos próprios dos dois produtos Logzz com oferta conferida.
const MODELOS_PRODUTO_ESPECIFICOS = {
  aspirador: [
    { sufixo: 'preço e link',
      texto: 'Olá, {{primeiro_nome}}! O Aspirador de Pó Portátil está ' +
        'por {{preco}} ({{condicao}}). É um aspirador pequeno, para a ' +
        'limpeza rápida do dia a dia — cantos, teclado, carro. Te ' +
        'passo o link para conferir preço e prazo sem compromisso: {{link}}' },
    { sufixo: 'paga na entrega',
      texto: 'Funciona assim: você faz o pedido pelo link e o ' +
        'pagamento é na entrega ({{condicao}}), pelo valor de ' +
        '{{preco}}. Confira o total e o prazo para o seu endereço na ' +
        'finalização antes de confirmar: {{link}}' },
    { sufixo: 'dúvida de preço',
      texto: 'Entendo, {{primeiro_nome}}. O preço do checkout é ' +
        '{{preco}} ({{condicao}}) — é o valor que aparece na ' +
        'finalização, sem surpresa depois. Se quiser conferir: {{link}}' },
    { sufixo: 'pós-venda',
      texto: 'Olá, {{primeiro_nome}}! Chegou tudo certinho com o ' +
        'Aspirador de Pó Portátil? Se precisar de ajuda com o uso ou ' +
        'com o pedido, me conta por aqui que eu verifico para você.' },
  ],
  progressiva: [
    { sufixo: 'preço e link',
      texto: 'Olá, {{primeiro_nome}}! A Progressiva Vegetal Creme ' +
        '(1 unidade) está por {{preco}} ({{condicao}}). O resultado ' +
        'varia conforme o tipo de cabelo, então vale ler as instruções ' +
        'do rótulo antes de usar. Te passo o link para conferir com ' +
        'calma: {{link}}' },
    { sufixo: 'paga na entrega',
      texto: 'Funciona assim: você faz o pedido pelo link e o ' +
        'pagamento é na entrega ({{condicao}}), pelo valor de ' +
        '{{preco}}. Confira o total e o prazo para o seu endereço na ' +
        'finalização antes de confirmar: {{link}}' },
    { sufixo: 'dúvida de preço',
      texto: 'Entendo, {{primeiro_nome}}. O preço do checkout é ' +
        '{{preco}} ({{condicao}}) — é o valor da finalização, sem ' +
        'surpresa depois. Não consigo prometer resultado nem desconto ' +
        'além do que está na página. Se quiser conferir: {{link}}' },
    { sufixo: 'pós-venda',
      texto: 'Olá, {{primeiro_nome}}! Chegou tudo certinho com a ' +
        'Progressiva Vegetal Creme? Lembra de seguir as instruções do ' +
        'rótulo. Se tiver qualquer problema, me conta por aqui.' },
  ],
};
function chaveProdutoEspecifico(produto) {
  const nome = semAcento(produto && produto.nome);
  if (nome.includes('aspirador')) return 'aspirador';
  if (nome.includes('progressiva')) return 'progressiva';
  return null;
}
// Modelos de um produto do catálogo (genéricos ou específicos),
// com nome pronto para gravar em inbox_modelos.
function modelosDoProduto(produto) {
  const especificos = MODELOS_PRODUTO_ESPECIFICOS[
    chaveProdutoEspecifico(produto)];
  const lista = especificos || MODELOS_PRODUTO_GENERICOS;
  return lista.map((m) => ({
    nome: 'Produto — ' + (produto.nome || 'produto') + ' — ' + m.sufixo,
    canal: 'whatsapp', texto: m.texto,
    produto_id: produto.id != null ? produto.id : null,
    produto_nome: produto.nome || '', fonte: produto.fonte || '',
  }));
}
// O que falta no catálogo para falar de preço/link deste produto.
function faltasDoProduto(produto) {
  const falta = [];
  if (!produto) return ['produto não encontrado no catálogo'];
  if (produto.preco == null || Number(produto.preco) <= 0)
    falta.push('preço conferido de "' + produto.nome + '" no catálogo');
  if (!String(produto.link_checkout || '').trim())
    falta.push('link de checkout conferido de "' + produto.nome + '"');
  return falta;
}
// Preenche as variáveis do modelo com contato + produto do catálogo.
function preencherModeloProduto(textoModelo, contato, produto) {
  const c = Object.assign({}, contato || {});
  if (produto) {
    c.produto = produto.nome || '';
    c.preco = produto.preco != null ? Number(produto.preco) : null;
    c.link = produto.link_checkout || '';
    c.condicao = produto.condicao || '';
  }
  return aplicarModelo(textoModelo, c);
}

function normalizarNome(valor) {
  return semAcento(valor).replace(/\s+/g, ' ');
}

// Contato já fundido em outro (deduplicar): fica na tabela como
// histórico, fora de qualquer nova fusão/enriquecimento.
function contatoMesclado(contato) {
  const d = (contato && contato.dados) || {};
  return d.estado === 'mesclado' || d.mesclado_para_id != null ||
    d.mesclado_para != null;
}

// Agrupa contatos duplicados por telefone normalizado OU e-mail
// normalizado (transitivo: A=B pelo telefone e B=C pelo e-mail vira
// um grupo só). Função pura: não altera a entrada. O principal de
// cada grupo é o mais antigo (criado_em, depois menor id).
function agruparDuplicados(contatos) {
  const lista = (Array.isArray(contatos) ? contatos : [])
    .filter((c) => c && c.id != null && !contatoMesclado(c))
    .slice()
    .sort((a, b) => {
      const ta = Date.parse(a.criado_em || ''), tb = Date.parse(b.criado_em || '');
      if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return ta - tb;
      return Number(a.id) - Number(b.id);
    });
  const pai = lista.map((_, i) => i);
  const raiz = (i) => { while (pai[i] !== i) { pai[i] = pai[pai[i]]; i = pai[i]; } return i; };
  const unir = (a, b) => { const ra = raiz(a), rb = raiz(b); if (ra !== rb) pai[rb] = ra; };
  const primeiroPorChave = new Map();
  lista.forEach((c, i) => {
    const tel = normalizarTelefone(c.telefone);
    const email = normalizarEmail(c.email);
    for (const chave of [tel && 'telefone:' + tel, email && 'email:' + email]) {
      if (!chave) continue;
      if (primeiroPorChave.has(chave)) unir(primeiroPorChave.get(chave), i);
      else primeiroPorChave.set(chave, i);
    }
  });
  const grupos = new Map();
  lista.forEach((c, i) => {
    const r = raiz(i);
    if (!grupos.has(r)) grupos.set(r, []);
    grupos.get(r).push(c);
  });
  return [...grupos.values()]
    .filter((g) => g.length > 1)
    .map((g) => {
      const contagem = {};
      for (const c of g) {
        const tel = normalizarTelefone(c.telefone);
        const email = normalizarEmail(c.email);
        if (tel) contagem['telefone:' + tel] = (contagem['telefone:' + tel] || 0) + 1;
        if (email) contagem['email:' + email] = (contagem['email:' + email] || 0) + 1;
      }
      return { principal: g[0], duplicados: g.slice(1), contatos: g,
        chaves: Object.keys(contagem).filter((k) => contagem[k] > 1) };
    })
    .sort((a, b) => Number(a.principal.id) - Number(b.principal.id));
}

// Ids de origem de um contato (existente ou vindo do CRM Motos), em
// todas as formas conhecidas: 'motos:7', '7', dados.origem_id etc.
function idsOrigemDe(bruto, normalizado, idEhDaOrigem) {
  const b = bruto || {};
  const d = (b.dados && typeof b.dados === 'object') ? b.dados : {};
  const ids = new Set();
  const junta = (v) => {
    if (v == null || String(v).trim() === '') return;
    const s = String(v).trim();
    ids.add(s);
    ids.add(s.replace(/^motos:/i, ''));
    ids.add('motos:' + s.replace(/^motos:/i, ''));
  };
  junta(b.identificador_externo); junta(b.external_id); junta(b.origem_id);
  // b.id só é id de origem no contato vindo do CRM; no contato já
  // gravado, id é a chave do Inbox e não pode casar com id do Motos.
  if (idEhDaOrigem) junta(b.id);
  junta(d.origem_id); junta(d.motos_id); junta(d.id);
  if (normalizado) junta(normalizado.identificador_externo);
  return ids;
}

// Planeja o enriquecimento vindo do CRM Motos: casa por id de origem
// ou nome normalizado (único; ambíguo não casa) e só preenche
// telefone/e-mail VAZIOS — nunca sobrescreve dado existente, nem usa
// telefone/e-mail que já pertence a outro contato (índice único).
// Função pura: devolve as atualizações para a rota gravar.
function planejarEnriquecimento(existentes, recebidos) {
  const trabalho = (Array.isArray(existentes) ? existentes : [])
    .filter((c) => c && c.id != null && !contatoMesclado(c))
    .map((c) => Object.assign({}, c));
  const donoTelefone = new Map(), donoEmail = new Map();
  for (const c of trabalho) {
    const tel = normalizarTelefone(c.telefone);
    const email = normalizarEmail(c.email);
    if (tel && !donoTelefone.has(tel)) donoTelefone.set(tel, c.id);
    if (email && !donoEmail.has(email)) donoEmail.set(email, c.id);
  }
  const atualizacoes = [];
  const atualizadosIds = new Set();
  let semCasamento = 0;
  const semCasamentoDetalhes = [];
  for (const bruto of (Array.isArray(recebidos) ? recebidos : [])) {
    const novo = normalizarContatoBruto(bruto, 'motos');
    const ids = idsOrigemDe(bruto, novo, true);
    let alvo = null;
    const porId = trabalho.filter((c) => {
      const dele = idsOrigemDe(c, null, false);
      return [...ids].some((id) => dele.has(id));
    });
    if (porId.length === 1) alvo = porId[0];
    else if (!porId.length && normalizarNome(novo.nome)) {
      const porNome = trabalho.filter((c) =>
        normalizarNome(c.nome) === normalizarNome(novo.nome));
      if (porNome.length === 1) alvo = porNome[0];
    }
    if (!alvo) {
      semCasamento++;
      semCasamentoDetalhes.push({ nome: novo.nome || '',
        identificador_externo: novo.identificador_externo || '' });
      continue;
    }
    const mudanca = { id: alvo.id, nome: alvo.nome || '',
      telefone: alvo.telefone || '', email: alvo.email || '', campos: [] };
    if (!String(alvo.telefone || '').trim() && novo.telefone &&
        (!donoTelefone.has(novo.telefone) ||
          donoTelefone.get(novo.telefone) === alvo.id)) {
      mudanca.telefone = novo.telefone;
      mudanca.campos.push('telefone');
    }
    if (!String(alvo.email || '').trim() && novo.email &&
        (!donoEmail.has(novo.email) || donoEmail.get(novo.email) === alvo.id)) {
      mudanca.email = novo.email;
      mudanca.campos.push('email');
    }
    if (!mudanca.campos.length) continue; // casou, mas nada a preencher
    alvo.telefone = mudanca.telefone;
    alvo.email = mudanca.email;
    if (mudanca.telefone) donoTelefone.set(normalizarTelefone(mudanca.telefone), alvo.id);
    if (mudanca.email) donoEmail.set(normalizarEmail(mudanca.email), alvo.id);
    atualizacoes.push(mudanca);
    atualizadosIds.add(alvo.id);
  }
  return { atualizacoes, atualizados: atualizadosIds.size,
    sem_casamento: semCasamento, sem_casamento_detalhes: semCasamentoDetalhes };
}

// Estado de conexão derivado da tabela canais: só está conectado para
// enviar quem está vinculado/ativo E com escrita ligada no adaptador.
function estadoCanalInbox(canal, tipo) {
  if (!canal) {
    return { tipo: tipo || '', conectado: false, estado: 'nao_cadastrado',
      motivo: 'canal não cadastrado/vinculado em canais' };
  }
  const vinculado = ['vinculado', 'ativo'].includes(canal.estado);
  const conectado = vinculado && canal.escrita === true;
  return {
    canal_id: canal.id || null, nome: canal.nome || '', tipo: canal.tipo || tipo || '',
    papel: canal.papel || 'principal', estado: canal.estado || 'a_criar',
    adaptador: canal.adaptador || '', leitura: canal.leitura === true,
    escrita: canal.escrita === true, conectado,
    motivo: conectado ? 'canal vinculado com escrita ligada'
      : !vinculado ? 'canal está "' + (canal.estado || 'a_criar') + '", ainda não vinculado'
      : 'canal vinculado só para leitura (escrita desligada no adaptador)',
  };
}

// Payload do WhatsApp Cloud API -> mensagens/status normalizados.
function extrairWebhookWhatsApp(payload) {
  const mensagens = [], statuses = [];
  let phoneNumberId = '', displayPhone = '';
  const entries = (payload && payload.entry) || [];
  for (const entry of entries) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      if (v.metadata) {
        phoneNumberId = v.metadata.phone_number_id || phoneNumberId;
        displayPhone = v.metadata.display_phone_number || displayPhone;
      }
      const nomes = {};
      for (const c of v.contacts || []) {
        if (c.wa_id) nomes[c.wa_id] = (c.profile && c.profile.name) || '';
      }
      for (const msg of v.messages || []) {
        const tipo = msg.type || 'text';
        let texto = '';
        if (tipo === 'text') texto = (msg.text && msg.text.body) || '';
        else if (tipo === 'button') texto = (msg.button && msg.button.text) || '';
        else if (tipo === 'interactive') {
          const i = msg.interactive || {};
          texto = (i.button_reply && i.button_reply.title) ||
            (i.list_reply && i.list_reply.title) || '[resposta interativa]';
        } else if (['image', 'video', 'document'].includes(tipo)) {
          texto = (msg[tipo] && msg[tipo].caption) || ('[' + tipo + ' recebido]');
        } else if (tipo === 'audio') texto = '[áudio recebido]';
        else if (tipo === 'location') texto = '[localização recebida]';
        else if (tipo === 'reaction') texto = (msg.reaction && msg.reaction.emoji) || '[reação]';
        else texto = '[' + tipo + ' recebido]';
        mensagens.push({
          external_id: msg.id || '',
          wa_id: msg.from || '',
          nome: nomes[msg.from] || '',
          telefone: normalizarTelefone(msg.from),
          texto, tipo,
          timestamp: msg.timestamp
            ? new Date(Number(msg.timestamp) * 1000).toISOString() : null,
        });
      }
      for (const st of v.statuses || []) {
        statuses.push({ external_id: st.id || '', status: st.status || '',
          wa_id: st.recipient_id || '',
          timestamp: st.timestamp
            ? new Date(Number(st.timestamp) * 1000).toISOString() : null });
      }
    }
  }
  return { mensagens, statuses, phone_number_id: phoneNumberId,
    display_phone_number: displayPhone };
}

// ---------- módulo com rotas /api/inbox/* ----------

function criarInbox(deps) {
  const sql = (deps && (deps.sql || deps.sqlNeon));
  if (!sql) throw new Error('criarInbox precisa de { sql } (sql(env, query, params))');

  function json(status, corpo) {
    return new Response(JSON.stringify(corpo), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
        'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS' },
    });
  }
  const erro = (status, msg) => Object.assign(new Error(msg), { status });
  const inteiro = (v, padrao, min, max) => {
    const n = parseInt(v, 10);
    return Number.isNaN(n) ? padrao : Math.min(max, Math.max(min, n));
  };

  function exigirAdmin(req, env) {
    if (!env.ADMIN_TOKEN) throw erro(503, 'ADMIN_TOKEN não configurado no servidor; Inbox desligado');
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cab || cab !== env.ADMIN_TOKEN) throw erro(401, 'Token Admin ausente ou inválido');
  }

  async function canalPorTipo(env, tipo) {
    if (!tipo || tipo === 'manual' || tipo === 'motos') return null;
    const rows = await sql(env,
      `select * from canais where tipo = $1
       order by (estado in ('vinculado','ativo')) desc,
                (papel = 'principal') desc, id limit 1`, [tipo]);
    return rows[0] || null;
  }
  async function canalDaConversa(env, conversa) {
    if (conversa.canal_id) {
      const rows = await sql(env, 'select * from canais where id = $1', [conversa.canal_id]);
      if (rows[0]) return rows[0];
    }
    return canalPorTipo(env, conversa.canal);
  }

  // Upsert de contato com dedupe por canal+identificador/telefone/e-mail.
  // Nunca rebaixa um contato WhatsApp para manual nem troca o wa_id por
  // id de importação.
  async function upsertContato(env, novo) {
    const buscar = () => sql(env,
      `select * from inbox_contatos
       where (canal = $1 and identificador_externo = $2 and $2 <> '')
          or (telefone = $3 and $3 <> '')
          or (email = $4 and $4 <> '')
       order by id limit 1`,
      [novo.canal, novo.identificador_externo || '', novo.telefone || '', novo.email || '']);
    const existentes = await buscar();
    if (existentes.length) {
      const ex = existentes[0];
      const prioridade = { whatsapp: 3, facebook: 3, instagram: 3, email: 2, manual: 1, motos: 1 };
      const canal = (prioridade[novo.canal] || 1) > (prioridade[ex.canal] || 1)
        ? novo.canal : ex.canal;
      const identificador = (!ex.identificador_externo ||
          novo.origem === 'whatsapp_webhook' ||
          (novo.identificador_externo &&
            !String(novo.identificador_externo).startsWith('motos:')))
        ? (novo.identificador_externo || ex.identificador_externo)
        : ex.identificador_externo;
      const rows = await sql(env,
        `update inbox_contatos set nome = $2, canal = $3,
           identificador_externo = $4, telefone = $5, email = $6,
           origem = $7, dados = $8::jsonb, atualizado_em = now()
         where id = $1 returning *`,
        [ex.id, ex.nome || novo.nome || '', canal, identificador || null,
         novo.telefone || ex.telefone || '', novo.email || ex.email || '',
         novo.origem || ex.origem || '',
         JSON.stringify(Object.assign({}, ex.dados || {}, novo.dados || {}))]);
      return { contato: rows[0] || ex, novo: false };
    }
    const rows = await sql(env,
      `insert into inbox_contatos
         (nome, canal, identificador_externo, telefone, email, origem, dados)
       values ($1,$2,$3,$4,$5,$6,$7::jsonb) returning *`,
      [novo.nome || '', novo.canal, novo.identificador_externo || null,
       novo.telefone || '', novo.email || '', novo.origem || '',
       JSON.stringify(novo.dados || {})]);
    if (rows[0]) return { contato: rows[0], novo: true };
    const deNovo = await buscar(); // corrida com índice único: relê
    return { contato: deNovo[0], novo: false };
  }

  async function upsertConversa(env, contato, canal, canalId, identificador, resumo) {
    if (identificador) {
      const rows = await sql(env,
        'select * from inbox_conversas where canal = $1 and identificador_externo = $2 limit 1',
        [canal, identificador]);
      if (rows.length) {
        let conversa = rows[0];
        if (!conversa.canal_id && canalId) {
          const upd = await sql(env,
            'update inbox_conversas set canal_id = $2, atualizado_em = now() where id = $1 returning *',
            [conversa.id, canalId]);
          if (upd[0]) conversa = upd[0];
        }
        return { conversa, nova: false };
      }
    }
    const rows = await sql(env,
      `insert into inbox_conversas
         (contato_id, canal, canal_id, identificador_externo, estado,
          nao_lidas, ultima_mensagem_em, ultima_mensagem_resumo)
       values ($1,$2,$3,$4,'aberta',0,
               case when $5 <> '' then now() else null end, $5)
       returning *`,
      [contato.id, canal, canalId || null, identificador || null, resumo || '']);
    return { conversa: rows[0], nova: true };
  }

  async function inserirMensagem(env, m) {
    const rows = await sql(env,
      `insert into inbox_mensagens
         (conversa_id, contato_id, canal, external_id, direcao, estado,
          autor, texto, tipo, modelo_id, dados)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)
       on conflict (canal, external_id)
         where external_id is not null and external_id <> ''
       do nothing returning *`,
      [m.conversa_id, m.contato_id || null, m.canal, m.external_id || null,
       m.direcao, m.estado, m.autor || '', m.texto || '', m.tipo || 'text',
       m.modelo_id || null, JSON.stringify(m.dados || {})]);
    return rows[0] || null; // null = duplicada (idempotência)
  }

  async function etiquetasDaConversa(env, conversaId) {
    return sql(env,
      `select e.* from inbox_conversa_etiquetas ce
       join inbox_etiquetas e on e.id = ce.etiqueta_id
       where ce.conversa_id = $1 order by e.nome`, [conversaId]);
  }

  // Assinatura oficial da Meta (X-Hub-Signature-256), quando há segredo.
  async function assinaturaValida(req, corpoBruto, segredo) {
    const cab = req.headers.get('x-hub-signature-256') || '';
    if (!cab.startsWith('sha256=') || !globalThis.crypto || !crypto.subtle) return false;
    const chave = await crypto.subtle.importKey('raw',
      new TextEncoder().encode(segredo), { name: 'HMAC', hash: 'SHA-256' },
      false, ['sign']);
    const assinatura = await crypto.subtle.sign('HMAC', chave,
      new TextEncoder().encode(corpoBruto));
    const hex = [...new Uint8Array(assinatura)]
      .map((b) => b.toString(16).padStart(2, '0')).join('');
    return hex === cab.slice('sha256='.length).toLowerCase();
  }

  async function tratarWebhook(req, env, url) {
    if (req.method === 'GET') {
      if (!env.WHATSAPP_VERIFY_TOKEN) {
        return new Response('WHATSAPP_VERIFY_TOKEN não configurado', { status: 503 });
      }
      const modo = url.searchParams.get('hub.mode');
      const token = url.searchParams.get('hub.verify_token');
      const desafio = url.searchParams.get('hub.challenge') || '';
      if (modo === 'subscribe' && token === env.WHATSAPP_VERIFY_TOKEN) {
        return new Response(desafio, { status: 200,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
      return new Response('Verificação recusada', { status: 403 });
    }
    if (req.method !== 'POST') throw erro(405, 'Método não aceito no webhook');
    const bruto = await req.text();
    if (env.WHATSAPP_APP_SECRET &&
        !(await assinaturaValida(req, bruto, env.WHATSAPP_APP_SECRET))) {
      throw erro(401, 'Assinatura do webhook inválida');
    }
    let payload;
    try { payload = JSON.parse(bruto || '{}'); }
    catch { throw erro(400, 'Payload do webhook não é JSON válido'); }
    const extraido = extrairWebhookWhatsApp(payload);
    if (!extraido.mensagens.length && !extraido.statuses.length) {
      return json(200, { ok: true, ignorado: true,
        aviso: 'Payload sem mensagens/status do WhatsApp; nada gravado.' });
    }
    const canalRow = await canalPorTipo(env, 'whatsapp');
    let recebidas = 0, duplicadas = 0, statusesAtualizados = 0;
    for (const msg of extraido.mensagens) {
      if (!msg.wa_id) continue;
      const { contato } = await upsertContato(env, {
        nome: msg.nome, canal: 'whatsapp', identificador_externo: msg.wa_id,
        telefone: msg.telefone, email: '', origem: 'whatsapp_webhook',
        dados: { wa_id: msg.wa_id } });
      const { conversa } = await upsertConversa(env, contato, 'whatsapp',
        canalRow ? canalRow.id : null, msg.wa_id, msg.texto.slice(0, 120));
      const gravada = await inserirMensagem(env, {
        conversa_id: conversa.id, contato_id: contato.id, canal: 'whatsapp',
        external_id: msg.external_id, direcao: 'entrada', estado: 'recebida',
        autor: 'contato', texto: msg.texto, tipo: msg.tipo,
        dados: { timestamp: msg.timestamp, phone_number_id: extraido.phone_number_id } });
      if (gravada) {
        recebidas++;
        await sql(env,
          `update inbox_conversas set nao_lidas = nao_lidas + $2,
             ultima_mensagem_em = now(), ultima_mensagem_resumo = $3,
             estado = $4, atualizado_em = now() where id = $1 returning *`,
          [conversa.id, 1, msg.texto.slice(0, 120), 'aberta']);
      } else duplicadas++;
    }
    for (const st of extraido.statuses) {
      if (!st.external_id) continue;
      const rows = await sql(env,
        `update inbox_mensagens
         set dados = coalesce(dados,'{}'::jsonb) || $3::jsonb,
             atualizado_em = now()
         where canal = $1 and external_id = $2 returning id`,
        ['whatsapp', st.external_id,
         JSON.stringify({ status_whatsapp: st.status, status_em: st.timestamp })]);
      if (rows.length) statusesAtualizados++;
    }
    return json(200, { ok: true, recebidas, duplicadas, statusesAtualizados,
      assinatura_verificada: Boolean(env.WHATSAPP_APP_SECRET) });
  }

  async function tratar(req, env) {
    const url = new URL(req.url);
    const caminho = url.pathname.replace(/\/+$/, '') || '/';
    if (caminho !== '/api/inbox' && !caminho.startsWith('/api/inbox/')) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      if (caminho === '/api/inbox/webhook/whatsapp' || caminho === '/api/inbox/webhook') {
        return await tratarWebhook(req, env, url);
      }
      exigirAdmin(req, env);
      const corpo = req.method === 'GET' || req.method === 'DELETE'
        ? {} : await req.json().catch(() => ({}));
      const q = url.searchParams;

      if (caminho === '/api/inbox' && req.method === 'GET') {
        return json(200, { ok: true, servico: 'dinka02-inbox',
          aviso: 'Nada é enviado sem aprovação; aprovada fica aprovada_sem_enviar.' });
      }

      // Resumo: contagens por canal/estado + estado dos canais (canais).
      if (caminho === '/api/inbox/resumo' && req.method === 'GET') {
        const [porCanalEstado, mensagens, totais, canaisRows] = await Promise.all([
          sql(env, `select canal, estado, count(*)::int as total,
                      coalesce(sum(nao_lidas),0)::int as nao_lidas
                    from inbox_conversas group by canal, estado
                    order by canal, estado`, []),
          sql(env, `select direcao, estado, count(*)::int as total
                    from inbox_mensagens group by direcao, estado
                    order by direcao, estado`, []),
          sql(env, `select
              (select count(*)::int from inbox_contatos) as contatos,
              (select count(*)::int from inbox_conversas) as conversas,
              (select coalesce(sum(nao_lidas),0)::int from inbox_conversas) as nao_lidas,
              (select count(*)::int from inbox_mensagens where estado = 'rascunho') as rascunhos_aguardando_aprovacao,
              (select count(*)::int from inbox_mensagens where estado = 'aprovada_sem_enviar') as aprovadas_sem_enviar,
              (select count(*)::int from inbox_modelos where ativo) as modelos_ativos,
              (select count(*)::int from inbox_etiquetas) as etiquetas`, []),
          sql(env, `select id, nome, tipo, estado, papel, identificador,
                      adaptador, leitura, escrita
                    from canais order by grupo, id`, []),
        ]);
        const canais = canaisRows.map((c) => estadoCanalInbox(c));
        const tiposComConversa = [...new Set(porCanalEstado.map((r) => r.canal))];
        for (const tipo of tiposComConversa) {
          if (!canais.some((c) => c.tipo === tipo)) canais.push(estadoCanalInbox(null, tipo));
        }
        return json(200, Object.assign({}, totais[0] || {}, {
          por_canal_estado: porCanalEstado,
          mensagens_por_estado: mensagens,
          canais,
          aviso: 'Aprovada sem enviar não é enviada: envio exige canal conectado e adaptador ligado.',
        }));
      }

      // Lista de conversas com busca/canal/estado/etiqueta.
      if (caminho === '/api/inbox/conversas' && req.method === 'GET') {
        const condicoes = [], params = [];
        const busca = (q.get('busca') || '').trim();
        if (busca) {
          params.push('%' + busca + '%');
          condicoes.push(`(ct.nome ilike $${params.length} or ct.telefone ilike $${params.length}
            or ct.email ilike $${params.length} or c.ultima_mensagem_resumo ilike $${params.length})`);
        }
        if (q.get('canal')) { params.push(q.get('canal')); condicoes.push('c.canal = $' + params.length); }
        if (q.get('estado')) { params.push(q.get('estado')); condicoes.push('c.estado = $' + params.length); }
        if (q.get('etiqueta')) {
          params.push('%' + q.get('etiqueta').trim() + '%');
          condicoes.push(`exists (select 1 from inbox_conversa_etiquetas ce2
            join inbox_etiquetas e2 on e2.id = ce2.etiqueta_id
            where ce2.conversa_id = c.id and e2.nome ilike $${params.length})`);
        }
        params.push(inteiro(q.get('limite'), 50, 1, 200),
          inteiro(q.get('deslocamento'), 0, 0, 100000));
        const rows = await sql(env,
          `select c.*, ct.nome as contato_nome, ct.telefone as contato_telefone,
                  ct.email as contato_email,
                  coalesce((select array_agg(e.nome order by e.nome)
                            from inbox_conversa_etiquetas ce
                            join inbox_etiquetas e on e.id = ce.etiqueta_id
                            where ce.conversa_id = c.id), '{}') as etiquetas
           from inbox_conversas c
           join inbox_contatos ct on ct.id = c.contato_id
           ${condicoes.length ? 'where ' + condicoes.join(' and ') : ''}
           order by c.ultima_mensagem_em desc nulls last, c.id desc
           limit $${params.length - 1} offset $${params.length}`, params);
        return json(200, { conversas: rows, total: rows.length });
      }

      if (caminho === '/api/inbox/contatos' && req.method === 'GET') {
        const condicoes = ['1=1'], params = [];
        const busca = (q.get('busca') || '').trim();
        if (busca) {
          params.push('%' + busca + '%');
          condicoes.push(`(nome ilike $${params.length} or telefone ilike $${params.length}
            or email ilike $${params.length})`);
        }
        if (q.get('canal')) { params.push(q.get('canal')); condicoes.push('canal = $' + params.length); }
        params.push(inteiro(q.get('limite'), 50, 1, 200),
          inteiro(q.get('deslocamento'), 0, 0, 100000));
        const rows = await sql(env,
          `select * from inbox_contatos where ${condicoes.join(' and ')}
           order by id desc limit $${params.length - 1} offset $${params.length}`, params);
        return json(200, { contatos: rows, total: rows.length });
      }

      // Deduplicar contatos: funde duplicados (telefone/e-mail
      // normalizados) no mais antigo. Move conversas e etiquetas,
      // preenche campos vazios do principal e marca o duplicado como
      // mesclado em dados, sem apagar linha. Idempotente: mesclado
      // sai dos grupos, então rodar de novo não funde nada. Nada envia.
      if (caminho === '/api/inbox/deduplicar' && req.method === 'POST') {
        const contatos = await sql(env,
          'select * from inbox_contatos order by id', []);
        const grupos = agruparDuplicados(contatos);
        let mesclados = 0;
        const detalhes = [];
        for (const grupo of grupos) {
          const principal = Object.assign({}, grupo.principal,
            { dados: Object.assign({}, grupo.principal.dados || {}) });
          for (const duplicado of grupo.duplicados) {
            const conversasMovidas = await sql(env,
              `update inbox_conversas set contato_id = $2, atualizado_em = now()
               where contato_id = $1 returning id`,
              [duplicado.id, principal.id]);
            await sql(env,
              `update inbox_mensagens set contato_id = $2, atualizado_em = now()
               where contato_id = $1 returning id`,
              [duplicado.id, principal.id]);
            // Etiquetas do contato duplicado passam ao principal
            // (as das conversas já acompanham as conversas movidas).
            await sql(env,
              `insert into inbox_contato_etiquetas (contato_id, etiqueta_id)
               select $2, etiqueta_id from inbox_contato_etiquetas
               where contato_id = $1 on conflict do nothing
               returning etiqueta_id`,
              [duplicado.id, principal.id]);
            await sql(env,
              `delete from inbox_contato_etiquetas
               where contato_id = $1 returning etiqueta_id`,
              [duplicado.id]);
            const preenchidos = [];
            if (!String(principal.nome || '').trim() && duplicado.nome) {
              principal.nome = duplicado.nome; preenchidos.push('nome');
            }
            if (!String(principal.telefone || '').trim() &&
                normalizarTelefone(duplicado.telefone)) {
              principal.telefone = normalizarTelefone(duplicado.telefone);
              preenchidos.push('telefone');
            }
            if (!String(principal.email || '').trim() &&
                normalizarEmail(duplicado.email)) {
              principal.email = normalizarEmail(duplicado.email);
              preenchidos.push('email');
            }
            if (!principal.identificador_externo &&
                duplicado.identificador_externo &&
                principal.canal === duplicado.canal) {
              principal.identificador_externo = duplicado.identificador_externo;
              preenchidos.push('identificador_externo');
            }
            for (const [chave, valor] of Object.entries(duplicado.dados || {})) {
              if (!(chave in principal.dados) &&
                  !['estado', 'mesclado_para_id', 'mesclado_para',
                    'mesclado_em'].includes(chave)) {
                principal.dados[chave] = valor;
              }
            }
            // Marca o duplicado ANTES de gravar o principal: limpar
            // telefone/e-mail/identificador dele libera os índices
            // únicos para o principal receber os valores fundidos.
            // Os originais ficam guardados em dados (nada se perde).
            await sql(env,
              `update inbox_contatos set telefone = '', email = '',
                 identificador_externo = null, dados = $2::jsonb,
                 atualizado_em = now() where id = $1 returning *`,
              [duplicado.id, JSON.stringify(Object.assign({},
                duplicado.dados || {}, {
                  estado: 'mesclado',
                  mesclado_para_id: principal.id,
                  mesclado_em: new Date().toISOString(),
                  telefone_original: duplicado.telefone || '',
                  email_original: duplicado.email || '',
                  identificador_original: duplicado.identificador_externo || null,
                }))]);
            await sql(env,
              `update inbox_contatos set nome = $2, telefone = $3,
                 email = $4, identificador_externo = $5, dados = $6::jsonb,
                 atualizado_em = now() where id = $1 returning *`,
              [principal.id, principal.nome || '', principal.telefone || '',
               principal.email || '', principal.identificador_externo || null,
               JSON.stringify(principal.dados)]);
            mesclados++;
            detalhes.push({ principal_id: principal.id,
              duplicado_id: duplicado.id, chaves: grupo.chaves,
              conversas_movidas: conversasMovidas.length,
              campos_preenchidos: preenchidos });
          }
        }
        return json(200, { ok: true, grupos: grupos.length, mesclados,
          detalhes, enviados: 0,
          aviso: 'Duplicados fundidos no contato mais antigo e marcados ' +
            'como mesclados (linha mantida). Nada foi apagado nem enviado.' });
      }

      // Enriquecer com contatos do CRM Motos: preenche telefone/e-mail
      // vazios casando por id de origem ou nome normalizado. Nunca
      // sobrescreve dado existente e não cria contato novo. Nada envia.
      if (caminho === '/api/inbox/enriquecer' && req.method === 'POST') {
        if (!Array.isArray(corpo.contatos)) {
          throw erro(400, 'Envie contatos[] com os contatos do CRM Motos');
        }
        if (corpo.contatos.length > LIMITE_IMPORTACAO) {
          throw erro(413, 'Enriquecimento com ' + corpo.contatos.length +
            ' contatos passa do limite de ' + LIMITE_IMPORTACAO +
            ' por vez (anti-massa). Divida em partes menores.');
        }
        const existentes = await sql(env,
          'select * from inbox_contatos order by id', []);
        const plano = planejarEnriquecimento(existentes, corpo.contatos);
        for (const mudanca of plano.atualizacoes) {
          await sql(env,
            `update inbox_contatos set telefone = $2, email = $3,
               atualizado_em = now() where id = $1 returning *`,
            [mudanca.id, mudanca.telefone || '', mudanca.email || '']);
        }
        return json(200, { ok: true, atualizados: plano.atualizados,
          sem_casamento: plano.sem_casamento,
          sem_casamento_detalhes: plano.sem_casamento_detalhes,
          atualizacoes: plano.atualizacoes, enviados: 0,
          aviso: 'Só telefone/e-mail vazios foram preenchidos; nenhum ' +
            'dado existente foi sobrescrito e nada foi enviado.' });
      }

      // Detalhe da conversa com mensagens e etiquetas.
      const mConversa = caminho.match(/^\/api\/inbox\/conversa\/(\d+)$/);
      if (mConversa && req.method === 'GET') {
        const id = parseInt(mConversa[1], 10);
        const rows = await sql(env,
          `select c.*, ct.nome as contato_nome, ct.telefone as contato_telefone,
                  ct.email as contato_email, ct.canal as contato_canal,
                  ct.identificador_externo as contato_identificador
           from inbox_conversas c
           join inbox_contatos ct on ct.id = c.contato_id
           where c.id = $1`, [id]);
        if (!rows.length) throw erro(404, 'Conversa não encontrada: ' + id);
        const [mensagens, etiquetas, canalRow] = await Promise.all([
          sql(env, `select * from inbox_mensagens where conversa_id = $1
                    order by criado_em, id`, [id]),
          etiquetasDaConversa(env, id),
          canalDaConversa(env, rows[0]),
        ]);
        return json(200, { conversa: rows[0], mensagens, etiquetas,
          canal: estadoCanalInbox(canalRow, rows[0].canal) });
      }

      // Importar contatos (CSV/vCard/Motos): só cadastro, zero envio.
      if (caminho === '/api/inbox/importar-contatos' && req.method === 'POST') {
        const formato = String(corpo.formato || '').toLowerCase();
        if (!['csv', 'vcard', 'motos'].includes(formato)) {
          throw erro(400, 'Formato inválido: use csv, vcard ou motos');
        }
        if (typeof corpo.conteudo === 'string' && corpo.conteudo.length > 2 * 1024 * 1024) {
          throw erro(413, 'Arquivo grande demais (máx. 2 MB por importação)');
        }
        let brutos;
        if (Array.isArray(corpo.contatos)) brutos = corpo.contatos;
        else if (formato === 'csv') brutos = parseCsv(corpo.conteudo);
        else if (formato === 'vcard') brutos = parseVcard(corpo.conteudo);
        else {
          let parsed = null;
          try { parsed = JSON.parse(corpo.conteudo || 'null'); } catch { /* abaixo */ }
          brutos = Array.isArray(parsed) ? parsed
            : (parsed && (parsed.contatos || parsed.clientes)) || null;
          if (!brutos) throw erro(400, 'Formato motos: envie contatos[] ou conteudo JSON com a lista');
        }
        if (!Array.isArray(brutos) || !brutos.length) {
          throw erro(400, 'Nenhum contato encontrado no conteúdo enviado');
        }
        if (brutos.length > LIMITE_IMPORTACAO) {
          throw erro(413, 'Importação com ' + brutos.length + ' contatos passa do limite de ' +
            LIMITE_IMPORTACAO + ' por vez (anti-massa). Divida em partes menores.');
        }
        const canalForcado = corpo.canal
          ? String(corpo.canal).toLowerCase().replace(/[^a-z_]/g, '') : '';
        const vistos = new Set();
        let novos = 0, atualizados = 0, duplicados = 0, ignorados = 0, conversasCriadas = 0;
        const canalCache = {};
        for (const bruto of brutos) {
          const c = normalizarContatoBruto(bruto, formato, canalForcado || undefined);
          if (!c.telefone && !c.email && !c.identificador_externo) { ignorados++; continue; }
          const chave = c.telefone || c.email || (c.canal + ':' + c.identificador_externo);
          if (vistos.has(chave)) { duplicados++; continue; }
          vistos.add(chave);
          const { contato, novo } = await upsertContato(env, c);
          if (novo) novos++; else atualizados++;
          if (!(c.canal in canalCache)) canalCache[c.canal] = await canalPorTipo(env, c.canal);
          const canalRow = canalCache[c.canal];
          const identificadorConversa = c.canal === 'whatsapp'
            ? (contato.identificador_externo && !String(contato.identificador_externo).startsWith('motos:')
                ? contato.identificador_externo : (c.telefone || contato.telefone))
            : c.canal === 'email' ? (c.email || contato.email)
            : (c.identificador_externo || c.telefone || c.email);
          const { nova } = await upsertConversa(env, contato, c.canal,
            canalRow ? canalRow.id : null, identificadorConversa, '');
          if (nova) conversasCriadas++;
        }
        await sql(env,
          `insert into inbox_importacoes
             (formato, total_recebidos, novos, atualizados, duplicados, ignorados, enviados)
           values ($1,$2,$3,$4,$5,$6,0) returning id`,
          [formato, brutos.length, novos, atualizados, duplicados, ignorados]);
        return json(200, { ok: true, formato, total_recebidos: brutos.length,
          novos, atualizados, duplicados_no_arquivo: duplicados, ignorados,
          conversas_criadas: conversasCriadas, enviados: 0,
          aviso: 'Importação só cadastra contatos/conversas. Nada foi enviado ' +
            'e nenhum rascunho foi criado em massa.' });
      }

      // Rascunho de resposta numa conversa (aguardando aprovação).
      const mRascunho = caminho.match(/^\/api\/inbox\/conversa\/(\d+)\/rascunho$/);
      if (mRascunho && req.method === 'POST') {
        const conversaId = parseInt(mRascunho[1], 10);
        const convRows = await sql(env,
          'select * from inbox_conversas where id = $1', [conversaId]);
        if (!convRows.length) throw erro(404, 'Conversa não encontrada: ' + conversaId);
        const conversa = convRows[0];
        const contatoRows = await sql(env,
          'select * from inbox_contatos where id = $1', [conversa.contato_id]);
        const contato = contatoRows[0] || {};
        let modelo = null;
        if (corpo.modelo_id) {
          const modRows = await sql(env,
            'select * from inbox_modelos where id = $1', [parseInt(corpo.modelo_id, 10)]);
          if (!modRows.length) throw erro(404, 'Modelo não encontrado: ' + corpo.modelo_id);
          modelo = modRows[0];
        }
        // Produto do catálogo: preço/link/condição conferidos entram
        // por variável; sem preço/link no catálogo, rascunho de venda
        // é barrado com a falta exata (nunca inventa).
        let produto = null;
        const produtoId = corpo.produto_id ||
          (modelo && modelo.dados && modelo.dados.produto_id);
        if (produtoId) {
          const prodRows = await sql(env,
            'select * from produtos where id = $1',
            [parseInt(produtoId, 10)]);
          if (!prodRows.length)
            throw erro(404, 'Produto não encontrado no catálogo: ' + produtoId);
          produto = prodRows[0];
        }
        const texto = String(corpo.texto || '').trim() ||
          (modelo ? preencherModeloProduto(modelo.texto, contato, produto) : '');
        const precoCheckout = produto && produto.preco != null
          ? Number(produto.preco)
          : (corpo.preco_checkout != null ? corpo.preco_checkout
            : ((conversa.dados || {}).preco_checkout != null
                ? conversa.dados.preco_checkout : null));
        const canalRow = await canalDaConversa(env, conversa);
        const identicos = await sql(env,
          `select count(*)::int as total from inbox_mensagens
           where direcao = 'saida' and texto = $1
             and criado_em > now() - interval '24 hours'`, [texto]);
        const problemas = validarRascunho(texto, {
          preco_checkout: precoCheckout,
          preco_informado: corpo.preco_informado,
          canal_estado: canalRow ? canalRow.estado : '',
          identicos_recentes: identicos[0] ? identicos[0].total : 0,
        });
        const variavelAberta = texto.match(/\{\{\s*[\wÀ-ÿ]+\s*\}\}/);
        if (variavelAberta) {
          problemas.push('Variável ' + variavelAberta[0] + ' sem preencher: ' +
            'complete produto/preço/link antes de gravar o rascunho.');
        }
        if (problemas.length) {
          throw erro(422, 'Contenção barrou o rascunho: ' + problemas.join(' '));
        }
        const mensagem = await inserirMensagem(env, {
          conversa_id: conversaId, contato_id: conversa.contato_id,
          canal: conversa.canal, external_id: null, direcao: 'saida',
          estado: 'rascunho', autor: 'renato', texto, tipo: 'text',
          modelo_id: modelo ? modelo.id : null,
          dados: { preco_checkout: precoCheckout, origem: 'inbox',
            produto_id: produto ? produto.id : null,
            produto_nome: produto ? produto.nome : null } });
        await sql(env,
          `update inbox_conversas set nao_lidas = nao_lidas + $2,
             ultima_mensagem_em = now(), ultima_mensagem_resumo = $3,
             estado = $4, atualizado_em = now() where id = $1 returning *`,
          [conversaId, 0, texto.slice(0, 120), 'aguardando']);
        return json(201, { ok: true, mensagem, enviado: false,
          canal: estadoCanalInbox(canalRow, conversa.canal),
          aviso: 'Rascunho aguardando aprovação do Renato. Nada foi enviado.' });
      }

      // Aprovar/rejeitar rascunho. Aprovar NÃO envia: fica
      // 'aprovada_sem_enviar' (canal não conectado, ou adaptador de
      // envio ainda não ligado). Nunca finge envio.
      const mAcao = caminho.match(/^\/api\/inbox\/mensagem\/(\d+)\/(aprovar|rejeitar)$/);
      if (mAcao && req.method === 'POST') {
        const id = parseInt(mAcao[1], 10), acao = mAcao[2];
        const rows = await sql(env, 'select * from inbox_mensagens where id = $1', [id]);
        if (!rows.length) throw erro(404, 'Mensagem não encontrada: ' + id);
        const mensagem = rows[0];
        if (mensagem.direcao !== 'saida' || mensagem.estado !== 'rascunho') {
          throw erro(409, 'Só rascunho de saída pode ser aprovado/rejeitado ' +
            '(estado atual: ' + mensagem.estado + ')');
        }
        if (acao === 'rejeitar') {
          const upd = await sql(env,
            `update inbox_mensagens set estado = $2,
               aprovada_em = case when $2 = 'aprovada_sem_enviar' then now() else aprovada_em end,
               aprovada_por = $3, rejeitada_motivo = $4,
               dados = coalesce(dados,'{}'::jsonb) || $5::jsonb,
               atualizado_em = now() where id = $1 returning *`,
            [id, 'rejeitada', '', String(corpo.motivo || ''), JSON.stringify({})]);
          return json(200, { ok: true, mensagem: upd[0], enviado: false,
            aviso: 'Rascunho rejeitado. Nada foi enviado.' });
        }
        const problemas = validarRascunho(mensagem.texto, {
          preco_checkout: (mensagem.dados || {}).preco_checkout,
        });
        if (problemas.length) {
          throw erro(422, 'Contenção barrou a aprovação: ' + problemas.join(' '));
        }
        const convRows = await sql(env,
          'select * from inbox_conversas where id = $1', [mensagem.conversa_id]);
        const conversa = convRows[0] || { canal: mensagem.canal };
        const canalInfo = estadoCanalInbox(
          await canalDaConversa(env, conversa), conversa.canal);
        const motivoSemEnvio = canalInfo.conectado
          ? 'Canal conectado, mas o envio ainda não está ligado nesta etapa: ' +
            'aprovada sem enviar, nenhum disparo feito.'
          : 'Canal não conectado (' + canalInfo.motivo + '): aprovada sem enviar.';
        const upd = await sql(env,
          `update inbox_mensagens set estado = $2,
             aprovada_em = case when $2 = 'aprovada_sem_enviar' then now() else aprovada_em end,
             aprovada_por = $3, rejeitada_motivo = $4,
             dados = coalesce(dados,'{}'::jsonb) || $5::jsonb,
             atualizado_em = now() where id = $1 returning *`,
          [id, 'aprovada_sem_enviar', String(corpo.aprovada_por || 'Renato'), '',
           JSON.stringify({ canal_conectado: canalInfo.conectado,
             motivo_sem_envio: motivoSemEnvio })]);
        return json(200, { ok: true, mensagem: upd[0], enviado: false,
          estado: 'aprovada_sem_enviar', canal: canalInfo,
          aviso: 'Aprovada, mas NÃO enviada. ' + motivoSemEnvio });
      }

      // Marcar lida / mudar estado da conversa.
      const mLida = caminho.match(/^\/api\/inbox\/conversa\/(\d+)\/marcar-lida$/);
      if (mLida && req.method === 'POST') {
        const rows = await sql(env,
          'update inbox_conversas set nao_lidas = 0, atualizado_em = now() where id = $1 returning *',
          [parseInt(mLida[1], 10)]);
        if (!rows.length) throw erro(404, 'Conversa não encontrada: ' + mLida[1]);
        return json(200, { ok: true, conversa: rows[0] });
      }
      const mEstado = caminho.match(/^\/api\/inbox\/conversa\/(\d+)\/estado$/);
      if (mEstado && req.method === 'POST') {
        if (!ESTADOS_CONVERSA.includes(corpo.estado)) {
          throw erro(400, 'Estado inválido: use ' + ESTADOS_CONVERSA.join(', '));
        }
        const rows = await sql(env,
          'update inbox_conversas set estado = $2, atualizado_em = now() where id = $1 returning *',
          [parseInt(mEstado[1], 10), corpo.estado]);
        if (!rows.length) throw erro(404, 'Conversa não encontrada: ' + mEstado[1]);
        return json(200, { ok: true, conversa: rows[0] });
      }

      // Etiquetas da conversa: ligar/desligar.
      const mEtiq = caminho.match(/^\/api\/inbox\/conversa\/(\d+)\/etiquetas(\/remover)?$/);
      if (mEtiq && req.method === 'POST') {
        const conversaId = parseInt(mEtiq[1], 10);
        const convRows = await sql(env,
          'select * from inbox_conversas where id = $1', [conversaId]);
        if (!convRows.length) throw erro(404, 'Conversa não encontrada: ' + conversaId);
        let etiquetaId = corpo.etiqueta_id ? parseInt(corpo.etiqueta_id, 10) : null;
        if (!etiquetaId && corpo.nome) {
          const rows = await sql(env,
            `insert into inbox_etiquetas (nome, cor, descricao) values ($1,$2,$3)
             on conflict (lower(nome)) do update set
               cor = excluded.cor, descricao = excluded.descricao,
               atualizado_em = now() returning *`,
            [String(corpo.nome).trim(), String(corpo.cor || ''),
             String(corpo.descricao || '')]);
          etiquetaId = rows[0].id;
        }
        if (!etiquetaId) throw erro(400, 'Informe etiqueta_id ou nome da etiqueta');
        if (mEtiq[2]) {
          await sql(env,
            `delete from inbox_conversa_etiquetas
             where conversa_id = $1 and etiqueta_id = $2 returning etiqueta_id`,
            [conversaId, etiquetaId]);
        } else {
          await sql(env,
            `insert into inbox_conversa_etiquetas (conversa_id, etiqueta_id)
             values ($1,$2) on conflict do nothing
             returning conversa_id, etiqueta_id`,
            [conversaId, etiquetaId]);
        }
        return json(200, { ok: true,
          etiquetas: await etiquetasDaConversa(env, conversaId) });
      }

      // Modelos por produto do catálogo (v0.8.0): gerados na hora,
      // com prévia preenchida pelo preço/link/condição conferidos.
      // Produto sem preço/link: falta exata, sem texto de venda.
      const mModelosProduto = caminho.match(
        /^\/api\/inbox\/modelos\/produto\/(\d+)$/);
      if (mModelosProduto && req.method === 'GET') {
        const prodRows = await sql(env,
          'select * from produtos where id = $1',
          [parseInt(mModelosProduto[1], 10)]);
        if (!prodRows.length)
          throw erro(404, 'Produto não encontrado no catálogo: ' +
            mModelosProduto[1]);
        const produto = prodRows[0];
        const falta = faltasDoProduto(produto);
        return json(200, { ok: true,
          produto: { id: produto.id, nome: produto.nome,
            fonte: produto.fonte, preco: produto.preco,
            link_checkout: produto.link_checkout || '',
            condicao: produto.condicao || '', ativo: produto.ativo,
            checkout_conferido_em: (produto.dados &&
              produto.dados.checkout_conferido_em) || null },
          falta,
          modelos: modelosDoProduto(produto).map((m) => Object.assign(
            {}, m, { previa: preencherModeloProduto(m.texto, {}, produto) })),
          aviso: falta.length
            ? 'Falta no catálogo: ' + falta.join('; ') +
              '. Sem isso, modelo de preço/link não vira rascunho.'
            : 'Prévia com preço/link do catálogo. Modelo não envia ' +
              'nada: vira rascunho de uma conversa e espera aprovação. ' +
              'Sem envio em massa.' });
      }

      // Prévia preenchida de um modelo (não grava, não envia).
      if (caminho === '/api/inbox/modelos/preview' && req.method === 'POST') {
        let textoModelo = String(corpo.texto || '').trim();
        if (corpo.modelo_id) {
          const modRows = await sql(env,
            'select * from inbox_modelos where id = $1',
            [parseInt(corpo.modelo_id, 10)]);
          if (!modRows.length)
            throw erro(404, 'Modelo não encontrado: ' + corpo.modelo_id);
          textoModelo = textoModelo || modRows[0].texto;
          if (!corpo.produto_id && modRows[0].dados &&
              modRows[0].dados.produto_id)
            corpo.produto_id = modRows[0].dados.produto_id;
        }
        if (!textoModelo) throw erro(400, 'Informe modelo_id ou texto');
        let produto = null;
        if (corpo.produto_id) {
          const prodRows = await sql(env,
            'select * from produtos where id = $1',
            [parseInt(corpo.produto_id, 10)]);
          if (!prodRows.length)
            throw erro(404, 'Produto não encontrado no catálogo: ' +
              corpo.produto_id);
          produto = prodRows[0];
        }
        let contato = {};
        if (corpo.conversa_id) {
          const convRows = await sql(env,
            'select * from inbox_conversas where id = $1',
            [parseInt(corpo.conversa_id, 10)]);
          if (convRows.length) {
            const ctRows = await sql(env,
              'select * from inbox_contatos where id = $1',
              [convRows[0].contato_id]);
            contato = ctRows[0] || {};
          }
        }
        const previa = preencherModeloProduto(textoModelo, contato, produto);
        const problemas = validarRascunho(previa, {
          preco_checkout: produto && produto.preco != null
            ? Number(produto.preco) : null });
        const aberta = previa.match(/\{\{\s*[\wÀ-ÿ]+\s*\}\}/);
        if (aberta) problemas.push('Variável ' + aberta[0] +
          ' sem preencher: escolha o produto do catálogo ou complete ' +
          'o texto antes de salvar o rascunho.');
        return json(200, { ok: true, previa, problemas,
          falta: produto ? faltasDoProduto(produto) : [],
          enviado: false,
          aviso: 'Prévia apenas: nada gravado, nada enviado.' });
      }

      // Semeia os modelos dos produtos Logzz conferidos (Aspirador e
      // Progressiva) a partir do catálogo — idempotente por nome+canal,
      // sem sobrescrever edição. Sem o produto no catálogo, diz a falta.
      if (caminho === '/api/inbox/modelos/produto-padrao' &&
          req.method === 'POST') {
        const produtos = await sql(env,
          `select * from produtos where fonte = 'logzz' and ativo
            order by nome`, []);
        const alvos = produtos.filter((p) =>
          chaveProdutoEspecifico(p) && !faltasDoProduto(p).length);
        let criados = 0, total = 0;
        const nomes = [];
        for (const produto of alvos) {
          for (const modelo of modelosDoProduto(produto)) {
            total++;
            const problemas = validarRascunho(modelo.texto, {});
            if (problemas.length) throw erro(422,
              'Modelo de produto barrado pela contenção ("' +
              modelo.nome + '"): ' + problemas.join(' '));
            const rows = await sql(env,
              `insert into inbox_modelos (nome, canal, texto, ativo, dados)
               values ($1,$2,$3,$4,$5::jsonb)
               on conflict (nome, canal) do nothing returning *`,
              [modelo.nome, modelo.canal, modelo.texto, true,
               JSON.stringify({ produto_id: modelo.produto_id,
                 produto_nome: modelo.produto_nome,
                 fonte: modelo.fonte })]);
            if (rows.length) criados++;
            nomes.push(modelo.nome);
          }
        }
        return json(200, { ok: true, criados,
          existentes: total - criados, total,
          produtos: alvos.map((p) => p.nome), modelos: nomes,
          enviados: 0,
          aviso: alvos.length
            ? 'Modelos por produto semeados do catálogo. Modelo não ' +
              'envia nada: só preenche rascunho para aprovação, um ' +
              'contato por vez (sem massa).'
            : 'Nenhum produto Logzz com preço/link conferidos no ' +
              'catálogo: sincronize o catálogo antes de semear.' });
      }

      // Semeia os modelos padrão de WhatsApp (idempotente: nome+canal
      // únicos, conflito não duplica nem sobrescreve edição do Renato).
      // Aparecem no GET /api/inbox/modelos?canal=whatsapp. Nada envia.
      if (caminho === '/api/inbox/modelos/padrao-whatsapp' && req.method === 'POST') {
        let criados = 0;
        for (const modelo of MODELOS_WHATSAPP_PADRAO) {
          const problemas = validarRascunho(modelo.texto, {});
          if (problemas.length) {
            throw erro(422, 'Modelo padrão barrado pela contenção ("' +
              modelo.nome + '"): ' + problemas.join(' '));
          }
          const rows = await sql(env,
            `insert into inbox_modelos (nome, canal, texto, ativo)
             values ($1,$2,$3,$4)
             on conflict (nome, canal) do nothing returning *`,
            [modelo.nome, modelo.canal, modelo.texto, true]);
          if (rows.length) criados++;
        }
        return json(200, { ok: true, criados,
          existentes: MODELOS_WHATSAPP_PADRAO.length - criados,
          total: MODELOS_WHATSAPP_PADRAO.length,
          modelos: MODELOS_WHATSAPP_PADRAO.map((m) => m.nome), enviados: 0,
          aviso: 'Modelos padrão de WhatsApp semeados. Modelo não envia ' +
            'nada: só preenche rascunho para aprovação.' });
      }

      // CRUD simples de modelos.
      if (caminho === '/api/inbox/modelos' && req.method === 'GET') {
        const rows = await sql(env,
          `select * from inbox_modelos
           where ($1 = '' or canal = $1 or canal = '') order by nome`,
          [q.get('canal') || '']);
        return json(200, { modelos: rows });
      }
      if (caminho === '/api/inbox/modelos' && req.method === 'POST') {
        const nome = String(corpo.nome || '').trim();
        const texto = String(corpo.texto || '').trim();
        if (!nome || !texto) throw erro(400, 'Modelo precisa de nome e texto');
        const problemas = validarRascunho(texto, {});
        if (problemas.length) throw erro(422, 'Contenção barrou o modelo: ' + problemas.join(' '));
        const rows = await sql(env,
          `insert into inbox_modelos (nome, canal, texto, ativo)
           values ($1,$2,$3,$4)
           on conflict (nome, canal) do update set texto = excluded.texto,
             ativo = excluded.ativo, atualizado_em = now() returning *`,
          [nome, String(corpo.canal || ''), texto, corpo.ativo !== false]);
        return json(201, { ok: true, modelo: rows[0] });
      }
      const mModelo = caminho.match(/^\/api\/inbox\/modelos\/(\d+)(\/excluir)?$/);
      if (mModelo && (req.method === 'POST' || req.method === 'DELETE')) {
        const id = parseInt(mModelo[1], 10);
        if (mModelo[2] || req.method === 'DELETE') {
          const rows = await sql(env,
            'delete from inbox_modelos where id = $1 returning id', [id]);
          if (!rows.length) throw erro(404, 'Modelo não encontrado: ' + id);
          return json(200, { ok: true, excluido: id });
        }
        const atuais = await sql(env, 'select * from inbox_modelos where id = $1', [id]);
        if (!atuais.length) throw erro(404, 'Modelo não encontrado: ' + id);
        const nome = String(corpo.nome != null ? corpo.nome : atuais[0].nome).trim();
        const texto = String(corpo.texto != null ? corpo.texto : atuais[0].texto).trim();
        if (!nome || !texto) throw erro(400, 'Modelo precisa de nome e texto');
        const problemas = validarRascunho(texto, {});
        if (problemas.length) throw erro(422, 'Contenção barrou o modelo: ' + problemas.join(' '));
        const rows = await sql(env,
          `update inbox_modelos set nome = $2, canal = $3, texto = $4,
             ativo = $5, atualizado_em = now() where id = $1 returning *`,
          [id, nome, String(corpo.canal != null ? corpo.canal : atuais[0].canal || ''),
           texto, corpo.ativo != null ? corpo.ativo !== false : atuais[0].ativo !== false]);
        return json(200, { ok: true, modelo: rows[0] });
      }

      // CRUD simples de etiquetas.
      if (caminho === '/api/inbox/etiquetas' && req.method === 'GET') {
        const rows = await sql(env,
          'select * from inbox_etiquetas order by nome', []);
        return json(200, { etiquetas: rows });
      }
      if (caminho === '/api/inbox/etiquetas' && req.method === 'POST') {
        const nome = String(corpo.nome || '').trim();
        if (!nome) throw erro(400, 'Etiqueta precisa de nome');
        const rows = await sql(env,
          `insert into inbox_etiquetas (nome, cor, descricao) values ($1,$2,$3)
           on conflict (lower(nome)) do update set cor = excluded.cor,
             descricao = excluded.descricao, atualizado_em = now() returning *`,
          [nome, String(corpo.cor || ''), String(corpo.descricao || '')]);
        return json(201, { ok: true, etiqueta: rows[0] });
      }
      const mEtiqueta = caminho.match(/^\/api\/inbox\/etiquetas\/(\d+)(\/excluir)?$/);
      if (mEtiqueta && (req.method === 'POST' || req.method === 'DELETE')) {
        const id = parseInt(mEtiqueta[1], 10);
        if (mEtiqueta[2] || req.method === 'DELETE') {
          const rows = await sql(env,
            'delete from inbox_etiquetas where id = $1 returning id', [id]);
          if (!rows.length) throw erro(404, 'Etiqueta não encontrada: ' + id);
          return json(200, { ok: true, excluido: id });
        }
        const atuais = await sql(env, 'select * from inbox_etiquetas where id = $1', [id]);
        if (!atuais.length) throw erro(404, 'Etiqueta não encontrada: ' + id);
        const nome = String(corpo.nome != null ? corpo.nome : atuais[0].nome).trim();
        if (!nome) throw erro(400, 'Etiqueta precisa de nome');
        const rows = await sql(env,
          `update inbox_etiquetas set nome = $2, cor = $3, descricao = $4,
             atualizado_em = now() where id = $1 returning *`,
          [id, nome,
           String(corpo.cor != null ? corpo.cor : atuais[0].cor || ''),
           String(corpo.descricao != null ? corpo.descricao : atuais[0].descricao || '')]);
        return json(200, { ok: true, etiqueta: rows[0] });
      }

      return json(404, { erro: 'Rota do Inbox não encontrada: ' + caminho });
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }

  return { tratar };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { criarInbox, parseCsv, parseVcard, normalizarTelefone,
    normalizarEmail, normalizarNome, normalizarContatoBruto,
    extrairWebhookWhatsApp, validarRascunho, extrairPrecos, aplicarModelo,
    estadoCanalInbox, agruparDuplicados, planejarEnriquecimento,
    contatoMesclado, MODELOS_WHATSAPP_PADRAO,
    modelosDoProduto, faltasDoProduto, preencherModeloProduto,
    chaveProdutoEspecifico, MODELOS_PRODUTO_GENERICOS,
    MODELOS_PRODUTO_ESPECIFICOS,
    LIMITE_IMPORTACAO, ESTADOS_CONVERSA, PROMESSAS_PROIBIDAS };
}
