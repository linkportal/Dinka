/* Chaves A–F (padrão Renato): uma chave por vez, valor nunca exibido,
   erro fixo e copiável, sucesso some em 6 segundos. */
(function () {
  const App = (window.App = window.App || {});
  App.views = App.views || {};
  let chaves = [];
  let erroFixo = "";
  let sucesso = "";
  let modo = null; // { producao, desenvolvimento, acessoDireto }

  function token() { return sessionStorage.getItem("dinka01_admin_token") || ""; }
  async function chamar(caminho, opcoes) {
    const r = await fetch(caminho, Object.assign({
      headers: { "Content-Type": "application/json",
        "X-Admin-Token": token(), "X-Requested-With": "XMLHttpRequest" }
    }, opcoes || {}));
    const dados = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(dados.erro || dados.error || ("HTTP " + r.status));
    return dados;
  }
  async function carregar() {
    erroFixo = "";
    try {
      const dados = await chamar("/api/configurar");
      chaves = dados.chaves || [];
    } catch (e) { erroFixo = e.message; chaves = []; }
    try { modo = await chamar("/api/modo"); } catch (e) { modo = null; }
    App.render();
  }
  function mostrarSucesso(msg) {
    sucesso = msg; App.render();
    setTimeout(function () { sucesso = ""; App.render(); }, 6000);
  }

  App.views.configurar = {
    render: function () {
      const U = App.ui;
      const cartoes = chaves.map(function (c) {
        return '<div class="card"><div class="card-body">' +
          "<h3>" + c.letra + ") " + U.esc(c.nome) + " — " +
          (c.configurada ? "configurada" : "não configurada") + "</h3>" +
          "<p>" + U.esc(c.rotulo) + "</p><p><small>Onde pegar: " +
          U.esc(c.ondePegar) + (c.link ?
            ' — <a href="' + c.link + '" target="_blank" rel="noopener">' +
            c.link + "</a>" : "") + "</small></p>" +
          '<div class="field"><input type="password" id="chave-' + c.nome +
          '" placeholder="Cole o valor novo (o atual nunca é exibido)" autocomplete="off"></div>' +
          '<button class="btn btn-primary" data-action="salvar-chave" data-id="' +
          c.nome + '">Salvar ' + c.letra + ")</button></div></div>";
      }).join("");
      return U.pageHeader("Chaves A–F",
        "Cada chave é salva sozinha, na tabela Configurar deste projeto (criptografada). Valor nunca volta para a tela.") +
        (erroFixo ? '<div class="card"><div class="card-body">' +
          '<p><strong>Erro (fica fixo para copiar):</strong></p>' +
          '<textarea readonly rows="3" style="width:100%">' + U.esc(erroFixo) +
          '</textarea><button class="btn" data-action="copiar-erro">Copiar erro</button></div></div>' : "") +
        (sucesso ? '<div class="card"><div class="card-body"><p>' +
          U.esc(sucesso) + "</p></div></div>" : "") +
        '<div class="card"><div class="card-body">' +
        "<h3>Token Admin (letra A) para abrir esta tela</h3>" +
        '<div class="field"><input type="password" id="admin-token" placeholder="' +
        (token() ? "Token já guardado nesta aba — cole só para trocar" : "Cole o token Admin") +
        '" autocomplete="off"></div>' +
        '<button class="btn" data-action="usar-token">Usar token e carregar</button> ' +
        '<button class="btn btn-ghost" data-action="aplicar-chaves">Aplicar nas plataformas</button>' +
        "<p><small>Aplicar grava DATABASE_URL e ADMIN_TOKEN como secrets do Worker dinka01, lendo da Configurar por dentro.</small></p>" +
        "</div></div>" +
        '<div class="card"><div class="card-body">' +
        "<h3>Desenvolvimento / Produção</h3>" +
        "<p>" + (modo
          ? (modo.producao
            ? "Modo <strong>PRODUÇÃO</strong>: acesso direto desligado, senha/token exigidos."
            : "Modo <strong>DESENVOLVIMENTO</strong>: botão de acesso direto sem senha liberado na tela de entrada.")
          : "Conferindo o modo… (clique em Usar token e carregar)") + "</p>" +
        '<label><input type="checkbox" id="interruptor-producao"' +
        (modo && modo.producao ? " checked" : "") +
        '> <strong>Desenvolvimento acabou / produção</strong> — ligue quando for vender: ' +
        "o acesso direto some e a senha passa a ser exigida.</label>" +
        "<p><small>O interruptor só muda com o token Admin (letra A) guardado acima " +
        "ou login de administrador com senha. Salvar chave e aplicar também continuam " +
        "pedindo o token, mesmo em desenvolvimento.</small></p>" +
        '<button class="btn" data-action="salvar-modo">Salvar interruptor</button>' +
        "</div></div>" + cartoes;
    },
    mount: function () { if (!chaves.length && !erroFixo) carregar(); },
    actions: {
      "usar-token": function () {
        const valor = document.getElementById("admin-token").value.trim();
        if (valor) sessionStorage.setItem("dinka01_admin_token", valor);
        carregar();
      },
      "salvar-modo": async function () {
        const producao = document.getElementById("interruptor-producao").checked;
        if (!confirm(producao
          ? "Ligar PRODUÇÃO? O acesso direto some na hora e a senha passa a ser exigida."
          : "Voltar para DESENVOLVIMENTO? O botão de acesso direto sem senha volta.")) {
          App.render(); return;
        }
        try {
          const dados = await chamar("/api/modo", { method: "POST",
            body: JSON.stringify({ producao: producao }) });
          modo = dados;
          mostrarSucesso(dados.mensagem || "Modo salvo.");
        } catch (e) { erroFixo = e.message; App.render(); }
      },
      "copiar-erro": function () {
        if (navigator.clipboard) navigator.clipboard.writeText(erroFixo);
      },
      "salvar-chave": async function (el) {
        const nome = el.dataset.id;
        const valor = document.getElementById("chave-" + nome).value.trim();
        if (!valor) { erroFixo = "Cole o valor da chave " + nome + " antes de salvar."; App.render(); return; }
        try {
          const dados = await chamar("/api/configurar", { method: "POST",
            body: JSON.stringify({ nome: nome, valor: valor }) });
          await carregar();
          mostrarSucesso(dados.mensagem || (nome + " salva."));
        } catch (e) { erroFixo = e.message; App.render(); }
      },
      "aplicar-chaves": async function () {
        try {
          const dados = await chamar("/api/configurar/aplicar",
            { method: "POST", body: "{}" });
          mostrarSucesso(dados.mensagem || "Aplicado.");
        } catch (e) { erroFixo = e.message; App.render(); }
      }
    }
  };
})();
