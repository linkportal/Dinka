// Dinka02 — inventário das 13 lojas do Renato (declarado 29/12/2026).
//
// As 13 moram na tabela `lojas` marcadas em dados.inventario13
// {numero, chave, grupo, papel, declarado_em}; rodar o registro de
// novo atualiza as mesmas linhas (busca por chave e depois por nome),
// nunca duplica e nunca apaga registro existente.
//
// Motos03, Logzz02 e InvistaTop01 NÃO contam nas 13: são os sistemas/
// plataformas relacionados (Motos03 guarda as 7 primeiras juntas,
// Logzz02 é a plataforma/fornecedor interna da Casa Prática e
// InvistaTop01 é o sistema ligado ao site Wix invista.top). Eles
// continuam como lojas controladas, só ganham dados.relacao_inventario.
//
// Casa Prática: site próprio casapratica01 (landing/promoção). Na
// vitrine pública não aparece o nome da plataforma fornecedora;
// aqui dentro a origem Logzz02 fica registrada (observação/dados).
// O canal Facebook em em_recurso (checkpoint 29/12) não é tocado.
'use strict';

const SITE_CASA_PRATICA = 'https://casapratica01.linkportal.workers.dev/';
const DECLARADO_EM = '2026-12-29';

const INVENTARIO13 = [
  // 1–7: departamentos ainda juntos no Motos03 (sem loja separada).
  { numero: 1, chave: 'motos03-moto-eletrica', grupo: 'Motos03',
    nome: 'Moto elétrica', tipo: 'departamento',
    url: 'https://e-motos.net.br', plataforma: 'motos03',
    estado: 'ativa',
    papel: 'departamento ainda junto no Motos03',
    observacao: 'Departamento do Motos03 (e-motos.net.br), ainda sem ' +
      'loja separada. Gestão pela Gestão das Lojas (Motos03).' },
  { numero: 2, chave: 'motos03-bike', grupo: 'Motos03',
    nome: 'Bike elétrica e convencional', tipo: 'departamento',
    url: 'https://e-motos.net.br', plataforma: 'motos03',
    estado: 'ativa',
    papel: 'departamento ainda junto no Motos03',
    observacao: 'Departamento do Motos03 (e-motos.net.br), ainda sem ' +
      'loja separada. Gestão pela Gestão das Lojas (Motos03).' },
  { numero: 3, chave: 'motos03-calcados', grupo: 'Motos03',
    nome: 'Calçados', tipo: 'departamento',
    url: 'https://e-motos.net.br', plataforma: 'motos03',
    estado: 'ativa',
    papel: 'departamento ainda junto no Motos03',
    observacao: 'Departamento do Motos03 (e-motos.net.br), ainda sem ' +
      'loja separada. Gestão pela Gestão das Lojas (Motos03).' },
  { numero: 4, chave: 'motos03-joias', grupo: 'Motos03',
    nome: 'Joias', tipo: 'departamento',
    url: 'https://e-motos.net.br', plataforma: 'motos03',
    estado: 'ativa',
    papel: 'departamento ainda junto no Motos03',
    observacao: 'Departamento do Motos03 (e-motos.net.br), ainda sem ' +
      'loja separada. Gestão pela Gestão das Lojas (Motos03).' },
  { numero: 5, chave: 'motos03-intimos', grupo: 'Motos03',
    nome: 'Íntimos', tipo: 'departamento',
    url: 'https://e-motos.net.br', plataforma: 'motos03',
    estado: 'ativa',
    papel: 'departamento ainda junto no Motos03',
    observacao: 'Departamento do Motos03 (e-motos.net.br), ainda sem ' +
      'loja separada. Gestão pela Gestão das Lojas (Motos03).' },
  { numero: 6, chave: 'motos03-imoveis', grupo: 'Motos03',
    nome: 'Imóveis (Investir em imóveis)', tipo: 'departamento',
    url: 'https://e-motos.net.br', plataforma: 'motos03',
    estado: 'ativa',
    papel: 'departamento ainda junto no Motos03',
    observacao: 'Departamento de imóveis do Motos03 (Investir em ' +
      'imóveis), ainda sem loja separada. Relacionado ao sistema ' +
      'InvistaTop01 e ao site Wix invista.top (loja 8 do inventário).' },
  { numero: 7, chave: 'motos03-empilhadeiras', grupo: 'Motos03',
    nome: 'Empilhadeiras (Logística e armazém)', tipo: 'departamento',
    url: 'https://e-motos.net.br', plataforma: 'motos03',
    estado: 'ativa',
    papel: 'departamento ainda junto no Motos03',
    observacao: 'Departamento do Motos03 (Logística e armazém), ainda ' +
      'sem loja separada. Gestão pela Gestão das Lojas (Motos03).' },
  // 8–11: os 4 sites na plataforma Wix.
  { numero: 8, chave: 'wix-invista-top', grupo: 'Wix',
    nome: 'invista.top (Wix)', tipo: 'vitrine',
    url: 'https://invista.top', plataforma: 'wix',
    estado: 'ativa',
    papel: 'site Wix de imóveis',
    observacao: 'Site Wix invista.top, ligado ao sistema InvistaTop01 ' +
      '(imóveis exemplos no Neon; Admin próprio).' },
  { numero: 9, chave: 'wix-olxshop', grupo: 'Wix',
    nome: 'olxshop.net.br (Wix)', tipo: 'loja_propria',
    url: 'https://olxshop.net.br', plataforma: 'wix',
    estado: 'em_construcao',
    papel: 'site Wix',
    observacao: 'Site Wix olxshop.net.br declarado pelo Renato em ' +
      '29/12/2026; endereço ainda não respondeu na conferência ' +
      'desse dia (a_cadastrar nos Canais).' },
  { numero: 10, chave: 'wix-3-vazia', grupo: 'Wix',
    nome: 'Wix 3 (vazia)', tipo: 'loja_propria',
    url: '', plataforma: 'wix',
    estado: 'em_construcao',
    papel: 'site Wix vazio, sem nada feito',
    observacao: 'Terceiro site Wix, vazio: ainda sem nada feito e sem ' +
      'nome/endereço declarados. Não inventar nome.' },
  { numero: 11, chave: 'wix-4-vazia', grupo: 'Wix',
    nome: 'Wix 4 (vazia)', tipo: 'loja_propria',
    url: '', plataforma: 'wix',
    estado: 'em_construcao',
    papel: 'site Wix vazio, sem nada feito',
    observacao: 'Quarto site Wix, vazio: ainda sem nada feito e sem ' +
      'nome/endereço declarados. Não inventar nome.' },
  // 12: Kaiross01 (já existia como loja controlada; só relaciona).
  { numero: 12, chave: 'kaiross01', grupo: 'Kaiross01',
    nome: 'Kaiross01', tipo: 'loja_propria',
    url: 'https://kaiross01.linkportal.workers.dev',
    plataforma: 'cloudflare',
    estado: 'em_construcao',
    papel: 'ainda sem nada: talvez só fornecedor ou só API para ' +
      'buscar produtos para vender',
    observacao: 'Ainda sem nada (declarado 29/12/2026): papel provável ' +
      'de fornecedor ou de API para buscar produtos para vender nas ' +
      'outras lojas. Continua controlada na Gestão das Lojas.' },
  // 13: Casa Prática (já existia, id 5; ganha o site próprio).
  { numero: 13, chave: 'casa-pratica', grupo: 'Casa Prática',
    nome: 'Casa Prática', tipo: 'afiliado',
    url: SITE_CASA_PRATICA, plataforma: 'cloudflare',
    estado: 'em_construcao',
    papel: 'loja que vende produtos da plataforma Logzz02, com site ' +
      'próprio casapratica01 (landing/promoção)',
    observacao: 'Vende produtos da plataforma Logzz02 (origem ' +
      'registrada só internamente; na vitrine pública não aparece o ' +
      'nome da plataforma). Site próprio casapratica01 ' +
      '(landing/promoção); divulgação no Facebook começando — canal ' +
      'em recurso desde o checkpoint de 29/12/2026. Loja isolada: ' +
      'canais próprios, sem vínculo com outras lojas, sem CNPJ/CPF ' +
      'por enquanto.' },
];

// Sistemas relacionados que já existiam e não contam nas 13.
const RELACIONADOS = [
  { nome: 'Motos03', url: 'https://e-motos.net.br',
    plataforma: 'github-pages', estado: 'ativa',
    relacao: 'sistema que guarda juntas as lojas 1–7 do inventário',
    observacao: 'Sistema/loja que guarda juntos os 7 departamentos ' +
      'do inventário (Moto elétrica, Bike, Calçados, Joias, ' +
      'Íntimos, Imóveis, Empilhadeiras). Código linkportal/Motos03; ' +
      'gestão absorvida aqui (Gestão das Lojas).' },
  { nome: 'Logzz02', url: 'https://logzz02.linkportal.workers.dev/',
    plataforma: 'logzz', estado: 'ativa',
    relacao: 'plataforma/fornecedor interna da Casa Prática (loja 13)',
    observacao: 'Plataforma/fornecedor interna: é de onde vêm os ' +
      'produtos que a Casa Prática vende (Aspirador, Progressiva). ' +
      'Não é vitrine pública da Casa Prática e o nome não aparece ' +
      'no site dela. Só o Renato vende por enquanto.' },
  { nome: 'InvistaTop01', url: 'https://invista.top',
    plataforma: 'wix', estado: 'ativa',
    relacao: 'sistema ligado à loja 8 (invista.top Wix) e ao ' +
      'departamento Imóveis (loja 6)',
    observacao: 'Sistema próprio de imóveis ligado ao site Wix ' +
      'invista.top (loja 8) e ao Neon invista-top; Admin em ' +
      'https://invistatop01.linkportal.workers.dev/admin.html.' },
];

function dadosInventario(item) {
  return { inventario13: { numero: item.numero, chave: item.chave,
    grupo: item.grupo, papel: item.papel, declarado_em: DECLARADO_EM } };
}

// Confere se o site da Casa Prática já responde (binding quando o
// Worker casapratica01 existir na conta; fetch direto fora dela).
// Nunca finge: sem resposta 2xx/3xx, o canal fica a_criar.
async function siteCasaPraticaNoAr(env, fetchImpl) {
  const binding = env && env.API_CASAPRATICA01;
  const buscar = binding && typeof binding.fetch === 'function'
    ? (u) => binding.fetch(u)
    : (fetchImpl || (typeof fetch !== 'undefined' ? fetch : null));
  if (!buscar) return { no_ar: false, detalhe: 'sem fetch disponível' };
  try {
    const r = await buscar(SITE_CASA_PRATICA);
    const status = r && r.status;
    return { no_ar: status >= 200 && status < 400, status,
      via: binding ? 'binding API_CASAPRATICA01' : 'fetch direto',
      detalhe: 'HTTP ' + status };
  } catch (e) {
    return { no_ar: false, detalhe: e.message };
  }
}

function criarInventarioLojas(deps) {
  const sql = deps.sql;
  const fetchImpl = deps.fetchImpl;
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
      throw erro(401, 'Inventário de lojas exige Admin: em ' +
        'desenvolvimento a tela abre sozinha com acesso direto; em ' +
        'produção, token do Admin (letra A).');
  }

  async function salvarLoja(env, existente, campos, dadosNovos) {
    const dados = Object.assign({}, (existente && existente.dados) || {},
      dadosNovos);
    if (existente) {
      const upd = await sql(env,
        `update lojas set nome=$2, tipo=$3, url=$4, plataforma=$5,
           estado=$6, observacao=$7, dados=$8::jsonb, atualizado_em=now()
         where id=$1 returning *`,
        [existente.id, campos.nome, campos.tipo, campos.url,
         campos.plataforma, campos.estado, campos.observacao,
         JSON.stringify(dados)]);
      return upd[0];
    }
    const ins = await sql(env,
      `insert into lojas (nome, tipo, url, plataforma, estado,
         observacao, dados)
       values ($1,$2,$3,$4,$5,$6,$7::jsonb) returning *`,
      [campos.nome, campos.tipo, campos.url, campos.plataforma,
       campos.estado, campos.observacao, JSON.stringify(dados)]);
    return ins[0];
  }

  // Canal de site ligado a uma loja do inventário (upsert por
  // loja+tipo ou pelo nome já cadastrado; estado só muda quando o
  // chamador passa estadoNovo — canal social nunca é tocado aqui).
  async function salvarCanalSite(env, canais, opcoes) {
    const existente = canais.find((c) =>
      (String(c.loja_id) === String(opcoes.lojaId) &&
        c.tipo === 'site') ||
      (opcoes.nomesAntigos || []).some((n) =>
        String(c.nome).toLowerCase() === n.toLowerCase()));
    const dados = Object.assign({}, (existente && existente.dados) || {},
      opcoes.dados || {});
    // Conferência que falhou não rebaixa canal já vinculado (a
    // leitura entre workers.dev sem binding pode falhar com o site
    // no ar); o detalhe da conferência fica em dados.
    const estado = (opcoes.estadoNovo === 'a_criar' && existente &&
        existente.estado === 'vinculado')
      ? 'vinculado'
      : opcoes.estadoNovo || (existente && existente.estado) ||
        'a_cadastrar';
    if (existente) {
      const upd = await sql(env,
        `update canais set nome=$2, loja_id=$3, url=$4, estado=$5,
           observacao=$6, dados=$7::jsonb, atualizado_em=now()
         where id=$1 returning *`,
        [existente.id, opcoes.nome, opcoes.lojaId, opcoes.url, estado,
         opcoes.observacao, JSON.stringify(dados)]);
      Object.assign(existente, upd[0]);
      return upd[0];
    }
    const ins = await sql(env,
      `insert into canais (nome, tipo, grupo, loja_id, url, papel,
         estado, observacao, dados)
       values ($1,'site','sites',$2,$3,'principal',$4,$5,$6::jsonb)
       returning *`,
      [opcoes.nome, opcoes.lojaId, opcoes.url, estado,
       opcoes.observacao, JSON.stringify(dados)]);
    if (!canais.some((c) => String(c.id) === String(ins[0].id)))
      canais.push(ins[0]);
    return ins[0];
  }

  // Liga um canal já existente a uma loja (só loja_id; estado e
  // resto ficam como estão — ex.: Facebook em_recurso não muda).
  async function ligarCanalALoja(env, canal, lojaId) {
    if (!canal || String(canal.loja_id) === String(lojaId)) return canal;
    const upd = await sql(env,
      `update canais set loja_id=$2, atualizado_em=now()
       where id=$1 returning *`, [canal.id, lojaId]);
    Object.assign(canal, upd[0]);
    return upd[0];
  }

  async function registrar(env) {
    const lojasAntes = await sql(env, 'select * from lojas order by id', []);
    const canais = await sql(env, 'select * from canais order by id', []);
    const porChave = {};
    const porNome = {};
    for (const l of lojasAntes) {
      const inv = l.dados && l.dados.inventario13;
      if (inv && inv.chave) porChave[inv.chave] = l;
      porNome[String(l.nome).toLowerCase()] = l;
    }
    const site = await siteCasaPraticaNoAr(env, fetchImpl);
    const registradas = [];
    const lojaPorChave = {};
    for (const item of INVENTARIO13) {
      const existente = porChave[item.chave] ||
        porNome[item.nome.toLowerCase()] || null;
      const salva = await salvarLoja(env, existente, item,
        dadosInventario(item));
      lojaPorChave[item.chave] = salva;
      registradas.push({ numero: item.numero, id: salva.id,
        nome: salva.nome, grupo: item.grupo, url: salva.url,
        estado: salva.estado, criada: !existente });
    }
    const relacionados = [];
    const lojaRelacionada = {};
    for (const rel of RELACIONADOS) {
      const existente = porNome[rel.nome.toLowerCase()] || null;
      if (!existente) { // não inventa sistema que sumiu; só relata
        relacionados.push({ nome: rel.nome, existe: false });
        continue;
      }
      const salva = await salvarLoja(env, existente,
        { nome: existente.nome, tipo: existente.tipo, url: rel.url,
          plataforma: rel.plataforma, estado: rel.estado,
          observacao: rel.observacao },
        { relacao_inventario: rel.relacao });
      lojaRelacionada[rel.nome] = salva;
      relacionados.push({ nome: salva.nome, id: salva.id, existe: true,
        relacao: rel.relacao });
    }

    // Canais de site das lojas Wix + site novo da Casa Prática.
    const casa = lojaPorChave['casa-pratica'];
    const canalSiteCasa = await salvarCanalSite(env, canais, {
      lojaId: casa.id, nome: 'Casa Prática — Site',
      nomesAntigos: ['Casa Prática — Site', 'Site Casa Prática'],
      url: SITE_CASA_PRATICA,
      // No ar = vinculado; fora do ar fica a_criar (sem fingir) e
      // rodar o registro de novo depois da publicação vincula.
      estadoNovo: site.no_ar ? 'vinculado' : 'a_criar',
      observacao: 'Site próprio da Casa Prática (casapratica01, ' +
        'landing/promoção). Substitui o endereço antigo da página de ' +
        'vendas da plataforma. ' + (site.no_ar
          ? 'Site respondendo (' + site.detalhe + ').'
          : 'Site ainda não respondia na última conferência (' +
            site.detalhe + '); registrar de novo depois de publicar ' +
            'vincula o canal.'),
      dados: { site_loja: true, origem_interna: 'Logzz02',
        vitrine_sem_nome_da_plataforma: true,
        ultima_conferencia_site: site },
    });
    const canaisWix = [];
    const wix = [
      ['wix-invista-top', 'invista.top (Wix)', ['invista.top (Wix)'],
        'https://invista.top', null,
        'Vitrine Wix do InvistaTop01 (loja 8 do inventário).'],
      ['wix-olxshop', 'olxshop.net.br (Wix)',
        ['Site Wix 2 — olxshop', 'Site Wix 2', 'olxshop.net.br (Wix)'],
        'https://olxshop.net.br', null,
        'Site Wix olxshop.net.br (loja 9 do inventário); endereço ' +
          'declarado 29/12/2026, ainda a conferir no ar.'],
      ['wix-3-vazia', 'Wix 3 (vazia)', ['Site Wix 3', 'Wix 3 (vazia)'],
        '', null,
        'Site Wix vazio (loja 10 do inventário): sem nada feito, ' +
          'sem endereço declarado.'],
      ['wix-4-vazia', 'Wix 4 (vazia)', ['Site Wix 4', 'Wix 4 (vazia)'],
        '', null,
        'Site Wix vazio (loja 11 do inventário): sem nada feito, ' +
          'sem endereço declarado.'],
    ];
    for (const [chave, nome, nomesAntigos, url, estadoNovo, obs] of wix) {
      const canal = await salvarCanalSite(env, canais, {
        lojaId: lojaPorChave[chave].id, nome, nomesAntigos, url,
        estadoNovo, observacao: obs,
        dados: { site_loja: true } });
      canaisWix.push({ nome: canal.nome, id: canal.id,
        loja_id: canal.loja_id, url: canal.url, estado: canal.estado });
    }
    // Canais que já existiam sem loja: só ligar à loja certa.
    const ligacoes = [];
    const ligar = async (predicado, loja, rotulo) => {
      const canal = canais.find(predicado);
      if (!canal || !loja) return;
      await ligarCanalALoja(env, canal, loja.id);
      ligacoes.push({ canal: canal.nome, loja: rotulo,
        estado: canal.estado });
    };
    // Casa Prática: redes dela (inclusive reservas antigas sem
    // loja_id). Estado NÃO muda — Facebook segue em_recurso.
    for (const canal of canais.filter((c) =>
        c.grupo === 'redes_sociais' &&
        String(c.nome).toLowerCase().startsWith('casa prática')))
      await ligar((c) => c.id === canal.id, casa, 'Casa Prática');
    if (lojaRelacionada.Logzz02)
      await ligar((c) => c.nome === 'Logzz', lojaRelacionada.Logzz02,
        'Logzz02 (plataforma interna)');
    if (lojaRelacionada.Motos03)
      await ligar((c) => c.nome === 'Wix (lojas Motos03)',
        lojaRelacionada.Motos03, 'Motos03');

    const facebook = canais.find((c) => c.tipo === 'facebook' &&
      String(c.nome).toLowerCase().startsWith('casa prática'));
    return { ok: true, total_inventario: registradas.length,
      lojas: registradas, relacionados,
      site_casa_pratica: { url: SITE_CASA_PRATICA, no_ar: site.no_ar,
        detalhe: site.detalhe, canal_id: canalSiteCasa.id,
        canal_estado: canalSiteCasa.estado },
      canais_wix: canaisWix, ligacoes,
      facebook_casa_pratica: facebook
        ? { id: facebook.id, estado: facebook.estado } : null,
      mensagem: 'Inventário das 13 lojas registrado (idempotente: ' +
        'rodar de novo atualiza sem duplicar). Motos03, Logzz02 e ' +
        'InvistaTop01 seguem como sistemas relacionados, sem contar ' +
        'nas 13. Nada foi apagado nem postado.' };
  }

  async function listar(env) {
    const lojas = await sql(env, 'select * from lojas order by id', []);
    const inventario = lojas
      .filter((l) => l.dados && l.dados.inventario13)
      .sort((a, b) => a.dados.inventario13.numero -
        b.dados.inventario13.numero)
      .map((l) => ({ numero: l.dados.inventario13.numero, id: l.id,
        nome: l.nome, grupo: l.dados.inventario13.grupo,
        papel: l.dados.inventario13.papel, tipo: l.tipo, url: l.url,
        plataforma: l.plataforma, estado: l.estado,
        observacao: l.observacao }));
    const relacionados = lojas
      .filter((l) => !(l.dados && l.dados.inventario13))
      .map((l) => ({ id: l.id, nome: l.nome, url: l.url,
        plataforma: l.plataforma, estado: l.estado,
        relacao: (l.dados && l.dados.relacao_inventario) || '',
        observacao: l.observacao }));
    const grupos = {};
    for (const l of inventario) {
      grupos[l.grupo] = grupos[l.grupo] || [];
      grupos[l.grupo].push(l);
    }
    return { ok: true, total: inventario.length, esperado: 13,
      grupos, lojas: inventario, relacionados,
      site_casa_pratica: SITE_CASA_PRATICA };
  }

  async function tratar(req, env) {
    const caminho = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    if (!caminho.startsWith('/api/dinka02/inventario-lojas')) return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      exigirAdmin(req, env);
      if (caminho === '/api/dinka02/inventario-lojas' &&
          req.method === 'GET')
        return json(200, await listar(env));
      if (caminho === '/api/dinka02/inventario-lojas/registrar' &&
          req.method === 'POST')
        return json(200, await registrar(env));
      throw erro(404, 'Rota de inventário desconhecida: ' + caminho);
    } catch (e) {
      return json(e.status || 500, { erro: e.message });
    }
  }
  return { tratar, registrar, listar };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { criarInventarioLojas, INVENTARIO13, RELACIONADOS,
    SITE_CASA_PRATICA, siteCasaPraticaNoAr };
}
