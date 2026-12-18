import { leerProgramaBasico } from "./programa.js";
import { crearCliente, leerProgramaIA, MODELO_POR_DEFECTO } from "./ia.js";
import { prepararPaginas, clasificarConIA, clasificarBasico, construirPlan } from "./analisis.js";
import { montarPDF } from "./montaje.js";

const $ = (s) => document.querySelector(s);
const MAX_MB = 300;

const estado = {
  archivos: [], // { id, nombre, tipo, mime, bytes, paginas }
  plan: [],     // { obra, instrumentos, paginas: [id] }
  analizado: false,
  ocupado: false,
};
let contadorArchivos = 0;

// ---------- Tema claro / oscuro ----------
function pintarBotonTema() {
  const oscuro = document.documentElement.dataset.theme === "dark";
  $("#btn-tema").setAttribute("aria-label", oscuro ? "Cambiar a modo claro" : "Cambiar a modo oscuro");
  $('meta[name="theme-color"]').setAttribute("content", oscuro ? "#0f1626" : "#1f2a44");
}
$("#btn-tema").addEventListener("click", () => {
  const nuevo = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = nuevo;
  localStorage.setItem("tema", nuevo);
  pintarBotonTema();
});
pintarBotonTema();

// ---------- Ajustes de IA ----------
const ajustes = {
  get clave() { return localStorage.getItem("anthropic_api_key") || ""; },
  get modelo() { return localStorage.getItem("modelo") || MODELO_POR_DEFECTO; },
};

function pintarModo() {
  const hayIA = !!ajustes.clave;
  $("#aviso-ia").hidden = hayIA;
  $("#modo-analisis").textContent = hayIA ? "Con IA (Claude)" : "Modo básico, sin IA";
  $("#btn-analizar").textContent = hayIA ? "Analizar con IA" : "Analizar partituras";
}

function abrirAjustes() {
  $("#api-key").value = ajustes.clave;
  $("#modelo").value = ajustes.modelo;
  $("#dlg-ajustes").showModal();
}
$("#btn-ajustes").addEventListener("click", abrirAjustes);
document.querySelectorAll("[data-abrir-ajustes]").forEach((b) => b.addEventListener("click", abrirAjustes));
$("#btn-borrar-clave").addEventListener("click", () => { $("#api-key").value = ""; });
$("#dlg-ajustes").addEventListener("close", () => {
  if ($("#dlg-ajustes").returnValue !== "ok") return;
  const clave = $("#api-key").value.trim();
  if (clave) localStorage.setItem("anthropic_api_key", clave);
  else localStorage.removeItem("anthropic_api_key");
  localStorage.setItem("modelo", $("#modelo").value);
  pintarModo();
});
pintarModo();

// ---------- Paso 1: programa (se recuerda entre visitas) ----------
for (const id of ["programa", "titulo-concierto"]) {
  const el = document.getElementById(id);
  el.value = localStorage.getItem("campo_" + id) || "";
  el.addEventListener("input", () => {
    localStorage.setItem("campo_" + id, el.value);
    actualizarBotonAnalizar();
  });
}

// ---------- Paso 2: archivos ----------
function tipoDe(file) {
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) return "pdf";
  if (/^image\/(jpeg|png)$/.test(file.type) || /\.(jpe?g|png)$/i.test(file.name)) return "img";
  return null;
}

async function anadirArchivos(files) {
  ocultarError();
  const rechazados = [];
  for (const f of files) {
    const tipo = tipoDe(f);
    if (!tipo) { rechazados.push(f.name); continue; }
    if (estado.archivos.some((a) => a.nombre === f.name && a.bytes.byteLength === f.size)) continue; // duplicado
    const mime = tipo === "pdf" ? "application/pdf" : (/png$/i.test(f.type || f.name) ? "image/png" : "image/jpeg");
    estado.archivos.push({ id: "f" + contadorArchivos++, nombre: f.name, tipo, mime, bytes: await f.arrayBuffer(), paginas: [] });
  }
  const mb = estado.archivos.reduce((s, a) => s + a.bytes.byteLength, 0) / 1e6;
  if (mb > MAX_MB) mostrarError(`Has subido ${mb.toFixed(0)} MB. Con tanto, el navegador puede quedarse sin memoria (sobre todo en móvil).`);
  if (rechazados.length) mostrarError("Solo se admiten PDF, JPG y PNG. Ignorados: " + rechazados.join(", "));
  pintarArchivos();
  invalidarAnalisis();
}

function pintarArchivos() {
  const ul = $("#lista-archivos");
  ul.replaceChildren();
  for (const a of estado.archivos) {
    const li = $("#tpl-archivo").content.firstElementChild.cloneNode(true);
    li.querySelector(".file-icon").textContent = a.tipo === "pdf" ? "📄" : "🖼";
    li.querySelector(".file-name").textContent = a.nombre;
    const kb = a.bytes.byteLength / 1024;
    li.querySelector(".file-meta").textContent =
      (a.numPaginas ? `${a.numPaginas} pág. · ` : "") + (kb > 1024 ? (kb / 1024).toFixed(1) + " MB" : Math.ceil(kb) + " KB");
    li.querySelector(".file-remove").addEventListener("click", () => {
      liberarMiniaturas(a);
      estado.archivos = estado.archivos.filter((x) => x !== a);
      pintarArchivos();
      invalidarAnalisis();
    });
    ul.append(li);
  }
  actualizarBotonAnalizar();
}

function liberarMiniaturas(a) {
  for (const p of a.paginas || []) if (p.miniatura) URL.revokeObjectURL(p.miniatura);
  a.paginas = [];
}

function invalidarAnalisis() {
  if (!estado.analizado) return;
  estado.analizado = false;
  $("#paso-revision").hidden = true;
  $("#paso-generar").hidden = true;
}

function actualizarBotonAnalizar() {
  $("#btn-analizar").disabled = estado.ocupado || !estado.archivos.length || !$("#programa").value.trim();
}

const dz = $("#dropzone");
$("#input-archivos").addEventListener("change", (e) => { anadirArchivos([...e.target.files]); e.target.value = ""; });
dz.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("#input-archivos").click(); } });
dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("dragover"); });
dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
dz.addEventListener("drop", (e) => { e.preventDefault(); dz.classList.remove("dragover"); anadirArchivos([...e.dataTransfer.files]); });

// ---------- Progreso y errores ----------
function progreso(texto, fraccion) {
  $("#progreso").hidden = false;
  $("#progreso-texto").textContent = texto;
  $("#progreso-barra").style.width = Math.round(Math.max(0, Math.min(1, fraccion)) * 100) + "%";
}
function mostrarError(msg) { const e = $("#error"); e.textContent = msg; e.hidden = false; }
function ocultarError() { $("#error").hidden = true; }

// ---------- Analizar ----------
$("#btn-analizar").addEventListener("click", analizar);

async function analizar() {
  ocultarError();
  estado.ocupado = true;
  actualizarBotonAnalizar();
  $("#paso-revision").hidden = true;
  $("#paso-generar").hidden = true;
  const usarIA = !!ajustes.clave;
  const t0 = performance.now();
  try {
    const cliente = usarIA ? crearCliente(ajustes.clave) : null;
    const textoPrograma = $("#programa").value.trim();

    progreso("Leyendo el programa…", 0.02);
    let programa;
    let uso = { input_tokens: 0, output_tokens: 0 };
    if (usarIA) {
      const r = await leerProgramaIA(cliente, ajustes.modelo, textoPrograma);
      programa = r.obras;
      uso.input_tokens += r.uso.input_tokens || 0;
      uso.output_tokens += r.uso.output_tokens || 0;
    } else {
      programa = leerProgramaBasico(textoPrograma);
    }
    if (!programa.length) throw new Error("No he entendido ninguna obra en el programa.");

    for (const a of estado.archivos) liberarMiniaturas(a);
    await prepararPaginas(estado.archivos, {
      conCabeceras: usarIA,
      alProgresar: (t, f) => progreso(t, 0.05 + f * (usarIA ? 0.35 : 0.9)),
    });
    pintarArchivos();

    if (usarIA) {
      const u = await clasificarConIA(cliente, ajustes.modelo, programa, estado.archivos, (t, f) => progreso(t, 0.4 + f * 0.58));
      uso.input_tokens += u.input_tokens;
      uso.output_tokens += u.output_tokens;
      for (const a of estado.archivos) for (const p of a.paginas) p.cabecera = null; // liberar memoria
    } else {
      clasificarBasico(programa, estado.archivos);
    }

    estado.plan = construirPlan(programa, estado.archivos);
    estado.analizado = true;
    const seg = Math.round((performance.now() - t0) / 1000);
    progreso(`Listo en ${seg} s` + (usarIA ? ` · ${formatearUso(uso)}` : ""), 1);
    pintarRevision();
    $("#paso-revision").hidden = false;
    $("#paso-generar").hidden = false;
    $("#paso-revision").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) {
    console.error(e);
    $("#progreso").hidden = true;
    mostrarError(e.message || String(e));
  } finally {
    estado.ocupado = false;
    actualizarBotonAnalizar();
  }
}

// Precios orientativos por millón de tokens (entrada, salida) en dólares.
const PRECIOS = { "claude-opus-5-5": [4, 20], "claude-sonnet-5-5": [2, 10], "claude-haiku-5-5": [0.1, 0.5] };
function formatearUso(uso) {
  const [pi, po] = PRECIOS[ajustes.modelo] || [4, 20];
  const coste = (uso.input_tokens * pi + uso.output_tokens * po) / 1e6;
  return `${Math.round((uso.input_tokens + uso.output_tokens) / 1000)}k tokens (≈ ${coste < 0.01 ? "<0,01" : coste.toFixed(2).replace(".", ",")} $)`;
}

// ---------- Paso 3: revisión ----------
function buscarPagina(id) {
  for (const a of estado.archivos) {
    const p = a.paginas.find((x) => x.id === id);
    if (p) return { archivo: a, pagina: p };
  }
  return null;
}

function etiquetaPagina(archivo, p) {
  const instr = p.info?.instrumento ? " · " + p.info.instrumento : "";
  return `${archivo.nombre.replace(/\.[a-z0-9]+$/i, "")} · p.${p.num}${instr}`;
}

function pintarRevision() {
  const ol = $("#lista-obras");
  ol.replaceChildren();
  let encontradas = 0, paginas = 0;
  estado.plan.forEach((obra, i) => {
    const li = $("#tpl-obra").content.firstElementChild.cloneNode(true);
    li.querySelector(".piece-num").textContent = i + 1;
    li.querySelector(".piece-name").textContent = obra.obra;
    li.querySelector(".piece-instruments").textContent = obra.instrumentos.length ? obra.instrumentos.join(", ") : "Instrumento sin indicar";
    const badge = li.querySelector(".badge");
    const dudosa = obra.paginas.some((id) => buscarPagina(id)?.pagina.info?.dudosa);
    if (!obra.paginas.length) {
      li.classList.add("missing");
      badge.textContent = "No encontrada";
      badge.classList.add("badge-missing");
    } else {
      encontradas++;
      paginas += obra.paginas.length;
      badge.textContent = `${obra.paginas.length} pág.` + (dudosa ? " · revisar" : "");
      badge.classList.add(dudosa ? "badge-warn" : "badge-ok");
    }

    const thumbs = li.querySelector(".thumbs");
    for (const id of obra.paginas) {
      const r = buscarPagina(id);
      if (!r) continue;
      const fig = $("#tpl-miniatura").content.firstElementChild.cloneNode(true);
      fig.querySelector("img").src = r.pagina.miniatura;
      fig.querySelector("img").alt = etiquetaPagina(r.archivo, r.pagina);
      fig.querySelector("figcaption").textContent = etiquetaPagina(r.archivo, r.pagina);
      fig.querySelector(".thumb-remove").addEventListener("click", () => {
        obra.paginas = obra.paginas.filter((x) => x !== id);
        pintarRevision();
      });
      thumbs.append(fig);
    }

    const arriba = li.querySelector(".mover-arriba");
    const abajo = li.querySelector(".mover-abajo");
    arriba.disabled = i === 0;
    abajo.disabled = i === estado.plan.length - 1;
    arriba.addEventListener("click", () => mover(i, -1));
    abajo.addEventListener("click", () => mover(i, 1));
    li.querySelector(".btn-anadir").addEventListener("click", () => abrirSelector(obra));
    ol.append(li);
  });
  $("#resumen").textContent =
    `${encontradas} de ${estado.plan.length} obras encontradas · ${paginas} páginas en total.` +
    (encontradas < estado.plan.length ? " Las que faltan, añádelas a mano o sube su PDF y vuelve a analizar." : "");
  $("#info-generar").textContent = "";
}

function mover(i, d) {
  const j = i + d;
  [estado.plan[i], estado.plan[j]] = [estado.plan[j], estado.plan[i]];
  pintarRevision();
}

// Selector de páginas: edita qué páginas de un archivo van en la obra.
let obraEnSelector = null;
function abrirSelector(obra) {
  obraEnSelector = obra;
  $("#dlg-paginas-obra").textContent = obra.obra;
  const sel = $("#dlg-paginas-archivo");
  sel.replaceChildren(...estado.archivos.map((a) => new Option(a.nombre, a.id)));
  // Por defecto, el archivo que más páginas aporta ya a esta obra, o el primero.
  const conPaginas = obra.paginas.map((id) => buscarPagina(id)?.archivo.id).find(Boolean);
  if (conPaginas) sel.value = conPaginas;
  pintarSelector();
  $("#dlg-paginas").showModal();
}
$("#dlg-paginas-archivo").addEventListener("change", pintarSelector);

function pintarSelector() {
  const a = estado.archivos.find((x) => x.id === $("#dlg-paginas-archivo").value);
  const grid = $("#dlg-paginas-grid");
  grid.replaceChildren();
  if (!a) return;
  for (const p of a.paginas) {
    const label = document.createElement("label");
    label.className = "page-option";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.value = p.id;
    cb.checked = obraEnSelector.paginas.includes(p.id);
    label.classList.toggle("selected", cb.checked);
    cb.addEventListener("change", () => label.classList.toggle("selected", cb.checked));
    const img = document.createElement("img");
    img.src = p.miniatura;
    img.alt = "";
    img.loading = "lazy";
    const span = document.createElement("span");
    span.className = "page-label";
    span.textContent = `p.${p.num}` + (p.info?.instrumento ? " · " + p.info.instrumento : "");
    label.append(cb, img, span);
    grid.append(label);
  }
}

$("#dlg-paginas").addEventListener("close", () => {
  if ($("#dlg-paginas").returnValue !== "ok" || !obraEnSelector) return;
  const archivo = estado.archivos.find((x) => x.id === $("#dlg-paginas-archivo").value);
  const marcadas = [...$("#dlg-paginas-grid").querySelectorAll("input:checked")].map((c) => c.value);
  const deEste = new Set(archivo.paginas.map((p) => p.id));
  const orden = new Map(estado.archivos.flatMap((a, ai) => a.paginas.map((p) => [p.id, ai * 1e5 + p.num])));
  obraEnSelector.paginas = [...obraEnSelector.paginas.filter((id) => !deEste.has(id)), ...marcadas]
    .sort((x, y) => orden.get(x) - orden.get(y));
  pintarRevision();
});

// ---------- Paso 4: generar ----------
$("#btn-generar").addEventListener("click", async () => {
  const btn = $("#btn-generar");
  btn.disabled = true;
  $("#info-generar").textContent = "Montando el PDF…";
  try {
    const titulo = $("#titulo-concierto").value.trim();
    const { bytes, paginas } = await montarPDF(estado.plan, estado.archivos, {
      titulo,
      portada: $("#opt-portada").checked,
      cabecera: $("#opt-cabecera").checked,
      separador: $("#opt-separador").checked,
    });
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = (titulo || "partituras-ordenadas").replace(/[\\/:*?"<>|]+/g, "-") + ".pdf";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    $("#info-generar").textContent = `PDF de ${paginas} páginas descargado.`;
  } catch (e) {
    console.error(e);
    $("#info-generar").textContent = "";
    mostrarError("No se ha podido generar el PDF: " + (e.message || e));
  } finally {
    btn.disabled = false;
  }
});

// ---------- PWA ----------
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
