# Dinka01 — publicado (27/12/2026, v1.2.0)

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

## v1.2.0 (27/12/2026) — Olhinho, acesso direto e interruptor de produção
Padrão novo para todos os projetos (framework-renato/docs/PADRAO.md):
olhinho mostrar/ocultar em todo campo de senha; botão "Acesso direto
(desenvolvimento)" sem senha enquanto desenvolve; interruptor
"Desenvolvimento acabou / produção" no Admin — ligado, o acesso
direto some e a senha/token é exigida. Interruptor só muda com token
Admin (letra A) ou login de administrador; salvar chave, aplicar,
redefinir senha e gerenciar usuários continuam exigindo token/senha
real mesmo em desenvolvimento. Modo persistido na `configurar`
(`MODO_PRODUCAO`, desligado por padrão). Acesso direto na tela de login; interruptor na tela Chaves A–F. Republicar sem remigrar: `node ferramentas/gerar-worker.cjs && node ferramentas/publicar.cjs`.
