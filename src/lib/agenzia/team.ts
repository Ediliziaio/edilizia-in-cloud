/**
 * Il carico del team dell'agenzia (§3: il titolare assegna aziende e responsabilità): per ogni persona
 * i clienti che segue, le attività aperte, in ritardo e di oggi, quelle chiuse negli ultimi 7 giorni e
 * le urgenze sui suoi clienti. Più due buchi da chiudere: clienti senza referente e attività di nessuno.
 */
import { giornoIso } from "@/lib/periodoReport";
import type { AttivitaAgenzia, PersonaAgenzia, SchedaCliente } from "./lavoro";
import type { Segnalazione } from "./segnalazioni";

export interface Conteggi { aperte: number; ritardo: number; oggi: number; fatte7: number }
export interface RigaTeam extends Conteggi {
  id: string; nome: string; io: boolean;
  seguiti: { company_id: string; azienda: string }[];
  /** Clienti a cui la persona ha accesso, seguiti o no. */
  accessibili: number;
  urgenze: number;
}

/** Le aperte contano per chi le ha assegnate; le fatte per chi le ha chiuse, quando il database lo dice. */
const chiHaFatto = (a: AttivitaAgenzia) => (a.fatta_da !== undefined ? a.fatta_da : a.assegnata_a);

function conta(attivita: readonly AttivitaAgenzia[], fatte: readonly AttivitaAgenzia[], oggi: string, da7: string): Conteggi {
  const aperte = attivita.filter((a) => a.fatta_il === null);
  return {
    aperte: aperte.length,
    ritardo: aperte.filter((a) => a.scadenza !== null && a.scadenza < oggi).length,
    oggi: aperte.filter((a) => a.scadenza === oggi).length,
    fatte7: fatte.filter((a) => a.fatta_il !== null && giornoIso(new Date(a.fatta_il)) >= da7).length,
  };
}

export function caricoTeam(persone: readonly PersonaAgenzia[], schede: readonly SchedaCliente[], attivita: readonly AttivitaAgenzia[], urgenti: readonly Segnalazione[], adesso = new Date()) {
  const oggi = giornoIso(adesso), da7 = giornoIso(new Date(adesso.getFullYear(), adesso.getMonth(), adesso.getDate() - 6));
  const gravi = urgenti.filter((s) => s.grave);
  const righe: RigaTeam[] = persone.map((p) => {
    const seguiti = schede.filter((s) => s.referente_id === p.id).map((s) => ({ company_id: s.company_id, azienda: s.azienda }));
    const ids = new Set(seguiti.map((s) => s.company_id));
    return { id: p.id, nome: p.nome, io: p.io, seguiti, accessibili: p.aziende.length,
      ...conta(attivita.filter((a) => a.assegnata_a === p.id), attivita.filter((a) => chiHaFatto(a) === p.id), oggi, da7),
      urgenze: gravi.filter((s) => ids.has(s.company_id)).length };
  });
  const senzaReferente = schede.filter((s) => !s.referente_id).map((s) => ({ company_id: s.company_id, azienda: s.azienda, urgenze: gravi.filter((g) => g.company_id === s.company_id).length }))
    .sort((a, b) => b.urgenze - a.urgenze || a.azienda.localeCompare(b.azienda, "it"));
  return { righe, senzaReferente, nonAssegnate: conta(attivita.filter((a) => !a.assegnata_a), attivita.filter((a) => !chiHaFatto(a)), oggi, da7) };
}
