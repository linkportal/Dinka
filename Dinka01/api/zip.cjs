// Zip simples (método store, sem compressão) para o backup do
// código: funciona igual no Node e no Worker (Uint8Array).
'use strict';

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++)
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
// arquivos: [{ nome, conteudo: string|Uint8Array }]
function montarZip(arquivos) {
  const enc = new TextEncoder();
  const partes = [], central = [];
  let offset = 0, total = 0;
  const u16 = (v) => new Uint8Array([v & 0xff, (v >> 8) & 0xff]);
  const u32 = (v) => new Uint8Array(
    [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >> 24) & 0xff]);
  const juntar = (lista) => {
    const tam = lista.reduce((s, p) => s + p.length, 0);
    const saida = new Uint8Array(tam);
    let pos = 0;
    for (const p of lista) { saida.set(p, pos); pos += p.length; }
    return saida;
  };
  for (const a of arquivos) {
    const nome = enc.encode(a.nome);
    const conteudo = typeof a.conteudo === 'string'
      ? enc.encode(a.conteudo) : a.conteudo;
    const crc = crc32(conteudo);
    const local = juntar([u32(0x04034b50), u16(20), u16(0), u16(0),
      u16(0), u16(0), u32(crc), u32(conteudo.length),
      u32(conteudo.length), u16(nome.length), u16(0), nome, conteudo]);
    partes.push(local); total += local.length;
    central.push(juntar([u32(0x02014b50), u16(20), u16(20), u16(0),
      u16(0), u16(0), u16(0), u32(crc), u32(conteudo.length),
      u32(conteudo.length), u16(nome.length), u16(0), u16(0), u16(0),
      u16(0), u32(0), u32(offset), nome]));
    offset += local.length;
  }
  const dir = juntar(central);
  const fim = juntar([u32(0x06054b50), u16(0), u16(0),
    u16(arquivos.length), u16(arquivos.length), u32(dir.length),
    u32(offset), u16(0)]);
  return juntar([...partes, dir, fim]);
}

if (typeof module !== 'undefined' && module.exports)
  module.exports = { montarZip, crc32 };
