/**
 * Il cliente rispetto al proprio solito (§8 del master prompt: «confronta ogni azienda con il proprio
 * storico»): il periodo del report contro la media dei tre periodi uguali prima — tre mesi per un
 * mese, tre settimane per una settimana. Altri periodi (trimestre, anno) non hanno un «solito» utile.
 *
 * Un periodo in corso si confronta sul ritmo: quanto ci si aspetterebbe a oggi, dal ritmo giornaliero
 * dei tre periodi prima. Su poca base non si dà una percentuale: si dice che la base è poca.
 */
import { giornoIso } from "@/lib/periodoReport";
import type { ClienteAgenzia } from "./riepilogo";

export interface Intervallo { dal: string; al: string }

const data = (iso: string) => new Date(`${iso}T12:00:00`);
export const giorniFra = (dal: string, al: string) => Math.round((Date.parse(`${al}T12:00:00Z`) - Date.parse(`${dal}T12:00:00Z`)) / 86_400_000) + 1;

/** I tre periodi prima, dal più vicino. Null se il periodo non è un mese o una settimana. */
export function periodiPrecedenti(tipo: string, dal: string): Intervallo[] | null {
  const d = data(dal);
  if (tipo === "settimana" || tipo === "settimana-scorsa") {
    return [1, 2, 3].map((k) => {
      const inizio = new Date(d); inizio.setDate(d.getDate() - 7 * k);
      const fine = new Date(inizio); fine.setDate(inizio.getDate() + 6);
      return { dal: giornoIso(inizio), al: giornoIso(fine) };
    });
  }
  if (tipo === "mese" || tipo === "mese-scorso") {
    return [1, 2, 3].map((k) => ({ dal: giornoIso(new Date(d.getFullYear(), d.getMonth() - k, 1)), al: giornoIso(new Date(d.getFullYear(), d.getMonth() - k + 1, 0)) }));
  }
  return null;
}

type Chiave = "lead" | "appuntamenti" | "vendite" | "valore" | "spesa";
export type Valori = Record<Chiave, number>;
export const valoriDa = (c: Pick<ClienteAgenzia, "lead" | "appuntamenti" | "vendite" | "valore_vendite" | "spesa_meta" | "spesa_google" | "spesa_altro">): Valori =>
  ({ lead: c.lead, appuntamenti: c.appuntamenti, vendite: c.vendite, valore: Number(c.valore_vendite), spesa: Number(c.spesa_meta) + Number(c.spesa_google) + Number(c.spesa_altro) });

export interface RigaStorico {
  chiave: Chiave | "cpl"; nome: string; euro: boolean;
  adesso: number | null;
  /** Il solito: media dei tre periodi, oppure quanto ci si aspetterebbe a oggi se il periodo è in corso. */
  solito: number | null;
  /** −0,3 = 30% sotto il solito. Null se la base è poca o manca. */
  scarto: number | null;
  /** Per il costo per lead, salire è peggio. */
  menoEMeglio: boolean;
  nota: string | null;
}

/** Sotto questa media (in unità: lead, appuntamenti…) una percentuale direbbe più di quanto sa. */
export const BASE_MINIMA = 5;
const NOMI: [Chiave, string, boolean][] = [["lead", "Lead", false], ["appuntamenti", "Appuntamenti", false], ["vendite", "Vendite", false], ["valore", "Venduto", true], ["spesa", "Spesa pubblicitaria", true]];

/**
 * `prima`: i tre periodi con i loro giorni. `giorniAdesso` < giorni di un periodo intero = periodo in corso:
 * il solito si riporta agli stessi giorni (ritmo giornaliero × giorni passati).
 */
export function confrontoStorico(adesso: Valori, giorniAdesso: number, prima: { valori: Valori; giorni: number }[]): RigaStorico[] {
  if (prima.length === 0) return [];
  const giorniPrima = prima.reduce((t, p) => t + p.giorni, 0);
  const perGiorni = (k: Chiave) => (prima.reduce((t, p) => t + p.valori[k], 0) / giorniPrima) * giorniAdesso;
  const righe: RigaStorico[] = NOMI.map(([k, nome, euro]) => {
    // Il venduto dipende da quante vendite ci sono: tre vendite in tre mesi fanno un «−60%» che non dice niente.
    const solito = perGiorni(k), contabile = k === "valore" ? solito > 0 && perGiorni("vendite") >= BASE_MINIMA : euro ? solito > 0 : solito >= BASE_MINIMA;
    return { chiave: k, nome, euro, adesso: adesso[k], solito, menoEMeglio: false,
      scarto: contabile ? adesso[k] / solito - 1 : null,
      nota: contabile ? null : solito === 0 ? "Niente prima" : "Base piccola" };
  });
  // Il costo per lead si calcola sui totali (spesa ÷ lead), non come media dei costi dei tre periodi.
  const spesaPrima = prima.reduce((t, p) => t + p.valori.spesa, 0), leadPrima = prima.reduce((t, p) => t + p.valori.lead, 0);
  const cplPrima = spesaPrima > 0 && leadPrima > 0 ? spesaPrima / leadPrima : null, cpl = adesso.spesa > 0 && adesso.lead > 0 ? adesso.spesa / adesso.lead : null;
  righe.push({ chiave: "cpl", nome: "Costo per lead", euro: true, adesso: cpl, solito: cplPrima, menoEMeglio: true,
    scarto: cpl !== null && cplPrima !== null && leadPrima >= BASE_MINIMA * prima.length && adesso.lead >= BASE_MINIMA ? cpl / cplPrima - 1 : null,
    nota: cpl === null || cplPrima === null ? "Manca la spesa" : leadPrima < BASE_MINIMA * prima.length || adesso.lead < BASE_MINIMA ? "Base piccola" : null });
  return righe;
}

/** Il periodo è intero se copre tutti i suoi giorni (mese o settimana finiti). */
export const periodoIntero = (dal: string, al: string, tipo: string) =>
  tipo.startsWith("settimana") ? giorniFra(dal, al) === 7 : giorniFra(dal, al) === new Date(data(dal).getFullYear(), data(dal).getMonth() + 1, 0).getDate();

export interface SolitoCliente { lead: RigaStorico; vendite: RigaStorico; cpl: RigaStorico }

/**
 * Per la panoramica: lead, vendite e costo per lead di ogni cliente contro il suo solito.
 * Un cliente che manca in uno dei tre periodi prima (nuovo, o permessi cambiati) non ha un solito.
 */
export function solitoPortafoglio(adesso: readonly ClienteAgenzia[], giorniAdesso: number, prima: { clienti: readonly ClienteAgenzia[]; giorni: number }[]): Map<string, SolitoCliente> {
  const out = new Map<string, SolitoCliente>();
  if (prima.length === 0) return out;
  const indici = prima.map((p) => new Map(p.clienti.map((c) => [c.company_id, c])));
  for (const c of adesso) {
    if (c.livello !== "completo") continue;
    const storia = indici.map((m, i) => ({ c: m.get(c.company_id), giorni: prima[i].giorni }));
    if (storia.some((s) => !s.c || s.c.livello !== "completo")) continue;
    const righe = confrontoStorico(valoriDa(c), giorniAdesso, storia.map((s) => ({ valori: valoriDa(s.c as ClienteAgenzia), giorni: s.giorni })));
    const per = (k: RigaStorico["chiave"]) => righe.find((r) => r.chiave === k) as RigaStorico;
    out.set(c.company_id, { lead: per("lead"), vendite: per("vendite"), cpl: per("cpl") });
  }
  return out;
}

/** «+9%», «−25%», «in linea»; null se non c'è una percentuale da dare. */
export function testoScarto(r: RigaStorico): string | null {
  if (r.scarto === null) return null;
  if (Math.abs(r.scarto) < 0.005) return "in linea";
  return `${r.scarto > 0 ? "+" : "−"}${Math.round(Math.abs(r.scarto) * 100)}%`;
}

/** Verde, rosso o niente: oltre il 10%, nel verso buono della voce. */
export function versoScarto(r: RigaStorico): "bene" | "male" | null {
  if (r.scarto === null || Math.abs(r.scarto) < 0.1) return null;
  return (r.scarto > 0) !== r.menoEMeglio ? "bene" : "male";
}
