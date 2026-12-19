/**
 * Logica pura della scheda Sequenze. Le regole sono quelle del motore
 * (outreach-dispatch): i ritardi sono assoluti dall'iscrizione e si confrontano
 * in ore totali; il passo successivo è il primo con step_order più alto di
 * quello già spedito.
 */
import { ritardoDalPrecedente } from "../../../../supabase/functions/_shared/outreach-sequence";

export interface PassoRitardo { delay_days: number; delay_hours?: number | null }

const oreTotali = (p: PassoRitardo | null | undefined) =>
  Math.max(0, Math.trunc(p?.delay_days ?? 0)) * 24 + Math.max(0, Math.trunc(p?.delay_hours ?? 0));

/** L'attesa che il motore lascia tra due passi: differenza in ore totali, mai negativa. */
export function attesaTra(prev: PassoRitardo | null | undefined, next: PassoRitardo) {
  const r = ritardoDalPrecedente(prev ? { delay_days: prev.delay_days, delay_hours: prev.delay_hours ?? 0 } : null,
    { delay_days: next.delay_days, delay_hours: next.delay_hours ?? 0 });
  return { giorni: r.giorni, ore: r.ore };
}

/** Il ritardo assoluto di un passo che deve partire `giorni`+`ore` dopo il precedente. */
export function ritardoDopo(prev: PassoRitardo | null | undefined, giorni: number, ore: number) {
  const tot = oreTotali(prev) + Math.max(0, Math.trunc(giorni)) * 24 + Math.max(0, Math.trunc(ore));
  return { delay_days: Math.floor(tot / 24), delay_hours: tot % 24 };
}

/** Un passo che arriva prima del precedente parte subito dopo di lui: va detto. */
export function avvisoRitardo(prev: PassoRitardo | null | undefined, passo: PassoRitardo): string | null {
  if (!prev || oreTotali(passo) >= oreTotali(prev)) return null;
  return "È prima del passo precedente: partirebbe subito dopo di lui. I giorni si contano dall'iscrizione.";
}

/** Numero del touch (1 = prima email) come lo conta il motore per il linter. */
export function touchDelPasso(passi: { channel: string }[], indice: number): number {
  return passi.slice(0, indice + 1).filter((p) => p.channel === "email").length || 1;
}

export interface PassoCompleto extends PassoRitardo {
  id: string; step_order: number; channel: string; subject: string | null; body: string;
  node_type?: string | null; condition_type?: string | null; next_default?: string | null; next_alt?: string | null;
  pos_x?: number | null; pos_y?: number | null; template_name?: string | null; template_language?: string | null;
  template_params?: unknown;
}

/**
 * Le righe per copiare i passi in un'altra sequenza. Nei flussi a nodi i passi
 * si puntano tra loro (next_default/next_alt): gli id nuovi si decidono qui e i
 * collegamenti si riscrivono, altrimenti la copia punterebbe ai nodi dell'originale.
 */
export function copiaPassi(passi: PassoCompleto[], sequenceId: string, nuovoId: () => string) {
  const ids = new Map(passi.map((p) => [p.id, nuovoId()]));
  const mappa = (v: string | null | undefined) => (v ? ids.get(v) ?? null : null);
  return passi.map((p) => ({
    id: ids.get(p.id)!, sequence_id: sequenceId, step_order: p.step_order, channel: p.channel,
    delay_days: p.delay_days, delay_hours: p.delay_hours ?? 0, subject: p.subject, body: p.body,
    node_type: p.node_type ?? null, condition_type: p.condition_type ?? null,
    next_default: mappa(p.next_default), next_alt: mappa(p.next_alt),
    pos_x: p.pos_x ?? null, pos_y: p.pos_y ?? null,
    template_name: p.template_name ?? null, template_language: p.template_language ?? null,
    template_params: p.template_params ?? null,
  }));
}

export type FiltroStato = "tutte" | "active" | "paused" | "draft" | "archived";

export function filtraSequenze<T extends { name: string; status: string }>(seq: T[], stato: FiltroStato, testo: string): T[] {
  const t = testo.trim().toLowerCase();
  return seq.filter((s) => (stato === "tutte" || s.status === stato) && (!t || s.name.toLowerCase().includes(t)));
}

export function contaPerStato(seq: { status: string }[]): Record<FiltroStato, number> {
  const c: Record<FiltroStato, number> = { tutte: seq.length, active: 0, paused: 0, draft: 0, archived: 0 };
  for (const s of seq) if (s.status in c && s.status !== "tutte") c[s.status as FiltroStato]++;
  return c;
}
