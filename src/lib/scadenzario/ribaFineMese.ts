/**
 * Le Ri.Ba. fornitori «di fine mese» (22/12/2026).
 *
 * Chi prepara i pagamenti ragiona a giro: quello di dicembre comprende le Ri.Ba. che scadono
 * a fine mese e quelle «fine mese + 10», cioè fino al 10 gennaio. Il giro va dall'11 al 10 del
 * mese dopo: così i giri si toccano e nessuna scadenza resta fuori fra uno e l'altro.
 */
import type { Scadenza } from "@/hooks/useScadenzario";
import { scadenzaDaFatturaDaRegistrare } from "@/lib/finance/fontiScadenzario";
import { costruisciRighe, type ChiaveExport, type RigaExport } from "./esportaScadenzario";

export interface MeseRiba { anno: number; mese: number }

const due = (n: number) => String(n).padStart(2, "0");

/** Fino al 10 si sta ancora chiudendo il giro del mese prima. */
export function meseRibaCorrente(oggi: string): MeseRiba {
  const [anno, mese, giorno] = oggi.split("-").map(Number);
  return giorno <= 10 ? spostaMeseRiba({ anno, mese }, -1) : { anno, mese };
}

export function spostaMeseRiba({ anno, mese }: MeseRiba, passo: number): MeseRiba {
  const n = anno * 12 + (mese - 1) + passo;
  return { anno: Math.floor(n / 12), mese: (n % 12) + 1 };
}

export function periodoRiba(m: MeseRiba): { dal: string; al: string } {
  const dopo = spostaMeseRiba(m, 1);
  return { dal: `${m.anno}-${due(m.mese)}-11`, al: `${dopo.anno}-${due(dopo.mese)}-10` };
}

export interface RigaRiba extends RigaExport {
  /** La fattura c'è ma nessuno l'ha ancora registrata come costo: si paga lo stesso, va segnalata. */
  daRegistrare: boolean;
  scadenza: Scadenza;
}

export function righeRiba(scadenze: Scadenza[], oggi: string): RigaRiba[] {
  const righe = costruisciRighe(scadenze, oggi);
  return righe.map((r, i) => {
    const daRegistrare = scadenzaDaFatturaDaRegistrare(scadenze[i]);
    return { ...r, daRegistrare, scadenza: scadenze[i], stato: daRegistrare ? `${r.stato} · da registrare` : r.stato };
  });
}

/** Somma in centesimi: quello che resta da pagare, non l'importo pieno delle rate pagate in parte. */
export const totaleRiba = (righe: readonly Pick<RigaExport, "residuo">[]) =>
  righe.reduce((c, r) => c + Math.round(r.residuo * 100), 0) / 100;

/** Una data, un addebito in banca. Le righe dentro sono per fornitore. */
export function perScadenza<R extends RigaExport>(righe: readonly R[]): Array<{ data: string; righe: R[]; totale: number }> {
  const gruppi = new Map<string, R[]>();
  for (const r of righe) gruppi.set(r.data, [...(gruppi.get(r.data) ?? []), r]);
  return [...gruppi].sort(([a], [b]) => a.localeCompare(b)).map(([data, g]) => ({
    data, totale: totaleRiba(g),
    righe: g.sort((a, b) => a.controparte.localeCompare(b.controparte, "it", { sensitivity: "base", numeric: true })
      || a.numero.localeCompare(b.numero, "it", { numeric: true })),
  }));
}

/** Dalle colonne in vista nell'elenco a quelle del file. */
const NEL_FILE: Record<string, ChiaveExport> = {
  scadenza: "data", fornitore: "controparte", fattura: "numero", cantiere: "cantiere", lavorazione: "lavorazione",
  modalita: "modalita", importo: "importo", residuo: "importo", stato: "stato", note: "note",
};
const DI_SERIE = ["scadenza", "fornitore", "fattura", "cantiere", "lavorazione", "residuo", "stato"];

/**
 * Il file ha le colonne dell'elenco, nello stesso ordine. Il residuo si aggiunge solo se una rata è
 * già pagata in parte: se no sono due colonne uguali.
 */
export function colonneRiba(righe: readonly RigaExport[], inVista: readonly string[] = DI_SERIE): ChiaveExport[] {
  const parziali = righe.some(r => r.residuo !== r.importo);
  const fuori = inVista.flatMap(k => k === "residuo" && parziali ? ["importo" as const, "residuo" as const] : NEL_FILE[k] ?? []);
  return [...new Set(fuori)];
}

/** Le parole cercate, tutte, in qualunque punto della riga. */
export function cercaRighe<R extends RigaExport>(righe: readonly R[], testo: string): R[] {
  const parole = testo.toLowerCase().split(/\s+/).filter(Boolean);
  if (!parole.length) return [...righe];
  return righe.filter(r => {
    const dove = [r.controparte, r.numero, r.cantiere, r.lavorazione, r.note, r.modalita, r.importo.toFixed(2).replace(".", ","), r.residuo.toFixed(2).replace(".", ",")].join(" ").toLowerCase();
    return parole.every(p => dove.includes(p));
  });
}
