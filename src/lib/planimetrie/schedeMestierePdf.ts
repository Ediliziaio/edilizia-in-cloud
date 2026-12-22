/**
 * Fascicolo «schede tecniche» in PDF, A4 orizzontale: copertina (con render e viste 3D se ci sono),
 * pianta quotata, prospetti delle pareti, poi una tavola per mestiere e per zona con il solo
 * contenuto di quel mestiere a colori e l'elenco numerato a lato; in coda i PDF allegati
 * (schede prodotto del fornitore).
 *
 * Stesso motore delle altre tavole delle planimetrie (pdf-lib, font standard, `DatiCartiglio`,
 * colori di `STILE_TAVOLE`). I disegni sono in scala vera: la scala scelta è scritta sul foglio.
 */
import type { PDFDocument, PDFFont, PDFPage } from "pdf-lib";
import type { Locale, StatoPianta } from "../../../shared/planimetrie/modello.ts";
import type { DatiCartiglio } from "./esporta/tipi";
import { STILE_TAVOLE } from "./esporta/stileTavole";
import { pulisciTestoPdf, righeTestoPdf } from "./pdfEditoriale";
import { disegnoPiantaLocale, disegnoProspetto, siglaPunto, type DisegnoInterno } from "./disegnoProspettoInterno";
import { NOMI_PUNTO, type OpzioniProspettoInterno, type TipoPunto } from "./prospettoInterno";
import { cm, COLORI_MESTIERE, MESTIERI, NOMI_MESTIERE, schedeMestiere, tavoleMestiere, vociDellaTavola, type Mestiere, type SchedeLocale, type VoceMestiere } from "./schedeMestiere";

export interface DatiSchedeMestiere {
  locale: Locale;
  /** Lo stato completo (di progetto o di fatto) che contiene il locale. */
  stato: StatoPianta;
  cartiglio: DatiCartiglio;
  /** Titolo del fascicolo; predefinito «Schede tecniche - <nome del locale>». */
  titolo?: string;
  /** Render e viste 3D per la copertina (PNG o JPEG). */
  immagini?: Array<{ dati: Uint8Array; didascalia?: string }>;
  /** Note libere, una per mestiere: finiscono nel riquadro «Note» delle sue tavole. */
  note?: Partial<Record<Mestiere, string>>;
  /** Mestieri da stampare (predefinito: tutti). */
  mestieri?: readonly Mestiere[];
  /** Mestieri sulla stessa tavola, ognuno col suo colore: es. [["idraulico", "elettricista"]]. */
  accorpa?: readonly Mestiere[][];
  /** Prospetti generali: solo le pareti attrezzate (predefinito) o tutte. */
  pareti?: "attrezzate" | "tutte";
  /** PDF da accodare così come sono (schede prodotto). */
  allegati?: Array<{ nome: string; dati: Uint8Array }>;
  opzioni?: OpzioniProspettoInterno;
}

export interface EsitoSchedeMestiere {
  dati: Uint8Array;
  pagine: number;
  /** Titolo di ogni pagina, nell'ordine. */
  tavole: string[];
  avvisi: string[];
}

const PT = 72 / 25.4, W = 297, H = 210, MARGINE = 10, COLONNA = 80, TESTATA = 13, PIEDE = 13;
const SCALE = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200];
type Lib = typeof import("pdf-lib");
interface Ctx { lib: Lib; doc: PDFDocument; font: PDFFont; forte: PDFFont; col: (c: string) => ReturnType<Lib["rgb"]> }

/** Disegna i segni dentro un riquadro (mm dal bordo in alto a sinistra), nella scala «tonda» più grande che ci sta. */
function disegna(ctx: Ctx, p: PDFPage, d: DisegnoInterno, area: { x: number; y: number; w: number; h: number }): number {
  const du = d.maxU - d.minU, dz = d.maxZ - d.minZ;
  const scala = SCALE.find(s => du * 10 / s <= area.w && dz * 10 / s <= area.h) ?? Math.ceil(Math.max(du * 10 / area.w, dz * 10 / area.h) / 50) * 50;
  const k = 10 / scala; // mm per cm
  const x0 = area.x + (area.w - du * k) / 2, y0 = area.y + (area.h - dz * k) / 2;
  const X = (u: number) => (x0 + (u - d.minU) * k) * PT, Y = (z: number) => (H - (y0 + (d.maxZ - z) * k)) * PT;
  const { lib, col } = ctx;
  for (const s of d.segni) {
    if (s.t === "testo") {
      const testo = pulisciTestoPdf(s.testo), f = s.grassetto ? ctx.forte : ctx.font, size = Math.max(3.2, s.h * k * PT);
      const w = f.widthOfTextAtSize(testo, size), a = (s.ruota ?? 0) * Math.PI / 180, lungo = s.ancora === "inizio" ? 0 : s.ancora === "fine" ? w : w / 2;
      p.drawText(testo, {
        x: X(s.u) - Math.cos(a) * lungo + Math.sin(a) * size * 0.35, y: Y(s.z) - Math.sin(a) * lungo - Math.cos(a) * size * 0.35,
        size, font: f, color: col(s.colore), ...(s.ruota ? { rotate: lib.degrees(s.ruota) } : {}),
      });
      continue;
    }
    const t = s.t === "linea" ? s.tratto : s.bordo;
    const bordo = t ? { borderColor: col(t.colore), borderWidth: t.spessore * PT, ...(t.tratteggio ? { borderDashArray: [1.4 * PT, 1 * PT] } : {}) } : {};
    const pieno = s.t !== "linea" && s.riempi ? { color: col(s.riempi), ...("opacita" in s && s.opacita !== undefined ? { opacity: s.opacita } : {}) } : {};
    if (s.t === "linea") p.drawLine({ start: { x: X(s.a[0]), y: Y(s.a[1]) }, end: { x: X(s.b[0]), y: Y(s.b[1]) }, thickness: s.tratto.spessore * PT, color: col(s.tratto.colore), ...(s.tratto.tratteggio ? { dashArray: [1.4 * PT, 1 * PT] } : {}) });
    else if (s.t === "rett") p.drawRectangle({ x: X(s.u1), y: Y(s.z1), width: (s.u2 - s.u1) * k * PT, height: (s.z2 - s.z1) * k * PT, ...pieno, ...bordo });
    else if (s.t === "cerchio") p.drawCircle({ x: X(s.u), y: Y(s.z), size: s.r * k * PT, ...pieno, ...bordo });
    else p.drawSvgPath(s.punti.map((q, i) => `${i ? "L" : "M"} ${X(q[0]).toFixed(2)} ${(-Y(q[1])).toFixed(2)}`).join(" ") + " Z", { x: 0, y: 0, ...pieno, ...bordo });
  }
  return scala;
}

const mq2 = (v: number) => v.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const data = (d: DatiCartiglio["data"]) => (d instanceof Date ? d : d ? new Date(d) : new Date()).toLocaleDateString("it-IT");

/** Cornice, testata col titolo (i mestieri nel loro colore) e cartiglio in basso. */
async function cornice(ctx: Ctx, p: PDFPage, c: DatiCartiglio, titolo: string, mestieri: readonly Mestiere[], sotto: string) {
  const { col, font, forte } = ctx;
  p.drawRectangle({ x: 6 * PT, y: 6 * PT, width: (W - 12) * PT, height: (H - 12) * PT, borderColor: col(STILE_TAVOLE.filetto), borderWidth: 0.6 });
  p.drawRectangle({ x: MARGINE * PT, y: (H - MARGINE - TESTATA + 2) * PT, width: (W - 2 * MARGINE) * PT, height: (TESTATA - 2) * PT, color: col(STILE_TAVOLE.sfondo) });
  p.drawRectangle({ x: MARGINE * PT, y: (H - MARGINE - TESTATA + 2) * PT, width: 1.4 * PT, height: (TESTATA - 2) * PT, color: col(mestieri.length === 1 ? COLORI_MESTIERE[mestieri[0]] : STILE_TAVOLE.teal) });
  let x = (MARGINE + 4) * PT;
  const y = (H - MARGINE - 6.3) * PT, parti: Array<[string, string]> = [[pulisciTestoPdf(titolo).toUpperCase(), STILE_TAVOLE.navy]];
  mestieri.forEach((m, i) => parti.push([i ? " + " : "  ·  ", STILE_TAVOLE.secondario], [NOMI_MESTIERE[m].toUpperCase(), COLORI_MESTIERE[m]]));
  for (const [testo, colore] of parti) { p.drawText(testo, { x, y, size: 12, font: forte, color: col(colore) }); x += forte.widthOfTextAtSize(testo, 12); }
  p.drawText(pulisciTestoPdf(sotto), { x: (MARGINE + 4) * PT, y: (H - MARGINE - 10) * PT, size: 7, font, color: col(STILE_TAVOLE.secondario) });
  // Cartiglio.
  const yc = MARGINE + PIEDE - 2;
  p.drawLine({ start: { x: MARGINE * PT, y: yc * PT }, end: { x: (W - MARGINE) * PT, y: yc * PT }, thickness: 0.5, color: col(STILE_TAVOLE.filetto) });
  let xa = MARGINE;
  if (c.azienda.logo) {
    try {
      const img = c.azienda.logo.tipo === "png" ? await ctx.doc.embedPng(c.azienda.logo.dati) : await ctx.doc.embedJpg(c.azienda.logo.dati);
      const kk = Math.min(28 / img.width, 8.5 / img.height);
      p.drawImage(img, { x: xa * PT, y: (MARGINE + 0.8) * PT, width: img.width * kk * PT, height: img.height * kk * PT });
      xa += img.width * kk + 3;
    } catch { /* un logo illeggibile non ferma la stampa */ }
  }
  const riga = (testo: string, xmm: number, ymm: number, f = font, size = 7, colore: string = STILE_TAVOLE.secondario, max = 90) => {
    let t = pulisciTestoPdf(testo);
    while (t.length > 3 && f.widthOfTextAtSize(t, size) > max * PT) t = t.slice(0, -2);
    p.drawText(t, { x: xmm * PT, y: ymm * PT, size, font: f, color: col(colore) });
  };
  riga(c.azienda.nome, xa, MARGINE + 6.2, forte, 8.5, STILE_TAVOLE.navy, 85);
  riga([c.azienda.indirizzo, c.azienda.telefono, c.azienda.email].filter(Boolean).join("  |  "), xa, MARGINE + 2.4, font, 6.5, STILE_TAVOLE.secondario, 95);
  riga([c.cliente && `Committente: ${c.cliente}`, c.indirizzoCantiere].filter(Boolean).join("  -  "), 128, MARGINE + 6.2, font, 7.5, STILE_TAVOLE.testo, 95);
  riga([c.oggetto, c.versione && `v. ${c.versione}`, c.redattore && `Redatto da ${c.redattore}`].filter(Boolean).join("  -  ") || "Schede tecniche", 128, MARGINE + 2.4, font, 6.5, STILE_TAVOLE.secondario, 95);
  riga(data(c.data), W - MARGINE - 50, MARGINE + 6.2, font, 7.5, STILE_TAVOLE.testo, 24);
  riga("Quote in cm", W - MARGINE - 50, MARGINE + 2.4, font, 6.5);
}

/** Colonna a destra: gruppi di righe numerate, poi le note. Restituisce le voci che non ci sono state. */
function colonna(ctx: Ctx, p: PDFPage, gruppi: Array<{ titolo: string; colore: string; righe: Array<{ n?: number; testo: string }> }>, note: Array<{ titolo: string; colore: string; testo: string }>, legenda: string[]) {
  const { col, font, forte } = ctx, x = W - MARGINE - COLONNA + 3, larg = (COLONNA - 4) * PT, fondo = MARGINE + PIEDE + 1;
  let y = H - MARGINE - TESTATA - 5, tagliate = 0;
  p.drawLine({ start: { x: (x - 3) * PT, y: (H - MARGINE - TESTATA) * PT }, end: { x: (x - 3) * PT, y: fondo * PT }, thickness: 0.4, color: col(STILE_TAVOLE.filetto) });
  // Le note hanno il posto garantito in fondo: almeno 24 mm per mestiere, anche vuote (si scrive a penna).
  // Gli «a capo» scritti nella nota restano: un elenco non diventa una frase sola.
  const righeNota = (testo: string) => testo.split(/\r?\n/).flatMap(r => righeTestoPdf(r, font, 7.5, larg - 6));
  const altezzaNote = note.map(n => Math.max(24, 7 + righeNota(n.testo).length * 3.4));
  const limite = fondo + altezzaNote.reduce((a, b) => a + b + 2, 0) + legenda.length * 3.2 + 2;
  // Il corpo più grande che fa stare tutto l'elenco: in cantiere si legge da lontano.
  const pieni = gruppi.filter(g => g.righe.length);
  const ingombro = (corpo: number) => pieni.reduce((tot, g) => tot + 4.4 + 2 + g.righe.reduce((a, r) => a + righeTestoPdf(r.testo, font, corpo, larg - (r.n ? 5.5 * PT : 0)).length * corpo * 0.45 + 1.1, 0), 0);
  const corpo = [9.2, 8.4, 7.3].find(c => ingombro(c) <= y - limite) ?? 7.3, passo = corpo * 0.45;
  for (const g of pieni) {
    if (y - 8 < limite) { tagliate += g.righe.length; continue; }
    p.drawText(pulisciTestoPdf(g.titolo).toUpperCase(), { x: x * PT, y: y * PT, size: 7.5, font: forte, color: col(g.colore) });
    y -= 4.4;
    for (const r of g.righe) {
      const righe = righeTestoPdf(r.testo, font, corpo, larg - (r.n ? 5.5 * PT : 0));
      if (y - righe.length * passo < limite) { tagliate++; continue; }
      if (r.n) p.drawText(String(r.n), { x: x * PT, y: y * PT, size: corpo + 0.7, font: forte, color: col(g.colore) });
      for (const t of righe) { p.drawText(t, { x: (x + (r.n ? 5.5 : 0)) * PT, y: y * PT, size: corpo, font, color: col(STILE_TAVOLE.testo) }); y -= passo; }
      y -= 1.1;
    }
    y -= 2;
  }
  if (tagliate) p.drawText(`+ altre ${tagliate} voci: vedi elenco completo`, { x: x * PT, y: (limite + 0.5) * PT, size: 6.5, font, color: col(STILE_TAVOLE.secondario) });
  let yn = fondo + legenda.length * 3.2 + 2;
  legenda.forEach((l, i) => p.drawText(pulisciTestoPdf(l), { x: x * PT, y: (fondo + 1 + (legenda.length - 1 - i) * 3.2) * PT, size: 6.2, font, color: col(STILE_TAVOLE.secondario) }));
  for (let i = note.length - 1; i >= 0; i--) {
    const n = note[i], h = altezzaNote[i];
    p.drawRectangle({ x: x * PT, y: yn * PT, width: larg, height: h * PT, borderColor: col(n.colore), borderWidth: 0.6 });
    p.drawText(pulisciTestoPdf(n.titolo).toUpperCase(), { x: (x + 2) * PT, y: (yn + h - 4) * PT, size: 6.8, font: forte, color: col(n.colore) });
    let yt = yn + h - 8;
    for (const t of righeNota(n.testo)) { p.drawText(t, { x: (x + 2) * PT, y: yt * PT, size: 7.5, font, color: col(STILE_TAVOLE.testo) }); yt -= 3.4; }
    yn += h + 2;
  }
  return tagliate;
}

const AREA = { x: MARGINE + 2, y: MARGINE + TESTATA + 2, w: W - 2 * MARGINE - COLONNA - 6, h: H - 2 * MARGINE - TESTATA - PIEDE - 5 };
/** Sulle tavole di una parete: il prospetto a sinistra e, in alto a destra, la piantina con la parete evidenziata. */
const CHIAVE = 42, AREA_PARETE = { ...AREA, w: AREA.w - CHIAVE - 4 }, AREA_CHIAVE = { x: AREA.x + AREA.w - CHIAVE, y: AREA.y, w: CHIAVE, h: CHIAVE };

function legendaSigle(tipi: Iterable<TipoPunto>): string[] {
  const voci = [...new Set(tipi)].map(t => `${siglaPunto(t)} ${NOMI_PUNTO[t].toLowerCase()}`), righe: string[] = [];
  for (const v of voci) { const ultima = righe[righe.length - 1]; if (ultima && (ultima + "  ·  " + v).length < 62) righe[righe.length - 1] = ultima + "  ·  " + v; else righe.push(v); }
  return righe;
}

/** Genera il fascicolo. Non tocca la rete e non legge il DOM: gira nel browser e nelle prove. */
export async function esportaSchedeMestiere(d: DatiSchedeMestiere): Promise<EsitoSchedeMestiere> {
  const lib = await import("pdf-lib");
  const doc = await lib.PDFDocument.create();
  const ctx: Ctx = {
    lib, doc, font: await doc.embedFont(lib.StandardFonts.Helvetica), forte: await doc.embedFont(lib.StandardFonts.HelveticaBold),
    col: c => { const n = parseInt(c.replace("#", ""), 16); return lib.rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); },
  };
  const s: SchedeLocale = schedeMestiere(d.locale, d.stato, d.opzioni);
  const titolo = d.titolo ?? `Schede tecniche - ${d.locale.nome}`, avvisi: string[] = [], tavole: string[] = [];
  const voluti = d.mestieri ?? MESTIERI;
  const nuova = () => doc.addPage([W * PT, H * PT]);
  const stimate = "~ = misura stimata da verificare in cantiere.";
  const foglio = (p: PDFPage, n: number) => p.drawText(`Tav. ${n}`, { x: (W - MARGINE - 22) * PT, y: (MARGINE + 6.2) * PT, size: 9, font: ctx.forte, color: ctx.col(STILE_TAVOLE.navy) });

  // ── Copertina ──
  {
    const p = nuova();
    await cornice(ctx, p, d.cartiglio, titolo, [], [d.locale.nome, `${mq2(s.pavimentoMq)} m²`, `altezza ${cm(d.locale.altezza)} cm`].join("  -  "));
    const immagini: Array<{ img: Awaited<ReturnType<PDFDocument["embedPng"]>>; didascalia?: string }> = [];
    for (const im of d.immagini ?? []) {
      try { immagini.push({ img: im.dati[0] === 0x89 ? await doc.embedPng(im.dati) : await doc.embedJpg(im.dati), ...(im.didascalia ? { didascalia: im.didascalia } : {}) }); }
      catch { avvisi.push(`Immagine di copertina non leggibile${im.didascalia ? `: ${im.didascalia}` : ""}`); }
    }
    const area = { x: MARGINE + 2, y: MARGINE + TESTATA + 2, w: W - 2 * MARGINE - COLONNA - 6, h: H - 2 * MARGINE - TESTATA - PIEDE - 5 };
    if (immagini.length) {
      // La prima grande, le altre in fila sotto (come nei fascicoli fatti a mano).
      const celle = immagini.length === 1 ? [{ ...area }] : [{ x: area.x, y: area.y, w: area.w, h: area.h * 0.58 }, ...immagini.slice(1, 4).map((_, i, altre) => ({ x: area.x + i * area.w / altre.length, y: area.y + area.h * 0.6, w: area.w / altre.length - 2, h: area.h * 0.4 }))];
      celle.forEach((c, i) => {
        const { img } = immagini[i], kk = Math.min(c.w / img.width, c.h / img.height);
        p.drawImage(img, { x: (c.x + (c.w - img.width * kk) / 2) * PT, y: (H - c.y - (c.h + img.height * kk) / 2) * PT, width: img.width * kk * PT, height: img.height * kk * PT });
      });
    } else disegna(ctx, p, disegnoPiantaLocale(d.locale, d.stato, s.pareti), area);
    colonna(ctx, p, [
      { titolo: "Pareti", colore: STILE_TAVOLE.navy, righe: s.pareti.map(pr => ({ testo: `Parete ${pr.parete.lettera}: ${cm(pr.parete.lunghezza)} cm${s.zone.find(z => z.lettera === pr.parete.lettera) ? ` - ${s.zone.find(z => z.lettera === pr.parete.lettera)!.nome}` : ""}` })) },
      ...voluti.map(m => ({ titolo: NOMI_MESTIERE[m], colore: COLORI_MESTIERE[m], righe: s.riepiloghi[m].map(testo => ({ testo: testo.length > 150 ? testo.slice(0, testo.indexOf(":") > 0 ? testo.indexOf(":") : 150) : testo })) })),
    ], [], [stimate, "Le pareti sono nominate in senso orario a partire da quella della porta."]);
    tavole.push(titolo);
  }

  // ── Elenco per mestiere: tutto il lavoro in una pagina, da spuntare ──
  {
    const colonne = 3, largCol = (W - 2 * MARGINE - 6) / colonne, alto = H - MARGINE - TESTATA - 6, fondo = MARGINE + PIEDE + 3, corpo = 8.2, passo = 3.7;
    let p: PDFPage | null = null, colonnaN = 0, y = alto;
    const apri = async () => {
      p = nuova(); colonnaN = 0; y = alto;
      await cornice(ctx, p, d.cartiglio, `Elenco per mestiere - ${d.locale.nome}`, [], "Che cosa c'è da fare, mestiere per mestiere: le misure sono dallo spigolo della parete indicata e da pavimento finito");
      foglio(p, doc.getPageCount()); tavole.push("Elenco per mestiere");
    };
    const spazio = async (mm: number) => {
      if (!p) await apri();
      if (y - mm >= fondo) return;
      if (++colonnaN >= colonne) await apri(); else y = alto;
    };
    const scrivi = (testo: string, f: PDFFont, size: number, colore: string, rientro = 0) => p!.drawText(testo, { x: (MARGINE + 3 + colonnaN * largCol + rientro) * PT, y: y * PT, size, font: f, color: ctx.col(colore) });
    for (const m of voluti) {
      const righe = s.riepiloghi[m];
      if (!righe.length) continue;
      await spazio(16);
      scrivi(NOMI_MESTIERE[m].toUpperCase(), ctx.forte, 10, COLORI_MESTIERE[m]);
      p!.drawLine({ start: { x: (MARGINE + 3 + colonnaN * largCol) * PT, y: (y - 1.6) * PT }, end: { x: (MARGINE + colonnaN * largCol + largCol - 4) * PT, y: (y - 1.6) * PT }, thickness: 0.7, color: ctx.col(COLORI_MESTIERE[m]) });
      y -= 6.5;
      // Muratore, piastrellista e montatori: sotto il totale, ogni lavoro con la sua parete.
      const sulleParete = s.voci.filter(v => v.mestiere === m && v.parete), dettaglio = m === "idraulico" || m === "elettricista" ? []
        : [...sulleParete, ...s.voci.filter(v => v.mestiere === m && !v.parete && !sulleParete.some(x => x.rif.id === v.rif.id))];
      for (const riga of righe) {
        // «3 attacchi acqua fredda: lavabo (D) a 62…; wc (B) a…» → un titolo e una riga per attacco.
        const taglio = /^\d/.test(riga) ? riga.indexOf(": ") : -1, testa = taglio > 0 ? riga.slice(0, taglio) : riga, voci = taglio > 0 ? riga.slice(taglio + 2).split("; ") : [];
        await spazio(passo * (1 + Math.min(voci.length, 2)) + 2);
        for (const t of righeTestoPdf(testa, ctx.forte, corpo, (largCol - 8) * PT)) { scrivi(t, ctx.forte, corpo, STILE_TAVOLE.navy); y -= passo; }
        for (const v of voci) {
          const parti = righeTestoPdf(v, ctx.font, corpo, (largCol - 13) * PT);
          await spazio(parti.length * passo);
          p!.drawRectangle({ x: (MARGINE + 3.4 + colonnaN * largCol) * PT, y: (y - 0.3) * PT, width: 2.2 * PT, height: 2.2 * PT, borderColor: ctx.col(COLORI_MESTIERE[m]), borderWidth: 0.5 });
          for (const t of parti) { scrivi(t, ctx.font, corpo, STILE_TAVOLE.testo, 4.5); y -= passo; }
        }
        y -= 1.8;
      }
      for (const v of dettaglio) {
        const parti = righeTestoPdf(`${v.parete ? `Parete ${v.parete}: ` : ""}${v.testo}`, ctx.font, corpo, (largCol - 13) * PT);
        await spazio(parti.length * passo + 0.8);
        p!.drawRectangle({ x: (MARGINE + 3.4 + colonnaN * largCol) * PT, y: (y - 0.3) * PT, width: 2.2 * PT, height: 2.2 * PT, borderColor: ctx.col(COLORI_MESTIERE[m]), borderWidth: 0.5 });
        for (const t of parti) { scrivi(t, ctx.font, corpo, STILE_TAVOLE.testo, 4.5); y -= passo; }
        y -= 0.8;
      }
      y -= 4;
    }
    if (p) scrivi(pulisciTestoPdf(stimate), ctx.font, 6.2, STILE_TAVOLE.secondario);
  }

  // ── Pianta quotata ──
  {
    const p = nuova();
    await cornice(ctx, p, d.cartiglio, `Pianta - ${d.locale.nome}`, [], "Pianta quotata del locale con le lettere delle pareti");
    const scala = disegna(ctx, p, disegnoPiantaLocale(d.locale, d.stato, s.pareti), AREA);
    colonna(ctx, p, [
      { titolo: "Locale", colore: STILE_TAVOLE.navy, righe: [{ testo: `Superficie ${mq2(s.pavimentoMq)} m², altezza ${cm(d.locale.altezza)} cm` }, ...(s.rivestimentoNettoMq ? [{ testo: `Rivestimento ${mq2(s.rivestimentoNettoMq)} m² netti` }] : [])] },
      { titolo: "Pareti", colore: STILE_TAVOLE.navy, righe: s.pareti.map(pr => ({ testo: `Parete ${pr.parete.lettera}: ${cm(pr.parete.lunghezza)} x ${cm(pr.parete.altezza)}${pr.parete.obliqua ? ", obliqua" : ""}${pr.aperture.length ? ` - ${pr.aperture.map(a => `${a.tipo} ${cm(a.u2 - a.u1)}x${cm(a.z2 - a.z1)}${a.z1 > 0 ? ` (davanzale ${cm(a.z1)})` : ""}`).join(", ")}` : ""}` })) },
    ], [], [`Scala 1:${scala}`, stimate]);
    foglio(p, doc.getPageCount()); tavole.push(`Pianta - ${d.locale.nome}`);
  }

  // ── Prospetti generali ──
  // Un risvolto corto senza punti (il fianco della doccia) non merita una tavola.
  const attrezzate = s.pareti.filter(pr => pr.punti.length || (pr.elementi.some(e => !e.diProfilo) && pr.parete.lunghezza >= 30));
  for (const pr of d.pareti === "tutte" || !attrezzate.length ? s.pareti : attrezzate) {
    const p = nuova(), zona = s.zone.find(z => z.lettera === pr.parete.lettera)?.nome, nome = zona ?? `Parete ${pr.parete.lettera}`;
    await cornice(ctx, p, d.cartiglio, nome, [], `Prospetto della parete ${pr.parete.lettera} vista dall'interno - ${d.locale.nome}`);
    const scala = disegna(ctx, p, disegnoProspetto(pr), AREA_PARETE);
    disegna(ctx, p, disegnoPiantaLocale(d.locale, d.stato, s.pareti, { evidenzia: pr.parete.lettera, senzaQuote: true }), AREA_CHIAVE);
    colonna(ctx, p, [
      { titolo: "Elementi", colore: STILE_TAVOLE.navy, righe: s.voci.filter(v => v.mestiere === "montatori" && v.parete === pr.parete.lettera).map(v => ({ testo: v.testo })) },
      { titolo: "Aperture", colore: STILE_TAVOLE.navy, righe: pr.aperture.map(a => ({ testo: `${a.tipo[0].toUpperCase()}${a.tipo.slice(1)} ${cm(a.u2 - a.u1)}x${cm(a.z2 - a.z1)}${a.z1 > 0 ? `, davanzale H ${cm(a.z1)}` : ""}${a.luceNettaCm ? `, luce netta ${cm(a.luceNettaCm)}` : ""}` })) },
      { titolo: "Punti impianto", colore: STILE_TAVOLE.navy, righe: pr.punti.length ? [{ testo: `${pr.punti.length} ${pr.punti.length === 1 ? "punto" : "punti"}: dettaglio nelle tavole di idraulico ed elettricista` }] : [] },
    ], [], [`Scala 1:${scala}`, ...legendaSigle(pr.punti.map(x => x.tipo)), stimate]);
    foglio(p, doc.getPageCount()); tavole.push(nome);
  }

  // ── Tavole per mestiere ──
  const accorpa = (d.accorpa ?? []).map(g => g.filter(m => voluti.includes(m))).filter(g => g.length > 1);
  const indice = tavoleMestiere(s, accorpa).filter(t => t.mestieri.every(m => voluti.includes(m)));
  // Una nota lunga non deve uscire dal foglio o coprire i richiami numerati.
  // Se il mestiere non ha una tavola, la nota ha comunque una pagina.
  const appendici = new Map<string, string[]>();
  const noteBrevi = new Map<Mestiere, string>();
  for (const m of voluti) {
    const testo = d.note?.[m]?.trim() ?? "";
    if (!testo) continue;
    const righe = testo.split(/\r?\n/).flatMap(r => righeTestoPdf(r, ctx.font, 7.5, (COLONNA - 4) * PT - 6));
    if (righe.length <= 6 && indice.some(t => t.mestieri.includes(m))) {
      noteBrevi.set(m, testo);
    } else {
      appendici.set(`Note ${NOMI_MESTIERE[m]}`, testo.split(/\r?\n/));
      noteBrevi.set(m, "Vedi note complete in appendice.");
    }
  }
  for (const t of indice) {
    const p = nuova(), pr = t.parete ? s.pareti.find(x => x.parete.lettera === t.parete)! : undefined;
    const voci = vociDellaTavola(s, t.mestieri, t.parete);
    const nome = t.titolo.slice(0, t.titolo.lastIndexOf(" - "));
    await cornice(ctx, p, d.cartiglio, nome, t.mestieri, pr ? `Parete ${pr.parete.lettera} vista dall'interno - ${d.locale.nome}` : `Pianta - ${d.locale.nome}`);
    const scala = disegna(ctx, p, pr ? disegnoProspetto(pr, { mestieri: t.mestieri, voci }) : disegnoPiantaLocale(d.locale, d.stato, s.pareti, { mestieri: t.mestieri, voci }), pr ? AREA_PARETE : AREA);
    if (pr) disegna(ctx, p, disegnoPiantaLocale(d.locale, d.stato, s.pareti, { evidenzia: pr.parete.lettera, senzaQuote: true }), AREA_CHIAVE);
    const gruppi = t.mestieri.map(m => ({ titolo: NOMI_MESTIERE[m], colore: COLORI_MESTIERE[m], righe: voci.filter(v => v.mestiere === m).map((v: VoceMestiere) => ({ n: v.n, testo: v.testo })) }));
    // Sulla pianta finiscono anche le voci delle pareti che non hanno una tavola loro.
    if (!pr) for (const m of t.mestieri) {
      const senzaTavola = s.voci.filter(v => v.mestiere === m && v.parete && !indice.some(x => x.parete === v.parete && x.mestieri.includes(m)));
      if (senzaTavola.length) gruppi.push({ titolo: `${NOMI_MESTIERE[m]} - altre pareti`, colore: COLORI_MESTIERE[m], righe: senzaTavola.map(v => ({ n: undefined as unknown as number, testo: `Parete ${v.parete}: ${v.testo}` })) });
      if (s.riepiloghi[m].length && m !== "idraulico" && m !== "elettricista") gruppi.push({ titolo: "Totali", colore: COLORI_MESTIERE[m], righe: s.riepiloghi[m].map(testo => ({ n: undefined as unknown as number, testo })) });
    }
    const tipi = pr ? pr.punti.filter(x => t.mestieri.includes(x.tipo === "presa" || x.tipo === "interruttore" || x.tipo === "punto_luce" || x.tipo === "aspiratore" || x.tipo === "scatola_derivazione" || x.tipo === "termostato" || x.tipo === "quadro" ? "elettricista" : "idraulico")).map(x => x.tipo) : [];
    const tagliate = colonna(ctx, p, gruppi, t.mestieri.map(m => ({ titolo: `Note ${NOMI_MESTIERE[m]}`, colore: COLORI_MESTIERE[m], testo: noteBrevi.get(m) ?? "" })), [`Scala 1:${scala}`, ...legendaSigle(tipi), stimate]);
    if (tagliate) {
      appendici.set(t.titolo, gruppi.flatMap(g => g.righe.map(r => `${g.titolo} ${r.n ?? ""} - ${r.testo}`)));
      p.drawText("Elenco completo in appendice", { x: AREA.x * PT, y: (MARGINE + PIEDE + 1) * PT, font: ctx.forte, size: 8 });
    }
    foglio(p, doc.getPageCount()); tavole.push(t.titolo);
  }

  for (const [nome, testi] of appendici) {
    const righe = testi.flatMap(r => righeTestoPdf(r, ctx.font, 11, (W - 2 * MARGINE - 12) * PT));
    const perPagina = Math.floor((H - 2 * MARGINE - TESTATA - PIEDE - 12) / 6);
    for (let i = 0; i < righe.length; i += perPagina) {
      const p = nuova();
      await cornice(ctx, p, d.cartiglio, nome, [], `${d.locale.nome} - Appendice`);
      righe.slice(i, i + perPagina).forEach((testo, r) => p.drawText(testo, {
        x: (MARGINE + 6) * PT, y: (H - MARGINE - TESTATA - 8 - r * 6) * PT,
        font: ctx.font, size: 11, color: ctx.col(STILE_TAVOLE.testo),
      }));
      foglio(p, doc.getPageCount());
      tavole.push(`Appendice - ${nome}`);
    }
  }

  // ── Allegati (schede prodotto) ──
  for (const a of d.allegati ?? []) {
    try {
      const altro = await lib.PDFDocument.load(a.dati, { ignoreEncryption: false });
      for (const pagina of await doc.copyPages(altro, altro.getPageIndices())) { doc.addPage(pagina); tavole.push(`Allegato - ${a.nome}`); }
    } catch { avvisi.push(`Allegato non accodato (PDF protetto o non valido): ${a.nome}`); }
  }

  doc.setTitle(titolo); doc.setAuthor(d.cartiglio.azienda.nome); doc.setSubject("Schede tecniche per mestiere");
  return { dati: await doc.save(), pagine: doc.getPageCount(), tavole, avvisi };
}
