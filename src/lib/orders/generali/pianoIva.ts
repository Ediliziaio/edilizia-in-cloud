/**
 * Il piano economico CON l'IVA (richiesta URBAN VISION, dicembre 2026).
 *
 * L'interruttore «Senza IVA / Con IVA» cambia solo cosa si guarda: nel database l'importo della
 * voce resta l'imponibile, e così lo leggono fotografie, investitori e simulatore. Qui si rifà il
 * confronto voce per voce in lordo, partendo da quello netto:
 *
 *   fatturato, pagato   dai DOCUMENTI: l'IVA di ogni riga del reale arriva da
 *                       `commessa_generale_piano_iva` (fattura ricevuta, fattura emessa, documento
 *                       fiscale; inversione contabile ed esenti = zero). Il pagato lordo è il
 *                       pagato netto più la stessa quota di IVA: chi paga metà fattura paga metà IVA;
 *   ore, magazzino…     niente documento, niente IVA: lordo = netto;
 *   rogiti              niente documento: l'aliquota della voce;
 *   previsto, a finire  netto × (1 + aliquota della voce); senza aliquota lordo = netto, e la riga
 *                       lo dice (`ivaMancante`);
 *   stima, differenza   fatturato lordo + a finire lordo; stima − previsto lordo.
 *
 * I totali sono somme delle righe già arrotondate al centesimo: tornano sempre con le righe.
 * I colori delle voci si decidono sul netto (`netto` su ogni riga, vedi coloriVoce.ts).
 * Funzioni pure: nessuna lettura, nessun componente.
 */
import {
  arrotonda, daPagareDi,
  type Confronto, type RigaConfronto, type RigaReale, type TotaliColonne, type VocePiano,
} from "./pianoConti";

/** Le aliquote che si scelgono dalla riga. Il database accetta qualunque valore da 0 a 100. */
export const ALIQUOTE_IVA: readonly number[] = [0, 4, 5, 10, 22];

/** L'IVA di una riga del reale come la dà il database: l'importo, oppure la quota sull'imponibile. */
export interface IvaRiga {
  rigaId: string;
  iva: number | null;
  quota: number | null;
}

/**
 * L'aliquota che si PROPONE per una categoria: un suggerimento sulla riga, mai scritto da solo.
 * Vendite di abitazioni e lavori di costruzione 10, professionisti e servizi 22, terreno, imposte,
 * stipendi e interessi fuori campo o esenti.
 */
const PROPOSTE: Record<string, number> = {
  vendite: 10,
  lavori: 10,
  altri_ricavi: 22,
  terreno: 0,
  oneri: 0,
  progettazione: 22,
  costruzione: 10,
  materiali: 22,
  manodopera: 0,
  subappalti: 10,
  noli: 22,
  sicurezza: 22,
  allacci: 22,
  commercializzazione: 22,
  finanziari: 0,
  generali: 22,
  imprevisti: 22,
  iva: 0,
  altri_costi: 22,
};
export const aliquotaProposta = (categoria: string): number | null => PROPOSTE[categoria] ?? null;

/** Un'aliquota sensata (0–100) oppure null = non indicata. */
export function aliquotaValida(x: unknown): number | null {
  const n = typeof x === "string" && x.trim() !== "" ? Number(x) : x;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

/** Netto → lordo, al centesimo. Senza aliquota il lordo è il netto. */
export const lordoDi = (netto: number, aliquota: number | null | undefined) =>
  arrotonda(netto * (1 + (aliquota ?? 0) / 100));

/** Lordo → netto, al centesimo: è quello che si salva quando si scrive un lordo nella cella. */
export const nettoDaLordo = (lordo: number, aliquota: number | null | undefined) =>
  arrotonda(lordo / (1 + (aliquota ?? 0) / 100));

/** L'IVA di una riga del reale: dal documento, altrimenti (rogito) dall'aliquota della voce. */
export function ivaDellaRiga(r: RigaReale, perRiga: ReadonlyMap<string, IvaRiga>, aliquotaVoce: number | null): number {
  const d = perRiga.get(r.id);
  if (d?.iva !== null && d?.iva !== undefined) return arrotonda(d.iva);
  if (d?.quota !== null && d?.quota !== undefined) return arrotonda(r.importo * d.quota);
  if (r.fonte === "rogito") return arrotonda((r.importo * (aliquotaVoce ?? 0)) / 100);
  return 0;
}

/** La riga del reale in lordo: fatturato + IVA, pagato + la sua parte di IVA. */
export function rigaLorda(r: RigaReale, iva: number): RigaReale {
  const pagato = r.pagato;
  const ivaPagata = pagato !== undefined && Math.abs(r.importo) > 0.005 ? arrotonda((iva * pagato) / r.importo) : 0;
  return {
    ...r,
    importo: arrotonda(r.importo + iva),
    ...(pagato !== undefined ? { pagato: arrotonda(pagato + ivaPagata) } : {}),
  };
}

const somma = (valori: number[]) => arrotonda(valori.reduce((t, v) => t + v, 0));

/** Una riga del confronto in lordo; `netto` tiene quella di partenza. */
export function rigaConfrontoLorda(r: RigaConfronto, perRiga: ReadonlyMap<string, IvaRiga>): RigaConfronto {
  const aliquota = r.voce ? aliquotaValida(r.voce.aliquotaIva) : null;
  const righe = r.righe.map((x) => rigaLorda(x, ivaDellaRiga(x, perRiga, aliquota)));
  const reale = somma(righe.map((x) => x.importo));
  const pagato = somma(righe.map((x) => x.pagato ?? 0));
  const previsto = lordoDi(r.previsto, aliquota);
  const aFinire = lordoDi(r.aFinire, aliquota);
  const stima = arrotonda(reale + aFinire);
  return {
    ...r,
    previsto,
    approvato: r.approvato === null ? null : lordoDi(r.approvato, aliquota),
    reale,
    pagato,
    daPagare: daPagareDi(reale, pagato),
    aFinire,
    stima,
    scostamento: arrotonda(stima - previsto),
    righe,
    netto: r,
    aliquota,
    ivaMancante: !!r.voce && aliquota === null && (Math.abs(r.previsto) > 0.005 || Math.abs(r.aFinire) > 0.005),
  };
}

function totaliLordi(righe: RigaConfronto[], netti: TotaliColonne, tolte: VocePiano[]): TotaliColonne {
  const previsto = somma(righe.map((r) => r.previsto));
  const stima = somma(righe.map((r) => r.stima));
  // L'approvato lordo: quello netto più l'IVA delle voci che si ritrovano (e di quelle tolte).
  const approvato = netti.approvato === null
    ? null
    : arrotonda(
        netti.approvato
          + somma(righe.map((r) => (r.approvato ?? 0) - (r.netto?.approvato ?? 0)))
          + somma(tolte.map((v) => lordoDi(v.importo, aliquotaValida(v.aliquotaIva)) - v.importo)),
      );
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

export interface ConfrontoIva extends Confronto {
  /**
   * L'IVA dentro la stima finale: quella sulle vendite e quella sugli acquisti. Si scrive sotto il
   * margine perché l'utile con l'IVA dentro non venga letto come utile vero.
   */
  iva: { vendite: number; acquisti: number };
}

/** Il confronto netto rifatto in lordo, riga per riga e nei totali. */
export function confrontoConIva(confronto: Confronto, iva: readonly IvaRiga[]): ConfrontoIva {
  const perRiga = new Map(iva.map((x) => [x.rigaId, x]));
  const ricavi = confronto.ricavi.map((r) => rigaConfrontoLorda(r, perRiga));
  const costi = confronto.costi.map((r) => rigaConfrontoLorda(r, perRiga));
  const tolte = (tipo: string) => confronto.vociTolte.filter((v) => v.tipo === tipo);
  const tRicavi0 = totaliLordi(ricavi, confronto.totali.ricavi, tolte("ricavo"));
  // Caparre e acconti di unità non rogitate: sono soldi entrati, già come la banca li ha visti.
  const anticipi = confronto.anticipi ?? 0;
  const tRicavi = anticipi ? { ...tRicavi0, pagato: arrotonda(tRicavi0.pagato + anticipi) } : tRicavi0;
  const tCosti = totaliLordi(costi, confronto.totali.costi, tolte("costo"));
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
  return {
    ...confronto,
    ricavi,
    costi,
    totali: { ricavi: tRicavi, costi: tCosti, margine },
    iva: {
      vendite: arrotonda(tRicavi.stima - confronto.totali.ricavi.stima),
      acquisti: arrotonda(tCosti.stima - confronto.totali.costi.stima),
    },
  };
}

export function importoPiano(valore: number, base: string) {
  if (base === "netto") return { importo: valore };
  if (!ALIQUOTE_IVA.some(a => String(a) === base)) throw new Error("Seleziona l’aliquota IVA");
  const aliquotaIva = Number(base);
  return { importo: nettoDaLordo(valore, aliquotaIva), aliquotaIva };
}

/** Simulazione per i soli riepiloghi. I documenti e le voci editabili mantengono le aliquote originali. */
export function riepilogoIvaVendite(c: Confronto, aliquota?: number | null): Confronto {
  if (aliquota == null || !ALIQUOTE_IVA.includes(aliquota)) return c;
  const ricavi = c.ricavi.map(r => {
    if (!r.ivaMancante || r.voce?.categoria !== "vendite" || r.voce.aliquotaIva != null) return r;
    const previsto = lordoDi(r.previsto, aliquota);
    const aFinire = lordoDi(r.aFinire, aliquota);
    const stima = arrotonda(r.reale + aFinire);
    return { ...r, aliquota, previsto, aFinire, stima, scostamento: arrotonda(stima - previsto) };
  });
  if (ricavi.every((r,i) => r === c.ricavi[i])) return c;
  const previsto = somma(ricavi.map(r=>r.previsto));
  const stima = somma(ricavi.map(r=>r.stima));
  const aFinire = somma(ricavi.map(r=>r.aFinire));
  const t = { ...c.totali.ricavi, previsto, stima, aFinire, scostamento: arrotonda(stima-previsto) };
  return { ...c, ricavi, totali: { ...c.totali, ricavi:t } };
}
