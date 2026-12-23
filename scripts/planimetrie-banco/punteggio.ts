// Quanto la pianta generata si discosta dalla verità del campione.
// «Correzioni» = quante mosse servirebbero a un utente per sistemarla:
// stanza mancante o in più, stanza con superficie fuori tolleranza,
// porta o finestra mancante o in più, conferma della scala.
// Obiettivo del piano: 8 piante su 10 corrette con al massimo 5 correzioni.

import type { Planimetria } from "../../shared/planimetrie/modello.ts";
import { area } from "../../supabase/functions/planimetria-genera/geometria.ts";

export interface LocaleVero {
  nome?: string;
  destinazione: string;
  area_mq: number | null;
}

export interface CampioneVerita {
  id: string;
  ingresso: "documento" | "schizzo" | "descrizione" | "rilievo";
  locali: LocaleVero[];
  aperture: Array<{ tipo: string }> | null;
}

/**
 * Verità di un BAGNO rilevato (campioni «b…» e schizzi veri tenuti fuori dal repository).
 * Centimetri, origine nell'angolo in alto a sinistra dell'ingombro, y verso il basso.
 * Ogni campo è facoltativo: si misura solo ciò che la verità dichiara.
 */
export interface VeritaBagno {
  foto_piccola?: boolean;
  locali: Array<LocaleVero & { contorno_cm?: number[][]; lati_cm?: number[]; rivestimento_cm?: number | null }>;
  aperture: Array<{ tipo: string; larghezza_cm?: number; luce_netta_cm?: number; davanzale_cm?: number; sistema?: string }> | null;
  punti?: Array<{ tipo: string; posizione_cm?: number[]; quota_cm?: number }>;
  sanitari?: Array<{ tipo: string }>;
}

export interface Voce { veri: number; giusti: number }

export interface PunteggioBagno {
  /** Lati del perimetro con la lunghezza scritta (± 2 cm). */
  perimetro: Voce | null;
  /** Porte con il vano (lordo) giusto e, dove la verità la dà, la luce netta. */
  porta: Voce | null;
  /** Finestre con la larghezza giusta. */
  finestra: Voce | null;
  /** Davanzali scritti e ritrovati (± 2 cm), non sostituiti da quello tipico. */
  davanzale: Voce | null;
  /** Altezza del rivestimento esistente (± 2 cm). */
  rivestimento: Voce | null;
  /** Punti impianto: giusto = tipo, parete e posizione (± 12 cm) e quota da terra se scritta. */
  impianti: (Voce & { in_piu: number }) | null;
  /** Sanitari per tipo. `da_chiarire` = giusti solo come domanda aperta («D.»: cosa c'è qui?), da chiudere con un tocco. */
  sanitari: (Voce & { in_piu: number; da_chiarire: number }) | null;
  /** Foto piccola: l'avviso c'è quando serve e non c'è quando non serve. */
  avviso_foto_piccola: boolean | null;
  /** Mosse per sistemare ciò che riguarda il bagno. */
  correzioni: number;
}

export interface Punteggio {
  id: string;
  generata: boolean;
  stanze_vere: number;
  stanze_trovate: number;
  stanze_in_piu: number;
  /** Scarto medio di superficie sulle stanze abbinate (0.05 = 5%). */
  scarto_area_medio: number | null;
  stanze_fuori_tolleranza: number;
  porte: { vere: number; trovate: number } | null;
  finestre: { vere: number; trovate: number } | null;
  scala_confermata_da_utente: boolean;
  correzioni: number;
  corretta: boolean;
  /** Solo per i campioni di un bagno rilevato. */
  bagno?: PunteggioBagno;
  dettaglio: Array<{ vera: string; generata: string | null; area_vera: number | null; area_generata: number | null; scarto: number | null }>;
}

export const MASSIMO_CORREZIONI = 5;

export function tolleranzaArea(ingresso: CampioneVerita["ingresso"]): number {
  return ingresso === "descrizione" || ingresso === "rilievo" ? 0.2 : 0.1;
}

const SANITARI = ["wc", "bidet", "lavabo", "doccia", "vasca", "lavatrice"];
const TOLLERANZA_CM = 2;

/** Abbina a ogni valore vero il più vicino fra quelli generati (ognuno usato una volta) e conta quelli entro la tolleranza. */
function ritrovati(veri: number[], generati: number[], tolleranza = TOLLERANZA_CM): number {
  const liberi = [...generati];
  let giusti = 0;
  for (const v of veri) {
    let migliore = -1;
    liberi.forEach((g, i) => { if (migliore < 0 || Math.abs(g - v) < Math.abs(liberi[migliore] - v)) migliore = i; });
    if (migliore >= 0 && Math.abs(liberi[migliore] - v) <= tolleranza) {
      giusti++;
      liberi.splice(migliore, 1);
    }
  }
  return giusti;
}

/** Quanto del rilievo di un bagno è finito nella pianta. */
export function punteggioBagno(v: VeritaBagno, p: Planimetria, avvisi: string[] = []): PunteggioBagno | null {
  const vero = v.locali[0];
  // solo i campioni di un bagno rilevato: i vecchi (appartamenti interi) restano col punteggio di prima
  const haVerita = vero?.lati_cm || vero?.rivestimento_cm !== undefined || v.punti || v.sanitari || v.foto_piccola !== undefined
    || v.aperture?.some((a) => a.davanzale_cm !== undefined);
  if (!vero || !haVerita) return null;
  const fatto = p.livelli[0]?.fatto;
  const locale = fatto?.locali.find((l) => l.destinazione === "bagno") ?? fatto?.locali[0];
  const lati = locale ? locale.contorno.map((a, i) => { const b = locale.contorno[(i + 1) % locale.contorno.length]; return Math.hypot(b.x - a.x, b.y - a.y); }) : [];
  const perimetro = vero.lati_cm ? { veri: vero.lati_cm.length, giusti: ritrovati(vero.lati_cm, lati) } : null;

  const aperture = fatto?.aperture ?? [];
  const vere = v.aperture ?? [];
  const portaVere = vere.filter((a) => a.tipo === "porta" && a.larghezza_cm !== undefined);
  const porteGen = aperture.filter((a) => a.tipo === "porta");
  const porta = portaVere.length ? {
    veri: portaVere.length,
    giusti: portaVere.filter((a) => porteGen.some((g) => Math.abs(g.larghezza - a.larghezza_cm!) <= TOLLERANZA_CM
      && (a.luce_netta_cm === undefined || (g.luceNettaCm !== undefined && Math.abs(g.luceNettaCm - a.luce_netta_cm) <= TOLLERANZA_CM)))).length,
  } : null;
  const finVere = vere.filter((a) => a.tipo !== "porta" && a.tipo !== "varco");
  const finGen = aperture.filter((a) => a.tipo === "finestra" || a.tipo === "portafinestra");
  const finestra = finVere.some((a) => a.larghezza_cm !== undefined)
    ? { veri: finVere.length, giusti: ritrovati(finVere.map((a) => a.larghezza_cm ?? -999), finGen.map((g) => g.larghezza)) } : null;
  const davVeri = finVere.filter((a) => a.davanzale_cm !== undefined);
  const davanzale = davVeri.length
    ? { veri: davVeri.length, giusti: ritrovati(davVeri.map((a) => a.davanzale_cm!), finGen.filter((g) => (g.origineMisure?.davanzale ?? g.origine) !== "stimata").map((g) => g.davanzale)) } : null;
  const rivestimento = vero.rivestimento_cm !== undefined
    ? vero.rivestimento_cm === null
      ? { veri: 0, giusti: 0 }
      : { veri: 1, giusti: locale?.finiture?.rivestimento && Math.abs(locale.finiture.rivestimento.altezza - vero.rivestimento_cm) <= TOLLERANZA_CM ? 1 : 0 }
    : null;
  // un rivestimento inventato dove non è scritto è un errore quanto uno mancante
  const rivestimentoInventato = vero.rivestimento_cm === null && !!locale?.finiture?.rivestimento;

  // posizioni riportate all'angolo in alto a sinistra dell'ingombro del locale (il modello ha y in su)
  const minX = locale ? Math.min(...locale.contorno.map((q) => q.x)) : 0;
  const maxY = locale ? Math.max(...locale.contorno.map((q) => q.y)) : 0;
  const elementi = fatto?.elementi ?? [];
  let impianti: PunteggioBagno["impianti"] = null;
  if (v.punti) {
    const tipi = new Set(["termosifone", "scaldasalviette", "colonna_scarico", "scarico", "punto_acqua", "attacco_lavatrice", "valvola_arresto", "aspiratore", "scatola_derivazione", "presa", "interruttore", "punto_luce"]);
    const gen = elementi.filter((e) => tipi.has(e.tipo));
    const usati = new Set<string>();
    let giusti = 0;
    for (const pv of v.punti) {
      const g = gen.find((e) => !usati.has(e.id) && e.tipo === pv.tipo
        && (!pv.posizione_cm || Math.hypot(e.posizione.x - minX - pv.posizione_cm[0], maxY - e.posizione.y - pv.posizione_cm[1]) <= 12)
        && (pv.quota_cm === undefined || (e.quotaDaPavimento !== undefined && Math.abs(e.quotaDaPavimento - pv.quota_cm) <= TOLLERANZA_CM)));
      if (g) { usati.add(g.id); giusti++; }
    }
    impianti = { veri: v.punti.length, giusti, in_piu: gen.length - usati.size };
  }
  let sanitari: PunteggioBagno["sanitari"] = null;
  if (v.sanitari) {
    const gen = elementi.filter((e) => SANITARI.includes(e.tipo)).map((e) => e.tipo);
    const domande = (p.letturaDocumento?.verifiche ?? []).filter((q) => q.sigla && !q.conferma).map((q) => q.sigla!.possibili);
    let giusti = 0, daChiarire = 0;
    for (const s of v.sanitari) {
      const i = gen.indexOf(s.tipo);
      if (i >= 0) { gen.splice(i, 1); giusti++; continue; }
      const j = domande.findIndex((possibili) => possibili.includes(s.tipo));
      if (j >= 0) { domande.splice(j, 1); giusti++; daChiarire++; }
    }
    sanitari = { veri: v.sanitari.length, giusti, in_piu: gen.length + domande.length, da_chiarire: daChiarire };
  }
  const avvisata = avvisi.some((a) => a.startsWith("Foto troppo piccola"));
  const avviso_foto_piccola = v.foto_piccola === undefined ? null : avvisata === v.foto_piccola;
  const mancano = (x: Voce | null) => (x ? x.veri - x.giusti : 0);
  return {
    perimetro, porta, finestra, davanzale, rivestimento, impianti, sanitari, avviso_foto_piccola,
    // la larghezza sbagliata di una porta o di una finestra è una mossa; quelle mancanti le conta già il punteggio generale
    correzioni: Math.min(2, mancano(perimetro)) + mancano(porta) + mancano(davanzale) + mancano(rivestimento) + (rivestimentoInventato ? 1 : 0)
      + mancano(impianti) + (impianti?.in_piu ?? 0) + mancano(sanitari) + (sanitari?.in_piu ?? 0) + (avviso_foto_piccola === false ? 1 : 0),
  };
}

export function punteggio(v: CampioneVerita, p: Planimetria | null, scalaConfermata = false, avvisi: string[] = []): Punteggio {
  const vuoto: Punteggio = {
    id: v.id, generata: false, stanze_vere: v.locali.length, stanze_trovate: 0, stanze_in_piu: 0,
    scarto_area_medio: null, stanze_fuori_tolleranza: 0, porte: null, finestre: null,
    scala_confermata_da_utente: false, correzioni: Infinity, corretta: false, dettaglio: [],
  };
  if (!p) return vuoto;
  const gen = p.livelli.flatMap((l) => l.fatto.locali).map((l) => ({ nome: l.nome, destinazione: l.destinazione as string, mq: area(l.contorno) / 10_000 }));
  const tol = tolleranzaArea(v.ingresso);

  // Abbinamento goloso: prima stessa destinazione e superficie vicina.
  const coppie: Array<{ i: number; j: number; costo: number }> = [];
  v.locali.forEach((lv, i) => gen.forEach((lg, j) => {
    const famiglia = (d: string) => (d === "corridoio" || d === "ingresso" ? "disimpegno" : d);
    const stessa = famiglia(lv.destinazione) === famiglia(lg.destinazione);
    const rapporto = lv.area_mq ? Math.abs(Math.log(lg.mq / lv.area_mq)) : 0.3;
    if (!stessa && rapporto > 0.4) return;
    coppie.push({ i, j, costo: (stessa ? 0 : 1) + rapporto });
  }));
  coppie.sort((a, b) => a.costo - b.costo);
  const presaV = new Set<number>();
  const presaG = new Set<number>();
  const abbinate: Array<{ i: number; j: number }> = [];
  for (const c of coppie) {
    if (presaV.has(c.i) || presaG.has(c.j)) continue;
    presaV.add(c.i);
    presaG.add(c.j);
    abbinate.push(c);
  }
  const dettaglio = v.locali.map((lv, i) => {
    const ab = abbinate.find((a) => a.i === i);
    const lg = ab ? gen[ab.j] : null;
    const scarto = lg && lv.area_mq ? Math.abs(lg.mq - lv.area_mq) / lv.area_mq : null;
    return { vera: lv.nome ?? lv.destinazione, generata: lg?.nome ?? null, area_vera: lv.area_mq, area_generata: lg ? Math.round(lg.mq * 100) / 100 : null, scarto: scarto === null ? null : Math.round(scarto * 1000) / 1000 };
  });
  const scarti = dettaglio.map((d) => d.scarto).filter((s): s is number => s !== null);
  const fuori = scarti.filter((s) => s > tol).length;

  const conta = (tipi: string[], elenco: Array<{ tipo: string }>) => elenco.filter((a) => tipi.includes(a.tipo)).length;
  const apGen = p.livelli.flatMap((l) => l.fatto.aperture);
  const porte = v.aperture ? { vere: conta(["porta"], v.aperture), trovate: conta(["porta"], apGen) } : null;
  const finestre = v.aperture ? { vere: conta(["finestra", "portafinestra"], v.aperture), trovate: conta(["finestra", "portafinestra"], apGen) } : null;

  const mancanti = v.locali.length - abbinate.length;
  const inPiu = gen.length - abbinate.length;
  const bagno = punteggioBagno(v as unknown as VeritaBagno, p, avvisi);
  const correzioni = mancanti + inPiu + fuori
    + (porte ? Math.abs(porte.vere - porte.trovate) : 0)
    + (finestre ? Math.abs(finestre.vere - finestre.trovate) : 0)
    + (scalaConfermata ? 1 : 0)
    + (bagno?.correzioni ?? 0);
  return {
    id: v.id,
    generata: true,
    stanze_vere: v.locali.length,
    stanze_trovate: abbinate.length,
    stanze_in_piu: inPiu,
    scarto_area_medio: scarti.length ? Math.round((scarti.reduce((a, b) => a + b, 0) / scarti.length) * 1000) / 1000 : null,
    stanze_fuori_tolleranza: fuori,
    porte,
    finestre,
    scala_confermata_da_utente: scalaConfermata,
    correzioni,
    corretta: correzioni <= MASSIMO_CORREZIONI,
    ...(bagno ? { bagno } : {}),
    dettaglio,
  };
}
