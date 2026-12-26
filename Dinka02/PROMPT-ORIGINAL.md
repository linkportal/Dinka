# Dinka02 — prompt original (revisão 1, 26/12/2026)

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
