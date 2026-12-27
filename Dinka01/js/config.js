/* Configuração da marca e navegação — edite aqui para trocar nome/cores. */
(function () {
  const App = (window.App = window.App || {});

  App.config = {
    brand: {
      name: "DINKA01",
      fullName: "Dinka01 Orquestração",
      tagline: "Orquestração Comercial Inteligente",
      initials: "D1",
      accent: "#6366f1",
      accentDark: "#4f46e5",
      accentSoft: "#eef2ff"
    },
    locale: "pt-BR",
    currency: "BRL"
  };

  App.nav = [
    {
      label: "Principal",
      items: [{ id: "dashboard", label: "Início", icon: "grid" }]
    },
    {
      label: "Comércio",
      items: [
        { id: "products", label: "Produtos", icon: "box" },
        { id: "categories", label: "Categorias", icon: "tag" },
        { id: "sales", label: "Pedidos de venda", icon: "cart" },
        { id: "purchases", label: "Pedidos de compra", icon: "truck" }
      ]
    },
    {
      label: "Relacionamento",
      items: [
        { id: "contacts", label: "Contatos / CRM", icon: "users" },
        { id: "inbox", label: "Inbox unificado", icon: "inbox", badge: true }
      ]
    },
    {
      label: "Canais & Operações",
      items: [
        { id: "channels", label: "Lojas e canais", icon: "store" },
        { id: "marketplaces", label: "Marketplaces", icon: "globe" },
        { id: "imports", label: "Importações", icon: "plane" }
      ]
    },
    {
      label: "Gestão",
      items: [
        { id: "finance", label: "Financeiro", icon: "wallet" },
        { id: "ai", label: "Assistente IA", icon: "sparkles" }
      ]
    },
    {
      label: "Sistema",
      items: [
        { id: "settings", label: "Configurações", icon: "settings" },
        { id: "audit", label: "Auditoria", icon: "clock" },
        { id: "configurar", label: "Chaves A–F", icon: "settings" }
      ]
    }
  ];

  App.routeMeta = {
    dashboard: { title: "Início", group: "Principal" },
    products: { title: "Produtos", group: "Comércio" },
    categories: { title: "Categorias", group: "Comércio" },
    sales: { title: "Pedidos de venda", group: "Comércio" },
    purchases: { title: "Pedidos de compra", group: "Comércio" },
    contacts: { title: "Contatos / CRM", group: "Relacionamento" },
    inbox: { title: "Inbox unificado", group: "Relacionamento" },
    channels: { title: "Lojas e canais", group: "Canais & Operações" },
    marketplaces: { title: "Marketplaces", group: "Canais & Operações" },
    imports: { title: "Importações", group: "Canais & Operações" },
    finance: { title: "Financeiro", group: "Gestão" },
    ai: { title: "Assistente IA", group: "Gestão" },
    settings: { title: "Configurações", group: "Sistema" },
    audit: { title: "Auditoria", group: "Sistema" },
    configurar: { title: "Chaves A–F", group: "Sistema" }
  };
})();
