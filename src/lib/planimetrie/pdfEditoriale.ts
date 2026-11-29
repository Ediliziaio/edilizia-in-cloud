import { rgb, type PDFDocument, type PDFFont, type PDFPage } from "pdf-lib";
import { campioneSuperficieFinitura, type MisuraSuperficieFinitura, type SuperficieFinituraProgetto } from "../../../shared/planimetrie/superficiFiniture";
import type { DatiCartiglio } from "./esporta";

/** Identità comune ai PDF nativi; le geometrie delle tavole conservano la propria scala. */
export const COLORI_PDF = {
  inchiostro: rgb(.098, .173, .227), blu: rgb(.094, .227, .325),
  verde: rgb(.078, .49, .51), grigio: rgb(.33, .39, .43),
  fondo: rgb(.953, .965, .969), bordo: rgb(.83, .87, .88), bianco: rgb(1, 1, 1),
};
export const pulisciTestoPdf = (s: string) => s.replace(/[\r\n\t]+/g, " ").replace(/[–—−]/g, "-")
  .replace(/[ΩφρηΔΣ√≤≥]/g, c => ({ "Ω": "ohm", "φ": "phi", "ρ": "rho", "η": "eta", "Δ": "delta", "Σ": "somma", "√": "sqrt", "≤": "<=", "≥": ">=" })[c]!)
  .replace(/[^ -ÿ€’‘“”]/g, "");

export function righeTestoPdf(s: string, font: PDFFont, size: number, max: number): string[] {
  const righe: string[] = []; let riga = "";
  for (const parola of pulisciTestoPdf(s).split(/\s+/)) {
    const intera = `${riga} ${parola}`.trim();
    if (font.widthOfTextAtSize(intera, size) <= max) { riga = intera; continue; }
    if (riga) righe.push(riga); riga = "";
    for (const carattere of parola) {
      if (riga && font.widthOfTextAtSize(riga + carattere, size) > max) { righe.push(riga); riga = ""; }
      riga += carattere;
    }
  }
  if (riga) righe.push(riga);
  return righe;
}

export function testoSuRighe(p: PDFPage, s: string, x: number, top: number, max: number, font: PDFFont, size = 11, color = COLORI_PDF.grigio) {
  let y = top;
  for (const riga of righeTestoPdf(s, font, size, max)) { p.drawText(riga, { x, y, font, size, color }); y -= size * 1.45; }
  return y;
}

export function testataEditoriale(p: PDFPage, font: PDFFont, bold: PDFFont, titolo: string, sotto = "", sezione = "PROGETTO") {
  const w = p.getWidth(), h = p.getHeight(), m = 40;
  p.drawRectangle({ x: 0, y: h - 7, width: w, height: 7, color: COLORI_PDF.blu });
  p.drawText(sezione, { x: m, y: h - 35, font: bold, size: 8, color: COLORI_PDF.verde });
  let y = testoSuRighe(p, titolo, m, h - 66, w - 2 * m, bold, 22, COLORI_PDF.inchiostro);
  if (sotto) y = testoSuRighe(p, sotto, m, y - 1, w - 2 * m, font, 10);
  p.drawLine({ start: { x: m, y: y - 8 }, end: { x: w - m, y: y - 8 }, color: COLORI_PDF.bordo, thickness: .6 });
  return y - 28;
}

async function comprimiFotografia(bytes: Uint8Array) {
  if (bytes.byteLength < 85000 || typeof createImageBitmap !== "function" || typeof document === "undefined") return bytes;
  try {
    const img = await createImageBitmap(new Blob([new Uint8Array(bytes).buffer]));
    const canvas = document.createElement("canvas");
    try {
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      canvas.width = Math.round(img.width * k); canvas.height = Math.round(img.height * k);
      const ctx = canvas.getContext("2d"); if (!ctx) return bytes;
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(ok => canvas.toBlob(ok, "image/jpeg", .9));
      return blob && blob.size < bytes.byteLength ? new Uint8Array(await blob.arrayBuffer()) : bytes;
    } finally { img.close(); canvas.width = canvas.height = 1; }
  } catch { return bytes; }
}

export async function immagineEditoriale(doc: PDFDocument, p: PDFPage, bytes: Uint8Array, x: number, top: number, w: number, h: number, fotografia = false) {
  if (fotografia) bytes = await comprimiFotografia(bytes);
  const img = bytes[0] === 0x89 ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  const k = Math.min(w / img.width, h / img.height);
  p.drawImage(img, { x: x + (w - img.width * k) / 2, y: top - h + (h - img.height * k) / 2, width: img.width * k, height: img.height * k });
}

export async function copertinaEditoriale(doc: PDFDocument, p: PDFPage, font: PDFFont, bold: PDFFont,
  d: { titolo: string; sottotitolo: string; tipo: string; cartiglio: DatiCartiglio; dati: string[]; immagine?: Uint8Array | null; didascalia: string }) {
  const w = p.getWidth(), h = p.getHeight(), m = 40, colonna = 225, xFoto = 295, wFoto = w - xFoto - m;
  p.drawRectangle({ x: 0, y: h - 9, width: w, height: 9, color: COLORI_PDF.blu });
  p.drawText(d.tipo.toLocaleUpperCase("it-IT"), { x: m, y: h - 42, font: bold, size: 9, color: COLORI_PDF.verde });
  let attiva = p, larghezzaTesto = colonna, y = h - 89;
  const spazio = (altezza: number) => {
    if (y - altezza < 56) {
      attiva = doc.addPage([w, h]);
      y = testataEditoriale(attiva, font, bold, "Dati del progetto", d.tipo, "ANAGRAFICA");
      larghezzaTesto = w - 2 * m;
    }
  };
  const scrivi = (s: string, f: PDFFont, size: number, color = COLORI_PDF.grigio) => {
    // Le singole righe continuano su una pagina dedicata se i dati aziendali sono molto lunghi.
    for (const riga of righeTestoPdf(s, f, size, larghezzaTesto)) {
      spazio(size * 1.45);
      attiva.drawText(riga, { x: m, y, font: f, size, color }); y -= size * 1.45;
    }
  };
  scrivi(d.titolo, bold, 28, COLORI_PDF.inchiostro); y -= 6;
  scrivi(d.sottotitolo, font, 11); y -= 20;
  if (d.cartiglio.azienda.logo) {
    spazio(47);
    await immagineEditoriale(doc, attiva, d.cartiglio.azienda.logo.dati, m, y, 130, 34); y -= 47;
  }
  scrivi(d.cartiglio.azienda.nome, bold, 12, COLORI_PDF.blu);
  for (const s of [d.cartiglio.cliente && `Committente: ${d.cartiglio.cliente}`, d.cartiglio.indirizzoCantiere,
    [d.cartiglio.azienda.indirizzo, d.cartiglio.azienda.telefono, d.cartiglio.azienda.email].filter(Boolean).join(" | ")].filter((s): s is string => !!s)) {
    y -= 4; scrivi(s, font, 10);
  }
  y -= 18;
  for (const s of d.dati) {
    spazio(48);
    attiva.drawLine({ start: { x: m, y: y + 10 }, end: { x: m + larghezzaTesto, y: y + 10 }, color: COLORI_PDF.bordo, thickness: .5 });
    y -= 6; scrivi(s, font, 11); y -= 13;
  }
  const topFoto = h - 48, hFoto = h - 132;
  p.drawRectangle({ x: xFoto, y: topFoto - hFoto, width: wFoto, height: hFoto, color: COLORI_PDF.fondo });
  if (d.immagine) await immagineEditoriale(doc, p, d.immagine, xFoto + 8, topFoto - 8, wFoto - 16, hFoto - 16, true);
  else testoSuRighe(p, "Il progetto in pianta nelle pagine seguenti", xFoto + 25, h / 2, wFoto - 50, font, 14);
  testoSuRighe(p, d.didascalia, xFoto, topFoto - hFoto - 17, wFoto, font, 9);
}

export function footerEditoriale(p: PDFPage, font: PDFFont, bold: PDFFont, d: { titolo: string; versione: number; bozza: boolean; numero: string }) {
  const w = p.getWidth(), m = 40;
  p.drawLine({ start: { x: m, y: 31 }, end: { x: w - m, y: 31 }, color: COLORI_PDF.bordo, thickness: .5 });
  const sinistra = `${d.titolo} / v${d.versione}`;
  const max = w / 2 - m - 58;
  let testo = pulisciTestoPdf(sinistra);
  while (font.widthOfTextAtSize(testo, 8) > max && testo.length) testo = testo.slice(0, -1);
  p.drawText(testo, { x: m, y: 16, font, size: 8, color: COLORI_PDF.grigio });
  if (d.bozza) {
    const s = "BOZZA PRELIMINARE", larghezza = bold.widthOfTextAtSize(s, 8) + 16;
    p.drawRectangle({ x: w / 2 - larghezza / 2, y: 9, width: larghezza, height: 16, color: rgb(1, .94, .81) });
    p.drawText(s, { x: w / 2 - larghezza / 2 + 8, y: 14, size: 8, font: bold, color: rgb(.45, .29, .08) });
  }
  p.drawText(d.numero, { x: w - m - font.widthOfTextAtSize(d.numero, 8), y: 16, font: bold, size: 8, color: COLORI_PDF.blu });
}

/** Una scheda completa per finitura, con schema esplicito non in scala e quantità originarie. */
export function schedaFinituraEditoriale(doc: PDFDocument, font: PDFFont, bold: PDFFont, s: SuperficieFinituraProgetto, m: MisuraSuperficieFinitura, piano: string, nomiSupporti: Readonly<Record<string, string>> = {}) {
  let p = doc.addPage([841.89, 595.28]);
  let y = testataEditoriale(p, font, bold, s.nome, `${piano} / ${s.tipo} / dati ${s.origine === "stimata" ? "stimati, da verificare" : s.origine === "rilevata" ? "rilevati" : "da documento"}`, "FINITURE E MATERIALI");
  const campione = campioneSuperficieFinitura(s), hex = s.colore ?? campione?.colore;
  const colore = hex && /^#[0-9a-f]{6}$/i.test(hex) ? rgb(...[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]) : COLORI_PDF.fondo;
  p.drawRectangle({ x: 40, y: y - 96, width: 174, height: 96, color: colore, borderColor: COLORI_PDF.bordo, borderWidth: .6 });
  // La trama è uno schema del formato, mai una fotografia commerciale del prodotto.
  if (s.formatoCm) {
    const rapporto = s.formatoCm[0] / s.formatoCm[1], cellH = 24, cellW = Math.min(80, Math.max(8, cellH * rapporto));
    for (let x = 40 + cellW; x < 214; x += cellW) p.drawLine({ start: { x, y }, end: { x, y: y - 96 }, color: COLORI_PDF.bianco, thickness: 1 });
    for (let dy = 24; dy < 96; dy += 24) p.drawLine({ start: { x: 40, y: y - dy }, end: { x: 214, y: y - dy }, color: COLORI_PDF.bianco, thickness: 1 });
  }
  testoSuRighe(p, "Schema cromatico e di formato; non in scala", 40, y - 110, 174, font, 8);
  let ky = y;
  for (const [label, valore] of [["SUPERFICIE NETTA", `${m.superficieNettaMq.toLocaleString("it-IT", { maximumFractionDigits: 2 })} m²`], ["SUPERFICIE LORDA", `${m.superficieLordaMq.toLocaleString("it-IT", { maximumFractionDigits: 2 })} m²`], ["PER ACQUISTO", `${m.superficieAcquistoMq.toLocaleString("it-IT", { maximumFractionDigits: 2 })} m²`]]) {
    p.drawText(label, { x: 238, y: ky - 8, font: bold, size: 8, color: COLORI_PDF.grigio });
    p.drawText(valore, { x: 238, y: ky - 31, font: bold, size: 20, color: COLORI_PDF.blu }); ky -= 52;
  }
  let destro = testoSuRighe(p, s.materiale ?? campione?.nome ?? "Materiale da definire", 440, y - 4, 360, bold, 13, COLORI_PDF.inchiostro);
  for (const r of [
    `Formato ${s.formatoCm?.join(" x ") ?? "da definire"} cm / fuga ${s.fugaMm === undefined ? "da definire" : s.fugaMm + " mm"}`,
    `Posa ${s.posaGradi ?? 0} gradi / sfrido ${s.sfridoPercento === undefined ? "da definire" : s.sfridoPercento + "%"}`,
    `Colore ${s.colore ?? "da campione"} / fuga ${s.coloreFuga ?? "da definire"}`,
    s.tipo === "parete" ? `Parete ${nomiSupporti[s.muroId] ?? s.muroId}, faccia ${s.faccia}; tratto ${s.daCm} - ${s.aCm} cm; quote ${s.quotaInferioreCm} - ${s.quotaSuperioreCm} cm` : `Quota ${s.quotaCm} cm / fori ${(s.fori ?? []).length} / supporto ${nomiSupporti[s.localeId ?? s.areaId ?? ""] ?? s.localeId ?? s.areaId ?? "zona libera"}`,
  ]) destro = testoSuRighe(p, r, 440, destro - 8, 360, font, 10);
  y = Math.min(y - 172, destro - 22);
  const spazio = (altezza: number) => {
    if (y - altezza < 57) { p = doc.addPage([841.89, 595.28]); y = testataEditoriale(p, font, bold, s.nome, `${piano} / continua`, "FINITURE E MATERIALI"); }
  };
  const scrivi = (r: string, forte = false) => {
    const righe = righeTestoPdf(r, forte ? bold : font, 10.5, 730);
    for (const riga of righe) { spazio(17); p.drawText(riga, { x: 55, y, font: forte ? bold : font, size: 10.5, color: forte ? COLORI_PDF.inchiostro : COLORI_PDF.grigio }); y -= 16; }
  };
  scrivi("STRATIGRAFIA / dal supporto alla superficie a vista", true); y -= 7;
  if (!s.strati.length) scrivi("Stratigrafia da definire.");
  for (const [i, strato] of s.strati.entries()) {
    const righe = righeTestoPdf(`${i + 1}. ${strato.nome} / ${strato.materiale ?? "materiale da definire"}`, font, 10.5, 570);
    let primaRiga = true;
    while (righe.length) {
      spazio(59);
      const capienza = Math.max(1, Math.floor((y - 82) / 16));
      const blocco = righe.splice(0, capienza), h = Math.max(29, blocco.length * 16 + 12);
      p.drawRectangle({ x: 40, y: y - h + 10, width: 762, height: h, color: i % 2 ? COLORI_PDF.bianco : COLORI_PDF.fondo });
      p.drawRectangle({ x: 40, y: y - h + 10, width: Math.min(28, 5 + i * 3), height: h, color: i % 2 ? COLORI_PDF.verde : COLORI_PDF.blu });
      const top = y;
      for (const riga of blocco) { p.drawText(riga, { x: 76, y, font, size: 10.5, color: COLORI_PDF.grigio }); y -= 16; }
      if (primaRiga) p.drawText(strato.spessoreCm === undefined ? "Da rilevare" : `${strato.spessoreCm} cm`, { x: 694, y: top, font: bold, size: 10, color: COLORI_PDF.blu });
      y = top - h - 3; primaRiga = false;
    }
    const misura = m.strati.find(q => q.id === strato.id);
    scrivi(`Volume ${misura?.volumeMc === undefined ? "da completare" : misura.volumeMc.toLocaleString("it-IT", { maximumFractionDigits: 4 }) + " m³"} / origine ${strato.origine}`); y -= 6;
  }
  for (const fase of s.ciclo ?? []) scrivi(`Ciclo: ${fase.nome}; consumo ${fase.consumoPerMq ?? "da definire"} ${fase.unita ?? "unità da definire"}/m²; mani ${fase.mani ?? "da definire"}`);
  for (const avviso of m.avvisi) scrivi(`Da verificare: ${avviso}`);
  if (s.fonteProdotto) scrivi(`Fonte prodotto: ${[s.fonteProdotto.marca, s.fonteProdotto.codice, s.fonteProdotto.url, s.fonteProdotto.descrizione].filter(Boolean).join(" / ")}`);
  if (s.note) scrivi(s.note);
  return p;
}
