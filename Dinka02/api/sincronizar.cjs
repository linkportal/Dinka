// Sincronização de catálogo das lojas para o Dinka02 — lógica pura.
// Fonte Motos03: API pública motos03-api (product_items/product_categories).
// Fonte Logzz: somente fatos conferidos na conta/checkout; sem inventar.
'use strict';

function numero(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function mapearProdutoMotos(item, categoriasPorId) {
  const preco = numero(item.price);
  const desconto = item.discount_enabled ? numero(item.discount_price) : null;
  const precoFinal = desconto != null && desconto > 0 && preco != null && desconto < preco
    ? desconto : preco;
  const categoria = (categoriasPorId && categoriasPorId[String(item.category_id)]) ||
    item.brand || '';
  return {
    nome: String(item.name || '').trim(),
    categoria: String(categoria || ''),
    preco: precoFinal != null && precoFinal > 0 ? precoFinal : null,
    preco_original: desconto != null && preco != null && desconto < preco ? preco : null,
    comissao: null,
    link_checkout: 'https://e-motos.net.br/produto/' + item.id,
    condicao: '',
    fonte: 'motos03',
    origem_id: String(item.id),
    ativo: item.status === 'active',
    dados: {
      origem: 'motos03-api product_items',
      brand: item.brand || null,
      category_id: item.category_id || null,
      stock: numero(item.stock),
      status_origem: item.status || null,
      reference: item.reference || null,
    },
  };
}

// Conferido 27/12/2026: checkout Aspirador HTTP 200 com R$ 139,99;
// comissão R$ 56,00 conferida na conta em 22/12. Checkout antigo da
// Progressiva respondeu 404 em 27/12/2026 — preço/comissão ficam
// vazios até um link novo ser conferido (contenção: não anunciar
// preço de checkout morto).
const PRODUTOS_LOGZZ_VERIFICADOS = [
  {
    nome: 'Aspirador de Pó Portátil', categoria: 'casa', preco: 139.99,
    preco_original: null, comissao: 56.00,
    link_checkout: 'https://entrega.logzz.com.br/pay/memgnygdg/oxnro-1-unidade',
    condicao: 'frete grátis, paga na entrega', fonte: 'logzz',
    origem_id: '5611', ativo: true,
    dados: { origem: 'logzz afiliação ativa', codigo: 'PRONLW79',
      checkout_conferido_em: '2026-12-27', comissao_conferida_em: '2026-12-22',
      atribuicao: 'último clique, cookie 0 dia' },
  },
  {
    nome: 'Progressiva Vegetal Creme', categoria: 'beleza', preco: null,
    preco_original: null, comissao: null, link_checkout: '',
    condicao: '', fonte: 'logzz', origem_id: '2494', ativo: true,
    dados: { origem: 'logzz afiliação ativa', codigo: 'PROK9X6E',
      checkout_estado: 'link antigo respondeu 404 em 2026-12-27; gerar/conferir link novo antes de anunciar' },
  },
];

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { mapearProdutoMotos, PRODUTOS_LOGZZ_VERIFICADOS };
}
