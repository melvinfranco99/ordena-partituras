// Lectura del programa escrito por el usuario sin IA.
// Acepta líneas como «1. El Danubio Azul - timbales» o «En la Marcha Radetzky toco caja».

const SEPARADOR = /\s+[-–—|]\s+|\s*(?:->|→|=>|:)\s*|\s+toco\s+|\s+tocas\s+/i;

export function leerProgramaBasico(texto) {
  const obras = [];
  const lineas = (texto || "")
    .split(/\r?\n|;/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (let linea of lineas) {
    linea = linea
      .replace(/^\s*(?:\d+\s*[.)º°-]?|[-*•·])\s*/, "") // numeración o viñeta
      .replace(/^en\s+(?:el|la|los|las)\s+/i, "")
      .replace(/^en\s+/i, "")
      .trim();
    if (!linea) continue;

    const partes = linea.split(SEPARADOR);
    let obra = linea;
    let instrumentos = [];
    if (partes.length >= 2) {
      obra = partes.slice(0, -1).join(" - ").trim();
      instrumentos = partes[partes.length - 1]
        .split(/\s*(?:,|\/|\+|&|\by\b|\be\b)\s*/i)
        .map((s) => s.replace(/[.]+$/, "").trim())
        .filter(Boolean);
    }
    obras.push({ obra, instrumentos });
  }
  return obras;
}
