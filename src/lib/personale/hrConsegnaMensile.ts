import type { OstacoloHrMensile } from "@/hooks/useHrMensile";
import { meseValido } from "./presenze";

/** Quante volte manca la stessa cosa alla stessa persona. */
export interface RigaRiepilogoMese { tipo: OstacoloHrMensile["tipo"]; profilo_id: string | null; n: number; dal: string | null; al: string | null }
export interface ControlloHrMese {
  companyId: string;
  mese: string;
  ostacoli: OstacoloHrMensile[];
  totale: number;
  pronto: boolean;
  mese_concluso: boolean;
  giornate: number;
  /** Il conto completo: c'è dopo la migrazione 20300102090000. */
  riepilogo?: RigaRiepilogoMese[];
}
const TIPI = new Set(["giornata_hr", "timbratura_orfana", "richiesta", "calendario", "giornata_mancante", "rapportino_da_consolidare", "assenza_rapportino", "rapportino_attesa", "rapportino_senza_persona", "profilo_ambiguo"]);
const intero = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

/** Il risultato resta legato all'azienda e al mese della query che lo ha ottenuto. */
export function leggiControlloHrMese(raw: unknown, companyId: string, mese: string): ControlloHrMese {
  const errore = () => new Error("Il controllo mensile non è completo o coerente. Riprova.");
  if (!companyId || !meseValido(mese) || !raw || typeof raw !== "object") throw errore();
  const r = raw as Record<string, unknown>;
  if (!intero(r.totale) || !intero(r.giornate) || typeof r.pronto !== "boolean" || typeof r.mese_concluso !== "boolean" ||
    !Array.isArray(r.ostacoli) || r.ostacoli.length > 250 || r.ostacoli.length > r.totale) throw errore();
  for (const o of r.ostacoli) {
    if (!o || typeof o !== "object" || !TIPI.has(o.tipo) ||
      ![o.profilo_id, o.record_id].every(v => v === null || typeof v === "string" && !!v.trim()) ||
      !(o.order_id == null || typeof o.order_id === "string" && !!o.order_id.trim()) ||
      !(o.data === null || typeof o.data === "string" && o.data.startsWith(`${mese}-`) &&
        Number.isFinite(Date.parse(`${o.data}T00:00:00Z`)) && new Date(`${o.data}T00:00:00Z`).toISOString().slice(0, 10) === o.data)) throw errore();
  }
  if (r.pronto && (!r.mese_concluso || !r.giornate || r.totale !== 0)) throw errore();
  // Un riepilogo che non torna col totale non si mostra: meglio l'elenco parziale dichiarato tale.
  const righe = Array.isArray(r.riepilogo) ? r.riepilogo as RigaRiepilogoMese[] : null;
  const torna = !!righe && righe.every(x => x && TIPI.has(x.tipo) && intero(x.n) && x.n > 0) && righe.reduce((s, x) => s + x.n, 0) === r.totale;
  return { ...(torna ? { riepilogo: righe! } : {}), companyId, mese, ostacoli: r.ostacoli as OstacoloHrMensile[], totale: r.totale, pronto: r.pronto,
    mese_concluso: r.mese_concluso, giornate: r.giornate };
}

export interface StatoQueryMensile {
  isSuccess?: boolean;
  isPending?: boolean;
  isFetching?: boolean;
  isError?: boolean;
  isStale?: boolean;
  isPlaceholderData?: boolean;
}
export interface EsitoConsegnaMensile {
  tipo: "pronto" | "da_verificare" | "in_corso" | "senza_dati" | "non_verificato";
  label: string;
  motivo: string;
  totale: number | null;
}

export function statoConsegnaMensile(input: {
  companyId?: string | null; mese: string; oggi: string; admin: boolean; autorizzato: boolean;
  fonti: readonly StatoQueryMensile[]; verifiche: StatoQueryMensile & { data?: ControlloHrMese };
  numeroGiornate: number; oreHrValide: boolean; aggiornamentoCantieri: boolean;
}): EsitoConsegnaMensile {
  const nonVerificato = (motivo: string): EsitoConsegnaMensile => ({ tipo: "non_verificato", label: "Non verificato", motivo, totale: null });
  const { companyId, mese, oggi, verifiche: q } = input;
  if (!input.autorizzato || !input.admin || !companyId) return nonVerificato("Il controllo completo richiede un amministratore autorizzato.");
  if (!meseValido(mese) || !/^\d{4}-\d{2}-\d{2}$/.test(oggi)) return nonVerificato("Periodo da verificare.");
  if (input.fonti.some(f => f.isError) || q.isError) return nonVerificato("Una fonte del mese non è disponibile. Ricontrolla prima dell’invio.");
  if (input.aggiornamentoCantieri || input.fonti.some(f => !f.isSuccess || f.isPending || f.isFetching || f.isPlaceholderData) ||
    !q.isSuccess || q.isPending || q.isFetching || q.isPlaceholderData) return nonVerificato("Controlli del mese in aggiornamento.");
  const v = q.data;
  if (!v || v.companyId !== companyId || v.mese !== mese || q.isStale || input.fonti.some(f => f.isStale)) return nonVerificato("Aggiorna il controllo del mese prima dell’invio.");
  if (mese >= oggi.slice(0, 7)) return { tipo: "in_corso", label: mese === oggi.slice(0, 7) ? "Mese in corso" : "Mese futuro", motivo: "Il mese deve essere concluso prima del controllo finale.", totale: v.totale };
  if (v.giornate !== input.numeroGiornate || !input.oreHrValide) return nonVerificato("Le giornate caricate non sono complete o coerenti con il controllo.");
  if (!input.numeroGiornate) return { tipo: "senza_dati", label: "Nessuna giornata", motivo: "Non ci sono giornate HR da consegnare.", totale: v.totale };
  if (v.totale > 0) return { tipo: "da_verificare", label: "Da verificare", motivo: "Controlli da completare sull’intero mese.", totale: v.totale };
  if (v.pronto !== true || v.mese_concluso !== true || v.ostacoli.length) return nonVerificato("Il server non ha ancora confermato il controllo finale.");
  return { tipo: "pronto", label: "Pronto per il consulente", motivo: "L’ultimo controllo del mese ha superato le verifiche del gestionale.", totale: 0 };
}
