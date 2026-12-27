/* Assistente IA: respostas calculadas sobre os dados locais. */
(function () {
  const App = (window.App = window.App || {});
  App.views = App.views || {};

  const history = [
    { role: "assistant", text: "Olá! Posso resumir vendas, estoque, contatos, importações e finanças. O que você quer saber?" }
  ];

  function answer(question) {
    const S = App.store, U = App.ui;
    const q = question.toLowerCase();
    if (q.includes("estoque") || q.includes("produto")) {
      const low = S.all("products").filter(function (p) { return p.stock <= p.minStock; });
      return "Você tem " + S.all("products").length + " produtos cadastrados. " + low.length + " estão no limite ou sem estoque: " +
        (low.slice(0, 4).map(function (p) { return p.name + " (" + p.stock + ")"; }).join(", ") || "nenhum") + ".";
    }
    if (q.includes("pedido") || q.includes("venda") || q.includes("fatur")) {
      const open = S.all("sales").filter(function (o) { return o.status !== "Concluído" && o.status !== "Cancelado"; });
      const total = S.all("sales").filter(function (o) { return o.status !== "Cancelado"; }).reduce(function (a, o) { return a + S.orderTotal(o); }, 0);
      return "Existem " + open.length + " pedidos em aberto e " + U.money(total) + " em vendas registradas. O canal com mais pedidos é " +
        (S.all("channels").slice().sort(function (a, b) { return b.orders - a.orders; })[0] || {}).name + ".";
    }
    if (q.includes("cliente") || q.includes("contato") || q.includes("lead")) {
      const c = S.all("contacts");
      return "A base tem " + c.length + " contatos: " + c.filter(function (x) { return x.type === "Cliente"; }).length + " clientes, " +
        c.filter(function (x) { return x.type === "Lead"; }).length + " leads e " + c.filter(function (x) { return x.type === "Fornecedor"; }).length + " fornecedores.";
    }
    if (q.includes("importa") || q.includes("carga") || q.includes("alfândega")) {
      const i = S.all("imports").filter(function (x) { return x.status !== "Entregue"; });
      return "Há " + i.length + " importações ativas, somando " + U.money(i.reduce(function (a, x) { return a + x.value + x.duties; }, 0)) +
        " em valor e impostos. " + i.filter(function (x) { return x.status === "Na alfândega"; }).length + " estão na alfândega.";
    }
    if (q.includes("finance") || q.includes("saldo") || q.includes("caixa") || q.includes("despesa")) {
      const t = S.all("transactions");
      const income = t.filter(function (x) { return x.type === "Receita"; }).reduce(function (a, x) { return a + x.amount; }, 0);
      const expense = t.filter(function (x) { return x.type === "Despesa"; }).reduce(function (a, x) { return a + x.amount; }, 0);
      return "O saldo consolidado é " + U.money(income - expense) + ". Entradas: " + U.money(income) + ". Saídas: " + U.money(expense) + ".";
    }
    return "Posso ajudar com: estoque, pedidos, faturamento, clientes, importações e financeiro. Tente perguntar, por exemplo, \"quais produtos estão com estoque baixo?\".";
  }

  App.views.ai = {
    render: function () {
      const U = App.ui;
      const bubbles = history.map(function (m) {
        return '<div class="ai-bubble ' + m.role + '">' + (m.role === "assistant" ? '<span class="ai-avatar">' + U.icon("sparkles", 16) + "</span>" : "") +
          "<p>" + U.esc(m.text) + "</p></div>";
      }).join("");
      const suggestions = ["Quais produtos estão com estoque baixo?", "Resuma meus pedidos", "Como está o financeiro?", "Quais importações estão ativas?"];
      return U.pageHeader("Assistente IA", "Consultas rápidas sobre os dados da sua operação.",
        '<button class="btn btn-ghost" data-action="clear-ai">' + U.icon("refresh") + " Limpar conversa</button") +
        '<div class="ai-panel"><div class="ai-messages" id="ai-messages">' + bubbles + "</div>" +
        '<div class="ai-suggestions">' + suggestions.map(function (s) { return '<button class="chip" data-action="ai-ask" data-question="' + U.esc(s) + '">' + U.esc(s) + "</button>"; }).join("") + "</div>" +
        '<form class="ai-form" id="ai-form"><input name="question" placeholder="Pergunte sobre a sua operação..." autocomplete="off" required>' +
        '<button type="submit" class="btn btn-primary">' + U.icon("send") + " Enviar</button></form></div>";
    },
    mount: function () {
      const box = document.getElementById("ai-messages");
      if (box) box.scrollTop = box.scrollHeight;
      document.getElementById("ai-form").addEventListener("submit", function (e) {
        e.preventDefault();
        const input = e.target.querySelector("input");
        if (input.value.trim()) ask(input.value.trim());
      });
    },
    actions: {
      "ai-ask": function (el) { ask(el.dataset.question); },
      "clear-ai": function () { history.length = 0; App.render(); }
    }
  };

  function ask(question) {
    history.push({ role: "user", text: question });
    history.push({ role: "assistant", text: answer(question) });
    App.render();
  }

  App.askAI = ask;
})();
