// Backup padrão (Motos03, 27/12/2026): exporta TODAS as tabelas de
// dados do Neon, menos configurar/configuracoes/segredos/credenciais
// (chaves A–F e senhas nunca vão no arquivo; recadastrar na tela
// Configurações). Restaura por id, sem apagar nada (upsert). Aviso
// de vencido após 7 dias sem exportar (tabela backup_registro).
// Uso: criarBackup({ sql, app }) — sql(query, params) -> linhas.
'use strict';

const BACKUP_EXCLUIR = ['configurar', 'configuracoes', 'segredos',
  'usuarios', 'users', 'sessoes', 'sessions', 'backup_registro'];
const IDENT = /^[a-z_][a-z0-9_]*$/i;

function criarBackup(deps) {
  const sql = deps.sql;
  const app = deps.app || 'backup';

  async function tabelas() {
    const rows = await sql(
      "select table_name from information_schema.tables " +
      "where table_schema='public' and table_type='BASE TABLE' " +
      'order by table_name', []);
    return rows.map((r) => r.table_name)
      .filter((t) => IDENT.test(t) && !BACKUP_EXCLUIR.includes(t));
  }
  async function garantirRegistro() {
    await sql('create table if not exists backup_registro (' +
      'id int primary key, ultimo_export timestamptz, ' +
      'tabelas int, registros int)', []);
  }
  async function status() {
    let ultimo = null;
    try {
      await garantirRegistro();
      const rows = await sql(
        'select ultimo_export, tabelas, registros from backup_registro where id=1', []);
      if (rows.length && rows[0].ultimo_export) ultimo = rows[0];
    } catch { /* informativo */ }
    const dias = ultimo
      ? Math.floor((Date.now() - new Date(ultimo.ultimo_export).getTime()) / 86400000)
      : null;
    return { ok: true, ultimoExport: ultimo ? ultimo.ultimo_export : null,
      tabelas: ultimo ? ultimo.tabelas : null,
      registros: ultimo ? ultimo.registros : null,
      diasDesdeUltimo: dias, vencido: dias === null || dias >= 7,
      aviso: dias === null
        ? 'Nenhum backup do banco exportado ainda por esta tela. Exporte agora.'
        : dias >= 7
          ? 'Backup vencido: último há ' + dias + ' dia(s). Exporte de novo.'
          : 'Último backup há ' + dias + ' dia(s).' };
  }
  async function diagnose() {
    const lista = await tabelas();
    if (!lista.length) return { ok: true, tables: [], total_rows: 0 };
    const partes = lista.map((t) =>
      "select '" + t + "' as tabela, count(*)::int as n from \"" + t + '"');
    const rows = await sql(partes.join(' union all '), []);
    const tables = rows.map((r) => ({ table: r.tabela, count: r.n }));
    return { ok: true, tables,
      total_rows: tables.reduce((s, t) => s + t.count, 0),
      total_tables: lista.length, fora_do_arquivo: BACKUP_EXCLUIR };
  }
  async function exportar() {
    const lista = await tabelas();
    const tables = {}, summary = {};
    if (lista.length) {
      const partes = lista.map((t) =>
        "select '" + t + "' as tabela, coalesce(json_agg(row_to_json(x)),'[]'::json) as linhas from \"" + t + '" x');
      const rows = await sql(partes.join(' union all '), []);
      for (const r of rows) {
        tables[r.tabela] = r.linhas || [];
        summary[r.tabela] = (r.linhas || []).length;
      }
    }
    const total = Object.values(summary).reduce((s, n) => s + n, 0);
    const payload = { app: app + '-backup', version: 2,
      created_at: new Date().toISOString(),
      origem: 'Neon (banco atual do site)',
      fora_do_arquivo: BACKUP_EXCLUIR, summary, tables };
    try {
      await garantirRegistro();
      await sql('insert into backup_registro (id, ultimo_export, tabelas, registros) ' +
        'values (1, now(), $1, $2) on conflict (id) do update set ' +
        'ultimo_export=now(), tabelas=excluded.tabelas, registros=excluded.registros',
        [lista.length, total]);
    } catch { /* informativo: não impede o backup */ }
    return { ok: true, payload, summary, total_rows: total,
      total_tables: lista.length };
  }
  // Restaura pela chave primária (id ou composta) sem apagar;
  // on conflict do nothing. Tabela fora da lista atual (ou excluída)
  // é ignorada e relatada — chave/credencial nunca é restaurada.
  async function importar(corpo) {
    const entrada = (corpo && corpo.payload && corpo.payload.tables) || {};
    const lista = await tabelas();
    const results = {}, ignoradas = [];
    for (const nome of Object.keys(entrada))
      if (!lista.includes(nome)) ignoradas.push(nome);
    for (const tabela of lista) {
      const linhas = entrada[tabela];
      if (!Array.isArray(linhas) || !linhas.length) continue;
      try {
        const colsRows = await sql(
          'select column_name from information_schema.columns ' +
          "where table_schema='public' and table_name=$1", [tabela]);
        const cols = new Set(colsRows.map((r) => r.column_name));
        const preparadas = linhas.map((linha) => {
          const saida = {};
          for (const [k, v] of Object.entries(linha || {}))
            if (cols.has(k)) saida[k] = v;
          return saida;
        }).filter((l) => Object.keys(l).length);
        if (!preparadas.length) { results[tabela] = { inserted: 0 }; continue; }
        const nomes = [...new Set(preparadas.flatMap((l) => Object.keys(l)))];
        // Alvo do upsert = chave primária de verdade (pode ser
        // composta, ex.: records collection+id); sem PK no arquivo,
        // entra sem apagar (on conflict do nothing).
        let pk = [];
        try {
          const pkRows = await sql(
            'select a.attname as coluna from pg_index i ' +
            'join pg_attribute a on a.attrelid = i.indrelid ' +
            'and a.attnum = any(i.indkey) ' +
            "where i.indrelid = ('\"' + tabela + '\"')::regclass " +
            'and i.indisprimary', []);
          pk = pkRows.map((r) => r.coluna);
        } catch { pk = cols.has('id') ? ['id'] : []; }
        const sets = nomes.filter((n) => !pk.includes(n))
          .map((n) => '"' + n + '" = excluded."' + n + '"').join(', ');
        const conflito = pk.length && pk.every((c) => nomes.includes(c)) && sets
          ? ' on conflict (' + pk.map((c) => '"' + c + '"').join(', ') +
            ') do update set ' + sets
          : ' on conflict do nothing';
        await sql('insert into "' + tabela + '" select * from ' +
          'jsonb_populate_recordset(null::"' + tabela + '", $1::jsonb)' + conflito,
          [JSON.stringify(preparadas)]);
        results[tabela] = { inserted: preparadas.length };
      } catch (e) {
        results[tabela] = { inserted: 0, error: e.message };
      }
    }
    return { ok: true, results, ignoradas };
  }
  async function acao(corpo) {
    const a = corpo && corpo.action;
    if (a === 'status') return status();
    if (a === 'diagnose') return diagnose();
    if (a === 'export') return exportar();
    if (a === 'import') return importar(corpo);
    const e = new Error('Ação de backup inválida: use status, diagnose, export ou import.');
    e.status = 400;
    throw e;
  }
  return { acao, status, diagnose, exportar, importar, tabelas };
}

if (typeof module !== 'undefined' && module.exports)
  module.exports = { criarBackup, BACKUP_EXCLUIR };
