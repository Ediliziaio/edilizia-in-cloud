import { RETI_ENERGIA } from "../../../shared/planimetrie/energiaVilla";
/**
 * Tavole (fase 8): al PDF della pianta si accodano i fogli dei prospetti e della sezione, in scala
 * vera e vettoriali, con titolo, scala e numero del foglio. Stampati al 100% si misurano col righello.
 *
 * L'impaginazione (`impaginaDisegni`) è pura e si prova senza pdf-lib; pdf-lib si carica solo quando serve.
 */
import { STILE_DISEGNO, type Disegno2D } from "./prospetti";
import type { Punto, StatoPianta } from "../../../shared/planimetrie/modello.ts";
import { COLORI_LINEE, metriConSfrido, percorsiImpianti, PEZZI_PARTENZA, puntiPercorso, type LineaImpianto } from "../../../shared/planimetrie/impianti.ts";
import { COLORE_RADIANTE, fasceRadianti, zoneRadianti } from "../../../shared/planimetrie/pavimentoRadiante.ts";
import { circuitiRadianti, COLORI_CIRCUITO, metriPosaZonaRadiante, quoteCollettoreRadiante } from "../../../shared/planimetrie/circuitiRadianti.ts";
import { posizioneEtichetta } from "./esporta/geometria";
import { STILE_TAVOLE } from "./esporta/stileTavole";

export type Foglio = "A4" | "A3";

/** Fogli orizzontali in mm. */
const FOGLI: Record<Foglio, { larghezza: number; altezza: number }> = {
  A4: { larghezza: 297, altezza: 210 },
  A3: { larghezza: 420, altezza: 297 },
};
const MARGINE = 10;
const TESTATA = 12; // riga in alto con il titolo del foglio
const PIEDE = 8;
const SPAZIO = 8; // fra un disegno e l'altro
const BORDO_DISEGNO = 4; // aria attorno al disegno dentro la sua cella
const SCALE = [50, 100, 200] as const;
const PT = 72 / 25.4;

export interface Posto {
  indice: number;
  foglio: number;
  /** Angolo in alto a sinistra della cella, in mm dal bordo in alto a sinistra del foglio. */
  x: number;
  y: number;
  larghezza: number;
  altezza: number;
}

export interface Impaginato {
  scala: number;
  fogli: number;
  posti: Posto[];
  foglio: { larghezza: number; altezza: number };
}

const misuraMm = (d: Disegno2D, scala: number) => ({
  larghezza: ((d.maxU - d.minU) * 10) / scala + 2 * BORDO_DISEGNO,
  altezza: ((d.maxZ - d.minZ) * 10) / scala + 2 * BORDO_DISEGNO,
});

/**
 * Mette i disegni sui fogli a righe, nell'ordine dato. La scala è la più grande fra 1:50, 1:100 e
 * 1:200 a cui ogni disegno entra in un foglio; la stessa per tutti, così si confrontano a occhio.
 */
export function impaginaDisegni(disegni: Disegno2D[], formato: Foglio = "A3", scalaVoluta?: number): Impaginato {
  const foglio = FOGLI[formato];
  const areaL = foglio.larghezza - 2 * MARGINE;
  const areaA = foglio.altezza - 2 * MARGINE - TESTATA - PIEDE;
  const candidate = scalaVoluta ? [scalaVoluta, ...SCALE.filter((s) => s > scalaVoluta)] : [...SCALE];
  const scala = candidate.find((s) => disegni.every((d) => { const m = misuraMm(d, s); return m.larghezza <= areaL && m.altezza <= areaA; }))
    ?? Math.ceil(Math.max(...disegni.map((d) => Math.max(((d.maxU - d.minU) * 10) / (areaL - 2 * BORDO_DISEGNO), ((d.maxZ - d.minZ) * 10) / (areaA - 2 * BORDO_DISEGNO))), 1) / 50) * 50;

  const posti: Posto[] = [];
  let f = 0, x = 0, y = 0, altezzaRiga = 0;
  disegni.forEach((d, indice) => {
    const m = misuraMm(d, scala);
    if (x > 0 && x + m.larghezza > areaL) { x = 0; y += altezzaRiga + SPAZIO; altezzaRiga = 0; }
    if (y > 0 && y + m.altezza > areaA) { f++; x = 0; y = 0; altezzaRiga = 0; }
    posti.push({ indice, foglio: f, x: MARGINE + x, y: MARGINE + TESTATA + y, larghezza: m.larghezza, altezza: m.altezza });
    x += m.larghezza + SPAZIO;
    altezzaRiga = Math.max(altezzaRiga, m.altezza);
  });
  // Distribuire il bianco non cambia il fattore metrico delle geometrie.
  for (let foglio = 0; foglio <= f; foglio++) {
    const sulFoglio = posti.filter(p => p.foglio === foglio);
    if (!sulFoglio.length) continue;
    const fondo = Math.max(...sulFoglio.map(p => p.y + p.altezza));
    const dy = (MARGINE + TESTATA + areaA - fondo) / 2;
    const righe = [...new Set(sulFoglio.map(p => p.y))].map(y => sulFoglio.filter(p => p.y === y));
    for (const nellaRiga of righe) {
      const dx = (MARGINE + areaL - Math.max(...nellaRiga.map(p => p.x + p.larghezza))) / 2;
      for (const p of nellaRiga) { p.x += dx; p.y += dy; }
    }
  }
  return { scala, fogli: disegni.length ? f + 1 : 0, posti, foglio };
}

type Rgb = { r: number; g: number; b: number };
const hex = (c: string): Rgb => {
  const n = parseInt(c.replace("#", ""), 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
};

/** Testo sicuro per i font standard del PDF (WinAnsi): niente caratteri che pdf-lib rifiuta. */
const ansi = (s: string) => s.replace(/[–—−]/g, "-").replace(/[‘’]/g, "'").replace(/[“”«»]/g, '"').replace(/[^\x20-\x7E\xA0-\xFF]/g, "");

/** Cornice comune, in mm; separa titolo e metadati senza toccare la scala del disegno. */
function corniceTavola(p: import("pdf-lib").PDFPage, lib: typeof import("pdf-lib"), font: import("pdf-lib").PDFFont,
  forte: import("pdf-lib").PDFFont, W: number, H: number, titolo: string, sottotitolo: string, scala?: number) {
  const col = (c: string) => { const v = hex(c); return lib.rgb(v.r, v.g, v.b); };
  p.drawRectangle({ x: 7 * PT, y: 7 * PT, width: (W - 14) * PT, height: (H - 14) * PT,
    borderColor: col(STILE_TAVOLE.filetto), borderWidth: .6 });
  p.drawRectangle({ x: MARGINE * PT, y: (H - MARGINE - 10) * PT, width: (W - 2 * MARGINE) * PT,
    height: 10 * PT, color: col(STILE_TAVOLE.sfondo) });
  p.drawRectangle({ x: MARGINE * PT, y: (H - MARGINE - 10) * PT, width: 1.2 * PT,
    height: 10 * PT, color: col(STILE_TAVOLE.teal) });
  const max = (W - 2 * MARGINE - (scala ? 44 : 8)) * PT;
  let size = 10;
  while (size > 6 && forte.widthOfTextAtSize(ansi(titolo), size) > max) size -= .25;
  p.drawText(ansi(titolo), { x: (MARGINE + 4) * PT, y: (H - MARGINE - 4.3) * PT,
    size, font: forte, color: col(STILE_TAVOLE.navy), maxWidth: max });
  p.drawText(ansi(sottotitolo), { x: (MARGINE + 4) * PT, y: (H - MARGINE - 8) * PT,
    size: 7, font, color: col(STILE_TAVOLE.secondario) });
  if (scala) p.drawText(`SCALA 1:${scala}`, { x: (W - MARGINE - 35) * PT, y: (H - MARGINE - 5.8) * PT,
    size: 8, font: forte, color: col(STILE_TAVOLE.teal) });
  p.drawLine({ start: { x: MARGINE * PT, y: 18 * PT }, end: { x: (W - MARGINE) * PT, y: 18 * PT },
    thickness: .4, color: col(STILE_TAVOLE.filetto) });
}

export interface OpzioniTavole {
  formato?: Foglio;
  scala?: number;
  /** Riga in testa a ogni foglio, es. «Appartamento Rossi — Piano terra». */
  intestazione: string;
  /** Il primo foglio di tavola porta questo numero (dopo la pianta: 2). */
  primoNumero?: number;
  totaleFogli?: number;
  /** Il fascicolo applica la propria numerazione globale. */
  mostraNumeroFoglio?: boolean;
}

/** Accoda al PDF (se c'è) i fogli con i disegni; senza PDF di partenza ne crea uno nuovo. */
export async function accodaTavole(pdf: Uint8Array | null, disegni: Disegno2D[], o: OpzioniTavole): Promise<{ dati: Uint8Array; scala: number; fogli: number }> {
  const lib = await import("pdf-lib");
  const doc = pdf ? await lib.PDFDocument.load(pdf) : await lib.PDFDocument.create();
  const imp = impaginaDisegni(disegni, o.formato ?? "A3", o.scala);
  const normale = await doc.embedFont(lib.StandardFonts.Helvetica);
  const grassetto = await doc.embedFont(lib.StandardFonts.HelveticaBold);
  const W = imp.foglio.larghezza, H = imp.foglio.altezza;
  const primo = o.primoNumero ?? doc.getPageCount() + 1;
  const totale = o.totaleFogli ?? primo - 1 + imp.fogli;
  const col = (c: string) => { const v = hex(c); return lib.rgb(v.r, v.g, v.b); };

  const pagine = Array.from({ length: imp.fogli }, (_, i) => {
    const p = doc.addPage([W * PT, H * PT]);
    corniceTavola(p, lib, normale, grassetto, W, H, o.intestazione, "PROSPETTI E SEZIONI", imp.scala);
    if (o.mostraNumeroFoglio !== false) p.drawText(ansi(`Foglio ${primo + i} di ${totale}`), { x: (W - MARGINE - 30) * PT, y: 11 * PT, size: 7, font: normale, color: col(STILE_TAVOLE.secondario) });
    p.drawText(ansi("Quote senza unità in cm; quote di livello e misure con 'm' in metri."), { x: MARGINE * PT, y: 14.5 * PT, size: 6.5, font: normale, color: col(STILE_TAVOLE.secondario) });
    p.drawText("Stampare al 100% (senza adattare alla pagina).", { x: MARGINE * PT, y: 11 * PT, size: 6.5, font: normale, color: col(STILE_TAVOLE.secondario) });
    return p;
  });

  const k = 10 / imp.scala; // cm → mm
  for (const posto of imp.posti) {
    const d = disegni[posto.indice];
    const pagina = pagine[posto.foglio];
    const avvisi = new Set(d.avvisi ?? []);
    // Le note hanno un ingombro prudente nel modello: centrare gli alzati sulla
    // geometria evita che una nota lunga sposti tutta la facciata verso sinistra.
    const us = d.primitive.flatMap(pr => pr.tipo === "rett" ? [pr.u1, pr.u2]
      : pr.tipo === "linea" ? [pr.a.u, pr.b.u] : pr.tipo === "poligono" ? pr.punti.map(q => q.u)
      : avvisi.has(pr.testo) ? [] : [pr.u]);
    const spostamento = avvisi.size && us.length ? Math.max(0, (d.maxU + d.minU - Math.max(...us) - Math.min(...us)) / 2) : 0;
    const X = (u: number, nota = false) => (posto.x + BORDO_DISEGNO + (u - d.minU + (nota ? 0 : spostamento)) * k) * PT;
    const Y = (z: number) => (H - (posto.y + BORDO_DISEGNO + (d.maxZ - z) * k)) * PT;
    for (const pr of d.primitive) {
      const st = STILE_DISEGNO[pr.stile] ?? STILE_DISEGNO.muro;
      const tinta = pr.colore && /^#[0-9a-f]{6}$/i.test(pr.colore) ? pr.colore : st.fill;
      const fill = tinta !== "none" ? { color: col(tinta) } : {};
      const dash = st.dash ? { dashArray: st.dash.split(" ").map((v) => Number(v) * PT) } : {};
      if (pr.tipo === "rett") {
        pagina.drawRectangle({
          x: X(pr.u1), y: Y(pr.z1), width: (pr.u2 - pr.u1) * k * PT, height: (pr.z2 - pr.z1) * k * PT,
          ...fill, ...dash, borderColor: col(st.stroke), borderWidth: st.width * PT * 0.6,
        });
        if (pr.stile === "porta") pagina.drawLine({ start: { x: X(pr.u1), y: Y(pr.z2) }, end: { x: X((pr.u1 + pr.u2) / 2), y: Y(pr.z1) }, thickness: 0.3, color: col("#94a3b8") });
      } else if (pr.tipo === "poligono") {
        // drawSvgPath ribalta la y: i punti vanno dati con la y cambiata di segno
        const path = pr.punti.map((q, i) => `${i ? "L" : "M"} ${X(q.u).toFixed(2)} ${(-Y(q.z)).toFixed(2)}`).join(" ") + " Z";
        pagina.drawSvgPath(path, { x: 0, y: 0, ...fill, ...dash, borderColor: col(st.stroke), borderWidth: st.width * PT * 0.6 });
      } else if (pr.tipo === "linea") {
        pagina.drawLine({ start: { x: X(pr.a.u), y: Y(pr.a.z) }, end: { x: X(pr.b.u), y: Y(pr.b.z) }, thickness: st.width * PT * 0.6, color: col(st.stroke), ...dash });
      } else {
        const titolo = pr.stile === "titolo", etichetta = pr.stile === "etichetta";
        const size = titolo ? 9 : 6.5;
        const testo = ansi(titolo ? pr.testo.toUpperCase() : pr.testo);
        const font = titolo ? grassetto : normale;
        const larghezza = font.widthOfTextAtSize(testo, size);
        const scarto = titolo || pr.ancora === "inizio" ? 0 : pr.ancora === "fine" ? larghezza : larghezza / 2;
        pagina.drawText(testo, {
          x: pr.ruota ? X(pr.u) : X(pr.u, avvisi.has(pr.testo)) - scarto,
          y: pr.ruota ? Y(pr.z) - scarto : Y(pr.z),
          ...(pr.ruota ? { rotate: lib.degrees(90) } : {}),
          size, font, color: col(titolo ? STILE_TAVOLE.navy : etichetta ? STILE_TAVOLE.testo : STILE_TAVOLE.teal),
        });
      }
    }
  }
  return { dati: await doc.save(), scala: imp.scala, fogli: imp.fogli };
}

// ─── Foglio impianti ─────────────────────────────────────────────────────────


/** Sigle dei punti impianto sul foglio (come negli schemi a mano). */
export const SIGLE_IMPIANTI: Record<string, { sigla: string; nome: string; colore: string }> = {
  vmc:{sigla:"VMC",nome:"Ventilazione con recupero",colore: COLORI_LINEE.vmc_mandata},
  termostato:{sigla:"TZ",nome:"Termostato di zona",colore: COLORI_LINEE.riscaldamento},
  bocchetta_vmc_mandata:{sigla:"VN",nome:"Aria nuova VMC",colore: COLORI_LINEE.vmc_mandata},
  bocchetta_vmc_estrazione:{sigla:"VE",nome:"Estrazione VMC",colore: COLORI_LINEE.vmc_estrazione},
  presa_aria_esterna:{sigla:"PA",nome:"Presa aria esterna",colore: COLORI_LINEE.vmc_presa_aria},
  espulsione_aria:{sigla:"EA",nome:"Espulsione aria",colore: COLORI_LINEE.vmc_espulsione},
  campo_fotovoltaico:{sigla:"FV",nome:"Raccolta campo FV",colore: COLORI_LINEE.fotovoltaica_dc},
  unita_canalizzata:{sigla:"UC",nome:"Unità canalizzata",colore: COLORI_LINEE.aria_mandata}, bocchetta_mandata:{sigla:"MA",nome:"Mandata",colore: COLORI_LINEE.aria_mandata},
  bocchetta_ripresa:{sigla:"RA",nome:"Ripresa",colore: COLORI_LINEE.aria_ripresa}, terminale_fumi:{sigla:"CF",nome:"Terminale fumi",colore: COLORI_LINEE.fumi},
  camino_legna:{sigla:"CL",nome:"Camino a legna",colore: COLORI_LINEE.fumi},camino_gas:{sigla:"CG",nome:"Camino a gas",colore: COLORI_LINEE.fumi},
  camino_pellet:{sigla:"CP",nome:"Stufa a pellet",colore: COLORI_LINEE.fumi},camino_elettrico:{sigla:"CE",nome:"Camino elettrico",colore: COLORI_LINEE.alimentazione_ac},
  quadro_elettrico: { sigla: "Q", nome: "Quadro elettrico", colore: COLORI_LINEE.elettrica },
  presa: { sigla: "P", nome: "Presa", colore: COLORI_LINEE.elettrica },
  interruttore: { sigla: "I", nome: "Interruttore", colore: COLORI_LINEE.elettrica },
  punto_luce: { sigla: "L", nome: "Punto luce", colore: COLORI_LINEE.elettrica },
  collettore: { sigla: "C", nome: "Collettore acqua", colore: COLORI_LINEE.acqua },
  punto_acqua: { sigla: "A", nome: "Punto acqua", colore: COLORI_LINEE.acqua },
  scarico: { sigla: "S", nome: "Scarico", colore: COLORI_LINEE.scarico },
  colonna_scarico: { sigla: "K", nome: "Colonna di scarico", colore: COLORI_LINEE.scarico },
  split: { sigla: "SP", nome: "Split clima", colore: COLORI_LINEE.frigorifera },
  unita_esterna: { sigla: "UE", nome: "Unità esterna", colore: COLORI_LINEE.frigorifera },
  termosifone: { sigla: "T", nome: "Termosifone", colore: COLORI_LINEE.riscaldamento },
  caldaia: { sigla: "CA", nome: "Caldaia", colore: COLORI_LINEE.riscaldamento },
  pompa_calore: { sigla: "PdC", nome: "Pompa di calore", colore: COLORI_LINEE.riscaldamento },
  bollitore: { sigla: "B", nome: "Bollitore", colore: COLORI_LINEE.acqua },
  inverter: { sigla: "INV", nome: "Inverter fotovoltaico", colore: "#16a34a" },
  batteria_accumulo: { sigla: "BAT", nome: "Batteria di accumulo", colore: "#16a34a" },
  wallbox: { sigla: "W", nome: "Wallbox", colore: "#16a34a" },
};

const NOME_LINEA: Record<string, string> = { ...RETI_ENERGIA, elettrica: "Linee elettriche", acqua: "Acqua fredda e calda", scarico: "Scarichi", frigorifera: "Rame clima", condensa: "Condensa", riscaldamento: "Riscaldamento" };

// Le utenze fanno parte del disegno arredato. Sulla tavola dedicata alle reti
// devono essere leggibili anche quando il collettore o il quadro manca.
const SIMBOLI_RETI = { ...SIGLE_IMPIANTI };
for (const [tipo, sigla, nome] of [
  ["lavabo", "LV", "Lavabo"], ["bidet", "BD", "Bidet"], ["wc", "WC", "WC"],
  ["doccia", "DO", "Doccia"], ["vasca", "VA", "Vasca"], ["lavatrice", "LA", "Lavatrice"],
  ["lavastoviglie", "LS", "Lavastoviglie"], ["frigorifero", "FR", "Frigorifero"],
  ["scaldasalviette", "SS", "Scaldasalviette"], ["cucina", "CU", "Cucina"],
  ["cucina_lineare", "CU", "Cucina lineare"], ["cucina_angolare", "CU", "Cucina angolare"],
]) SIMBOLI_RETI[tipo] = { sigla, nome, colore: "#475569" };

const PUNTI_TERMICI = new Set(["termosifone", "caldaia", "pompa_calore", "termostato"]);
export const TAVOLE_IMPIANTI = { reti: "Reti e punti impianto", riscaldamento: "Riscaldamento e radiante" } as const;

/** Accoda un foglio con la pianta, i punti impianto, le linee stimate, legenda e metri. */
export async function accodaFoglioImpianti(pdf: Uint8Array | null, stato: StatoPianta, o: { formato?: Foglio; intestazione: string; numero?: number; mostraNumeroFoglio?: boolean; ambito?: keyof typeof TAVOLE_IMPIANTI }): Promise<{ dati: Uint8Array; punti: number } | null> {
  const simboli = o.ambito === "reti" ? SIMBOLI_RETI : SIGLE_IMPIANTI;
  const tutte = percorsiImpianti(stato);
  const percorsi = tutte.percorsi.filter(r => !o.ambito || (r.linea === "riscaldamento") === (o.ambito === "riscaldamento"));
  const mancano = tutte.mancano.filter(m => !o.ambito || (m === "generatore") === (o.ambito === "riscaldamento"));
  const estremi = new Set(percorsi.flatMap(r => [r.daId, r.aId]));
  const punti = stato.elementi.filter(e => simboli[e.tipo] && e.stato !== "da_demolire"
    && (!o.ambito || estremi.has(e.id) || PUNTI_TERMICI.has(e.tipo) === (o.ambito === "riscaldamento")));
  const radianti = o.ambito === "reti" ? [] : zoneRadianti(stato);
  const collettore = o.ambito === "reti" ? undefined : stato.collettoreRadiante;
  const circuiti = collettore ? circuitiRadianti(stato) : [];
  if (!punti.length && !radianti.length && !collettore && !percorsi.length && (!o.ambito || !mancano.length)) return null;
  const lib = await import("pdf-lib");
  const doc = pdf ? await lib.PDFDocument.load(pdf) : await lib.PDFDocument.create();
  const normale = await doc.embedFont(lib.StandardFonts.Helvetica);
  const grassetto = await doc.embedFont(lib.StandardFonts.HelveticaBold);
  const f = FOGLI[o.formato ?? "A3"];
  const W = f.larghezza, H = f.altezza;
  const col = (c: string) => { const v = hex(c); return lib.rgb(v.r, v.g, v.b); };
  const p = doc.addPage([W * PT, H * PT]);
  const LEGENDA = 85; // mm a destra
  const area = { x: MARGINE, y: MARGINE + TESTATA, w: W - 2 * MARGINE - LEGENDA - 5, h: H - 2 * MARGINE - TESTATA - PIEDE };
  const vertici = percorsi.flatMap(puntiPercorso);
  const haTracciati = percorsi.some(r => r.vertici !== undefined);
  const titoloImpianti = o.ambito ? TAVOLE_IMPIANTI[o.ambito] : !punti.length ? "Impianti - pavimento radiante" : haTracciati ? "Impianti - punti e percorsi" : "Impianti - punti e linee stimate";

  // scala: tutta la pianta dentro l'area, al passo standard più grande che entra
  const coordinate = [...stato.muri.flatMap(m => [m.p1, m.p2]), ...punti.map(e => e.posizione), ...vertici,
    ...radianti.flatMap(z => z.locale.contorno), ...(collettore ? [collettore.posizione] : [])];
  if (!coordinate.length) return null;
  const xs = coordinate.map(p => p.x), ys = coordinate.map(p => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const serve = Math.max(((maxX - minX) * 10) / area.w, ((maxY - minY) * 10) / area.h, 1);
  const scala = [20, 25, 50, 100, 200, 500].find((s) => s >= serve) ?? Math.ceil(serve / 100) * 100;
  corniceTavola(p, lib, normale, grassetto, W, H, o.intestazione, titoloImpianti, scala);
  p.drawRectangle({ x: (W - MARGINE - LEGENDA) * PT, y: 22 * PT, width: LEGENDA * PT,
    height: (H - MARGINE - TESTATA - 22) * PT, color: col(STILE_TAVOLE.sfondo) });
  const k = 10 / scala;
  // y del modello in su: più grande = più in alto sul foglio
  const X = (x: number) => (area.x + (x - minX) * k + (area.w - (maxX - minX) * k) / 2) * PT;
  const Y = (y: number) => (H - area.y - area.h + (y - minY) * k + (area.h - (maxY - minY) * k) / 2) * PT;

  for (const m of stato.muri) {
    if (m.stato === "da_demolire") continue;
    const spessore = Math.max(0.6, m.spessore * k * PT);
    p.drawLine({ start: { x: X(m.p1.x), y: Y(m.p1.y) }, end: { x: X(m.p2.x), y: Y(m.p2.y) }, thickness: spessore, color: col("#cbd5e1") });
    // Porte e finestre: il vano si apre nella parete, le finestre con la riga del vetro.
    const l = Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y) || 1;
    const lungo = (cm: number) => ({ x: X(m.p1.x + (m.p2.x - m.p1.x) * cm / l), y: Y(m.p1.y + (m.p2.y - m.p1.y) * cm / l) });
    for (const a of stato.aperture) {
      if (a.muroId !== m.id || a.stato === "da_demolire") continue;
      const vano = { start: lungo(a.offset), end: lungo(a.offset + a.larghezza) };
      p.drawLine({ ...vano, thickness: spessore + 0.4, color: lib.rgb(1, 1, 1) });
      if (a.tipo === "finestra") p.drawLine({ ...vano, thickness: 0.5, color: col("#94a3b8") });
    }
  }
  const linea = (tratti: Punto[], colore: string, spessore: number, tratteggio?: number[], opacita?: number) => {
    for (let i = 1; i < tratti.length; i++) {
      const a = tratti[i - 1], b = tratti[i];
      if (a.x !== b.x || a.y !== b.y) p.drawLine({ start: { x: X(a.x), y: Y(a.y) }, end: { x: X(b.x), y: Y(b.y) },
        thickness: spessore, color: col(colore), dashArray: tratteggio, opacity: opacita });
    }
  };
  // Le serpentine stanno sotto a tutto: riempiono la stanza e non devono coprire simboli e altre reti.
  for (const { locale, zona, ostacoli } of radianti) {
    if (circuiti.some(c => c.localeId === locale.id)) continue;
    for (const [a, b] of fasceRadianti(locale.contorno, zona.passoCm, ostacoli)) {
      linea([a, b], COLORE_RADIANTE, 0.4, undefined, 0.6);
    }
  }
  for (const c of circuiti) linea(c.serpentina, COLORE_RADIANTE, 0.4, undefined, 0.6);
  for (const c of circuiti) linea(c.mandata, COLORI_CIRCUITO.mandata, 0.85);
  for (const c of circuiti) {
    linea(c.ritorno, COLORI_CIRCUITO.ritorno, 0.85, [2, 2]);
    for (const { punto } of c.attraversamenti) p.drawCircle({ x: X(punto.x), y: Y(punto.y), size: 1.8,
      color: col("#fef3c7"), borderColor: col("#92400e"), borderWidth: .6 });
  }
  for (const r of percorsi) linea(puntiPercorso(r), COLORI_LINEE[r.linea], r.vertici ? 1 : 0.6, r.vertici ? undefined : [3, 2]);
  for (const l of stato.locali) {
    const nome = ansi(l.nome), larga = grassetto.widthOfTextAtSize(nome, 7) + 4;
    const inCm = (pt: number) => pt / PT / k;
    const { punto } = posizioneEtichetta(l.contorno, { larghezza: inCm(larga), altezza: inCm(10),
      ostacoli: punti.map(e => ({ minX: e.posizione.x - inCm(6), maxX: e.posizione.x + inCm(6), minY: e.posizione.y - inCm(6), maxY: e.posizione.y + inCm(6) })) });
    p.drawRectangle({ x: X(punto.x) - larga / 2, y: Y(punto.y) - 5, width: larga, height: 10, color: lib.rgb(1, 1, 1), opacity: 0.85 });
    p.drawText(nome, { x: X(punto.x) - larga / 2 + 2, y: Y(punto.y) - 2.5, size: 7, font: grassetto, color: col("#475569") });
  }
  for (const e of punti) {
    const s = simboli[e.tipo];
    const asseX = X(e.posizione.x), asseY = Y(e.posizione.y);
    const terminaleSovrapposto = e.tipo === "terminale_fumi" && percorsi.some(r => r.linea === "fumi" && r.aId === e.id && Math.hypot(r.da.x-r.a.x,r.da.y-r.a.y) < 15);
    const cx = asseX + (terminaleSovrapposto ? 14 : 0), cy = asseY + (terminaleSovrapposto ? 10 : 0);
    if (terminaleSovrapposto) p.drawLine({ start:{x:asseX+4,y:asseY+3},end:{x:cx,y:cy},color:col(s.colore),thickness:.65 });
    p.drawCircle({ x: cx, y: cy, size: 5.5, color: lib.rgb(1, 1, 1), borderColor: col(s.colore), borderWidth: 0.8 });
    const w = grassetto.widthOfTextAtSize(s.sigla, 5);
    p.drawText(s.sigla, { x: cx - w / 2, y: cy - 1.8, size: 5, font: grassetto, color: col(s.colore) });
  }
  if (collettore) p.drawCircle({ x: X(collettore.posizione.x), y: Y(collettore.posizione.y), size: 4,
    color: col("#ffffff"), borderColor: col("#334155"), borderWidth: 1.1 });

  // legenda e metri
  let y = H - MARGINE - TESTATA - 4;
  let lx = (W - MARGINE - LEGENDA + 4) * PT;
  let larghezzaLegenda = LEGENDA - 8;
  let paginaLegenda = p;
  const riga = (testo: string, colore: string = STILE_TAVOLE.testo, font = normale, size = 7) => {
    const parole = ansi(testo).split(" ");
    let linea = "";
    const scrivi = () => {
      if (y < MARGINE + 14) {
        paginaLegenda = doc.addPage([W * PT,H * PT]);
        lx = (MARGINE + 4) * PT; larghezzaLegenda = W - 2 * MARGINE - 8; y = H - MARGINE - 18;
        corniceTavola(paginaLegenda, lib, normale, grassetto, W, H, o.intestazione, "LEGENDA IMPIANTI - CONTINUA");
      }
      paginaLegenda.drawText(linea, { x: lx, y: y * PT, size, font, color: col(colore) }); y -= size * .50;
    };
    for (const parola of parole) {
      const proposta = linea ? linea + " " + parola : parola;
      if (linea && font.widthOfTextAtSize(proposta, size) > larghezzaLegenda * PT) { scrivi(); linea = parola; }
      else linea = proposta;
    }
    if (linea) scrivi();
  };
  const numero = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 2 });
  if (o.ambito === "riscaldamento") riga("Schema di progetto. Potenze e portate da verificare.", "#475569");
  riga("LEGENDA", STILE_TAVOLE.navy, grassetto, 8); y -= 2;
  const conta = new Map<string, number>();
  for (const e of punti) conta.set(e.tipo, (conta.get(e.tipo) ?? 0) + 1);
  for (const [tipo, n] of conta) riga(`${simboli[tipo].sigla}  ${simboli[tipo].nome}: ${n}`, simboli[tipo].colore);
  for (const e of punti) {
    if (e.potenzaKw) riga(`${simboli[e.tipo].sigla} · potenza dichiarata ${numero(e.potenzaKw)} kW`);
    if (e.tipo === "terminale_fumi" && e.altezza) riga(`Sbocco proposto a +${numero(e.altezza / 100)} m dal pavimento del livello`);
  }
  if (percorsi.length) {
    y -= 3;
    riga(haTracciati ? "Metri con 10% di sfrido" : "Linee stimate (con 10% di sfrido)", STILE_TAVOLE.navy, grassetto, 8);
  }
  const tot = new Map<LineaImpianto, number>();
  for (const r of percorsi) tot.set(r.linea, (tot.get(r.linea) ?? 0) + r.lunghezzaCm);
  for (const [l, cm] of tot) riga(`${NOME_LINEA[l] ?? l}: ${metriConSfrido(cm).toLocaleString("it-IT")} m`, COLORI_LINEE[l]);
  if (mancano.length) { y -= 2; riga("Mancano le partenze: " + mancano.map(m => PEZZI_PARTENZA[m].map(tipo => SIGLE_IMPIANTI[tipo]?.nome ?? tipo).join(" o ")).join(", "), "#b45309"); }
  if (percorsi.length) {
    y -= 3;
    riga(haTracciati ? "Linea continua: disegnata. Tratteggio: stimata." : "Percorsi indicativi a squadra lungo le pareti,", "#64748b");
    riga(haTracciati ? "Calate in verticale da riscontrare." : "con le calate in verticale: da verificare in cantiere.", "#64748b");
  }
  if (radianti.length) {
    const area = radianti.reduce((totale, z) => totale + z.superficieMq, 0);
    const tubo = radianti.reduce((totale, z) => totale + metriPosaZonaRadiante(z.tuboM, circuiti.filter(c => c.localeId === z.locale.id)), 0);
    y -= 3;
    riga("Pavimento radiante", COLORI_LINEE.riscaldamento, grassetto, 8);
    riga(`Area riscaldata ${numero(area)} m² / tubo stimato ${numero(tubo)} m`);
    if (circuiti.length) {
      riga(`Collettore · ${circuiti.length} circuiti (vedi tabella)`);
      riga("Mandata", COLORI_CIRCUITO.mandata);
      riga("Ritorno (tratteggio)", COLORI_CIRCUITO.ritorno);
      riga("Cerchi gialli · passaggi da verificare", "#92400e");
    } else riga("Zone indicative. Circuiti e collegamenti da dimensionare.", "#64748b");
  }
  p.drawText(ansi(`Scala 1:${scala} - Stampare al 100% (senza adattare alla pagina).`), { x: MARGINE * PT, y: 11 * PT, size: 6.5, font: normale, color: col(STILE_TAVOLE.secondario) });
  if (o.numero && o.mostraNumeroFoglio !== false) p.drawText(ansi(`Foglio ${o.numero}`), { x: (W - MARGINE - 20) * PT, y: 11 * PT, size: 7, font: normale, color: col(STILE_TAVOLE.secondario) });
  if (collettore && circuiti.length) {
    const quote = quoteCollettoreRadiante(collettore.quotaCm);
    const xs = [MARGINE, W * .36, W * .49, W * .63, W * .75, W * .86];
    let i = 0;
    while (i < circuiti.length) {
      const tabella = doc.addPage([W * PT, H * PT]);
      const testo = (t: string, x: number, y: number, font = normale, size = 8) => tabella.drawText(ansi(t),
        { x: x * PT, y: y * PT, font, size, color: col("#0f172a") });
      corniceTavola(tabella, lib, normale, grassetto, W, H, o.intestazione, "CIRCUITI RADIANTI");
      testo(`Collettore · quote mandata/ritorno ${numero(quote.mandata)} / ${numero(quote.ritorno)} cm · obiettivo ${numero(collettore.limiteCircuitoM)} m per circuito`, MARGINE, H - 30);
      tabella.drawRectangle({ x: MARGINE * PT, y: (H - 44) * PT, width: (W - 2 * MARGINE) * PT, height: 6 * PT, color: col(STILE_TAVOLE.sfondo) });
      ["Locale e circuito", "Mandata", "Serpentina", "Ritorno", "Totale", "Verifiche"].forEach((t, k) => testo(t, xs[k] + 2, H - 42, grassetto));
      let rigaY = H - 44, j = 0;
      while (i < circuiti.length) {
        const c = circuiti[i];
        const voci = [`${c.localeNome} · ${c.numero}`, `${numero(c.mandataM)} m`, `${numero(c.tuboAttivoM)} m`,
          `${numero(c.ritornoM)} m`, `${numero(c.totaleM)} m`, [c.superaObiettivo && "Lunghezza", c.attraversamenti.length && `${c.attraversamenti.length} pass.`].filter(Boolean).join(" / ") || "—"];
        const celle = voci.map((voce, k) => {
          const max = ((xs[k + 1] ?? W - MARGINE) - xs[k] - 4) * PT;
          const righe = [""];
          for (const parola of ansi(voce).split(" ")) {
            const ultima = righe.length - 1, proposta = righe[ultima] ? `${righe[ultima]} ${parola}` : parola;
            if (righe[ultima] && normale.widthOfTextAtSize(proposta, 8) > max) righe.push(parola);
            else righe[ultima] = proposta;
          }
          return righe;
        });
        const passoRiga = Math.max(6, Math.max(...celle.map(c => c.length)) * 3.4 + 2);
        if (rigaY - passoRiga < 22 && j > 0) break;
        if (j % 2) tabella.drawRectangle({ x: MARGINE * PT, y: (rigaY - passoRiga) * PT,
          width: (W - 2 * MARGINE) * PT, height: passoRiga * PT, color: col(STILE_TAVOLE.sfondo) });
        celle.forEach((righe, k) => righe.forEach((t, l) => testo(t, xs[k] + 2, rigaY - 4 - l * 3.4)));
        rigaY -= passoRiga; i++; j++;
      }
      testo("Sviluppi indicativi. Portate, perdite di carico, bilanciamento e posa da dimensionare.", MARGINE, MARGINE);
    }
  }
  return { dati: await doc.save(), punti: punti.length };
}
