# Guia — Gestão das Lojas e Produtos no Dinka02

Para Renato · 27/12/2026 · Dinka02 v1.2.0
Endereço: https://dinka02.linkportal.workers.dev

Em desenvolvimento, a tela abre com **acesso direto sem senha**. Quando você ligar
“desenvolvimento acabou / produção” no Admin, passa a pedir senha/token.

> Regra de ouro: **Produtos** é o catálogo unificado de todas as lojas (vitrine do
> orquestrador). **Gestão das Lojas** é onde se mexe na loja de verdade — salvar ali
> escreve na origem (banco da loja) e a vitrine atualiza. Ajuste de preço/estoque
> que vale para vender se faz na Gestão.

---

## 1) Tela Produtos — catálogo de todas as lojas juntas

Menu **Produtos**. Aqui aparecem os 109 produtos sincronizados (Motos03, Kaiross01,
Logzz02 e imóveis do InvistaTop01) com foto, nome, categoria, preço, estoque e estado.

**Como usar no dia a dia**

1. **Buscar**: digite parte do nome na caixa de busca.
2. **Filtrar**: por loja/fonte, categoria, ativo/inativo e estoque
   (em alerta, sem estoque, estoque baixo, com estoque, sem informação).
   Produto com selo de alerta está sem estoque ou com estoque baixo.
3. **Ordenar**: nome, preço, estoque ou mais recentes.
4. **Selecionar vários** (caixinhas na lista) para **edição em massa**:
   preço em % (ex.: +10% ou −5%), preço fixo, estoque fixo ou somar ao estoque,
   trocar categoria, ativar/desativar.
5. **Duplicar**: cria cópia inativa para você ajustar sem mexer no original.
6. **Exportar CSV**: baixa a lista filtrada (abre no Excel).
7. **Importar CSV**: colunas
   `id;nome;categoria;preco;comissao;fonte;estoque;ativo;link_checkout;condicao`.
   Com `id` atualiza; sem `id`, casa por nome+fonte sem duplicar.

⚠️ Aviso que a própria tela mostra: edição em massa aqui mexe no **catálogo do
Dinka02**. Produto sincronizado volta ao valor da origem na próxima sincronização.
Para mudar o preço que o cliente vê na loja, use a Gestão das Lojas (abaixo).

**Sincronizar o catálogo**: botão **“Sincronizar produtos e categorias de todas as
lojas”**. Traz o que mudou nas lojas para o catálogo. Não apaga nada.

---

## 2) Tela Gestão das Lojas — mexer na loja de verdade

Menu **Gestão das Lojas**. No topo, o seletor **Loja**: Motos03, Kaiross01, Logzz02
ou InvistaTop01 (imóveis). Salvar aqui **escreve na origem**; a vitrine
(e-motos.net.br e as outras) continua vendendo e mostra o novo valor.

### 2.1 Sincronizar tudo da origem

Botão **“Sincronizar tudo da origem”** — traz todas as tabelas da loja para o
espelho do Dinka02 (no Motos03: 52 tabelas, 995 registros). Use depois de mexer
no Admin antigo da loja, para o Dinka02 enxergar o estado atual. A linha acima do
botão mostra quantas tabelas/registros o espelho tem.

### 2.2 Ver e ajustar um produto (Motos03)

1. Na lista **Produtos**, busque pelo nome ou use filtros/ordenação.
2. Clique **“Ver e ajustar”** no produto. Abre o detalhe com foto grande.
3. Campos que você pode mudar:
   - **Nome** e **Referência/SKU**
   - **Departamento** (moto, bike, calçados, joias, íntimos, imóveis, empilhadeiras…)
   - **ID da categoria** (o número aparece na lista de Categorias logo abaixo)
   - **Preço**, **Preço com desconto** e **Desconto ligado** (sim/não)
   - **Estoque** e **Estado** (active = vendendo, draft = rascunho, inactive = fora)
   - **Descrição**
   - **Imagens**: uma URL por linha; a primeira é a foto principal
   - **Variações (JSON)** e **SKUs (JSON)**: lista técnica das variações
     (cor/tamanho etc.) e dos SKUs — mexa só se souber o formato; salvar sem
     tocar preserva como está
4. **“Salvar produto na origem”** grava e a vitrine atualiza.
   **“Excluir produto”** apaga na origem (pede confirmação).

**Novo produto**: botão **“Novo produto”**, preencha e salve. Nasce como rascunho
se você deixar o Estado em `draft`; mude para `active` quando estiver pronto.

**Edição em massa na origem**: selecione vários produtos e aplique preço em %,
preço fixo, estoque fixo/somar ou ativar/desativar — aqui grava na loja de
verdade (até 100 por vez, com progresso e erro nomeado se algum falhar).
**Duplicar** cria rascunho sem variações/SKU. **Exportar/Importar CSV** também
funcionam na origem: com `id` atualiza nome/preço/estoque; sem `id` cria rascunho.

### 2.3 Categorias

Abaixo dos produtos fica a lista **Categorias** com nome, departamento e ordem.

- **Editar**: carrega no formulário; ajuste nome/departamento/ordem e
  **“Salvar categoria”**.
- **Nova**: preencha o formulário vazio e salve.
- **Excluir**: pede confirmação; produtos da categoria ficam sem categoria
  (não são apagados).

### 2.4 Todas as tabelas da loja

Pedidos, clientes, compras, financeiro, canais, fornecedores, cupons, blog,
vídeos e o resto: escolha a tabela no seletor, busque, clique **“Ver registros”**
e **“Ver e ajustar”** no registro. O registro abre em texto (JSON) editável;
**“Salvar na origem”** grava, **“Excluir na origem”** apaga com confirmação.
Credencial de canal não aparece aqui — tem tela própria em Marketplaces.

### 2.5 Outras lojas (Kaiross01, Logzz02, InvistaTop01)

Mesmo caminho pelo seletor de loja: buscar, filtrar estoque, ordenar, selecionar
para massa na origem, duplicar inativo, exportar CSV e **“Ver e ajustar”** em cada
produto/imóvel. Cada loja usa seu campo certo (Kaiross em centavos por dentro,
Logzz preço/estoque, Invista valor do imóvel).

### 2.6 Casa Prática completa (v1.7.0; código v1.7.1)

Seletor de loja → **Casa Prática**. Quatro assuntos, tudo escrevendo na
origem (site casapratica01 0.7.0); o Admin do casapratica01 continua no
ar, nada foi desativado:

- **Produtos** (`produtos`): lista com **Código do produto** só como
  estado — **“Código cadastrado ✓”** ou “falta cadastrar” (o valor
  mora na `configurar` do casapratica01 e nunca aparece aqui; estado
  lido de `AdminCasa.produtos` via binding+secret) — e **Margem**
  (join com `margem_produtos` pelo slug curto; próprio sem custo
  levantado mostra “margem a levantar”). “Ver e ajustar” abre
  formulário em campos (nome, slug, categoria, preço, frete,
  pagamento, checkout, imagem, ordem, ativo) com campo “Código Logzz
  novo” vazio: colar um código testa e salva na origem por
  `Api.salvarCodigo` (recusado = nada salvo); vazio mantém o atual.
  Código nunca é coluna da tabela `produtos`.
- **Configurações** (`loja_config`): configuração da loja em campos,
  sem JSON cru. Chave com cara de segredo não mostra o valor.
- **Margem** (`margem_produtos`): margem/comissão por produto em
  campos (slug/código, comissão % e R$, margem % e R$, custo) —
  comparação interna, nunca aparece na vitrine.
- **Pedidos** (`pedidos_casa`): pedidos em campos; ajustar o estado
  grava na origem.

“Sincronizar tudo da origem” traz as 4 tabelas; se alguma ainda não
existir na origem, a tela nomeia a falta e sincroniza o resto.

---

## 3) Marketplaces — publicar produto

Menu **Marketplaces**:

1. **Assistente de credenciais**: um canal por vez (Mercado Livre, Nuvemshop,
   Bling, Wix; Shopee é só leitura), um campo por vez com “onde pegar” e olhinho
   na senha. Salva cifrado e testa a conexão. Hoje nenhum canal está conectado —
   a tela diz exatamente o que falta em cada um.
2. **Preparar anúncio**: escolha produto e canal; o sistema valida título, preço
   igual ao da origem, estoque, imagens e categoria (Mercado Livre exige
   categoria do ML; Bling exige SKU).
3. **Fila com aprovação**: rascunho → aguardando sua aprovação → aprovado.
   Nada sai sem você aprovar. Editar depois de aprovado volta para rascunho.
4. Sem credencial, o anúncio aprovado fica **“pronto sem credencial”** dizendo a
   falta exata — nunca finge que publicou.

---

## 4) Dashboard — o resumo do dia

Menu **Dashboard**: produtos ativos, sem estoque e estoque baixo, valor em
estoque, pedidos abertos, vendas/comissões de 7/30 dias, a receber/pagar,
publicações aguardando aprovação e conversas abertas. O bloco
**“Precisa de atenção”** junta o que pede ação, e os cartões são clicáveis
para ir direto à tela.

---

## O que ainda falta no Dinka02 (comparado ao Admin do Motos03)

Telas próprias de impostos, custos/margem, prospecção de fornecedores,
cupons/promoções/blog/vídeos/SEO/indicações/posts/concorrentes (hoje acessíveis
como tabela editável na Gestão, sem tela desenhada), lembretes de cliente,
tarefas CRM com tela própria e gráficos no dashboard. O Admin do Motos03 foi
reativado para você continuar usando enquanto essas telas são absorvidas.
