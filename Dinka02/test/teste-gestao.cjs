// Testes da Gestão absorvida do Dinka01 (financeiro/importações/IA/
// auditoria/backup) com SQL falso em memória.
'use strict';
const assert = require('assert');
const { criarGestao, resumirFinanceiro, resumirImportacoes,
  responderAssistente, validarTransacao, validarImportacao } =
  require('../api/gestao.cjs');

let testes = 0;
const ok = (nome, cond) => { testes++; assert(cond, nome); console.log('ok -', nome); };

// lógica pura
const resumo = resumirFinanceiro([
  { tipo: 'receita', categoria: 'Vendas', conta: 'Pix', situacao: 'pago', valor: 1000 },
  { tipo: 'receita', categoria: 'Marketplace', conta: 'Conta corrente', situacao: 'pendente', valor: 500 },
  { tipo: 'despesa', categoria: 'Fornecedores', conta: 'Pix', situacao: 'pendente', valor: 300 },
  { tipo: 'despesa', categoria: 'Tecnologia', conta: 'Cartão', situacao: 'pago', valor: 200 },
]);
ok('financeiro saldo', resumo.saldo === 1000 && resumo.receitas === 1500);
ok('financeiro pendentes', resumo.pendente_receber === 500 &&
  resumo.pendente_pagar === 300);
ok('despesas por categoria ordenadas',
  resumo.despesas_por_categoria[0].categoria === 'Fornecedores');
const imp = resumirImportacoes([
  { estado: 'alfandega', valor_carga: 10000, impostos: 2000 },
  { estado: 'entregue', valor_carga: 5000, impostos: 1000 },
]);
ok('importações resumo', imp.ativas === 1 && imp.na_alfandega === 1 &&
  imp.custo_total === 18000);
ok('assistente financeiro', responderAssistente('como está o financeiro?',
  { financeiro_saldo: 1000, financeiro_receitas: 1500,
    financeiro_despesas: 500, pendente_receber: 500, pendente_pagar: 300 })
  .includes('R$ 1000,00'));
ok('assistente importações', responderAssistente('importações ativas?',
  { importacoes_ativas: 2, importacoes_alfandega: 1,
    importacoes_valor: 100, importacoes_impostos: 20 }).includes('2 importações'));
ok('assistente estoque', responderAssistente('estoque baixo?',
  { produtos_ativos: 90, estoque_baixo: 3, estoque_baixo_nomes: ['A'] })
  .includes('90 produtos'));
assert.throws(() => validarTransacao({ descricao: '', valor: 1 }));
ok('transação sem descrição recusada', true);
assert.throws(() => validarTransacao({ descricao: 'x', valor: 0 }));
ok('transação valor zero recusada', true);
ok('importação estado normalizado',
  validarImportacao({ identificador: 'IMP-1', estado: 'Na alfândega' })
    .estado === 'alfandega');

// rotas com SQL falso
function bancoFalso() {
  const estado = { financeiro: [], importacoes: [], auditoria: [], seq: 0 };
  async function sql(env, query, params) {
    const q = query.replace(/\s+/g, ' ').trim().toLowerCase();
    if (q.startsWith('create table') || q.startsWith('create index')) return [];
    if (q.startsWith('insert into auditoria')) {
      estado.auditoria.push({ id: ++estado.seq, acao: params[0],
        detalhe: params[1], ator: 'Admin', criado_em: new Date().toISOString() });
      return [];
    }
    if (q.startsWith('insert into financeiro_transacoes')) {
      const t = { id: estado.financeiro.length + 1, descricao: params[0],
        tipo: params[1], categoria: params[2], valor: params[3],
        data: params[4] || '2026-12-27', conta: params[5], situacao: params[6] };
      estado.financeiro.push(t); return [t];
    }
    if (q.includes('from financeiro_transacoes') && q.includes('limit 500'))
      return estado.financeiro;
    if (q.includes('select tipo, categoria, conta, situacao, valor'))
      return estado.financeiro;
    if (q.startsWith('delete from financeiro_transacoes')) {
      const i = estado.financeiro.findIndex((t) => t.id === params[0]);
      return i < 0 ? [] : estado.financeiro.splice(i, 1);
    }
    if (q.includes('select id from importacoes where identificador'))
      return estado.importacoes.filter((i) => i.identificador === params[0]);
    if (q.startsWith('insert into importacoes')) {
      const imp2 = { id: estado.importacoes.length + 1,
        identificador: params[0], fornecedor: params[1], origem: params[2],
        porto: params[3], valor_carga: params[4], impostos: params[5],
        itens: params[6], previsao: params[7], estado: params[8] };
      estado.importacoes.push(imp2); return [imp2];
    }
    if (q.includes('from importacoes order by')) return estado.importacoes;
    if (q.startsWith('select * from importacoes where id'))
      return estado.importacoes.filter((i) => i.id === params[0]);
    if (q.startsWith('update importacoes')) {
      const imp2 = estado.importacoes.find((i) => i.id === params[0]);
      imp2.estado = params[9]; return [imp2];
    }
    if (q.includes('from auditoria where acao like'))
      return estado.auditoria.slice().reverse();
    if (q.includes('as produtos_ativos'))
      return [{ produtos_ativos: 90, estoque_baixo: 2,
        estoque_baixo_nomes: ['A'], pedidos_abertos: 3, pedidos_total: 23,
        valor_pedidos: 1000, contatos: 132, conversas: 132,
        importacoes_ativas: estado.importacoes.length,
        importacoes_alfandega: 0, importacoes_valor: 0,
        importacoes_impostos: 0, financeiro_receitas: 1000,
        financeiro_despesas: 0, pendente_receber: 0, pendente_pagar: 0,
        publicacoes_aguardando: 1, canais_a_criar: 6, canais_bloqueados: 0 }];
    if (q.includes('from lojas')) return [{ id: 1, nome: 'Motos03' }];
    if (q.includes('from canais')) return [];
    if (q.includes('from produtos')) return [];
    if (q.includes('from publicacoes')) return [];
    if (q.includes('from financeiro_transacoes order by id'))
      return estado.financeiro;
    if (q.includes('from importacoes order by id')) return estado.importacoes;
    throw new Error('SQL falso não conhece: ' + q.slice(0, 90));
  }
  return { sql, estado };
}

async function principal() {
  const { sql, estado } = bancoFalso();
  const api = criarGestao({ sql });
  const env = { DATABASE_URL: 'postgres://falso', ADMIN_TOKEN: 'token-teste' };
  const chamar = (metodo, caminho, corpo, cab) => api.tratar(new Request(
    'http://localhost' + caminho, { method: metodo,
      headers: Object.assign({ 'Content-Type': 'application/json' }, cab || {}),
      body: corpo === undefined ? undefined : JSON.stringify(corpo) }), env);
  const admin = { 'X-Admin-Token': 'token-teste' };

  let r = await chamar('GET', '/api/dinka02/financeiro');
  ok('financeiro sem token 401', r.status === 401);
  r = await chamar('POST', '/api/dinka02/financeiro',
    { descricao: 'Venda teste', tipo: 'receita', valor: 1000,
      categoria: 'Vendas', conta: 'Pix', situacao: 'pago' }, admin);
  ok('criar transação 201', r.status === 201);
  r = await chamar('GET', '/api/dinka02/financeiro', undefined, admin);
  const fin = await r.json();
  ok('listar financeiro com resumo', fin.resumo.saldo === 1000 &&
    fin.transacoes.length === 1);
  r = await chamar('POST', '/api/dinka02/importacoes',
    { identificador: 'IMP-2050', fornecedor: 'Fornecedor X',
      valor_carga: 10000, impostos: 2000, estado: 'em_transito' }, admin);
  ok('criar importação 201', r.status === 201);
  r = await chamar('POST', '/api/dinka02/importacoes',
    { identificador: 'IMP-2050' }, admin);
  ok('importação duplicada 409', r.status === 409);
  r = await chamar('PUT', '/api/dinka02/importacoes/1',
    { estado: 'alfandega' }, admin);
  ok('avançar importação', r.status === 200 &&
    estado.importacoes[0].estado === 'alfandega');
  r = await chamar('POST', '/api/dinka02/assistente',
    { pergunta: 'como está o financeiro?' }, admin);
  ok('assistente responde com números', (await r.json()).resposta
    .includes('R$ 1000,00'));
  r = await chamar('GET', '/api/dinka02/auditoria', undefined, admin);
  const aud = await r.json();
  ok('auditoria registrou ações', aud.entradas
    .some((e) => e.acao === 'financeiro.criar') &&
    aud.entradas.some((e) => e.acao === 'importacao.editar'));
  r = await chamar('GET', '/api/dinka02/backup', undefined, admin);
  const backup = await r.json();
  ok('backup sem configurar', backup.contagens.lojas === 1 &&
    !backup.configurar && !backup.credenciais);
  r = await chamar('DELETE', '/api/dinka02/financeiro/1', undefined, admin);
  ok('excluir transação', r.status === 200 && estado.financeiro.length === 0);

  console.log('\n' + testes + '/' + testes + ' testes gestão Dinka02');
}
principal().catch((e) => { console.error(e); process.exit(1); });
