// Objetos do Dinka02 na API genérica do framework-renato: cada objeto
// tem seus métodos próprios, chamados por /api/objeto/:nome/:metodo
// (registro em /api/objetos). Método recebe { sql, args, env, admin }.
// Funções autossuficientes (só o contexto) porque o gerar-worker as
// embute no Worker pelo código-fonte. As rotas próprias existentes
// (/api/resumo, /api/publicacoes/*, /api/dinka02/*, /api/inbox/*)
// continuam como estão; estes métodos são a porta padrão VFP sobre
// as mesmas tabelas, sem dado pessoal (clientes fica fora).
'use strict';

const objetos = {
  Lojas: {
    listar: {
      publico: true,
      descricao: 'Lojas do orquestrador: inventário das 13 (7 departamentos Motos03, 4 Wix, Kaiross01, Casa Prática) + sistemas relacionados (Motos03, Logzz02, InvistaTop01)',
      executar: async ({ sql, args }) => sql(
        'select * from lojas order by id limit $1',
        [Math.min(Math.max(Number(args.limite) || 100, 1), 1000)]),
    },
  },
  Canais: {
    listar: {
      publico: true,
      descricao: 'Canais (redes Casa Prática, marketplaces e sites) e seu estado',
      executar: async ({ sql, args }) => sql(
        'select * from canais order by id limit $1',
        [Math.min(Math.max(Number(args.limite) || 200, 1), 1000)]),
    },
  },
  Produtos: {
    listar: {
      publico: true,
      descricao: 'Produtos sincronizados das lojas (filtro opcional: fonte)',
      executar: async ({ sql, args }) => (args.fonte
        ? sql('select * from produtos where fonte = $1 order by id limit $2',
            [String(args.fonte),
             Math.min(Math.max(Number(args.limite) || 500, 1), 5000)])
        : sql('select * from produtos order by id limit $1',
            [Math.min(Math.max(Number(args.limite) || 500, 1), 5000)])),
    },
    resumo: {
      publico: false,
      descricao: 'Produtos por fonte: total e ativos (só Admin)',
      executar: async ({ sql }) => sql(
        'select fonte, count(*)::int as total,' +
        ' count(*) filter (where ativo)::int as ativos' +
        ' from produtos group by fonte order by fonte', []),
    },
  },
  Categorias: {
    listar: {
      publico: true,
      descricao: 'Categorias sincronizadas das lojas',
      executar: async ({ sql, args }) => sql(
        'select * from categorias order by id limit $1',
        [Math.min(Math.max(Number(args.limite) || 500, 1), 5000)]),
    },
  },
  Resumo: {
    dashboard: {
      publico: false,
      descricao: 'Contagens do Dashboard: lojas, canais, produtos, publicações, CRM/ERP (só Admin; mesmo cálculo de /api/resumo)',
      executar: async ({ sql }) => (await sql(`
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
        []))[0] || {},
    },
  },
  Publicacoes: {
    listar: {
      publico: false,
      descricao: 'Publicações do orquestrador (filtro opcional: estado; só Admin, nada posta por aqui)',
      executar: async ({ sql, args }) => (args.estado
        ? sql('select * from publicacoes where estado = $1 order by id desc limit $2',
            [String(args.estado),
             Math.min(Math.max(Number(args.limite) || 100, 1), 1000)])
        : sql('select * from publicacoes order by id desc limit $1',
            [Math.min(Math.max(Number(args.limite) || 100, 1), 1000)])),
    },
    fila: {
      publico: false,
      descricao: 'Pacotes preparados por canal, sem postar (só Admin)',
      executar: async ({ sql, args }) => sql(
        'select * from publicacao_canais order by id desc limit $1',
        [Math.min(Math.max(Number(args.limite) || 100, 1), 1000)]),
    },
  },
};

if (typeof module !== 'undefined' && module.exports)
  module.exports = { objetos };
