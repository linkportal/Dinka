/* Importações e desembaraço. */
(function () {
  const App = (window.App = window.App || {});
  App.views = App.views || {};

  const STATUS = ["Em trânsito", "Na alfândega", "Liberado", "Entregue"];

  function form(i) {
    i = i || {};
    return '<div class="form-grid">' +
      App.ui.field("invoice", "Identificador", "text", i.invoice || "IMP-" + (2050 + App.store.all("imports").length), { required: true }) +
      App.ui.field("supplier", "Fornecedor", "text", i.supplier, { required: true }) +
      App.ui.field("origin", "Origem", "text", i.origin) +
      App.ui.field("port", "Porto de entrada", "text", i.port) +
      App.ui.field("value", "Valor da carga (R$)", "number", i.value || 0, { required: true }) +
      App.ui.field("duties", "Impostos e taxas (R$)", "number", i.duties || 0) +
      App.ui.field("items", "Quantidade de itens", "number", i.items || 0, { step: "1" }) +
      App.ui.field("eta", "Previsão de chegada", "date", i.eta || new Date().toISOString().slice(0, 10)) +
      App.ui.field("status", "Status", "select", i.status || "Em trânsito", { options: STATUS }) + "</div>";
  }

  App.views.imports = {
    render: function () {
      const U = App.ui, S = App.store;
      const all = S.all("imports");
      const rows = all.map(function (i) {
        return '<tr><td><a class="link" data-action="view-import" data-id="' + i.id + '">' + U.esc(i.invoice) + "</a></td>" +
          "<td>" + U.esc(i.supplier) + "</td><td>" + U.esc(i.origin) + "</td><td>" + U.esc(i.port) + "</td>" +
          "<td>" + U.date(i.eta) + "</td><td>" + U.badge(i.status) + "</td>" +
          '<td class="right">' + U.money(i.value + i.duties) + "</td>" +
          '<td class="row-actions"><button class="icon-btn" data-action="view-import" data-id="' + i.id + '">' + U.icon("eye") + "</button></td></tr>";
      }).join("");

      return U.pageHeader("Importações", "Acompanhe cargas, alfândega e custos de importação.",
        '<button class="btn btn-primary" data-action="new-import">' + U.icon("plus") + " Nova importação</button") +
        '<div class="mini-stats"><div><span>Cargas ativas</span><strong>' + all.filter(function (i) { return i.status !== "Entregue"; }).length + "</strong></div>" +
        '<div><span>Valor em trânsito</span><strong>' + U.money(all.filter(function (i) { return i.status !== "Entregue"; }).reduce(function (a, i) { return a + i.value; }, 0)) + "</strong></div>" +
        '<div><span>Impostos estimados</span><strong>' + U.money(all.reduce(function (a, i) { return a + i.duties; }, 0)) + "</strong></div></div>" +
        '<div class="card"><div class="card-body table-scroll"><table class="table"><thead><tr><th>ID</th><th>Fornecedor</th><th>Origem</th><th>Porto</th><th>Previsão</th><th>Status</th><th class="right">Custo total</th><th></th></tr></thead><tbody>' + rows + "</tbody></table></div></div>";
    },
    actions: {
      "new-import": function () {
        App.ui.modal({ title: "Nova importação", body: form(), onSubmit: function (d) {
          App.store.add("imports", { invoice: d.invoice, supplier: d.supplier, origin: d.origin, port: d.port, value: Number(d.value), duties: Number(d.duties), items: Number(d.items), eta: d.eta, status: d.status });
          App.ui.toast("Importação cadastrada."); App.render();
        } });
      },
      "view-import": function (el) {
        const U = App.ui, S = App.store, i = S.find("imports", el.dataset.id);
        const body = '<div class="detail-grid"><div><span>Fornecedor</span><strong>' + U.esc(i.supplier) + "</strong></div>" +
          "<div><span>Origem</span><strong>" + U.esc(i.origin) + "</strong></div>" +
          "<div><span>Porto</span><strong>" + U.esc(i.port) + "</strong></div>" +
          "<div><span>Itens</span><strong>" + U.num(i.items) + "</strong></div>" +
          "<div><span>Valor da carga</span><strong>" + U.money(i.value) + "</strong></div>" +
          "<div><span>Impostos</span><strong>" + U.money(i.duties) + "</strong></div></div>" +
          '<h4 class="section-title">Avançar etapa</h4><div class="field full"><select name="status">' + STATUS.map(function (s) {
            return '<option' + (s === i.status ? " selected" : "") + ">" + s + "</option>";
          }).join("") + "</select></div>";
        U.modal({ title: "Importação " + i.invoice, body: body, confirmLabel: "Salvar", onSubmit: function (d) {
          S.update("imports", i.id, { status: d.status }); U.toast("Status atualizado."); App.render();
        } });
      }
    }
  };
})();
