# Dinka01 — publicado (27/12/2026, v1.1.0)

- **Site/API**: https://dinka01.linkportal.workers.dev
  (`/api/versao` 1.1.0, `/api/health` neon conectado com contagens,
  login próprio, página fiel ao local).
- **Banco**: projeto Neon `dinka01` (`sparkling-star-44795216`),
  banco `dinka01`, `configurar` A–F preenchida criptografada
  (A gerada, B deste banco, C/D/E copiados da configurar do
  Dinka02, F pasta `_Bak` local).
- **Migração**: SQLite local `data/nexo.db` (+WAL) copiado do
  Servidor e migrado preservando ids: 79 registros em 12 coleções,
  1 usuário, 16 auditorias, revisão 6. Sessões não migradas.
  Usuário com senha padrão antiga marcado `senha_precisa_trocar`:
  a senha antiga não vale na nuvem; redefinir com token Admin (A)
  em `POST /api/redefinir-senha`.
- **Worker** `dinka01` publicado com secrets `DATABASE_URL` e
  `ADMIN_TOKEN`; "Aplicar nas plataformas" testado (HTTP 200).
- **Local intacto**: `C:\Dados\OneDrive\Codigo\MeuCodigo\Dinka\Dinka01`
  porta 3123, nada apagado. README/login locais corrigidos (sem
  credencial padrão); `ecosystem.config.js` local ainda aponta a
  pasta antiga porque o Windows não deixa editar `.js` — a correção
  está neste repositório (nome `dinka01`, pasta `Dinka\Dinka01`,
  script `api/servidor.cjs`).
- **GitHub**: `linkportal/Dinka`, pasta `Dinka01/`.

## Republicar
`node ferramentas/gerar-worker.cjs && node ferramentas/migrar-e-publicar.cjs`
(idempotente; relê a configurar, republica e verifica ao vivo).
