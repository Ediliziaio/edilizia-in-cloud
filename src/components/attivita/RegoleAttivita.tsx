import { useState } from "react";
import { usePermissions } from "@/hooks/usePermissions";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { TaskStatusDefinition } from "@/lib/taskStatuses";
import { FinestraLavoro } from "./FinestraLavoro";
import { RegoleAutomatiche } from "./RegoleAutomatiche";
import { RegolePreventivo } from "./RegolePreventivo";
import { RegoleProposte } from "./RegoleProposte";
import { segmento } from "./taskViewStyles";

/** Tutte le regole del lavoro in un posto solo, una scheda per tipo. */
export function RegoleAttivita({ companyId, userId, today, rows, statuses, create, canLink, busy, apri, chiudi }: {
  companyId: string; userId: string; today: string; rows: DashboardTask[]; statuses: TaskStatusDefinition[]; canLink: boolean; busy: boolean;
  create: (project: string, who?: string, title?: string, date?: string, notes?: string) => void;
  apri: (r: DashboardTask) => void; chiudi: () => void;
}) {
  const t = useT(), p = usePermissions();
  const [scheda, setScheda] = useState<"preventivo" | "automatiche" | "proposte">("preventivo");
  const scrive = !p.isLoading && !p.solaLettura;
  const schede = ([["preventivo", t("Preventivo accettato"), scrive], ["automatiche", t("Avvisi e controlli"), scrive && p.isAdmin], ["proposte", t("Proposte"), true]] as const).filter(([, , mostra]) => mostra);
  const attiva = schede.some(([id]) => id === scheda) ? scheda : "proposte";
  return <FinestraLavoro stretta titolo={t("Regole")} chiudi={chiudi} comandi={<div role="group" aria-label={t("Regole")} className="flex rounded-lg border p-0.5">
    {schede.map(([id, nome]) => <button key={id} type="button" aria-pressed={attiva === id} onClick={() => setScheda(id)} className={segmento}>{nome}</button>)}
  </div>}>
    <div className="p-4">
      {attiva === "preventivo" && <RegolePreventivo key={companyId + userId} company={companyId} user={userId} />}
      {attiva === "automatiche" && <RegoleAutomatiche company={companyId} user={userId} />}
      {attiva === "proposte" && <RegoleProposte {...{ companyId, userId, today, rows, statuses, create, canLink, busy, apri }} />}
    </div>
  </FinestraLavoro>;
}
