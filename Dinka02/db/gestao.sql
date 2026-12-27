-- Dinka02 — Gestão absorvida do Dinka01 (27/12/2026).
-- Mesmo DDL embutido em api/gestao.cjs (SQL_GESTAO), idempotente.
create table if not exists financeiro_transacoes (
  id bigint generated always as identity primary key,
  descricao text not null,
  tipo text not null check (tipo in ('receita','despesa')),
  categoria text not null default 'Outros',
  valor numeric not null default 0,
  data date not null default current_date,
  conta text not null default 'Conta corrente',
  situacao text not null default 'pago' check (situacao in ('pago','pendente')),
  origem text not null default 'manual',
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
create index if not exists financeiro_tipo_data_idx
  on financeiro_transacoes (tipo, data desc);
create table if not exists importacoes (
  id bigint generated always as identity primary key,
  identificador text not null unique,
  fornecedor text not null default '',
  origem text not null default '',
  porto text not null default '',
  valor_carga numeric not null default 0,
  impostos numeric not null default 0,
  itens integer not null default 0,
  previsao date,
  estado text not null default 'em_transito'
    check (estado in ('em_transito','alfandega','liberado','entregue')),
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
create index if not exists importacoes_estado_idx on importacoes (estado);
create table if not exists auditoria (
  id bigint generated always as identity primary key,
  acao text not null,
  detalhe text not null default '',
  ator text not null default 'Admin',
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz default now()
);
create index if not exists auditoria_acao_idx on auditoria (acao, id desc);
