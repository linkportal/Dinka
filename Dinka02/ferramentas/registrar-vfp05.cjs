#!/usr/bin/env node
// Registra o Dinka02 no VFP05: projeto (uma informação por coluna) +
// 5 objetos iniciais (Conexao, Deploy, Espacos, Segredos A–F só nome/
// estado, Backup) + prompt original revisão 1. Idempotente, sem nenhum
// valor de chave. Uso: node ferramentas/registrar-vfp05.cjs [--aplicar]
// Sem --aplicar, só mostra o que faria.
'use strict';
const fs = require('fs');
const path = require('path');
const BASE = 'https://vfp05.linkportal.workers.dev';
const APLICAR = process.argv.includes('--aplicar');
const promptOriginal = fs.readFileSync(
  path.join(__dirname, '..', 'PROMPT-ORIGINAL.md'), 'utf8');

async function chamar(caminho, opcoes) {
  const r = await fetch(BASE + caminho, Object.assign(
    { headers: { 'Content-Type': 'application/json' } }, opcoes || {}));
  const dados = await r.json().catch(() => null);
  if (!r.ok) throw new Error((dados && (dados.erro || dados.error)) || ('HTTP ' + r.status));
  return dados;
}
const comoLista = (d) => Array.isArray(d) ? d : (d && (d.linhas || d.registros)) || [];
const comoRegistro = (d) => (d && (d.registro || d.projeto)) || d;

const PROJETO = {
  nome: 'Dinka02',
  descritivo: 'Orquestração de lojas/marketplaces/CRM/ERP/publicações; ' +
    'Orquestrador único de publicações (Casa Prática, marketplaces, sites Wix), ' +
    'sem postar sem aprovação, contenção integrada. Sem mexer no Dinka01 (antes Nexo).',
  status: 'ativo',
  banco_de_dados: 'dinka02 (projeto Neon curly-violet-02663822, banco dinka02)',
  deploy: 'https://dinka02.linkportal.workers.dev',
  espacos: 'linkportal/Dinka (pasta Dinka02/) + ~/workspace/projetos/Dinka02',
  segredos: 'A sim · B sim · C sim · D sim · E sim · F sim',
  backups: '/home/hatch/workspace/projetos/dinka02/backups',
  estado: 'ativo',
};
// prompt_original/prompt_revisao existem na tabela, mas a API de criação
// do VFP05 (1.10.4) recusa os campos no POST; tentamos gravar depois.
const PROMPT = { prompt_original: promptOriginal, prompt_revisao: 5 };

function objetos(idProjeto) {
  return [
    ['deploy', [{ id_projeto: idProjeto, plataforma: 'cloudflare-worker',
      url: 'https://dinka02.linkportal.workers.dev',
      versao_publicada: '0.5.1',
      health_url: 'https://dinka02.linkportal.workers.dev/api/health',
      comando_publicar: 'node ferramentas/gerar-worker.cjs && node ferramentas/publicar.cjs --sincronizar (Worker dinka02, ver PUBLICACAO.md)',
      status: 'ativo',
      observacao: 'Worker dinka02 v0.5.1 ao vivo (site+API, bindings API_MOTOS03/API_KAIROSS01/API_INVISTATOP01); catálogo 109 produtos/61 categorias com 8 imóveis exemplos do InvistaTop01 sem "-api"; rotas dinka02-api e invistatop01-api desligadas, scripts preservados.' }]],
    ['conexao', [{ id_projeto: idProjeto, provedor: 'neon-postgres',
      projeto_neon: 'dinka02 (curly-violet-02663822)', banco_dados: 'dinka02', timeout_ms: 10000,
      observacao: 'Um projeto Neon só do Dinka02; schema+seed em db/. Connection string é a letra B, não mora aqui.' }]],
    ['espacos', [{ id_projeto: idProjeto, repositorio: 'linkportal/Dinka', branch: 'main',
      pasta_local: '~/workspace/projetos/Dinka02', space: 'Dinka02',
      observacao: 'Código na pasta Dinka02/ do repo linkportal/Dinka (raiz é do Dinka01, não mexer). Espaço Muse Dinka02: conteúdo em ESPACO-DINKA02.md.' }]],
    ['segredos', ['ADMIN_TOKEN', 'DATABASE_URL', 'NEON_API_KEY',
      'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'PASTA_BACKUP']
      .map((chave) => ({ id_projeto: idProjeto, chave, configurada: true,
        onde_pegar: 'Admin Configurações A–F do Dinka02 (tela mostra onde pegar)' }))],
    ['backup', [{ id_projeto: idProjeto, pasta: 'backups/', tipo_backup: 'codigo-e-banco',
      frequencia: '', observacao: 'Pasta da letra F da configurar, a preencher na criação do banco.' }]],
  ];
}

(async () => {
  const projetos = comoLista(await chamar('/api/projetos'));
  let projeto = projetos.find((p) =>
    String(p.nome || '').trim().toLowerCase() === 'dinka02');
  if (projeto) {
    console.log('Projeto Dinka02 já existe no VFP05 (id ' + projeto.id + '); nada duplicado.');
  } else if (!APLICAR) {
    console.log('[dry-run] criaria o projeto Dinka02 + 5 objetos. Rode com --aplicar.');
    return;
  } else {
    projeto = comoRegistro(await chamar('/api/projetos',
      { method: 'POST', body: JSON.stringify(PROJETO) }));
    console.log('Projeto Dinka02 criado no VFP05 (id ' + projeto.id + ').');
  }
  const id = Number(projeto.id);
  if (APLICAR && !projeto.prompt_original) {
    try {
      await chamar('/api/projetos/' + id,
        { method: 'PUT', body: JSON.stringify(PROMPT) });
      console.log('Prompt original (revisão 1) gravado no VFP05.');
    } catch (e) {
      console.log('Prompt original NÃO aceito pela API do VFP05 (' + e.message +
        '); fica em PROMPT-ORIGINAL.md do projeto.');
    }
  }
  for (const [rota, novos] of objetos(id)) {
    let existentes = [];
    try {
      existentes = comoLista(await chamar('/api/' + rota + '?id_projeto=' + id))
        .filter((l) => Number(l.id_projeto) === id);
    } catch (e) { /* segredos não é legível pela tela; segue criando */ }
    for (const novo of novos) {
      // O VFP05 cria os 5 objetos em branco junto com o projeto:
      // reaproveitar preenchendo, nunca duplicar.
      const existente = existentes.find((l) => rota === 'segredos'
        ? l.chave === novo.chave : true);
      if (existente) {
        if (!APLICAR) { console.log('[dry-run] preencheria ' + rota + '.'); continue; }
        const { id_projeto, configurada, ...campos } = novo; // API atual recusa 'configurada' na escrita
        try {
          await chamar('/api/' + rota + '/' + existente.id,
            { method: 'PUT', body: JSON.stringify(campos) });
          console.log(rota + (novo.chave ? ' ' + novo.chave : '') + ': preenchido.');
        } catch (e) {
          console.log(rota + ': mantido como está (' + e.message + ').');
        }
        continue;
      }
      if (!APLICAR) { console.log('[dry-run] criaria ' + rota + (novo.chave ? ' ' + novo.chave : '') + '.'); continue; }
      try {
        await chamar('/api/' + rota, { method: 'POST', body: JSON.stringify(novo) });
      } catch (e) {
        if (rota !== 'segredos' || !/configurada/.test(e.message)) throw e;
        const { configurada, ...semEstado } = novo;
        await chamar('/api/' + rota, { method: 'POST', body: JSON.stringify(semEstado) });
      }
      console.log(rota + (novo.chave ? ' ' + novo.chave : '') + ': criado.');
    }
  }
})().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
