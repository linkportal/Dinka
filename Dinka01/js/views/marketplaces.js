/* Integrações com marketplaces. */
(function () {
  const App = (window.App = window.App || {});
  App.views = App.views || {};

  App.views.marketplaces = {
    render: function () {
      const U = App.ui, S = App.store;
      const rows = S.all("marketplaces").map(function (m) {
        return '<tr><td><div class="cell-main"><span class="market-logo" style="--logo:' + U.esc(m.color) + '">' + U.esc(m.initials) + "</span><strong>" + U.esc(m.name) + "</strong></div></td>" +
          "<td>" + U.badge(m.status) + "</td><td class='right'>" + U.num(m.listings) + "</td><td class='right'>" + U.num(m.orders) + "</td>" +
          "<td class='right'>" + m.fee.toFixed(1).replace(".", ",") + "%</td>" +
          '<td class="row-actions"><button class="btn btn-mini" data-action="sync-market" data-id="' + m.id + '">' + U.icon("refresh", 14) + " Sincronizar</button>" +
          '<button class="icon-btn" data-action="edit-market" data-id="' + m.id + '">' + U.icon("settings") + "</button></td></tr>";
      }).join("");

      return U.pageHeader("Marketplaces", "Anúncios, pedidos e taxas de cada canal em um painel.",
        '<button class="btn btn-primary" data-action="new-market">' + U.icon("plus") + " Adicionar marketplace</button") +
        '<div class="card"><div class="card-body table-scroll"><table class="table"><thead><tr><th>Marketplace</th><th>Conexão</th><th class="right">Anúncios</th><th class="right">Pedidos</th><th class="right">Taxa</th><th></th></tr></thead><tbody>' + rows + "</tbody></table></div></div>";
    },
    actions: {
      "sync-market": function (el) {
        const m = App.store.find("marketplaces", el.dataset.id);
        App.store.update("marketplaces", m.id, { status: "Ativo", listings: m.listings + Math.floor(Math.random() * 4) });
        App.ui.toast(m.name + " sincronizado."); App.render();
      },
      "edit-market": function (el) {
        const m = App.store.find("marketplaces", el.dataset.id);
        App.ui.modal({ title: "Configurar " + m.name, body: '<div class="form-grid">' +
          App.ui.field("status", "Status", "select", m.status, { options: ["Ativo", "Atenção", "Desconectado"] }) +
          App.ui.field("fee", "Taxa (%)", "number", m.fee, { required: true }) +
          App.ui.field("listings", "Anúncios", "number", m.listings, { step: "1" }) + "</div>",
          onSubmit: function (d) {
            App.store.update("marketplaces", m.id, { status: d.status, fee: Number(d.fee), listings: Number(d.listings) });
            App.ui.toast("Configuração salva."); App.render();
          } });
      },
      "new-market": function () {
        App.ui.modal({ title: "Adicionar marketplace", body: '<div class="form-grid">' +
          App.ui.field("name", "Nome", "text", "", { required: true }) +
          App.ui.field("initials", "Sigla", "text", "", { required: true }) +
          App.ui.field("fee", "Taxa (%)", "number", 10) + "</div>",
          onSubmit: function (d) {
            App.store.add("marketplaces", { name: d.name, initials: d.initials.slice(0, 3).toUpperCase(), color: App.config.brand.accent, listings: 0, orders: 0, fee: Number(d.fee) || 0, status: "Desconectado" });
            App.ui.toast("Marketplace adicionado."); App.render();
          } });
      }
    }
  };
})();
