/**
 * I tassi della dashboard Marketing, letti con le regole comuni di
 * `@/lib/kpi/definizioniComuni`.
 *
 * `get_marketing_dashboard_stats` calcola i tassi nel database e, quando la
 * base è zero, risponde 0: «Show rate 0%» senza nemmeno un appuntamento con
 * l'esito, «Chiusura 0%» senza un'opportunità chiusa. Qui lo zero senza base
 * torna `null` («nessun dato»), che le schede mostrano «—» e senza colore.
 * Il numero, quando la base c'è, resta quello del database.
 *
 * Due tassi della dashboard hanno DI PROPOSITO un universo diverso da quello
 * comune, e il nome lo dice:
 *  - «Show rate (esitati)»: svolti ÷ (svolti + no-show). Il comune è svolti ÷
 *    fissati; qui gli appuntamenti ancora da esitare non contano.
 *  - «Vinte su chiuse»: opportunità vinte ÷ (vinte + perse). La «chiusura»
 *    comune è contratti ÷ appuntamenti svolti, che qui è «Appuntamento →
 *    contratto».
 */
import {
  mediaPesata,
  percentuale,
  rapporto,
  tassiCommerciali,
  type TassiCommerciali,
} from "@/lib/kpi/definizioniComuni";

type Numero = number | null | undefined;

const num = (v: Numero): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** I campi della RPC che servono a decidere se un tasso ha una base. */
export interface KpiConBasi {
  leads_new?: Numero;
  appointments_set?: Numero;
  appointments_done?: Numero;
  appointments_no_show?: Numero;
  show_rate?: Numero;
  contracts_won?: Numero;
  opps_won?: Numero;
  contracts_lost?: Numero;
  close_rate?: Numero;
  revenue?: Numero;
  avg_ticket?: Numero;
  total_spend?: Numero;
  calls_total?: Numero;
  calls_answered?: Numero;
  contact_rate?: Numero;
}

export interface TassiDashboard {
  /** Svolti ÷ (svolti + no-show). `null` senza appuntamenti con un esito. */
  showRateEsitati: number | null;
  /** Opportunità vinte ÷ (vinte + perse). `null` senza opportunità chiuse. */
  vinteSuChiuse: number | null;
  /** Chiamate con risposta ÷ chiamate. `null` senza chiamate. */
  rispostaChiamate: number | null;
  /** Fatturato ÷ vendite. `null` senza vendite. */
  ticketMedio: number | null;
  /** I tassi con il denominatore comune, dagli stessi conteggi. */
  comuni: TassiCommerciali;
}

/**
 * Il valore del database quando la base c'è, altrimenti `null`.
 * Se il database non manda il tasso lo si ricalcola dai conteggi.
 */
function conBase(valoreDb: Numero, numeratore: Numero, base: number): number | null {
  if (base <= 0) return null;
  if (typeof valoreDb === "number" && Number.isFinite(valoreDb)) return valoreDb;
  const p = percentuale(num(numeratore), base);
  return p === null ? null : Math.round(p * 10) / 10;
}

export function tassiDashboard(kpi: KpiConBasi | null | undefined): TassiDashboard {
  const k = kpi ?? {};
  const esitati = num(k.appointments_done) + num(k.appointments_no_show);
  // la base della chiusura sono le opportunità vinte; se la RPC non le manda
  // (versione vecchia) si ripiega sulle vendite, come faceva la pagina
  const vinte = k.opps_won == null ? num(k.contracts_won) : num(k.opps_won);
  const chiuse = vinte + num(k.contracts_lost);
  const vendite = num(k.contracts_won);
  return {
    showRateEsitati: conBase(k.show_rate, k.appointments_done, esitati),
    vinteSuChiuse: conBase(k.close_rate, vinte, chiuse),
    rispostaChiamate: conBase(k.contact_rate, k.calls_answered, num(k.calls_total)),
    ticketMedio: vendite > 0 ? (typeof k.avg_ticket === "number" && k.avg_ticket > 0 ? k.avg_ticket : rapporto(num(k.revenue), vendite)) : null,
    comuni: tassiCommerciali({
      lead: k.leads_new,
      appuntamentiFissati: k.appointments_set,
      appuntamentiSvolti: k.appointments_done,
      contratti: k.contracts_won,
      valoreContratti: k.revenue,
      spesa: k.total_spend,
    }),
  };
}

/** Un tasso in % per le schede: «—» quando non c'è. */
export function tassoTestoDashboard(v: Numero, decimali = 0): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const f = 10 ** decimali;
  return `${Math.round(v * f) / f}%`;
}

// ───────────────────────── Riga di un commerciale ─────────────────────────

export interface RigaCommerciale {
  appointments_set?: Numero;
  appointments_done?: Numero;
  contracts_won?: Numero;
  contracts_lost?: Numero;
  revenue?: Numero;
  show_rate?: Numero;
  close_rate?: Numero;
}

/**
 * Lo show rate di una riga. La riga non porta i no-show: con zero appuntamenti
 * svolti e tasso 0 non si distingue «nessun esito» da «tutti assenti», quindi
 * non si mostra uno 0% rosso che potrebbe essere solo un dato che manca.
 */
export function showRateRiga(r: RigaCommerciale): number | null {
  const tasso = num(r.show_rate);
  if (tasso > 0) return tasso;
  return null;
}

/** Vinte su chiuse di una riga: 0% vero solo se ci sono opportunità perse. */
export function vinteSuChiuseRiga(r: RigaCommerciale): number | null {
  const tasso = num(r.close_rate);
  if (tasso > 0) return tasso;
  return num(r.contracts_lost) > 0 ? 0 : null;
}

/** Fatturato medio per commerciale: totale ÷ righe (una media di importi, non di tassi). */
export function fatturatoMedioTeam(righe: ReadonlyArray<RigaCommerciale>): number | null {
  return rapporto(righe.reduce((s, r) => s + num(r.revenue), 0), righe.length);
}

/**
 * Lo show rate del team quando il totale del database non è a portata: ogni
 * riga pesa per gli appuntamenti con un esito (svolti ÷ tasso), non uno a
 * testa. Le righe senza svolti non hanno una base nota e non pesano.
 */
export function showRateTeamDalleRighe(righe: ReadonlyArray<RigaCommerciale>): number | null {
  return mediaPesata(
    righe,
    (r) => r.show_rate,
    (r) => (num(r.show_rate) > 0 ? (num(r.appointments_done) * 100) / num(r.show_rate) : 0),
  );
}

/** Scostamento del fatturato di una riga dalla media del team, in %. `null` se la media è 0. */
export function scostamentoDallaMedia(valore: Numero, media: Numero): number | null {
  const m = num(media);
  if (m <= 0) return null;
  const p = percentuale(num(valore) - m, m);
  return p === null ? null : Math.round(p);
}

// ───────────────────────────── Fonti ─────────────────────────────

/**
 * Ritorno di una fonte. Il valore venduto è fatturato, non margine: diviso la
 * spesa è un ROAS (3 = 3 € venduti ogni euro speso), non un ROI. Il ROI resta
 * `null` finché non c'è il margine.
 */
export function ritornoFonte(valoreVenduto: Numero, spesa: Numero, lead?: Numero, vendite?: Numero) {
  const t = tassiCommerciali({ lead, contratti: vendite, valoreContratti: valoreVenduto, spesa });
  return { roas: t.roas, costoPerLead: t.costoPerLead, costoPerVendita: t.costoPerContratto, roi: t.roi };
}

/** «3,2×», o «—». */
export function roasTesto(v: Numero, locale = "it-IT"): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${v.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}×`;
}
