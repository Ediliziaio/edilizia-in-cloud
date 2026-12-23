// Dalla lettura della foto di un prospetto (planimetria-genera, ingresso «prospetto»)
// agli elementi della pianta: attacchi, scarichi, prese, mobile, specchio.
//
// La lettura parla di UNA parete vista di fronte; qui la si riporta sulla parete
// vera del locale. Niente entra in pianta da solo: escono proposte, ognuna con
// la sua origine (scritta sul foglio o stimata), e chi usa la pagina sceglie.

import type { Elemento } from "../../../shared/planimetrie/modello.ts";
import type { ElementoProspetto, LetturaProspetto, PuntoProspetto } from "../../../shared/planimetrie/letturaProspetto.ts";
import { PUNTI_RILIEVO } from "../../../shared/planimetrie/puntiRilievo.ts";
import { elementoDaPunto, puntoSullaParete, rispettoAllaParete, tipoPuntoDi, type PareteLocale, type TipoPunto } from "./prospettoInterno";

export interface PropostaDaProspetto {
  elemento: Elemento;
  /** Come si chiama nell'elenco: «Acqua calda · lavabo». */
  nome: string;
  /** Distanza dallo spigolo sinistro e quota da pavimento, cm. */
  u: number;
  z: number | null;
  /** Almeno una misura non era scritta sul foglio. */
  stimata: boolean;
  /** La scritta com'è sul foglio. */
  nota: string | null;
  /** Nel locale c'è già un elemento dello stesso tipo: di norma non si aggiunge due volte. */
  giaPresente: boolean;
}

/** Ciò che è già in pianta: con la posizione si riconosce anche un attacco già riportato. */
export type ElementoEsistente = Pick<Elemento, "tipo" | "localeId"> & Partial<Pick<Elemento, "posizione" | "quotaDaPavimento" | "etichetta" | "stato">>;

export interface EsitoDaProspetto {
  proposte: PropostaDaProspetto[];
  /** Ciò che è stato letto ma non si può mettere in pianta, col motivo. */
  scartati: string[];
  /** Larghezza scritta sul foglio meno lunghezza della parete in pianta; null se non è scritta. */
  scartoLarghezzaCm: number | null;
  /** «H piastrelle» letta sul foglio, da proporre come altezza del rivestimento. */
  altezzaRivestimentoCm: number | null;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const gradi = (p: PareteLocale) => Math.round(Math.atan2(p.dir.y, p.dir.x) * 1800 / Math.PI) / 10;
const CON_MISCELATORE = /lavab|lavell|bidet|docc|vasca/i;

const PUNTI: Partial<Record<PuntoProspetto["tipo"], TipoPunto>> = {
  scarico: "scarico", colonna_scarico: "colonna", valvola_arresto: "saracinesca", aspiratore: "aspiratore",
  scatola_derivazione: "scatola_derivazione", presa: "presa", interruttore: "interruttore", punto_luce: "punto_luce",
};

/** Simbolo della pianta, profondità di ripiego e se `altezza` è la quota del bordo superiore. */
const INGOMBRI: Partial<Record<ElementoProspetto["tipo"], { tipo: string; profondita: number; cima?: boolean }>> = {
  mobile_lavabo: { tipo: "lavabo", profondita: 46, cima: true }, lavabo: { tipo: "lavabo", profondita: 46, cima: true },
  specchio: { tipo: "specchio_parete", profondita: 4, cima: true },
  wc: { tipo: "wc", profondita: 55, cima: true }, bidet: { tipo: "bidet", profondita: 55, cima: true },
  termosifone: { tipo: "termosifone", profondita: 12 }, scaldasalviette: { tipo: "scaldasalviette", profondita: 13 },
  lavatrice: { tipo: "lavatrice", profondita: 60 },
};

/**
 * Le proposte per la parete data. Le distanze scritte dallo spigolo destro si riportano sulla
 * lunghezza VERA della parete, non su quella letta dal foglio: lo spigolo è lo stesso, il mezzo
 * centimetro di differenza fra foglio e pianta no.
 */
export function proposteDaProspetto(lettura: LetturaProspetto, parete: PareteLocale, localeId: string, esistenti: readonly ElementoEsistente[] = [], prefisso = "pr"): EsitoDaProspetto {
  const proposte: PropostaDaProspetto[] = [], scartati: string[] = [];
  const letta = lettura.parete.larghezza_cm, daDocumento = lettura.parete.origine.larghezza === "da_documento";
  const presenti = esistenti.filter(e => e.stato !== "da_demolire" && (!e.localeId || e.localeId === localeId));
  const nelLocale = new Set(presenti.map(e => e.tipo));
  // Rileggere lo stesso foglio non raddoppia gli attacchi: stesso genere, stessa parete, a meno di 10 cm.
  const famiglia = (t: TipoPunto) => t.startsWith("acqua") ? "acqua" : t;
  const giaInPianta = (tipo: TipoPunto, uu: number, quota?: number) => presenti.some(e => {
    const t = tipoPuntoDi(e);
    if (!t || !e.posizione || famiglia(t) !== famiglia(tipo) || (t !== tipo && t !== "acqua" && tipo !== "acqua")) return false;
    const { u, d } = rispettoAllaParete(parete, e.posizione);
    return Math.abs(d) <= 45 && Math.abs(u - uu) <= 10 && (quota === undefined || e.quotaDaPavimento === undefined || Math.abs(e.quotaDaPavimento - quota) <= 10);
  });
  let n = 0;
  const id = () => `${prefisso}-${(++n).toString(36)}`;

  const uDi = (spigolo: "sinistra" | "destra", distanza: number | null, x: number | null, scritta = false): number | null => {
    if (distanza !== null) return spigolo === "destra" ? parete.lunghezza - distanza : distanza;
    if (x === null) return null;
    if (scritta) return x; // è un numero del foglio: si usa com'è
    // Una posizione stimata dal disegno vale in proporzione, non in centimetri.
    return letta && letta > 0 && !daDocumento ? x * parete.lunghezza / letta : x;
  };

  for (const p of lettura.punti) {
    const nomeBase = PUNTI_RILIEVO[p.tipo].nome, dove = p.serve ? ` · ${p.serve}` : "";
    const u = uDi(p.da_spigolo, p.distanza_cm, p.x_cm, p.origine.x === "da_documento");
    if (u === null) { scartati.push(`${nomeBase}${dove}: manca la distanza dallo spigolo.`); continue; }
    if (u < 0 || u > parete.lunghezza) { scartati.push(`${nomeBase}${dove}: a ${r1(u)} cm cade fuori dalla parete, lunga ${r1(parete.lunghezza)} cm.`); continue; }
    if (p.quota_cm !== null && (p.quota_cm < 0 || p.quota_cm > parete.altezza)) {
      scartati.push(`${nomeBase}${dove}: H ${p.quota_cm} cm fuori dalla parete alta ${parete.altezza} cm.`);
      continue;
    }
    const stimata = p.origine.x === "stimata" || p.origine.quota === "stimata" || p.quota_cm === null;
    const origine: Elemento["origine"] = stimata ? "stimata" : "da_documento";
    const misure = { origineMisure: { posizione: p.origine.x, altezza: p.origine.quota } };
    const quota = p.quota_cm ?? undefined;

    const aggiungi = (tipo: TipoPunto, uu: number, nome: string) => {
      const el = elementoDaPunto({ parete: parete.indice, tipo, distanzaCm: uu, quotaCm: quota, origine }, [parete], localeId, id());
      if (el) proposte.push({ elemento: { ...el, ...misure }, nome: `${nome}${dove}`, u: r1(uu), z: quota ?? null, stimata, nota: p.nota, giaPresente: giaInPianta(tipo, uu, quota) });
    };

    if (p.tipo === "punto_acqua") {
      const mezzo = p.interasse_cm && p.interasse_cm > 0 ? p.interasse_cm / 2 : 0;
      if (u - mezzo < 0 || u + mezzo > parete.lunghezza) {
        scartati.push(`${nomeBase}${dove}: interasse ${p.interasse_cm} cm fuori dalla parete.`);
        continue;
      }
      if (mezzo && CON_MISCELATORE.test(p.serve ?? "")) { aggiungi("acqua_calda", u - mezzo, "Acqua calda"); aggiungi("acqua_fredda", u + mezzo, "Acqua fredda"); }
      else if (mezzo) { aggiungi("acqua", u - mezzo, "Attacco acqua"); aggiungi("acqua", u + mezzo, "Attacco acqua"); }
      else aggiungi(/wc|cassett/i.test(p.serve ?? "") ? "acqua_fredda" : "acqua", u, /wc|cassett/i.test(p.serve ?? "") ? "Acqua fredda" : "Attacco acqua");
      continue;
    }
    const tipo = PUNTI[p.tipo];
    if (tipo) { aggiungi(tipo, u, nomeBase); continue; }
    // Calorifero, scaldasalviette, attacco lavatrice: hanno un ingombro, restano col loro simbolo.
    const v = PUNTI_RILIEVO[p.tipo];
    proposte.push({
      elemento: {
        id: id(), tipo: p.tipo, posizione: puntoSullaParete(parete, u, v.profondita / 2), rotazione: gradi(parete), larghezza: v.larghezza, profondita: v.profondita,
        quotaDaPavimento: quota ?? v.quota, localeId, stato: "nuovo", origine, ...misure,
      },
      nome: `${nomeBase}${dove}`, u: r1(u), z: quota ?? null, stimata, nota: p.nota, giaPresente: nelLocale.has(p.tipo),
    });
  }

  for (const e of lettura.elementi) {
    const v = INGOMBRI[e.tipo], nome = e.etichetta ?? e.tipo.replace(/_/g, " ");
    if (!v) {
      // Un oggetto che non si riconosce (spesso il nome di un prodotto, «MAREA») non sparisce in silenzio.
      if (e.tipo === "altro") { if (e.etichetta) scartati.push(`${nome}: non capisco che oggetto è, se serve disegnalo a mano.`); }
      else if (!["finestra", "porta"].includes(e.tipo)) scartati.push(`${nome}: non ha un simbolo in pianta, resta da disegnare a mano.`);
      continue;
    }
    if (e.x_cm === null || e.larghezza_cm === null || e.larghezza_cm <= 0) { scartati.push(`${nome}: mancano posizione o larghezza.`); continue; }
    const centro = uDi("sinistra", null, e.x_cm + e.larghezza_cm / 2, e.origine.x === "da_documento");
    if (centro === null || centro < 0 || centro > parete.lunghezza) { scartati.push(`${nome}: cade fuori dalla parete.`); continue; }
    const base = e.y_cm ?? 0, alto = e.altezza_cm ?? undefined;
    if (centro - e.larghezza_cm / 2 < 0 || centro + e.larghezza_cm / 2 > parete.lunghezza || base + (alto ?? 0) > parete.altezza) {
      scartati.push(`${nome}: ingombro fuori dalla parete.`);
      continue;
    }
    const stimata = Object.values(e.origine).some(o => o === "stimata");
    proposte.push({
      elemento: {
        id: id(), tipo: v.tipo, posizione: puntoSullaParete(parete, centro, v.profondita / 2), rotazione: gradi(parete), larghezza: e.larghezza_cm, profondita: v.profondita,
        ...(alto !== undefined ? { altezza: v.cima ? r1(base + alto) : alto } : {}), ...(e.y_cm !== null && base > 0 ? { quotaDaPavimento: base } : {}),
        ...(e.tipo === "mobile_lavabo" ? { etichetta: conProdotto("Mobile lavabo", e.etichetta) } : {}), ...(v.tipo === "lavabo" && base > 0 ? { modello: "sospeso" } : {}),
        origineMisure: { posizione: e.origine.x, larghezza: e.origine.larghezza, profondita: "stimata",
          altezza: e.origine.y === "stimata" ? "stimata" : e.origine.altezza },
        localeId, stato: "nuovo", origine: stimata ? "stimata" : "da_documento",
      },
      nome, u: r1(centro), z: e.y_cm, stimata, nota: null, giaPresente: nelLocale.has(v.tipo),
    });
  }

  return {
    proposte, scartati,
    scartoLarghezzaCm: letta !== null && daDocumento ? r1(letta - parete.lunghezza) : null,
    altezzaRivestimentoCm: lettura.parete.origine.rivestimento === "da_documento" ? lettura.parete.altezza_rivestimento_cm : null,
  };
}

/** La parete del locale che più somiglia a quella del foglio, per lunghezza; null se nessuna è entro 8 cm. */
export function pareteDelFoglio(lettura: LetturaProspetto, pareti: readonly PareteLocale[]): PareteLocale | null {
  const l = lettura.parete.larghezza_cm;
  if (l === null) return null;
  const vicina = [...pareti].sort((a, b) => Math.abs(a.lunghezza - l) - Math.abs(b.lunghezza - l))[0];
  return vicina && Math.abs(vicina.lunghezza - l) <= 8 ? vicina : null;
}

/** «Mobile lavabo · MAREA»: resta il nome commerciale scritto in maiuscolo, non la finitura («finitura rovere»). */
function conProdotto(base: string, scritta: string | null): string {
  const nome = scritta?.match(/\b[A-ZÀ-Ý][A-ZÀ-Ý0-9-]{2,}(?:\s+[A-ZÀ-Ý0-9][A-ZÀ-Ý0-9-]*)*\b/)?.[0];
  return nome ? `${base} · ${nome}`.slice(0, 40) : base;
}
