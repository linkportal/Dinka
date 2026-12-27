-- Dinka02 — absorção final do Dinka01 (v0.6.0): usuários/sessões, marca/settings/atalhos (preferencias), notificações. Mesmo DDL embutido em api/conta.cjs (SQL_CONTA), idempotente. CRUD manual usa pedidos/compras/categorias/inbox_contatos com fonte/origem manual. Senha só como hash PBKDF2; sessão só como hash do token.
create table if not exists usuarios (
  id bigint generated always as identity primary key,
  nome text not null,
  email text not null unique,
  senha_hash text not null,
  perfil text not null default 'usuario' check (perfil in ('admin','usuario')),
  ativo boolean not null default true,
  precisa_trocar boolean not null default false,
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
create table if not exists sessoes (
  id bigint generated always as identity primary key,
  token_hash text not null unique,
  usuario_id bigint not null references usuarios(id) on delete cascade,
  expira_em bigint not null,
  criado_em timestamptz default now()
);
create index if not exists sessoes_usuario_idx on sessoes (usuario_id);
create table if not exists preferencias (
  chave text primary key,
  valor jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz default now()
);
create table if not exists notificacoes (
  id bigint generated always as identity primary key,
  texto text not null,
  icone text not null default 'sino',
  lida boolean not null default false,
  usuario_id bigint references usuarios(id) on delete cascade,
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz default now()
);
create index if not exists notificacoes_lida_idx on notificacoes (lida, id desc);
create table if not exists auditoria (
  id bigint generated always as identity primary key,
  acao text not null,
  detalhe text not null default '',
  ator text not null default 'Admin',
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz default now()
);
