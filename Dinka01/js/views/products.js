/* Cadastro centralizado de produtos. */
(function () {
  const App = (window.App = window.App || {});
  App.views = App.views || {};

  const state = { search: "", category: "Todos", status: "Todos", channel: "Todos" };

  function channels() {
    return ["Loja própria", "Mercado Livre", "Shopee", "Amazon", "TikTok Shop", "Dropship", "Importação"];
  }

  function filtered() {
    return App.store.all("products").filter(function (p) {
      const q = state.search.toLowerCase();
      return (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)) &&
        (state.category === "Todos" || String(p.categoryId) === state.category) &&
        (state.status === "Todos" || p.status === state.status) &&
        (state.channel === "Todos" || p.channel === state.channel);
    });
  }

  function form(p) {
    p = p || {};
    const cats = App.store.all("categories").map(function (c) { return { value: c.id, label: c.name }; });
    return '<div class="form-grid">' +
      App.ui.field("name", "Nome do produto", "text", p.name, { required: true, placeholder: "Ex.: Fone Bluetooth Pro", full: true }) +
      App.ui.field("sku", "SKU", "text", p.sku, { required: true, placeholder: "NX-0000" }) +
      App.ui.field("categoryId", "Categoria", "select", p.categoryId || cats[0] && cats[0].value, { options: cats, required: true }) +
      App.ui.field("price", "Preço de venda (R$)", "number", p.price != null ? p.price : 0, { required: true }) +
      App.ui.field("cost", "Custo (R$)", "number", p.cost != null ? p.cost : 0, { required: true }) +
      App.ui.field("stock", "Estoque", "number", p.stock != null ? p.stock : 0, { step: "1", required: true }) +
      App.ui.field("minStock", "Estoque mínimo", "number", p.minStock != null ? p.minStock : 5, { step: "1" }) +
      App.ui.field("supplier", "Fornecedor", "text", p.supplier, { placeholder: "Nome do fornecedor" }) +
      App.ui.field("channel", "Canal principal", "select", p.channel || "Loja própria", { options: channels() }) +
      App.ui.field("status", "Status", "select", p.status || "Ativo", { options: ["Ativo", "Rascunho", "Sem estoque"] }) +
      App.ui.field("description", "Descrição", "textarea", p.description, { full: true, rows: 3 }) + "</div>";
  }

  function save(payload, id, close) {
    if (!payload.name || !payload.sku) return;
    const data = {
      name: payload.name, sku: payload.sku, categoryId: Number(payload.categoryId),
      price: Number(payload.price), cost: Number(payload.cost), stock: Number(payload.stock),
      minStock: Number(payload.minStock), supplier: payload.supplier, channel: payload.channel,
      status: payload.status, description: payload.description
    };
    if (id) App.store.update("products", id, data);
    else App.store.add("products", data);
    App.ui.toast(id ? "Produto atualizado." : "Produto criado.");
    App.render();
  }

  App.views.products = {
    render: function () {
      const U = App.ui, S = App.store;
      const rows = filtered();
      const totalValue = rows.reduce(function (a, p) { return a + p.stock * p.price; }, 0);
      const low = rows.filter(function (p) { return p.stock <= p.minStock; }).length;

      const tbody = rows.map(function (p) {
        const cat = S.find("categories", p.categoryId);
        const margin = p.price > 0 ? Math.round((p.price - p.cost) / p.price * 100) : 0;
        return '<tr><td><div class="cell-main"><span class="cell-icon">' + U.icon("box") + "</span><div><strong>" + U.esc(p.name) + "</strong><small>" + U.esc(p.sku) + "</small></div></div></td>" +
          "<td>" + U.esc(cat ? cat.name : "—") + "</td>" +
          '<td><span class="stock' + (p.stock <= p.minStock ? " low" : "") + '">' + U.num(p.stock) + "</span></td>" +
          "<td class='right'>" + U.money(p.price) + '<small class="cell-note">' + margin + "% margem</small></td>" +
          "<td>" + U.esc(p.channel) + "</td><td>" + U.badge(p.status) + "</td>" +
          '<td class="row-actions"><button class="icon-btn" data-action="edit-product" data-id="' + p.id + '" title="Editar">' + U.icon("edit") + "</button>" +
          '<button class="icon-btn" data-action="duplicate-product" data-id="' + p.id + '" title="Duplicar">' + U.icon("copy") + "</button>" +
          '<button class="icon-btn danger" data-action="delete-product" data-id="' + p.id + '" title="Excluir">' + U.icon("trash") + "</button></td></tr>";
      }).join("");

      return U.pageHeader("Produtos", "Cadastro único, distribuído para todas as lojas e canais.",
        '<button class="btn btn-ghost" data-action="export-products">' + U.icon("download") + " Exportar CSV</button>" +
        '<button class="btn btn-primary" data-action="new-product">' + U.icon("plus") + " Novo produto</button") +
        '<div class="mini-stats"><div><span>Produtos listados</span><strong>' + rows.length + "</strong></div>" +
        '<div><span>Valor em estoque</span><strong>' + U.money(totalValue) + "</strong></div>" +
        '<div><span>Estoque baixo</span><strong class="warn">' + low + "</strong></div></div>" +
        '<div class="card"><div class="toolbar">' +
        '<div class="search-box">' + U.icon("search") + '<input id="product-search" type="search" placeholder="Buscar por nome ou SKU..." value="' + U.esc(state.search) + '"></div>' +
        '<select id="filter-category"><option value="Todos">Todas as categorias</option>' + S.all("categories").map(function (c) {
          return '<option value="' + c.id + '"' + (String(c.id) === state.category ? " selected" : "") + ">" + U.esc(c.name) + "</option>";
        }).join("") + "</select>" +
        '<select id="filter-status"><option value="Todos">Todos os status</option>' + ["Ativo", "Rascunho", "Sem estoque"].map(function (s) {
          return '<option' + (s === state.status ? " selected" : "") + ">" + s + "</option>";
        }).join("") + "</select>" +
        '<select id="filter-channel"><option value="Todos">Todos os canais</option>' + channels().map(function (s) {
          return '<option' + (s === state.channel ? " selected" : "") + ">" + s + "</option>";
        }).join("") + "</select></div>" +
        '<div class="table-scroll"><table class="table"><thead><tr><th>Produto</th><th>Categoria</th><th>Estoque</th><th class="right">Preço</th><th>Canal</th><th>Status</th><th></th></tr></thead><tbody>' +
        (tbody || '<tr><td colspan="7">' + U.empty("Nenhum produto encontrado", "Ajuste os filtros ou cadastre um novo produto.") + "</td></tr>") +
        "</tbody></table></div></div>";
    },
    mount: function () {
      const bind = function (id, key) {
        const el = document.getElementById(id);
        el.addEventListener("input", function () { state[key] = el.value; App.render(); setTimeout(function () { const n = document.getElementById(id); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 0); });
      };
      bind("product-search", "search");
      ["filter-category", "filter-status", "filter-channel"].forEach(function (id, i) {
        const el = document.getElementById(id);
        el.addEventListener("change", function () { state[["category", "status", "channel"][i]] = el.value; App.render(); });
      });
    },
    actions: {
      "new-product": function () {
        App.ui.modal({ title: "Novo produto", subtitle: "O produto ficará disponível para todos os canais.", body: form(), onSubmit: function (p) { save(p); } });
      },
      "edit-product": function (el) {
        const p = App.store.find("products", el.dataset.id);
        App.ui.modal({ title: "Editar produto", subtitle: p.sku, body: form(p), onSubmit: function (data) { save(data, p.id); } });
      },
      "duplicate-product": function (el) {
        const p = Object.assign({}, App.store.find("products", el.dataset.id));
        delete p.id;
        p.name += " (cópia)";
        p.sku += "-C";
        App.store.add("products", p);
        App.ui.toast("Produto duplicado.");
        App.render();
      },
      "delete-product": function (el) {
        App.ui.confirm("Excluir produto", "Esta ação não pode ser desfeita.", function () {
          App.store.remove("products", el.dataset.id);
          App.ui.toast("Produto excluído.");
          App.render();
        });
      },
      "export-products": function () {
        App.ui.csv("dinka01-produtos.csv", [["SKU", "Nome", "Categoria", "Preço", "Custo", "Estoque", "Canal", "Status"]].concat(
          App.store.all("products").map(function (p) {
            const c = App.store.find("categories", p.categoryId);
            return [p.sku, p.name, c ? c.name : "", p.price, p.cost, p.stock, p.channel, p.status];
          })
        ));
        App.ui.toast("CSV exportado.");
      }
    }
  };
})();
