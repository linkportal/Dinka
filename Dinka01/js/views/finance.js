/* Financeiro: contas, receitas e despesas. */
(function () {
  const App = (window.App = window.App || {});
  App.views = App.views || {};

  const state = { tab: "Todas" };

  function form(t) {
    t = t || {};
    return '<div class="form-grid">' +
      App.ui.field("description", "Descrição", "text", t.description, { required: true, full: true }) +
      App.ui.field("type", "Tipo", "select", t.type || "Receita", { options: ["Receita", "Despesa"] }) +
      App.ui.field("category", "Categoria", "select", t.category || "Vendas", { options: ["Vendas", "Marketplace", "Fornecedores", "Tecnologia", "Pessoal", "Impostos", "Outros"] }) +
      App.ui.field("amount", "Valor (R$)", "number", t.amount || 0, { required: true }) +
      App.ui.field("date", "Data", "date", t.date || new Date().toISOString().slice(0, 10), { required: true }) +
      App.ui.field("account", "Conta", "select", t.account || "Conta corrente", { options: ["Conta corrente", "Pix", "Cartão", "Dinheiro"] }) +
      App.ui.field("status", "Situação", "select", t.status || "Pago", { options: ["Pago", "Pendente"] }) + "</div>";
  }

  App.views.finance = {
    render: function () {
      const U = App.ui, S = App.store;
      const all = S.all("transactions");
      const rows = all.filter(function (t) { return state.tab === "Todas" || t.type === state.tab; });
      const income = all.filter(function (t) { return t.type === "Receita"; }).reduce(function (a, t) { return a + t.amount; }, 0);
      const expense = all.filter(function (t) { return t.type === "Despesa"; }).reduce(function (a, t) { return a + t.amount; }, 0);
      const pending = all.filter(function (t) { return t.status === "Pendente"; }).reduce(function (a, t) { return a + t.amount; }, 0);

      const byCat = {};
      all.filter(function (t) { return t.type === "Despesa"; }).forEach(function (t) { byCat[t.category] = (byCat[t.category] || 0) + t.amount; });
      const bars = U.barChart(Object.keys(byCat).map(function (k) { return { label: k, value: byCat[k], color: "#f59e0b" }; }).slice(0, 6));

      const tbody = rows.map(function (t) {
        return '<tr><td><div class="cell-main"><span class="cell-icon ' + (t.type === "Receita" ? "green" : "red") + '">' + U.icon(t.type === "Receita" ? "chart" : "wallet") + "</span><div><strong>" + U.esc(t.description) + "</strong><small>" + U.esc(t.account) + "</small></div></div></td>" +
          "<td>" + U.badge(t.type, t.type === "Receita" ? "green" : "red") + "</td><td>" + U.esc(t.category) + "</td><td>" + U.date(t.date) + "</td>" +
          "<td>" + U.badge(t.status) + '</td><td class="right ' + (t.type === "Receita" ? "positive" : "negative") + '">' + (t.type === "Receita" ? "+" : "−") + " " + U.money(t.amount) + "</td>" +
          '<td class="row-actions"><button class="icon-btn" data-action="edit-transaction" data-id="' + t.id + '">' + U.icon("edit") + "</button>" +
          '<button class="icon-btn danger" data-action="delete-transaction" data-id="' + t.id + '">' + U.icon("trash") + "</button></td></tr>";
      }).join("");

      return U.pageHeader("Financeiro", "Fluxo de caixa unificado de todas as operações.",
        '<button class="btn btn-ghost" data-action="export-finance">' + U.icon("download") + " Exportar CSV</button>" +
        '<button class="btn btn-primary" data-action="new-transaction">' + U.icon("plus") + " Nova movimentação</button") +
        '<div class="kpi-grid kpi-grid-4"><div class="kpi-card"><span class="kpi-label">Receitas</span><strong class="kpi-value">' + U.money(income) + '</strong><span class="kpi-detail">Entradas registradas</span></div>' +
        '<div class="kpi-card"><span class="kpi-label">Despesas</span><strong class="kpi-value">' + U.money(expense) + '</strong><span class="kpi-detail">Saídas registradas</span></div>' +
        '<div class="kpi-card"><span class="kpi-label">Saldo</span><strong class="kpi-value">' + U.money(income - expense) + '</strong><span class="kpi-detail">Resultado do período</span></div>' +
        '<div class="kpi-card"><span class="kpi-label">A pagar / receber</span><strong class="kpi-value">' + U.money(pending) + '</strong><span class="kpi-detail">Movimentações pendentes</span></div></div>' +
        '<div class="grid-2"><div class="card"><div class="card-head"><h3>Despesas por categoria</h3></div><div class="card-body">' + bars + "</div></div>" +
        '<div class="card"><div class="card-head"><h3>Contas monitoradas</h3></div><div class="card-body"><div class="account-list">' +
        ["Conta corrente", "Pix", "Cartão", "Dinheiro"].map(function (a, i) {
          const total = all.filter(function (t) { return t.account === a; }).reduce(function (s, t) { return s + (t.type === "Receita" ? t.amount : -t.amount); }, 0);
          return '<div class="account-row"><span class="cell-icon">' + U.icon(["wallet", "link", "file", "box"][i]) + "</span><span>" + a + "</span><strong>" + U.money(total) + "</strong></div>";
        }).join("") + "</div></div></div></div>" +
        '<div class="card"><div class="card-head">' + U.tabs(["Todas", "Receita", "Despesa"], state.tab, "filter-finance") + "</div>" +
        '<div class="table-scroll"><table class="table"><thead><tr><th>Descrição</th><th>Tipo</th><th>Categoria</th><th>Data</th><th>Situação</th><th class="right">Valor</th><th></th></tr></thead><tbody>' +
        (tbody || '<tr><td colspan="7">' + U.empty("Sem movimentações", "Cadastre uma movimentação financeira.") + "</td></tr>") + "</tbody></table></div></div>";
    },
    actions: {
      "filter-finance": function (el) { state.tab = el.dataset.id; App.render(); },
      "new-transaction": function () {
        App.ui.modal({ title: "Nova movimentação", body: form(), onSubmit: function (d) {
          App.store.add("transactions", { description: d.description, type: d.type, category: d.category, amount: Number(d.amount), date: d.date, account: d.account, status: d.status });
          App.ui.toast("Movimentação registrada."); App.render();
        } });
      },
      "edit-transaction": function (el) {
        const t = App.store.find("transactions", el.dataset.id);
        App.ui.modal({ title: "Editar movimentação", body: form(t), onSubmit: function (d) {
          App.store.update("transactions", t.id, { description: d.description, type: d.type, category: d.category, amount: Number(d.amount), date: d.date, account: d.account, status: d.status });
          App.ui.toast("Movimentação atualizada."); App.render();
        } });
      },
      "delete-transaction": function (el) {
        App.ui.confirm("Excluir movimentação", "O registro será removido do caixa.", function () {
          App.store.remove("transactions", el.dataset.id); App.ui.toast("Movimentação excluída."); App.render();
        });
      },
      "export-finance": function () {
        App.ui.csv("dinka01-financeiro.csv", [["Descrição", "Tipo", "Categoria", "Data", "Conta", "Situação", "Valor"]].concat(App.store.all("transactions").map(function (t) {
          return [t.description, t.type, t.category, t.date, t.account, t.status, t.amount];
        })));
        App.ui.toast("CSV exportado.");
      }
    }
  };
})();
