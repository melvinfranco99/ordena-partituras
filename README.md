# Ordena Partituras

Web app (PWA) para músicos de orquesta: le pasas **todas** las partituras del concierto y el programa con lo que tocas en cada obra
(«Danubio azul – timbales», «Marcha Radetzky – caja»…) y te genera **un solo PDF** con únicamente tus particellas, en el orden del concierto,
con portada-índice y marcadores.

**Usar:** https://melvinfranco99.github.io/ordena-partituras/

## Cómo funciona
1. Escribes el programa como te salga. Con IA, Claude lo convierte en una lista ordenada (obra → instrumentos).
2. Subes los PDF o fotos (obras completas, particellas sueltas, desordenadas…).
3. Cada página se renderiza en el navegador (pdf.js). Con IA se envía a Claude solo un recorte de la cabecera de cada página;
   Claude identifica obra y particella (en cualquier idioma: Pauken, Timpani, Kleine Trommel, Piatti…) y decide si la tocas.
   Las páginas sin cabecera heredan de la anterior (continuación de la particella).
4. Revisas: quitas/añades páginas y reordenas obras.
5. Se monta el PDF con pdf-lib: portada con índice, «nº · obra» en cada página, hojas separadoras opcionales y marcadores.

Sin clave de la API funciona en **modo básico**: reconoce obra e instrumento por el texto del PDF y el nombre del archivo
(no sirve para partituras escaneadas).

## Privacidad y clave
Todo corre en el navegador; no hay servidor. La clave de la API de Anthropic se guarda en `localStorage` de ese navegador y
se usa para llamar directamente a la API. El coste de la IA lo paga la cuenta de esa clave.

## Estructura
- `index.html`, `css/styles.css` — interfaz (modo claro/oscuro).
- `js/app.js` — flujo de la interfaz.
- `js/ia.js` — llamadas a Claude (salida JSON estructurada).
- `js/analisis.js` — lectura de páginas, clasificación (IA o básica), plan.
- `js/montaje.js` — creación del PDF final.
- `js/programa.js`, `js/texto.js` — modo básico: lector del programa y diccionario de instrumentos.
- `vendor/` — pdf.js 6.5, pdf-lib 1.17, SDK de Anthropic 1.22 (empaquetado).
- `sw.js`, `manifest.webmanifest` — instalable como app (sube `VERSION` en `sw.js` al desplegar).
