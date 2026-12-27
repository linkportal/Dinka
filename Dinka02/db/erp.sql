-- Dinka02 — ERP/CRM (trecho de schema, idempotente).
-- Rodar DEPOIS de db/schema.sql e db/inbox.sql.
-- Conferido contra db/schema.sql: `pedidos` já existe com loja_id,
-- cliente_id, produto_id, canal, valor, comissao, estado, dados,
-- criado_em, atualizado_em — faltam só fonte/origem_id (chave de
-- sincronização, mesmo padrão de produtos/categorias) e
-- sincronizado_em. `compras` não existia. Nada é apagado aqui.
-- Segredos NÃO moram aqui: ficam nos secrets do Worker / configurar.

-- Pedidos vindos de outra loja (ex.: Motos03 order_headers) entram
-- com fonte+origem_id e upsert idempotente; pedido manual fica com
-- origem_id null e não colide (índice único parcial, igual produtos).
alter table pedidos add column if not exists fonte text default '';
alter table pedidos add column if not exists origem_id text;
alter table pedidos add column if not exists dados jsonb default '{}'::jsonb;
alter table pedidos add column if not exists sincronizado_em timestamptz;
create unique index if not exists pedidos_fonte_origem_idx
  on pedidos (fonte, origem_id) where origem_id is not null;
create index if not exists pedidos_estado_idx
  on pedidos (estado, criado_em desc);
create index if not exists pedidos_cliente_origem_idx
  on pedidos ((dados->>'cliente_origem_id'))
  where dados->>'cliente_origem_id' is not null;

-- Compras (ex.: Motos03 purchase_orders): uma linha por compra da
-- origem, upsert por fonte+origem_id. Item/fornecedor detalhado vai
-- em dados (sem dado pessoal além do nome do fornecedor/cliente).
create table if not exists compras (
  id bigint generated always as identity primary key,
  fonte text not null default '',          -- motos03 | manual | fornecedor
  origem_id text,                          -- id na origem (null = manual)
  fornecedor text default '',
  estado text default 'pedida',            -- rascunho|pedida|parcial|recebida|cancelada
  valor numeric default 0,
  prevista_em timestamptz,                 -- previsão de entrega na origem
  recebida_em timestamptz,                 -- recebimento na origem, se houver
  dados jsonb default '{}'::jsonb,
  sincronizado_em timestamptz,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now(),
  unique (fonte, origem_id)
);
create index if not exists compras_estado_idx
  on compras (estado, criado_em desc);
create index if not exists compras_fornecedor_idx
  on compras (lower(fornecedor));

-- Estoque baixo lê produtos.dados->>'stock' (gravado pelo catálogo);
-- índice parcial acelera a consulta sem tabela nova.
create index if not exists produtos_estoque_idx
  on produtos (((dados->>'stock')::numeric))
  where dados->>'stock' ~ '^-?[0-9]+(\.[0-9]+)?$';
