/* Lojas e canais conectados. */
(function () {
  const App = (window.App = window.App || {});
  App.views = App.views || {};

  const icons = { "E-commerce": "store", "Marketplace": "globe", "Dropship": "box", "Importação": "plane" };

  App.views.channels = {
    render: function () {
      const U = App.ui, S = App.store;
      const channels = S.all("channels");
      const cards = channels.map(function (c) {
        return '<div class="card channel-card"><div class="card-head"><span class="channel-icon">' + U.icon(icons[c.type] || "link") + "</span>" +
          U.badge(c.status) + "</div><div class=\"card-body\"><h3>" + U.esc(c.name) + "</h3><p class=\"muted\">" + U.esc(c.type) + "</p>" +
          '<div class="channel-stats"><div><span>Pedidos</span><strong>' + U.num(c.orders) + "</strong></div><div><span>Receita</span><strong>" + U.money(c.revenue) + "</strong></div></div>" +
          '<div class="channel-foot"><span class="sync-info">' + U.icon("clock", 14) + " " + U.esc(c.lastSync) + "</span>" +
          '<button class="btn btn-mini" data-action="sync-channel" data-id="' + c.id + '">' + U.icon("refresh", 14) + " Sincronizar</button></div></div></div>";
      }).join("");

      return U.pageHeader("Lojas e canais", "Conecte cada operação e mantenha o catálogo sincronizado.",
        '<button class="btn btn-primary" data-action="new-channel">' + U.icon("plus") + " Conectar canal</button") +
        '<div class="mini-stats"><div><span>Canais conectados</span><strong>' + channels.filter(function (c) { return c.status === "Conectado"; }).length + "/" + channels.length + "</strong></div>" +
        '<div><span>Pedidos somados</span><strong>' + U.num(channels.reduce(function (a, c) { return a + c.orders; }, 0)) + "</strong></div>" +
        '<div><span>Receita somada</span><strong>' + U.money(channels.reduce(function (a, c) { return a + c.revenue; }, 0)) + "</strong></div></div>" +
        '<div class="card-grid">' + cards + "</div>";
    },
    actions: {
      "sync-channel": function (el) {
        const c = App.store.update("channels", el.dataset.id, { lastSync: "agora", status: "Conectado" });
        App.ui.toast(c.name + " sincronizado."); App.render();
      },
      "new-channel": function () {
        App.ui.modal({ title: "Conectar canal", subtitle: "Demonstração: o canal entra na lista de monitoramento.", body: '<div class="form-grid">' +
          App.ui.field("name", "Nome do canal", "text", "", { required: true, full: true, placeholder: "Ex.: Loja Shopify" }) +
          App.ui.field("type", "Tipo", "select", "E-commerce", { options: ["E-commerce", "Marketplace", "Dropship", "Importação"] }) +
          App.ui.field("status", "Status", "select", "Conectado", { options: ["Conectado", "Atenção", "Desconectado"] }) + "</div>",
          onSubmit: function (d) {
            App.store.add("channels", { name: d.name, type: d.type, status: d.status, orders: 0, revenue: 0, lastSync: "agora" });
            App.ui.toast("Canal adicionado."); App.render();
          } });
      }
    }
  };
})();
