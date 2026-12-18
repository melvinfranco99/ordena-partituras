// Utilidades de texto y diccionario de instrumentos (modo básico, sin IA).

/** Minúsculas, sin tildes y solo letras/números separados por un espacio. */
export function normalizar(s) {
  return (s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Clave canónica -> nombres y abreviaturas habituales (es, en, de, it, fr).
const INSTRUMENTOS = {
  timbales: ["timbales", "timbal", "timpani", "timpano", "timp", "pauken", "pauke", "pk", "timbales"],
  caja: ["caja", "caja clara", "redoblante", "tambor", "snare", "snare drum", "side drum", "s d", "sd", "military drum",
    "kleine trommel", "kl tr", "tamburo", "tamburo militare", "tamb mil", "caisse claire", "tambour militaire"],
  platos: ["platos", "plato", "platillos", "cymbals", "cymbal", "cym", "becken", "piatti", "cymbales", "crash", "a 2 piatti"],
  bombo: ["bombo", "bass drum", "b d", "bd", "gran cassa", "gr cassa", "grosse caisse", "grosse trommel", "gr tr"],
  triangulo: ["triangulo", "triangle", "triangolo", "triangel", "trgl", "tri"],
  lira: ["lira", "glockenspiel", "glock", "campanelli", "campanelle", "carillon", "jeu de timbres"],
  xilofono: ["xilofono", "xylophone", "xylophon", "xilofon", "silofono", "xyl", "xylo"],
  pandereta: ["pandereta", "pandero", "tambourine", "tamburin", "tamburino", "tamburello", "tambour de basque", "tamb"],
  campanas: ["campanas", "campanas tubulares", "tubular bells", "chimes", "campane", "glocken", "cloches"],
  vibrafono: ["vibrafono", "vibraphone", "vibraphon", "vibes", "vib"],
  marimba: ["marimba"],
  castanuelas: ["castanuelas", "castanets", "kastagnetten", "nacchere", "castagnettes"],
  tamtam: ["tam tam", "tamtam", "gong"],
  bateria: ["bateria", "drum set", "drumset", "drums", "schlagzeug", "drum kit"],
  percusion: ["percusion", "percussion", "percussione", "percussioni", "perc", "schlagwerk"],
  violin: ["violin", "violines", "violino", "violini", "violon", "violons", "violine", "violinen", "vl", "vln", "vn"],
  viola: ["viola", "viole", "bratsche", "alto", "vla"],
  violonchelo: ["violonchelo", "violoncello", "violoncelli", "cello", "celli", "chelo", "vc", "vlc"],
  contrabajo: ["contrabajo", "contrabbasso", "double bass", "kontrabass", "contrebasse", "bass", "cb", "kb"],
  flauta: ["flauta", "flute", "flote", "flauto", "flauti", "fl"],
  flautin: ["flautin", "piccolo", "picc", "kleine flote", "ottavino"],
  oboe: ["oboe", "oboi", "hautbois", "ob"],
  cornoingles: ["corno ingles", "english horn", "cor anglais", "corno inglese", "englischhorn"],
  clarinete: ["clarinete", "clarinet", "klarinette", "clarinetto", "clarinette", "cl", "clar"],
  fagot: ["fagot", "bassoon", "fagott", "fagotto", "basson", "fg", "bsn"],
  saxofon: ["saxofon", "saxophone", "saxofono", "sax"],
  trompa: ["trompa", "horn", "corno", "corni", "cor", "hn", "trompas"],
  trompeta: ["trompeta", "trumpet", "trompete", "tromba", "trombe", "trompette", "tpt", "trp", "cornet", "corneta"],
  trombon: ["trombon", "trombone", "tromboni", "posaune", "tbn", "trb"],
  tuba: ["tuba", "bombardino", "euphonium", "bombardon"],
  arpa: ["arpa", "harp", "harfe", "harpe"],
  piano: ["piano", "pianoforte", "klavier", "celesta", "celeste"],
  partitura: ["partitura", "score", "full score", "partitur", "partition", "conductor", "direccion", "director"],
};

const PERCUSION = new Set(["timbales", "caja", "platos", "bombo", "triangulo", "lira", "xilofono", "pandereta",
  "campanas", "vibrafono", "marimba", "castanuelas", "tamtam", "bateria", "percusion"]);

// Lista plana ordenada de más larga a más corta para preferir "caja clara" frente a "caja".
const ALIAS = Object.entries(INSTRUMENTOS)
  .flatMap(([clave, nombres]) => nombres.map((n) => ({ clave, n: normalizar(n) })))
  .sort((a, b) => b.n.length - a.n.length);

/** Devuelve la clave canónica de un nombre de instrumento escrito por el usuario. */
export function instrumentoCanonico(nombre) {
  const n = normalizar(nombre);
  for (const a of ALIAS) {
    if (n === a.n || n.startsWith(a.n + " ") || n.endsWith(" " + a.n) || n.includes(" " + a.n + " ")) return a.clave;
  }
  return n;
}

/** Busca qué instrumentos se mencionan en un texto (cabecera de página, nombre de archivo…). */
export function instrumentosEnTexto(texto) {
  const t = " " + normalizar(texto) + " ";
  const encontrados = new Set();
  for (const a of ALIAS) {
    if (a.n.length <= 2) continue; // abreviaturas muy cortas dan demasiados falsos positivos en texto libre
    if (t.includes(" " + a.n + " ")) encontrados.add(a.clave);
  }
  return [...encontrados];
}

export function esPercusion(clave) {
  return PERCUSION.has(clave);
}

const PALABRAS_VACIAS = new Set(["el", "la", "los", "las", "de", "del", "en", "op", "no", "the", "of", "der", "die",
  "das", "und", "y", "a", "le", "il", "un", "una"]);

/** Puntuación 0..1 de cuánto se parece el título de una obra a un texto. */
export function parecidoObra(obra, texto) {
  const palabras = normalizar(obra).split(" ").filter((p) => p.length > 2 && !PALABRAS_VACIAS.has(p));
  if (!palabras.length) return 0;
  const t = " " + normalizar(texto) + " ";
  const aciertos = palabras.filter((p) => t.includes(" " + p + " ") || t.includes(" " + p)).length;
  return aciertos / palabras.length;
}
