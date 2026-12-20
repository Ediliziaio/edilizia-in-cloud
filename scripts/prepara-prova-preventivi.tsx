/** bun scripts/prepara-prova-preventivi.tsx, poi vite --config vite.prova-preventivi.config.ts */
import React from "react";
import { writeFile } from "node:fs/promises";
import { renderToBuffer } from "@react-pdf/renderer";
import {
  createFullRstTemplate,
  creaModelloPreventivo,
  buildRstModulePreview,
  enrichRistrutturazionePdf,
  RistrutturazionePDF,
} from "./rstOffline";
import { DEMO_COMPANY_2_ID as companyId } from "../src/lib/constants/demoCompany";
import { perLaFirma } from "../src/lib/preventivi/condizioniDelPreventivo";
const name = "Demo Azienda 2 S.r.l.";
const template = createFullRstTemplate(
  {
    company_id: companyId,
    ragione_sociale: name,
    font_family: "helvetica",
    default_iva_pct: 22,
  },
  "completa",
);
template.condizioni_legali_attivo = true;
const snapshot = creaModelloPreventivo(
  "ristrutturazione",
  companyId,
  "completa",
  template,
);
const cartella = "dev/prova-preventivi/";
const alternative = [];
for (const sconto of [0, 5, 10]) {
  const data = buildRstModulePreview(companyId, template, "completa");
  Object.assign(data.progetto, {
    id: "prova",
    code: "EIC-TEST",
    cliente_nome: "Cliente",
    cliente_cognome: "Dimostrativo",
    modello_snapshot: structuredClone(snapshot),
    sconto_pct: sconto,
    condizioni_nel_pdf: false,
    condizioni_testo: "Prova dimostrativa, senza valore contrattuale.",
    condizioni_origine: "manuale",
  });
  for (const tipo of ["copia", "firma"]) {
    const progetto =
      tipo === "firma" ? perLaFirma(data.progetto) : data.progetto;
    const doc = await enrichRistrutturazionePdf({
      ...data,
      progetto,
      company: { name },
    });
    const { totale, imponibile, iva } = doc.totali;
    if (!Number.isFinite(totale) || Math.abs(totale - imponibile - iva) > 0.02)
      throw Error("Totali incoerenti");
    if (tipo === "copia") alternative.push({ sconto, totale, imponibile, iva });
    else if (alternative.at(-1)?.totale !== totale)
      throw Error("Totale diverso in firma");
    await writeFile(
      cartella + "EIC-TEST-" + sconto + "-" + tipo + ".pdf",
      await renderToBuffer(<RistrutturazionePDF {...doc} />),
    );
  }
}
console.log(alternative);
await writeFile(cartella + "importi.json", JSON.stringify(alternative));
