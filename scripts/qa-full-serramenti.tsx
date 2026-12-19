/** Offline proof using the production renderer; storage/network calls are forbidden. */
import { mock } from "bun:test";
import React from "react";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { leggiBlocco } from "../supabase/functions/_shared/blocchiPreventivo";
import { testiPerPdf } from "../supabase/functions/_shared/testoPerPdf";
import { renderToBuffer } from "@react-pdf/renderer";
mock.module("@/lib/storage/immaginiModelloPdf", () => ({
  CAMPI_IMMAGINE_SERRAMENTI: [], firmaImmagine: async (v: unknown) => v,
  firmaImmaginiModello: async (v: unknown) => v,
}));
mock.module("@/lib/pdf/votiOnline", () => ({ votiOnlineAzienda: () => { throw new Error("Network forbidden in QA"); } }));
mock.module("@/lib/serramenti/pdfImageUtils", () => ({ toDataUrl: async (url: string | null) => {
  if (!url) return null;
  if (url.startsWith("data:")) return url;
  if (!url.startsWith("/")) throw new Error(`Remote asset forbidden: ${url}`);
  const bytes = await readFile(path.resolve("public", url.slice(1)));
  return `data:image/${url.endsWith(".png") ? "png" : "jpeg"};base64,${bytes.toString("base64")}`;
} }));
if(process.argv.includes("--disegni")){
  const {renderToStaticMarkup}=await import("react-dom/server");
  const sharp=(await import("sharp")).default;
  mock.module("@/lib/serramenti/rasterizzaDisegno",()=>({
    rasterizzaDisegno: async (elemento:React.ReactElement)=>{
      const svg=renderToStaticMarkup(elemento);
      const {data,info}=await sharp(Buffer.from(svg)).resize(800).png().toBuffer({resolveWithObject:true});
      return {src:"data:image/png;base64,"+data.toString("base64"),larghezza:info.width,altezza:info.height};
    }
  }));
}
const { createFullSerramentiTemplate } = await import("../src/lib/moduli-vendita/fullSerramentiModules");
const { findSerramentiTemplateModule } = await import("../src/lib/moduli-vendita/serramentiTemplateModules");
const { buildMockPdfData } = await import("../src/lib/serramenti/mockPdfData");
const { SerramentoPDF } = await import("../src/components/serramenti/SerramentoPDF");
const output = path.resolve(process.argv[2] || "../full-module-qa");
const moduleId = findSerramentiTemplateModule(process.argv[3] || "persiane")?.id;
if (!moduleId) throw new Error(`Modulo sconosciuto: ${process.argv[3]}`);
function extractPdf(name: string): string {
  const r = Bun.spawnSync(["pdftotext", "-layout", path.join(output, name), "-"]);
  assert.equal(r.exitCode, 0, "Estrazione PDF fallita");
  const text = new TextDecoder().decode(r.stdout);
  assert.doesNotMatch(text, /NaN|Infinity|undefined/);
  const plain = Bun.spawnSync(["pdftotext", path.join(output, name), "-"]);
  assert.equal(plain.exitCode, 0);
  const pages = new TextDecoder().decode(plain.stdout).split("\f").map(p => p.replace(/\s+/g, " ").trim()).filter(Boolean);
  // Native short illustrated chapters must keep all their copy together.
  // This catches the almost-empty continuation sheets missed by bounds checks.
  for (const key of ["comeFunziona", "protezione", "controlli", "documenti", "diario"] as const) {
    const pageId = key === "comeFunziona" ? "come_funziona" : key;
    if (template.pdf_pages_order?.some(page => page.id === pageId && !page.visible)) continue;
    const block = testiPerPdf(leggiBlocco(key, "serramenti", template.pdf_blocchi));
    const normalize = (s: string) => s.replace(/\*/g, "").replace(/\s+/g, " ").trim();
    const title = normalize(block.titolo);
    const sectionPage = pages.find(page => page.includes(title));
    assert.ok(sectionPage, `${name}: intestazione ${key} assente`);
    for (const value of [block.intro, ...block.voci.flatMap(v => [v.titolo, v.testo])].filter(Boolean)) {
      assert.ok(sectionPage.includes(normalize(value)), `${name}: ${key} testo perso o isolato: ${value}`);
    }
  }
  return text;
}
await mkdir(output, { recursive: true });
const template = createFullSerramentiTemplate({ company_id: "qa-company", ragione_sociale: "Impresa esempio", email: "info@example.invalid" }, moduleId);
const payload = await buildMockPdfData({ template, moduleId, companyName: "Impresa esempio" });
if(process.argv.includes("--disegni")){
  const {disegniDelPreventivo}=await import("../src/lib/serramenti/disegniPerPdf");
  const [prima]=payload.detail.serramenti;
  prima.family_id ||= "demo-due-ante";
  payload.disegni=await disegniDelPreventivo(payload.detail.serramenti,{[prima.family_id!]:"finestra_2_ante"},{});
  assert.equal(Object.keys(payload.disegni).length,1);
  assert.ok(Object.values(payload.disegni).every(d=>d.viste.length===2));
}
await writeFile(path.join(output, `serramenti-${moduleId}.pdf`), await renderToBuffer(<SerramentoPDF {...payload} />));
assert.match(extractPdf(`serramenti-${moduleId}.pdf`), /ESCLUSIONI E OPERE DA CONFERMARE/);
if (process.argv.includes("--studio")) {
  const {SR_PERCORSO_DEFAULT} = await import("../src/types/serramenti");
  for (const semplice of [false,true]) {
    const azienda = {
      ...template, id:"demo-azienda-2", pdf_blocchi:{studio_immagini:semplice?"essenziale":"editoriale"},
      percorso_cliente:{...SR_PERCORSO_DEFAULT, immagini_illustrative:!semplice}
    };
    const studio = await buildMockPdfData({ template:azienda, moduleId, companyName:"Demo Azienda 2" });
    studio.detail=structuredClone(payload.detail);
    studio.disegni=payload.disegni;
    studio.detail.progetto.pagamento_milestones=[{label:"Ordine",percentuale:30},{label:"Consegna",percentuale:50},{label:"Saldo",percentuale:20}];
    const nome=semplice?"generale-essenziale.pdf":"generale-fotografico.pdf";
    await writeFile(path.join(output,nome),await renderToBuffer(<SerramentoPDF {...studio}/>));
    const r=Bun.spawnSync(["pdftotext","-layout",path.join(output,nome),"-"]);
    const testo=new TextDecoder().decode(r.stdout);
    assert.ok(testo.includes("Dal sopralluogo al collaudo") && testo.includes("Collaudo finale e documenti"));
    assert.equal(testo.includes("Fotografie illustrative generate"),!semplice);
    assert.match(testo,/Da dentro/);
    assert.match(testo,/Da fuori/);
    assert.match(testo,/Saldo/);
  }
}
console.log(moduleId, "PDF prodotto dal motore originale, senza rete", output);
for (const [name, price, discount] of [["sconto-100", null, 100], ["prezzo-manuale", 1000, 10]] as const) {
  const data = structuredClone(payload);
  Object.assign(data.detail.progetto, { prezzo_manuale: price, sconto_percentuale: discount });
  await writeFile(path.join(output, `${moduleId}-${name}.pdf`), await renderToBuffer(<SerramentoPDF {...data} />));
  const text = extractPdf(`${moduleId}-${name}.pdf`).replace(/\s+/g, " ");
  assert.ok(text.includes(price === null ? "€ 0,00 IVA inclusa" : "€ 1.098,00 IVA inclusa"), `${name}: totale errato`);
}
if (process.argv.includes("--posa")) {
  for (const misto of [true, false]) {
    const data = structuredClone(payload);
    const primo = data.detail.serramenti[0];
    data.detail.serramenti = [{ ...primo, ambiente: "Soggiorno", colore_esterno: "Rovere chiaro", quantita: 2, posa_esclusa: true }, { ...primo, id: "secondo", position: 1, ambiente: "Cucina", quantita: 1, posa_esclusa: !misto }];
    const name = misto ? "posa-parziale.pdf" : "solo-fornitura.pdf";
    await writeFile(path.join(output, name), await renderToBuffer(<SerramentoPDF {...data} />));
    const text = extractPdf(name).replace(/\s+/g," ");
    assert.ok(text.includes(misto ? "Posa esclusa per 2 pezzi su 3" : "Posa esclusa per tutta la fornitura"));
    for(const testo of ["Soggiorno","Cucina","Colore esterno: Rovere chiaro"]) assert.ok(text.includes(testo),testo);
    if (!misto) assert.ok(!text.includes("Posa e sigillature previste"));
  }
}
const stress = structuredClone(payload);
stress.detail.serramenti = Array.from({ length: 25 }, (_, i) => ({ ...stress.detail.serramenti[0], id: `stress-${i}`, position: i, ambiente: `Vano ${i + 1}`, note: process.argv.includes("--esempio") ? null : "Dimensioni e finiture da confermare in fase di rilievo. ".repeat(8) }));
await writeFile(path.join(output, `${moduleId}-molti-prodotti.pdf`), await renderToBuffer(<SerramentoPDF {...stress} />));
const stressText = extractPdf(`${moduleId}-molti-prodotti.pdf`);
assert.doesNotMatch(stressText, /La fornitura, ambiente per ambiente|Cosa installeremo|Raggruppamento per ambiente/i);
assert.match(stressText, /Composizione dell.offerta/i);
const vani = Array.from(stressText.matchAll(/\bVano\s+(\d+)\b/g), m => Number(m[1]));
assert.deepEqual(vani, Array.from({length:25}, (_,i)=>i+1), "Ogni vano deve comparire una volta nella composizione");

if (process.argv.includes("--long-copy")) {
  const long = structuredClone(payload);
  long.detail.progetto.incluso_investimento = Array.from({ length: 12 }, (_, i) => `Lavorazione ${i + 1} compresa — dettagli e quantità da confermare nell'offerta.`);
  long.template!.pdf_blocchi = { ...long.template!.pdf_blocchi, modulo_esclusioni: "ESCLUSIONE DI PROVA PERSONALIZZATA: opere accessorie da concordare separatamente." };
  await writeFile(path.join(output, `${moduleId}-inclusioni-lunghe.pdf`), await renderToBuffer(<SerramentoPDF {...long} />));
  const text = extractPdf(`${moduleId}-inclusioni-lunghe.pdf`);
  for (let i = 1; i <= 12; i++) assert.ok(text.includes(`Lavorazione ${i} compresa`), `Inclusione ${i} persa`);
  assert.ok(text.includes("ESCLUSIONE DI PROVA PERSONALIZZATA"));
}
console.log("PASS: base, esclusioni, prezzo manuale, sconto totale e tutti i 25 prodotti nel PDF.");

if (process.argv.includes("--cover-cases")) {
  const sharp = (await import("sharp")).default;
  const logo = `data:image/png;base64,${(await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="520" height="100"><rect x="0" y="0" width="90" height="90" rx="15" fill="#ffffff"/><text x="18" y="65" font-family="sans-serif" font-size="54" fill="#173b43">E</text><text x="115" y="57" font-family="sans-serif" font-size="30" fill="#ffffff">IMPRESA ESEMPIO</text></svg>')).png().toBuffer()).toString("base64")}`;
  const logoDiProva = async (larghezza:number,altezza:number) => {
    const bytes=await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${larghezza}" height="${altezza}" viewBox="0 0 120 120"><path d="M10 60 L60 8 L110 60 V110 H10Z" fill="#326361" stroke="white" stroke-width="4"/><path d="M33 53H88M33 75H70M33 97H88" stroke="white" stroke-width="8"/></svg>`)).png().toBuffer();
    return "data:image/png;base64,"+bytes.toString("base64");
  };
  const cases: Array<[string, Record<string, unknown>]> = [
    ["logo-quadrato", { pdf_cover_logo_url:await logoDiProva(250,250) }],
    ["logo-verticale", { pdf_cover_logo_url:await logoDiProva(160,440) }],
    ["logo-editoriale", { pdf_cover_logo_url: logo }],
    ["logo-grande", { pdf_cover_logo_url: logo, pdf_cover_logo_size: 160, pdf_cover_logo_position: "top_center", pdf_cover_text_vertical: "top" }],
    ["senza-foto", { pdf_cover_image_url: null }],
    ["senza-logo-scheda", { pdf_cover_logo_position: "hidden", pdf_cover_show_client_card: false }],
    ["titoli-lunghi", { pdf_cover_logo_url: logo, pdf_cover_hero: "Finestre, persiane e zanzariere.\nUn progetto coordinato per ogni ambiente della tua casa.", pdf_cover_subhero: "Prodotti, finiture e posa: ogni scelta viene descritta nel preventivo e verificata insieme prima della conferma definitiva dell’ordine.", pdf_cover_title_size: 54 }],
    ["classico", { pdf_cover_logo_url: logo, pdf_blocchi: { ...payload.template!.pdf_blocchi, copertina_layout: "classico" } }],
  ];
  for (const [name, overrides] of cases) {
    const data = structuredClone(payload);
    Object.assign(data.template!, overrides);
    data.detail.progetto.created_at = "2026-01-15T12:00:00.000Z";
    const filename = `cover-${name}.pdf`;
    await writeFile(path.join(output, filename), await renderToBuffer(<SerramentoPDF {...data} />));
    extractPdf(filename);
    const cover = Bun.spawnSync(["pdftotext", "-f", "1", "-l", "1", path.join(output, filename), "-"]);
    const text = new TextDecoder().decode(cover.stdout);
    assert.ok(text.includes("15/01/2026"), "Cover must use the quote's date, not today");
    if (name !== "senza-logo-scheda") assert.ok(text.includes("Mario Rossi"), "Client missing on cover");
  }
  console.log("PASS: eight cover cases, original quote date, customer, legacy layout and all chapter texts.");
}
