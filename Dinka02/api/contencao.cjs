// Contenção — canais isolados por loja + assistente de criação.
// Regra do Renato (28/12/2026): cada loja com seus canais, sem vincular
// uma loja na outra nem nas contas pessoais dele; sem CNPJ/CPF agora
// (sem gastar); pode ser só e-mail, sem WhatsApp; chip virtual só com
// segundo fator e risco registrado. A automação prepara tudo (nome,
// bio, foto, textos, ordem, aquecimento) e deixa só os cliques reais
// dele: dados reais, senha e código de confirmação — nunca conta
// falsa, nunca burlar banimento nem vínculo de plataforma.
'use strict';

const BIO_PADRAO = 'Produtos práticos para facilitar o dia a dia em casa. ' +
  'Peça pelo link e pague só na entrega.';

// Passo a passo por canal. dono: 'automacao' = sistema prepara;
// 'renato' = só ele faz (dado real, senha, código, gasto).
const PLANOS = {
  email: {
    rotulo: 'E-mail da loja (primeiro, é a base de tudo)',
    custo: 'R$ 0 (Gmail/Outlook gratuito)',
    observacao: 'E-mail próprio da loja, separado do pessoal e das ' +
      'outras lojas. É ele que recebe código e recuperação de todas ' +
      'as contas desta loja — sem CNPJ/CPF de empresa.',
    passos: [
      ['automacao', 'Preparar nomes para tentar, nesta ordem: ' +
        'casapratica.loja, loja.casapratica, casapratica.utilidades, ' +
        'casapratica.ofertas (trocar casapratica pelo nome da loja).'],
      ['renato', 'Criar a conta gratuita com seus dados reais, sua ' +
        'senha e o código de confirmação. Senha nunca no chat.'],
      ['renato', 'Ligar verificação em duas etapas e conferir ' +
        'e-mail/telefone de recuperação.'],
      ['automacao', 'Organizar nome de exibição, assinatura, foto ' +
        'sem rosto e rótulos Pedidos/Fornecedores/Plataformas/Bloqueios.'],
      ['automacao', 'Registrar o canal aqui com estado ativo e ' +
        'marcar como principal desta loja.'],
    ],
  },
  facebook: {
    rotulo: 'Facebook — conta + Página da loja',
    custo: 'R$ 0',
    observacao: 'Conta separada das suas outras contas e das outras ' +
      'lojas: e-mail só desta loja, sem vincular Página de outra ' +
      'loja. Nome real na conta e nome da loja na Página é o caminho ' +
      'que menos bloqueia; conta com nome inventado pode cair em ' +
      'verificação de identidade.',
    passos: [
      ['automacao', 'Preparar nome da Página, categoria Loja/' +
        'Produto-serviço, bio, foto sem rosto e os 3 primeiros posts.'],
      ['renato', 'Criar a conta com o e-mail desta loja, sua senha ' +
        'e confirmar o código. Não usar CPF/CNPJ agora.'],
      ['renato', 'Ligar verificação em duas etapas (app ' +
        'autenticador de preferência).'],
      ['renato', 'Criar a Página da loja (menu → Páginas → Criar ' +
        'nova Página), colar bio e foto preparadas.'],
      ['renato', 'Logado nessa conta, abrir o link de conexão do ' +
        'Muse e confirmar o vínculo; dizer "conectei" no chat.'],
      ['automacao', 'Aquecimento: post 1 apresentação sem link, ' +
        '1 post/dia no início, link só depois, um produto por vez.'],
    ],
  },
  instagram: {
    rotulo: 'Instagram da loja',
    custo: 'R$ 0',
    observacao: 'Mesmo nome/@ da loja, e-mail só desta loja. Se ' +
      'vincular ao Facebook, vincular só à Página desta loja — ' +
      'nunca a conta/Página de outra loja.',
    passos: [
      ['automacao', 'Preparar @, bio, foto sem rosto e destaques.'],
      ['renato', 'Criar a conta com o e-mail desta loja, senha e código.'],
      ['renato', 'Ligar verificação em duas etapas.'],
      ['automacao', 'Aquecer: seguir nicho, post de apresentação ' +
        'sem link, depois produto um por vez.'],
    ],
  },
  tiktok: {
    rotulo: 'TikTok da loja',
    custo: 'R$ 0',
    observacao: 'Vídeo só com as mãos (vender sem aparecer). ' +
      'E-mail só desta loja, sem vincular conta de outra loja.',
    passos: [
      ['automacao', 'Preparar @, bio, foto e roteiros só-mãos.'],
      ['renato', 'Criar a conta com o e-mail desta loja, senha e código.'],
      ['renato', 'Ligar verificação em duas etapas.'],
      ['automacao', 'Primeiros vídeos sem link de venda; variar ' +
        'texto, nunca repetir o mesmo em massa.'],
    ],
  },
  youtube: {
    rotulo: 'YouTube da loja',
    custo: 'R$ 0',
    observacao: 'Canal criado a partir do e-mail Google desta loja, ' +
      'separado do seu canal pessoal e das outras lojas.',
    passos: [
      ['automacao', 'Preparar nome do canal, descrição e foto.'],
      ['renato', 'Entrar com o e-mail desta loja e criar o canal.'],
      ['automacao', 'Primeiros vídeos curtos reaproveitando o ' +
        'roteiro só-mãos, sem promessa irreal.'],
    ],
  },
  whatsapp: {
    rotulo: 'WhatsApp da loja (opcional — pode ficar só e-mail)',
    custo: 'R$ 0 sem WhatsApp; chip/eSIM ~R$ 30/30 dias se quiser',
    observacao: 'Sem WhatsApp também funciona: atendimento pelo ' +
      'e-mail e pelas redes. Número virtual VoIP não é canal de ' +
      'venda no aplicativo (WhatsApp lista VoIP como não ' +
      'compatível; fixo só no WhatsApp Business) e número reciclado ' +
      'pode trazer conta antiga, PIN de outro ou banimento anterior. ' +
      'Se usar chip virtual/fixo: segundo fator ligado, número ' +
      'dedicado e fixo no seu nome, nunca número alugado temporário ' +
      'para receber código. Caminho seguro continua eSIM/chip ' +
      'pré-pago de operadora. Nada comprar sem sua aprovação com preço.',
    passos: [
      ['automacao', 'Comparar opções com preço e risco: só e-mail ' +
        '(R$ 0), eSIM/chip, fixo virtual dedicado.'],
      ['renato', 'Escolher a opção; se gastar, aprovar o valor antes.'],
      ['renato', 'Ativar WhatsApp Business, perfil e catálogo, ' +
        'ligar verificação em duas etapas (PIN) e guardar o PIN fora do chat.'],
      ['automacao', 'Aquecer sem disparo em massa: só quem pediu ' +
        'ou já é contato, texto variado, inbox do Dinka02 com aprovação.'],
    ],
  },
};

// Escritório virtual (Paperclip/Habblaud): piloto dentro do Dinka02,
// sem instalar nada pago. Papéis com trava de aprovação do Renato.
const ESCRITORIO = {
  piloto: 'Dinka02 (agora) — Paperclip com Docker na máquina dele ' +
    'depois, localhost, telemetria desligada, sem custo de ' +
    'plataforma; Habblaud é só visualização do escritório, não ' +
    'cria conta nem vende.',
  papeis: [
    ['Gerente', 'Organiza a fila de canais/publicações e pede ' +
      'aprovação; não compra, não paga, não publica sozinho.'],
    ['Contenção', 'Prepara nome/bio/foto/textos e o passo a passo ' +
      'de cada canal isolado; deixa só dado real/senha/código dele.'],
    ['Catálogo e divulgação', 'Prepara post por canal com preço ' +
      'igual ao checkout; aprovação antes de sair.'],
    ['Atendimento (inbox)', 'Rascunha resposta; envio só com aprovação.'],
    ['Financeiro', 'Registra comissão/venda conferida; nenhum ' +
      'pagamento sem aprovação.'],
  ],
  travas: [
    'Nenhum agente compra, paga ou publica sem aprovação do Renato.',
    'Nenhuma conta falsa, nenhum CPF/CNPJ de empresa agora, ' +
      'nenhum gasto sem preço aprovado.',
    'Cada loja isolada: e-mail, contas e canais próprios, sem ' +
      'vincular uma loja na outra.',
    'Bloqueou: registrar, estudar o motivo, corrigir a causa, ' +
      'recorrer pelo canal oficial e só então usar o reserva.',
  ],
};

function plano(tipo) { return PLANOS[tipo] || null; }

function criarContencao(deps) {
  const sql = deps.sql;
  const json = (status, corpo) => new Response(JSON.stringify(corpo), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' } });
  const erro = (status, msg) => Object.assign(new Error(msg), { status });
  function exigirAdmin(req, env) {
    if (!env.ADMIN_TOKEN) throw erro(503, 'ADMIN_TOKEN não configurado');
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cab || cab !== env.ADMIN_TOKEN)
      throw erro(401, 'Contenção exige Admin: em desenvolvimento a tela ' +
        'abre sozinha com acesso direto; em produção, token do Admin (letra A).');
  }

  async function tratar(req, env) {
    const caminho = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    if (!caminho.startsWith('/api/contencao')) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      exigirAdmin(req, env);
      const corpo = req.method === 'GET' ? {}
        : await req.json().catch(() => ({}));

      // Inventário isolado por loja + planos + escritório.
      if (caminho === '/api/contencao' && req.method === 'GET') {
        const [lojas, canais] = await Promise.all([
          sql(env, `select id, nome, tipo, url, plataforma, estado,
              observacao, dados from lojas order by id`, []),
          sql(env, `select id, nome, tipo, grupo, loja_id, identificador,
              url, papel, estado, observacao, dados
              from canais order by grupo, loja_id nulls last, id`, []),
        ]);
        return json(200, { ok: true, lojas, canais,
          planos: PLANOS, escritorio: ESCRITORIO, bio_padrao: BIO_PADRAO,
          regras: ESCRITORIO.travas });
      }

      // Preparar canal isolado de uma loja (automação): cria o
      // registro a_criar com checklist; não cria conta em plataforma.
      if (caminho === '/api/contencao/preparar' && req.method === 'POST') {
        const tipo = String(corpo.tipo || '');
        const p = plano(tipo);
        if (!p) throw erro(400, 'Tipo de canal desconhecido: ' + tipo);
        const lojaNome = String(corpo.loja_nome || 'Casa Prática').trim();
        let lojaId = corpo.loja_id ? parseInt(corpo.loja_id, 10) : null;
        if (!lojaId) {
          const achada = await sql(env,
            'select id from lojas where lower(nome) = lower($1)', [lojaNome]);
          if (achada.length) lojaId = achada[0].id;
          else {
            const nova = await sql(env,
              `insert into lojas (nome, tipo, estado, observacao)
               values ($1,'afiliado','em_construcao',$2) returning id`,
              [lojaNome, 'Loja isolada: canais próprios, sem vínculo ' +
                'com outras lojas. Sem CNPJ/CPF por enquanto.']);
            lojaId = nova[0].id;
          }
        }
        const nome = lojaNome + ' — ' + tipo[0].toUpperCase() + tipo.slice(1);
        const existente = await sql(env,
          `select * from canais where tipo = $2 and papel = $3
             and (loja_id = $1 or (loja_id is null
               and lower(nome) like lower($4) || '%'))
           order by loja_id nulls last, id`,
          [lojaId, tipo, corpo.papel || 'principal', lojaNome]);
        const dados = { isolamento: 'canal só desta loja; e-mail ' +
            'próprio; sem vínculo com outras lojas/contas pessoais',
          sem_cnpj_cpf: true, custo: p.custo,
          passos: p.passos.map(([dono, texto]) =>
            ({ dono, texto, feito: dono === 'automacao' })),
          bio: BIO_PADRAO };
        if (existente.length) {
          const atual = existente[0];
          const dadosAtuais = Object.assign({}, atual.dados || {});
          if (!Array.isArray(dadosAtuais.passos))
            dadosAtuais.passos = dados.passos;
          Object.assign(dadosAtuais, { isolamento: dados.isolamento,
            sem_cnpj_cpf: true, custo: p.custo, bio: BIO_PADRAO });
          const upd = await sql(env,
            `update canais set loja_id=$2, dados=$3::jsonb,
               atualizado_em=now() where id=$1 returning *`,
            [atual.id, lojaId, JSON.stringify(dadosAtuais)]);
          return json(200, { ok: true, canal: upd[0], plano: p,
            mensagem: 'Canal já existia; checklist de contenção ' +
              'preparado sem duplicar. Faltam só os seus cliques.' });
        }
        const ins = await sql(env,
          `insert into canais (nome, tipo, grupo, loja_id, papel,
             estado, observacao, dados)
           values ($1,$2,'redes_sociais',$3,$4,'a_criar',$5,$6::jsonb)
           returning *`,
          [nome, tipo, lojaId, corpo.papel || 'principal',
           p.observacao, JSON.stringify(dados)]);
        return json(200, { ok: true, canal: ins[0], plano: p,
          mensagem: 'Preparado pela automação. Faltam só os seus ' +
            'cliques: dados reais, senha e código.' });
      }

      // Marcar passo feito / mudar estado do canal.
      const m = caminho.match(/^\/api\/contencao\/canal\/(\d+)$/);
      if (m && req.method === 'POST') {
        const id = parseInt(m[1], 10);
        const rows = await sql(env, 'select * from canais where id=$1', [id]);
        if (!rows.length) throw erro(404, 'Canal não encontrado: ' + id);
        const dados = Object.assign({}, rows[0].dados || {});
        if (Array.isArray(dados.passos) &&
            Number.isInteger(corpo.passo)) {
          if (dados.passos[corpo.passo])
            dados.passos[corpo.passo].feito = corpo.feito !== false;
        }
        const estados = ['a_criar', 'aquecendo', 'vinculado', 'ativo',
          'limitado', 'bloqueado', 'em_recurso', 'aposentado'];
        const estado = estados.includes(corpo.estado)
          ? corpo.estado : rows[0].estado;
        const upd = await sql(env,
          `update canais set estado=$2, identificador=$3, url=$4,
             dados=$5::jsonb, atualizado_em=now()
           where id=$1 returning *`,
          [id, estado,
           corpo.identificador !== undefined
             ? String(corpo.identificador) : rows[0].identificador,
           corpo.url !== undefined ? String(corpo.url) : rows[0].url,
           JSON.stringify(dados)]);
        return json(200, { ok: true, canal: upd[0] });
      }
      throw erro(404, 'Rota de contenção desconhecida: ' + caminho);
    } catch (e) {
      return json(e.status || 500, { erro: e.message });
    }
  }
  return { tratar };
}

if (typeof module !== 'undefined' && module.exports)
  module.exports = { criarContencao, PLANOS, ESCRITORIO, BIO_PADRAO, plano };
