-- Dinka02 — cadastro inicial (só fatos já confirmados; nada inventado).
-- Rodar depois do schema.sql, uma vez. Não duplica se rodar de novo
-- apenas se as tabelas estiverem vazias — confira antes de repetir.

insert into lojas (nome, tipo, url, plataforma, estado, observacao) values
  ('Motos03', 'loja_propria', 'https://e-motos.net.br', 'github-pages', 'ativa',
   'Loja principal; produtos promovidos pelo Dinka02. Código linkportal/Motos03.'),
  ('Kaiross01', 'loja_propria', 'https://kaiross01.linkportal.workers.dev', 'cloudflare', 'ativa',
   'Loja própria Pix (Asaas); checkout reserva da contenção.'),
  ('Logzz02', 'afiliado', 'https://linkportal.github.io/logzz/', 'logzz', 'ativa',
   'Venda afiliada paga na entrega, sem aparecer. Só o Renato vende por enquanto.'),
  ('InvistaTop01', 'vitrine', 'https://invista.top', 'wix', 'ativa',
   'Vitrine de imóveis no Wix; sistema próprio ligado ao Neon invista-top.');

-- Redes sociais: Casa Prática (nome aprovado 25/12/2026). Criação com os
-- dados reais do Renato, clique dele; depois aquecer sem link de venda.
insert into canais (nome, tipo, grupo, papel, estado, observacao) values
  ('Casa Prática — Facebook', 'facebook', 'redes_sociais', 'principal', 'a_criar',
   'Conta/Página nova com dados reais do Renato; conectar pelo Meta Accounts Center. 1º post apresentação sem link.'),
  ('Casa Prática — Instagram', 'instagram', 'redes_sociais', 'principal', 'a_criar',
   'Mesmo nome Casa Prática; bio e foto sem rosto do kit. Aquecer antes de vender.'),
  ('Casa Prática — TikTok', 'tiktok', 'redes_sociais', 'principal', 'a_criar',
   'Vídeo só com as mãos (vender sem aparecer). Aquecer antes de vender.'),
  ('Casa Prática — YouTube', 'youtube', 'redes_sociais', 'reserva', 'a_criar',
   'Canal de vídeos de uso dos produtos, sem aparecer.'),
  ('Casa Prática — WhatsApp', 'whatsapp', 'redes_sociais', 'principal', 'a_criar',
   'Número da loja: decisão aberta (eSIM/chip recomendado x virtual fixo). Nada comprar sem aprovação.'),
  ('Casa Prática — E-mail', 'email', 'redes_sociais', 'reserva', 'a_criar',
   'E-mail da loja separado do pessoal; criação e senha são do Renato.');

-- Marketplaces vinculados / a vincular
insert into canais (nome, tipo, grupo, papel, estado, observacao) values
  ('Logzz', 'marketplace', 'marketplaces', 'principal', 'vinculado',
   'Afiliado ativo: Aspirador, Progressiva Vegetal e OAMERICAN FIT. Macaquinho DivaSlim aguardando produtor desde 16/12. Cookie último clique 0 dia: reenviar link no mesmo dia.'),
  ('Mercado Livre', 'marketplace', 'marketplaces', 'principal', 'a_vincular',
   'Vincular conta quando for vender por lá; publicação só preparada até vincular.'),
  ('Shopee', 'marketplace', 'marketplaces', 'reserva', 'a_vincular',
   'Cadastro de loja existe, sem CNPJ de loja. Dropshipping sem estoque é proibido na Shopee Brasil: só com estoque próprio pequeno.'),
  ('Amazon', 'marketplace', 'marketplaces', 'reserva', 'a_vincular',
   'A vincular quando fizer sentido; nada postado sem aprovação.');

-- 4 sites tipo Wix (invista.top + 3 a cadastrar com os endereços reais)
insert into canais (nome, tipo, grupo, url, papel, estado, observacao) values
  ('invista.top (Wix)', 'site', 'sites', 'https://invista.top', 'principal', 'vinculado',
   'Vitrine Wix do InvistaTop01. Publicação preparada pelo orquestrador; colar/publicar é clique do Renato ou integração vinculada.'),
  ('Site Wix 2', 'site', 'sites', '', 'principal', 'a_cadastrar',
   'Cadastrar endereço real do segundo site tipo Wix.'),
  ('Site Wix 3', 'site', 'sites', '', 'reserva', 'a_cadastrar',
   'Cadastrar endereço real do terceiro site tipo Wix.'),
  ('Site Wix 4', 'site', 'sites', '', 'reserva', 'a_cadastrar',
   'Cadastrar endereço real do quarto site tipo Wix.');

-- Produtos com fato confirmado (preço/comissão só onde verificado)
insert into produtos (nome, categoria, preco, comissao, link_checkout, condicao, fonte, ativo) values
  ('Aspirador de Pó Portátil', 'casa', 139.99, 56.00,
   'https://entrega.logzz.com.br/pay/memgnygdg/oxnro-1-unidade',
   'frete grátis, paga na entrega', 'logzz', true),
  ('Progressiva Vegetal Creme', 'beleza', 150, 67.50,
   'https://entrega.logzz.com.br/pay/memknl6wl/nova-oferta--01-prog-sem-entrega-garantida-1907',
   '1 unidade, frete grátis, paga na entrega', 'logzz', true),
  ('Volt R1 (Motos03)', 'moto elétrica', null, null,
   'https://e-motos.net.br', '', 'motos03', true);

-- Publicação teste PREPARADA, sem postar: apresentação da Casa Prática,
-- sem link de venda (conta nova aquece). Aguarda aprovação do Renato.
insert into publicacoes
  (titulo, texto, categoria, hashtags, estado)
values
  ('Casa Prática chegou',
   'Oi! A Casa Prática é a nossa lojinha de utilidades para o dia a dia: produtos práticos, preço claro e pagamento na entrega quando disponível. Fica por aqui que vem coisa boa.',
   'casa utilidades', '["casapratica","utilidades","casa"]'::jsonb,
   'aguardando_aprovacao');
