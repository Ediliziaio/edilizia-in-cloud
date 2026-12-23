/**
 * Il programma dell'Operativo, giorno per giorno: quanto è pieno ogni giorno e cosa succede.
 *
 * Un cantiere aperto impegna tutti i giorni fino alla fine dei lavori: contarlo solo il primo
 * (com'era fino al 23/12/2026) faceva sembrare liberi i giorni con le squadre al lavoro.
 */
import { addDays, format, parseISO } from "date-fns";
import type { EventoAgenda, TipoEvento } from "@/lib/regia/agendaOperativa";

/** `quanti` giorni di fila a partire da `da` (yyyy-MM-dd). */
export const giorniDelProgramma = (da: string, quanti: number): string[] =>
  Array.from({ length: quanti }, (_, i) => format(addDays(parseISO(da), i), "yyyy-MM-dd"));

/** Un lavoro occupa i giorni dall'inizio alla fine; una consegna o un appuntamento solo il suo. */
export const impegna = (e: EventoAgenda, giorno: string) => e.giorno <= giorno && (e.fino ?? e.giorno) >= giorno;

export interface CaricoGiorno extends Record<TipoEvento, number> {
  giorno: string;
  totale: number;
}

export function caricoPerGiorno(eventi: readonly EventoAgenda[], giorni: readonly string[]): CaricoGiorno[] {
  return giorni.map((giorno) => {
    const carico: CaricoGiorno = { giorno, lavoro: 0, merce: 0, appuntamento: 0, totale: 0 };
    for (const e of eventi) {
      if (!impegna(e, giorno)) continue;
      carico[e.tipo]++;
      carico.totale++;
    }
    return carico;
  });
}

export interface GruppoProgramma {
  /** «in-corso», oppure il giorno yyyy-MM-dd. */
  chiave: string;
  eventi: EventoAgenda[];
}

/**
 * Senza un giorno scelto: i cantieri già aperti, poi i giorni in cui comincia o arriva qualcosa,
 * ogni cosa una volta sola. Con un giorno scelto: tutto quello che lo impegna.
 */
export function gruppiDelProgramma(eventi: readonly EventoAgenda[], giorni: readonly string[], scelto: string | null): GruppoProgramma[] {
  if (scelto) {
    const delGiorno = eventi.filter((e) => impegna(e, scelto));
    return delGiorno.length ? [{ chiave: scelto, eventi: delGiorno }] : [];
  }
  const primo = giorni[0];
  const inCorso = eventi.filter((e) => (e.iniziato || e.giorno < primo) && giorni.some((g) => impegna(e, g)));
  const gruppi = giorni.map((giorno) => ({ chiave: giorno, eventi: eventi.filter((e) => e.giorno === giorno && !inCorso.includes(e)) }));
  return [{ chiave: "in-corso", eventi: inCorso }, ...gruppi].filter((g) => g.eventi.length > 0);
}

/** Le prime `quante` righe, tenendo i gruppi: un gruppo può restare a metà, mai vuoto. */
export function primeRighe(gruppi: readonly GruppoProgramma[], quante: number): GruppoProgramma[] {
  let prima = 0;
  return gruppi.flatMap((g) => {
    const eventi = g.eventi.slice(0, Math.max(0, quante - prima));
    prima += g.eventi.length;
    return eventi.length ? [{ ...g, eventi }] : [];
  });
}
