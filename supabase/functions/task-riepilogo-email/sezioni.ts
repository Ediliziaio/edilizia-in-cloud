type Riga = {
  assigned_to: string;
  company_id: string;
  due_date: string | null;
  created_at: string;
};

type Preferenze = {
  task_overdue_email: boolean;
  task_due_soon_email: boolean;
  task_assigned_email: boolean;
};

/** Il job usa privilegi di servizio. Verificare il destinatario prima di costruire anche la sola anteprima. */
export function sezioniRiepilogo<T extends Riga>(
  righe: readonly T[],
  profilo: { id: string; company_id: string | null },
  pref: Preferenze,
  oggi: string,
  ieri: string,
) {
  const scadute: T[] = [];
  const oggiInScadenza: T[] = [];
  const nuove: T[] = [];
  for (const riga of righe) {
    if (!profilo.company_id || riga.company_id !== profilo.company_id || riga.assigned_to !== profilo.id) continue;
    // Una sola voce, nella prima sezione abilitata pertinente.
    if (pref.task_overdue_email && riga.due_date && riga.due_date < oggi) scadute.push(riga);
    else if (pref.task_due_soon_email && riga.due_date === oggi) oggiInScadenza.push(riga);
    else if (pref.task_assigned_email && Date.parse(riga.created_at) >= Date.parse(ieri)) nuove.push(riga);
  }
  return { scadute, oggiInScadenza, nuove };
}
