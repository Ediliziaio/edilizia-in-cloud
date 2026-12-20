/** Offline QA uses the actual preview enrichment, totals, images and production PDF. */

import React from "react";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { renderToBuffer } from "@react-pdf/renderer";
import type { RstTemplatePdf } from "../src/types/ristrutturazione";
import { createFullRstTemplate, isFullRstModuleId, creaModelloPreventivo, buildRstModulePreview, enrichRistrutturazionePdf, RistrutturazionePDF } from "./rstOffline";
const output = path.resolve(process.argv[2] || "../full-module-qa");
await mkdir(output, { recursive: true });
const moduleId = process.argv[3] || "completa";
if (!isFullRstModuleId(moduleId)) throw new Error("Unknown Ristrutturazioni module");
const module = { id: moduleId };
const template = createFullRstTemplate({
  id: "qa", company_id: "qa-company", logo_url: null, cover_logo_url: null,
  ragione_sociale: "Impresa esempio", email: "info@example.invalid", font_family: "helvetica",
  color_primary: "#563e32", color_accent: "#b66b42", default_iva_pct: 22,
  condizioni_legali_attivo: false, payment_terms_text: "Modalità e scadenze da concordare prima della conferma.",
  validity_text: "Esempio dimostrativo, non utilizzabile come offerta.",
} as RstTemplatePdf, module.id);
if (["rapida", "premium", "commerciale"].includes(process.argv[5])) {
  Object.assign(template.pdf_blocchi!, { studio_presentazione: process.argv[5] });
}
const personalizzato = process.argv[4] === "--personalizzato";
const foto = ["/pdf-stock/interventi/florovivaismo-allestimenti-floreali-stagionali.jpg", "/pdf-stock/interventi/florovivaismo-fornitura-e-posa-di-fiori.jpg"];
const stress = process.argv[4] === "--volumi";
const varianti = stress ? [1,10,50,100,500].map(n=>"righe-"+n) : ["base", "sconto-100", "prezzo-manuale", "molte-voci"];
for (const variant of varianti) {
  const quantita = stress ? Number(variant.slice(6)) : 40;
  const frozen = process.argv[4] === "--snapshot";
  if ((personalizzato || frozen || process.argv[4] === "--base") && variant !== "base") continue;
  const data = buildRstModulePreview("qa-company", template, module.id);
  if (personalizzato) {
    if (module.id !== "florovivaismo-aiuole-ornamentali") throw Error("Usa il modello di aiuole ornamentali");
    const {saveLocalRstTemplate, loadLocalRstTemplate} = await import("../src/lib/moduli-vendita/localRstTemplates");
    const map = new Map<string,string>();
    const storage = { getItem:(key:string) => map.get(key) ?? null, setItem:(key:string,value:string)=>map.set(key,value) };
    const custom = structuredClone(template);
    custom.cover_title = "Fioriture nel cortile";
    custom.pdf_cover_image_url = custom.cover_image_url = foto[0];
    Object.assign(custom.pdf_blocchi!.comeFunziona!, {intro:"Disponiamo le ortensie lungo il vialetto centrale.", foto:[foto[1]], senzaFoto:false});
    const record = saveLocalRstTemplate("qa-company", module.id, custom, null, storage);
    const saved = loadLocalRstTemplate("qa-company", module.id, storage)!.template;
    if (loadLocalRstTemplate("altra",module.id,storage)) throw Error("Modello di altra azienda");
    data.progetto.modello_snapshot = JSON.parse(JSON.stringify(creaModelloPreventivo("ristrutturazione", "qa-company", module.id, saved)));
    saveLocalRstTemplate("qa-company", module.id, template, record.savedAt, storage);
  }
  if (frozen) {
    const saved = structuredClone(template);
    saved.cover_title = "Proposta riservata al circolo";
    saved.pdf_ordine_capitoli!.find(p => p.chiave === "diario")!.visibile = false;
    const order = saved.pdf_ordine_capitoli!;
    const index = order.findIndex(p => p.chiave === "percorso");
    order.splice(order.findIndex(p => p.chiave === "controlli") + 1, 0, order.splice(index, 1)[0]);
    data.progetto.modello_snapshot = JSON.parse(JSON.stringify(creaModelloPreventivo("ristrutturazione", "qa-company", module.id, saved)));
    Object.assign(data.progetto, {id:"qa-saved",code:"SP-42",cliente_nome:"Circolo",cliente_cognome:"Aurora",note:null});
    data.computo = [{...data.computo[0],descrizione:"Fornitura concordata",quantita:2,prezzo_unitario:500,importo:1000,costo_materiali:317.89}];
  }
  if (variant === "sconto-100") data.progetto.sconto_pct = 100;
  if (variant === "prezzo-manuale") Object.assign(data.progetto, { prezzo_manuale: 1000, sconto_pct: 10 });
  if (stress || variant === "molte-voci") data.computo = Array.from({ length: quantita }, (_, i) => ({ ...data.computo[i % 4], id: `long-${i}`, ordine: i, descrizione: `${data.computo[i % 4].descrizione} · Zona ${i + 1}. ${"Quantità e materiali da confermare dopo il rilievo delle aree accessibili. ".repeat(3)}` }));
  if (stress) {
    Object.assign(data.progetto, { cliente_nome: "Cliente", cliente_cognome: "Dimostrativo", iva_percentuale: 22, sconto_pct:0 });
    data.computo.forEach(r=>Object.assign(r,{quantita:1,prezzo_unitario:100,importo:100}));
  }
  const enriched = await enrichRistrutturazionePdf({ ...data, company: { name: "Impresa esempio", email: "info@example.invalid" } });
  if (stress && Math.abs(enriched.totali.totale-quantita*122)>0.01) throw Error("Totale fuori attesa "+enriched.totali.totale);
  const filename = path.join(output, `ristrutturazioni-${module.id}-${personalizzato ? "personalizzato" : frozen ? "snapshot" : variant}.pdf`);
  await writeFile(filename, await renderToBuffer(<RistrutturazionePDF {...enriched} />));
  const extracted = execFileSync("pdftotext", [filename, "-"], { encoding: "utf8" });
  const text = extracted.replace(/\s+/g, " ");
  if (/\b(?:NaN|Infinity|undefined)\b/.test(text)) throw new Error("Invalid value printed in PDF");
  if (personalizzato) {
    if (!/fioriture nel cortile/i.test(text) || !/ortensie lungo il vialetto centrale/i.test(text)) throw Error("Testi personalizzati assenti");
    const pdf = await readFile(filename);
    for(const url of foto) if (!pdf.includes(await readFile("public"+url))) throw Error("Foto personalizzata assente "+url);
  }
  if (frozen) {
    const compact = text.replace(/\s/g,"").toLowerCase();
    for (const token of ["propostariservataalcircolo", "sp-42", "circoloaurora", "fornituraconcordata", "1.220,00", "comelavoriamo", "controllidiqualità"]) {
      if (!compact.includes(token)) throw new Error("Missing quote data: " + token);
    }
    if (/317,89|mariorossi|diariofotografico|8.113,00/.test(compact) || compact.indexOf("comelavoriamo") < compact.indexOf("controllidiqualità")) throw new Error("Unexpected data or order");
  }
  if (!text.includes("NON COMPRESO")) throw new Error("Exclusions missing from PDF");
  if (!text.replace(/\s/g, "").includes("FIRMADELCLIENTE")) throw new Error("Signature missing from PDF");
  if (stress || variant === "molte-voci") for (let i = 1; i <= quantita; i++) {
    if (!text.includes(`Zona ${i}.`)) throw new Error(`Work row ${i} missing from PDF`);
  }
  // Regression: a chapter heading and its column labels must not be orphaned
  // on the preceding page when the first work description is unusually long.
  if (stress || variant === "molte-voci") {
    const pages = extracted.split("\f").map(page => page.replace(/\s+/g, " "));
    const chapters = [...new Set(data.computo.map(row => row.capitolo_nome))];
    chapters.forEach((name, i) => {
      const heading = `${String(i + 1).padStart(2, "0")} ${name}`;
      const firstRow = data.computo.find(row => row.capitolo_nome === name)!;
      const chapterPages = pages.filter(page => page.includes(heading) && page.replace(/\s/g, "").includes("LAVORAZIONE"));
      if (chapterPages.length !== 1 || !chapterPages[0].includes(firstRow.descrizione.replace(/\s+/g, " ").trim())) {
        throw new Error(`Chapter heading separated from first work row: ${name}`);
      }
    });
  }
  if (variant === "prezzo-manuale" && !text.includes("1.098,00")) throw new Error("Manual price not printed");
  if (variant === "sconto-100" && enriched.totali.totale !== 0) throw new Error("100% discount must yield zero");
  if (variant === "prezzo-manuale" && enriched.totali.totale !== 1098) throw new Error("Manual price calculation mismatch");
  console.log(variant, "totale", enriched.totali.totale);
}
