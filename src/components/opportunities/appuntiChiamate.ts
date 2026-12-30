import type { ProfiloAutore } from "@/lib/marketing/autoreNota";

export interface Telefonata {
  id: string;
  started_at: string;
  outcome: string;
  user_id: string | null;
  notes: string | null;
  commercial_opportunity_id: string | null;
  profiles: ProfiloAutore | null;
}

// Il popup e il trigger usano lo stesso UUID per telefonata e appunto.
// Conserviamo l'appunto (anche se modificato) e integriamo solo lo storico mancante.
export function appuntiConChiamate<T extends { id: string; created_at: string; automatica?: boolean }>(
  appunti: T[],
  chiamate: Telefonata[],
  esiti: Record<string, string>,
  nomi: Map<string, string>,
) {
  // Le righe automatiche senza testo sono un ripiego se il registro non è accessibile.
  const registrate = new Set(chiamate.map(c => c.id));
  const note = appunti.filter(n => !n.automatica || !registrate.has(n.id));
  const presenti = new Set(note.map(n => n.id));
  const storico = chiamate.filter(c => !presenti.has(c.id)).map(c => ({
    id: c.id,
    opportunity_id: c.commercial_opportunity_id,
    created_at: c.started_at,
    created_by: c.user_id,
    profiles: c.profiles ?? { first_name: nomi.get(c.user_id ?? "") || "Operatore non disponibile" },
    content: [esiti[c.outcome] || c.outcome, c.notes?.trim()].filter(Boolean).join("\n"),
    callback_source: "chiamata",
    automatica: true,
  }));
  return [...note, ...storico].sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}
