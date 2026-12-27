/* Página inicial: indicadores, gráficos e atalhos. */
(function () {
  const App = (window.App = window.App || {});
  App.views = App.views || {};

  App.views.dashboard = {
    render: function () {
      const S = App.store, U = App.ui;
      const sales = S.all("sales");
      const revenue = sales.filter(function (o) { return o.status !== "Cancelado"; }).reduce(function (a, o) { return a + S.orderTotal(o); }, 0);
      const products = S.all("products");
      const stockValue = products.reduce(function (a, p) { return a + p.stock * p.price; }, 0);
      const lowStock = products.filter(function (p) { return p.stock <= p.minStock; }).length;
      const unread = S.all("conversations").filter(function (c) { return c.unread; }).length;
      const pending = sales.filter(function (o) { return o.status === "Novo" || o.status === "Em preparação"; }).length;
      const imports = S.all("imports").filter(function (i) { return i.status === "Em trânsito" || i.status === "Na alfândega"; }).length;
      const balance = S.all("transactions").reduce(function (a, t) { return a + (t.type === "Receita" ? t.amount : -t.amount); }, 0);
      const brand = App.config.brand;

      const kpis = [
        { label: "Faturamento em aberto", value: U.money(revenue), icon: "chart", tone: "indigo", detail: "+" + U.money(12840) + " vs. período anterior" },
        { label: "Pedidos pendentes", value: U.num(pending), icon: "cart", tone: "amber", detail: "Novos + em preparação" },
        { label: "Valor em estoque", value: U.money(stockValue), icon: "box", tone: "cyan", detail: lowStock + " itens abaixo do mínimo" },
        { label: "Mensagens não lidas", value: U.num(unread), icon: "inbox", tone: "violet", detail: "Inbox unificado" },
        { label: "Saldo consolidado", value: U.money(balance), icon: "wallet", tone: "green", detail: "Todas as contas" },
        { label: "Importações ativas", value: U.num(imports), icon: "plane", tone: "rose", detail: "Em trânsito / alfândega" }
      ];

      const line = U.lineChart([
        { name: "Faturamento", color: brand.accent, values: [28, 41, 36, 52, 48, 66, 74] },
        { name: "Pedidos", color: "#22d3ee", values: [18, 24, 21, 33, 29, 41, 46] }
      ], ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"]);

      const bars = U.barChart(S.all("channels").slice(0, 5).map(function (c) {
        return { label: c.name.split(" ")[0], value: c.orders, color: brand.accent };
      }));

      const recentSales = sales.slice(0, 5).map(function (o) {
        return '<tr><td><a href="#/sales" class="link">' + U.esc(o.number) + "</a></td><td>" + U.esc(S.contactName(o.contactId)) + "</td>" +
          "<td>" + U.esc(o.channel) + "</td><td>" + U.badge(o.status) + "</td><td class='right'>" + U.money(S.orderTotal(o)) + "</td></tr>";
      }).join("");

      const shortcuts = S.data.shortcuts.map(function (id) {
        const meta = App.routeMeta[id];
        if (!meta) return "";
        const item = App.nav.reduce(function (a, g) { return a.concat(g.items); }, []).find(function (i) { return i.id === id; });
        return '<a class="shortcut" href="#/' + id + '"><span class="shortcut-icon">' + U.icon(item ? item.icon : "grid") + "</span><span>" + U.esc(meta.title) + "</span></a>";
      }).join("");

      const inbox = S.all("conversations").filter(function (c) { return c.unread; }).slice(0, 3).map(function (c) {
        return '<button class="activity-item" data-action="open-conversation" data-id="' + c.id + '">' + U.avatar(S.contactName(c.contactId), 32) +
          '<span><strong>' + U.esc(S.contactName(c.contactId)) + "</strong><small>" + U.esc(c.subject) + "</small></span>" + U.badge(c.channel, "blue") + "</button>";
      }).join("") || '<p class="muted">Nenhuma mensagem não lida.</p>';

      return U.pageHeader("Visão geral", "Bem-vindo de volta — aqui está o resumo da sua operação.",
        '<button class="btn btn-ghost" data-action="open-ai">' + U.icon("sparkles") + " Perguntar à IA</button>" +
        '<a class="btn btn-primary" href="#/products">' + U.icon("plus") + " Novo produto</a>") +
        '<div class="hero"><div class="hero-copy"><span class="hero-kicker">' + U.icon("sparkles") + " " + U.esc(brand.tagline) + "</span>" +
        "<h2>Toda a sua operação em um só lugar.</h2><p>Lojas, marketplaces, dropship, importações, estoque, pedidos, clientes e finanças sincronizados na mesma malha.</p>" +
        '<div class="hero-actions"><a href="#/channels" class="btn btn-light">' + U.icon("link") + ' Conectar canal</a><a href="#/sales" class="btn btn-outline-light">' + U.icon("cart") + " Ver pedidos</a></div></div>" +
        '<div class="hero-art"><div class="orb orb-1"></div><div class="orb orb-2"></div><div class="hero-logo">' + U.esc(brand.initials) + "</div></div></div>" +
        '<div class="kpi-grid">' + kpis.map(function (k) {
          return '<div class="kpi-card"><div class="kpi-top"><span class="kpi-icon kpi-' + k.tone + '">' + U.icon(k.icon) + "</span><span class=\"kpi-more\">" + U.icon("more") + "</span></div>" +
            '<span class="kpi-label">' + U.esc(k.label) + '</span><strong class="kpi-value">' + U.esc(k.value) + '</strong><span class="kpi-detail">' + U.esc(k.detail) + "</span></div>";
        }).join("") + "</div>" +
        '<div class="grid-2"><div class="card"><div class="card-head"><h3>Faturamento e pedidos</h3><span class="pill">Últimos 7 dias</span></div><div class="card-body">' + line + "</div></div>" +
        '<div class="card"><div class="card-head"><h3>Pedidos por canal</h3><a href="#/channels" class="link">Ver todos</a></div><div class="card-body">' + bars + "</div></div></div>" +
        '<div class="grid-3"><div class="card span-2"><div class="card-head"><h3>Pedidos recentes</h3><a href="#/sales" class="link">Ver todos</a></div>' +
        '<div class="card-body table-scroll"><table class="table"><thead><tr><th>Pedido</th><th>Cliente</th><th>Canal</th><th>Status</th><th class="right">Total</th></tr></thead><tbody>' + recentSales + "</tbody></table></div></div>" +
        '<div class="stack"><div class="card"><div class="card-head"><h3>Meus atalhos</h3><button class="icon-btn" data-action="edit-shortcuts" title="Editar atalhos">' + U.icon("settings") + "</button></div>" +
        '<div class="card-body"><div class="shortcuts">' + shortcuts + "</div></div></div>" +
        '<div class="card"><div class="card-head"><h3>Inbox</h3><a href="#/inbox" class="link">Abrir</a></div><div class="card-body">' + inbox + '</div></div></div></div>';
    },
    actions: {
      "open-conversation": function (el) { App.go("inbox"); setTimeout(function () { App.selectConversation(el.dataset.id); }, 60); }
    }
  };
})();
