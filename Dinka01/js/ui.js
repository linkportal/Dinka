/* Utilitários de interface: ícones, formatação, modal, toast, gráficos. */
(function () {
  const App = (window.App = window.App || {});
  const UI = (App.ui = {});

  const paths = {
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    box: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
    tag: '<path d="M20.6 13.6l-7 7a2 2 0 0 1-2.8 0L3 12.8V4a1 1 0 0 1 1-1h8.8l7.8 7.8a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.6 12.4a2 2 0 0 0 2 1.6h8.7a2 2 0 0 0 2-1.6L22 7H6"/>',
    truck: '<path d="M3 6h11v10H3z"/><path d="M14 10h4l3 3v3h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/>',
    users: '<path d="M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 20v-2a4 4 0 0 0-3-3.9"/><path d="M16 3.1a4 4 0 0 1 0 7.8"/>',
    inbox: '<path d="M4 4h16l2 11v5H2v-5z"/><path d="M2 15h6l1.5 3h5L16 15h6"/>',
    store: '<path d="M3 9l2-6h14l2 6"/><path d="M4 9v11h16V9"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M9 20v-6h6v6"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>',
    plane: '<path d="M22 2L9.5 14.5"/><path d="M22 2l-7 20-4-8-8-4z"/>',
    wallet: '<path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 7V5a2 2 0 0 1 2-2h12"/><path d="M16 13h3"/>',
    sparkles: '<path d="M12 3l1.8 4.7L18.5 9.5 13.8 11.3 12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/><path d="M5 15l.6 1.6L7 17.2l-1.4.6L5 19.4l-.6-1.6L3 17.2l1.4-.6z"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21h-4v-.1A1.7 1.7 0 0 0 9 19.3a1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 16.9l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H3v-4h.1A1.7 1.7 0 0 0 4.7 9a1.7 1.7 0 0 0-.3-1.9l-.1-.1L7.1 4.2l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.6V3h4v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1 2.8 2.8-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.6 1H21v4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/>',
    chat: '<path d="M21 12a8 8 0 0 1-8 8H5l-3 2V12a8 8 0 0 1 8-8h3a8 8 0 0 1 8 8z"/>',
    menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    close: '<path d="M18 6L6 18M6 6l12 12"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    chevronDown: '<path d="M6 9l6 6 6-6"/>',
    chevronRight: '<path d="M9 6l6 6-6 6"/>',
    chevronLeft: '<path d="M15 6l-6 6 6 6"/>',
    more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
    download: '<path d="M12 3v12m0 0l-4-4m4 4l4-4"/><path d="M4 17v3h16v-3"/>',
    upload: '<path d="M12 21V9m0 0l-4 4m4-4l4 4"/><path d="M4 7V4h16v3"/>',
    filter: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
    star: '<path d="M12 2.5l3 6.1 6.7 1-4.9 4.7 1.2 6.7L12 17.8 6 21l1.2-6.7L2.3 9.6l6.7-1z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    link: '<path d="M10 13a5 5 0 0 0 7 .5l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7-.5l-2 2a5 5 0 0 0 7 7l1-1"/>',
    shield: '<path d="M12 2l8 4v6c0 5-3.4 8.5-8 10-4.6-1.5-8-5-8-10V6z"/><path d="M9 12l2 2 4-4"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14-5L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14 5l2-2"/><path d="M20 20v-4h-4"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    send: '<path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4z"/>',
    logout: '<path d="M10 17l5-5-5-5"/><path d="M15 12H3"/><path d="M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 15H6L5 6"/><path d="M10 11v6M14 11v6"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z"/>',
    layers: '<path d="M12 2l9 5-9 5-9-5z"/><path d="M3 12l9 5 9-5M3 17l9 5 9-5"/>',
    copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>'
  };

  UI.icon = function (name, size) {
    size = size || 18;
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name] || paths.grid) + '</svg>';
  };

  UI.esc = function (value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  };

  UI.money = function (value) {
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(value) || 0);
  };

  UI.num = function (value) {
    return new Intl.NumberFormat("pt-BR").format(Number(value) || 0);
  };

  UI.date = function (value) {
    if (!value) return "—";
    const parts = String(value).split("-");
    if (parts.length !== 3) return value;
    return parts[2] + "/" + parts[1] + "/" + parts[0];
  };

  UI.avatar = function (name, size) {
    const initials = String(name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
    const hue = Array.from(String(name || "")).reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
    return '<span class="avatar" style="--avatar-bg:hsl(' + hue + ' 68% 92%);--avatar-fg:hsl(' + hue + ' 62% 32%);width:' + (size || 34) + 'px;height:' + (size || 34) + 'px;font-size:' + Math.round((size || 34) / 2.7) + 'px">' + UI.esc(initials) + "</span>";
  };

  const tones = {
    "Ativo": "green", "Concluído": "green", "Pago": "green", "Liberado": "green", "Entregue": "green", "Conectado": "green", "Recebido": "green", "Resolvida": "green",
    "Novo": "blue", "Em negociação": "blue", "Em trânsito": "blue", "Aberto": "blue", "Em preparação": "amber", "Atenção": "amber", "Pendente": "amber", "Na alfândega": "amber", "Rascunho": "gray", "Inativo": "gray", "Desconectado": "gray", "Cancelado": "red", "Sem estoque": "red", "Aguardando": "violet", "Enviado": "violet"
  };

  UI.tone = function (status) {
    return tones[status] || "gray";
  };

  UI.badge = function (text, tone) {
    return '<span class="badge badge-' + (tone || UI.tone(text)) + '">' + UI.esc(text) + "</span>";
  };

  UI.pageHeader = function (title, subtitle, actions) {
    return '<div class="page-head"><div><h1 class="page-title">' + UI.esc(title) + '</h1><p class="page-sub">' + UI.esc(subtitle || "") + "</p></div>" +
      '<div class="page-actions">' + (actions || "") + "</div></div>";
  };

  UI.card = function (title, body, extraClass) {
    return '<section class="card ' + (extraClass || "") + '">' + (title ? '<div class="card-head"><h3>' + UI.esc(title) + "</h3></div>" : "") + '<div class="card-body">' + body + "</div></section>";
  };

  UI.empty = function (title, text) {
    return '<div class="empty">' + UI.icon("box", 30) + "<strong>" + UI.esc(title) + "</strong><span>" + UI.esc(text || "") + "</span></div>";
  };

  UI.tabs = function (items, active, action) {
    return '<div class="tabs">' + items.map(function (i) {
      return '<button class="tab ' + (i === active ? "active" : "") + '" data-action="' + action + '" data-id="' + UI.esc(i) + '">' + UI.esc(i) + "</button>";
    }).join("") + "</div>";
  };

  UI.field = function (name, label, type, value, opts) {
    opts = opts || {};
    const required = opts.required ? " required" : "";
    const placeholder = opts.placeholder ? ' placeholder="' + UI.esc(opts.placeholder) + '"' : "";
    let control = "";
    if (type === "select") {
      control = '<select name="' + name + '"' + required + ">" + (opts.options || []).map(function (o) {
        const val = typeof o === "object" ? o.value : o;
        const lab = typeof o === "object" ? o.label : o;
        return '<option value="' + UI.esc(val) + '"' + (String(val) === String(value) ? " selected" : "") + ">" + UI.esc(lab) + "</option>";
      }).join("") + "</select>";
    } else if (type === "textarea") {
      control = '<textarea name="' + name + '" rows="' + (opts.rows || 3) + '"' + placeholder + required + ">" + UI.esc(value || "") + "</textarea>";
    } else {
      const step = type === "number" ? ' step="' + (opts.step || "0.01") + '"' : "";
      control = '<input type="' + type + '" name="' + name + '" value="' + UI.esc(value == null ? "" : value) + '"' + placeholder + required + step + ">";
    }
    return '<div class="field' + (opts.full ? " field-full" : "") + '"><label>' + UI.esc(label) + "</label>" + control + "</div>";
  };

  UI.modal = function (opts) {
    const root = document.getElementById("modal-root");
    root.innerHTML =
      '<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">' +
      '<div class="modal-head"><div><h3>' + UI.esc(opts.title || "") + "</h3>" + (opts.subtitle ? "<p>" + UI.esc(opts.subtitle) + "</p>" : "") + "</div>" +
      '<button class="icon-btn" data-modal-close aria-label="Fechar">' + UI.icon("close") + "</button></div>" +
      '<form class="modal-form"><div class="modal-body">' + (opts.body || "") + "</div>" +
      '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-modal-close>' + UI.esc(opts.cancelLabel || "Cancelar") + "</button>" +
      '<button type="submit" class="btn btn-primary">' + UI.esc(opts.confirmLabel || "Salvar") + "</button></div></form></div></div>";

    function close() { root.innerHTML = ""; }
    root.querySelectorAll("[data-modal-close]").forEach(function (b) { b.onclick = close; });
    root.querySelector(".modal-backdrop").addEventListener("click", function (e) {
      if (e.target.classList.contains("modal-backdrop")) close();
    });
    root.querySelector("form").addEventListener("submit", async function (e) {
      e.preventDefault();
      const payload = {};
      new FormData(e.target).forEach(function (v, k) { payload[k] = v; });
      let keepOpen = false;
      try {
        const result = opts.onSubmit && await opts.onSubmit(payload, close);
        if (result === false) keepOpen = true;
      } catch (err) {
        keepOpen = true;
        UI.toast(err.message || "Erro ao salvar.", "error");
      }
      if (!keepOpen) close();
    });
    const first = root.querySelector("input, select, textarea");
    if (first) first.focus();
    return close;
  };

  UI.confirm = function (title, text, onConfirm) {
    UI.modal({
      title: title,
      body: "<p class='confirm-text'>" + UI.esc(text) + "</p>",
      confirmLabel: "Confirmar",
      onSubmit: function (_, close) { close(); onConfirm(); return false; }
    });
  };

  UI.toast = function (message, type) {
    const root = document.getElementById("toast-root");
    const el = document.createElement("div");
    el.className = "toast toast-" + (type || "success");
    el.innerHTML = UI.icon(type === "error" ? "close" : "check", 16) + "<span>" + UI.esc(message) + "</span>";
    root.appendChild(el);
    setTimeout(function () { el.classList.add("out"); setTimeout(function () { el.remove(); }, 250); }, 3200);
  };

  UI.download = function (filename, content, mime) {
    const blob = new Blob([content], { type: mime || "text/plain;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
  };

  UI.csv = function (filename, rows) {
    const csv = rows.map(function (row) {
      return row.map(function (cell) { return '"' + String(cell == null ? "" : cell).replace(/"/g, '""') + '"'; }).join(";");
    }).join("\r\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
  };

  UI.lineChart = function (series, labels) {
    const w = 640, h = 210, padX = 36, padY = 24;
    const max = Math.max.apply(null, series.reduce(function (a, s) { return a.concat(s.values); }, [1])) * 1.15;
    const x = function (i) { return padX + i * (w - padX * 2) / Math.max(labels.length - 1, 1); };
    const y = function (v) { return h - padY - (v / max) * (h - padY * 2); };
    let svg = '<svg class="chart" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">';
    for (let g = 0; g <= 4; g++) {
      const gy = padY + g * (h - padY * 2) / 4;
      svg += '<line x1="' + padX + '" y1="' + gy + '" x2="' + (w - padX) + '" y2="' + gy + '" stroke="#e8ebf2"/>';
    }
    series.forEach(function (s) {
      const pts = s.values.map(function (v, i) { return x(i) + "," + y(v); }).join(" ");
      svg += '<polyline points="' + pts + '" fill="none" stroke="' + s.color + '" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>';
      s.values.forEach(function (v, i) { svg += '<circle cx="' + x(i) + '" cy="' + y(v) + '" r="3" fill="#fff" stroke="' + s.color + '" stroke-width="2"/>'; });
    });
    svg += "</svg>";
    return '<div class="chart-wrap">' + svg +
      '<div class="chart-labels">' + labels.map(function (l) { return "<span>" + UI.esc(l) + "</span>"; }).join("") + "</div>" +
      '<div class="chart-legend">' + series.map(function (s) { return '<span><i style="background:' + s.color + '"></i>' + UI.esc(s.name) + "</span>"; }).join("") + "</div></div>";
  };

  UI.barChart = function (items) {
    const max = Math.max.apply(null, items.map(function (i) { return i.value; }).concat([1]));
    return '<div class="bars">' + items.map(function (i) {
      return '<div class="bar-item"><div class="bar-track"><div class="bar-fill" style="height:' + Math.max(4, (i.value / max) * 100) + '%;background:' + (i.color || App.config.brand.accent) + '"></div></div>' +
        '<span class="bar-value">' + UI.num(i.value) + "</span><span class=\"bar-label\">" + UI.esc(i.label) + "</span></div>";
    }).join("") + "</div>";
  };

  UI.donut = function (percent, label, color) {
    const p = Math.min(100, Math.max(0, percent));
    return '<div class="donut" style="--p:' + p + ';--c:' + (color || App.config.brand.accent) + '"><div><strong>' + Math.round(p) + "%</strong><span>" + UI.esc(label) + "</span></div></div>";
  };
})();
