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
