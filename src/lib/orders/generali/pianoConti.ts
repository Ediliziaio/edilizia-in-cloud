// src/lib/orders/generali/pianoConti.ts
// I conti del piano economico della commessa generale (piano, §B «previsto → reale → a finire»).
// Solo numeri, senza React né database: le righe del reale arrivano già abbinate alle voci
// da `commessa_generale_piano_reale` (la regola dell'abbinamento sta in SQL, la stessa che
// usa la fotografia di fine mese).
//
// Le parole, una per concetto:
//   previsto     l'importo della voce nella versione che si guarda;
//   fatturato    quanto è già registrato (costi delle commesse, fatture emesse), a oggi:
//                nel codice è `reale`, sullo schermo «Fatturato»;
//   pagato       quanto del fatturato è già uscito (costi) o entrato (ricavi: «Incassato»);
//   da pagare    fatturato − pagato, mai sotto zero (sui ricavi: «Da incassare»);
//   a finire     quanto manca: scritto a mano, oppure previsto − fatturato, mai sotto zero;
//   stima finale fatturato + a finire;
//   differenza   stima finale − previsto (sui costi, positivo è male; sui ricavi è bene):
//                nel codice è `scostamento`, sullo schermo «Differenza sul previsto».
// A finire e stima finale si contano sul FATTURATO, non sul pagato: uno sforamento si vede
// quando arriva la fattura, non quando parte il bonifico.
// Gli investitori usano `calcolaPianoEconomico` e poi `numeriPerInvestitori`.
import {
  CATEGORIE_CANTIERE, CATEGORIE_PIANO, CHIAVI_REALI, aggiungiMesi,
  type CategoriaPiano, type TipoVoce,
} from "@/lib/orders/generali/pianoCategorie";
import { dividiAlCentesimo, ripartisciCostiComuni, type Ripartizione, type DatiUnita, type CriterioScelto, type FigliaRipartizione } from "./ripartoOperazione";
import { usciteCalendario, type DateUscite } from "./usciteCalendario";
import { stimaMancante } from "./budgetCompletezza";

/** «2027-03». */
export type Mese = string;

export interface VocePiano {
  id: string;
  tipo: TipoVoce;
  categoria: CategoriaPiano;
  descrizione: string;
  importo: number;
  mese: Mese | null;
  durataMesi: number;
  figliaId: string | null;
  /** Categorie di costo dell'azienda (normalizzate) agganciate a mano. */
  categorieCosto: string[];
  /** A finire scritto a mano; null = calcolato. */
  aFinire: number | null;
  nota: string | null;
  ordine: number;
  /** La voce dell'approvato da cui questa è copiata. */
  origineId: string | null;
  /** Segnata a mano: ancora provvisoria o definitiva; null/assente = non indicato (vedi coloriVoce.ts). */
  stato?: "provvisoria" | "definitiva" | null;
  /** Aliquota IVA in percento; null = non indicata. Serve solo alla vista «Con IVA» (pianoIva.ts). */
  aliquotaIva?: number | null;
}

export interface RigaReale {
  id: string;
  fonte: string;
  rifId: string | null;
  orderId: string;
  data: string | null;
  tipo: TipoVoce;
  chiave: string;
  categoria: string | null;
  descrizione: string;
  importo: number;
  /** La voce che la raccoglie; null = fuori piano. */
  voceId: string | null;
  /** Quanto della riga è già pagato (costi) o incassato (ricavi); lo mette `applicaPagamenti`. */
  pagato?: number;
  /** La data dell'ultimo pagamento o incasso, se si conosce. */
  pagatoIl?: string | null;
  uscitaAttesa?: boolean;
}

/** Una riga di `commessa_generale_piano_pagato`: quanto è pagato di una riga del reale, per id. */
export interface PagamentoRiga { rigaId: string; fonte: string; tipo: TipoVoce; data: string | null; importo: number }

/**
 * Le righe che non hanno un pagamento da seguire: ore (stipendi), materiale già in magazzino,
 * rimborsi, errori, rettifiche, interessi già addebitati. Contano come già pagate, così «da
 * pagare» resta il debito verso fornitori, squadre e venditori.
 */
export const FONTI_SENZA_PAGAMENTO: ReadonlySet<string> = new Set(["ore", "magazzino", "rimborsi_km", "errore", "rettifica", "debito"]);

/** Da pagare (o da incassare) di un importo: fatturato − pagato, mai sotto zero. */
export const daPagareDi = (fatturato: number, pagato: number) => Math.max(0, Math.round((fatturato - pagato) * 100) / 100);

/**
 * Mette su ogni riga del reale quanto è pagato. Il pagato di un costo non supera mai la riga.
 * `anticipi` sono gli incassi che non hanno ancora una riga: caparre e acconti di unità non
 * rogitate (il ricavo arriva col rogito, i soldi sono già entrati).
 */
export function applicaPagamenti(righe: RigaReale[], pagamenti: PagamentoRiga[]): { righe: RigaReale[]; anticipi: number } {
  const perId = new Map<string, { importo: number; data: string | null }>();
  for (const p of pagamenti) {
    const prima = perId.get(p.rigaId);
    perId.set(p.rigaId, {
      importo: (prima?.importo ?? 0) + p.importo,
      data: [prima?.data ?? null, p.data].filter((d): d is string => !!d).sort().pop() ?? null,
    });
  }
  const ids = new Set(righe.map((r) => r.id));
  const con = righe.map((r): RigaReale => {
    if (FONTI_SENZA_PAGAMENTO.has(r.fonte)) return { ...r, pagato: r.importo, pagatoIl: r.data };
    const p = perId.get(r.id);
    const grezzo = Math.round((p?.importo ?? 0) * 100) / 100;
    const pagato = r.tipo === "costo" && r.importo > 0 ? Math.min(r.importo, Math.max(0, grezzo)) : grezzo;
    return { ...r, pagato, pagatoIl: pagato !== 0 ? p?.data ?? null : null };
  });
  const anticipi = pagamenti
    .filter((p) => p.tipo === "ricavo" && p.fonte === "rogito" && !ids.has(p.rigaId))
    .reduce((t, p) => t + p.importo, 0);
  return { righe: con, anticipi: Math.round(anticipi * 100) / 100 };
}

export interface Incasso { fatturaId: string; data: string | null; importo: number }
export interface ScadenzaIncassoPiano { mese: Mese | null; peso: number }

export const arrotonda = (n: number) => Math.round(n * 100) / 100;
const somma = (valori: number[]) => arrotonda(valori.reduce((t, v) => t + v, 0));

/** Il mese di una data «2027-03-15» → «2027-03»; senza data, il mese di riferimento. */
export const meseDi = (data: string | null | undefined, ripiego: Mese): Mese =>
  data && /^\d{4}-\d{2}/.test(data) ? data.slice(0, 7) : ripiego;

/** Quanti mesi da `da` ad `a` (stesso mese = 0). */
export function distanzaMesi(da: Mese, a: Mese): number {
  const [aa, am] = da.split("-").map(Number);
  const [ba, bm] = a.split("-").map(Number);
  return (ba - aa) * 12 + (bm - am);
}

/** Divide un importo su `durata` mesi da `mese`, al centesimo: la somma torna sempre. */
export function distribuisci(importo: number, mese: Mese, durata: number): { mese: Mese; importo: number }[] {
  const n = Math.max(1, Math.round(durata));
  const centesimi = Math.round(importo * 100);
  const base = Math.trunc(centesimi / n);
  const resto = centesimi - base * n;
  return Array.from({ length: n }, (_, i) => ({
    mese: aggiungiMesi(mese, i),
    importo: (base + (i < Math.abs(resto) ? Math.sign(resto) : 0)) / 100,
  }));
}

/** A finire di una voce: quello scritto a mano, altrimenti previsto − reale, mai sotto zero. */
export function aFinireVoce(previsto: number, reale: number, manuale: number | null): number {
  if (manuale !== null && Number.isFinite(manuale)) return arrotonda(Math.max(0, manuale));
  return arrotonda(Math.max(0, previsto - reale));
}

// ── Confronto per voce ─────────────────────────────────────────────────────

export interface RigaConfronto {
  /** id della voce, oppure «fuori:costo:materiali». */
  chiave: string;
  voce: VocePiano | null;
  tipo: TipoVoce;
  etichetta: string;
  /** Categoria della voce; per le righe fuori piano, la parola del reale. */
  categoria: string;
  previsto: number;
  /** L'importo nell'approvato (confronto da una revisione); null = voce nuova o nessun approvato. */
  approvato: number | null;
  /** Il fatturato: quanto è registrato a oggi. */
  reale: number;
  /** Quanto del fatturato è pagato (costi) o incassato (ricavi). */
  pagato: number;
  /** Fatturato − pagato, mai sotto zero. */
  daPagare: number;
  aFinire: number;
  aFinireManuale: boolean;
  stima: number;
  scostamento: number;
  righe: RigaReale[];
  /** Vista «Con IVA» (pianoIva.ts): la stessa riga senza IVA, su cui si decidono i colori. */
  netto?: RigaConfronto;
  /** Vista «Con IVA»: l'aliquota usata per previsto e a finire; null = non indicata. */
  aliquota?: number | null;
  /** Vista «Con IVA»: la voce ha importi da stimare ma nessuna aliquota, quindi lordo = netto. */
  ivaMancante?: boolean;
}

export interface TotaliColonne {
  previsto: number;
  approvato: number | null;
  reale: number;
  /** Pagato (costi), incassato (ricavi); sul margine incassato − pagato: la cassa netta a oggi. */
  pagato: number;
  /** Da pagare (costi), da incassare (ricavi); sul margine da incassare − da pagare. */
  daPagare: number;
  aFinire: number;
  stima: number;
  scostamento: number;
}

export interface Confronto {
  ricavi: RigaConfronto[];
  costi: RigaConfronto[];
  /** Caparre e acconti incassati su unità non ancora rogitate: già nel totale incassato. */
  anticipi?: number;
  totali: { ricavi: TotaliColonne; costi: TotaliColonne; margine: TotaliColonne };
  /** Voci dell'approvato che nella revisione non ci sono più. */
  vociTolte: VocePiano[];
}

export interface Rettifiche {
  /**
   * Operazione chiusa (20290402110000): niente più «a finire», la stima finale è il registrato,
   * anche dove l'a finire era scritto a mano.
   */
  chiusa?: boolean;
  /** Ricavi a finire: −x% (prezzo più basso di quanto previsto). */
  prezzoPct?: number;
  unita?: ReadonlyMap<string, DatiUnita> | null;
  /** Costi a finire: +y%. */
  costiPct?: number;
}

function totaliDi(righe: RigaConfronto[], approvato: number | null): TotaliColonne {
  const previsto = somma(righe.map((r) => r.previsto));
  const stima = somma(righe.map((r) => r.stima));
  return {
    previsto,
    approvato,
    reale: somma(righe.map((r) => r.reale)),
    pagato: somma(righe.map((r) => r.pagato)),
    daPagare: somma(righe.map((r) => r.daPagare)),
    aFinire: somma(righe.map((r) => r.aFinire)),
    stima,
    scostamento: arrotonda(stima - previsto),
  };
}

/**
 * Previsto · reale · a finire · stima finale · scostamento, voce per voce e in totale.
 * Le righe del reale che nessuna voce raccoglie diventano righe «fuori piano», una per
 * parola del reale: sono contate, così i totali tornano con le commesse.
 */
export function confrontoVoci(
  voci: VocePiano[],
  righe: RigaReale[],
  approvate: VocePiano[] | null = null,
  rettifiche: Rettifiche = {},
  anticipi = 0,
): Confronto {
  const perVoce = new Map<string, RigaReale[]>();
  const fuori = new Map<string, RigaReale[]>();
  const idVoci = new Set(voci.map((v) => v.id));
  for (const r of righe) {
    if (r.voceId && idVoci.has(r.voceId)) {
      perVoce.set(r.voceId, [...(perVoce.get(r.voceId) ?? []), r]);
    } else {
      const k = `fuori:${r.tipo}:${r.chiave}`;
      fuori.set(k, [...(fuori.get(k) ?? []), r]);
    }
  }
  const approvatePerId = new Map((approvate ?? []).map((a) => [a.id, a]));
  const fattore = (voce: VocePiano) => {
    if (voce.tipo === "costo") return 1 + (rettifiche.costiPct ?? 0) / 100;
    const stato = voce.figliaId ? rettifiche.unita?.get(voce.figliaId)?.statoVendita : null;
    if (voce.categoria === "vendite" && (stato === "compromesso" || stato === "rogitata")) return 1;
    return 1 - (rettifiche.prezzoPct ?? 0) / 100;
  };

  const vendite = new Map<string, number>();
  for (const v of voci) {
    if (v.tipo === "ricavo" && v.categoria === "vendite" && v.figliaId)
      vendite.set(v.figliaId, (vendite.get(v.figliaId) ?? 0) + 1);
  }
  const dalleVoci: RigaConfronto[] = [...voci]
    .sort((a, b) => a.ordine - b.ordine)
    .map((v): RigaConfronto => {
      const sue = perVoce.get(v.id) ?? [];
      const reale = somma(sue.map((r) => r.importo));
      const pagato = somma(sue.map((r) => r.pagato ?? 0));
      // Uno sconto definitivo al rogito non è un ricavo ancora da realizzare.
      const conclusa = v.tipo === "ricavo" && v.categoria === "vendite" && v.figliaId &&
        vendite.get(v.figliaId) === 1 && rettifiche.unita?.get(v.figliaId)?.statoVendita === "rogitata" &&
        reale > 0 && v.aFinire == null;
      const aFinire = rettifiche.chiusa || conclusa ? 0 : arrotonda(aFinireVoce(v.importo, reale, v.aFinire) * fattore(v));
      const stima = arrotonda(reale + aFinire);
      const origine = approvate ? approvatePerId.get(v.origineId ?? "") ?? approvatePerId.get(v.id) ?? null : null;
      return {
        chiave: v.id,
        voce: v,
        tipo: v.tipo,
        etichetta: v.descrizione || CATEGORIE_PIANO[v.categoria]?.nome || "Voce",
        categoria: v.categoria,
        previsto: arrotonda(v.importo),
        approvato: origine ? arrotonda(origine.importo) : null,
        reale,
        pagato,
        daPagare: daPagareDi(reale, pagato),
        aFinire,
        aFinireManuale: v.aFinire !== null,
        stima,
        scostamento: arrotonda(stima - v.importo),
        righe: sue,
      };
    });

  const fuoriPiano: RigaConfronto[] = [...fuori.entries()]
    .map(([chiave, sue]): RigaConfronto => {
      const reale = somma(sue.map((r) => r.importo));
      const pagato = somma(sue.map((r) => r.pagato ?? 0));
      const parola = sue[0].chiave;
      return {
        chiave,
        voce: null,
        tipo: sue[0].tipo,
        etichetta: `Fuori piano · ${CHIAVI_REALI[parola] ?? parola}`,
        categoria: parola,
        previsto: 0,
        approvato: null,
        reale,
        pagato,
        daPagare: daPagareDi(reale, pagato),
        aFinire: 0,
        aFinireManuale: false,
        stima: reale,
        scostamento: reale,
        righe: sue,
      };
    })
    .sort((a, b) => Math.abs(b.reale) - Math.abs(a.reale));

  const tutte = [...dalleVoci, ...fuoriPiano];
  const ricavi = tutte.filter((r) => r.tipo === "ricavo");
  const costi = tutte.filter((r) => r.tipo === "costo");
  const totApprovato = (tipo: TipoVoce) =>
    approvate ? somma(approvate.filter((a) => a.tipo === tipo).map((a) => a.importo)) : null;
  const tRicavi0 = totaliDi(ricavi, totApprovato("ricavo"));
  const tRicavi = anticipi ? { ...tRicavi0, pagato: arrotonda(tRicavi0.pagato + anticipi) } : tRicavi0;
  const tCosti = totaliDi(costi, totApprovato("costo"));
  const margine: TotaliColonne = {
    previsto: arrotonda(tRicavi.previsto - tCosti.previsto),
    approvato: tRicavi.approvato !== null && tCosti.approvato !== null ? arrotonda(tRicavi.approvato - tCosti.approvato) : null,
    reale: arrotonda(tRicavi.reale - tCosti.reale),
    pagato: arrotonda(tRicavi.pagato - tCosti.pagato),
    daPagare: arrotonda(tRicavi.daPagare - tCosti.daPagare),
    aFinire: arrotonda(tRicavi.aFinire - tCosti.aFinire),
    stima: arrotonda(tRicavi.stima - tCosti.stima),
    scostamento: arrotonda(tRicavi.scostamento - tCosti.scostamento),
  };
  const copiate = new Set(voci.map((v) => v.origineId).filter(Boolean));
  const vociTolte = (approvate ?? []).filter((a) => !copiate.has(a.id) && !idVoci.has(a.id));
  return { ricavi, costi, ...(anticipi ? { anticipi } : {}), totali: { ricavi: tRicavi, costi: tCosti, margine }, vociTolte };
}

// ── Flusso di cassa ────────────────────────────────────────────────────────

export interface PartitaCassa {
  scadenzaStimata?: boolean;
  etichetta: string;
  tipo: TipoVoce;
  importo: number;
  origine: "previsto" | "reale" | "a_finire" | "da_incassare";
}

export interface MeseCassa {
  mese: Mese;
  entrate: number;
  uscite: number;
  netto: number;
  cumulato: number;
  /** Il mese è prima di quello di oggi: solo reale. */
  passato: boolean;
  partite: PartitaCassa[];
}

/** Mette in fila i mesi, dal primo all'ultimo senza buchi, e fa il cumulato. */
export function serieMensile(partite: { mese: Mese; partita: PartitaCassa }[], oggi: Mese): MeseCassa[] {
  if (partite.length === 0) return [];
  const mesi = partite.map((p) => p.mese).sort();
  const primo = mesi[0];
  const quanti = distanzaMesi(primo, mesi[mesi.length - 1]) + 1;
  const perMese = new Map<Mese, PartitaCassa[]>();
  for (const p of partite) perMese.set(p.mese, [...(perMese.get(p.mese) ?? []), p.partita]);
  let cumulato = 0;
  return Array.from({ length: quanti }, (_, i) => {
    const mese = aggiungiMesi(primo, i);
    const sue = perMese.get(mese) ?? [];
    const entrate = somma(sue.filter((p) => p.tipo === "ricavo").map((p) => p.importo));
    const uscite = somma(sue.filter((p) => p.tipo === "costo").map((p) => p.importo));
    const netto = arrotonda(entrate - uscite);
    cumulato = arrotonda(cumulato + netto);
    return { mese, entrate, uscite, netto, cumulato, passato: mese < oggi, partite: sue };
  });
}

/** Il flusso del piano com'è scritto: ogni voce col suo mese, divisa sulla sua durata. Le voci senza mese non entrano. */
export function flussoPrevisto(voci: VocePiano[], oggi: Mese): MeseCassa[] {
  const partite = voci
    .filter((v) => v.mese && v.importo !== 0)
    .flatMap((v) => distribuisci(v.importo, v.mese!, v.durataMesi).map((q) => ({
      mese: q.mese,
      partita: { etichetta: v.descrizione || CATEGORIE_PIANO[v.categoria].nome, tipo: v.tipo, importo: q.importo, origine: "previsto" as const },
    })));
  return serieMensile(partite, oggi);
}

export interface OpzioniStima {
  /** Gli incassi che mancano arrivano n mesi dopo il previsto. */
  ritardoMesi?: number;
  unita?: ReadonlyMap<string, DatiUnita> | null;
  scadenzeIncasso?: ReadonlyMap<string, readonly ScadenzaIncassoPiano[]>;
  mesiRivisti?: ReadonlySet<string>;
}

/**
 * Il flusso della stima: il reale nei mesi in cui è avvenuto (costi alla data della spesa,
 * ricavi alla data dell'incasso), le fatture aperte alle scadenze note e
 * l'a finire di ogni voce sui suoi mesi che non sono ancora passati (se sono tutti passati,
 * in questo mese). Gli anticipi incassati oltre il fatturato riducono i primi
 * incassi a finire: non sono un ricavo aggiuntivo. Le voci senza mese non entrano.
 */
export function flussoStima(
  confronto: Confronto,
  righe: RigaReale[],
  incassi: Incasso[],
  oggi: Mese,
  opzioni: OpzioniStima = {},
): MeseCassa[] {
  const partite: { mese: Mese; partita: PartitaCassa; unitaId?: string | null }[] = [];
  for (const r of righe.filter((x) => x.tipo === "costo")) {
    partite.push({ mese: meseDi(r.data, oggi), partita: { etichetta: r.descrizione, tipo: "costo", importo: r.importo, origine: r.uscitaAttesa ? "a_finire" : "reale" } });
  }
  for (const i of incassi) {
    partite.push({ mese: meseDi(i.data, oggi), partita: { etichetta: "Incasso", tipo: "ricavo", importo: i.importo, origine: "reale" } });
  }
  const fatturato = somma(righe.filter((x) => x.tipo === "ricavo").map((x) => x.importo));
  const daIncassare = arrotonda(fatturato - somma(incassi.map((i) => i.importo)));
  const ritardoIncassi = opzioni.ritardoMesi ?? 0;
  const prossimoMese = aggiungiMesi(oggi, 1);
  const pagatoPerFattura = new Map<string, number>();
  for (const i of incassi) pagatoPerFattura.set(i.fatturaId, (pagatoPerFattura.get(i.fatturaId) ?? 0) + i.importo);
  let incassiConScadenza = 0;
  for (const r of righe) {
    if (r.tipo !== "ricavo" || r.fonte !== "fattura" || !r.rifId) continue;
    if (r.importo <= 0) continue;
    const scadenzeNote = opzioni.scadenzeIncasso?.get(r.rifId);
    const scadenze = scadenzeNote?.length ? scadenzeNote : [{ mese: null, peso: 1 }];
    const residuo = Math.max(0, arrotonda(r.importo - (pagatoPerFattura.get(r.rifId) ?? 0)));
    const importi = dividiAlCentesimo(residuo, scadenze.map(s => s.peso));
    for (const [index, scadenza] of scadenze.entries()) {
      const importo = importi[index];
      if (!importo) continue;
      const mese = scadenza.mese ? (scadenza.mese < oggi ? oggi : scadenza.mese) : prossimoMese;
      incassiConScadenza += importo;
      partite.push({
        mese: aggiungiMesi(mese, ritardoIncassi),
        partita: { ...(!scadenza.mese && {scadenzaStimata:true}), etichetta: scadenza.mese ? r.descrizione : `${r.descrizione} · scadenza stimata`, tipo: "ricavo", importo, origine: "da_incassare" },
      });
    }
  }
  const residuoSenzaScadenza = arrotonda(daIncassare - incassiConScadenza);
  if (residuoSenzaScadenza > 0) {
    partite.push({
      mese: aggiungiMesi(prossimoMese, ritardoIncassi),
      partita: { scadenzaStimata:true, etichetta: "Fatture da incassare · scadenza stimata", tipo: "ricavo", importo: residuoSenzaScadenza, origine: "da_incassare" },
    });
  }
  const venditePerUnita = new Map<string, number>();
  for (const { voce } of confronto.ricavi) {
    if (voce?.categoria === "vendite" && voce.figliaId && voce.importo > 0) {
      venditePerUnita.set(voce.figliaId, (venditePerUnita.get(voce.figliaId) ?? 0) + 1);
    }
  }
  for (const r of [...confronto.ricavi, ...confronto.costi]) {
    const v = r.voce;
    if (!v || !v.mese || r.aFinire === 0) continue;
    // Una vendita ripartita su più righe o mesi ha già un proprio calendario.
    const rogito = v.tipo === "ricavo" && v.categoria === "vendite" && v.durataMesi === 1
      && v.figliaId && venditePerUnita.get(v.figliaId) === 1 && !opzioni.mesiRivisti?.has(v.id)
      ? opzioni.unita?.get(v.figliaId)?.meseRogito
      : null;
    const meseVoce = rogito ?? v.mese;
    const finestra = Array.from({ length: Math.max(1, v.durataMesi) }, (_, i) => aggiungiMesi(meseVoce, i));
    const future = finestra.filter((m) => m >= oggi);
    const ritardo = v.tipo === "ricavo" ? ritardoIncassi : 0;
    const inizio = aggiungiMesi(future[0] ?? oggi, ritardo);
    for (const q of distribuisci(r.aFinire, inizio, future.length || 1)) {
      partite.push({
        mese: q.mese,
        unitaId: v.categoria === "vendite" ? v.figliaId : null,
        partita: { etichetta: rogito ? `${r.etichetta} · rogito previsto` : r.etichetta, tipo: v.tipo, importo: q.importo, origine: "a_finire" },
      });
    }
  }
  // Caparre e acconti riducono prima il saldo della propria unità; per gli
  // incassi storici senza collegamento si conserva la compensazione per data.
  const incassiPerId = new Map(incassi.map((i) => [i.fatturaId, i.importo]));
  const anticipiUnita = new Map<string, number>();
  for (const [id, unita] of opzioni.unita ?? []) {
    anticipiUnita.set(id, Math.max(0, Math.round(somma((unita.incassiIds ?? []).map(id => incassiPerId.get(id) ?? 0)) * 100)));
  }
  let anticipo = Math.max(0, Math.round(-residuoSenzaScadenza * 100));
  const ricaviAFinire = partite
    .filter((p) => p.partita.tipo === "ricavo" && p.partita.origine === "a_finire" && p.partita.importo > 0)
    .sort((a, b) => a.mese.localeCompare(b.mese) || a.partita.etichetta.localeCompare(b.partita.etichetta));
  const compensa = (p: (typeof partite)[number], disponibile: number) => {
    const centesimi = Math.round(p.partita.importo * 100);
    const compensato = Math.min(anticipo, centesimi, disponibile);
    p.partita.importo = (centesimi - compensato) / 100;
    anticipo -= compensato;
    return compensato;
  };
  for (const p of ricaviAFinire) {
    if (anticipo === 0) break;
    const disponibile = p.unitaId ? anticipiUnita.get(p.unitaId) ?? 0 : 0;
    if (p.unitaId && disponibile) anticipiUnita.set(p.unitaId, disponibile - compensa(p, disponibile));
  }
  for (const p of ricaviAFinire) {
    if (anticipo === 0) break;
    compensa(p, anticipo);
  }
  return serieMensile(partite, oggi);
}

/** Il punto più basso della cassa cumulata: quanto capitale serve al massimo, e quando. */
export function capitaleMassimo(serie: MeseCassa[]): { importo: number; mese: Mese | null } {
  let minimo = 0;
  let mese: Mese | null = null;
  for (const m of serie) {
    if (m.cumulato < minimo) {
      minimo = m.cumulato;
      mese = m.mese;
    }
  }
  return { importo: Math.max(0, arrotonda(-minimo)), mese };
}

/** Il capitale investito a oggi: costi registrati meno incassi, mai sotto zero (stessa regola della fotografia). */
export function capitaleInvestitoOggi(righe: RigaReale[], incassi: Incasso[]): number {
  const costi = somma(righe.filter((r) => r.tipo === "costo").map((r) => r.importo));
  return arrotonda(Math.max(0, costi - somma(incassi.map((i) => i.importo))));
}

// ── Rendimento ─────────────────────────────────────────────────────────────

/** Valore attuale dei flussi mensili al tasso mensile r. */
export function valoreAttuale(flussi: number[], r: number): number {
  return flussi.reduce((t, f, i) => t + f / Math.pow(1 + r, i), 0);
}

/**
 * TIR mensile: il tasso che azzera il valore attuale. Null se i flussi non cambiano mai segno
 * (nessun investimento o nessun ritorno) o se non si trova un tasso sensato.
 *
 * Il tasso si cerca partendo da zero e allargandosi verso l'alto e verso il basso: il primo
 * cambio di segno è il tasso più vicino a zero. Cercarlo solo fra -99,99% e il massimo non
 * basta: con un costo dopo l'ultimo incasso (flussi -, +, -) il valore attuale ha lo stesso
 * segno ai due estremi, anche se il tasso c'è, e il TIR usciva «—».
 */
export function tirMensile(flussi: number[]): number | null {
  if (!flussi.some((f) => f < 0) || !flussi.some((f) => f > 0)) return null;
  const va = (r: number) => valoreAttuale(flussi, r);
  if (va(0) === 0) return 0;
  const passi: number[] = [];
  for (let d = 0.0005; d < 1e4; d *= 1.2) passi.push(d);
  const verso = (segno: 1 | -1) => [0, ...passi.map((d) => (segno === 1 ? d : -Math.min(d, 0.9999)))]
    .filter((r, i, a) => i === 0 || r !== a[i - 1]);
  const su = verso(1);
  const giu = verso(-1);
  for (let i = 1; i < Math.max(su.length, giu.length); i++) {
    for (const lato of [su, giu]) {
      if (i >= lato.length) continue;
      const a = lato[i - 1];
      const b = lato[i];
      const va1 = va(a);
      const vb = va(b);
      if (!Number.isFinite(va1) || !Number.isFinite(vb)) continue;
      if (vb === 0) return b;
      if (Math.sign(va1) !== Math.sign(vb)) return bisezione(va, Math.min(a, b), Math.max(a, b));
    }
  }
  return null;
}

function bisezione(f: (r: number) => number, basso: number, alto: number): number {
  let vBasso = f(basso);
  for (let i = 0; i < 300 && alto - basso > 1e-12; i++) {
    const medio = (basso + alto) / 2;
    const vMedio = f(medio);
    if (vMedio === 0) return medio;
    if (Math.sign(vMedio) === Math.sign(vBasso)) {
      basso = medio;
      vBasso = vMedio;
    } else {
      alto = medio;
    }
  }
  return (basso + alto) / 2;
}

/** TIR annuo (rendimento annuo composto) dai flussi mensili. */
export function tirAnnuo(flussi: number[]): number | null {
  const r = tirMensile(flussi);
  if (r === null) return null;
  const annuo = Math.pow(1 + r, 12) - 1;
  return Number.isFinite(annuo) && Math.abs(annuo) < 1e4 ? annuo : null;
}

export interface Indicatori {
  ricavi: number;
  costi: number;
  margine: number;
  /** Margine sui ricavi. */
  marginePct: number | null;
  /** Margine sui costi: quanto rende ogni euro speso. */
  roi: number | null;
  tir: number | null;
  /** Mesi dal primo all'ultimo movimento di cassa. */
  durataMesi: number | null;
  inizio: Mese | null;
  fine: Mese | null;
  capitaleMassimo: number;
  meseCapitaleMassimo: Mese | null;
  mq: number | null;
  /** Costi di cantiere al m². */
  costoMq: number | null;
  /** Ricavi al m². */
  prezzoMq: number | null;
  /** Il prezzo medio al m² a cui i ricavi pagano tutti i costi. */
  pareggioMq: number | null;
}

export function indicatori(
  totali: { ricavi: number; costi: number; costiCantiere: number },
  serie: MeseCassa[],
  mq: number | null,
): Indicatori {
  const margine = arrotonda(totali.ricavi - totali.costi);
  const attivi = serie.filter((m) => m.entrate !== 0 || m.uscite !== 0);
  const inizio = attivi[0]?.mese ?? null;
  const fine = attivi[attivi.length - 1]?.mese ?? null;
  const daInizio = inizio ? serie.slice(serie.findIndex((m) => m.mese === inizio)) : [];
  const picco = capitaleMassimo(serie);
  const conMq = mq !== null && mq > 0 ? mq : null;
  return {
    ricavi: totali.ricavi,
    costi: totali.costi,
    margine,
    marginePct: totali.ricavi > 0 ? margine / totali.ricavi : null,
    roi: totali.costi > 0 ? margine / totali.costi : null,
    tir: tirAnnuo(daInizio.map((m) => m.netto)),
    durataMesi: inizio && fine ? distanzaMesi(inizio, fine) + 1 : null,
    inizio,
    fine,
    capitaleMassimo: picco.importo,
    meseCapitaleMassimo: picco.mese,
    mq: conMq,
    costoMq: conMq ? arrotonda(totali.costiCantiere / conMq) : null,
    prezzoMq: conMq ? arrotonda(totali.ricavi / conMq) : null,
    pareggioMq: conMq ? arrotonda(totali.costi / conMq) : null,
  };
}

// ── Costi comuni ───────────────────────────────────────────────────────────

export * from "./ripartoOperazione";

// ── Tutto insieme ──────────────────────────────────────────────────────────

export interface Scenario {
  /** Prezzi di vendita più bassi del x% (sui ricavi che mancano). */
  prezzoPct: number;
  /** Incassi che mancano n mesi più tardi. */
  ritardoMesi: number;
  /** Costi che mancano più alti del y%. */
  costiPct: number;
}

export const scenarioNeutro = (s: Scenario | null | undefined) =>
  !s || (s.prezzoPct === 0 && s.ritardoMesi === 0 && s.costiPct === 0);

export interface InputPiano {
  /** Oggi, «2026-10-30» o «2026-10». */
  oggi: string;
  generaleId: string;
  voci: VocePiano[];
  /** Le voci dell'approvato, quando si guarda una revisione. */
  approvate?: VocePiano[] | null;
  righe: RigaReale[];
  /** Quanto è pagato di ogni riga (`commessa_generale_piano_pagato`); null = non si sa ancora. */
  pagamenti?: PagamentoRiga[] | null;
  dateUscite?: DateUscite | null;
  erroreDate?: boolean;
  anomalieVarianti?: string[];
  incassi: Incasso[];
  figlie: FigliaRipartizione[];
  immobiliare?: boolean;
  /** Millesimi e m² delle unità (modulo Unità), per figlia. */
  unita?: ReadonlyMap<string, DatiUnita> | null;
  scadenzeIncasso?: ReadonlyMap<string, readonly ScadenzaIncassoPiano[]>;
  /** Il criterio scelto per i costi comuni (Modifica della generale); assente = automatico. */
  criterio?: CriterioScelto;
  scenario?: Scenario | null;
  /** Varianti accettate dagli acquirenti delle unità (varianti.ts): ricavo e costo previsto. */
  varianti?: { ricavo: number; costo: number; daCollegare?: boolean; importiMancanti?: boolean } | null;
  /** Operazione chiusa: la stima finale è il registrato, niente più «a finire». */
  chiusa?: boolean;
}

export interface PianoCalcolato {
  oggi: Mese;
  /** Operazione chiusa: stima = registrato. */
  chiusa?: boolean;
  /** Il pagato è arrivato: senza, le colonne Pagato e Da pagare non hanno un numero da mostrare. */
  pagatoNoto?: boolean;
  perDataPagamento?: boolean;
  avvisiDate?: string[];
  /** False when a positive budget row has no month: funding and timed returns are incomplete. */
  calendarioCompleto?: boolean;
  budgetCompleto?: boolean;
  confronto: Confronto;
  cassa: { previsto: MeseCassa[]; stima: MeseCassa[]; scenario: MeseCassa[] | null };
  indicatori: { previsto: Indicatori; stima: Indicatori; scenario: Indicatori | null };
  /** Stima finale con lo scenario: righe e totali. */
  confrontoScenario: Confronto | null;
  capitale: { massimoPrevisto: number; massimoStima: number; meseMassimoStima: Mese | null; investitoOggi: number };
  costiComuni: { totale: number; righe: RigaReale[]; ripartizione: Ripartizione };
  /** Cosa manca perché i numeri siano completi (voci senza mese, reale fuori piano). */
  avvisi: string[];
  mq: number | null;
}

const costiCantiere = (c: Confronto, colonna: "previsto" | "stima") =>
  somma(c.costi.filter((r) => CATEGORIE_CANTIERE.has(r.categoria)).map((r) => r[colonna]));

/** La categoria delle righe che portano nel piano le varianti accettate dagli acquirenti. */
export const CATEGORIA_VARIANTI = "varianti_acquirenti";

/**
 * Le varianti accettate dagli acquirenti non sono nel previsto (il piano non le conosceva):
 * entrano «a finire», quindi nella stima finale e nello scostamento, con una riga di ricavo e
 * una del loro costo previsto. Restano fuori dal flusso di cassa (non hanno un mese).
 */
export function conVariantiAcquirenti(c: Confronto, v: InputPiano["varianti"]): Confronto {
  if (!v || (v.ricavo === 0 && v.costo === 0)) return c;
  const riga = (tipo: TipoVoce, importo: number, etichetta: string): RigaConfronto => ({
    chiave: `${CATEGORIA_VARIANTI}:${tipo}`, voce: null, tipo, etichetta, categoria: CATEGORIA_VARIANTI,
    previsto: 0, approvato: null, reale: 0, pagato: 0, daPagare: 0, aFinire: arrotonda(importo), aFinireManuale: false,
    stima: arrotonda(importo), scostamento: arrotonda(importo), righe: [],
  });
  const piu = (t: TotaliColonne, x: number): TotaliColonne => ({
    ...t, aFinire: arrotonda(t.aFinire + x), stima: arrotonda(t.stima + x), scostamento: arrotonda(t.scostamento + x),
  });
  return {
    ...c,
    ricavi: v.ricavo !== 0 ? [...c.ricavi, riga("ricavo", v.ricavo, "Lavori extra accettati dagli acquirenti")] : c.ricavi,
    costi: v.costo !== 0 ? [...c.costi, riga("costo", v.costo, "Costo previsto dei lavori extra accettati")] : c.costi,
    totali: {
      ricavi: piu(c.totali.ricavi, v.ricavo),
      costi: piu(c.totali.costi, v.costo),
      margine: piu(c.totali.margine, v.ricavo - v.costo),
    },
  };
}

/** Tutti i numeri del piano in una chiamata: la pagina, il riquadro in Panoramica e gli investitori. */
/**
 * Le due cose che tengono il budget incompleto, dette come le dice l'elenco «Cosa manca».
 * Esportate perché la pagina del piano, che le mostra già nel riquadro del budget da completare
 * con la loro azione, le riconosca nell'elenco senza confrontare testi scritti due volte.
 */
export const avvisoStimeMancanti = (n: number) =>
  `${n} stime mancanti: budget e margine sono parziali. Completa o conferma esplicitamente gli zeri prima di approvare.`;
export const avvisoSenzaMese = (voci: Pick<VocePiano, "descrizione" | "categoria">[]) =>
  voci.length === 1
    ? `«${voci[0].descrizione || CATEGORIE_PIANO[voci[0].categoria].nome}» non ha il mese: non entra nel flusso di cassa né nel rendimento.`
    : `${voci.length} voci non hanno il mese: non entrano nel flusso di cassa né nel rendimento.`;

export function calcolaPianoEconomico(input: InputPiano): PianoCalcolato {
  const oggi = meseDi(input.oggi, input.oggi.slice(0, 7));
  const chiusa = input.chiusa === true;
  const pagatoNoto = Array.isArray(input.pagamenti);
  const conPagato = applicaPagamenti(input.righe, input.pagamenti ?? []);
  const righeReali = conPagato.righe;
  // Da chiusa le varianti non entrano più «a finire»: quello che c'era è già nel registrato.
  const confronto = conVariantiAcquirenti(confrontoVoci(input.voci, righeReali, input.approvate ?? null, { chiusa, unita: input.unita }, conPagato.anticipi), chiusa ? null : input.varianti);
  const mqTotali = (() => {
    if (!input.unita) return null;
    const valori = input.figlie.map((f) => input.unita!.get(f.id)?.mq ?? null);
    const presenti = valori.filter((v): v is number => v !== null && Number.isFinite(v) && v > 0);
    return presenti.length > 0 && presenti.length === valori.length ? somma(presenti) : null;
  })();

  const cassaPrevista = flussoPrevisto(input.voci, oggi);
  const mesiApprovati = new Map(input.approvate?.map(v => [v.id, v.mese]));
  const mesiRivisti = new Set(input.voci
    .filter(v => v.origineId && mesiApprovati.has(v.origineId) && mesiApprovati.get(v.origineId) !== v.mese)
    .map(v => v.id));
  const opzioniCassa = { unita: input.unita, scadenzeIncasso: input.scadenzeIncasso, mesiRivisti };
  const calendario = input.dateUscite ? usciteCalendario(righeReali, input.dateUscite, oggi) : null;
  const avvisiDate = calendario?.avvisi ?? [];
  if (input.anomalieVarianti?.length) avvisiDate.push("Verifica documenti e importi delle varianti · " + input.anomalieVarianti.join(", "));
  if (input.erroreDate || (input.dateUscite && !pagatoNoto)) avvisiDate.push("Pagamenti o scadenze non disponibili. Verifica le date prima di usare la previsione.");
  const flussi = calendario?.flussi ?? input.righe;
  const cassaStima = flussoStima(confronto, flussi, input.incassi, oggi, opzioniCassa);
  if (input.dateUscite) {
    if (input.incassi.some(i => i.importo !== 0 && !i.data)) avvisiDate.push("Completa le date degli incassi registrati.");
    if (cassaStima.some(m => m.partite.some(p => p.scadenzaStimata)))
      avvisiDate.push("Completa le scadenze degli incassi residui per calcolare il fabbisogno.");
  }
  const indPrevisto = indicatori(
    { ricavi: confronto.totali.ricavi.previsto, costi: confronto.totali.costi.previsto, costiCantiere: costiCantiere(confronto, "previsto") },
    cassaPrevista, mqTotali,
  );
  const indStima = indicatori(
    { ricavi: confronto.totali.ricavi.stima, costi: confronto.totali.costi.stima, costiCantiere: costiCantiere(confronto, "stima") },
    cassaStima, mqTotali,
  );

  let confrontoScenario: Confronto | null = null;
  let cassaScenario: MeseCassa[] | null = null;
  let indScenario: Indicatori | null = null;
  if (!scenarioNeutro(input.scenario)) {
    const s = input.scenario!;
    confrontoScenario = conVariantiAcquirenti(
      confrontoVoci(input.voci, righeReali, input.approvate ?? null, { prezzoPct: s.prezzoPct, costiPct: s.costiPct, unita: input.unita, chiusa }, conPagato.anticipi),
      chiusa ? null : input.varianti,
    );
    cassaScenario = flussoStima(confrontoScenario, flussi, input.incassi, oggi, { ...opzioniCassa, ritardoMesi: s.ritardoMesi });
    indScenario = indicatori(
      {
        ricavi: confrontoScenario.totali.ricavi.stima,
        costi: confrontoScenario.totali.costi.stima,
        costiCantiere: costiCantiere(confrontoScenario, "stima"),
      },
      cassaScenario, mqTotali,
    );
  }

  const righeComuni = righeReali.filter((r) => r.tipo === "costo" && r.orderId === input.generaleId);
  const totaleComuni = somma(righeComuni.map((r) => r.importo));

  const avvisi: string[] = [...avvisiDate];
  if (input.unita && mqTotali === null && input.figlie.length) {
    const mancanti = input.figlie.filter(f => (input.unita?.get(f.id)?.mq ?? 0) <= 0);
    avvisi.push(`Superfici mancanti per ${mancanti.length} unità su ${input.figlie.length}. Completa i m² in Unità e vendite per calcolare i valori al m².`);
  }
  const senzaStima = input.voci.filter(stimaMancante);
  if (senzaStima.length) avvisi.push(avvisoStimeMancanti(senzaStima.length));
  const senzaMese = input.voci.filter((v) => !v.mese && v.importo > 0);
  if (senzaMese.length > 0) avvisi.push(avvisoSenzaMese(senzaMese));
  const fuori = [...confronto.costi, ...confronto.ricavi].filter((r) => r.voce === null && r.categoria !== CATEGORIA_VARIANTI);
  if (fuori.length > 0) {
    const tot = somma(fuori.map((r) => Math.abs(r.reale)));
    avvisi.push(`${fuori.length === 1 ? "Una parte" : `${fuori.length} parti`} del reale (${tot.toLocaleString("it-IT", { maximumFractionDigits: 0 })} €) non ha una voce nel piano: aggiungila o aggancia la categoria a una voce.`);
  }

  const extra = !chiusa && input.varianti;
  const daCollegare = !!extra && (extra.daCollegare || extra.ricavo !== 0 || extra.costo !== 0);
  if (extra && extra.importiMancanti) avvisi.push("Verifica gli importi mancanti e i collegamenti delle varianti accettate.");
  if (daCollegare && extra) {
    avvisi.push("Varianti fuori calendario · ricavi " + extra.ricavo.toLocaleString("it-IT") + " €, costi " +
      extra.costo.toLocaleString("it-IT") + " €. Collega le varianti alle voci datate del piano per calcolare cassa e rendimenti.");
  }
  const picco = capitaleMassimo(cassaStima);
  return {
    oggi,
    // Da chiusa i numeri sono definitivi: le stime mancanti non contano più.
    calendarioCompleto: !avvisiDate.length && (chiusa || (!daCollegare && senzaMese.length === 0 && senzaStima.length === 0)),
    perDataPagamento: !!calendario,
    avvisiDate,
    budgetCompleto: chiusa || (!input.anomalieVarianti?.length && !input.varianti?.importiMancanti && senzaStima.length === 0),
    chiusa,
    pagatoNoto,
    confronto,
    cassa: { previsto: cassaPrevista, stima: cassaStima, scenario: cassaScenario },
    indicatori: { previsto: indPrevisto, stima: indStima, scenario: indScenario },
    confrontoScenario,
    capitale: {
      massimoPrevisto: capitaleMassimo(cassaPrevista).importo,
      massimoStima: picco.importo,
      meseMassimoStima: picco.mese,
      investitoOggi: capitaleInvestitoOggi(input.righe, input.incassi),
    },
    costiComuni: {
      totale: totaleComuni,
      righe: righeComuni,
      ripartizione: ripartisciCostiComuni(input.figlie, input.unita ?? null, totaleComuni, input.criterio ?? "auto", input.immobiliare),
    },
    avvisi,
    mq: mqTotali,
  };
}

export interface NumeriInvestitori {
  /** Il punto più basso della cassa nella stima: il capitale che l'operazione chiede. */
  capitaleMassimoImpegnato: number;
  meseCapitaleMassimo: Mese | null;
  /** Costi registrati meno incassi, a oggi. */
  capitaleInvestitoOggi: number;
  previsto: { ricavi: number; costi: number; margine: number };
  stimaFinale: { ricavi: number; costi: number; margine: number };
  tirAnnuo: number | null;
  durataMesi: number | null;
  /** La cassa mese per mese della stima. */
  flussoMensile: { mese: Mese; entrate: number; uscite: number; netto: number; cumulato: number }[];
  /** La cassa cumulata del piano com'era scritto: nel rendiconto, la linea tratteggiata. */
  flussoPrevisto?: { mese: Mese; cumulato: number }[];
  /** Il piano voce per voce, con la categoria: la tabella e i grafici del rendiconto. */
  righe?: { tipo: TipoVoce; categoria: string; etichetta: string; previsto: number; reale: number; aFinire: number; stima: number; scostamento: number }[];
}

/** I numeri che servono a chi rende conto agli investitori (modulo Fonti e investitori). */
export function numeriPerInvestitori(p: PianoCalcolato): NumeriInvestitori {
  const t = p.confronto.totali;
  return {
    capitaleMassimoImpegnato: p.capitale.massimoStima,
    meseCapitaleMassimo: p.capitale.meseMassimoStima,
    capitaleInvestitoOggi: p.capitale.investitoOggi,
    previsto: { ricavi: t.ricavi.previsto, costi: t.costi.previsto, margine: t.margine.previsto },
    stimaFinale: { ricavi: t.ricavi.stima, costi: t.costi.stima, margine: t.margine.stima },
    tirAnnuo: p.indicatori.stima.tir,
    durataMesi: p.indicatori.stima.durataMesi,
    flussoMensile: p.cassa.stima.map(({ mese, entrate, uscite, netto, cumulato }) => ({ mese, entrate, uscite, netto, cumulato })),
    flussoPrevisto: p.cassa.previsto.map(({ mese, cumulato }) => ({ mese, cumulato })),
    righe: [...p.confronto.ricavi, ...p.confronto.costi].map((r) => ({
      tipo: r.tipo, categoria: r.categoria, etichetta: r.etichetta,
      previsto: r.previsto, reale: r.reale, aFinire: r.aFinire, stima: r.stima, scostamento: r.scostamento,
    })),
  };
}
