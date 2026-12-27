// Orquestrador de Publicações do Dinka02 — lógica pura, sem dependências.
// Uma publicação nasce uma vez e é adaptada para cada canal (rede social,
// marketplace, site). Regras fixas do Renato:
// - NADA é postado sem aprovação dele. Sem aprovação, a publicação não
//   sai de "aguardando_aprovacao" e o pacote por canal não é gerado.
// - Mesmo aprovada, o Dinka02 só PREPARA o pacote de cada canal
//   (estado "preparada_sem_postar"). Postar de verdade exige canal
//   vinculado E aprovação registrada para aquele canal.
// - Contenção integrada: conta nova/aquecendo não recebe link de venda,
//   preço da publicação tem de ser o do checkout, sem promessa proibida,
//   sem repetição em massa do mesmo texto.
// Mesmo código no Node local, no Worker e (espelhado) na prévia da tela.
'use strict';

const REGRAS_CANAL = {
  facebook:    { rotulo: 'Facebook',    limiteTexto: 2000, limiteTitulo: 120, aceitaLink: true,  hashtags: 3 },
  instagram:   { rotulo: 'Instagram',   limiteTexto: 2200, limiteTitulo: 120, aceitaLink: false, hashtags: 10 },
  tiktok:      { rotulo: 'TikTok',      limiteTexto: 2200, limiteTitulo: 100, aceitaLink: false, hashtags: 8 },
  youtube:     { rotulo: 'YouTube',     limiteTexto: 5000, limiteTitulo: 100, aceitaLink: true,  hashtags: 5 },
  whatsapp:    { rotulo: 'WhatsApp',    limiteTexto: 1000, limiteTitulo: 80,  aceitaLink: true,  hashtags: 0 },
  email:       { rotulo: 'E-mail',      limiteTexto: 5000, limiteTitulo: 90,  aceitaLink: true,  hashtags: 0 },
  marketplace: { rotulo: 'Marketplace', limiteTexto: 2000, limiteTitulo: 120, aceitaLink: false, hashtags: 0 },
  site:        { rotulo: 'Site',        limiteTexto: 8000, limiteTitulo: 140, aceitaLink: true,  hashtags: 0 },
};

const ESTADOS_PUBLICACAO = [
  'rascunho', 'aguardando_aprovacao', 'aprovada', 'agendada',
  'preparada_sem_postar', 'publicada', 'erro', 'bloqueada', 'cancelada',
];

// Transições permitidas. Repare: não existe caminho de rascunho direto
// para publicada — aprovação é etapa obrigatória e separada.
const TRANSICOES = {
  rascunho: ['aguardando_aprovacao', 'cancelada'],
  aguardando_aprovacao: ['aprovada', 'rascunho', 'cancelada'],
  aprovada: ['agendada', 'preparada_sem_postar', 'cancelada'],
  agendada: ['preparada_sem_postar', 'aprovada', 'cancelada'],
  preparada_sem_postar: ['publicada', 'erro', 'bloqueada', 'cancelada'],
  publicada: [],
  erro: ['preparada_sem_postar', 'cancelada'],
  bloqueada: ['rascunho', 'cancelada'],
  cancelada: [],
};

function podeTransitar(de, para) {
  return (TRANSICOES[de] || []).includes(para);
}

function transitar(publicacao, para, quem) {
  const de = publicacao.estado || 'rascunho';
  if (!podeTransitar(de, para)) {
    throw Object.assign(
      new Error('Transição não permitida: ' + de + ' → ' + para +
        (para === 'publicada' || para === 'preparada_sem_postar'
          ? ' (sem aprovação do Renato nada é preparado nem postado)' : '')),
      { status: 409 });
  }
  if ((para === 'preparada_sem_postar' || para === 'publicada') &&
      !publicacao.aprovada_em) {
    throw Object.assign(
      new Error('Publicação sem aprovação registrada: nada sai sem o Renato aprovar'),
      { status: 409 });
  }
  return Object.assign({}, publicacao, {
    estado: para,
    aprovada_em: para === 'aprovada' ? new Date().toISOString() : publicacao.aprovada_em,
    aprovada_por: para === 'aprovada' ? (quem || 'Renato') : publicacao.aprovada_por,
  });
}

const PROMESSAS_PROIBIDAS = [
  'emagreça', 'emagrece', 'emagreca', 'cura ', 'milagre', 'garantido 100%',
  'renda garantida', 'fique rico', 'antes e depois',
];

function cortar(texto, limite) {
  const t = String(texto || '').trim();
  if (t.length <= limite) return t;
  return t.slice(0, Math.max(0, limite - 1)).trimEnd() + '…';
}

function hashtagsDe(publicacao, maximo) {
  const brutas = []
    .concat(publicacao.hashtags || [])
    .concat(String(publicacao.categoria || '').split(/\s+/))
    .map((h) => String(h).normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-zA-Z0-9]/g, '').toLowerCase())
    .filter((h) => h.length > 2);
  return [...new Set(brutas)].slice(0, maximo).map((h) => '#' + h);
}

// Adapta UMA publicação para UM canal. Devolve o pacote pronto para
// revisão/aprovação — nunca posta nada.
function adaptar(publicacao, canal) {
  const tipo = canal.tipo || 'site';
  const regra = REGRAS_CANAL[tipo] || REGRAS_CANAL.site;
  const avisos = [];
  const preco = publicacao.preco_checkout != null
    ? 'R$ ' + Number(publicacao.preco_checkout).toFixed(2).replace('.', ',')
    : null;
  let texto = String(publicacao.texto || '').trim();
  if (preco && !texto.includes(preco)) {
    texto += (texto ? '\n' : '') + 'Preço no checkout: ' + preco +
      (publicacao.condicao ? ' — ' + publicacao.condicao : '');
  }
  const link = publicacao.link_checkout || publicacao.link || '';
  const canalAquecendo = ['a_criar', 'aquecendo'].includes(canal.estado);
  const canalSemLink = canalAquecendo || ['bloqueado','limitado','a_vincular','a_cadastrar'].includes(canal.estado);
  if (link && regra.aceitaLink && !canalSemLink) texto += '\n' + link;
  if (link && canalSemLink) {
    avisos.push('Contenção: canal ' + canal.nome + ' está ' + canal.estado +
      ' — link de venda retirado (conta nova aquece sem link).');
  }
  if (link && !regra.aceitaLink && tipo !== 'marketplace' && !canalSemLink) {
    avisos.push(regra.rotulo + ' não aceita link clicável no texto: usar "link na bio".');
    texto += '\nLink na bio.';
  }
  const tags = hashtagsDe(publicacao, regra.hashtags);
  if (tags.length) texto += '\n' + tags.join(' ');
  if (texto.length > regra.limiteTexto) {
    avisos.push('Texto cortado para o limite do ' + regra.rotulo +
      ' (' + regra.limiteTexto + ' caracteres).');
  }
  return {
    canal_id: canal.id || null,
    canal_nome: canal.nome,
    canal_tipo: tipo,
    titulo: cortar(publicacao.titulo, regra.limiteTitulo),
    texto: cortar(texto, regra.limiteTexto),
    link: regra.aceitaLink && !canalSemLink ? link : '',
    hashtags: tags,
    estado: 'preparada_sem_postar',
    avisos,
  };
}

// Validação de contenção/anti-bloqueio antes de pedir aprovação.
function validarContencao(publicacao, canais, recentes) {
  const problemas = [];
  const texto = (String(publicacao.titulo || '') + ' ' +
    String(publicacao.texto || '')).toLowerCase();
  for (const p of PROMESSAS_PROIBIDAS) {
    if (texto.includes(p)) {
      problemas.push('Promessa proibida detectada ("' + p.trim() +
        '"): risco de bloqueio e de propaganda enganosa. Reescreva.');
    }
  }
  if (publicacao.preco_publicacao != null &&
      publicacao.preco_checkout != null &&
      Number(publicacao.preco_publicacao) !== Number(publicacao.preco_checkout)) {
    problemas.push('Preço da publicação difere do preço do checkout: ' +
      'a condição anunciada tem de ser a do checkout.');
  }
  for (const canal of canais || []) {
    if (canal.estado === 'bloqueado') {
      problemas.push('Canal ' + canal.nome + ' está bloqueado: recorrer ' +
        'pelos canais oficiais e corrigir a causa antes de usar o reserva.');
    }
    if (canal.estado === 'a_criar') {
      problemas.push('Canal ' + canal.nome + ' ainda não foi criado ' +
        '(criação com os dados do Renato, clique dele). Pacote fica só preparado.');
    }
  }
  const repetida = (recentes || []).some((r) =>
    r.id !== publicacao.id &&
    String(r.texto || '').trim() === String(publicacao.texto || '').trim() &&
    String(r.texto || '').trim() !== '');
  if (repetida) {
    problemas.push('Texto idêntico a publicação recente: variar o texto ' +
      'para não repetir em massa (regra anti-bloqueio).');
  }
  return problemas;
}

// Monta a fila: um item por canal, todos "preparada_sem_postar".
// Exige aprovação registrada — é a trava central do orquestrador.
function montarFila(publicacao, canais) {
  if (!publicacao.aprovada_em) {
    throw Object.assign(
      new Error('Fila não montada: publicação ainda sem aprovação do Renato'),
      { status: 409 });
  }
  return (canais || []).map((canal) => Object.assign(
    adaptar(publicacao, canal),
    { publicacao_id: publicacao.id || null,
      agendada_para: publicacao.agendada_para || null }));
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { REGRAS_CANAL, ESTADOS_PUBLICACAO, TRANSICOES,
    podeTransitar, transitar, adaptar, validarContencao, montarFila };
}
