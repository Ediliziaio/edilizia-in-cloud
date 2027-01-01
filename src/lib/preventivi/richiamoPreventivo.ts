import { supabase } from "@/integrations/supabase/client";
import { logTaskActivity } from "@/lib/taskActivityLog";

/** Il giorno del richiamo: fra `giorni`, spostato al lunedì se cade di sabato o domenica. Date «AAAA-MM-GG». */
export function giornoRichiamo(oggi: string, giorni: number): string {
  const d = new Date(`${oggi}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + giorni);
  const settimana = d.getUTCDay();
  if (settimana === 6) d.setUTCDate(d.getUTCDate() + 2);
  if (settimana === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * L'attività «Richiama …» dopo un preventivo mandato a mano, per chi l'ha mandato. Contatto e trattativa si leggono
 * dall'elenco unico dei preventivi: se non ci sono il promemoria nasce lo stesso, senza collegamento.
 */
export async function creaRichiamoPreventivo({ companyId, userId, documentoId, cliente, titolo, giorno }: {
  companyId: string; userId: string; documentoId?: string | null; cliente: string; titolo: string; giorno: string;
}): Promise<void> {
  const { data: origine } = documentoId
    ? await supabase.from("v_preventivi_unificati").select("contact_id,opportunity_id").eq("company_id", companyId).eq("id", documentoId).limit(1).maybeSingle()
    : { data: null };
  const attivita = {
    company_id: companyId,
    title: `Richiama ${cliente.trim() || "il cliente"}: ${titolo.trim() || "preventivo"}`.slice(0, 200),
    status: "da_fare",
    priority: "normale",
    category: "generale",
    due_date: giorno,
    created_by: userId,
    assigned_to: userId,
    contact_id: origine?.contact_id ?? null,
    opportunity_id: origine?.opportunity_id ?? null,
  };
  const { data, error } = await supabase.from("tasks").insert(attivita).select("id,title").single();
  if (error) throw error;
  await logTaskActivity({
    companyId, userId, taskId: data.id, taskTitle: data.title, eventType: "task_created",
    description: "ha creato il promemoria dopo l'invio del preventivo", afterSnapshot: attivita,
  });
}
