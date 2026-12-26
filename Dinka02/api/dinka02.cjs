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
  versao: '0.1.0',
  tabelas: ['lojas', 'canais', 'produtos', 'publicacoes',
    'publicacao_canais', 'clientes', 'interacoes', 'pedidos', 'contas',
    'estoque', 'contencao_registros'],
  publicas: ['lojas', 'canais', 'produtos'],
};

function criarDinka02(deps) {
  const sql = deps.sqlNeon;
  const orq = deps.orquestrador;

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
      const mAcao = caminho.match(/^\/api\/publicacoes\/(\d+)\/(aprovar|agendar|montar-fila|cancelar)$/);
      if (mAcao && req.method === 'POST') {
        exigirAdmin(req, env);
        const id = parseInt(mAcao[1], 10);
        const acao = mAcao[2];
        const rows = await sql(env, 'select * from publicacoes where id = $1', [id]);
        if (!rows.length) throw erro(404, 'Publicação não encontrada: ' + id);
        let pub = rows[0];
        if (acao === 'aprovar') {
          pub = orq.transitar(pub, 'aprovada', corpo.quem || 'Renato');
          await sql(env,
            'update publicacoes set estado=$2, aprovada_em=$3, aprovada_por=$4, atualizado_em=now() where id=$1',
            [id, pub.estado, pub.aprovada_em, pub.aprovada_por]);
          return json(200, { ok: true, publicacao: pub,
            mensagem: 'Aprovada. Ainda não postada: monte a fila para preparar os pacotes por canal.' });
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
        const canais = await canaisPorIds(env, corpo.canal_ids || pub.canal_ids);
        if (!canais.length) throw erro(400, 'Nenhum canal selecionado para a fila');
        const fila = orq.montarFila(pub, canais); // trava: exige aprovada_em
        for (const item of fila) {
          await sql(env,
            `insert into publicacao_canais
               (publicacao_id, canal_id, estado, titulo_adaptado, texto_adaptado, link, avisos, agendada_para)
             values ($1,$2,'preparada_sem_postar',$3,$4,$5,$6,$7)`,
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
