/* Configurações da marca, atalhos e dados. */
(function () {
  const App = (window.App = window.App || {});
  App.views = App.views || {};

  let users = [];
  const isAdmin = function () { return !App.offline && App.user && App.user.role === "admin"; };

  async function loadBackupStatus() {
    const el = document.getElementById("backup-status");
    if (!el || App.offline) return;
    const r = await App.api("/admin/backup", { method: "POST",
      body: JSON.stringify({ action: "status" }) });
    if (!r.ok || !r.data) { el.textContent = "Backup do BD: " + ((r.data && r.data.error) || "não foi possível conferir."); return; }
    el.textContent = (r.data.vencido ? "⚠ " : "") + r.data.aviso +
      (r.data.ultimoExport ? " Último: " + new Date(r.data.ultimoExport).toLocaleString("pt-BR") +
        " (" + r.data.tabelas + " tabelas, " + r.data.registros + " registros)." : "");
  }

  async function loadUsers() {
    if (!isAdmin()) return;
    const result = await App.api("/users");
    if (!result.ok || !result.data) return;
    users = result.data.users || [];
    const box = document.getElementById("users-list");
    if (!box) return;
    box.innerHTML = '<table class="table"><thead><tr><th>Usuário</th><th>Perfil</th><th>Situação</th><th></th></tr></thead><tbody>' +
      users.map(function (u) {
        return "<tr><td><div class=\"cell-main\">" + App.ui.avatar(u.name, 30) + "<div><strong>" + App.ui.esc(u.name) + "</strong><small>" + App.ui.esc(u.email) + "</small></div></div></td>" +
          "<td>" + App.ui.badge(u.role, u.role === "admin" ? "violet" : "gray") + "</td>" +
          "<td>" + App.ui.badge(u.active ? "Ativo" : "Inativo") + "</td>" +
          '<td class="row-actions"><button class="icon-btn" data-action="edit-user" data-id="' + u.id + '">' + App.ui.icon("edit") + "</button>" +
          '<button class="icon-btn danger" data-action="delete-user" data-id="' + u.id + '">' + App.ui.icon("trash") + "</button></td></tr>";
      }).join("") + "</tbody></table>";
  }

  function allNavItems() {
    return App.nav.reduce(function (a, g) { return a.concat(g.items); }, []);
  }

  App.views.settings = {
    render: function () {
      const U = App.ui, b = App.config.brand;
      const navItems = allNavItems();
      const shortcuts = App.store.data.shortcuts || [];
      const chips = navItems.map(function (i) {
        const on = shortcuts.includes(i.id);
        return '<button class="chip ' + (on ? "active" : "") + '" data-action="toggle-shortcut" data-id="' + i.id + '">' +
          U.icon(on ? "check" : "plus", 14) + " " + U.esc(i.label) + "</button>";
      }).join("");

      return U.pageHeader("Configurações", "Personalize a identidade, os atalhos e os dados do sistema.",
        '<button class="btn btn-ghost" data-action="export-data">' + U.icon("download") + " Exportar dados</button>" +
        '<button class="btn btn-primary" data-action="save-brand">' + U.icon("check") + " Salvar alterações</button") +
        '<div class="grid-2"><div class="card"><div class="card-head"><h3>Identidade visual</h3></div><div class="card-body">' +
        '<div class="form-grid" id="brand-form">' +
        U.field("name", "Nome curto da marca", "text", b.name, { required: true }) +
        U.field("initials", "Sigla do logotipo", "text", b.initials, { required: true }) +
        U.field("fullName", "Nome completo", "text", b.fullName, { full: true }) +
        U.field("tagline", "Slogan", "text", b.tagline, { full: true }) +
        U.field("accent", "Cor principal", "color", b.accent) +
        U.field("accentDark", "Cor principal (escura)", "color", b.accentDark) +
        "</div><p class=\"muted small\">O logotipo é gerado a partir da sigla — não usa nenhum recurso de terceiros.</p></div></div>" +
        '<div class="card"><div class="card-head"><h3>Meus atalhos</h3></div><div class="card-body"><p class="muted small">Escolha os módulos que aparecem no Início e na barra lateral.</p><div class="chip-wrap">' + chips + "</div></div></div></div>" +
        (isAdmin() ? '<div class="grid-2"><div class="card"><div class="card-head"><h3>Usuários e acessos</h3>' +
          '<button class="btn btn-mini" data-action="new-user">' + U.icon("plus", 14) + " Novo usuário</button></div>" +
          '<div class="card-body table-scroll" id="users-list"><p class="muted">Carregando usuários...</p></div></div>' +
          '<div class="card"><div class="card-head"><h3>Minha conta</h3></div><div class="card-body">' +
          '<div class="detail-grid"><div><span>Usuário</span><strong>' + U.esc(App.user.name) + "</strong></div>" +
          "<div><span>E-mail</span><strong>" + U.esc(App.user.email) + "</strong></div></div>" +
          '<h4 class="section-title">Alterar senha</h4><div class="form-grid" id="password-form">' +
          U.field("current", "Senha atual", "password", "", { required: true }) +
          U.field("password", "Nova senha", "password", "", { required: true }) +
          "</div><div class=\"button-row\"><button class=\"btn btn-ghost\" data-action=\"change-password\">Salvar nova senha</button></div></div></div></div>" : "") +
        '<div class="card"><div class="card-head"><h3>Dados e backup</h3></div><div class="card-body"><p class="muted small">' +
        (App.offline ? "Modo local: os dados ficam neste navegador (localStorage)." : "Dados persistidos no servidor (Neon Postgres na nuvem; SQLite só no legado local). Exporte para fazer backup ou migrar.") + "</p>" +
        '<div class="button-row"><button class="btn btn-ghost" data-action="backup-bd">' + U.icon("download") + " Backup do BD (.json)</button>" +
        '<button class="btn btn-ghost" data-action="backup-codigo">' + U.icon("download") + " Backup do código (.zip)</button>" +
        '<button class="btn btn-ghost" data-action="backup-restaurar">' + U.icon("upload") + " Restaurar BD…</button>" +
        '<button class="btn btn-ghost" data-action="import-data">' + U.icon("upload") + " Importar JSON</button>" +
        '<button class="btn btn-danger-ghost" data-action="reset-data">' + U.icon("trash") + " Restaurar demonstração</button></div>" +
        '<p class="muted small" id="backup-status">Backup do BD: conferindo o último… (todas as tabelas de dados, menos chaves/usuários/sessões; restaurar grava por id, sem apagar nada)</p>' +
        '<input type="file" id="import-file" accept="application/json" hidden>' +
        '<input type="file" id="backup-file" accept="application/json" hidden></div></div>';
    },
    mount: function () {
      loadUsers();
      loadBackupStatus();
      document.getElementById("backup-file").addEventListener("change", async function (e) {
        const arquivo = e.target.files[0];
        e.target.value = "";
        if (!arquivo) return;
        if (!confirm('Restaurar o backup "' + arquivo.name + '"? Grava por id, sem apagar nada.')) return;
        try {
          const payload = JSON.parse(await arquivo.text());
          const r = await App.api("/admin/backup", { method: "POST",
            body: JSON.stringify({ action: "import", payload: payload }) });
          if (!r.ok) throw new Error((r.data && r.data.error) || "restauração recusada");
          const resumo = Object.entries(r.data.results || {})
            .map(function (par) { return par[0] + ": " + (par[1].error ? "erro (" + par[1].error + ")" : par[1].inserted); })
            .join(" · ");
          App.ui.toast("Restauração concluída (sem apagar nada). " + resumo);
          loadBackupStatus();
        } catch (err) { App.ui.toast("Restauração não feita: " + err.message, "error"); }
      });
      document.getElementById("import-file").addEventListener("change", function (e) {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function () {
          try {
            const parsed = JSON.parse(reader.result);
            if (!parsed.products || !parsed.contacts) throw new Error("Arquivo inválido");
            App.store.replace(parsed);
            App.loadBrand();
            App.ui.toast("Dados importados."); App.render();
          } catch (err) { App.ui.toast("Não foi possível importar o arquivo.", "error"); }
        };
        reader.readAsText(file);
      });
    },
    actions: {
      "save-brand": function () {
        const form = document.getElementById("brand-form");
        const get = function (n) { return form.querySelector("[name=" + n + "]").value; };
        const brand = { name: get("name"), initials: get("initials"), fullName: get("fullName"), tagline: get("tagline"), accent: get("accent"), accentDark: get("accentDark"), accentSoft: get("accent") + "18" };
        App.store.data.brand = brand;
        App.store.save();
        App.loadBrand();
        App.renderSidebar();
        App.ui.toast("Identidade visual atualizada."); App.render();
      },
      "toggle-shortcut": function (el) {
        const list = App.store.data.shortcuts;
        const i = list.indexOf(el.dataset.id);
        if (i >= 0) list.splice(i, 1); else list.push(el.dataset.id);
        App.store.save(); App.render();
      },
      "edit-shortcuts": function () { App.go("settings"); },
      "export-data": function () {
        App.ui.download("dinka01-backup.json", JSON.stringify(App.store.data, null, 2), "application/json");
        App.ui.toast("Backup exportado.");
      },
      "backup-bd": async function () {
        const r = await App.api("/admin/backup", { method: "POST",
          body: JSON.stringify({ action: "export" }) });
        if (!r.ok) { App.ui.toast((r.data && r.data.error) || "Backup não feito.", "error"); return; }
        App.ui.download("dinka01-bd-" + new Date().toISOString().slice(0, 10) + ".json",
          JSON.stringify(r.data.payload, null, 2), "application/json");
        App.ui.toast("Backup do BD baixado: " + r.data.total_tables + " tabelas, " +
          r.data.total_rows + " registros (chaves/usuários/sessões fora).");
        loadBackupStatus();
      },
      "backup-codigo": function () {
        const a = document.createElement("a");
        a.href = "/api/admin/backup-codigo";
        a.download = "dinka01-codigo.zip";
        a.click();
      },
      "backup-restaurar": function () { document.getElementById("backup-file").click(); },
      "import-data": function () { document.getElementById("import-file").click(); },
      "reset-data": function () {
        App.ui.confirm("Restaurar demonstração", "Todos os dados cadastrados serão substituídos pelos dados iniciais.", async function () {
          await App.store.reset(); App.loadBrand(); App.ui.toast("Dados restaurados."); App.render();
        });
      },
      "new-user": function () {
        App.ui.modal({ title: "Novo usuário", body: '<div class="form-grid">' +
          App.ui.field("name", "Nome", "text", "", { required: true }) +
          App.ui.field("email", "E-mail", "email", "", { required: true }) +
          App.ui.field("password", "Senha", "password", "", { required: true }) +
          App.ui.field("role", "Perfil", "select", "user", { options: [{ value: "user", label: "Usuário" }, { value: "admin", label: "Administrador" }] }) +
          "</div>", onSubmit: async function (d) {
            const r = await App.api("/users", { method: "POST", body: JSON.stringify(d) });
            if (!r.ok) { App.ui.toast(r.data && r.data.error || "Erro ao criar usuário.", "error"); return false; }
            App.ui.toast("Usuário criado."); loadUsers();
          } });
      },
      "edit-user": function (el) {
        const u = users.find(function (x) { return String(x.id) === el.dataset.id; });
        App.ui.modal({ title: "Editar usuário", body: '<div class="form-grid">' +
          App.ui.field("name", "Nome", "text", u.name, { required: true }) +
          App.ui.field("email", "E-mail", "email", u.email, { required: true }) +
          App.ui.field("role", "Perfil", "select", u.role, { options: [{ value: "user", label: "Usuário" }, { value: "admin", label: "Administrador" }] }) +
          App.ui.field("active", "Situação", "select", u.active ? "Ativo" : "Inativo", { options: ["Ativo", "Inativo"] }) +
          App.ui.field("password", "Nova senha (opcional)", "password", "", { full: true }) +
          "</div>", onSubmit: async function (d) {
            d.active = d.active === "Ativo";
            const r = await App.api("/users/" + u.id, { method: "PUT", body: JSON.stringify(d) });
            if (!r.ok) { App.ui.toast(r.data && r.data.error || "Erro ao salvar.", "error"); return false; }
            App.ui.toast("Usuário atualizado."); loadUsers();
          } });
      },
      "delete-user": function (el) {
        App.ui.confirm("Excluir usuário", "O acesso deste usuário será removido.", async function () {
          const r = await App.api("/users/" + el.dataset.id, { method: "DELETE", body: "{}" });
          if (!r.ok) { App.ui.toast(r.data && r.data.error || "Erro ao excluir.", "error"); return; }
          App.ui.toast("Usuário excluído."); loadUsers();
        });
      },
      "change-password": function () {
        const form = document.getElementById("password-form");
        const get = function (n) { return form.querySelector("[name=" + n + "]").value; };
        App.api("/change-password", { method: "POST", body: JSON.stringify({ current: get("current"), password: get("password") }) })
          .then(function (r) {
            App.ui.toast(r.ok ? "Senha alterada." : (r.data && r.data.error || "Erro ao alterar senha."), r.ok ? "success" : "error");
          });
      }
    }
  };
})();
