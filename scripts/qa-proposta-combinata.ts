import { propostaInterattiva } from "../src/lib/moduli-vendita/propostaInterattiva";
import { propostaPdf } from "../src/lib/moduli-vendita/propostaPdf";
import { writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
const righe = (
  [
    [
      "scavi/scavi-sbancamento",
      "Sbancamento e movimentazione nel lotto",
      180,
      "mc",
      22,
      0,
      3,
    ],
    [
      "costruzioni/costruzioni-garage-e-autorimesse",
      "Costruzione del garage al grezzo",
      42,
      "mq",
      830,
      0,
      25,
    ],
    [
      "metallo/metallo-cancelli-carrabili-e-pedonali",
      "Cancello carrabile su misura",
      1,
      "cad",
      2150,
      1,
      2,
    ],
    ["giardini/giardino", "Sistemazione del giardino", 125, "mq", 34, 2, 4],
    [
      "elettrico/illuminazione",
      "Illuminazione dei percorsi",
      8,
      "cad",
      120,
      2,
      1,
    ],
  ] as const
).map(
  ([modello, descrizione, quantita, unita, prezzo, livello, giorni], i) => ({
    modello,
    descrizione,
    quantita,
    unita,
    prezzo,
    livello,
    giorni,
    costo: 517.31,
    iva: 22,
    optional: i === 4,
    incluso: false,
  }),
);
const doc = await propostaPdf({
  azienda: "Demo Azienda 2 S.r.l.",
  cliente: "Cliente dimostrativo",
  video: "",
  rate: 6,
  consigliata: 1,
  righe,
});
const file = process.argv[2] || "../Confronto.pdf";
await writeFile(file, new Uint8Array(doc.output("arraybuffer")));
const text = execFileSync("pdftotext", [file, "-"], {
  encoding: "utf8",
}).replace(/\s/g, "");
for (const v of ["47.360,40", "49.983,40", "55.168,40", "Optional", "Premium"])
  if (!text.includes(v)) throw Error(v);
if (/517,31|margine/i.test(text)) throw Error("Costo interno esposto");

const interactive = propostaInterattiva({
  azienda: "Demo Azienda 2 S.r.l.",
  cliente: "Cliente dimostrativo",
  video: "",
  rate: 6,
  consigliata: 1,
  righe,
});
if (/517[.,]31|margine|prezzo_acquisto|scavi-sbancamento/i.test(interactive))
  throw Error("Dettagli interni nella proposta");
await writeFile(file.replace(/\.pdf$/i, ".html"), interactive);
