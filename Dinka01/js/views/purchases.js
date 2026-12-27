/* Pedidos de compra e recebimento de estoque. */
(function () {
  const App = (window.App = window.App || {});
  App.views = App.views || {};

  const STATUS = ["Aguardando", "Em trânsito", "Recebido", "Cancelado"];
  const state = { tab: "Todos" };

  function form() {
    const suppliers = App.store.all("contacts").filter(function (c) { return c.type === "Fornecedor"; }).map(function (c) { return { value: c.id, label: c.name + " — " + c.company }; });
    const products = App.store.all("products").map(function (p) { return { value: p.id, label: p.sku + " — " + p.name }; });
    return '<div class="form-grid">' +
      App.ui.field("supplierId", "Fornecedor", "select", "", { options: suppliers, required: true }) +
      App.ui.field("productId", "Produto", "select", "", { options: products, required: true }) +
      App.ui.field("qty", "Quantidade", "number", 10, { step: "1", required: true }) +
      App.ui.field("cost", "Custo unitário (R$)", "number", 0, { required: true }) +
      App.ui.field("expected", "Previsão de entrega", "date", new Date().toISOString().slice(0, 10), { required: true }) +
      App.ui.field("status", "Status", "select", "Aguardando", { options: STATUS }) + "</div>";
  }

  App.views.purchases = {
    render: function () {
      const U = App.ui, S = App.store;
      const all = S.all("purchases");
      const rows = all.filter(function (o) { return state.tab === "Todos" || o.status === state.tab; });
      const committed = all.filter(function (o) { return o.status !== "Cancelado" && o.status !== "Recebido"; }).reduce(function (a, o) { return a + S.orderTotal(o); }, 0);

      const tbody = rows.map(function (o) {
        const supplier = S.find("contacts", o.supplierId) || { name: "Fornecedor" };
        return '<tr><td><a class="link" data-action="view-purchase" data-id="' + o.id + '">' + U.esc(o.number) + "</a></td>" +
          "<td>" + U.esc(supplier.name) + "</td><td>" + U.date(o.date) + "</td><td>" + U.date(o.expected) + "</td>" +
          "<td>" + U.badge(o.status) + '</td><td class="right"><strong>' + U.money(S.orderTotal(o)) + "</strong></td>" +
          '<td class="row-actions">' + (o.status !== "Recebido" && o.status !== "Cancelado" ? '<button class="btn btn-mini" data-action="receive-purchase" data-id="' + o.id + '">Receber</button>' : "") +
          '<button class="icon-btn" data-action="view-purchase" data-id="' + o.id + '">' + U.icon("eye") + "</button></td></tr>";
      }).join("");

      return U.pageHeader("Pedidos de compra", "Reposição de estoque, fornecedores e recebimentos.",
        '<button class="btn btn-primary" data-action="new-purchase">' + U.icon("plus") + " Novo pedido</button") +
        '<div class="mini-stats"><div><span>Em aberto</span><strong>' + all.filter(function (o) { return o.status === "Aguardando" || o.status === "Em trânsito"; }).length + "</strong></div>" +
        '<div><span>Valor comprometido</span><strong>' + U.money(committed) + "</strong></div>" +
        '<div><span>Fornecedores ativos</span><strong>' + S.all("contacts").filter(function (c) { return c.type === "Fornecedor" && c.status === "Ativo"; }).length + "</strong></div></div>" +
        '<div class="card"><div class="card-head">' + U.tabs(["Todos"].concat(STATUS), state.tab, "filter-purchases") + "</div>" +
        '<div class="table-scroll"><table class="table"><thead><tr><th>Pedido</th><th>Fornecedor</th><th>Emissão</th><th>Previsão</th><th>Status</th><th class="right">Total</th><th></th></tr></thead><tbody>' +
        (tbody || '<tr><td colspan="7">' + U.empty("Nenhum pedido de compra", "Cadastre um pedido para começar.") + "</td></tr>") + "</tbody></table></div></div>";
    },
    actions: {
      "filter-purchases": function (el) { state.tab = el.dataset.id; App.render(); },
      "new-purchase": function () {
        App.ui.modal({ title: "Novo pedido de compra", body: form(), onSubmit: function (d) {
          const seq = App.store.all("purchases").length + 53;
          App.store.add("purchases", {
            number: "PC-2026-" + String(seq).padStart(4, "0"), supplierId: Number(d.supplierId),
            date: new Date().toISOString().slice(0, 10), expected: d.expected, status: d.status,
            items: [{ productId: Number(d.productId), qty: Number(d.qty), price: Number(d.cost) }]
          });
          App.ui.toast("Pedido de compra criado."); App.render();
        } });
      },
      "view-purchase": function (el) {
        const S = App.store, U = App.ui, o = S.find("purchases", el.dataset.id);
        const supplier = S.find("contacts", o.supplierId) || { name: "—" };
        const lines = o.items.map(function (i) {
          return '<div class="detail-line"><span>' + U.esc(S.productName(i.productId)) + " <small>x" + i.qty + "</small></span><strong>" + U.money(i.price * i.qty) + "</strong></div>";
        }).join("");
        const body = '<div class="detail-grid"><div><span>Pedido</span><strong>' + U.esc(o.number) + "</strong></div>" +
          "<div><span>Fornecedor</span><strong>" + U.esc(supplier.name) + "</strong></div>" +
          "<div><span>Previsão</span><strong>" + U.date(o.expected) + "</strong></div>" +
          "<div><span>Total</span><strong>" + U.money(S.orderTotal(o)) + "</strong></div></div>" +
          '<h4 class="section-title">Itens</h4>' + lines +
          '<div class="field full"><label>Atualizar status</label><select name="status">' + STATUS.map(function (s) {
            return '<option' + (s === o.status ? " selected" : "") + ">" + s + "</option>";
          }).join("") + "</select></div>";
        U.modal({ title: "Pedido " + o.number, body: body, confirmLabel: "Salvar status", onSubmit: function (d) {
          if (d.status === "Recebido" && o.status !== "Recebido") App.receivePurchase(o);
          else S.update("purchases", o.id, { status: d.status });
          U.toast("Status atualizado."); App.render();
        } });
      },
      "receive-purchase": function (el) {
        const o = App.store.find("purchases", el.dataset.id);
        App.receivePurchase(o);
        App.ui.toast("Estoque atualizado com o recebimento.");
        App.render();
      }
    }
  };

  App.receivePurchase = function (o) {
    o.items.forEach(function (i) {
      const p = App.store.find("products", i.productId);
      if (p) App.store.update("products", p.id, { stock: Number(p.stock) + Number(i.qty), status: "Ativo" });
    });
    App.store.update("purchases", o.id, { status: "Recebido" });
  };
})();
