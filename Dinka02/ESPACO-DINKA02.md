# Espaço Muse: Dinka02

> Conteúdo pronto para criar o Espaço "Dinka02" (a criação do Espaço
> em si não está disponível para o subagente que construiu; o agente
> principal cria com este conteúdo).

## O que é

Orquestração das lojas, marketplaces, CRM, ERP e publicações do
Renato num lugar só. Projeto novo (26/12/2026), sem mexer no Dinka01
(antes Nexo). Promove os produtos das lojas dele (Motos03 no centro;
Kaiross01, Logzz02, InvistaTop01) e prepara publicações para redes
sociais Casa Prática, marketplaces vinculados e 4 sites tipo Wix.

## Regras fixas

- **Nada é postado sem aprovação do Renato.** Aprovado, o sistema só
  prepara o pacote por canal; postar exige canal vinculado e aprovação
  por canal.
- Contenção integrada: principal/reserva, conta nova aquece sem link,
  preço = checkout, bloqueio com causa estudada e lição registrada.
- Casa Prática: criação das contas com dados reais do Renato, clique
  dele; senha/código nunca no chat.
- Padrão: Cloudflare Worker + Neon próprio, configurar A–F, Admin
  escreve, objeto chama a API, escritas em lote.

## Estado (26/12/2026, v0.1.0)

- Site + API completos e testados local (11 testes): dashboard, lojas,
  marketplaces, produtos, CRM, ERP básico, Orquestrador de
  Publicações, Canais e Contenção, Admin A–F.
- Código em `~/workspace/projetos/Dinka02`; destino GitHub
  `linkportal/Dinka` pasta `Dinka02/`.
- Publicação teste preparada (apresentação Casa Prática, sem link),
  aguardando aprovação — nada postado.
- **Publicado 26/12/2026**: https://dinka02-api.linkportal.workers.dev
  (versão 0.1.0, health neon conectado, resumo só Admin). Banco Neon
  `dinka02` (`curly-violet-02663822`) com schema+seed: 4 lojas,
  14 canais, 3 produtos, publicação teste aguardando aprovação.
  Código em `linkportal/Dinka` pasta `Dinka02/`. Detalhe em
  `PUBLICACAO.md`.
- VFP05: projeto registrado com os 5 objetos e prompt original
  (id 32; prompt original recusado pela API 1.10.4, fica em PROMPT-ORIGINAL.md).

## Próximos passos

1. Renato cria as contas Casa Prática (Facebook primeiro), aquece e
   aprova a publicação teste no Orquestrador.
2. Cadastrar endereços reais dos sites Wix 2, 3 e 4.
3. Vincular marketplaces (Mercado Livre; Shopee só com estoque
   próprio pequeno e CNPJ) quando for vender por lá.

## Estado (27/12/2026, v0.5.0)
- Site/API: https://dinka02.linkportal.workers.dev (Worker `dinka02`;
  rota `dinka02-api` desligada, script preservado).
- Gestão absorvida do Dinka01: Financeiro, Importações, Assistente
  IA, Auditoria e Backup JSON, com telas e rotas só Admin.
- Dinka01 também na nuvem: https://dinka01.linkportal.workers.dev
  (Neon próprio, ids do SQLite preservados, local intacto na 3123).

## Estado (27/12/2026, v0.5.1)
- Fechamento da absorção: catálogo lê InvistaTop01 sem "-api"
  (https://invistatop01.linkportal.workers.dev/api/properties) e a
  base do Logzz02 também sem "-api". Sincronizado ao vivo: 109
  produtos e 61 categorias, com os **8 imóveis exemplos** do
  InvistaTop01 ativos no Dinka02.
- Rota `invistatop01-api` desligada (script/secrets preservados,
  reversível), igual ao `dinka02-api`. Healths: dinka02 0.5.1 e
  invistatop01 0.3.0, neon conectado. Testes 86/86.
- Bindings do Worker dinka02: API_MOTOS03, API_KAIROSS01 e
  API_INVISTATOP01 (fetch entre workers.dev da mesma conta dá 404).
