import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import {
  preparaComputoMcp,
  revisioneComputoMcp,
} from "../supabase/functions/platform-mcp/modelliVendita.mjs";
import {
  leggiBozza,
  pdfComputo,
} from "../supabase/functions/computo-whatsapp/_render.mjs";

globalThis.fetch = () => {
  throw Error("Prova offline");
};
const { payload } = preparaComputoMcp({
  titolo: "Fornitura e posa di serramenti",
  cliente_nome: "Cliente dimostrativo",
  descrizione: "Prova locale di revisione del preventivo",
  sconto_percentuale: 5,
  iva_predefinita: 22,
  voci: [
    {
      nome: "Finestra",
      capitolo: "Serramenti",
      quantita: 6,
      prezzo_unitario: 600,
    },
    {
      nome: "Portafinestra",
      capitolo: "Serramenti",
      quantita: 1,
      prezzo_unitario: 900,
    },
    {
      nome: "Posa in opera",
      capitolo: "Installazione",
      quantita: 7,
      prezzo_unitario: 100,
    },
  ],
}, []);
const variazione = revisioneComputoMcp(payload, {
  modifiche: [
    {
      voce_id: payload.voci[0].id,
      descrizione: "Finestra in PVC · Golden Oak",
      prezzo_unitario: 650,
    },
    {
      voce_id: payload.voci[1].id,
      descrizione: "Portafinestra in PVC · Golden Oak",
      prezzo_unitario: 950,
    },
  ],
  aggiungi: [{
    nome: "Smontaggio",
    capitolo: "Installazione",
    unita: "pz",
    quantita: 7,
    prezzo_unitario: 50,
  }],
});
assert.equal(variazione.confronto.prima.totale, 6026.8);
assert.equal(variazione.confronto.dopo.totale, 6838.1);
assert.equal(payload.voci[0].quantita, "6");
for (
  const [bozza, totale, nome] of [[payload, "6.026,80", "Originale"], [
    variazione.payload,
    "6.838,10",
    "Revisione",
  ]]
) {
  const bytes = await pdfComputo(leggiBozza(bozza), {
    azienda: "Impresa dimostrativa",
  });
  const testo = execFileSync("pdftotext", ["-layout", "-", "-"], {
    input: bytes,
    encoding: "utf8",
  });
  for (
    const dato of [
      "Cliente dimostrativo",
      "Finestra",
      "Portafinestra",
      "Posa in opera",
      totale,
    ]
  ) assert.ok(testo.includes(dato), dato);
  for (const voce of ["Golden Oak", "Smontaggio"]) {
    assert.equal(testo.includes(voce), nome === "Revisione");
  }
  assert.ok(!testo.includes(nome === "Originale" ? "6.838,10" : "6.026,80"));
  if (process.argv[2]) {
    writeFileSync(process.argv[2] + "/" + nome + ".pdf", bytes);
  }
  console.log(nome, totale, bytes.length);
}
