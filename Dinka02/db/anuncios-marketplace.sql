-- Dinka02 — anúncios de produto nos marketplaces (fila com aprovação).
-- Idempotente. O módulo api/anuncios-marketplace.cjs também cria
-- esta tabela sozinho (garantirSchema); este arquivo é o registro.
-- Estados: rascunho|aguardando_aprovacao|aprovado|
-- pronto_sem_credencial|enviado|erro. Shopee somente leitura:
-- a validação bloqueia aprovação/envio (nunca publica).
create table if not exists anuncios_marketplace (
  id bigint generated always as identity primary key,
  produto_id bigint not null references produtos(id),
  canal text not null check (canal in
    ('mercadolivre','nuvemshop','bling','wix','shopee')),
  channel_site_id bigint,
  titulo text not null default '',
  descricao text not null default '',
  preco numeric,
  preco_origem numeric,
  estoque integer,
  categoria text not null default '',
  categoria_canal text not null default '',
  sku text not null default '',
  imagens jsonb not null default '[]'::jsonb,
  estado text not null default 'rascunho' check (estado in
    ('rascunho','aguardando_aprovacao','aprovado',
     'pronto_sem_credencial','enviado','erro')),
  validacao jsonb not null default '{}'::jsonb,
  falta jsonb not null default '[]'::jsonb,
  aprovado_em timestamptz,
  aprovado_por text not null default '',
  enviado_em timestamptz,
  anuncio_externo_id text not null default '',
  url_externa text not null default '',
  ultimo_erro text not null default '',
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now(),
  unique (produto_id, canal)
);
create index if not exists anuncios_marketplace_estado_idx
  on anuncios_marketplace (estado, canal);
