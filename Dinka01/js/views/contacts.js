/* CRM: contatos, leads e fornecedores. */
(function () {
  const App = (window.App = window.App || {});
  App.views = App.views || {};

  const state = { tab: "Todos", search: "" };

  function form(c) {
    c = c || {};
    return '<div class="form-grid">' +
      App.ui.field("name", "Nome", "text", c.name, { required: true }) +
      App.ui.field("company", "Empresa", "text", c.company) +
      App.ui.field("email", "E-mail", "email", c.email) +
      App.ui.field("phone", "Telefone", "text", c.phone) +
      App.ui.field("type", "Tipo", "select", c.type || "Cliente", { options: ["Cliente", "Lead", "Fornecedor"] }) +
      App.ui.field("status", "Status", "select", c.status || "Ativo", { options: ["Ativo", "Novo", "Em negociação", "Inativo"] }) +
      App.ui.field("city", "Cidade/UF", "text", c.city) +
      App.ui.field("tags", "Tags (separadas por vírgula)", "text", (c.tags || []).join(", "), { full: true }) + "</div>";
  }

  App.views.contacts = {
    render: function () {
      const U = App.ui, S = App.store;
      const rows = S.all("contacts").filter(function (c) {
        const q = state.search.toLowerCase();
        return (state.tab === "Todos" || c.type === state.tab) &&
          (!q || (c.name + " " + c.company + " " + c.email).toLowerCase().includes(q));
      });
      const counts = ["Todos", "Cliente", "Lead", "Fornecedor"].map(function (t) {
        return t + " (" + (t === "Todos" ? S.all("contacts").length : S.all("contacts").filter(function (c) { return c.type === t; }).length) + ")";
      });

      const tbody = rows.map(function (c) {
        const orders = S.all("sales").filter(function (o) { return o.contactId === c.id; }).length;
        return '<tr><td><div class="cell-main">' + U.avatar(c.name) + "<div><strong>" + U.esc(c.name) + "</strong><small>" + U.esc(c.email) + "</small></div></div></td>" +
          "<td>" + U.esc(c.company || "—") + "</td><td>" + U.badge(c.type) + "</td><td>" + U.badge(c.status) + "</td>" +
          "<td>" + U.esc(c.city || "—") + "</td><td class='right'>" + orders + "</td>" +
          '<td class="row-actions"><button class="icon-btn" data-action="view-contact" data-id="' + c.id + '" title="Ver">' + U.icon("eye") + "</button>" +
          '<button class="icon-btn" data-action="edit-contact" data-id="' + c.id + '" title="Editar">' + U.icon("edit") + "</button>" +
          '<button class="icon-btn danger" data-action="delete-contact" data-id="' + c.id + '" title="Excluir">' + U.icon("trash") + "</button></td></tr>";
      }).join("");

      return U.pageHeader("Contatos / CRM", "Clientes, leads e fornecedores em uma única base.",
        '<button class="btn btn-ghost" data-action="export-contacts">' + U.icon("download") + " Exportar CSV</button>" +
        '<button class="btn btn-primary" data-action="new-contact">' + U.icon("plus") + " Novo contato</button") +
        '<div class="card"><div class="card-head">' + U.tabs(counts, state.tab + " (" + (state.tab === "Todos" ? S.all("contacts").length : S.all("contacts").filter(function (c) { return c.type === state.tab; }).length) + ")", "filter-contacts") +
        '<div class="search-box small">' + U.icon("search") + '<input id="contact-search" type="search" placeholder="Buscar contato..." value="' + U.esc(state.search) + '"></div></div>' +
        '<div class="table-scroll"><table class="table"><thead><tr><th>Contato</th><th>Empresa</th><th>Tipo</th><th>Status</th><th>Localização</th><th class="right">Pedidos</th><th></th></tr></thead><tbody>' +
        (tbody || '<tr><td colspan="7">' + U.empty("Nenhum contato encontrado", "Tente outro termo ou cadastre um contato.") + "</td></tr>") +
        "</tbody></table></div></div>";
    },
    mount: function () {
      const el = document.getElementById("contact-search");
      el.addEventListener("input", function () {
        state.search = el.value;
        App.render();
        setTimeout(function () { const n = document.getElementById("contact-search"); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 0);
      });
    },
    actions: {
      "filter-contacts": function (el) { state.tab = el.dataset.id.replace(/ \(\d+\)$/, ""); App.render(); },
      "new-contact": function () {
        App.ui.modal({ title: "Novo contato", body: form(), onSubmit: function (d) {
          if (!d.name) return;
          App.store.add("contacts", { name: d.name, company: d.company, email: d.email, phone: d.phone, type: d.type, status: d.status, city: d.city, tags: d.tags.split(",").map(function (t) { return t.trim(); }).filter(Boolean) });
          App.ui.toast("Contato criado."); App.render();
        } });
      },
      "edit-contact": function (el) {
        const c = App.store.find("contacts", el.dataset.id);
        App.ui.modal({ title: "Editar contato", body: form(c), onSubmit: function (d) {
          App.store.update("contacts", c.id, { name: d.name, company: d.company, email: d.email, phone: d.phone, type: d.type, status: d.status, city: d.city, tags: d.tags.split(",").map(function (t) { return t.trim(); }).filter(Boolean) });
          App.ui.toast("Contato atualizado."); App.render();
        } });
      },
      "delete-contact": function (el) {
        App.ui.confirm("Excluir contato", "Pedidos e conversas deste contato serão mantidos, mas sem vínculo.", function () {
          App.store.remove("contacts", el.dataset.id); App.ui.toast("Contato excluído."); App.render();
        });
      },
      "view-contact": function (el) {
        const S = App.store, U = App.ui, c = S.find("contacts", el.dataset.id);
        const orders = S.all("sales").filter(function (o) { return o.contactId === c.id; });
        const total = orders.reduce(function (a, o) { return a + S.orderTotal(o); }, 0);
        const body = '<div class="detail-profile">' + U.avatar(c.name, 56) + "<div><h4>" + U.esc(c.name) + "</h4><p>" + U.esc(c.company || "—") + "</p>" +
          U.badge(c.type) + " " + U.badge(c.status) + "</div></div>" +
          '<div class="detail-grid"><div><span>E-mail</span><strong>' + U.esc(c.email || "—") + "</strong></div>" +
          "<div><span>Telefone</span><strong>" + U.esc(c.phone || "—") + "</strong></div>" +
          "<div><span>Cidade</span><strong>" + U.esc(c.city || "—") + "</strong></div>" +
          "<div><span>Valor em pedidos</span><strong>" + U.money(total) + "</strong></div></div>" +
          '<div class="tag-row">' + (c.tags || []).map(function (t) { return '<span class="chip">' + U.esc(t) + "</span>"; }).join("") + "</div>" +
          '<h4 class="section-title">Pedidos (' + orders.length + ")</h4>" +
          (orders.length ? orders.map(function (o) { return '<div class="detail-line"><span>' + U.esc(o.number) + "</span>" + U.badge(o.status) + "<strong>" + U.money(S.orderTotal(o)) + "</strong></div>"; }).join("") : '<p class="muted">Nenhum pedido registrado.</p>');
        U.modal({ title: "Detalhes do contato", body: body, confirmLabel: "Fechar", cancelLabel: "Cancelar", onSubmit: function () {} });
        const foot = document.querySelector(".modal-foot");
        if (foot) foot.querySelector(".btn-ghost").textContent = "Fechar";
      }
    }
  };
})();
