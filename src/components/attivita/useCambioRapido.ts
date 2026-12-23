import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Json, TablesUpdate } from "@/integrations/supabase/types";
import type { Field } from "@/lib/attivita/editSubtask";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { logTaskActivity } from "@/lib/taskActivityLog";
import { PRIORITY_CONFIG } from "@/lib/taskPriorities";
import {
  buildTaskStatusUpdate, getTaskStatusEventType, getTaskStatusLabel, getTaskStatusTransitionDescription,
  isTaskBlockedStatus, isTaskDoneStatus, type TaskStatusDefinition,
} from "@/lib/taskStatuses";

type Riga = {
  id: string; title: string; status: string; updated_at?: string | null; completed_at?: string | null;
  priority?: string | null; due_date?: string | null; assigned_to?: string | null;
};
type Contesto = {
  companyId?: string | null; userId?: string; admin: boolean; statuses: TaskStatusDefinition[];
  /** Chi può cambiare quella riga: lo decide la pagina, che conosce permessi e sola lettura. */
  puo: (task: Riga) => boolean;
  aggiorna: () => unknown;
};

/**
 * Le modifiche fatte direttamente dalla riga (stato, priorità, scadenza, responsabile), uguali nell'agenda
 * personale e in quella del team: controllo di versione, cronologia della scheda e «Annulla» nel messaggio.
 */
export function useCambioRapido({ companyId, userId, admin, statuses, puo, aggiorna }: Contesto) {
  const t = useT();
  const client = useQueryClient();
  const attive = useRef(new Set<string>());
  const [inCorso, setInCorso] = useState(false);
  // Un secondo clic sulla stessa riga mentre salva troverebbe la versione vecchia: si ignora.
  const unaAllaVolta = async (id: string, fai: () => Promise<void>) => {
    if (attive.current.has(id)) return;
    attive.current.add(id);
    setInCorso(true);
    try { await fai(); } finally { attive.current.delete(id); setInCorso(attive.current.size > 0); }
  };
  const registra = (task: Riga, eventType: string, description: string, changes: TablesUpdate<"tasks">, prima: object, dopo: object) => logTaskActivity({
    companyId, userId, taskId: task.id, taskTitle: task.title, eventType, description,
    changes: changes as Record<string, Json>, beforeSnapshot: prima as Record<string, Json>, afterSnapshot: dopo as Record<string, Json>,
  });

  /**
   * Applica uno stato scelto (dal menu o dall'azione rapida) e offre «Annulla» nel toast.
   * L'annullamento controlla la versione salvata e l'eventuale occorrenza generata.
   */
  const applicaStato = (task: Riga, nuovo: string) => unaAllaVolta(task.id, async () => {
    if (!puo(task) || nuovo === task.status || isTaskBlockedStatus(nuovo, statuses)) return;
    const updates = buildTaskStatusUpdate(nuovo, statuses);
    const scrittura = supabase.from("tasks").update(updates).eq("company_id", companyId!).eq("id", task.id);
    if (!admin) scrittura.eq("assigned_to", userId!);
    if (task.updated_at) scrittura.eq("updated_at", task.updated_at);
    const { data: salvata, error } = await scrittura.select("updated_at").maybeSingle();
    if (error || !salvata) {
      void aggiorna();
      toast.error(t("Stato non cambiato"), { description: error?.message ?? t("L'attività è cambiata. Controlla lo stato aggiornato.") });
      return;
    }
    await registra(task, getTaskStatusEventType(task.status, nuovo, statuses), getTaskStatusTransitionDescription(task.status, nuovo, statuses),
      updates, task, { ...task, ...updates });
    // La prossima occorrenza di una ricorrente la crea il DB (trigger trg_task_ricorrenza_prossima):
    // vale da qui, dal kanban, dalla scheda, dalle azioni multiple, dal campo, da Silvio e dalle automazioni.
    void aggiorna();

    const ripristina = async () => {
      const indietro: TablesUpdate<"tasks"> = { status: task.status, completed_at: task.completed_at ?? null };
      const { data: esito, error: errore } = await supabase.rpc("annulla_stato_attivita", {
        p_id: task.id, p_versione: salvata.updated_at, p_stato: task.status, p_completata_il: indietro.completed_at,
      });
      if (errore) {
        void aggiorna();
        toast.error(t("Annullamento non riuscito"), { description: errore.message });
        return;
      }
      await registra(task, "task_status_changed", `ha annullato il cambio di stato (di nuovo ${getTaskStatusLabel(task.status, statuses)})`,
        indietro, { ...task, ...updates }, { ...task, ...indietro });
      void aggiorna();
      const conservata = esito && typeof esito === "object" && "occorrenza_conservata" in esito && esito.occorrenza_conservata === true;
      toast.success(t("Ripristinato"), { description: conservata
        ? t("La prossima occorrenza è stata conservata.")
        : t("\"{titolo}\" è di nuovo {stato}", { titolo: task.title, stato: t(getTaskStatusLabel(task.status, statuses)) }) });
    };
    toast.success(t("{stato}: {titolo}", { stato: isTaskDoneStatus(nuovo, statuses) ? t("Completata") : t(getTaskStatusLabel(nuovo, statuses)), titolo: task.title }), {
      duration: 8000,
      action: { label: t("Annulla"), onClick: () => { void ripristina(); } },
    });
  });

  /** Modifica di un campo singolo, con controllo di versione e «Annulla». */
  const aggiornaCampo = (task: Riga, updates: TablesUpdate<"tasks">, messaggio: string, campo: string) => unaAllaVolta(task.id, async () => {
    if (!puo(task)) return;
    const persone = "assigned_to" in updates;
    const scrittura = supabase.from("tasks").update(updates).eq("company_id", companyId!).eq("id", task.id);
    if (!admin) scrittura.eq("assigned_to", userId!);
    if (task.updated_at) scrittura.eq("updated_at", task.updated_at);
    if (persone) {
      scrittura.is("ufficio_id", null);
      if (task.assigned_to) scrittura.eq("assigned_to", task.assigned_to);
      else scrittura.is("assigned_to", null);
    }
    const { data: salvata, error } = await scrittura.select("id,updated_at").single();
    if (error) {
      void aggiorna();
      toast.error(t("Modifica non salvata"), { description: error.code === "PGRST116" ? t("L'attività è cambiata. Controlla lo stato aggiornato.") : error.message });
      return;
    }
    await registra(task, "task_updated", `ha modificato ${campo}`, updates, task, { ...task, ...updates });
    const rileggi = () => {
      void aggiorna();
      if (!persone) return;
      void client.invalidateQueries({ queryKey: ["task-mail", companyId] });
      void client.invalidateQueries({ queryKey: ["task-children"] });
    };
    rileggi();
    const colonna = "due_date" in updates ? "due_date" : "priority" in updates ? "priority" : "assigned_to";
    toast.success(messaggio, salvata?.updated_at ? { duration: 10000, action: { label: t("Annulla"), onClick: async () => {
      const { error: errore } = await supabase.from("tasks").update({ [colonna]: task[colonna] ?? null } as TablesUpdate<"tasks">)
        .eq("company_id", companyId!).eq("id", task.id).eq("updated_at", salvata.updated_at).select("id").single();
      if (errore) toast.error(t("Modifica non salvata"));
      else await registra(task, "task_updated", `ha annullato la modifica: ${campo}`, { [colonna]: task[colonna] ?? null } as TablesUpdate<"tasks">, { ...task, ...updates }, task);
      rileggi();
    } } } : undefined);
  });

  /** Il valore scelto nella finestrella della riga. */
  const cambia = (task: Riga, field: Field, value: string) => {
    if (field === "status") return applicaStato(task, value);
    if (field === "priority") return aggiornaCampo(task, { priority: value },
      t("Priorità: {priorita}", { priorita: t(PRIORITY_CONFIG[value]?.label ?? value) }), "la priorità");
    if (field === "due_date") return aggiornaCampo(task, { due_date: value || null },
      value ? t("Scadenza: {data}", { data: format(parseISO(value), "d MMM yyyy", { locale: dateFnsCampo() }) }) : t("Scadenza rimossa"), "la scadenza");
    return aggiornaCampo(task, { assigned_to: value }, t("Attività aggiornata"), "l'assegnatario");
  };

  /**
   * Lo stesso cambio su più righe scelte: una scrittura sola, la cronologia di ogni scheda e un solo «Annulla».
   * Dice se è andata, così la pagina sa quando togliere la selezione.
   */
  const cambiaMolte = async (tasks: Riga[], field: Field, value: string, nome = value) => {
    let riuscito = false;
    await unaAllaVolta("*", async () => {
      if (!tasks.length || !tasks.every(puo)) return;
      const updates: TablesUpdate<"tasks"> = field === "status" ? buildTaskStatusUpdate(value, statuses) : { [field]: value || null };
      const scrittura = supabase.from("tasks").update(updates).in("id", tasks.map(task => task.id)).eq("company_id", companyId!);
      if (!admin) scrittura.eq("assigned_to", userId!);
      // Un'attività d'area la prende in carico chi ne fa parte: da qui non si assegna.
      if (field === "assigned_to") scrittura.is("ufficio_id", null);
      const { data, error } = await scrittura.select("id,updated_at");
      const versioni = new Map((data ?? []).map(riga => [riga.id, riga.updated_at]));
      const salvate = tasks.filter(task => versioni.has(task.id));
      if (error || !salvate.length) {
        void aggiorna();
        toast.error(t("Modifica non salvata"), { description: error?.message ?? t("Alcune attività non sono più modificabili. Aggiorna la lista prima di riprovare.") });
        return;
      }
      riuscito = true;
      const campo = { status: "lo stato", priority: "la priorità", due_date: "la scadenza", assigned_to: "l'assegnatario" }[field];
      await Promise.all(salvate.map(task => field === "status"
        ? registra(task, getTaskStatusEventType(task.status, value, statuses), getTaskStatusTransitionDescription(task.status, value, statuses), updates, task, { ...task, ...updates })
        : registra(task, "task_updated", `ha modificato ${campo}`, updates, task, { ...task, ...updates })));
      void aggiorna();
      if (salvate.length < tasks.length) toast.warning(t("Alcune attività non sono più modificabili. Aggiorna la lista prima di riprovare."));

      const ripristina = async () => {
        const esiti = await Promise.all(salvate.map(async task => {
          const prima: TablesUpdate<"tasks"> = field === "status" ? { status: task.status, completed_at: task.completed_at ?? null } : { [field]: task[field] ?? null };
          const versione = versioni.get(task.id)!;
          const { error: errore } = field === "status"
            ? await supabase.rpc("annulla_stato_attivita", { p_id: task.id, p_versione: versione, p_stato: task.status, p_completata_il: prima.completed_at! })
            : await supabase.from("tasks").update(prima).eq("company_id", companyId!).eq("id", task.id).eq("updated_at", versione).select("id").single();
          if (!errore) await registra(task, field === "status" ? "task_status_changed" : "task_updated", `ha annullato la modifica: ${campo}`, prima, { ...task, ...updates }, task);
          return !errore;
        }));
        void aggiorna();
        if (esiti.every(Boolean)) toast.success(t("Ripristinato"));
        else toast.error(t("Annullamento non riuscito"), { description: t("L'attività è cambiata. Controlla lo stato aggiornato.") });
      };
      const scelta = field === "assigned_to" ? nome : field === "status" ? t(getTaskStatusLabel(value, statuses)) : field === "priority" ? t(PRIORITY_CONFIG[value]?.label ?? value)
        : value ? format(parseISO(value), "d MMM yyyy", { locale: dateFnsCampo() }) : t("Senza data");
      toast.success(t("{n} attività → {stato}", { n: salvate.length, stato: scelta }), { duration: 10000, action: { label: t("Annulla"), onClick: () => { void ripristina(); } } });
    });
    return riuscito;
  };

  return { applicaStato, aggiornaCampo, cambia, cambiaMolte, inCorso };
}
