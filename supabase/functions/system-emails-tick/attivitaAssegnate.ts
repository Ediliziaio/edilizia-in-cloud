/**
 * Le email «attività assegnata» (22/12/2026).
 *
 * Partiva un'email per ogni attività. Un import di 3.328 attività ne ha generate
 * 187 per tre persone in un'ora, e ha esaurito la quota giornaliera di Resend, la
 * stessa da cui passano reset password e codici di accesso.
 *
 * Ora: una sola email per persona e per giro. Con una attività resta il modello
 * `task_assigned`; con più attività parte un elenco. Le attività nate già scadute
 * sono storico importato e non si annunciano: restano nell'elenco dell'app.
 */
import { escapeHtml } from "../_shared/email-templates/types.ts";

export interface AttivitaAssegnata {
  id: string;
  title: string;
  due_date: string | null;
  company_id: string;
  created_by: string | null;
  assigned_to: string | null;
  created_at: string;
}

export interface GruppoAttivita {
  companyId: string;
  assegnatario: string;
  attivita: AttivitaAssegnata[];
}

/** Quante attività si elencano per nome: oltre, si dice solo quante altre sono. */
export const MASSIMO_ELENCATE = 20;

/** Creata con una scadenza già passata: è storico importato, non un compito nuovo. */
export function nataScaduta(t: Pick<AttivitaAssegnata, "due_date" | "created_at">): boolean {
  return !!t.due_date && t.due_date.slice(0, 10) < t.created_at.slice(0, 10);
}

/** Un gruppo per persona e azienda, dalla scadenza più vicina. Chi assegna a sé stesso non riceve niente. */
export function raggruppaPerPersona(attivita: AttivitaAssegnata[]): GruppoAttivita[] {
  const gruppi = new Map<string, GruppoAttivita>();
  for (const t of attivita) {
    if (!t.assigned_to || t.assigned_to === t.created_by || nataScaduta(t)) continue;
    const chiave = `${t.company_id}:${t.assigned_to}`;
    const gruppo = gruppi.get(chiave) ?? { companyId: t.company_id, assegnatario: t.assigned_to, attivita: [] };
    gruppo.attivita.push(t);
    gruppi.set(chiave, gruppo);
  }
  for (const g of gruppi.values()) {
    g.attivita.sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
  }
  return [...gruppi.values()];
}

export function dataItaliana(iso: string | null): string {
  if (!iso) return "—";
  const [anno, mese, giorno] = iso.slice(0, 10).split("-");
  return `${giorno}/${mese}/${anno}`;
}

/** L'elenco per chi ha ricevuto più attività insieme. `mittente` è vuoto se le hanno assegnate persone diverse. */
export function emailPiuAttivita(p: {
  nome: string;
  mittente: string | null;
  attivita: Pick<AttivitaAssegnata, "title" | "due_date">[];
  url: string;
}): { subject: string; html: string } {
  const quante = p.attivita.length;
  const elencate = p.attivita.slice(0, MASSIMO_ELENCATE);
  const altre = quante - elencate.length;
  const voci = elencate
    .map((t) => `<li>${escapeHtml(t.title)}${t.due_date ? ` · entro ${dataItaliana(t.due_date)}` : ""}</li>`)
    .join("");
  const frase = p.mittente
    ? `${escapeHtml(p.mittente)} ti ha assegnato ${quante} attività:`
    : `Ti sono state assegnate ${quante} attività:`;
  return {
    subject: p.mittente ? `${quante} nuove attività da ${p.mittente}` : `${quante} nuove attività assegnate a te`,
    html: `<p>Ciao ${escapeHtml(p.nome)},</p><p>${frase}</p><ul>${voci}</ul>`
      + (altre > 0 ? `<p>${altre === 1 ? "E un'altra" : `E altre ${altre}`} nell'elenco completo.</p>` : "")
      + (p.url ? `<p><a href="${escapeHtml(p.url)}">Apri le attività</a></p>` : ""),
  };
}
