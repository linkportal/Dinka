/* Categorias em árvore simples. */
(function () {
  const App = (window.App = window.App || {});
  App.views = App.views || {};

  function form(c) {
    c = c || {};
    const opts = [{ value: "", label: "Nenhuma (categoria raiz)" }].concat(App.store.all("categories")
      .filter(function (x) { return x.id !== c.id && !x.parentId; })
      .map(function (x) { return { value: x.id, label: x.name }; }));
    return '<div class="form-grid">' +
      App.ui.field("name", "Nome", "text", c.name, { required: true, full: true, placeholder: "Ex.: Eletrônicos" }) +
      App.ui.field("parentId", "Categoria pai", "select", c.parentId || "", { options: opts }) +
      App.ui.field("color", "Cor", "color", c.color || App.config.brand.accent) + "</div>";
  }

  App.views.categories = {
    render: function () {
      const U = App.ui, S = App.store;
      const cats = S.all("categories");
      const rows = cats.map(function (c) {
        const children = cats.filter(function (x) { return x.parentId === c.id; });
        const count = S.all("products").filter(function (p) { return String(p.categoryId) === String(c.id); }).length;
        return '<tr><td><div class="cell-main">' +
          '<span class="color-dot" style="background:' + U.esc(c.color) + '"></span><div><strong>' + U.esc(c.name) + "</strong>" +
          (children.length ? "<small>" + children.length + " subcategorias</small>" : "") + "</div></div></td>" +
          "<td>" + (c.parentId ? U.esc((S.find("categories", c.parentId) || {}).name || "—") : '<span class="muted">Raiz</span>') + "</td>" +
          "<td>" + U.num(count) + " produtos</td><td class='row-actions'>" +
          '<button class="icon-btn" data-action="edit-category" data-id="' + c.id + '">' + U.icon("edit") + "</button>" +
          '<button class="icon-btn danger" data-action="delete-category" data-id="' + c.id + '">' + U.icon("trash") + "</button></td></tr>";
      }).join("");

      return U.pageHeader("Categorias", "Organize o catálogo uma única vez e use em todos os canais.",
        '<button class="btn btn-primary" data-action="new-category">' + U.icon("plus") + " Nova categoria</button") +
        '<div class="card"><div class="card-body table-scroll"><table class="table"><thead><tr><th>Categoria</th><th>Pai</th><th>Produtos</th><th></th></tr></thead><tbody>' +
        rows + "</tbody></table></div></div>";
    },
    actions: {
      "new-category": function () {
        App.ui.modal({ title: "Nova categoria", body: form(), onSubmit: function (d) {
          if (!d.name) return;
          App.store.add("categories", { name: d.name, parentId: d.parentId ? Number(d.parentId) : null, color: d.color });
          App.ui.toast("Categoria criada."); App.render();
        } });
      },
      "edit-category": function (el) {
        const c = App.store.find("categories", el.dataset.id);
        App.ui.modal({ title: "Editar categoria", body: form(c), onSubmit: function (d) {
          App.store.update("categories", c.id, { name: d.name, parentId: d.parentId ? Number(d.parentId) : null, color: d.color });
          App.ui.toast("Categoria atualizada."); App.render();
        } });
      },
      "delete-category": function (el) {
        App.ui.confirm("Excluir categoria", "Produtos desta categoria ficarão sem categoria.", function () {
          App.store.remove("categories", el.dataset.id); App.ui.toast("Categoria excluída."); App.render();
        });
      }
    }
  };
})();
