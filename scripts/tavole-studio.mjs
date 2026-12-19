// Schemi illustrativi senza quote o indicazioni di posa. Coordinate in vista assonometrica.
import sharp from "sharp";
import { mkdir } from "node:fs/promises";
const dest = "public/pdf-stock/studio";
await mkdir(dest, { recursive: true });
const palette = [
  "#39575d",
  "#b9663f",
  "#cfa35b",
  "#8d9f92",
  "#63859a",
  "#c4c6bc",
];
const tavole = [
  [
    "tetto",
    "Copertura",
    ["Manto esterno", "Supporto del manto", "Isolante", "Struttura"],
    [1, 5, 2, 0],
  ],
  [
    "facciata",
    "Facciata isolata",
    ["Finitura", "Rasatura armata", "Pannello isolante", "Parete"],
    [5, 3, 2, 1],
  ],
  [
    "pavimento",
    "Pavimento",
    ["Rivestimento", "Strato di posa", "Massetto", "Solaio"],
    [1, 3, 5, 0],
  ],
  [
    "terrazzo",
    "Terrazzo",
    [
      "Pavimentazione",
      "Impermeabilizzazione",
      "Strato di pendenza",
      "Supporto",
    ],
    [5, 4, 2, 0],
  ],
  [
    "giardino",
    "Verde pensile",
    ["Vegetazione", "Substrato", "Drenaggio", "Protezione e tenuta"],
    [3, 1, 5, 4],
  ],
  [
    "strada",
    "Pavimentazione stradale",
    ["Strato di usura", "Collegamento", "Base", "Fondazione"],
    [0, 4, 3, 5],
  ],
];
for (const [id, title, names, colors] of tavole) {
  let svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="780" viewBox="0 0 1600 780"><defs><pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0 H0 V32" fill="none" stroke="#d7dcd6" stroke-width="1"/></pattern></defs><rect width="1600" height="780" fill="#f3f4ee"/><rect width="920" height="780" fill="url(#grid)"/>';
  const text = (x, y, n, size, color, weight = 400) =>
    '<text x="' +
    x +
    '" y="' +
    y +
    '" font-size="' +
    size +
    '" fill="' +
    color +
    '" font-family="Helvetica,Arial,sans-serif" font-weight="' +
    weight +
    '">' +
    n +
    "</text>";
  svg += text(978, 94, title, 39, "#173e42", 700);
  for (let i = 3; i >= 0; i--) {
    const color = palette[colors[i]],
      y = 54 + i * 113,
      h = [18, 13, 57, 65][i];
    svg +=
      '<g transform="translate(90 ' +
      y +
      ')"><path d="M0 128 L366 0 732 128 366 256Z M0 128 V' +
      (128 + h) +
      " L366 " +
      (256 + h) +
      " 732 " +
      (128 + h) +
      ' V128 L366 256Z" fill="' +
      color +
      '" stroke="#f8f6ed" stroke-width="2"/>';
    svg +=
      '<path d="M366 256 L732 128 v' +
      h +
      " L366 " +
      (256 + h) +
      'Z" fill="#122636" opacity=".34"/><path d="M0 128 L366 256 v' +
      h +
      " L0 " +
      (128 + h) +
      'Z" fill="#10232c" opacity=".16"/>';
    for (let k = 1; k <= 15; k++) {
      let x = (366 * k) / 16,
        t = (128 * k) / 16;
      svg +=
        '<path d="M' +
        x +
        " " +
        (128 - t) +
        " l366 128" +
        (i === 0 || i === 1 ? " M" + (366 + x) + " " + t + " l-366 128" : "") +
        '" fill="none" stroke="white" opacity=".42" stroke-width="2"/>';
    }
    svg += "</g>";
  }
  for (let i = 0; i < 4; i++) {
    const y = 182 + i * 113;
    svg +=
      '<path d="M803 ' +
      y +
      ' H974" stroke="#344c4e" stroke-width="2"/><circle cx="803" cy="' +
      y +
      '" r="7" fill="#fff" stroke="#344c4e" stroke-width="3"/>';
    svg +=
      text(988, y + 11, "0" + (i + 1), 26, "#4f6562", 700) +
      text(1054, y + 11, names[i], 32, "#193a3e");
  }
  svg +=
    text(980, 652, "Schema illustrativo, fuori scala", 26, "#516764", 700) +
    text(980, 698, "Composizione da verificare sul progetto.", 25, "#516764") +
    "</svg>";
  await sharp(Buffer.from(svg))
    .jpeg({ quality: 93, chromaSubsampling: "4:4:4" })
    .toFile(dest + "/" + id + ".jpg");
}
