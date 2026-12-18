// Montaje del PDF final con pdf-lib (cargado como global PDFLib).
const { PDFDocument, StandardFonts, rgb, degrees, PDFName, PDFHexString, PDFNumber } = window.PDFLib;

const A4 = [595.28, 841.89];
const TINTA = rgb(0.12, 0.16, 0.27);
const GRIS = rgb(0.42, 0.45, 0.52);
const POR_PAGINA_INDICE = 18;

/** Quita los caracteres que la fuente estándar (WinAnsi) no puede escribir. */
function textoSeguro(fuente, s) {
  let out = "";
  for (const ch of s || "") {
    try { fuente.encodeText(ch); out += ch; continue; } catch { /* no codificable */ }
    const base = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    try { fuente.encodeText(base); out += base; } catch { out += "?"; }
  }
  return out;
}

function recortar(fuente, s, tam, ancho) {
  if (fuente.widthOfTextAtSize(s, tam) <= ancho) return s;
  while (s.length > 1 && fuente.widthOfTextAtSize(s + "…", tam) > ancho) s = s.slice(0, -1);
  return s + "…";
}

function capitalizar(s) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** Escribe un texto pequeño en la esquina superior izquierda visible, teniendo en cuenta la rotación. */
function sellar(page, fuente, texto, tam = 9) {
  const caja = page.getCropBox();
  const { x, y, width: w, height: h } = caja;
  const m = 14;
  const rot = ((page.getRotation().angle % 360) + 360) % 360;
  const anchoVisible = rot % 180 === 0 ? w : h;
  texto = recortar(fuente, texto, tam, anchoVisible - 2 * m);
  const pos = {
    0: { x: x + m, y: y + h - m - tam, r: 0 },
    90: { x: x + m + tam, y: y + m, r: 90 },
    180: { x: x + w - m, y: y + m + tam, r: 180 },
    270: { x: x + w - m - tam, y: y + h - m, r: 270 },
  }[rot];
  page.drawText(texto, { x: pos.x, y: pos.y, size: tam, font: fuente, color: TINTA, rotate: degrees(pos.r) });
}

function paginaSeparadora(doc, fuentes, n, obra) {
  const page = doc.addPage(A4);
  const [w, h] = A4;
  const num = String(n);
  page.drawText(num, { x: (w - fuentes.negrita.widthOfTextAtSize(num, 96)) / 2, y: h * 0.55, size: 96, font: fuentes.negrita, color: TINTA });
  const t = recortar(fuentes.negrita, textoSeguro(fuentes.negrita, obra.obra), 26, w - 100);
  page.drawText(t, { x: (w - fuentes.negrita.widthOfTextAtSize(t, 26)) / 2, y: h * 0.47, size: 26, font: fuentes.negrita, color: TINTA });
  const i = recortar(fuentes.normal, textoSeguro(fuentes.normal, obra.instrumentos.map(capitalizar).join(", ")), 16, w - 100);
  page.drawText(i, { x: (w - fuentes.normal.widthOfTextAtSize(i, 16)) / 2, y: h * 0.47 - 30, size: 16, font: fuentes.normal, color: GRIS });
}

function dibujarPortada(doc, fuentes, paginasPortada, titulo, entradas) {
  const [w, h] = A4;
  let k = 0;
  for (let pi = 0; pi < paginasPortada; pi++) {
    const page = doc.insertPage(pi, A4);
    let y = h - 80;
    if (pi === 0) {
      const t = recortar(fuentes.negrita, textoSeguro(fuentes.negrita, titulo || "Mis partituras"), 26, w - 120);
      page.drawText(t, { x: 60, y, size: 26, font: fuentes.negrita, color: TINTA });
      y -= 24;
      const fecha = new Date().toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
      page.drawText(textoSeguro(fuentes.normal, `Orden del concierto · ${fecha}`), { x: 60, y, size: 11, font: fuentes.normal, color: GRIS });
      y -= 16;
      page.drawLine({ start: { x: 60, y }, end: { x: w - 60, y }, thickness: 0.8, color: GRIS });
      y -= 34;
    }
    for (let c = 0; c < POR_PAGINA_INDICE && k < entradas.length; c++, k++) {
      const e = entradas[k];
      const izq = textoSeguro(fuentes.negrita, `${e.n}.  ${e.obra}`);
      const pag = e.pagina ? `pág. ${e.pagina}` : "no encontrada";
      const anchoPag = fuentes.normal.widthOfTextAtSize(pag, 12);
      page.drawText(recortar(fuentes.negrita, izq, 13, w - 200), { x: 60, y, size: 13, font: fuentes.negrita, color: TINTA });
      page.drawText(pag, { x: w - 60 - anchoPag, y, size: 12, font: fuentes.normal, color: e.pagina ? TINTA : rgb(0.7, 0.2, 0.2) });
      y -= 15;
      const instr = textoSeguro(fuentes.normal, e.instrumentos.map(capitalizar).join(", ") || "—");
      page.drawText(recortar(fuentes.normal, instr, 10.5, w - 200), { x: 78, y, size: 10.5, font: fuentes.normal, color: GRIS });
      y -= 22;
    }
  }
}

/** Marcadores (índice lateral del lector de PDF): uno por obra. */
function anadirMarcadores(doc, marcadores) {
  if (!marcadores.length) return;
  const ctx = doc.context;
  const paginas = doc.getPages();
  const raizRef = ctx.nextRef();
  const refs = marcadores.map(() => ctx.nextRef());
  marcadores.forEach((m, i) => {
    const d = {
      Title: PDFHexString.fromText(m.titulo),
      Parent: raizRef,
      Dest: ctx.obj([paginas[m.pagina].ref, PDFName.of("Fit")]),
    };
    if (i > 0) d.Prev = refs[i - 1];
    if (i < refs.length - 1) d.Next = refs[i + 1];
    ctx.assign(refs[i], ctx.obj(d));
  });
  ctx.assign(raizRef, ctx.obj({ Type: "Outlines", First: refs[0], Last: refs[refs.length - 1], Count: PDFNumber.of(refs.length) }));
  doc.catalog.set(PDFName.of("Outlines"), raizRef);
  doc.catalog.set(PDFName.of("PageMode"), PDFName.of("UseOutlines"));
}

/**
 * plan: [{ obra, instrumentos, paginas: [pageId] }]
 * archivos: [{ id, nombre, tipo, mime, bytes, paginas:[{id,num}] }]
 */
export async function montarPDF(plan, archivos, { titulo, portada, cabecera, separador }) {
  const doc = await PDFDocument.create();
  doc.setTitle(titulo || "Partituras ordenadas");
  doc.setCreator("Ordena Partituras");
  const fuentes = {
    normal: await doc.embedFont(StandardFonts.Helvetica),
    negrita: await doc.embedFont(StandardFonts.HelveticaBold),
  };

  const porPagina = new Map();
  for (const a of archivos) for (const p of a.paginas) porPagina.set(p.id, { archivo: a, num: p.num });
  const cargados = new Map();
  async function fuenteDe(archivo) {
    if (!cargados.has(archivo.id)) {
      if (archivo.tipo === "pdf") {
        cargados.set(archivo.id, await PDFDocument.load(archivo.bytes.slice(0), { ignoreEncryption: true }));
      } else {
        const img = archivo.mime === "image/png" ? await doc.embedPng(archivo.bytes) : await doc.embedJpg(archivo.bytes);
        cargados.set(archivo.id, img);
      }
    }
    return cargados.get(archivo.id);
  }

  const entradas = [];
  const marcadores = [];
  const inicio = []; // índice (sin portada) de la primera página de cada obra
  let n = 0;
  for (const obra of plan) {
    n++;
    const primera = doc.getPageCount();
    if (separador && obra.paginas.length) paginaSeparadora(doc, fuentes, n, obra);
    for (const id of obra.paginas) {
      const ref = porPagina.get(id);
      if (!ref) continue;
      const src = await fuenteDe(ref.archivo);
      let page;
      if (ref.archivo.tipo === "pdf") {
        [page] = await doc.copyPages(src, [ref.num - 1]);
        doc.addPage(page);
      } else {
        const esc = Math.min(A4[0] / src.width, A4[1] / src.height);
        page = doc.addPage(A4);
        page.drawImage(src, { x: (A4[0] - src.width * esc) / 2, y: (A4[1] - src.height * esc) / 2, width: src.width * esc, height: src.height * esc });
      }
      if (cabecera) {
        const instr = obra.instrumentos.map(capitalizar).join(", ");
        sellar(page, fuentes.normal, textoSeguro(fuentes.normal, `${n} · ${obra.obra}${instr ? " — " + instr : ""}`));
      }
    }
    const tiene = doc.getPageCount() > primera;
    inicio.push(tiene ? primera : null);
    entradas.push({ n, obra: obra.obra, instrumentos: obra.instrumentos, pagina: null });
  }

  const paginasPortada = portada ? Math.max(1, Math.ceil(plan.length / POR_PAGINA_INDICE)) : 0;
  entradas.forEach((e, i) => { if (inicio[i] !== null) e.pagina = inicio[i] + paginasPortada + 1; });
  if (portada) dibujarPortada(doc, fuentes, paginasPortada, titulo, entradas);

  entradas.forEach((e, i) => {
    if (inicio[i] !== null) marcadores.push({ titulo: `${e.n}. ${e.obra}`, pagina: inicio[i] + paginasPortada });
  });
  anadirMarcadores(doc, marcadores);

  if (doc.getPageCount() === 0) throw new Error("No hay ninguna página que poner en el PDF.");
  const bytes = await doc.save();
  return { bytes, paginas: doc.getPageCount() };
}
