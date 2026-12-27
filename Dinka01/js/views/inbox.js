/* Inbox unificado de mensagens. */
(function () {
  const App = (window.App = window.App || {});
  App.views = App.views || {};

  const state = { selected: null, filter: "Todas" };

  function pick() {
    const list = App.store.all("conversations");
    const found = list.find(function (c) { return String(c.id) === String(state.selected); });
    return found || list[0];
  }

  App.views.inbox = {
    render: function () {
      const U = App.ui, S = App.store, brand = App.config.brand;
      const all = S.all("conversations");
      const list = all.filter(function (c) { return state.filter === "Todas" || c.channel === state.filter; });
      const current = pick();
      if (current && current.unread) { current.unread = false; S.save(); }

      const items = list.map(function (c) {
        const contact = S.find("contacts", c.contactId) || { name: "Contato" };
        const last = c.messages[c.messages.length - 1];
        return '<button class="conv-item ' + (current && current.id === c.id ? "active" : "") + '" data-action="select-conversation" data-id="' + c.id + '">' +
          U.avatar(contact.name, 38) + '<span class="conv-copy"><span class="conv-top"><strong>' + U.esc(contact.name) + "</strong><small>" + U.esc(c.updated) + "</small></span>" +
          '<span class="conv-subject">' + U.esc(c.subject) + "</span><small class=\"conv-preview\">" + U.esc(last ? last.text : "") + "</small></span>" +
          (c.unread ? '<span class="unread-dot"></span>' : "") + "</button>";
      }).join("");

      let thread = "";
      if (current) {
        const contact = S.find("contacts", current.contactId) || { name: "Contato" };
        thread = '<div class="thread-head">' + U.avatar(contact.name, 40) + '<div><strong>' + U.esc(contact.name) + "</strong><small>" + U.esc(current.subject) + "</small></div>" +
          U.badge(current.channel, "blue") + U.badge(current.status) + "</div>" +
          '<div class="thread-body">' + current.messages.map(function (m) {
            return '<div class="bubble ' + (m.from === "me" ? "mine" : "") + '"><p>' + U.esc(m.text) + "</p><small>" + U.esc(m.at) + "</small></div>";
          }).join("") + "</div>" +
          '<form class="composer" id="composer-form"><input name="text" placeholder="Escreva uma mensagem..." autocomplete="off" required>' +
          '<button type="submit" class="send-btn" title="Enviar">' + U.icon("send") + "</button></form>";
      }

      return U.pageHeader("Inbox unificado", "WhatsApp, e-mail, chat do site e redes sociais em uma fila só.",
        '<button class="btn btn-primary" data-action="new-conversation">' + U.icon("plus") + " Nova conversa</button") +
        '<div class="inbox-wrap"><aside class="conv-list"><div class="conv-filters">' +
        ["Todas", "WhatsApp", "E-mail", "Instagram", "Chat do site"].map(function (f) {
          return '<button class="chip ' + (state.filter === f ? "active" : "") + '" data-action="filter-conversations" data-id="' + f + '">' + f + "</button>";
        }).join("") + '</div><div class="conv-scroll">' + (items || U.empty("Sem conversas", "Nenhuma mensagem neste canal.")) + "</div></aside>" +
        '<section class="thread" style="--accent:' + brand.accent + '">' + (thread || U.empty("Selecione uma conversa", "")) + "</section></div>";
    },
    mount: function () {
      const form = document.getElementById("composer-form");
      if (!form) return;
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        const input = form.querySelector("input");
        if (!input.value.trim()) return;
        App.selectConversation(pick().id, input.value.trim());
      });
    },
    actions: {
      "select-conversation": function (el) { App.selectConversation(el.dataset.id); },
      "filter-conversations": function (el) { state.filter = el.dataset.id; App.render(); },
      "new-conversation": function () {
        const contacts = App.store.all("contacts").map(function (c) { return { value: c.id, label: c.name + " — " + (c.company || "") }; });
        App.ui.modal({ title: "Nova conversa", body: '<div class="form-grid">' +
          App.ui.field("contactId", "Contato", "select", "", { options: contacts, required: true }) +
          App.ui.field("channel", "Canal", "select", "WhatsApp", { options: ["WhatsApp", "E-mail", "Instagram", "Chat do site"] }) +
          App.ui.field("subject", "Assunto", "text", "", { required: true, full: true }) +
          App.ui.field("text", "Mensagem", "textarea", "", { required: true, full: true }) + "</div>",
          onSubmit: function (d) {
            App.store.add("conversations", { contactId: Number(d.contactId), channel: d.channel, subject: d.subject, unread: false, status: "Aberta", updated: "agora", messages: [{ from: "me", text: d.text, at: "agora" }] });
            App.ui.toast("Conversa criada."); App.render();
          } });
      }
    }
  };

  App.selectConversation = function (id, message) {
    if (message) {
      const c = App.store.find("conversations", id);
      c.messages.push({ from: "me", text: message, at: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) });
      c.updated = "agora";
      c.status = "Aberta";
      App.store.save();
    }
    state.selected = Number(id);
    App.render();
    setTimeout(function () { const b = document.querySelector(".thread-body"); if (b) b.scrollTop = b.scrollHeight; }, 30);
  };
})();
