/* Auditoria de ações do sistema (somente administradores). */
(function () {
  const App = (window.App = window.App || {});
  App.views = App.views || {};

  let entries = [];
  let filter = "Todas";

  const groups = [
    { label: "Todas", prefix: "" },
    { label: "Acessos", prefix: "auth." },
    { label: "Dados", prefix: "data." },
    { label: "Usuários", prefix: "user." }
  ];

  const labels = {
    "auth.login": "Entrada",
    "auth.logout": "Saída",
    "auth.password": "Senha alterada",
    "data.save": "Dados salvos",
    "data.reset": "Dados restaurados",
    "user.create": "Usuário criado",
    "user.update": "Usuário atualizado",
    "user.delete": "Usuário excluído"
  };

  function allowed() {
    return !App.offline && App.user && App.user.role === "admin";
  }

  function stamp(at) {
    const value = String(at || "");
    if (value.length < 16) return value || "—";
    return value.slice(8, 10) + "/" + value.slice(5, 7) + "/" + value.slice(0, 4) + " " + value.slice(11, 16);
  }

  function tone(action) {
    if (action.indexOf("auth.") === 0) return "blue";
    if (action.indexOf("data.") === 0) return "green";
    if (action.indexOf("user.") === 0) return "violet";
    return "gray";
  }

  function visible() {
    const group = groups.find(function (g) { return g.label === filter; });
    if (!group || !group.prefix) return entries;
    return entries.filter(function (e) { return e.action.indexOf(group.prefix) === 0; });
  }

  function paint() {
    const box = document.getElementById("audit-rows");
    if (!box) return;
    const rows = visible();
    const count = document.getElementById("audit-count");
    if (count) count.textContent = "Últimos " + rows.length + " eventos";
    box.innerHTML = rows.length ? rows.map(function (e) {
      return "<tr><td>" + App.ui.esc(stamp(e.at)) + "</td>" +
        "<td><div class='cell-main'>" + App.ui.avatar(e.user_name, 28) +
        "<div><strong>" + App.ui.esc(e.user_name) + "</strong></div></div></td>" +
        "<td>" + App.ui.badge(labels[e.action] || e.action, tone(e.action)) + "</td>" +
        "<td class='small muted'>" + App.ui.esc(e.detail) + "</td></tr>";
    }).join("") : '<tr><td colspan="4" class="center muted small">Nenhum registro para este filtro.</td></tr>';
  }

  async function load(showToast) {
    if (!allowed()) return;
    const result = await App.api("/audit?limit=300");
    if (!result.ok || !result.data) {
      if (showToast) App.ui.toast("Não foi possível carregar a auditoria.", "error");
      return;
    }
    entries = result.data.entries || [];
    paint();
    if (showToast) App.ui.toast("Auditoria atualizada.");
  }

  App.views.audit = {
    render: function () {
      const U = App.ui;
      if (!allowed()) {
        return U.pageHeader("Auditoria", "Histórico de ações realizadas no sistema.") +
          U.empty("Não disponível", "A auditoria é visível apenas para administradores com servidor ativo.");
      }
      const tabs = U.tabs(groups.map(function (g) { return g.label; }), filter, "filter-audit");
      return U.pageHeader("Auditoria", "Histórico de acessos, alterações de dados e gestão de usuários.",
        '<button class="btn btn-ghost" data-action="refresh-audit">' + U.icon("refresh") + " Atualizar</button>" +
        '<button class="btn btn-primary" data-action="export-audit">' + U.icon("download") + " Exportar CSV</button") +
        '<div class="card"><div class="card-head"><h3>Registros recentes</h3><span class="muted small" id="audit-count">Últimos ' + entries.length + " eventos</span></div>" +
        '<div class="card-body">' + tabs + '<div class="table-scroll"><table class="table">' +
        "<thead><tr><th>Quando</th><th>Usuário</th><th>Ação</th><th>Detalhes</th></tr></thead>" +
        '<tbody id="audit-rows"><tr><td colspan="4" class="center muted small">Carregando...</td></tr></tbody></table></div></div></div>';
    },
    mount: function () { load(false); },
    actions: {
      "filter-audit": function (el) {
        filter = el.dataset.id || "Todas";
        App.render();
      },
      "refresh-audit": function () { load(true); },
      "export-audit": function () {
        const rows = [["Data", "Usuário", "Ação", "Detalhes"]].concat(visible().map(function (e) {
          return [stamp(e.at), e.user_name, labels[e.action] || e.action, e.detail];
        }));
        App.ui.csv("dinka01-auditoria.csv", rows);
        App.ui.toast("Auditoria exportada.");
      }
    }
  };
})();
