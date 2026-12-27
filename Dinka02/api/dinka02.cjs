// Dinka02 — configuração e rotas próprias sobre o framework-renato.
// Objeto chama a API pelos próprios métodos: cada tela (Lojas, CRM, ERP,
// Orquestrador...) fala com /api/dados/<tabela> ou com as rotas daqui.
// Leitura pública só de lojas/canais/produtos; escrita só Admin.
// Orquestrador: preparar/adaptar é leitura de cálculo; aprovar, agendar
// e montar fila são escrita Admin — e postar não existe nesta API:
// o máximo é "preparada_sem_postar" (trava do Renato).
'use strict';

const CONFIG = {
  servico: 'dinka02-api',
  versao: '0.2.0',
  tabelas: ['lojas', 'canais', 'produtos', 'publicacoes',
    'publicacao_canais', 'clientes', 'interacoes', 'pedidos', 'contas',
    'estoque', 'contencao_registros', 'sincronizacoes'],
  publicas: ['lojas', 'canais', 'produtos'],
};

function criarDinka02(deps) {
  const sql = deps.sqlNeon;
  const orq = deps.orquestrador;
  const sinc = deps.sincronizar;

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

  function ehAdmin(req, env) {
    if (!env.ADMIN_TOKEN) return false;
    const cab = req.headers.get('x-admin-token') ||
      (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    return cab !== '' && cab === env.ADMIN_TOKEN;
  }
  function exigirAdmin(req, env) {
    if (!env.ADMIN_TOKEN) throw erro(503, 'ADMIN_TOKEN não configurado no servidor; escrita desligada');
    if (!ehAdmin(req, env)) throw erro(401, 'Token Admin ausente ou inválido');
  }

  async function canaisPorIds(env, ids) {
    if (!ids || !ids.length) return [];
    return sql(env,
      'select * from canais where id = any($1::bigint[]) order by id',
      ['{' + ids.map((n) => parseInt(n, 10)).filter(Boolean).join(',') + '}']);
  }

  async function tratar(req, env) {
    const caminho = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    if (!caminho.startsWith('/api/dinka02') &&
        !caminho.startsWith('/api/publicacoes') &&
        caminho !== '/api/resumo') return null;
    try {
      if (req.method === 'OPTIONS') return json(204, {});
      const corpo = req.method === 'GET' ? {} : await req.json().catch(() => ({}));

      // Dashboard: contagens por área (exige Admin: tem CRM/ERP).
      if (caminho === '/api/resumo' && req.method === 'GET') {
        exigirAdmin(req, env);
        const linhas = await sql(env, `
          select
            (select count(*) from lojas) as lojas,
            (select count(*) from canais) as canais,
            (select count(*) from canais where estado = 'vinculado') as canais_vinculados,
            (select count(*) from produtos where ativo) as produtos_ativos,
            (select count(*) from publicacoes where estado = 'aguardando_aprovacao') as aguardando_aprovacao,
            (select count(*) from publicacao_canais where estado = 'preparada_sem_postar') as pacotes_preparados,
            (select count(*) from clientes) as clientes,
            (select count(*) from pedidos where estado not in ('entregue','cancelado')) as pedidos_abertos,
            (select coalesce(sum(valor),0) from contas where tipo='receber' and estado='aberta') as a_receber,
            (select coalesce(sum(valor),0) from contas where tipo='pagar' and estado='aberta') as a_pagar`,
          []);
        return json(200, linhas[0] || {});
      }

      // Prévia de adaptação por canal (cálculo, não grava, não posta).
      if (caminho === '/api/publicacoes/preparar' && req.method === 'POST') {
        const canais = corpo.canais && corpo.canais.length
          ? corpo.canais
          : await canaisPorIds(env, corpo.canal_ids);
        const problemas = orq.validarContencao(corpo.publicacao || {}, canais, corpo.recentes);
        return json(200, {
          pacotes: canais.map((c) => orq.adaptar(corpo.publicacao || {}, c)),
          problemas_contencao: problemas,
          aviso: 'Prévia preparada sem postar. Nada sai sem aprovação do Renato.',
        });
      }

      // Aprovar / agendar / montar fila: escrita Admin, com as travas
      // da máquina de estados do orquestrador.
      const mAcao = caminho.match(/^\/api\/publicacoes\/(\d+)\/(aprovar|rejeitar|agendar|montar-fila|cancelar)$/);
      if (mAcao && req.method === 'POST') {
        exigirAdmin(req, env);
        const id = parseInt(mAcao[1], 10);
        const acao = mAcao[2];
        const rows = await sql(env, 'select * from publicacoes where id = $1', [id]);
        if (!rows.length) throw erro(404, 'Publicação não encontrada: ' + id);
        let pub = rows[0];
        if (acao === 'aprovar') {
          const canaisA = await canaisPorIds(env, pub.canal_ids);
          const recentes = await sql(env,
            'select id, texto from publicacoes where id <> $1 order by id desc limit 20', [id]);
          const problemas = orq.validarContencao(pub, canaisA, recentes)
            .filter((x) => !x.includes('ainda não foi criado'));
          if (problemas.length) throw erro(422, 'Contenção barrou a aprovação: ' + problemas.join(' '));
          pub = orq.transitar(pub, 'aprovada', 'Renato');
          await sql(env,
            'update publicacoes set estado=$2, aprovada_em=$3, aprovada_por=$4, atualizado_em=now() where id=$1',
            [id, pub.estado, pub.aprovada_em, pub.aprovada_por]);
          return json(200, { ok: true, publicacao: pub,
            mensagem: 'Aprovada. Ainda não postada: monte a fila para preparar os pacotes por canal.' });
        }
        if (acao === 'rejeitar') {
          pub = orq.transitar(pub, 'rascunho');
          await sql(env,
            'update publicacoes set estado=$2, aprovada_em=null, aprovada_por=$3, dados = coalesce(dados,\'{}\'::jsonb) || $4::jsonb, atualizado_em=now() where id=$1',
            [id, pub.estado, '', JSON.stringify({ rejeitada_motivo: corpo.motivo || '', rejeitada_em: new Date().toISOString() })]);
          return json(200, { ok: true, estado: pub.estado, mensagem: 'Rejeitada e devolvida para rascunho. Nada foi postado.' });
        }
        if (acao === 'agendar') {
          if (!corpo.agendada_para) throw erro(400, 'Informe a data/hora do agendamento');
          pub = orq.transitar(pub, 'agendada');
          await sql(env,
            'update publicacoes set estado=$2, agendada_para=$3, atualizado_em=now() where id=$1',
            [id, pub.estado, corpo.agendada_para]);
          return json(200, { ok: true, estado: pub.estado, agendada_para: corpo.agendada_para });
        }
        if (acao === 'cancelar') {
          pub = orq.transitar(pub, 'cancelada');
          await sql(env,
            'update publicacoes set estado=$2, atualizado_em=now() where id=$1',
            [id, pub.estado]);
          return json(200, { ok: true, estado: pub.estado });
        }
        // montar-fila
        if (!['aprovada', 'agendada'].includes(pub.estado)) {
          throw erro(409, 'Fila só monta com publicação aprovada ou agendada (estado atual: ' + pub.estado + ')');
        }
        const canais = await canaisPorIds(env, corpo.canal_ids || pub.canal_ids);
        if (!canais.length) throw erro(400, 'Nenhum canal selecionado para a fila');
        const recentesF = await sql(env,
          'select id, texto from publicacoes where id <> $1 order by id desc limit 20', [id]);
        const problemasF = orq.validarContencao(pub, canais, recentesF)
          .filter((x) => !x.includes('ainda não foi criado'));
        if (problemasF.length) throw erro(422, 'Contenção barrou a fila: ' + problemasF.join(' '));
        const fila = orq.montarFila(pub, canais); // trava: exige aprovada_em
        for (const item of fila) {
          await sql(env,
            `insert into publicacao_canais
               (publicacao_id, canal_id, estado, titulo_adaptado, texto_adaptado, link, avisos, agendada_para)
             values ($1,$2,'preparada_sem_postar',$3,$4,$5,$6,$7)
             on conflict (publicacao_id, canal_id) do update set
               titulo_adaptado=excluded.titulo_adaptado, texto_adaptado=excluded.texto_adaptado,
               link=excluded.link, avisos=excluded.avisos, agendada_para=excluded.agendada_para,
               atualizado_em=now()`, 
            [id, item.canal_id, item.titulo, item.texto, item.link,
             JSON.stringify(item.avisos), item.agendada_para]);
        }
        pub = orq.transitar(pub, 'preparada_sem_postar');
        await sql(env,
          'update publicacoes set estado=$2, atualizado_em=now() where id=$1',
          [id, pub.estado]);
        return json(200, { ok: true, estado: pub.estado, fila,
          mensagem: 'Pacotes preparados por canal, sem postar. Postar exige canal vinculado e aprovação por canal.' });
      }


      // Sincronizar catálogo real: Motos03 via API pública (service
      // binding quando existir) + Logzz verificado. Escrita Admin.
      if (caminho === '/api/dinka02/sincronizar' && req.method === 'POST') {
        exigirAdmin(req, env);
        const buscarMotos = async (rota) => {
          const url = 'https://motos03-api.linkportal.workers.dev' + rota;
          const r = env.API_MOTOS03
            ? await env.API_MOTOS03.fetch(url)
            : await fetch(url);
          if (!r.ok) throw erro(502, 'motos03-api respondeu ' + r.status + ' em ' + rota);
          return r.json();
        };
        const [itens, categorias] = await Promise.all([
          buscarMotos('/api/dados/product_items'),
          buscarMotos('/api/dados/product_categories'),
        ]);
        const catPorId = {};
        for (const c of categorias || []) catPorId[String(c.id)] = c.name;
        const lojas = await sql(env, 'select id, nome from lojas', []);
        const lojaId = (nome) => (lojas.find((l) => l.nome === nome) || {}).id || null;
        const produtos = (itens || []).map((i) => Object.assign(
          sinc.mapearProdutoMotos(i, catPorId), { loja_id: lojaId('Motos03') }))
          .concat(sinc.PRODUTOS_LOGZZ_VERIFICADOS.map((p) =>
            Object.assign({}, p, { loja_id: lojaId('Logzz02') })));
        let gravados = 0;
        for (const p of produtos) {
          if (!p.nome) continue;
          await sql(env, `
            insert into produtos (nome, loja_id, categoria, preco, preco_original,
              comissao, link_checkout, condicao, fonte, origem_id, ativo, dados, sincronizado_em)
            values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,now())
            on conflict (fonte, origem_id) where origem_id is not null do update set
              nome=excluded.nome, loja_id=excluded.loja_id, categoria=excluded.categoria,
              preco=excluded.preco, preco_original=excluded.preco_original,
              comissao=excluded.comissao, link_checkout=excluded.link_checkout,
              condicao=excluded.condicao, ativo=excluded.ativo, dados=excluded.dados,
              sincronizado_em=now(), atualizado_em=now()`,
            [p.nome, p.loja_id, p.categoria, p.preco, p.preco_original, p.comissao,
             p.link_checkout, p.condicao, p.fonte, p.origem_id, p.ativo,
             JSON.stringify(p.dados || {})]);
          gravados++;
        }
        const resumo = { motos03_itens: (itens || []).length,
          motos03_categorias: (categorias || []).length,
          logzz: sinc.PRODUTOS_LOGZZ_VERIFICADOS.length, gravados };
        await sql(env,
          'insert into sincronizacoes (fonte, estado, resumo) values ($1,$2,$3::jsonb)',
          ['catalogo', 'ok', JSON.stringify(resumo)]);
        return json(200, Object.assign({ ok: true }, resumo));
      }

      // CRM/ERP somente leitura: contagens reais sincronizadas do
      // Motos03 (sem dado pessoal) + estado dos adaptadores.
      if (caminho === '/api/dinka02/lojas-resumo' && req.method === 'GET') {
        exigirAdmin(req, env);
        const [sincRows, canais, produtos] = await Promise.all([
          sql(env, 'select * from sincronizacoes order by id desc limit 5', []),
          sql(env, "select nome, estado, adaptador, leitura, escrita, observacao from canais where grupo in ('marketplaces','sites') order by grupo, id", []),
          sql(env, 'select fonte, count(*)::int as total, count(*) filter (where ativo)::int as ativos from produtos group by fonte order by fonte', []),
        ]);
        return json(200, { produtos_por_fonte: produtos, canais,
          sincronizacoes: sincRows });
      }

      return json(404, { erro: 'Rota não encontrada: ' + caminho });
    } catch (e) {
      return json(e.status || 500, { erro: e.message || 'Erro interno' });
    }
  }

  return { tratar, CONFIG };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { criarDinka02, CONFIG };
}
