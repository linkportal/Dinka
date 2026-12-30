// Dinka02 — configuração e rotas próprias sobre a API genérica do
// framework-renato (api/generica.cjs: health/versão/dados/configurar
// A–F + objetos de api/objetos.cjs em /api/objeto/:nome/:metodo).
// Objeto chama a API pelos próprios métodos: cada tela (Lojas, CRM, ERP,
// Orquestrador...) fala com /api/dados/<tabela> ou com as rotas daqui.
// Leitura pública só de lojas/canais/produtos; escrita só Admin.
// Orquestrador: preparar/adaptar é leitura de cálculo; aprovar, agendar
// e montar fila são escrita Admin — e postar não existe nesta API:
// o máximo é "preparada_sem_postar" (trava do Renato).
'use strict';

const CONFIG = {
  servico: 'dinka02',
  versao: '1.7.0',
  tabelas: ['lojas', 'canais', 'produtos', 'publicacoes',
    'publicacao_canais', 'clientes', 'interacoes', 'pedidos', 'contas',
    'estoque', 'contencao_registros', 'sincronizacoes', 'categorias', 'compras', 'publicacao_metricas',
    'financeiro_transacoes', 'importacoes', 'auditoria'],
  publicas: ['lojas', 'canais', 'produtos', 'categorias'],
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
            (select case when count(*) filter
               (where dados ? 'inventario13') > 0
               then count(*) filter (where dados ? 'inventario13')
               else count(*) end from lojas) as lojas,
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

      // Detalhe de um post (ver e ajustar): publicação + pacotes por
      // canal já preparados. Leitura Admin (acesso direto de
      // desenvolvimento vale; em produção exige senha/token).
      const mDetalhe = caminho.match(/^\/api\/publicacoes\/(\d+)$/);
      if (mDetalhe && req.method === 'GET') {
        exigirAdmin(req, env);
        const id = parseInt(mDetalhe[1], 10);
        const rows = await sql(env, 'select * from publicacoes where id = $1', [id]);
        if (!rows.length) throw erro(404, 'Publicação não encontrada: ' + id);
        const pacotes = await sql(env,
          `select pc.*, c.nome as canal_nome, c.tipo as canal_tipo
             from publicacao_canais pc join canais c on c.id = pc.canal_id
            where pc.publicacao_id = $1 order by c.id`, [id]);
        return json(200, { ok: true, publicacao: rows[0], pacotes });
      }

      // Salvar ajustes de um post. Editar depois de aprovada devolve
      // para aguardando aprovação (o texto novo precisa ser aprovado
      // de novo); post publicado/cancelado não edita. Nada posta.
      const mEditar = caminho.match(/^\/api\/publicacoes\/(\d+)\/editar$/);
      if (mEditar && req.method === 'POST') {
        exigirAdmin(req, env);
        const id = parseInt(mEditar[1], 10);
        const rows = await sql(env, 'select * from publicacoes where id = $1', [id]);
        if (!rows.length) throw erro(404, 'Publicação não encontrada: ' + id);
        const atual = rows[0];
        if (['publicada', 'cancelada'].includes(atual.estado))
          throw erro(409, 'Publicação ' + atual.estado + ' não pode ser ajustada.');
        const texto = (v, padrao) => v === undefined ? padrao : String(v || '');
        const numero = (v, padrao) => v === undefined || v === '' || v === null
          ? (v === undefined ? padrao : null) : Number(v);
        const dados = Object.assign({}, atual.dados || {});
        if (corpo.textos_por_canal && typeof corpo.textos_por_canal === 'object')
          dados.textos_por_canal = corpo.textos_por_canal;
        const canalIds = Array.isArray(corpo.canal_ids)
          ? corpo.canal_ids.map((n) => parseInt(n, 10)).filter(Boolean)
          : atual.canal_ids;
        const voltaAprovacao = ['aprovada', 'agendada', 'preparada_sem_postar']
          .includes(atual.estado);
        const upd = await sql(env,
          `update publicacoes set titulo=$2, texto=$3, categoria=$4,
             produto_id=$5, preco_checkout=$6, condicao=$7,
             link_checkout=$8, agendada_para=$9, canal_ids=$10::jsonb,
             dados=$11::jsonb,
             estado=case when $12 then 'aguardando_aprovacao' else estado end,
             aprovada_em=case when $12 then null else aprovada_em end,
             aprovada_por=case when $12 then '' else aprovada_por end,
             atualizado_em=now() where id=$1 returning *`,
          [id, texto(corpo.titulo, atual.titulo) || atual.titulo,
           texto(corpo.texto, atual.texto), texto(corpo.categoria, atual.categoria),
           corpo.produto_id === undefined ? atual.produto_id
             : (corpo.produto_id ? parseInt(corpo.produto_id, 10) : null),
           numero(corpo.preco_checkout, atual.preco_checkout),
           texto(corpo.condicao, atual.condicao),
           texto(corpo.link_checkout, atual.link_checkout),
           corpo.agendada_para === undefined ? atual.agendada_para
             : (corpo.agendada_para || null),
           JSON.stringify(canalIds), JSON.stringify(dados), voltaAprovacao]);
        return json(200, { ok: true, publicacao: upd[0],
          mensagem: voltaAprovacao
            ? 'Ajustes salvos. Como o texto mudou, a publicação voltou para aguardando aprovação. Nada foi postado.'
            : 'Ajustes salvos, aguardando a sua aprovação. Nada foi postado.' });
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
          if (pub.estado === 'rascunho')
            pub = orq.transitar(pub, 'aguardando_aprovacao');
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


      // Sincronizar produtos E categorias de todas as lojas
      // (Motos03, Kaiross01, Logzz02, Casa Prática, InvistaTop01),
      // idempotente.
      if (caminho === '/api/dinka02/sincronizar' && req.method === 'POST') {
        exigirAdmin(req, env);
        const resumo = await deps.catalogo.sincronizarCatalogo({
          sql, fetchImpl: fetch, env,
          produtosLogzz: sinc.PRODUTOS_LOGZZ_VERIFICADOS });
        await sql(env,
          'insert into sincronizacoes (fonte, estado, resumo) values ($1,$2,$3::jsonb)',
          ['catalogo-todas-lojas', resumo.ok ? 'ok' : 'parcial', JSON.stringify(resumo)]);
        return json(resumo.ok ? 200 : 207, Object.assign({}, resumo));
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
