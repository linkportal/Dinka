/* Pedidos de venda. */
(function () {
  const App = (window.App = window.App || {});
  App.views = App.views || {};

  const STATUS = ["Novo", "Em preparação", "Enviado", "Concluído", "Cancelado"];
  const state = { tab: "Todos" };

  function form() {
    const products = App.store.all("products").map(function (p) { return { value: p.id, label: p.sku + " — " + p.name }; });
    const contacts = App.store.all("contacts").filter(function (c) { return c.type !== "Fornecedor"; }).map(function (c) { return { value: c.id, label: c.name + " — " + c.company }; });
    return '<div class="form-grid">' +
      App.ui.field("contactId", "Cliente", "select", "", { options: contacts, required: true }) +
      App.ui.field("channel", "Canal de origem", "select", "Loja própria", { options: ["Loja própria", "Mercado Livre", "Shopee", "Amazon", "TikTok Shop", "Dropship"] }) +
      App.ui.field("productId", "Produto", "select", "", { options: products, required: true }) +
      App.ui.field("qty", "Quantidade", "number", 1, { step: "1", required: true }) +
      App.ui.field("payment", "Forma de pagamento", "select", "Pix", { options: ["Pix", "Cartão", "Boleto", "Mercado Pago"] }) +
      App.ui.field("status", "Status inicial", "select", "Novo", { options: STATUS }) + "</div>";
  }

  App.views.sales = {
    render: function () {
      const U = App.ui, S = App.store;
      const all = S.all("sales");
      const rows = all.filter(function (o) { return state.tab === "Todos" || o.status === state.tab; });
      const open = all.filter(function (o) { return o.status !== "Concluído" && o.status !== "Cancelado"; }).length;
      const total = all.filter(function (o) { return o.status !== "Cancelado"; }).reduce(function (a, o) { return a + S.orderTotal(o); }, 0);

      const tbody = rows.map(function (o) {
        return '<tr><td><a class="link" data-action="view-sale" data-id="' + o.id + '">' + U.esc(o.number) + "</a></td>" +
          "<td>" + U.esc(S.contactName(o.contactId)) + "</td><td>" + U.esc(o.channel) + "</td>" +
          '<td class="right">' + o.items.length + "</td><td>" + U.date(o.date) + "</td><td>" + U.badge(o.status) + "</td>" +
          '<td class="right"><strong>' + U.money(S.orderTotal(o)) + "</strong></td>" +
          '<td class="row-actions"><button class="icon-btn" data-action="view-sale" data-id="' + o.id + '">' + U.icon("eye") + "</button></td></tr>";
      }).join("");

      return U.pageHeader("Pedidos de venda", "Todas as vendas dos seus canais em um único fluxo.",
        '<button class="btn btn-ghost" data-action="export-sales">' + U.icon("download") + " Exportar CSV</button>" +
        '<button class="btn btn-primary" data-action="new-sale">' + U.icon("plus") + " Novo pedido</button") +
        '<div class="mini-stats"><div><span>Pedidos em aberto</span><strong>' + open + "</strong></div>" +
        '<div><span>Total de pedidos</span><strong>' + all.length + "</strong></div>" +
        '<div><span>Valor total</span><strong>' + U.money(total) + "</strong></div></div>" +
        '<div class="card"><div class="card-head">' + U.tabs(["Todos"].concat(STATUS), state.tab, "filter-sales") + "</div>" +
        '<div class="table-scroll"><table class="table"><thead><tr><th>Pedido</th><th>Cliente</th><th>Canal</th><th class="right">Itens</th><th>Data</th><th>Status</th><th class="right">Total</th><th></th></tr></thead><tbody>' +
        (tbody || '<tr><td colspan="8">' + U.empty("Nenhum pedido", "Nenhum pedido com esse status.") + "</td></tr>") + "</tbody></table></div></div>";
    },
    actions: {
      "filter-sales": function (el) { state.tab = el.dataset.id; App.render(); },
      "new-sale": function () {
        App.ui.modal({ title: "Novo pedido de venda", subtitle: "O número do pedido é gerado automaticamente.", body: form(), onSubmit: function (d) {
          const p = App.store.find("products", d.productId);
          const seq = App.store.all("sales").length + 149;
          App.store.add("sales", {
            number: "PV-2026-" + String(seq).padStart(4, "0"), contactId: Number(d.contactId), channel: d.channel,
            date: new Date().toISOString().slice(0, 10), status: d.status, payment: d.payment,
            items: [{ productId: Number(d.productId), qty: Number(d.qty), price: p.price }]
          });
          App.ui.toast("Pedido criado."); App.render();
        } });
      },
      "view-sale": function (el) {
        const S = App.store, U = App.ui, o = S.find("sales", el.dataset.id);
        const lines = o.items.map(function (i) {
          return '<div class="detail-line"><span>' + U.esc(S.productName(i.productId)) + ' <small>x' + i.qty + "</small></span><strong>" + U.money(i.price * i.qty) + "</strong></div>";
        }).join("");
        const body = '<div class="detail-grid"><div><span>Pedido</span><strong>' + U.esc(o.number) + "</strong></div>" +
          "<div><span>Data</span><strong>" + U.date(o.date) + "</strong></div>" +
          "<div><span>Cliente</span><strong>" + U.esc(S.contactName(o.contactId)) + "</strong></div>" +
          "<div><span>Canal</span><strong>" + U.esc(o.channel) + "</strong></div>" +
          "<div><span>Pagamento</span><strong>" + U.esc(o.payment) + "</strong></div>" +
          "<div><span>Total</span><strong>" + U.money(S.orderTotal(o)) + "</strong></div></div>" +
          '<h4 class="section-title">Itens</h4>' + lines +
          '<div class="field full"><label>Atualizar status</label><select name="status">' + STATUS.map(function (s) {
            return '<option' + (s === o.status ? " selected" : "") + ">" + s + "</option>";
          }).join("") + "</select></div>";
        U.modal({ title: "Pedido " + o.number, body: body, confirmLabel: "Salvar status", onSubmit: function (d) {
          S.update("sales", o.id, { status: d.status }); U.toast("Status atualizado."); App.render();
        } });
      },
      "export-sales": function () {
        App.ui.csv("dinka01-pedidos-venda.csv", [["Pedido", "Cliente", "Canal", "Data", "Status", "Total"]].concat(App.store.all("sales").map(function (o) {
          return [o.number, App.store.contactName(o.contactId), o.channel, o.date, o.status, App.store.orderTotal(o)];
        })));
        App.ui.toast("CSV exportado.");
      }
    }
  };
})();
