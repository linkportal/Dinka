// Dinka02 — assistente de credenciais dos marketplaces (v0.8.0).
//
// Passo a passo por canal (Mercado Livre, Nuvemshop, Bling OAuth,
// Wix, Shopee somente leitura): a tela mostra UM campo por vez, com
// onde pegar cada dado e olhinho para conferir o que foi colado.
// Cada campo salvo fica CIFRADO (AES-256-GCM) na tabela configurar
// do Neon do Dinka02, numa chave interna do assistente — o valor
// nunca volta para a tela, nunca vai para log/chat. Quando todos os
// campos obrigatórios estão salvos, o sistema monta a credencial e
// envia para a motos03 (binding API_MOTOS03 + secret
// MOTOS_ADMIN_TOKEN), que grava cifrada em channel_sites no Neon do
// Motos; aí a cópia temporária daqui é apagada. Testar conexão e o
// estado real vêm da motos03 (/api/canais/estado e
// /api/invoke/channel-sync) — nada é fingido: sem binding/token, a
// resposta diz exatamente o que falta e o campo continua guardado.
//
// Rotas (todas Admin; em desenvolvimento o acesso direto vale, em
// produção senha/token — padrão Renato):
//   GET  /api/dinka02/marketplaces/estado
//   POST /api/dinka02/marketplaces/campo   { canal, channel_site_id?, campo, valor }
//   POST /api/dinka02/marketplaces/testar  { canal, channel_site_id? }
//   POST /api/dinka02/marketplaces/limpar  { canal, channel_site_id? }
'use strict';

const URL_MOTOS03 = 'https://motos03.linkportal.workers.dev';

// Catálogo do assistente: ordem dos passos, onde pegar cada dado em
// português simples e o que é obrigatório. `secreto` = campo de
// senha com olhinho; id também vai como senha na tela para o padrão
// ser um só (olhinho mostra o que acabou de colar).
const ASSISTENTE = {
  mercadolivre: {
    nome: 'Mercado Livre', somente_leitura: false,
    aviso: 'O access token do Mercado Livre dura poucas horas. Se o teste de conexão um dia der 401, gere um token novo e salve de novo aqui — o resto fica guardado.',
    campos: [
      { chave: 'seller_id', rotulo: 'Seller ID (número do vendedor)', secreto: false, obrigatorio: true,
        onde: ['Entre na sua conta vendedora do Mercado Livre.',
          'O Seller ID é o número da sua conta: aparece no Mercado Livre Developers, na sua aplicação, e também no endereço do seu perfil de vendedor.',
          'Cole só o número, sem letras.'] },
      { chave: 'access_token', rotulo: 'Access Token do Mercado Livre', secreto: true, obrigatorio: true,
        onde: ['Abra o Mercado Livre Developers (developers.mercadolivre.com.br) e entre com a conta vendedora.',
          'Em "Minhas aplicações", abra a sua aplicação (ou crie uma, se ainda não tiver).',
          'Faça o fluxo de autorização OAuth da conta vendedora e copie o access_token gerado.',
          'Cole o token inteiro aqui. Ele nunca aparece de novo na tela.'] },
    ],
  },
  nuvemshop: {
    nome: 'Nuvemshop', somente_leitura: false,
    aviso: 'O token vale para a loja que autorizou o aplicativo. Se trocar de loja, salve o ID e o token da loja nova.',
    campos: [
      { chave: 'store_id', rotulo: 'ID da loja Nuvemshop', secreto: false, obrigatorio: true,
        onde: ['Entre no painel da sua loja Nuvemshop.',
          'O ID da loja é o número que identifica a loja no aplicativo autorizado (painel de parceiros/aplicativo).',
          'Cole só o número da loja.'] },
      { chave: 'access_token', rotulo: 'Access Token da Nuvemshop', secreto: true, obrigatorio: true,
        onde: ['No painel de parceiros da Nuvemshop (ou no aplicativo que você autorizou na loja), abra o aplicativo.',
          'Autorize o aplicativo na sua loja e copie o access_token gerado para essa loja.',
          'Cole o token inteiro aqui. Ele nunca aparece de novo na tela.'] },
    ],
  },
  bling: {
    nome: 'Bling (OAuth)', somente_leitura: false,
    aviso: 'São três passos: Client ID, Client Secret e o código de autorização. Depois de salvar o Client ID, esta tela mostra o link de autorização do Bling para você abrir, autorizar e copiar o código.',
    campos: [
      { chave: 'client_id', rotulo: 'Client ID do aplicativo Bling', secreto: false, obrigatorio: true,
        onde: ['Entre no Bling e abra Preferências → API (ou a Central de Extensões/Área do desenvolvedor).',
          'Crie/abre o seu aplicativo de API.',
          'Copie o Client ID do aplicativo e cole aqui.'] },
      { chave: 'client_secret', rotulo: 'Client Secret do aplicativo Bling', secreto: true, obrigatorio: true,
        onde: ['Na mesma tela do aplicativo no Bling, copie o Client Secret.',
          'Cole aqui. Ele nunca aparece de novo na tela.'] },
      { chave: 'codigo', rotulo: 'Código de autorização do Bling', secreto: true, obrigatorio: false,
        onde: ['Depois de salvar o Client ID, use o link "Autorizar no Bling" que aparece nesta tela.',
          'Entre no Bling, autorize o aplicativo e copie o código (code) que volta no endereço.',
          'Cole o código aqui e salve: o sistema troca o código pelos tokens e guarda tudo cifrado. O código vale uma vez só.',
          'Se você já tem um refresh_token, pode pular este campo e preencher o próximo.'] },
      { chave: 'refresh_token', rotulo: 'Refresh Token do Bling (só se já tiver um)', secreto: true, obrigatorio: false,
        onde: ['Só preencha se você já obteve um refresh_token do Bling antes.',
          'Se vai autorizar pelo link, pule este campo.'] },
    ],
  },
  wix: {
    nome: 'Wix', somente_leitura: false,
    aviso: 'A chave tem de ser da MESMA conta dona do site, com permissão de Produtos/Stores. Chave de outra conta não enxerga o site.',
    campos: [
      { chave: 'site_id', rotulo: 'ID do site Wix', secreto: false, obrigatorio: true,
        onde: ['Abra o painel do site no Wix.',
          'O ID do site é o trecho logo depois de manage.wix.com/dashboard/ no endereço do painel.',
          'Não é o ID da conta: é o do site. Cole só esse trecho.'] },
      { chave: 'api_key', rotulo: 'Chave de API do Wix', secreto: true, obrigatorio: true,
        onde: ['Abra dev.wix.com e entre com a MESMA conta dona do site.',
          'Vá em API Keys e crie uma chave com permissão de Produtos/Stores.',
          'Copie a chave e cole aqui. Ela nunca aparece de novo na tela.'] },
    ],
  },
  shopee: {
    nome: 'Shopee (somente leitura)', somente_leitura: true,
    aviso: 'Shopee aqui é só leitura (consultar), nunca publicar/enviar. Precisa de aplicativo aprovado na Shopee Open Platform; sem aprovação, estes dados não existem ainda.',
    campos: [
      { chave: 'partner_id', rotulo: 'Partner ID da Shopee', secreto: false, obrigatorio: true,
        onde: ['Entre na Shopee Open Platform (open.shopee.com) com a conta do aplicativo aprovado.',
          'Abra o aplicativo e copie o Partner ID.'] },
      { chave: 'partner_key', rotulo: 'Partner Key da Shopee', secreto: true, obrigatorio: true,
        onde: ['Na mesma tela do aplicativo aprovado, copie a Partner Key.',
          'Cole aqui. Ela nunca aparece de novo na tela.'] },
      { chave: 'shop_id', rotulo: 'Shop ID (número da loja Shopee)', secreto: false, obrigatorio: true,
        onde: ['É o número da sua loja Shopee autorizada no aplicativo.',
          'Aparece na autorização da loja na Open Platform. Cole só o número.'] },
      { chave: 'access_token', rotulo: 'Access Token da Shopee', secreto: true, obrigatorio: true,
        onde: ['Depois de autorizar a loja no aplicativo aprovado, copie o access_token gerado.',
          'Cole o token inteiro aqui. Ele nunca aparece de novo na tela.'] },
    ],
  },
};
const CANAIS_ASSISTENTE = Object.keys(ASSISTENTE);

// Campos que ainda faltam para completar o canal. Bling: código OU
// refresh_token (um dos dois) além de client_id + client_secret.
function camposFaltando(canal, salvos) {
  const def = ASSISTENTE[canal];
  if (!def) return [];
  const tem = (c) => (salvos || []).includes(c);
  const falta = def.campos
    .filter((c) => c.obrigatorio && !tem(c.chave))
    .map((c) => c.chave);
  if (canal === 'bling' && !tem('codigo') && !tem('refresh_token'))
    falta.push('codigo');
  return falta;
}
function completo(canal, salvos) {
  return camposFaltando(canal, salvos).length === 0;
}

// Monta o corpo que a motos03 espera em /api/canais/credencial.
function montarCredencial(canal, valores) {
  const v = valores || {};
  if (canal === 'mercadolivre')
    return { credencial: v.access_token, site_id: v.seller_id };
  if (canal === 'nuvemshop')
    return { credencial: v.access_token, site_id: v.store_id };
  if (canal === 'wix')
    return { credencial: v.api_key, site_id: v.site_id };
  if (canal === 'shopee')
    return { site_id: v.shop_id, credencial: {
      partner_id: v.partner_id, partner_key: v.partner_key,
      shop_id: v.shop_id, access_token: v.access_token } };
  if (canal === 'bling') {
    const credencial = { client_id: v.client_id,
      client_secret: v.client_secret };
    if (v.codigo) credencial.codigo = v.codigo;
    if (v.refresh_token) credencial.refresh_token = v.refresh_token;
    return { credencial, site_id: v.client_id };
  }
  return null;
}

// ---- cifra dos campos temporários (AES-256-GCM, enc:v1) ----
function material(env) {
  if (!env || !env.ADMIN_TOKEN || !env.DATABASE_URL) return null;
  return env.ADMIN_TOKEN + '::' + env.DATABASE_URL +
    '::dinka02-marketplaces-v1';
}
async function chaveCrypto(env) {
  const m = material(env);
  if (!m) return null;
  const hash = await crypto.subtle.digest('SHA-256',
    new TextEncoder().encode(m));
  return crypto.subtle.importKey('raw', hash, 'AES-GCM', false,
    ['encrypt', 'decrypt']);
}
const paraB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function cifrar(env, claro) {
  const k = await chaveCrypto(env);
  if (!k) throw Object.assign(new Error(
    'Servidor sem ADMIN_TOKEN/DATABASE_URL: não dá para guardar o ' +
    'campo cifrado. Nada foi salvo em claro.'), { status: 503 });
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cifrado = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv }, k, new TextEncoder().encode(claro));
  return 'enc:v1:' + paraB64(iv) + ':' + paraB64(cifrado);
}
async function decifrar(env, guardado) {
  if (!guardado || !String(guardado).startsWith('enc:v1:')) return null;
  const k = await chaveCrypto(env);
  if (!k) return null;
  const partes = String(guardado).split(':');
  try {
    const claro = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: deB64(partes[2]) }, k, deB64(partes[3]));
    return new TextDecoder().decode(claro);
  } catch { return null; }
}

// Resumo honesto das credenciais (1.4.0): quantos canais estão
// conectados DE VERDADE (estado_real vindo da motos03), quantos têm
// credencial mas não testaram, quantos faltam campo — e o PRÓXIMO
// PASSO único, para o Renato não caçar onde parou. Nada aqui marca
// conectado sem o estado real dizer conectado.
function progressoCanal(canal, salvos) {
  const def = ASSISTENTE[canal];
  if (!def) return { salvos: 0, obrigatorios: 0 };
  const obrigatorios = def.campos.filter((c) => c.obrigatorio);
  const tem = (c) => (salvos || []).includes(c);
  let feitos = obrigatorios.filter((c) => tem(c.chave)).length;
  let total = obrigatorios.length;
  if (canal === 'bling') { // código OU refresh_token conta um passo
    total += 1;
    if (tem('codigo') || tem('refresh_token')) feitos += 1;
  }
  return { salvos: feitos, obrigatorios: total };
}
function resumirCanais(canais) {
  const lista = Array.isArray(canais) ? canais : [];
  const resumo = { total: lista.length, conectados: 0,
    prontos_para_testar: 0, com_erro: 0, sem_credencial: 0,
    indisponiveis: 0 };
  for (const c of lista) {
    if (c.estado_real === 'conectado') resumo.conectados++;
    else if (c.estado_real === 'pronto_para_testar' ||
        c.tem_credencial) resumo.prontos_para_testar++;
    else if (c.estado_real === 'erro') resumo.com_erro++;
    else if (c.estado_real === 'indisponivel') resumo.indisponiveis++;
    else resumo.sem_credencial++;
  }
  // Próximo passo: primeiro canal não conectado, na ordem do
  // assistente — campo faltando, ou testar, ou o que falta exato.
  let proximo = null;
  for (const c of lista) {
    if (c.estado_real === 'conectado') continue;
    const faltando = (c.assistente && c.assistente.faltando) || [];
    if (faltando.length) {
      const campo = (c.campos || []).find((x) => x.chave === faltando[0]);
      proximo = { canal: c.canal, nome: c.nome, acao: 'preencher_campo',
        campo: faltando[0],
        texto: 'Preencher "' + (campo ? campo.rotulo : faltando[0]) +
          '" do ' + c.nome + ' no assistente abaixo (um campo por vez).' };
    } else if (c.tem_credencial ||
        c.estado_real === 'pronto_para_testar') {
      proximo = { canal: c.canal, nome: c.nome, acao: 'testar',
        texto: 'Usar "Testar conexão" no ' + c.nome +
          ': a credencial já está guardada, falta o teste dizer conectado.' };
    } else {
      proximo = { canal: c.canal, nome: c.nome, acao: 'resolver_falta',
        texto: (c.falta && c.falta[0]) ||
          ('Começar o assistente do ' + c.nome + '.') };
    }
    break;
  }
  resumo.proximo_passo = proximo;
  resumo.texto = resumo.conectados + ' de ' + resumo.total +
    ' canais conectados' +
    (resumo.prontos_para_testar
      ? ', ' + resumo.prontos_para_testar + ' com credencial aguardando teste'
      : '') +
    (resumo.sem_credencial
      ? ', ' + resumo.sem_credencial + ' sem credencial' : '') + '.';
  return resumo;
}

function criarMarketplaces(deps) {
  const sql = deps && (deps.sql || deps.sqlNeon);
  if (!sql) throw new Error('criarMarketplaces precisa de { sql }');
  const fetchImpl = (deps && deps.fetchImpl) || null;

  function json(status, corpo) {
    return new Response(JSON.stringify(corpo), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' },
    });
  }
  const erro = (status, msg) => Object.assign(new Error(msg), { status });
  function exigirAdmin(req, env) {
    if (!env.ADMIN_TOKEN) throw erro(503,
      'ADMIN_TOKEN não configurado no servidor; assistente desligado');
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!cab || cab !== env.ADMIN_TOKEN)
      throw erro(401, 'Token Admin ausente ou inválido');
  }

  const chaveStaging = (canal, channelSiteId) =>
    'MARKETPLACE_ASSISTENTE_' + canal + '_' +
    (channelSiteId ? String(channelSiteId) : 'principal');

  async function lerStaging(env, canal, channelSiteId) {
    const rows = await sql(env,
      'select valor from configurar where chave = $1',
      [chaveStaging(canal, channelSiteId)]);
    if (!rows.length || !rows[0].valor) return { campos: {} };
    try {
      const dados = JSON.parse(rows[0].valor);
      return { campos: (dados && dados.campos) || {},
        atualizado_em: dados && dados.atualizado_em };
    } catch { return { campos: {} }; }
  }
  async function gravarStaging(env, canal, channelSiteId, campos) {
    const valor = JSON.stringify({ campos,
      atualizado_em: new Date().toISOString() });
    await sql(env,
      `insert into configurar (chave, valor, atualizado_em)
       values ($1, $2, now())
       on conflict (chave) do update set valor = excluded.valor,
         atualizado_em = now()`,
      [chaveStaging(canal, channelSiteId), valor]);
  }
  async function apagarStaging(env, canal, channelSiteId) {
    await sql(env, 'delete from configurar where chave = $1',
      [chaveStaging(canal, channelSiteId)]);
  }

  // Fala com a motos03 pelo binding (cloud) ou fetch (local).
  // Sem token do Motos, devolve a falta exata — nunca finge sucesso.
  async function chamarMotos(env, metodo, rota, corpo) {
    if (!env.MOTOS_ADMIN_TOKEN) {
      return { ok: false, status: 503, falta: [
        'Secret MOTOS_ADMIN_TOKEN no Worker dinka02 (token Admin da ' +
        'motos03, letra A da configurar do Motos03). Republicar ' +
        'com ferramentas/publicar.cjs grava esse secret por dentro, ' +
        'sem você colar nada.'] };
    }
    const init = { method: metodo,
      headers: { 'Content-Type': 'application/json',
        'X-Admin-Token': env.MOTOS_ADMIN_TOKEN },
      body: corpo === undefined ? undefined : JSON.stringify(corpo) };
    let r;
    try {
      if (env.API_MOTOS03 && typeof env.API_MOTOS03.fetch === 'function')
        r = await env.API_MOTOS03.fetch(URL_MOTOS03 + rota, init);
      else if (fetchImpl) r = await fetchImpl(URL_MOTOS03 + rota, init);
      else r = await fetch(URL_MOTOS03 + rota, init);
    } catch (e) {
      return { ok: false, status: 502,
        erro: 'Falha falando com a motos03: ' + e.message };
    }
    const dados = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, dados };
  }

  // Estado real por canal: registros da motos03 (channel_sites)
  // + campos do assistente já salvos aqui (só os nomes, nunca valor).
  async function estado(env) {
    const remoto = await chamarMotos(env, 'GET', '/api/canais/estado');
    const registros = remoto.ok && remoto.dados &&
      Array.isArray(remoto.dados.canais) ? remoto.dados.canais : [];
    const canais = [];
    for (const canal of CANAIS_ASSISTENTE) {
      const def = ASSISTENTE[canal];
      const regs = registros.filter((r) => r.canal === canal);
      const lista = regs.length ? regs : [{ channel_site_id: null,
        canal, nome: def.nome, tem_credencial: false,
        estado: remoto.ok ? 'sem_registro' : 'indisponivel',
        falta: remoto.ok
          ? ['Criar o canal ' + def.nome + ' em channel_sites do Motos03']
          : (remoto.falta || [remoto.erro || 'motos03 indisponível']),
        ultimo_teste: null, somente_leitura: def.somente_leitura }];
      for (const reg of lista) {
        const staging = await lerStaging(env, canal,
          reg.channel_site_id);
        const salvos = Object.keys(staging.campos);
        let linkAutorizacao = reg.link_autorizacao || null;
        if (canal === 'bling' && !linkAutorizacao &&
            staging.campos.client_id) {
          const clientId = await decifrar(env,
            staging.campos.client_id);
          if (clientId) linkAutorizacao =
            'https://www.bling.com.br/Api/v3/oauth/authorize' +
            '?response_type=code&client_id=' +
            encodeURIComponent(clientId);
        }
        canais.push({
          canal, nome: def.nome, aviso: def.aviso,
          somente_leitura: def.somente_leitura,
          campos: def.campos,
          channel_site_id: reg.channel_site_id,
          registro_nome: reg.nome || def.nome,
          is_primary: Boolean(reg.is_primary),
          site_id: reg.site_id || null,
          tem_credencial: Boolean(reg.tem_credencial),
          estado_real: reg.estado || 'sem_credencial',
          falta: reg.falta || [],
          ultimo_teste: reg.ultimo_teste || null,
          link_autorizacao: linkAutorizacao,
          assistente: { campos_salvos: salvos,
            faltando: camposFaltando(canal, salvos),
            completo: completo(canal, salvos),
            progresso: progressoCanal(canal, salvos) },
        });
      }
    }
    return { ok: true, canais, resumo: resumirCanais(canais),
      motos_disponivel: remoto.ok,
      ...(remoto.ok ? {} : { falta_motos: remoto.falta ||
        [remoto.erro || 'motos03 indisponível'] }),
      aviso: 'Valor de credencial nunca aparece aqui: só estado, ' +
        'o que falta e quais campos já foram salvos.' };
  }

  async function salvarCampo(env, corpo) {
    const canal = String(corpo.canal || '').trim().toLowerCase();
    const def = ASSISTENTE[canal];
    if (!def) throw erro(400, 'Canal inválido. Use: ' +
      CANAIS_ASSISTENTE.join(', '));
    const campoDef = def.campos.find((c) => c.chave === corpo.campo);
    if (!campoDef) throw erro(400, 'Campo inválido para ' + def.nome +
      ': ' + String(corpo.campo || '(vazio)'));
    const valor = String(corpo.valor == null ? '' : corpo.valor).trim();
    if (!valor) throw erro(400, 'Cole o valor de "' + campoDef.rotulo +
      '" antes de salvar (um campo por vez).');
    const channelSiteId = corpo.channel_site_id
      ? parseInt(corpo.channel_site_id, 10) : null;

    const staging = await lerStaging(env, canal, channelSiteId);
    staging.campos[campoDef.chave] = await cifrar(env, valor);
    await gravarStaging(env, canal, channelSiteId, staging.campos);
    const salvos = Object.keys(staging.campos);
    const faltando = camposFaltando(canal, salvos);
    const base = { ok: true, canal, campo_salvo: campoDef.chave,
      campos_salvos: salvos, faltando, completo: !faltando.length };

    if (faltando.length) {
      const proximo = def.campos.find((c) => c.chave === faltando[0]);
      return Object.assign(base, { enviado: false,
        mensagem: '"' + campoDef.rotulo + '" salvo cifrado. ' +
          'Próximo passo: ' + (proximo ? proximo.rotulo : faltando[0]) + '.' });
    }

    // Completo: monta e envia para a motos03 guardar cifrado em
    // channel_sites. Sem channel_site_id não há onde gravar lá.
    if (!channelSiteId) {
      return Object.assign(base, { enviado: false, falta: [
        'Registro do canal ' + def.nome + ' em channel_sites do ' +
        'Motos03 (channel_site_id). Os campos ficam guardados ' +
        'cifrados aqui até o registro existir.'] ,
        mensagem: 'Todos os campos salvos cifrados, mas falta o ' +
          'registro do canal no Motos03 para enviar.' });
    }
    const valores = {};
    for (const chave of salvos) {
      valores[chave] = await decifrar(env, staging.campos[chave]);
      if (valores[chave] == null) throw erro(500,
        'Campo guardado "' + chave + '" não abriu (ADMIN_TOKEN ou ' +
        'DATABASE_URL do servidor mudou): salve esse campo de novo.');
    }
    const montado = montarCredencial(canal, valores);
    const envio = await chamarMotos(env, 'POST',
      '/api/canais/credencial', Object.assign(
        { channel_site_id: channelSiteId }, montado));
    if (!envio.ok) {
      return Object.assign(base, { enviado: false,
        falta: envio.falta || [(envio.dados &&
          (envio.dados.erro || envio.dados.mensagem)) ||
          envio.erro || ('motos03 HTTP ' + envio.status)],
        mensagem: 'Campos salvos cifrados aqui, mas o envio para a ' +
          'motos03 não completou. Nada foi perdido: corrija a ' +
          'falta e salve o último campo de novo para reenviar.' });
    }
    await apagarStaging(env, canal, channelSiteId);
    return Object.assign(base, { enviado: true,
      campos_salvos: [], faltando: [],
      estado_real: envio.dados.estado || 'pronto_para_testar',
      falta: envio.dados.falta || [],
      link_autorizacao: envio.dados.link_autorizacao || null,
      mensagem: (envio.dados.mensagem ||
        'Credencial salva criptografada no canal ' + def.nome + '.') +
        ' Agora use "Testar conexão".' });
  }

  async function testar(env, corpo) {
    const canal = String(corpo.canal || '').trim().toLowerCase();
    if (!ASSISTENTE[canal]) throw erro(400, 'Canal inválido. Use: ' +
      CANAIS_ASSISTENTE.join(', '));
    const channelSiteId = corpo.channel_site_id
      ? parseInt(corpo.channel_site_id, 10) : null;
    const r = await chamarMotos(env, 'POST', '/api/invoke/channel-sync',
      { acao: 'testar-conexao', canal,
        ...(channelSiteId ? { channel_site_id: channelSiteId } : {}) });
    if (r.falta) return { ok: false, canal, estado_real: 'indisponivel',
      falta: r.falta,
      mensagem: 'Não deu para testar: ' + r.falta.join(' ') };
    const d = r.dados || {};
    // Espelha o estado real no canal local do Dinka02 (se existir).
    await sql(env,
      `update canais set dados = coalesce(dados, '{}'::jsonb) || $2::jsonb,
         estado = case when $3 then 'vinculado' else estado end,
         atualizado_em = now()
       where grupo = 'marketplaces' and adaptador = $1`,
      [canal, JSON.stringify({ estado_real: d.estado || null,
        falta: d.falta || [],
        ultimo_teste: { ok: Boolean(d.ok),
          em: new Date().toISOString(), erro: d.erro || null } }),
       Boolean(d.ok)]).catch(() => []);
    return { ok: Boolean(d.ok), canal,
      channel_site_id: d.channel_site_id || channelSiteId,
      estado_real: d.estado || (d.ok ? 'conectado' : 'erro'),
      detalhe: d.detalhe || null, falta: d.falta || [],
      erro: d.erro || null,
      mensagem: d.mensagem || (d.ok
        ? 'Conexão com ' + ASSISTENTE[canal].nome + ' OK.'
        : 'Teste falhou: ' + (d.erro || 'erro desconhecido')) };
  }

  async function tratar(req, env) {
    const caminho = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    if (!caminho.startsWith('/api/dinka02/marketplaces')) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      exigirAdmin(req, env);
      if (caminho === '/api/dinka02/marketplaces/estado' &&
          req.method === 'GET')
        return json(200, await estado(env));
      const corpo = req.method === 'GET' ? {}
        : await req.json().catch(() => ({}));
      if (caminho === '/api/dinka02/marketplaces/campo' &&
          req.method === 'POST')
        return json(200, await salvarCampo(env, corpo));
      if (caminho === '/api/dinka02/marketplaces/testar' &&
          req.method === 'POST')
        return json(200, await testar(env, corpo));
      if (caminho === '/api/dinka02/marketplaces/limpar' &&
          req.method === 'POST') {
        const canal = String(corpo.canal || '').trim().toLowerCase();
        if (!ASSISTENTE[canal]) throw erro(400, 'Canal inválido');
        await apagarStaging(env, canal, corpo.channel_site_id
          ? parseInt(corpo.channel_site_id, 10) : null);
        return json(200, { ok: true, canal,
          mensagem: 'Campos temporários do assistente apagados. ' +
            'Credencial já enviada ao canal não foi mexida.' });
      }
      return json(404, { erro: 'Rota de marketplaces não encontrada: ' +
        caminho });
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }

  return { tratar, estado, salvarCampo, testar };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { criarMarketplaces, ASSISTENTE,
    CANAIS_ASSISTENTE, camposFaltando, completo, montarCredencial,
    progressoCanal, resumirCanais };
}
