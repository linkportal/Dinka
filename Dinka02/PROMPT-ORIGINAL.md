# Dinka02 — prompt original (revisão 4, 27/12/2026)

Novo projeto Dinka02, sem mexer no Dinka01 (antes Nexo). Espaço Muse
"Dinka02". Site completo de orquestração de lojas, marketplaces, CRM,
ERP e publicações, para promover os produtos das lojas do Renato
(ex.: Motos03). Referência de mercado: dinka.com e aidinka.com/app —
investigar sem copiar código nem marca. Desenvolver melhor que os
exemplos Motos03/Dinka.

Redes sociais e publicações ficam só num orquestrador: canais YouTube,
Instagram, Facebook, TikTok etc. preparados para a Casa Prática
(criação com os dados do Renato, clique dele), levando as publicações
às redes vinculadas. Por enquanto: marketplaces vinculados e 4 sites
tipo Wix (invista.top e outros 3).

Padrão: Cloudflare Worker + Neon (banco próprio), código no GitHub
linkportal/Dinka, configurar A–F, Admin escreve, cada objeto chama a
API pelos próprios métodos, contenção integrada, **sem postar sem
aprovação**, escritas em lote.

Telas: dashboard, lojas, marketplaces, produtos, CRM, ERP básico,
Orquestrador de Publicações (uma publicação, agenda, adaptação por
canal, fila, estado por rede, canais cadastrados Casa Prática /
marketplaces / sites, publicação teste preparada sem postar), Admin
Configurações A–F.

Registro no VFP05 com os 5 objetos iniciais (Conexão, Deploy, Espaços,
Segredos, Backup) e este prompt original.

Revisão 2 (27/12/2026, "continue"): produtos reais sincronizados
(Motos03 via motos03-api + Logzz verificado; Progressiva sem preço até
checkout novo conferido), fluxo de publicação completo até aprovação
(compor, aprovar/rejeitar com motivo, agendar, fila idempotente por
canal, contenção barrando no servidor), marketplaces com estado real
dos adaptadores (ML/Nuvemshop/Bling/Wix leem e escrevem no Motos03,
Shopee só leitura), 4 sites Wix com invista.top e olxshop, CRM/ERP
com contagens reais do Motos sem dado pessoal. Versão 0.2.0.

Revisão 4 (27/12/2026, "continue"): categorias órfãs corrigidas na
origem (motos03-api 0.4.1), ERP com pedidos/compras/estoque reais do
Motos03 e CRM funil dos 132 contatos, calendário semanal + fila por
canal + métricas manuais de publicação, Inbox com deduplicação,
enriquecimento do CRM, filtro por etiqueta e modelos WhatsApp.
Progressiva segue sem preço até link novo gerado na conta Logzz
logada e checkout conferido. Versão 0.4.0.

Conferência Logzz 27/12/2026: Progressiva Vegetal Creme oferta
principal 1 unidade R$ 150, frete grátis, paga na entrega,
comissão R$ 67,50 (45%), checkout conferido ao vivo
(entrega.logzz.com.br/pay/memknl6wl/nova-oferta--01-prog-sem-entrega-garantida-1907);
alternativas 18/07 sem garantia R$ 170/R$ 76,50 e com garantia
R$ 198/R$ 89,10 registradas como alternativas. OAMERICAN FIT
afiliação já ativa (não pendente), sem oferta conferida.
Macaquinho DivaSlim aguardando produtor desde 16/12. Versão 0.4.1.

Revisão 5 (27/12/2026): Dinka01 inventariado no Servidor, copiado,
migrado do SQLite para Neon próprio preservando ids e publicado como
Worker `dinka01`
(https://dinka01.linkportal.workers.dev), sem senha padrão na nuvem.
Do Dinka01 foram absorvidos no Dinka02 Financeiro, Importações,
Assistente IA, Auditoria e Backup JSON. Dinka02 publicado como
Worker `dinka02` (sem "-api") v0.5.0 e rota `dinka02-api` desligada
após verificação verde, sem apagar o script.
