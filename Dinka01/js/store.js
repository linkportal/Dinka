/* Camada de dados: API REST com fallback local (modo offline/file://). */
(function () {
  const App = (window.App = window.App || {});
  const KEY = "dinka01_orquestra_v1";
  const KEY_ANTIGA = "nexo_orquestra_v1";
  const API = "/api";
  let data = null;
  let revision = 1;
  let dirty = false;
  let saving = false;
  let epoch = 0;

  App.user = null;
  App.offline = false;

  function headers() {
    return { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" };
  }

  App.api = async function (path, options) {
    const opts = Object.assign({ credentials: "same-origin", headers: headers() }, options || {});
    const response = await fetch(API + path, opts);
    let body = null;
    try { body = await response.json(); } catch (e) { body = null; }
    return { ok: response.ok, status: response.status, data: body };
  };

  async function init() {
    data = JSON.parse(JSON.stringify(App.seed || {}));
    try {
      const result = await App.api("/bootstrap");
      if (result.status === 401) {
        window.location.href = "/login.html";
        return false;
      }
      if (!result.ok) throw new Error("Falha ao carregar dados do servidor");
      data = result.data.data;
      App.user = result.data.user || null;
      revision = Number(result.data.revision) || 1;
      App.offline = false;
      return true;
    } catch (e) {
      App.offline = true;
      try {
        const raw = localStorage.getItem(KEY) || localStorage.getItem(KEY_ANTIGA);
        if (raw) data = JSON.parse(raw);
      } catch (err) { /* mantém o seed */ }
      return true;
    }
  }

  function localSave() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* ignora cota */ }
  }

  function goOffline(message) {
    App.offline = true;
    localSave();
    if (App.ui) App.ui.toast(message, "error");
  }

  async function flush() {
    const startedAt = epoch;
    while (dirty && !App.offline) {
      dirty = false;
      const snapshot = JSON.parse(JSON.stringify(data));
      snapshot.revision = revision;
      let result;
      try {
        result = await App.api("/state", { method: "POST", body: JSON.stringify(snapshot) });
      } catch (e) {
        goOffline("Servidor indisponível — dados salvos neste navegador.");
        break;
      }
      if (startedAt !== epoch) break;
      if (result.ok) {
        revision = Number(result.data.revision) || revision;
        continue;
      }
      if (result.status === 409) {
        revision = Number(result.data.revision) || revision;
        data = result.data.data;
        dirty = false;
        if (App.ui) App.ui.toast(result.data.error || "Dados atualizados por outro usuário.", "error");
        if (App.render) App.render();
        break;
      }
      goOffline("Não foi possível salvar no servidor — usando dados locais.");
      break;
    }
    saving = false;
    if (dirty && !App.offline) flush();
  }

  function save() {
    if (App.offline) { localSave(); return; }
    dirty = true;
    if (saving) return;
    saving = true;
    flush();
  }

  function all(key) { return (data && data[key]) || []; }

  function find(key, id) {
    return all(key).find(function (x) { return String(x.id) === String(id); });
  }

  function nextId() {
    return Date.now() * 100 + Math.floor(Math.random() * 100);
  }

  function add(key, obj) {
    const item = Object.assign({ id: nextId() }, obj);
    if (!data[key]) data[key] = [];
    data[key].unshift(item);
    save();
    return item;
  }

  function update(key, id, patch) {
    const item = find(key, id);
    if (!item) return null;
    Object.assign(item, patch);
    save();
    return item;
  }

  function remove(key, id) {
    data[key] = all(key).filter(function (x) { return String(x.id) !== String(id); });
    save();
  }

  async function reset() {
    epoch++;
    dirty = false;
    if (!App.offline) {
      const result = await App.api("/reset", { method: "POST", body: "{}" });
      if (result.ok && result.data && result.data.data) {
        data = result.data.data;
        revision = Number(result.data.revision) || revision;
        return;
      }
    }
    data = JSON.parse(JSON.stringify(App.seed || {}));
    save();
  }

  function replace(next) { data = next; save(); }

  async function logout() {
    try { await App.api("/logout", { method: "POST", body: "{}" }); } catch (e) { /* segue */ }
    window.location.href = "/login.html";
  }

  function orderTotal(order) {
    return (order.items || []).reduce(function (sum, i) {
      return sum + Number(i.price || i.cost || 0) * Number(i.qty || 0);
    }, 0);
  }

  function productName(id) {
    const p = find("products", id);
    return p ? p.name : "Produto removido";
  }

  function contactName(id) {
    const c = find("contacts", id);
    return c ? c.name : "Contato removido";
  }

  App.store = {
    get data() { return data; },
    get revision() { return revision; },
    init, save, all, find, add, update, remove, reset, replace, logout, nextId,
    orderTotal, productName, contactName, key: KEY
  };
})();
