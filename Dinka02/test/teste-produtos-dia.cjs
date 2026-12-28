// Testes v1.2.0 uso diário: dashboard, busca/filtro/ordenação,
// massa, duplicar, CSV e alertas — sem banco real (sql falso).
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const dia = require('../api/produtos-dia.cjs');

let passou = 0;
const ok = (nome, cond) => {
  assert(cond, nome); passou++; console.log('ok -', nome);
};

const PRODUTOS = [
  { id: 1, nome: 'Aspirador', categoria: 'casa', preco: 139.99,
    comissao: 56, fonte: 'logzz', ativo: true, dados: { stock: 3 } },
  { id: 2, nome: 'Volt R1', categoria: 'moto', preco: 29990,
    fonte: 'motos03', ativo: true, dados: { stock: 0 } },
  { id: 3, nome: 'Progressiva', categoria: 'beleza', preco: 150,
    comissao: 67.5, fonte: 'logzz', ativo: true, dados: {} },
  { id: 4, nome: 'Sem preço', categoria: '', preco: null,
    fonte: 'manual', ativo: true, dados: { estoque: 20 } },
  { id: 5, nome: 'Inativo', categoria: 'casa', preco: 10,
    fonte: 'manual', ativo: false, dados: { stock: 1 } },
];

ok('busca + fonte + ordenação preço crescente',
  dia.filtrarProdutos(PRODUTOS,
    { busca: 'a', fonte: 'logzz', ordenar: 'preco-asc' })
    .map((p) => p.nome).join() === 'Aspirador,Progressiva');
ok('filtro estoque em alerta pega baixo e sem estoque',
  dia.filtrarProdutos(PRODUTOS, { estoque: 'alerta',
    ordenar: 'estoque-asc' }).map((p) => p.id).join() === '2,5,1');
ok('filtro ativo/inativo e sem-info',
  dia.filtrarProdutos(PRODUTOS, { ativo: 'nao' }).length === 1 &&
  dia.filtrarProdutos(PRODUTOS, { estoque: 'sem-info' })[0].id === 3);
ok('alertas: contagens e valor em estoque',
  (() => { const a = dia.alertasDe(PRODUTOS);
    return a.total === 5 && a.ativos === 4 && a.sem_preco === 1 &&
      a.sem_estoque === 1 && a.estoque_baixo === 2 &&
      a.valor_estoque === Math.round((139.99 * 3 + 10 * 1) * 100) / 100;
  })());
ok('CSV exporta ; com decimal vírgula e reimporta igual',
  (() => {
    const csv = dia.gerarCsv(PRODUTOS.slice(0, 2));
    const { linhas } = dia.analisarCsv(csv);
    const p = dia.linhaCsvParaProduto(linhas[0]).produto;
    return csv.includes('139,99') && p.nome === 'Aspirador' &&
      p.preco === 139.99 && p.estoque === 3 && p.ativo === true;
  })());
ok('CSV aceita vírgula, aspas e ativo nao',
  (() => {
    const { linhas } = dia.analisarCsv(
      'nome,preco,ativo\n"Produto, X","10,50",nao\n');
    const p = dia.linhaCsvParaProduto(linhas[0]).produto;
    return p.nome === 'Produto, X' && p.ativo === false;
  })());
ok('linha CSV sem nome vira erro nomeado',
  /sem nome/.test(dia.linhaCsvParaProduto({ _linha: 7, nome: '' }).erro));

// --- Rotas com sql falso ---
const consultas = [];
let proximoId = 100;
const sqlFalso = async (env, q, params) => {
  consultas.push({ q, params });
  if (q.includes('from produtos order by id')) return PRODUTOS;
  if (q.includes('from pedidos')) return [{ total: 3, abertos: 1,
    semana: 2, valor_semana: '200', valor_30d: '500',
    comissao_30d: '80' }];
  if (q.includes('from contas')) return [{ a_receber: '90',
    a_pagar: '40', vencidas: 1 }];
  if (q.includes('financeiro_transacoes'))
    return [{ receitas_mes: '1000', despesas_mes: '250' }];
  if (q.includes('from publicacoes'))
    return [{ aguardando: 2, rascunhos: 1 }];
  if (q.includes('inbox_conversas'))
    return [{ conversas_abertas: 4, nao_lidas: 2,
      rascunhos_resposta: 1 }];
  if (q.includes('from canais'))
    return [{ total: 10, vinculados: 3, a_criar: 5 }];
  if (q.includes('from lojas')) return [{ total: 4 }];
  if (q.startsWith('update produtos set preco = round'))
    return [{ id: 1 }, { id: 3 }];
  if (q.startsWith('update produtos set dados'))
    return [{ id: 1 }];
  if (q.includes('select * from produtos where id'))
    return [PRODUTOS[0]];
  if (q.startsWith('insert into produtos (nome, loja_id'))
    return [Object.assign({}, PRODUTOS[0],
      { id: ++proximoId, nome: params[0], ativo: false,
        fonte: 'manual' })];
  if (q.includes('select id from produtos where id'))
    return params[0] === 1 ? [{ id: 1 }] : [];
  if (q.includes('lower(nome)')) return [];
  if (q.startsWith('update produtos set nome')) return [];
  if (q.startsWith('insert into produtos (nome, categoria')) return [];
  if (q.includes('insert into auditoria')) return [];
  return [];
};
const api = dia.criarProdutosDia({ sql: sqlFalso });
const env = { ADMIN_TOKEN: 'adm' };
const req = (metodo, caminho, corpo, token) => new Request(
  'http://localhost' + caminho, { method: metodo,
    headers: token === false ? {} : { 'X-Admin-Token': 'adm' },
    body: corpo === undefined ? undefined : JSON.stringify(corpo) });

(async () => {
  let r = await api.tratar(
    req('GET', '/api/dinka02/dashboard', undefined, false), env);
  ok('dashboard sem token 401', r.status === 401);

  r = await api.tratar(req('GET', '/api/dinka02/dashboard'), env);
  const dash = await r.json();
  ok('dashboard indicadores reais agregados',
    r.status === 200 && dash.produtos.total === 5 &&
    dash.pedidos.valor_30d === 500 && dash.contas.vencidas === 1 &&
    dash.financeiro_mes.receitas_mes === 1000 &&
    dash.publicacoes.aguardando === 2 &&
    dash.inbox.conversas_abertas === 4 && dash.lojas === 4 &&
    dash.estoque_critico[0].nome === 'Volt R1' &&
    dash.produtos.por_fonte.logzz === 2);

  r = await api.tratar(req('GET',
    '/api/dinka02/produtos-dia?estoque=alerta&ordenar=estoque-asc'), env);
  const lista = await r.json();
  ok('lista filtrada com alertas e facetas',
    lista.total === 3 && lista.alertas.sem_estoque === 1 &&
    lista.fontes.includes('logzz') &&
    lista.produtos[0].alerta_estoque === 'sem_estoque');

  r = await api.tratar(req('POST', '/api/dinka02/produtos-dia/massa',
    { ids: [1, 3], acao: 'preco_percentual', valor: 10 }), env);
  const massa = await r.json();
  ok('massa preço % atualiza e avisa sincronização',
    massa.atualizados === 2 && /sincroniza/.test(massa.aviso));
  r = await api.tratar(req('POST', '/api/dinka02/produtos-dia/massa',
    { ids: [], acao: 'ativar' }), env);
  ok('massa sem seleção 400', r.status === 400);
  r = await api.tratar(req('POST', '/api/dinka02/produtos-dia/massa',
    { ids: [1], acao: 'preco_percentual', valor: -95 }), env);
  ok('massa percentual fora da faixa 400', r.status === 400);
  r = await api.tratar(req('POST', '/api/dinka02/produtos-dia/massa',
    { ids: [1], acao: 'estoque_somar', valor: 2 }), env);
  ok('massa estoque somar grava stock+estoque no jsonb',
    (await r.json()).atualizados === 1 &&
    consultas.some((c) => c.q.includes("jsonb_build_object('stock'")));

  r = await api.tratar(
    req('POST', '/api/dinka02/produtos-dia/1/duplicar', {}), env);
  const dup = await r.json();
  ok('duplicar cria cópia inativa manual',
    dup.produto.nome === 'Aspirador (cópia)' &&
    dup.produto.ativo === false && dup.produto.fonte === 'manual');

  r = await api.tratar(req('POST',
    '/api/dinka02/produtos-dia/importar-csv',
    { csv: 'id;nome;preco;estoque\n1;Aspirador;149,99;7\n' +
      ';Novo Produto;10,00;2\n;;;\n' }), env);
  const imp = await r.json();
  ok('importar CSV atualiza por id, cria novo e nomeia erro',
    imp.atualizados === 1 && imp.criados === 1 &&
    imp.erros.length === 1);
  r = await api.tratar(req('POST',
    '/api/dinka02/produtos-dia/importar-csv', { csv: 'x;y\n1;2' }), env);
  ok('importar CSV sem coluna nome 400', r.status === 400);

  const html = fs.readFileSync(
    path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  ok('telas têm uso diário completo',
    ['Atalhos rápidos', 'Precisa de atenção', 'Edição em massa',
     'Exportar CSV (filtrados)', 'Importar CSV', 'Duplicar',
     'Estoque em alerta', 'gl-massa-aplicar', 'glo-massa-aplicar',
     'data-gl-duplicar', 'data-glo-duplicar']
      .every((t) => html.includes(t)));
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1]);
  scripts.forEach((s) => new Function(s));
  ok('scripts da página válidos', true);

  console.log('\n' + passou + ' testes produtos-dia passaram.');
})().catch((e) => { console.error('FALHOU:', e); process.exit(1); });
