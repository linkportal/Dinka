/* Dados de demonstração compartilhados entre navegador e servidor. */
(function (root) {
  const seed = {
    seq: 200,
    shortcuts: ["dashboard", "products", "sales", "inbox"],
    notifications: [
      { id: 1, text: "3 pedidos aguardando preparação", icon: "cart", time: "há 12 min", read: false },
      { id: 2, text: "Mercado Livre sincronizado com sucesso", icon: "globe", time: "há 38 min", read: false },
      { id: 3, text: "Importação IMP-2048 chegou à alfândega", icon: "plane", time: "há 2 h", read: false }
    ],
    categories: [
      { id: 1, name: "Eletrônicos", parentId: null, color: "#6366f1" },
      { id: 2, name: "Celulares e acessórios", parentId: 1, color: "#818cf8" },
      { id: 3, name: "Informática", parentId: 1, color: "#38bdf8" },
      { id: 4, name: "Casa e decoração", parentId: null, color: "#f59e0b" },
      { id: 5, name: "Móveis", parentId: 4, color: "#fbbf24" },
      { id: 6, name: "Moda e vestuário", parentId: null, color: "#ec4899" },
      { id: 7, name: "Beleza e cuidados", parentId: null, color: "#14b8a6" },
      { id: 8, name: "Esportes e lazer", parentId: null, color: "#22c55e" }
    ],
    products: [
      { id: 1, sku: "NX-1001", name: "Fone Bluetooth Pro", categoryId: 2, price: 249.9, cost: 112, stock: 48, minStock: 10, supplier: "TechHub Distribuidora", channel: "Loja própria", status: "Ativo", description: "Fone over-ear com cancelamento de ruído." },
      { id: 2, sku: "NX-1002", name: "Smartphone NX X5 128GB", categoryId: 2, price: 1899, cost: 1340, stock: 16, minStock: 8, supplier: "Import Global", channel: "Mercado Livre", status: "Ativo", description: "Tela 6.5\", 128GB, câmera tripla." },
      { id: 3, sku: "NX-1003", name: "Notebook Ultra 15.6\"", categoryId: 3, price: 3299, cost: 2450, stock: 9, minStock: 6, supplier: "TechHub Distribuidora", channel: "Loja própria", status: "Ativo", description: "16GB RAM, SSD 512GB." },
      { id: 4, sku: "NX-1004", name: "Cadeira Ergonômica Air", categoryId: 5, price: 899, cost: 520, stock: 24, minStock: 5, supplier: "Casa Fácil", channel: "Shopee", status: "Ativo", description: "Ajuste de altura e apoio lombar." },
      { id: 5, sku: "NX-1005", name: "Luminária LED Dimmable", categoryId: 4, price: 139.9, cost: 58, stock: 72, minStock: 20, supplier: "Casa Fácil", channel: "Loja própria", status: "Ativo", description: "Três temperaturas de luz." },
      { id: 6, sku: "NX-1006", name: "Tênis Runner Leve", categoryId: 8, price: 279, cost: 126, stock: 35, minStock: 12, supplier: "SportWay", channel: "Amazon", status: "Ativo", description: "Peso leve, amortecimento em gel." },
      { id: 7, sku: "NX-1007", name: "Kit Skincare Vitamina C", categoryId: 7, price: 168, cost: 64, stock: 61, minStock: 15, supplier: "Beleza Viva", channel: "TikTok Shop", status: "Ativo", description: "Sérum, creme e protetor solar." },
      { id: 8, sku: "NX-1008", name: "Camiseta Básica Algodão", categoryId: 6, price: 79.9, cost: 28, stock: 120, minStock: 30, supplier: "Moda Prime", channel: "Dropship", status: "Ativo", description: "Algodão penteado, várias cores." },
      { id: 9, sku: "NX-1009", name: "Smartwatch Fit Pro", categoryId: 2, price: 459, cost: 265, stock: 0, minStock: 8, supplier: "Import Global", channel: "Mercado Livre", status: "Sem estoque", description: "Monitor cardíaco e GPS." },
      { id: 10, sku: "NX-1010", name: "Mesa Lateral Nórdica", categoryId: 5, price: 349, cost: 180, stock: 14, minStock: 4, supplier: "Casa Fácil", channel: "Loja própria", status: "Ativo", description: "Madeira maciça, montagem simples." },
      { id: 11, sku: "NX-1011", name: "Caixa de Som Portátil 20W", categoryId: 2, price: 219, cost: 98, stock: 27, minStock: 10, supplier: "TechHub Distribuidora", channel: "Shopee", status: "Ativo", description: "Bluetooth 5.3, IPX7." },
      { id: 12, sku: "NX-1012", name: "Bolsa Tote Couro Vegano", categoryId: 6, price: 189, cost: 72, stock: 42, minStock: 10, supplier: "Moda Prime", channel: "Dropship", status: "Rascunho", description: "Bolsa estruturada com bolso interno." }
    ],
    contacts: [
      { id: 1, name: "Mariana Costa", company: "Studio Vida", email: "mariana@studiovida.com.br", phone: "(11) 98812-4455", type: "Cliente", status: "Ativo", city: "São Paulo, SP", tags: ["VIP", "Recorrente"] },
      { id: 2, name: "Ricardo Almeida", company: "Almeida & Cia", email: "ricardo@almeidaecia.com", phone: "(21) 99771-2210", type: "Cliente", status: "Ativo", city: "Rio de Janeiro, RJ", tags: ["Atacado"] },
      { id: 3, name: "Fernanda Lima", company: "Lima Decor", email: "fernanda@limadecor.com.br", phone: "(31) 99123-7788", type: "Lead", status: "Em negociação", city: "Belo Horizonte, MG", tags: ["Indicação"] },
      { id: 4, name: "Carlos Mendes", company: "TechHub Distribuidora", email: "contato@techhub.com.br", phone: "(11) 4332-1199", type: "Fornecedor", status: "Ativo", city: "São Paulo, SP", tags: ["Eletrônicos"] },
      { id: 5, name: "Juliana Rocha", company: "Beleza Viva", email: "juliana@belezaviva.com.br", phone: "(41) 98844-0091", type: "Fornecedor", status: "Ativo", city: "Curitiba, PR", tags: ["Beleza"] },
      { id: 6, name: "Pedro Santos", company: "PJ Autônomo", email: "pedro.santos@email.com", phone: "(51) 99645-3322", type: "Lead", status: "Novo", city: "Porto Alegre, RS", tags: ["Site"] },
      { id: 7, name: "Ana Beatriz Nunes", company: "Boutique Aurora", email: "ana@boutiqueaurora.com.br", phone: "(11) 97788-6655", type: "Cliente", status: "Ativo", city: "São Paulo, SP", tags: ["VIP"] },
      { id: 8, name: "Lucas Ferreira", company: "SportWay", email: "lucas@sportway.com.br", phone: "(62) 99110-2233", type: "Fornecedor", status: "Ativo", city: "Goiânia, GO", tags: ["Esportes"] },
      { id: 9, name: "Camila Torres", company: "Torres Arquitetura", email: "camila@torresarquitetura.com", phone: "(85) 98890-1122", type: "Cliente", status: "Inativo", city: "Fortaleza, CE", tags: ["Projeto"] },
      { id: 10, name: "Bruno Ribeiro", company: "Import Global", email: "bruno@importglobal.com.br", phone: "(11) 4222-8890", type: "Fornecedor", status: "Ativo", city: "São Paulo, SP", tags: ["Importação"] }
    ],
    sales: [
      { id: 1, number: "PV-2026-0148", contactId: 1, channel: "Loja própria", date: "2026-11-28", status: "Em preparação", payment: "Pix", items: [{ productId: 1, qty: 2, price: 249.9 }, { productId: 5, qty: 1, price: 139.9 }] },
      { id: 2, number: "PV-2026-0147", contactId: 2, channel: "Mercado Livre", date: "2026-11-28", status: "Novo", payment: "Mercado Pago", items: [{ productId: 2, qty: 1, price: 1899 }] },
      { id: 3, number: "PV-2026-0146", contactId: 7, channel: "Shopee", date: "2026-11-27", status: "Enviado", payment: "Cartão", items: [{ productId: 8, qty: 5, price: 79.9 }, { productId: 4, qty: 1, price: 899 }] },
      { id: 4, number: "PV-2026-0145", contactId: 6, channel: "TikTok Shop", date: "2026-11-27", status: "Concluído", payment: "Pix", items: [{ productId: 7, qty: 2, price: 168 }] },
      { id: 5, number: "PV-2026-0144", contactId: 3, channel: "Amazon", date: "2026-11-26", status: "Em preparação", payment: "Cartão", items: [{ productId: 6, qty: 2, price: 279 }] },
      { id: 6, number: "PV-2026-0143", contactId: 1, channel: "Loja própria", date: "2026-11-26", status: "Concluído", payment: "Pix", items: [{ productId: 10, qty: 1, price: 349 }, { productId: 11, qty: 1, price: 219 }] },
      { id: 7, number: "PV-2026-0142", contactId: 9, channel: "Dropship", date: "2026-11-25", status: "Cancelado", payment: "Boleto", items: [{ productId: 12, qty: 3, price: 189 }] },
      { id: 8, number: "PV-2026-0141", contactId: 2, channel: "Mercado Livre", date: "2026-11-25", status: "Enviado", payment: "Mercado Pago", items: [{ productId: 3, qty: 1, price: 3299 }] }
    ],
    purchases: [
      { id: 1, number: "PC-2026-0052", supplierId: 4, date: "2026-11-24", expected: "2026-12-02", status: "Aguardando", items: [{ productId: 1, qty: 30, cost: 112 }, { productId: 11, qty: 20, cost: 98 }] },
      { id: 2, number: "PC-2026-0051", supplierId: 10, date: "2026-11-22", expected: "2026-12-10", status: "Em trânsito", items: [{ productId: 9, qty: 40, cost: 265 }] },
      { id: 3, number: "PC-2026-0050", supplierId: 5, date: "2026-11-20", expected: "2026-11-28", status: "Recebido", items: [{ productId: 7, qty: 50, cost: 64 }] },
      { id: 4, number: "PC-2026-0049", supplierId: 8, date: "2026-11-18", expected: "2026-11-26", status: "Recebido", items: [{ productId: 6, qty: 60, cost: 126 }, { productId: 8, qty: 100, cost: 28 }] },
      { id: 5, number: "PC-2026-0048", supplierId: 4, date: "2026-11-15", expected: "2026-11-22", status: "Cancelado", items: [{ productId: 3, qty: 5, cost: 2450 }] }
    ],
    conversations: [
      { id: 1, contactId: 1, channel: "WhatsApp", subject: "Dúvida sobre pedido PV-0148", unread: true, status: "Aberta", updated: "10:42", messages: [
        { from: "contact", text: "Oi! Meu pedido já foi separado?", at: "10:38" },
        { from: "contact", text: "Preciso receber até sexta, dá para priorizar?", at: "10:42" }
      ] },
      { id: 2, contactId: 3, channel: "E-mail", subject: "Orçamento para 200 unidades", unread: true, status: "Aberta", updated: "09:15", messages: [
        { from: "contact", text: "Olá, gostaria de um orçamento para 200 luminárias para um projeto.", at: "09:15" }
      ] },
      { id: 3, contactId: 7, channel: "Instagram", subject: "Troca de tamanho", unread: false, status: "Aberta", updated: "Ontem", messages: [
        { from: "contact", text: "Recebi a camiseta mas o tamanho ficou pequeno.", at: "Ontem 16:20" },
        { from: "me", text: "Olá Ana! Já abrimos a troca, pode enviar o comprovante?", at: "Ontem 16:35" }
      ] },
      { id: 4, contactId: 2, channel: "Chat do site", subject: "Nota fiscal do pedido", unread: false, status: "Resolvida", updated: "Ontem", messages: [
        { from: "contact", text: "Preciso da NF-e do último pedido.", at: "Ontem 11:02" },
        { from: "me", text: "Enviada por e-mail! Obrigado.", at: "Ontem 11:20" }
      ] },
      { id: 5, contactId: 6, channel: "WhatsApp", subject: "Primeira compra", unread: false, status: "Aberta", updated: "26/11", messages: [
        { from: "contact", text: "Vocês fazem entrega em Porto Alegre?", at: "26/11 14:10" }
      ] }
    ],
    channels: [
      { id: 1, name: "Loja própria", type: "E-commerce", status: "Conectado", orders: 42, revenue: 38640, lastSync: "agora" },
      { id: 2, name: "Mercado Livre", type: "Marketplace", status: "Conectado", orders: 31, revenue: 28910, lastSync: "há 38 min" },
      { id: 3, name: "Shopee", type: "Marketplace", status: "Conectado", orders: 24, revenue: 14280, lastSync: "há 1 h" },
      { id: 4, name: "Amazon", type: "Marketplace", status: "Atenção", orders: 12, revenue: 11890, lastSync: "há 6 h" },
      { id: 5, name: "TikTok Shop", type: "Marketplace", status: "Conectado", orders: 9, revenue: 6420, lastSync: "há 2 h" },
      { id: 6, name: "Dropship parceiros", type: "Dropship", status: "Conectado", orders: 18, revenue: 8960, lastSync: "há 3 h" },
      { id: 7, name: "Import Global", type: "Importação", status: "Atenção", orders: 5, revenue: 21400, lastSync: "há 1 dia" }
    ],
    marketplaces: [
      { id: 1, name: "Mercado Livre", initials: "ML", color: "#f7ca18", listings: 184, orders: 31, fee: 11.5, status: "Ativo" },
      { id: 2, name: "Shopee", initials: "SH", color: "#ee4d2d", listings: 142, orders: 24, fee: 10, status: "Ativo" },
      { id: 3, name: "Amazon", initials: "AM", color: "#ff9900", listings: 96, orders: 12, fee: 15, status: "Atenção" },
      { id: 4, name: "TikTok Shop", initials: "TT", color: "#111827", listings: 58, orders: 9, fee: 8, status: "Ativo" },
      { id: 5, name: "Shein", initials: "SE", color: "#ec4899", listings: 0, orders: 0, fee: 12, status: "Desconectado" }
    ],
    imports: [
      { id: 1, invoice: "IMP-2048", supplier: "Import Global", origin: "Shenzhen, CN", port: "Santos, SP", status: "Na alfândega", eta: "2026-11-30", value: 42800, duties: 8420, items: 120 },
      { id: 2, invoice: "IMP-2047", supplier: "TechHub Distribuidora", origin: "Miami, US", port: "Santos, SP", status: "Em trânsito", eta: "2026-12-05", value: 26500, duties: 5120, items: 65 },
      { id: 3, invoice: "IMP-2046", supplier: "Import Global", origin: "Shenzhen, CN", port: "Rio de Janeiro, RJ", status: "Liberado", eta: "2026-11-22", value: 18900, duties: 3760, items: 90 },
      { id: 4, invoice: "IMP-2045", supplier: "Casa Fácil", origin: "Lisboa, PT", port: "Santos, SP", status: "Entregue", eta: "2026-11-12", value: 12300, duties: 2410, items: 44 }
    ],
    transactions: [
      { id: 1, description: "Recebimento Mercado Livre", type: "Receita", category: "Marketplace", amount: 8420, date: "2026-11-28", account: "Conta corrente", status: "Pago" },
      { id: 2, description: "Bruno Ribeiro — importação", type: "Despesa", category: "Fornecedores", amount: 12800, date: "2026-11-27", account: "Conta corrente", status: "Pendente" },
      { id: 3, description: "Venda loja própria", type: "Receita", category: "Vendas", amount: 5680, date: "2026-11-27", account: "Pix", status: "Pago" },
      { id: 4, description: "AWS / hospedagem", type: "Despesa", category: "Tecnologia", amount: 890, date: "2026-11-26", account: "Cartão", status: "Pago" },
      { id: 5, description: "Shopee — repasse", type: "Receita", category: "Marketplace", amount: 4210, date: "2026-11-26", account: "Conta corrente", status: "Pago" },
      { id: 6, description: "Folha de pagamento", type: "Despesa", category: "Pessoal", amount: 14300, date: "2026-11-25", account: "Conta corrente", status: "Pendente" },
      { id: 7, description: "TechHub — pedido PC-0052", type: "Despesa", category: "Fornecedores", amount: 6160, date: "2026-11-24", account: "Conta corrente", status: "Pendente" },
      { id: 8, description: "Venda Amazon", type: "Receita", category: "Marketplace", amount: 3299, date: "2026-11-25", account: "Conta corrente", status: "Pago" }
    ]
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = seed;
  else { root.App = root.App || {}; root.App.seed = seed; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
