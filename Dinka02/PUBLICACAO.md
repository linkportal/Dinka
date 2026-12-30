# Dinka02 — publicado (26/12/2026, v0.1.0)

- **Site/API**: https://dinka02-api.linkportal.workers.dev
  (`/api/versao` 0.1.0, `/api/health` neon conectado,
  `/api/resumo` só Admin, página com todas as telas).
- **Banco**: projeto Neon `dinka02` (`curly-violet-02663822`),
  banco `dinka02`, `configurar` A–F preenchida criptografada,
  `db/schema.sql` + `db/seed.sql` aplicados: 4 lojas, 14 canais
  (6 redes sociais Casa Prática, 4 marketplaces, 4 sites),
  3 produtos, 1 publicação teste aguardando aprovação.
- **Worker** `dinka02-api` publicado com secrets `DATABASE_URL` e
  `ADMIN_TOKEN` lidos internamente da configurar (token D, Aplicar);
  nenhum valor em arquivo, chat ou cartão.
- **GitHub**: `linkportal/Dinka`, pasta `Dinka02/` (raiz/Dinka01
  intocados).
- **VFP05**: projeto Dinka02 id 32, 5 objetos, deploy/espaços/
  segredos configurada (prompt original em `PROMPT-ORIGINAL.md`;
  API 1.10.4 recusa o campo).

## Republicar (um lote por plataforma)

1. `node ferramentas/gerar-worker.cjs` regenera `worker.js`.
2. Publicar `worker.js` como Worker `dinka02-api` e reaplicar os
   secrets pelo botão "Aplicar nas plataformas" do Admin
   (lê A/B/D/E da configurar internamente).
3. Push único da pasta para `linkportal/Dinka` em `Dinka02/`.

## Depois de publicado

- Renato aprova a publicação teste no Orquestrador (nada posta sozinho).
- Contas Casa Prática: criação com dados dele, aquecimento, vínculo.
- Sites Wix 2/3/4: cadastrar endereços reais em Canais.

## v0.2.0 (27/12/2026)

- Worker publicado preservando secrets, com service binding
  `API_MOTOS03` para a motos03-api (sincronização de catálogo).
- Banco: colunas de origem/sincronização, adaptador/leitura/escrita
  nos canais, tabela `sincronizacoes`, unicidade da fila.
- Catálogo sincronizado: 85 produtos Motos03 + 2 Logzz verificados
  (87 no total, 84 ativos). Checkout Progressiva antigo 404: sem
  preço até link novo conferido.
- Canais: 17 (ML, Shopee só leitura, Nuvemshop, Bling, Wix,
  invista.top, olxshop, Wix 3/4 a cadastrar).
- CRM/ERP: contagens reais Motos 23 pedidos, 132 contatos,
  13 channel_sites, sem dado pessoal copiado.
- Testes 14/14. Nada postado; Casa Prática a criar.

## v0.3.0 (27/12/2026)
- Adaptadores de canal migrados p/ motos03-api v0.4.0/Neon (ML, Nuvemshop, Bling OAuth, Wix, Shopee leitura): recadastro de credencial criptografada e teste de conexão na tela Marketplaces. Sem credencial válida: estado real sem_credencial com a falta exata por canal (channel_sites: 13 registros, 0 credenciais).
- Produtos+categorias de todas as lojas sincronizados: 99 produtos (Motos03 85/82 ativos, Kaiross01 12, Logzz 2, InvistaTop01 0) e 54 categorias (45+7+2+0). Tela Produtos com filtro por loja/categoria.
- Inbox concentrador: contatos/conversas/modelos/etiquetas, importação CSV/vCard, rascunho com aprovação (aprovada_sem_enviar), webhook WhatsApp oficial pronto. 132 contatos do CRM Motos importados (96 sem telefone/e-mail), 132 conversas. WhatsApp oficial falta número/Meta/token.

## v0.4.0 (27/12/2026)
- Categorias órfãs corrigidas na origem: motos03-api 0.4.1 ação
  `corrigir_categorias_orfas` — 21 itens (19 Eletrônicos e
  Acessórios nova categoria id 182, 2 Casas/imoveis), órfãos 0,
  46 categorias Motos. Catálogo Dinka ressincronizado: 99 produtos,
  55 categorias.
- Progressiva: checkout antigo segue 404 (reconferido 27/12);
  gerar link novo exige conta Logzz logada no navegador — sem preço
  até checkout ao vivo conferido.
- ERP real: 23 pedidos e 10 compras do Motos03 sincronizados
  (lista/detalhe/estoque/compras/resumo), CRM funil dos 132
  contatos do Inbox. Rotas /api/dinka02/erp/* e /crm/funil.
- Publicações: calendário semanal, fila por canal e métricas
  manuais por publicação (tela Calendário e Métricas).
- Inbox: deduplicar, enriquecer do CRM (só preenche vazio; 1
  telefone duplicado real bloqueou enriquecimento do segundo
  contato), filtro por etiqueta, 6 modelos WhatsApp padrão semeados.
- Testes 66/66 (14+10+16+8+12+6). Worker publicado preservando
  secrets + binding API_MOTOS03; rotas novas 401 sem token Admin.

## v0.4.1 (27/12/2026)
- Conferência Logzz: Progressiva oferta principal R$ 150
  (1 unidade, frete grátis, paga na entrega), comissão
  R$ 67,50 (45%), checkout novo conferido ao vivo; alternativas
  18/07 R$ 170/R$ 76,50 sem garantia e R$ 198/R$ 89,10 com
  garantia em dados.ofertas_alternativas.
- OAMERICAN FIT afiliação ativa (sem oferta conferida, não
  anunciar); Macaquinho DivaSlim aguardando produtor desde
  16/12, inativo. Catálogo: 101 produtos (4 Logzz).
- Testes 66/66. Worker publicado preservando secrets + binding.

## v0.5.0 (27/12/2026) — Gestão absorvida do Dinka01 + Worker sem "-api"
- Worker novo `dinka02` em https://dinka02.linkportal.workers.dev
  (site+API, health neon conectado, binding API_MOTOS03 preservado,
  secrets A/B da configurar). Rota antiga `dinka02-api` desligada
  depois da verificação verde (nenhum Worker dependia dela por
  binding; script e secrets preservados, reversível).
- Absorvido do Dinka01 o que faltava: **Financeiro** (transações
  receita/despesa, saldo, pendentes, despesas por categoria, saldo
  por conta, CSV), **Importações** (identificador, fornecedor,
  origem/porto, valor+impostos=custo total, etapas
  trânsito/alfândega/liberado/entregue), **Assistente IA**
  (respostas calculadas sobre números reais), **Auditoria**
  (registro das ações de gestão, CSV) e **Backup JSON** sem
  configurar/credenciais. Tabelas `financeiro_transacoes`,
  `importacoes`, `auditoria` (db/gestao.sql, DDL idempotente na API).
- Não absorvido (fica no Dinka01): usuários/perfis/sessões próprios,
  marca personalizável, atalhos/notificações, CRUD manual completo
  de vendas/compras/produtos/categorias/contatos (o Dinka02 já tem
  catálogo sincronizado, ERP real e Inbox/CRM), revisão/409 do
  estado inteiro e fallback localStorage.
- Testes 86/86 (14+10+12+20 gestão+8+16+6). Ao vivo: financeiro,
  importação, assistente, backup e auditoria criados/lidos/apagados
  (teste), sem token 401.
- Republicar: `node ferramentas/gerar-worker.cjs &&
  node ferramentas/publicar.cjs` (lê A/B/D/E da configurar por dentro).

## v0.5.1 (27/12/2026) — Fechamento da absorção InvistaTop01/Logzz02
- Catálogo (`api/catalogo.cjs`) não chama mais nenhum "-api" dessas
  lojas: InvistaTop01 em
  https://invistatop01.linkportal.workers.dev/api/properties e base
  do Logzz02 https://logzz02.linkportal.workers.dev (só verificados,
  sem catálogo público).
- Sincronização ao vivo verde: 109 produtos (Motos03 85, Kaiross01
  12, Logzz 4, **InvistaTop01 8 imóveis exemplos, 8 ativos**) e 61
  categorias (46+7+4+4; Invista: residential 3, logistics 2,
  commercial 2, premium 1). Conferido também em
  `/api/dados/produtos` e `/api/dados/categorias`.
- Correções que a sincronização exigiu: upsert em lote
  (`jsonb_to_recordset`, um por tabela/fonte — linha a linha
  estourava o limite de subrequests do Worker), DDL de categorias
  um comando por vez (Neon prepared statement) e service bindings
  `API_KAIROSS01`/`API_INVISTATOP01` além do `API_MOTOS03` (fetch
  entre workers.dev da mesma conta responde 404).
- Worker `dinka02` 0.5.1 publicado preservando secrets A/B e
  bindings; health neon conectado. Testes 86/86.
- Sem nada depender (nenhum dos 12 Workers com service binding para
  ele; Dinka02 lendo o sem "-api"), a rota workers.dev do
  `invistatop01-api` foi **desligada** igual ao `dinka02-api`:
  script e secrets preservados, reversível (404 código 1042 na rota
  antiga). Healths verdes depois: `invistatop01` 0.3.0 neon
  conectado (8 imóveis em `/api/properties`) e `dinka02` 0.5.1 neon
  conectado.
- Republicar/sincronizar: `node ferramentas/gerar-worker.cjs &&
  node ferramentas/publicar.cjs --sincronizar` (lê A/B/D/E da
  configurar por dentro; `--desligar-invistatop01-api` repete a
  conferência de dependências antes de desligar a rota).

## v0.6.0 (27/12/2026) — Absorção final do Dinka01
- **Usuários/sessões**: login seguro PBKDF2-SHA256 (WebCrypto), cookie
  HttpOnly 7 dias, sessão guardada só como hash, CSRF em escrita por
  cookie, perfis admin/usuario, CRUD de usuários só Admin, hash nunca
  sai na API. **Sem senha padrão**: primeiro administrador nasce em
  `POST /api/dinka02/redefinir-senha` com o token Admin (letra A) e a
  senha que o Renato definir na tela "Marca, Usuários e Atalhos"
  (ao vivo: 0 usuários — pendência dele).
- **Marca/settings**: `GET /api/dinka02/marca` público (nome, sigla,
  slogan, cores validadas), escrita Admin; settings com lista fechada
  (marca/geral/notificacoes, segredo recusado) em `preferencias`.
- **Atalhos/notificações**: atalhos por usuário (token Admin = global),
  notificações com não-lidas/marcar lidas; venda/compra manual gera
  notificação. Tabelas `usuarios`, `sessoes`, `preferencias`,
  `notificacoes` (db/conta.sql, DDL idempotente na API).
- **CRUD manual** vendas/compras/categorias/contatos sobre
  pedidos/compras/categorias/inbox_contatos com fonte/origem `manual`:
  sincronizado de loja não é editado/excluído aqui (409), compra
  recebida soma estoque uma única vez, contato duplicado (telefone/
  e-mail) barrado. Telas novas no menu; rotas antigas intactas.
- Testes 139 (86 + 46 conta + 7 genérica do trabalho paralelo da API
  genérica/objetos, também nesta versão). Worker `dinka02` 0.6.0
  publicado preservando secrets A/B e bindings; ao vivo: health neon
  conectado, marca pública 200, usuários/login/manual sem token 401,
  CRUD manual e notificação criados/lidos/apagados (teste), produtos
  públicos 109.
- Republicar: `node ferramentas/gerar-worker.cjs &&
  node ferramentas/publicar.cjs` (lê A/B/D/E da configurar por dentro).

## v0.7.0 (27/12/2026) — Olhinho, acesso direto e interruptor de produção
Padrão novo para todos os projetos (framework-renato/docs/PADRAO.md):
olhinho mostrar/ocultar em todo campo de senha; botão "Acesso direto
(desenvolvimento)" sem senha enquanto desenvolve; interruptor
"Desenvolvimento acabou / produção" no Admin — ligado, o acesso
direto some e a senha/token é exigida. Interruptor só muda com token
Admin (letra A) ou login de administrador; salvar chave, aplicar,
redefinir senha e gerenciar usuários continuam exigindo token/senha
real mesmo em desenvolvimento. Modo persistido na `configurar`
(`MODO_PRODUCAO`, desligado por padrão). Acesso direto no topo da página; interruptor na tela Admin Configurações. Republicar: `node ferramentas/gerar-worker.cjs && node ferramentas/publicar.cjs`.

## v0.7.1 (27/12/2026) — Post editável e fim do falso "demonstração"
Defeito: sem passe de acesso direto, a leitura de `publicacoes`
respondia 401 e a tela caía em "demonstração local", barrando
aprovar/agendar com mensagem errada na nuvem. Correção: em
desenvolvimento (interruptor de produção desligado) a tela pede o
acesso direto sozinha e renova em 401 — sem token manual; em
produção nada é pedido e senha/token seguem exigidos. Erro de
leitura com banco no ar nunca mais vira demonstração. Novo:
"Ver e ajustar" em Publicações e clique no título no Calendário
abrem detalhe editável (produto, título, texto, texto por canal,
preço, link, canais, data) com Salvar ajustes/Aprovar/Agendar/
Rejeitar; editar aprovada devolve para aguardando aprovação.
Rotas `GET /api/publicacoes/:id` e `POST /api/publicacoes/:id/editar`.
Fila Casa Prática da semana registrada aguardando aprovação
(apresentação sem link, Aspirador, Progressiva), sem postar.

## v0.8.0 (27/12/2026) — Assistente de credenciais, modelos por produto e relatório semanal
- **Assistente de credenciais marketplaces** (`api/marketplaces.cjs`,
  tela Marketplaces): passo a passo por canal (Mercado Livre,
  Nuvemshop, Bling OAuth com link de autorização após o Client ID,
  Wix, Shopee somente leitura), **um campo por vez** com "onde pegar"
  em português simples e olhinho. Cada campo salvo fica cifrado
  AES-256-GCM na `configurar` do Dinka02 (chave interna do
  assistente) e **nunca volta para a tela**; ao completar, o sistema
  envia para a motos03-api guardar cifrado em `channel_sites` e
  apaga o temporário. Estado real e "Testar conexão" vêm da
  motos03-api (`/api/canais/estado`, channel-sync). A tela não pede
  mais o token do Motos03: `publicar.cjs` grava o secret
  `MOTOS_ADMIN_TOKEN` lido por dentro da configurar do Neon motos.
  Rotas `GET /api/dinka02/marketplaces/estado`,
  `POST .../campo|testar|limpar` (Admin; acesso direto em
  desenvolvimento, senha/token em produção).
- **Modelos de resposta por produto** (Inbox): Aspirador e
  Progressiva com textos próprios sem promessa irreal, semeados do
  catálogo (`POST /api/inbox/modelos/produto-padrao`, idempotente) e
  modelos gerados para qualquer produto do catálogo
  (`GET /api/inbox/modelos/produto/:id`). Preço/link/condição entram
  por variável do catálogo conferido; produto sem preço/link (ex.:
  OAMERICAN FIT) mostra a falta exata e não vira texto de venda.
  Prévia (`POST /api/inbox/modelos/preview`) não grava nem envia;
  rascunho com modelo+produto valida o preço contra o catálogo e
  nasce aguardando aprovação, um contato por vez (sem massa).
- **Relatório semanal** (`api/relatorio.cjs`, tela própria e
  `GET /api/dinka02/relatorio/semanal?inicio=`): semana atual
  segunda–domingo (São Paulo), pedidos do ERP por estado/fonte/canal
  com valor/comissão registrados, publicações e métricas manuais da
  semana, comissões Logzz conhecidas por venda (Aspirador R$ 56,00,
  Progressiva R$ 67,50) como referência e comissão Logzz da semana
  só de pedido registrado — sem venda registrada, R$ 0 registrado,
  nenhuma venda inventada.
- Testes: 23 novos (`test/teste-v080.cjs`) + suíte existente verde.
  Republicar: `node ferramentas/gerar-worker.cjs &&
  node ferramentas/publicar.cjs` (preserva secrets/bindings e grava
  MOTOS_ADMIN_TOKEN por dentro).

## v0.9.0 (27/12/2026) — Backup completo padrão Motos03
- Módulo reutilizável do framework `api/backup.cjs` (`criarBackup`),
  copiado idêntico do framework-renato: exporta **todas** as tabelas
  de dados do Neon dinka02, menos `configurar` (chaves A–F) e
  credenciais (`sessoes` fora; colunas senha/hash/token fora,
  inclusive em JSONB). Antes o backup herdado do Dinka01 exportava
  só 6 tabelas com colunas parciais e não restaurava.
- Rotas Admin (acesso direto em desenvolvimento; produção exige
  token): `GET /api/dinka02/backup/export`,
  `POST /api/dinka02/backup/import` (upsert por id, nunca apaga,
  sequência reajustada), `GET /api/dinka02/backup/diagnose` (só
  contagens), `GET /api/dinka02/backup/estado` (aviso de 7 dias).
- Tela **Backup**: baixar BD (.json), baixar código (.zip do GitHub
  `linkportal/Dinka`), restaurar arquivo, aviso de backup vencido e
  contagens por tabela. Pacote completo guardado na máquina do
  Renato em `_Bak/backup-completo-2026-12-27/` (BD, zip,
  COMO-RESTAURAR.md, MANIFESTO com SHA-256).
- Testes: `test/teste-backup.cjs` (26) + framework
  `test/teste-backup.cjs`.

## 1.0.0 — Gestão das Lojas (absorção Admin Motos03, 27/12/2026)

- Tela **Gestão das Lojas**: produtos/categorias/variações/SKU/imagens/preços/estoque/descrições + todas as tabelas (pedidos, clientes, compras, financeiro, canais), escrevendo na origem Neon motos via binding API_MOTOS03.
- Espelho completo `espelho_motos`: 52 tabelas, 995 registros sincronizados em 5 partes; credencial nunca entra no espelho.
- CRUD testado ao vivo criar/editar/excluir produto, categoria e contato sem lixo.
- Admin do Motos03 desativado com redirect /admin* → Dinka02 (reversível, ADMIN_ATIVO); vitrine e-motos.net.br continua vendendo.

## v1.2.0 (27/12/2026) — Uso diário: o que faltava vs Admin Motos03

Comparação com o Admin Motos03 (~45 rotas). Já existia no Dinka02:
produtos/categorias/variações/SKU/imagens (Gestão, escrevendo na
origem), pedidos/clientes/compras/financeiro/canais (tabelas da
Gestão + ERP/CRM/Inbox), cupons/promoções/blog/vídeos/concorrentes/
indicações/impostos/custos (tabelas espelhadas editáveis na Gestão),
financeiro, backup, deploy/configurações A–F, marketplaces com
assistente de credenciais. Faltava a camada de uso diário:

- **Dashboard de indicadores** (`GET /api/dinka02/dashboard`):
  produtos ativos/total, sem estoque + estoque baixo, valor em
  estoque, pedidos abertos, vendas/comissão registradas 7/30 dias,
  a receber/pagar, financeiro do mês, publicações aguardando,
  conversas abertas, canais vinculados; bloco "Precisa de atenção",
  estoque crítico (10 menores) e **atalhos rápidos**. Número sem
  registro = —, nada inventado.
- **Produtos** (catálogo unificado): busca por texto, filtro
  fonte/categoria/ativo/estoque (alerta/sem/baixo/com/sem-info),
  ordenação nome/preço/estoque/recentes, seleção com **edição em
  massa** (preço %, preço fixo, estoque fixo/somar, categoria,
  ativar/desativar — `POST /api/dinka02/produtos-dia/massa`),
  **duplicar** (cópia inativa, fonte manual), **exportar CSV**
  filtrado e **importar CSV** (`id;nome;categoria;preco;comissao;
  fonte;estoque;ativo;link_checkout;condicao`, atualiza por id ou
  nome+fonte sem duplicar), selos de alerta de estoque.
  Aviso na tela: massa no catálogo; produto sincronizado volta ao
  valor da origem na próxima sincronização — vitrine se ajusta na
  Gestão das Lojas.
- **Gestão das Lojas (Motos03)**: mesmos filtros/ordenação/alertas
  sobre a lista da origem, seleção + massa **na origem** (preço %/
  fixo, estoque fixo/somar, ativar/desativar, até 100, um a um com
  progresso e erros nomeados), duplicar como rascunho (sem
  variações/SKU), exportar CSV filtrado e importar CSV na origem
  (id atualiza nome/preço/estoque; sem id cria rascunho; até 100).
- **Gestão Kaiross01/Logzz02/InvistaTop01**: busca, filtro de
  estoque, ordenação, alertas, seleção + massa na origem com o
  campo certo de cada loja (Kaiross centavos, Logzz preco/estoque,
  Invista total_value; estoque em massa de imóvel recusado com
  motivo), duplicar inativo e exportar CSV.

Ainda falta (próximas rodadas, não fingido): telas próprias de
impostos, custos/margem, prospecção de fornecedores, cupons/
promoções/blog/vídeos/SEO/indicações/posts/concorrentes (hoje só
tabela genérica na Gestão), lembretes de cliente, tarefas CRM com
tela própria e gráficos no dashboard. Testes: 19 novos
(`test/teste-produtos-dia.cjs`) + suíte completa verde (inclusive
`teste-generica`, que comparava versão fixa 1.0.0 e já estava
vermelho na 1.1.0 — agora compara com o package.json).
Republicar: `node ferramentas/gerar-worker.cjs &&
node ferramentas/publicar.cjs` (preserva secrets/bindings; a
verificação confere dashboard/produtos-dia ao vivo, só leitura).

## v1.4.0 (28/12/2026) — Menus reutilizáveis + lojas/marketplaces
- **Objetos novos no framework-renato (0.3.0)**: `objetos/MenuLateral.cjs`
  (submenu por assunto recolhível, busca sem acento, grupo da tela
  ativa abre sozinho — Dinka01 + Motos03 AdminLayout) e
  `objetos/MenuSuperior.cjs` (caminho Grupo › Tela + área "Meus
  atalhos" editável: adicionar/remover/reordenar arrastando), com
  métodos próprios e testes (`test/teste-menus.cjs`).
- **Aplicado no Dinka02**: menu lateral em 6 assuntos (Principal,
  Lojas e Marketplaces, Motos03, Operação, Publicações e
  Atendimento, Sistema) com busca e grupos recolhíveis guardados no
  navegador; barra superior com caminho da tela e **Meus atalhos**
  editável no topo (+ Adicionar, ×, arrastar chip p/ reordenar,
  arrastar tela do menu p/ virar atalho), persistente por
  usuário/global via `/api/dinka02/atalhos` (sem login guarda neste
  navegador e diz isso). Atalho agora aceita **todas as 30 telas**
  (antes 17; Gestão/telas Motos03 eram recusadas).
- Correção: o cabeçalho não tinha os ids que o script procurava
  (`marca-nome`, `usuario-atual`, `botao-notificacoes`) e a abertura
  inicial/atalhos morriam no erro — barra superior nova resolve.
- **Credenciais**: `marketplaces/estado` traz `resumo` honesto
  (conectados só com teste confirmado; ao vivo 0 de 8 registros,
  todos `sem_credencial`), `proximo_passo` único com botão na tela
  e progresso de campos obrigatórios por canal.
- **Anúncios**: contadores da fila, busca/filtro na tela,
  `POST /anuncios/revalidar-todos` (conferir fila contra o catálogo;
  aprovação que quebrou volta p/ fila) e
  `POST /anuncios/enviar-aprovacao-todos` (só rascunhos válidos;
  não aprova nem envia — trava intacta). Fila ao vivo: 0 anúncios.
- **Lojas**: painel de saúde da gestão absorvida (binding/token
  reais de Kaiross01/Logzz02/InvistaTop01, falta exata se faltar).
- Testes: 6 novos (`test/teste-v140.cjs`) + suíte completa verde;
  Worker publicado preservando secrets/bindings, verificação ao
  vivo no `ferramentas/publicar.cjs` (resumo, fila, atalhos 30 telas
  ida-e-volta sem mudar a lista, menus na página).

## 1.5.0 — Canais e Contenção separados (28/12/2026)
Menu lateral: **Canais** (inventário de todos, isolado por loja) e
**Contenção** (assistente passo a passo por canal: e-mail, Facebook
conta+Página, Instagram, TikTok, YouTube, WhatsApp opcional).
Casa Prática registrada como loja isolada (id 5), canais a_criar com
checklist; sem CNPJ/CPF, sem gastar, só e-mail é opção válida,
chip virtual só com segundo fator e risco registrado. Automação
prepara tudo; dado real/senha/código são cliques do Renato. Piloto
escritório virtual Paperclip/Habblaud dentro do Dinka02 com papéis
e trava de aprovação; nada instalado pago, nada postado.

## 1.6.0 — Inventário das 13 lojas + Casa Prática controlada (29/12/2026)
Inventário declarado pelo Renato registrado em `lojas.dados.inventario13`
(`api/inventario-lojas.cjs`, rotas `GET /api/dinka02/inventario-lojas` e
`POST /api/dinka02/inventario-lojas/registrar`, idempotente, sem apagar):
1–7 departamentos ainda juntos no Motos03 (Moto elétrica, Bike elétrica
e convencional, Calçados, Joias, Íntimos, Imóveis/Investir em imóveis,
Empilhadeiras/Logística e armazém), 8–11 Wix (invista.top,
olxshop.net.br, Wix 3 (vazia), Wix 4 (vazia)), 12 Kaiross01 (ainda sem
nada; papel provável fornecedor/API de produtos), 13 Casa Prática
(vende produtos da plataforma Logzz02 — origem só interna, nome da
plataforma fora da vitrine — com site próprio
https://casapratica01.linkportal.workers.dev/). Motos03, Logzz02
(plataforma/fornecedor interna, URL atualizada p/ logzz02 worker) e
InvistaTop01 seguem como sistemas relacionados, sem contar nas 13 e
sem duplicar (Kaiross01 id 2 e Casa Prática id 5 reaproveitados).
Tela Lojas agrupada por origem (7+4+1+1) com botão de registrar;
Dashboard conta 13. Canais: novo "Casa Prática — Site" (id 26) com o
link casapratica01 no lugar do endereço antigo da página de vendas,
caixa do site na Contenção, canais Wix ligados às lojas 8–11, redes da
Casa Prática ligadas à loja 5 — Facebook segue `em_recurso`
(checkpoint 29/12), intocado. Gestão das Lojas ganhou Casa Prática
(`casapratica01`): lê produtos do catálogo público do site quando ele
estiver no ar; enquanto não (site ainda 404 e Worker casapratica01
inexistente na conta em 29/12), espelho/catálogo com a reserva
verificada Aspirador R$139,99 + Progressiva R$150
(`reserva_verificada`), sincronização idempotente pronta. Salvar na
origem dela espera o Admin do site + secret `CASAPRATICA_ADMIN_TOKEN`;
binding `API_CASAPRATICA01` entra na publicação quando o Worker
existir (publicar.cjs confere e avisa). Catálogo unificado com fonte
`casapratica01`: sincronização 111 produtos/63 categorias. Testes:
novo `teste-inventario-lojas.cjs` + suíte completa verde. Worker
1.6.0 publicado preservando secrets/bindings; registro rodado 2x ao
vivo sem duplicar (16 linhas em lojas = 13 + 3 relacionados).

## 1.6.1 — Casa Prática vinculada de verdade (29/12/2026)
Site casapratica01 0.1.0 no ar (Neon próprio `casapratica01`,
`jolly-river-13455558`, banco `casapratica01`, configurar A–F 6/6;
`/api/dados/produtos` público com Aspirador R$139,99 e Progressiva
R$150,00). Republicado o Dinka02 1.6.1 com binding
`API_CASAPRATICA01` e secret `CASAPRATICA_ADMIN_TOKEN` lido por
dentro da configurar dela (banco corrigido de `neondb` p/
`casapratica01` no publicar/gestão; nenhum valor em chat/log).
Registro do inventário rodado 1x na publicação: canal "Casa
Prática — Site" (id 26) virou `vinculado` (site HTTP 200 via
binding), Facebook Casa Prática segue `em_recurso` intocado.
Gestão das Lojas → Casa Prática sincronizada da origem real
(2 produtos, sem `reserva_verificada`; espelho preserva
slug/descricao/frete_gratis/pagamento/checkout_url/ordem) e
salvar na origem traduz os campos da gestão p/ o schema real
(`dadosParaOrigemCasaPratica`; tela: modelo novo, duplicar com
slug `-copia`, massa ativar/desativar em `ativo`, estoque em massa
recusado com motivo). Catálogo unificado sincronizado da origem
real (fonte `casapratica01` 2 produtos reais; reserva antiga sai
na sincronização, origem_id = slug; total segue 111 produtos).
Teste ao vivo na publicação sem resíduo: produto de teste inativo
criado (id 3), editado, lido e apagado na origem; depois 2
produtos na Gestão e na vitrine pública. Suíte completa verde
(20 arquivos de teste). Republicar: `node
ferramentas/gerar-worker.cjs && node ferramentas/publicar.cjs`
(a verificação confere binding/token, canal vinculado, Facebook
em_recurso, origem real e escrita sem resíduo).

## 1.7.0 — Absorção do Admin Casa Prática na Gestão (30/12/2026)
Gestão das Lojas → Casa Prática completa, no padrão do Motos03 e
**sem desativar o Admin do casapratica01** (segue no ar): assuntos
**Produtos** (`produtos`), **Configurações** (`loja_config`),
**Margem** (`margem_produtos`) e **Pedidos** (`pedidos_casa`)
escrevendo na origem pela API genérica existente
(`/api/dados/:tabela`, binding `API_CASAPRATICA01` + secret
`CASAPRATICA_ADMIN_TOKEN`), espelho em `espelho_outras_lojas`.
Produto em formulário de campos com **código do produto** e
**margem** visíveis na lista (margem de `margem_produtos` por
slug/nome; "falta cadastrar"/"sem margem cadastrada" quando vazio);
Configurações/Margem/Pedidos em CRUD genérico de campos
(`montarCrud` generalizado com adaptador/origem/identidade por
id|chave|slug), sem JSON cru. `loja_config` não leva valor de
chave sensível p/ espelho/tela; `configurar` (chaves A–F) fora da
gestão. Sincronização parcial nomeia a tabela que faltar sem
travar as demais.
Publicado: health 1.7.0 neon conectado. Sincronização ao vivo da
origem casapratica01 0.7.0: produtos=3 (Aspirador R$139,99,
Progressiva R$150, Barbeador R$159), loja_config=1,
margem_produtos=3. Escrita teste reversível sem resíduo provada
na publicação: produto inativo criado/editado/apagado, margem
dele criada/apagada, configuração regravada com o mesmo valor;
contagens antes=depois e catálogo unificado com os 3 reais.
**Pendências da origem (não do Dinka02)**: `pedidos_casa` ainda
não existe no banco do casapratica01 ("Tabela sem colunas no
banco: pedidos_casa") — sincronização nomeia a falta e a
verificação de publicação reprova nesse ponto até a tabela ser
criada lá; e `produtos` ainda não tem coluna
`codigo_produto`/`codigo_logzz`, então o código aparece na tela
mas salvar avisa que não gravou (nunca finge). Testes:
gestao-outras 30 (9 novos Casa), suíte completa verde.

## 1.7.1 — Código Casa Prática pelo caminho certo (30/12/2026)
Correção da pendência da 1.7.0: o código real mora na
`configurar` do casapratica01 (`CODIGO_LOGZZ_<curto>`), nunca em
coluna de `produtos`. Gestão Casa Prática agora lê
`AdminCasa.produtos` via binding `API_CASAPRATICA01` + secret
`CASAPRATICA_ADMIN_TOKEN` e mostra só o estado sem valor —
**"Código cadastrado ✓"** / falta cadastrar (campo da tela nasce
vazio: "Código Logzz novo, só cole se for trocar"); código colado
é testado e salvo na origem por `Api.salvarCodigo` (recusado =
422 e nada do produto é salvo; vazio mantém o atual), sem enviar
`codigo_produto`/`codigo_logzz` p/ a tabela. Margem por join
`margem_produtos` × produto pelo slug curto
(aspirador/progressiva/barbeador): afiliado margem = comissão
(Aspirador R$56/40%, Progressiva R$67,50/45%); próprio sem custo
levantado (Barbeador) mostra "margem a levantar". Sincronização
garante `pedidos_casa` criada na origem via `AdminCasa.pedidos`
antes da leitura.
Publicado: health 1.7.1 neon conectado. Sincronização ao vivo
completa, sem erros: produtos=3, loja_config=1,
margem_produtos=3, pedidos_casa=0 — **os 3 códigos cadastrados
✓** (aspirador/progressiva/barbeador, estado sem valor).
Escrita reversível provada sem resíduo: produto inativo de teste
criado (id 14, codigo_configurado=false), editado, lido e
apagado; margem dele criada/apagada; configuração regravada com
o mesmo valor; contagens antes=depois e catálogo unificado com
os 3 reais. Salvar código em si é coberto em teste unitário
(fake de `Api.salvarCodigo`: aceito salva sem coluna, recusado
422 com produto intacto) — código falso não é testado em produto
real. Testes: gestao-outras 36, suíte completa verde (20
arquivos).
