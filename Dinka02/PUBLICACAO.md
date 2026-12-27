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
