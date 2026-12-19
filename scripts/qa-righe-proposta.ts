import { propostaPdf } from "../src/lib/moduli-vendita/propostaPdf";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
for (const n of [1, 10, 50, 100]) {
  const righe = Array.from({ length: n }, (_, i) => ({
    modello: "scavi/scavi-sbancamento",
    descrizione:
      "Zona-" +
      String(i + 1).padStart(3, "0") +
      " • Sbancamento e trasporto del terreno. Verifica delle quote di progetto e delle superfici accessibili prima di iniziare le lavorazioni.",
    quantita: 2.5,
    unita: "mc",
    prezzo: 22.42,
    costo: 19.17,
    iva: i % 2 ? 10 : 22,
    livello: 0,
    optional: false,
    incluso: false,
    giorni: 1,
  }));
  const pdf = await propostaPdf({
    azienda: "Demo Azienda 2 S.r.l.",
    cliente: "Cliente dimostrativo",
    rate: 3,
    video: "",
    righe,
  });
  const file = join(process.argv[2], "Prova-" + n + ".pdf");
  writeFileSync(file, new Uint8Array(pdf.output("arraybuffer")));
  const text = execFileSync("pdftotext", [file, "-"], { encoding: "utf8" });
  for (const r of righe)
    assert.equal(text.split(r.descrizione.slice(0, 8)).length, 4);
  assert(!text.includes("19,17"));
  console.log(n, pdf.getNumberOfPages());
}
