/* Núcleo da aplicação: shell, roteamento por hash, busca e overlays. */
(function () {
  const App = (window.App = window.App || {});
  const U = App.ui;
  const state = { collapsed: {}, dropdown: null, searchQuery: "" };

  App.loadBrand = function () {
    const saved = App.store.data && App.store.data.brand;
    if (saved) Object.assign(App.config.brand, saved);
    const b = App.config.brand;
    const root = document.documentElement.style;
    root.setProperty("--accent", b.accent);
    root.setProperty("--accent-dark", b.accentDark || b.accent);
    root.setProperty("--accent-soft", b.accentSoft || (b.accent + "18"));
  };

  function currentRoute() {
    const hash = location.hash.replace(/^#\/?/, "");
    const id = hash.split("?")[0] || "dashboard";
    return App.routeMeta[id] ? id : "dashboard";
  }

  App.go = function (id) {
    if (location.hash === "#/" + id) App.render();
    else location.hash = "#/" + id;
  };

  function navItems() {
    return App.nav.reduce(function (a, g) { return a.concat(g.items); }, []);
  }

  function renderSidebar() {
    const b = App.config.brand;
    const route = currentRoute();
    const shortcuts = App.store.data.shortcuts || [];
    const shortHTML = shortcuts.map(function (id) {
      const item = navItems().find(function (i) { return i.id === id; });
      if (!item) return "";
      return '<a class="shortcut-link" href="#/' + id + '">' + U.icon(item.icon, 16) + "<span>" + U.esc(item.label) + "</span>" +
        '<button class="micro-btn" data-action="remove-shortcut" data-id="' + id + '" title="Remover">×</button></a>';
    }).join("");

    const groups = App.nav.map(function (g, gi) {
      const collapsed = state.collapsed[gi] ? " collapsed" : "";
      const items = g.items.map(function (i) {
        const active = i.id === route ? " active" : "";
        const badge = i.badge ? '<span class="nav-badge">' + App.store.all("conversations").filter(function (c) { return c.unread; }).length + "</span>" : "";
        return '<a class="nav-link' + active + '" href="#/' + i.id + '" draggable="true" data-nav="' + i.id + '">' +
          U.icon(i.icon) + "<span>" + U.esc(i.label) + "</span>" + badge + "</a>";
      }).join("");
      return '<div class="nav-group' + collapsed + '"><button class="nav-group-title" data-action="toggle-group" data-id="' + gi + '">' +
        "<span>" + U.esc(g.label) + "</span>" + U.icon("chevronDown", 14) + "</button><div class=\"nav-items\">" + items + "</div></div>";
    }).join("");

    document.getElementById("sidebar").innerHTML =
      '<div class="brand"><div class="brand-mark">' + U.esc(b.initials) + '</div><div class="brand-text"><strong>' + U.esc(b.name) + "</strong><small>" + U.esc(b.tagline) + "</small></div></div>" +
      '<div class="workspace"><div class="workspace-avatar">' + U.esc(b.initials[0]) + "</div><div><strong>Workspace principal</strong><small>Todas as operações</small></div>" + U.icon("chevronDown", 15) + "</div>" +
      '<div class="sidebar-scroll"><div class="shortcut-zone" id="shortcut-zone"><div class="shortcut-title"><span>Meus atalhos</span>' +
      '<button class="micro-btn" data-action="edit-shortcuts" title="Editar atalhos">' + U.icon("plus", 15) + "</button></div>" + shortHTML + "</div>" + groups + "</div>" +
      '<div class="sidebar-foot"><button class="side-action" data-action="open-ai">' + U.icon("sparkles") + " Assistente IA</button>" +
      '<button class="side-action" data-action="show-help">' + U.icon("shield") + " Central de ajuda</button></div>";
  }

  function renderTopbar() {
    const route = currentRoute();
    const meta = App.routeMeta[route];
    const b = App.config.brand;
    const unread = App.store.all("notifications").filter(function (n) { return !n.read; }).length;
    document.getElementById("topbar").innerHTML =
      '<button class="icon-btn menu-btn" data-action="toggle-sidebar" aria-label="Menu">' + U.icon("menu") + "</button>" +
      '<div class="breadcrumb"><span>' + U.esc(meta.group) + '</span>' + U.icon("chevronRight", 14) + "<strong>" + U.esc(meta.title) + "</strong></div>" +
      '<div class="top-actions"><button class="search-trigger" data-action="open-search">' + U.icon("search", 17) + '<span>Buscar em todo o sistema...</span><kbd>Ctrl K</kbd></button>' +
      '<button class="icon-btn top-icon" data-action="toggle-notifications" title="Notificações">' + U.icon("bell") + (unread ? '<i class="dot"></i>' : "") + "</button>" +
      '<button class="icon-btn top-icon" data-action="open-ai" title="Assistente IA">' + U.icon("sparkles") + "</button>" +
      '<div class="user-chip" data-action="toggle-user">' + U.avatar((App.user && App.user.name) || b.name, 32) + '<span><strong>' + U.esc((App.user && App.user.name) || "Modo local") + "</strong><small>" + U.esc((App.user && App.user.email) || "Sem servidor") + "</small></span>" + U.icon("chevronDown", 14) + "</div></div>" +
      '<div class="dropdown dropdown-notifications ' + (state.dropdown === "notifications" ? "open" : "") + '"><div class="dropdown-head"><strong>Notificações</strong>' +
      '<button class="link" data-action="mark-read">Marcar como lidas</button></div>' +
      (App.store.all("notifications").slice(0, 6).map(function (n) {
        return '<div class="notification ' + (n.read ? "read" : "") + '"><span class="notif-icon">' + U.icon(n.icon, 16) + "</span><div><p>" + U.esc(n.text) + "</p><small>" + U.esc(n.time) + "</small></div></div>";
      }).join("")) + "</div>" +
      '<div class="dropdown dropdown-user ' + (state.dropdown === "user" ? "open" : "") + '"><div class="dropdown-user-head">' + U.avatar((App.user && App.user.name) || b.name, 40) +
      "<div><strong>" + U.esc((App.user && App.user.name) || "Modo local") + "</strong><small>" + U.esc((App.user && App.user.email) || b.fullName) + "</small>" +
      (App.user ? '<span class="user-role">' + U.esc(App.user.role) + "</span>" : "") + "</div></div>" +
      '<a href="#/settings">' + U.icon("settings") + " Configurações</a>" +
      '<button data-action="show-help">' + U.icon("shield") + " Central de ajuda</button>" +
      (App.offline ? '<button data-action="show-help">' + U.icon("link") + " Modo local (sem servidor)</button>" :
        '<button data-action="logout">' + U.icon("logout") + " Sair do sistema</button>") + "</div>";
  }

  App.render = function () {
    const route = currentRoute();
    App.actions = Object.assign({}, globalActions, App.views[route].actions || {});
    const view = document.getElementById("view");
    view.innerHTML = App.views[route].render();
    if (App.views[route].mount) App.views[route].mount();
    document.querySelectorAll("[data-nav]").forEach(function (a) {
      a.classList.toggle("active", a.dataset.nav === route);
    });
    state.dropdown = null;
    renderTopbar();
    document.querySelectorAll(".dropdown").forEach(function (d) { d.classList.remove("open"); });
  };

  function renderSearchOverlay(query) {
    const root = document.getElementById("search-root");
    const q = (query || "").toLowerCase();
    const results = [];
    if (q) {
      App.store.all("products").forEach(function (p) {
        if (p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)) results.push({ icon: "box", label: p.name, sub: p.sku, route: "products" });
      });
      App.store.all("contacts").forEach(function (c) {
        if ((c.name + " " + c.company).toLowerCase().includes(q)) results.push({ icon: "users", label: c.name, sub: c.company, route: "contacts" });
      });
      App.store.all("sales").forEach(function (o) {
        if (o.number.toLowerCase().includes(q)) results.push({ icon: "cart", label: o.number, sub: App.store.contactName(o.contactId), route: "sales" });
      });
      results.push({ icon: "sparkles", label: 'Perguntar à IA: "' + query + '"', sub: "Assistente", action: "ask-search" });
    }
    root.innerHTML = '<div class="search-backdrop"><div class="search-box-modal"><div class="search-input-row">' + U.icon("search", 20) +
      '<input id="global-search" placeholder="Buscar produtos, contatos, pedidos..." value="' + U.esc(query || "") + '" autocomplete="off"><button class="icon-btn" data-action="close-search">' + U.icon("close") + "</button></div>" +
      '<div class="search-results">' + (q ? (results.slice(0, 12).map(function (r, idx) {
        return '<button class="search-result" data-action="' + (r.action || "go-result") + '" data-idx="' + idx + '" data-route="' + r.route + '">' +
          '<span class="cell-icon">' + U.icon(r.icon, 16) + "</span><span><strong>" + U.esc(r.label) + "</strong><small>" + U.esc(r.sub) + "</small></span>" + U.icon("chevronRight", 15) + "</button>";
      }).join("") || U.empty("Sem resultados", "Tente outro termo.")) : '<p class="muted">Digite para buscar em produtos, contatos e pedidos.</p>') + "</div></div></div>";
    root._results = results;
    const input = document.getElementById("global-search");
    input.focus();
    input.addEventListener("input", function () { state.searchQuery = input.value; renderSearchOverlay(input.value); });
  }

  function closeSearch() { document.getElementById("search-root").innerHTML = ""; }

  const globalActions = {
    "toggle-sidebar": function () { document.body.classList.toggle("sidebar-collapsed"); },
    "toggle-group": function (el) { state.collapsed[el.dataset.id] = !state.collapsed[el.dataset.id]; renderSidebar(); },
    "toggle-notifications": function () { state.dropdown = state.dropdown === "notifications" ? null : "notifications"; renderTopbar(); },
    "toggle-user": function () { state.dropdown = state.dropdown === "user" ? null : "user"; renderTopbar(); },
    "mark-read": function () { App.store.all("notifications").forEach(function (n) { n.read = true; }); App.store.save(); renderTopbar(); U.toast("Notificações marcadas como lidas."); },
    "open-search": function () { renderSearchOverlay(""); },
    "close-search": closeSearch,
    "go-result": function (el) { const r = document.getElementById("search-root")._results[Number(el.dataset.idx)]; closeSearch(); App.go(r.route); },
    "ask-search": function (el) { const q = el.closest(".search-result").querySelector("strong").textContent; closeSearch(); App.go("ai"); setTimeout(function () { App.askAI(q.replace(/^Perguntar à IA: "/, "").replace(/"$/, "")); }, 50); },
    "logout": function () { App.store.logout(); },
    "open-ai": function () { App.go("ai"); },
    "show-help": function () { U.toast("Central de ajuda — módulo de demonstração."); },
    "edit-shortcuts": function () { App.go("settings"); },
    "remove-shortcut": function (el) {
      const list = App.store.data.shortcuts;
      const i = list.indexOf(el.dataset.id);
      if (i >= 0) list.splice(i, 1);
      App.store.save(); renderSidebar(); U.toast("Atalho removido.");
    },
    "add-shortcut": function (el) {
      const list = App.store.data.shortcuts;
      if (!list.includes(el.dataset.id)) list.push(el.dataset.id);
      App.store.save(); renderSidebar(); U.toast("Atalho adicionado.");
    }
  };

  document.addEventListener("click", function (e) {
    const el = e.target.closest("[data-action]");
    if (el) {
      e.preventDefault();
      const fn = App.actions && App.actions[el.dataset.action];
      if (fn) fn(el, e);
      return;
    }
    if (!e.target.closest(".dropdown") && !e.target.closest(".user-chip") && !e.target.closest("[data-action='toggle-notifications']")) {
      document.querySelectorAll(".dropdown").forEach(function (d) { d.classList.remove("open"); });
    }
  });

  document.addEventListener("keydown", function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); renderSearchOverlay(""); }
    if (e.key === "Escape") { closeSearch(); const m = document.getElementById("modal-root"); if (m) m.innerHTML = ""; }
  });

  window.addEventListener("hashchange", App.render);

  /* Drag & drop: arrasta um item do menu para os atalhos. */
  document.addEventListener("dragstart", function (e) {
    const link = e.target.closest("[data-nav]");
    if (link) e.dataTransfer.setData("text/plain", link.dataset.nav);
  });
  document.addEventListener("dragover", function (e) {
    const zone = e.target.closest("#shortcut-zone");
    if (zone) { e.preventDefault(); zone.classList.add("drag-over"); }
  });
  document.addEventListener("dragleave", function (e) {
    const zone = e.target.closest("#shortcut-zone");
    if (zone) zone.classList.remove("drag-over");
  });
  document.addEventListener("drop", function (e) {
    const zone = e.target.closest("#shortcut-zone");
    if (zone) {
      e.preventDefault();
      zone.classList.remove("drag-over");
      const id = e.dataTransfer.getData("text/plain");
      if (id && !App.store.data.shortcuts.includes(id)) globalActions["add-shortcut"]({ dataset: { id: id } });
    }
  });

  App.renderSidebar = renderSidebar;

  App.init = async function () {
    const ready = await App.store.init();
    if (!ready) return;
    App.loadBrand();
    renderSidebar();
    App.render();
    if (App.offline) U.toast("Servidor indisponível — usando dados locais deste navegador.", "error");
  };
})();

document.addEventListener("DOMContentLoaded", function () { window.App.init(); });
