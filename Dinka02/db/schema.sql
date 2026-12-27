-- Dinka02 — banco Neon próprio (um projeto Neon por projeto, padrão Renato).
-- Rodar uma vez no banco novo do Dinka02. Idempotente.
-- Segredos NÃO moram aqui: só na tabela configurar (criptografados) e
-- nos secrets do Worker (DATABASE_URL, ADMIN_TOKEN).

create table if not exists configurar (
  chave text primary key,
  valor text,
  atualizado_em timestamptz default now()
);

-- Lojas do Renato orquestradas pelo Dinka02 (Motos03, Kaiross01, ...)
create table if not exists lojas (
  id bigint generated always as identity primary key,
  nome text not null,
  tipo text default 'loja_propria',        -- loja_propria | afiliado | vitrine
  url text default '',
  plataforma text default '',              -- github-pages | cloudflare | wix | logzz
  estado text default 'ativa',             -- ativa | pausada | em_construcao
  observacao text default '',
  dados jsonb default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);

-- Canais de publicação/venda: redes sociais, marketplaces e sites.
-- Contenção integrada: papel principal/reserva e estado do canal.
create table if not exists canais (
  id bigint generated always as identity primary key,
  nome text not null,
  tipo text not null,                      -- facebook|instagram|tiktok|youtube|whatsapp|email|marketplace|site
  grupo text not null,                     -- redes_sociais | marketplaces | sites
  loja_id bigint references lojas(id),
  identificador text default '',           -- @, página, conta (nunca senha)
  url text default '',
  papel text default 'principal',          -- principal | reserva (contenção)
  estado text default 'a_criar',           -- a_criar|aquecendo|vinculado|ativo|limitado|bloqueado|em_recurso|aposentado|a_vincular|a_cadastrar
  observacao text default '',
  dados jsonb default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);

-- Produtos promovidos (das lojas dele ou de fontes substituíveis).
create table if not exists produtos (
  id bigint generated always as identity primary key,
  nome text not null,
  loja_id bigint references lojas(id),
  categoria text default '',
  preco numeric,
  preco_original numeric,
  comissao numeric,
  link_checkout text default '',
  condicao text default '',                -- ex.: frete grátis, paga na entrega
  fonte text default '',                   -- motos03 | logzz | kaiross01 | fornecedor
  ativo boolean default true,
  dados jsonb default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);

-- Uma publicação, adaptada por canal pelo Orquestrador.
-- Sem aprovada_em nada é preparado nem postado (trava no código).
create table if not exists publicacoes (
  id bigint generated always as identity primary key,
  produto_id bigint references produtos(id),
  titulo text not null,
  texto text default '',
  categoria text default '',
  hashtags jsonb default '[]'::jsonb,
  link_checkout text default '',
  preco_publicacao numeric,
  preco_checkout numeric,
  condicao text default '',
  canal_ids jsonb default '[]'::jsonb,
  estado text default 'rascunho',          -- rascunho|aguardando_aprovacao|aprovada|agendada|preparada_sem_postar|publicada|erro|bloqueada|cancelada
  agendada_para timestamptz,
  aprovada_em timestamptz,
  aprovada_por text default '',
  dados jsonb default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);

-- Estado da publicação em cada rede/canal (fila do orquestrador).
create table if not exists publicacao_canais (
  id bigint generated always as identity primary key,
  publicacao_id bigint not null references publicacoes(id) on delete cascade,
  canal_id bigint not null references canais(id),
  estado text default 'preparada_sem_postar', -- preparada_sem_postar|publicada|erro|bloqueada
  titulo_adaptado text default '',
  texto_adaptado text default '',
  link text default '',
  avisos jsonb default '[]'::jsonb,
  agendada_para timestamptz,
  publicada_em timestamptz,
  url_publicada text default '',
  dados jsonb default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);

-- CRM
create table if not exists clientes (
  id bigint generated always as identity primary key,
  nome text not null,
  contato text default '',                 -- whatsapp/email (dado do cliente)
  origem text default '',                  -- canal/loja de onde veio
  etapa text default 'lead',               -- lead|conversando|cliente|recorrente|inativo
  observacao text default '',
  dados jsonb default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
create table if not exists interacoes (
  id bigint generated always as identity primary key,
  cliente_id bigint references clientes(id) on delete cascade,
  canal text default '',
  resumo text default '',
  proxima_acao text default '',
  dados jsonb default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);

-- ERP básico: pedidos, contas a pagar/receber, estoque.
create table if not exists pedidos (
  id bigint generated always as identity primary key,
  loja_id bigint references lojas(id),
  cliente_id bigint references clientes(id),
  produto_id bigint references produtos(id),
  canal text default '',
  valor numeric default 0,
  comissao numeric default 0,
  estado text default 'novo',              -- novo|confirmado|enviado|entregue|cancelado
  dados jsonb default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
create table if not exists contas (
  id bigint generated always as identity primary key,
  tipo text not null,                      -- pagar | receber
  descricao text not null,
  valor numeric not null default 0,
  vencimento date,
  estado text default 'aberta',            -- aberta | paga | recebida | cancelada
  dados jsonb default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
create table if not exists estoque (
  id bigint generated always as identity primary key,
  produto_id bigint references produtos(id),
  local text default 'principal',
  quantidade numeric default 0,
  minimo numeric default 0,
  dados jsonb default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);

-- Contenção: registro de bloqueios, causa estudada e lição.
create table if not exists contencao_registros (
  id bigint generated always as identity primary key,
  canal_id bigint references canais(id),
  ocorrido_em timestamptz default now(),
  o_que_aconteceu text default '',
  mensagem_plataforma text default '',
  causa text default '',                   -- volume|repeticao|conteudo|denuncia|dado_inconsistente|automacao|conta_nova_rapida
  correcao text default '',
  licao text default '',
  dados jsonb default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);

-- v0.2.0: sincronização de catálogo e estado real dos adaptadores.
alter table produtos add column if not exists origem_id text;
alter table produtos add column if not exists sincronizado_em timestamptz;
create unique index if not exists produtos_fonte_origem_idx
  on produtos (fonte, origem_id) where origem_id is not null;
alter table canais add column if not exists adaptador text default '';
alter table canais add column if not exists leitura boolean default false;
alter table canais add column if not exists escrita boolean default false;
alter table canais add column if not exists ultima_sincronizacao timestamptz;
create table if not exists sincronizacoes (
  id bigint generated always as identity primary key,
  fonte text not null,
  estado text default 'ok',
  resumo jsonb default '{}'::jsonb,
  criado_em timestamptz default now()
);

create unique index if not exists publicacao_canais_unico_idx
  on publicacao_canais (publicacao_id, canal_id);
