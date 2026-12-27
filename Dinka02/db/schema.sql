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

-- v0.3.0: categorias de todas as lojas + Inbox concentrador.
create table if not exists categorias (id bigint generated always as identity primary key, fonte text not null, origem_id text not null, nome text not null, departamento text default '', loja_id bigint references lojas(id), ativo boolean default true, dados jsonb default '{}'::jsonb, criado_em timestamptz default now(), atualizado_em timestamptz default now(), unique (fonte, origem_id));
-- Dinka02 — Inbox concentrador (trecho de schema, idempotente).
-- Rodar DEPOIS de db/schema.sql (usa a tabela canais já existente).
-- Concentra contatos/conversas de WhatsApp, Facebook, Instagram, e-mail
-- e importações (CSV/vCard/Motos) num lugar só.
-- Travas de contenção gravadas no desenho:
--   * importar contato NÃO envia nada (não existe mensagem de saída
--     criada pela importação);
--   * rascunho aprovado fica 'aprovada_sem_enviar' enquanto não houver
--     adaptador de envio ligado — o sistema nunca finge envio;
--   * idempotência por índices únicos: o mesmo contato/mensagem que
--     chega duas vezes (webhook repetido, importação repetida) não duplica.
-- Segredos NÃO moram aqui: token do webhook e afins ficam nos secrets
-- do Worker / tabela configurar, nunca nestas tabelas.

-- Contato único por pessoa, venha de onde vier. Dedupe por telefone e
-- e-mail normalizados (telefone só dígitos com DDI, e-mail minúsculo)
-- e por canal + identificador externo (wa_id do WhatsApp, PSID etc.).
create table if not exists inbox_contatos (
  id bigint generated always as identity primary key,
  nome text default '',
  canal text not null default 'manual',   -- whatsapp|facebook|instagram|email|manual|motos|marketplace
  identificador_externo text,             -- wa_id, PSID, id na origem (nunca senha/token)
  telefone text default '',               -- normalizado: só dígitos, com DDI (ex.: 5511987654321)
  email text default '',                  -- normalizado: minúsculo, sem espaços
  origem text default '',                 -- csv|vcard|motos|whatsapp_webhook|manual
  dados jsonb default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
create unique index if not exists inbox_contatos_canal_externo_idx
  on inbox_contatos (canal, identificador_externo)
  where identificador_externo is not null and identificador_externo <> '';
create unique index if not exists inbox_contatos_telefone_idx
  on inbox_contatos (telefone) where telefone <> '';
create unique index if not exists inbox_contatos_email_idx
  on inbox_contatos (email) where email <> '';
create index if not exists inbox_contatos_nome_idx
  on inbox_contatos (lower(nome));

-- Uma conversa por contato em cada canal. canal_id aponta para a conta
-- concreta em `canais` (ex.: WhatsApp Casa Prática principal/reserva);
-- é de lá que sai o estado "conectado ou não" — sem linha vinculada e
-- com escrita em canais, nada é enviado.
create table if not exists inbox_conversas (
  id bigint generated always as identity primary key,
  contato_id bigint not null references inbox_contatos(id) on delete cascade,
  canal text not null default 'manual',   -- whatsapp|facebook|instagram|email|manual|...
  canal_id bigint references canais(id) on delete set null,
  identificador_externo text,             -- thread/wa_id da conversa no canal
  estado text default 'aberta'
    check (estado in ('aberta','aguardando','respondida','arquivada','bloqueada')),
  nao_lidas integer default 0,
  ultima_mensagem_em timestamptz,
  ultima_mensagem_resumo text default '',
  dados jsonb default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
create unique index if not exists inbox_conversas_canal_externo_idx
  on inbox_conversas (canal, identificador_externo)
  where identificador_externo is not null and identificador_externo <> '';
create index if not exists inbox_conversas_contato_idx
  on inbox_conversas (contato_id);
create index if not exists inbox_conversas_canal_estado_idx
  on inbox_conversas (canal, estado, ultima_mensagem_em desc);

-- Mensagens de entrada (recebidas) e de saída (rascunho -> aprovada).
-- Saída nasce 'rascunho'; aprovar leva a 'aprovada_sem_enviar' (nunca
-- 'enviada' sem adaptador real confirmando). external_id é o id da
-- mensagem no canal (wamid... no WhatsApp): canal + external_id único
-- torna o webhook idempotente.
create table if not exists inbox_mensagens (
  id bigint generated always as identity primary key,
  conversa_id bigint not null references inbox_conversas(id) on delete cascade,
  contato_id bigint references inbox_contatos(id) on delete set null,
  canal text not null default 'manual',
  external_id text,                       -- id no canal (ex.: wamid do WhatsApp)
  direcao text not null default 'entrada'
    check (direcao in ('entrada','saida')),
  estado text default 'recebida'
    check (estado in ('recebida','rascunho','aprovada_sem_enviar',
                      'rejeitada','enviada','entregue','lida','erro')),
  autor text default '',                  -- contato|renato|sistema
  texto text default '',
  tipo text default 'text',               -- text|image|audio|button|interactive|...
  modelo_id bigint,                       -- FK adicionada abaixo (inbox_modelos)
  aprovada_em timestamptz,
  aprovada_por text default '',
  rejeitada_motivo text default '',
  dados jsonb default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
create unique index if not exists inbox_mensagens_canal_externo_idx
  on inbox_mensagens (canal, external_id)
  where external_id is not null and external_id <> '';
create index if not exists inbox_mensagens_conversa_idx
  on inbox_mensagens (conversa_id, criado_em);
create index if not exists inbox_mensagens_estado_idx
  on inbox_mensagens (estado, direcao);

-- Modelos de resposta (texto reutilizável, com {{nome}} etc.).
-- Modelo não envia nada: só preenche um rascunho, que ainda passa
-- pela validação de contenção e pela aprovação do Renato.
create table if not exists inbox_modelos (
  id bigint generated always as identity primary key,
  nome text not null,
  canal text default '',                  -- '' = serve para todos os canais
  texto text not null,
  ativo boolean default true,
  dados jsonb default '{}'::jsonb,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
create unique index if not exists inbox_modelos_nome_canal_idx
  on inbox_modelos (nome, canal);

-- Etiquetas para organizar conversas/contatos (ex.: lead, paga-na-entrega).
create table if not exists inbox_etiquetas (
  id bigint generated always as identity primary key,
  nome text not null,
  cor text default '',
  descricao text default '',
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
create unique index if not exists inbox_etiquetas_nome_idx
  on inbox_etiquetas (lower(nome));

-- Ligações etiqueta <-> conversa e etiqueta <-> contato.
create table if not exists inbox_conversa_etiquetas (
  conversa_id bigint not null references inbox_conversas(id) on delete cascade,
  etiqueta_id bigint not null references inbox_etiquetas(id) on delete cascade,
  criado_em timestamptz default now(),
  primary key (conversa_id, etiqueta_id)
);
create table if not exists inbox_contato_etiquetas (
  contato_id bigint not null references inbox_contatos(id) on delete cascade,
  etiqueta_id bigint not null references inbox_etiquetas(id) on delete cascade,
  criado_em timestamptz default now(),
  primary key (contato_id, etiqueta_id)
);

-- FK do modelo usado no rascunho (depois que inbox_modelos existe).
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'inbox_mensagens_modelo_fk'
  ) then
    alter table inbox_mensagens
      add constraint inbox_mensagens_modelo_fk
      foreign key (modelo_id) references inbox_modelos(id) on delete set null;
  end if;
end $$;

-- Auditoria de importação: prova do que entrou e de que nada foi
-- enviado (importação é cadastro, não disparo — regra anti-massa).
create table if not exists inbox_importacoes (
  id bigint generated always as identity primary key,
  formato text not null,                  -- csv|vcard|motos
  total_recebidos integer default 0,
  novos integer default 0,
  atualizados integer default 0,
  duplicados integer default 0,
  ignorados integer default 0,
  enviados integer default 0,             -- sempre 0 nesta etapa
  dados jsonb default '{}'::jsonb,
  criado_em timestamptz default now()
);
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

-- Gestão absorvida do Dinka01 (v0.5.0): ver db/gestao.sql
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

-- Absorção final do Dinka01 (v0.6.0): ver db/conta.sql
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

-- Anúncios nos marketplaces (fila com aprovação; ver db/anuncios-marketplace.sql)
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
