// Lectura de PDFs/imágenes y clasificación de páginas (con IA o en modo básico).
import * as pdfjsLib from "../vendor/pdf.min.mjs";
import { instrumentoCanonico, instrumentosEnTexto, esPercusion, parecidoObra, normalizar } from "./texto.js";
import { clasificarPaginasIA } from "./ia.js";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdf.worker.min.mjs", import.meta.url).href;

const ANCHO_MINIATURA = 220;
const ANCHO_CABECERA = 1000;
const FRACCION_CABECERA = 0.32;
const PAGINAS_POR_PETICION = 10;
const PETICIONES_A_LA_VEZ = 3;

function canvasABlobURL(canvas, calidad = 0.75) {
  return new Promise((res) => canvas.toBlob((b) => res(URL.createObjectURL(b)), "image/jpeg", calidad));
}

function canvasABase64(canvas, calidad = 0.72) {
  return canvas.toDataURL("image/jpeg", calidad).split(",")[1];
}

/** Dibuja una fuente (página de pdf.js o imagen) a un ancho dado. Devuelve el canvas. */
async function dibujar(fuente, ancho, fraccionAlto = 1) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (fuente.kind === "pdf") {
    const base = fuente.page.getViewport({ scale: 1 });
    const viewport = fuente.page.getViewport({ scale: ancho / base.width });
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height * fraccionAlto);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await fuente.page.render({ canvasContext: ctx, viewport }).promise;
  } else {
    const bmp = fuente.bitmap;
    const escala = ancho / bmp.width;
    canvas.width = Math.round(ancho);
    canvas.height = Math.round(bmp.height * escala * fraccionAlto);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, Math.round(bmp.height * escala));
  }
  return canvas;
}

/**
 * Abre todos los archivos y prepara cada página: miniatura, texto y (si hay IA) recorte de cabecera.
 * archivos: [{ id, nombre, tipo, bytes }]  — se completa con .paginas
 */
export async function prepararPaginas(archivos, { conCabeceras, alProgresar }) {
  const total = archivos.length;
  let hechas = 0;
  for (const [ia, archivo] of archivos.entries()) {
    archivo.paginas = [];
    if (archivo.tipo === "pdf") {
      let doc;
      const tarea = pdfjsLib.getDocument({ data: archivo.bytes.slice(0) });
      try {
        doc = await tarea.promise;
      } catch (e) {
        throw new Error(`No se puede abrir «${archivo.nombre}»: ${e?.name === "PasswordException" ? "tiene contraseña" : "PDF dañado"}.`);
      }
      for (let n = 1; n <= doc.numPages; n++) {
        alProgresar(`Leyendo «${archivo.nombre}» · página ${n} de ${doc.numPages}`, (ia + n / doc.numPages) / total);
        const page = await doc.getPage(n);
        const fuente = { kind: "pdf", page };
        const miniatura = await canvasABlobURL(await dibujar(fuente, ANCHO_MINIATURA));
        let texto = "";
        try {
          const tc = await page.getTextContent();
          texto = tc.items.map((i) => i.str).join(" ").replace(/\s+/g, " ").trim();
        } catch { /* sin capa de texto */ }
        const cabecera = conCabeceras ? canvasABase64(await dibujar(fuente, ANCHO_CABECERA, FRACCION_CABECERA)) : null;
        archivo.paginas.push({ id: `${archivo.id}p${n}`, num: n, miniatura, texto, cabecera, info: null });
        page.cleanup();
      }
      archivo.numPaginas = doc.numPages;
      await tarea.destroy();
    } else {
      alProgresar(`Leyendo «${archivo.nombre}»`, (ia + 1) / total);
      const bitmap = await createImageBitmap(new Blob([archivo.bytes], { type: archivo.mime }));
      const fuente = { kind: "img", bitmap };
      const miniatura = await canvasABlobURL(await dibujar(fuente, ANCHO_MINIATURA));
      const cabecera = conCabeceras ? canvasABase64(await dibujar(fuente, ANCHO_CABECERA, FRACCION_CABECERA)) : null;
      archivo.paginas.push({ id: `${archivo.id}p1`, num: 1, miniatura, texto: "", cabecera, info: null });
      archivo.numPaginas = 1;
      bitmap.close();
    }
    hechas++;
  }
  return hechas;
}

/** Clasifica todas las páginas con Claude. Rellena pagina.info. Devuelve el uso total de tokens. */
export async function clasificarConIA(cliente, modelo, programa, archivos, alProgresar) {
  const todas = archivos.flatMap((a) =>
    a.paginas.map((p) => ({ p, envio: { id: p.id, archivo: a.nombre, num: p.num, total: a.numPaginas, texto: p.texto, imagenBase64: p.cabecera } })),
  );
  const lotes = [];
  for (let i = 0; i < todas.length; i += PAGINAS_POR_PETICION) lotes.push(todas.slice(i, i + PAGINAS_POR_PETICION));

  const uso = { input_tokens: 0, output_tokens: 0 };
  let terminados = 0;
  let siguiente = 0;
  alProgresar(`Claude está leyendo ${todas.length} páginas…`, 0);

  async function trabajador() {
    while (siguiente < lotes.length) {
      const lote = lotes[siguiente++];
      const { mapa, uso: u } = await clasificarPaginasIA(cliente, modelo, programa, lote.map((x) => x.envio));
      uso.input_tokens += u.input_tokens || 0;
      uso.output_tokens += u.output_tokens || 0;
      for (const { p } of lote) {
        const r = mapa.get(p.id);
        p.info = r
          ? { obra: r.obra, titulo: r.titulo_leido, instrumento: r.instrumento_leido, continuacion: r.continuacion, laToca: r.la_toca, dudosa: false }
          : { obra: 0, titulo: "", instrumento: "", continuacion: true, laToca: false, dudosa: true };
      }
      terminados++;
      alProgresar(`Claude ha leído ${Math.min(terminados * PAGINAS_POR_PETICION, todas.length)} de ${todas.length} páginas`, terminados / lotes.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(PETICIONES_A_LA_VEZ, lotes.length) }, trabajador));
  heredarContinuaciones(archivos);
  return uso;
}

/** Modo básico: busca obra e instrumento en el texto del PDF y en el nombre del archivo. */
export function clasificarBasico(programa, archivos) {
  const pedidos = programa.map((o) => o.instrumentos.map(instrumentoCanonico));
  for (const archivo of archivos) {
    const nombre = archivo.nombre.replace(/\.[a-z0-9]+$/i, "");
    // Obra más probable según el nombre del archivo.
    const obraArchivo = mejorObra(programa, nombre);
    const instrArchivo = instrumentosEnTexto(nombre);

    for (const p of archivo.paginas) {
      const cabeceraTexto = p.texto.slice(0, 600);
      let obra = mejorObra(programa, cabeceraTexto) || obraArchivo;
      let instrumentos = instrumentosEnTexto(cabeceraTexto.slice(0, 300));
      if (!instrumentos.length) instrumentos = instrArchivo;

      const sinCabecera = !p.texto || (!mejorObra(programa, cabeceraTexto) && !instrumentosEnTexto(cabeceraTexto.slice(0, 300)).length);
      if (sinCabecera && p.num > 1) {
        p.info = { obra: 0, titulo: "", instrumento: "", continuacion: true, laToca: false, dudosa: true };
        continue;
      }
      let laToca = false;
      let dudosa = false;
      if (obra) {
        const quiere = pedidos[obra - 1];
        if (instrumentos.some((i) => quiere.includes(i))) laToca = true;
        else if (instrumentos.includes("percusion") && quiere.some(esPercusion)) { laToca = true; dudosa = true; }
      }
      p.info = { obra, titulo: "", instrumento: instrumentos.join(", "), continuacion: false, laToca, dudosa };
    }
  }
  heredarContinuaciones(archivos);
}

function mejorObra(programa, texto) {
  if (!normalizar(texto)) return 0;
  let mejor = 0, puntos = 0.49; // exige al menos la mitad de las palabras del título
  programa.forEach((o, i) => {
    const s = parecidoObra(o.obra, texto);
    if (s > puntos) { puntos = s; mejor = i + 1; }
  });
  return mejor;
}

/** Las páginas de continuación heredan obra/instrumento de la página anterior del mismo archivo. */
function heredarContinuaciones(archivos) {
  for (const a of archivos) {
    let anterior = null;
    for (const p of a.paginas) {
      if (p.info.continuacion && anterior) {
        p.info = { ...p.info, obra: anterior.obra, instrumento: anterior.instrumento, laToca: anterior.laToca, dudosa: anterior.dudosa };
      }
      anterior = p.info;
    }
  }
}

/** Plan inicial: para cada obra del programa, las páginas que el músico toca, en orden de archivo. */
export function construirPlan(programa, archivos) {
  return programa.map((o, i) => ({
    obra: o.obra,
    instrumentos: o.instrumentos,
    paginas: archivos.flatMap((a) => a.paginas.filter((p) => p.info?.obra === i + 1 && p.info.laToca).map((p) => p.id)),
  }));
}
