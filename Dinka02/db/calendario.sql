-- Dinka02 — Calendário/fila/métricas das publicações (trecho de schema,
-- idempotente). Rodar DEPOIS de db/schema.sql (usa publicacoes e canais).
-- Calendário e fila não têm tabela nova: leem publicacoes +
-- publicacao_canais + canais. A tabela nova é só o registro MANUAL de
-- métricas (o que o Renato viu no canal): nada aqui posta, agenda ou
-- busca número em rede social. Segredos não moram aqui.

create table if not exists publicacao_metricas (
  id bigint generated always as identity primary key,
  publicacao_id bigint not null references publicacoes(id) on delete cascade,
  canal_id bigint references canais(id) on delete set null, -- null = sem canal especificado
  visualizacoes bigint not null default 0 check (visualizacoes >= 0),
  cliques bigint not null default 0 check (cliques >= 0),
  respostas bigint not null default 0 check (respostas >= 0),
  pedidos bigint not null default 0 check (pedidos >= 0),
  receita numeric(14,2) not null default 0 check (receita >= 0),
  observacao text default '',
  origem text not null default 'manual'
    check (origem in ('manual', 'importacao', 'adaptador')),
  registrado_em timestamptz not null default now(), -- quando o número foi observado
  dados jsonb default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);

-- Lista/total por publicação (rota GET /api/publicacoes/:id/metricas).
create index if not exists publicacao_metricas_publicacao_idx
  on publicacao_metricas (publicacao_id, registrado_em desc);
-- Quebra por canal e filtro ?canal_id=.
create index if not exists publicacao_metricas_canal_idx
  on publicacao_metricas (canal_id, registrado_em desc)
  where canal_id is not null;
