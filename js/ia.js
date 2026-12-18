// Llamadas a Claude desde el navegador con la clave del propio usuario.
import Anthropic from "../vendor/anthropic-sdk.mjs";

export const MODELO_POR_DEFECTO = "claude-opus-5-5";
// Haiku 5.5 no admite la recuperación de rechazos en el servidor.
const ADMITE_FALLBACK = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);

export function crearCliente(apiKey) {
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 4, timeout: 180_000 });
}

async function pedirJSON(cliente, modelo, { system, content, schema, maxTokens = 16000 }) {
  const params = {
    model: modelo,
    max_tokens: maxTokens,
    system,
    messages: [{ role: "user", content }],
    output_config: { effort: "low", format: { type: "json_schema", schema } },
  };
  if (ADMITE_FALLBACK.has(modelo)) {
    params.betas = ["server-side-fallback-2026-07-01"];
    params.fallbacks = "default";
  }
  let resp;
  try {
    resp = await cliente.beta.messages.create(params);
  } catch (e) {
    throw new Error(explicarError(e));
  }
  if (resp.stop_reason === "refusal") throw new Error("Claude ha rechazado procesar estas páginas.");
  if (resp.stop_reason === "max_tokens") throw new Error("La respuesta de Claude se ha cortado (demasiadas páginas a la vez).");
  const texto = resp.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return { datos: JSON.parse(texto), uso: resp.usage };
}

function explicarError(e) {
  if (e instanceof Anthropic.AuthenticationError) return "La clave de la API no es válida. Revísala en Ajustes IA.";
  if (e instanceof Anthropic.PermissionDeniedError) return "Tu clave no tiene permiso para usar este modelo.";
  if (e instanceof Anthropic.RateLimitError) return "Has superado el límite de uso de la API. Espera un minuto y vuelve a intentarlo.";
  if (e instanceof Anthropic.BadRequestError) {
    if (/credit balance/i.test(e.message)) return "Tu cuenta de la API no tiene saldo. Añade créditos en platform.claude.com (Billing).";
    return "Petición rechazada por la API: " + e.message;
  }
  if (e instanceof Anthropic.APIConnectionError) return "No hay conexión con la API de Claude. ¿Tienes internet?";
  if (e instanceof Anthropic.APIError) return "Error de la API de Claude: " + e.message;
  return e?.message || String(e);
}

// ---------- 1. Entender el programa ----------

const ESQUEMA_PROGRAMA = {
  type: "object",
  additionalProperties: false,
  required: ["obras"],
  properties: {
    obras: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["obra", "instrumentos"],
        properties: {
          obra: { type: "string" },
          instrumentos: { type: "array", items: { type: "string" } },
        },
      },
    },
  },
};

export async function leerProgramaIA(cliente, modelo, texto) {
  const { datos, uso } = await pedirJSON(cliente, modelo, {
    maxTokens: 8000,
    system:
      "Eres el archivero de una orquesta. Conviertes el programa que escribe un músico en una lista ordenada. " +
      "Respeta el orden del concierto. Para cada obra da su título tal como lo escribió el músico (corrige solo erratas evidentes) " +
      "y los instrumentos que ese músico toca en ella, en español y en singular (p. ej. «timbales», «caja», «platos», «trompa 2»). " +
      "Si una obra se repite (bis), inclúyela otra vez. No inventes obras.",
    content: [{ type: "text", text: "Programa:\n" + texto }],
    schema: ESQUEMA_PROGRAMA,
  });
  return { obras: datos.obras.filter((o) => o.obra.trim()), uso };
}

// ---------- 2. Clasificar páginas ----------

const ESQUEMA_PAGINAS = {
  type: "object",
  additionalProperties: false,
  required: ["paginas"],
  properties: {
    paginas: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "obra", "titulo_leido", "instrumento_leido", "continuacion", "la_toca"],
        properties: {
          id: { type: "string" },
          obra: { type: "integer" },
          titulo_leido: { type: "string" },
          instrumento_leido: { type: "string" },
          continuacion: { type: "boolean" },
          la_toca: { type: "boolean" },
        },
      },
    },
  },
};

const SISTEMA_PAGINAS =
  "Eres el archivero de una orquesta. Recibes la cabecera (la parte de arriba) de páginas de partituras escaneadas o en PDF, " +
  "y el programa de un músico con los instrumentos que toca en cada obra. Para CADA página devuelve:\n" +
  "- id: el identificador indicado.\n" +
  "- obra: el número de la obra del programa a la que pertenece la página (1, 2, 3…), o 0 si no pertenece a ninguna o no se puede saber. " +
  "Usa el título impreso, el compositor y también el nombre del archivo.\n" +
  "- titulo_leido: el título que se lee en la página («» si no se ve).\n" +
  "- instrumento_leido: el nombre de la particella tal como aparece («Timpani in D-A», «Percussion 1: Snare Drum, Cymbals», «Partitura»…), «» si no se ve.\n" +
  "- continuacion: true si la página no tiene cabecera de título ni de particella y parece la continuación de la página anterior del mismo archivo " +
  "(solo pentagramas, quizá un número de página o un encabezado corrido).\n" +
  "- la_toca: true si la página es una particella de un instrumento que el músico toca EN ESA obra según el programa. " +
  "Reconoce nombres en cualquier idioma y abreviaturas (Timp., Pk., S.D., Tamb., Kl. Tr., Piatti, Becken, Gr. C., Trgl.…). " +
  "Una particella conjunta de percusión que incluya un instrumento que toca cuenta como true. " +
  "La partitura general del director es false salvo que el músico la pida. Si el músico toca «trompa 2», la particella «Horn 1» es false pero «Horn 1-2» o «Horn 2» es true.\n" +
  "Devuelve exactamente una entrada por cada página recibida.";

/**
 * paginas: [{ id, archivo, num, total, texto, imagenBase64 }]
 * Devuelve un mapa id -> resultado.
 */
export async function clasificarPaginasIA(cliente, modelo, programa, paginas) {
  const listaPrograma = programa
    .map((o, i) => `${i + 1}. ${o.obra} — toca: ${o.instrumentos.join(", ") || "(sin indicar)"}`)
    .join("\n");

  const content = [{ type: "text", text: "Programa del músico:\n" + listaPrograma + "\n\nPáginas:" }];
  for (const p of paginas) {
    let rotulo = `Página id=${p.id} · archivo «${p.archivo}» · página ${p.num} de ${p.total}`;
    if (p.texto) rotulo += ` · texto extraído del PDF: «${p.texto.slice(0, 400)}»`;
    content.push({ type: "text", text: rotulo });
    if (p.imagenBase64) {
      content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: p.imagenBase64 } });
    }
  }

  const { datos, uso } = await pedirJSON(cliente, modelo, {
    system: SISTEMA_PAGINAS,
    content,
    schema: ESQUEMA_PAGINAS,
  });
  const mapa = new Map();
  for (const r of datos.paginas) mapa.set(r.id, r);
  return { mapa, uso };
}
