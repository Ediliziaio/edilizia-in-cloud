import { useColonneTabella, type ColonneTabella } from "@/hooks/useColonneTabella";
import { dataBreve } from "@/lib/attivita/dataBreve";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { TASK_CATEGORY_LABELS } from "@/lib/taskCategories";
import { cn } from "@/lib/utils";

/** Le colonne degli elenchi di attività: stesso nome, stessa larghezza e stesso ordine in «Le mie», Progetti e finestre. */
export type ChiaveColonna = "scadenza" | "commessa" | "persona" | "stato" | "priorita" | "collegata" | "collaborazione" | "categoria" | "ore" | "creata" | "note";
export const COLONNE: Record<ChiaveColonna, { nome: string; classe: string; ordina?: string }> = {
  // Ci deve stare per intero anche una scadenza di anni fa: «10 gen 2024 −1080 gg».
  scadenza: { nome: "Scadenza", classe: "task-col-date w-36", ordina: "due" },
  commessa: { nome: "Commessa", classe: "task-col-order w-40", ordina: "order" },
  persona: { nome: "Responsabile", classe: "task-col-person w-44", ordina: "person" },
  stato: { nome: "Stato", classe: "task-col-status w-24", ordina: "status" },
  priorita: { nome: "Priorità", classe: "task-col-priority w-20", ordina: "prio" },
  collegata: { nome: "Cliente o trattativa", classe: "task-col-extra w-44" },
  collaborazione: { nome: "Messaggi e allegati", classe: "task-col-extra w-36" },
  categoria: { nome: "Categoria", classe: "task-col-extra w-28" },
  ore: { nome: "Ore", classe: "task-col-extra w-20" },
  creata: { nome: "Creata il", classe: "task-col-extra w-24" },
  note: { nome: "Note", classe: "task-col-extra w-56" },
};

/** Le colonne scelte da chi guarda, ricordate per persona e azienda. */
export function useColonneAttivita(elenco: string, chiavi: readonly ChiaveColonna[], spente: readonly ChiaveColonna[] = []): { scelte: ChiaveColonna[]; pannello: ColonneTabella } {
  const t = useT();
  const pannello = useColonneTabella(elenco, chiavi.map(chiave => ({ chiave, etichetta: t(COLONNE[chiave].nome), spentaDiSerie: spente.includes(chiave) })));
  return { scelte: pannello.colonne.map(c => c.chiave as ChiaveColonna), pannello };
}

/** Le celle che si leggono soltanto. */
export function CellaTesto({ chiave, row }: { chiave: ChiaveColonna; row: DashboardTask }) {
  const t = useT();
  const ore = (n?: number | null) => n == null ? "—" : n.toLocaleString(intlCampo(), { maximumFractionDigits: 1 });
  const testo = chiave === "categoria" ? t(TASK_CATEGORY_LABELS[row.category ?? "generale"] ?? row.category ?? "Generale")
    : chiave === "collegata" ? [row.contatto?.first_name, row.contatto?.last_name].filter(Boolean).join(" ") || row.opportunita?.name || ""
      : chiave === "creata" ? row.created_at ? dataBreve(row.created_at) : ""
        : chiave === "note" ? row.notes ?? ""
          : chiave === "ore" && (row.estimated_hours != null || row.actual_hours != null) ? ore(row.actual_hours) + " / " + ore(row.estimated_hours) : "";
  return <span className={cn("shrink-0 truncate text-xs text-muted-foreground", (chiave === "ore" || chiave === "creata") && "tabular-nums", COLONNE[chiave].classe)}
    title={chiave === "ore" && testo ? t("Ore registrate su ore previste") : testo || undefined}>{testo || "—"}</span>;
}
