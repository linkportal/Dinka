# Dinka02 — orquestração de lojas, marketplaces e publicações

Projeto novo do Renato (26/12/2026), **sem mexer no Dinka01** (antes
Nexo). Referência de mercado investigada: dinka.com / aidinka.com —
ecossistema "tudo em um" (ERP, CRM, marketplaces, logística, fiscal,
marketing). O Dinka02 faz **melhor no que importa para o Renato**, sem
copiar código nem marca de ninguém:

- **Orquestrador de Publicações único**: uma publicação nasce uma vez e
  é adaptada por canal (Facebook, Instagram, TikTok, YouTube, WhatsApp,
  e-mail, marketplaces, sites tipo Wix), com agenda, fila e estado por
  rede. Nos exemplos, rede social é módulo solto; aqui é o centro.
- **Trava de aprovação**: nada é postado sem aprovação do Renato — a
  máquina de estados nem permite o caminho. Mesmo aprovado, o sistema
  só prepara o pacote por canal (`preparada_sem_postar`); postar exige
  canal vinculado + aprovação por canal.
- **Contenção integrada**: canal principal/reserva, conta nova aquece
  sem link de venda, preço da publicação = preço do checkout, promessa
  proibida barrada, bloqueio registrado com causa e lição.
- **As 13 lojas dele no centro** (inventário 29/12/2026: 7
  departamentos ainda juntos no Motos03, 4 sites Wix, Kaiross01 como
  provável fornecedor/API e Casa Prática com site próprio
  casapratica01 vendendo produtos da plataforma interna Logzz02;
  Motos03/Logzz02/InvistaTop01 são os sistemas relacionados):
  promover produtos das próprias lojas; fontes substituíveis.

## Telas

Dashboard (indicadores do dia, alertas de estoque/aprovação/conta, atalhos rápidos) · Lojas · Marketplaces (assistente de credenciais passo a passo, um campo por vez cifrado) · Produtos (busca/filtro/ordenação, edição em massa preço/estoque, duplicar, importar/exportar CSV, alertas de estoque baixo; Gestão das Lojas com o mesmo escrevendo na origem) · CRM (funil) · ERP
(pedidos/compras/estoque reais) · **Financeiro** · **Importações** ·
**Assistente IA** · **Auditoria** (absorvidos do Dinka01 na v0.5.0) ·
**Vendas e Compras (manual)** (CRUD manual de vendas/compras/categorias/
contatos) · **Marca, Usuários e Atalhos** (login PBKDF2 sem senha padrão,
marca/settings, atalhos, notificações — absorção final do Dinka01 na
v0.6.0; primeiro usuário nasce com o token Admin e a senha que o Renato
definir) ·
**Orquestrador de Publicações** · Calendário e Métricas · Inbox (modelos de resposta por produto, preço/link do catálogo) · **Relatório semanal** (vendas/comissões registradas, sem inventar) ·
**Backup** (v0.9.0, padrão Motos03: todas as tabelas de dados menos
configurar/credenciais, restaurar por id sem apagar, diagnose de
contagens, aviso de 7 dias, baixar código .zip do GitHub) ·
Canais e Contenção (Casa Prática com site casapratica01, marketplaces, 4 sites tipo Wix) ·
**Gestão das Lojas → Casa Prática completa (v1.7.0; código
v1.7.1)**: Admin dela absorvido nos assuntos
Produtos/Configurações/Margem/Pedidos (tabelas
`produtos`/`loja_config`/`margem_produtos`/`pedidos_casa` da
origem casapratica01), estado do código sem valor ("Código
cadastrado ✓", lido de `AdminCasa.produtos`; código novo salvo
por `Api.salvarCodigo` da origem, nunca coluna de `produtos`) e
margem por join visíveis, formulários em campos sem JSON cru,
salvar escreve na origem — Admin do casapratica01 segue no ar,
não desativado ·
Admin Configurações A–F (uma chave por vez, "Onde pegar", valor nunca
exibido). Erro fica fixo e copiável; sucesso some em 6 segundos.

Site/API: https://dinka02.linkportal.workers.dev (Worker `dinka02`,
sem "-api"; a rota antiga `dinka02-api` foi desligada na v0.5.0,
script preservado).

Cada objeto da tela chama a API pelos próprios métodos
(`ObjetoLojas.listar()`, `ObjetoPublicacoes.preparar()`...), padrão VFP.

## Rodar local

```bash
node api/servidor.cjs   # http://localhost:3412  (Admin em /admin)
node test/teste.cjs     # 11 testes, sem banco e sem postar nada
```

Sem `DATABASE_URL` no ambiente, o site abre em **demonstração local**
com os dados do seed marcados na tela: nada é gravado, nada é postado.

## Arquitetura (padrão Renato)

- Cloudflare Worker (`worker.js`, gerado por
  `ferramentas/gerar-worker.cjs`) + Neon Postgres próprio do projeto.
- Framework comum embutido em `api/` (`nucleo`, `configurar`, `neon`,
  `acesso`, `generica`, `backup`)
  + `api/orquestrador.cjs` (lógica pura, testável) + `api/dinka02.cjs`
  (rotas próprias). Leitura pública só de lojas/canais/produtos;
  escrita só Admin; tabela `configurar` bloqueada na API genérica.
- Banco: `db/schema.sql` + `db/seed.sql` (lojas, canais Casa Prática
  a criar, marketplaces, 4 sites, produtos verificados, publicação
  teste preparada aguardando aprovação).
- Código no GitHub `linkportal/Dinka` (pasta `Dinka02/`), sem tocar no
  que já existe lá. Publicação: ver `PUBLICACAO.md`.
- Espaço Muse "Dinka02": conteúdo pronto em `ESPACO-DINKA02.md`.
- Prompt original: `PROMPT-ORIGINAL.md` (revisão 1).

- Padrão de venda (30/12/2026): afiliado primeiro em todos os produtos;
  produto próprio só com conta fechada acima da comissão. Comparação
  interna no Admin da loja, nunca na vitrine.
