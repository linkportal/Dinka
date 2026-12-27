# Dinka01 — Orquestração Comercial (antes Nexo)

Painel único de e-commerce, marketplaces, dropship e importações,
criado localmente (porta **3123**, SQLite `data/nexo.db`) e publicado
na nuvem em 27/12/2026 **sem apagar o local**.

- **Nuvem**: Worker Cloudflare `dinka01`
  (https://dinka01.linkportal.workers.dev) — site + API no mesmo
  endereço, banco **Neon Postgres próprio** (projeto `dinka01`),
  dados migrados do SQLite preservando os ids.
- **Local**: mesma tela/API em `api/servidor.cjs` (porta 3123)
  contra o mesmo Neon; o servidor SQLite original segue em
  `server/` como legado histórico.
- **Configurações A–F**: tela **Sistema → Chaves A–F**; cada chave
  salva sozinha, criptografada na tabela `configurar` deste projeto,
  valor nunca exibido; botão "Aplicar nas plataformas" grava os
  secrets do Worker por dentro.

## Primeiro acesso na nuvem (importante)

A senha antiga do computador **não vale na nuvem** (era a senha
padrão de fábrica; ela foi removida do código, do README e da tela
de login, e o usuário migrado ficou marcado para trocar). A nova
senha é definida com o token Admin (letra A):

```
POST /api/redefinir-senha   (header X-Admin-Token: <letra A>)
{ "email": "...", "nova_senha": "..." }   // mínimo 8 caracteres
```

Depois disso o login normal funciona, e a troca de senha fica em
**Configurações → Minha conta**. Não existe mais nenhuma senha
padrão neste projeto — nem no legado local: lá, o primeiro admin só
nasce se `DINKA01_ADMIN_EMAIL` e `DINKA01_ADMIN_SENHA` estiverem no
ambiente.

## Rodar local

```bash
node api/servidor.cjs     # http://localhost:3123 (DATABASE_URL no ambiente)
node test/teste.cjs       # testes sem banco real
node ferramentas/gerar-worker.cjs   # regenera worker.js
```

No Windows: `iniciar-servidor.bat` (PM2, `ecosystem.config.js`
apontando para `C:\Dados\OneDrive\Codigo\MeuCodigo\Dinka\Dinka01`,
processo `dinka01`) e `gerenciar.bat`.

## Arquitetura

- `api/dinka01.cjs` — rotas da nuvem (login/sessão PBKDF2, bootstrap,
  state com revisão e 409, reset, auditoria, usuários, redefinir
  senha com token Admin, health/versão).
- `api/neon.cjs` + `api/configurar.cjs` — framework comum do Renato.
- `db/schema.sql` — schema Neon (configurar, meta, records, users,
  sessions, audit), espelho do SQLite para preservar ids.
- `index.html`, `login.html`, `css/`, `js/`, `shared/seed.js` — a
  interface original, fiel, com a tela nova de Chaves A–F.
- `server/` — servidor SQLite original (legado), já sem senha padrão.
- `worker.js` — gerado; publicar é passo separado (ver PUBLICACAO.md).

## Módulos

Início (KPIs e gráficos), Produtos, Categorias, Pedidos de venda,
Pedidos de compra (recebimento atualiza estoque), Contatos/CRM,
Inbox unificado, Lojas e canais, Marketplaces, Importações,
Financeiro, Assistente IA (respostas calculadas sobre os dados),
Configurações (marca, atalhos, usuários, backup JSON), Auditoria
(admin) e Chaves A–F.

Integrações com marketplaces e a IA são simulações locais sobre os
dados cadastrados — nenhum número é inventado como se fosse real.
