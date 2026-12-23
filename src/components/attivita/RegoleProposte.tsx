import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { usePermissions } from "@/hooks/usePermissions";
import { dataBreve } from "@/lib/attivita/dataBreve";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { disponibilita, segnaliCommesse } from "@/lib/attivita/datiSquadra";
import { canReceiveTask } from "@/lib/attivita/recipients";
import { prompts, proposals, triggers, type Rule, type Signal, type Trigger } from "@/lib/attivita/taskControl";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { isTaskBlockedStatus, isTaskDoneStatus, type TaskStatusDefinition } from "@/lib/taskStatuses";
import { tendina } from "./taskViewStyles";

const campo = "h-9 min-w-0 rounded-md border bg-background px-2 text-sm";
const valida = (r: Rule) => r && Object.hasOwn(triggers, r.when) && typeof r.title === "string" && typeof r.owner === "string" && Number.isInteger(r.days) && r.days >= 0 && r.days <= 90;

/** Regole personali di questo dispositivo: ognuna prepara bozze, l'attività nasce solo quando la confermi. */
export function RegoleProposte({ companyId, userId, today, rows, statuses, create, canLink, busy, apri }: {
  companyId: string; userId: string; today: string; rows: DashboardTask[]; statuses: TaskStatusDefinition[]; canLink: boolean; busy: boolean;
  create: (project: string, who?: string, title?: string, date?: string, notes?: string) => void; apri: (r: DashboardTask) => void;
}) {
  const t = useT(), p = usePermissions(), staff = useCompanyStaffUsers(companyId);
  const scope = companyId + ":" + userId, chiave = "task-rules:" + scope;
  const [regole, setRegole] = useState<Rule[]>(() => {
    try { const dati = JSON.parse(localStorage.getItem(chiave) || "[]"); return Array.isArray(dati) ? dati.filter(valida) : []; } catch { return []; }
  });
  const [soloOra, setSoloOra] = useState(false);
  const [quando, setQuando] = useState<Trigger>("late");
  const [titolo, setTitolo] = useState(t(prompts.late));
  const [giorni, setGiorni] = useState("0");
  const [chi, setChi] = useState(userId);
  const hr = useQuery({
    queryKey: ["task-availability", scope, today, 30, p.canViewEmployees], enabled: !!p.canViewEmployees,
    retry: false, gcTime: 0, queryFn: () => disponibilita(companyId, today, 30),
  });
  const commesse = useQuery({
    queryKey: ["task-triggers", scope, canLink, p.canViewOrders, p.canViewOrderPaymentStatus, p.canViewWarehouse], enabled: !!p.canViewOrders && canLink,
    retry: false, gcTime: 0, queryFn: () => segnaliCommesse(companyId, p.canViewOrderPaymentStatus, p.canViewWarehouse),
  });
  const salva = (nuove: Rule[]) => {
    setRegole(nuove);
    try { localStorage.setItem(chiave, JSON.stringify(nuove)); setSoloOra(false); } catch { setSoloOra(true); }
  };
  const colleghi = staff.data?.filter(canReceiveTask) ?? [];
  const aperte = rows.filter(r => !r.completed_at && !isTaskDoneStatus(r.status, statuses));
  const segnali: Signal[] = [];
  for (const row of aperte) {
    const s = { row, label: row.title, order: row.order_id || "" };
    if (row.due_date && row.due_date.slice(0, 10) < today) segnali.push({ ...s, when: "late" });
    if (row.assigned_to && hr.data?.get(row.assigned_to)?.absent) segnali.push({ ...s, when: "absence" });
  }
  for (const o of commesse.data ?? []) {
    const s = { order: o.id, label: o.label };
    if (o.closed) { segnali.push({ ...s, when: "closed" }); continue; }
    if (o.ready) segnali.push({ ...s, when: "materials" });
    if (o.paid) for (const row of aperte.filter(r => r.order_id === o.id && isTaskBlockedStatus(r.status, statuses))) segnali.push({ ...s, label: row.title, when: "deposit", row });
  }
  const bozze = proposals(segnali, regole, rows, today);
  const mancano = [hr.isError && t("Disponibilità"), commesse.isError && t("Commesse")].filter(Boolean).join(", ");
  return <div className="space-y-3 text-sm">
    <p className="text-muted-foreground">{t("Regole tue, su questo dispositivo. Ogni proposta apre una bozza: l’attività nasce solo quando la confermi.")}</p>
    <div className="flex flex-wrap items-end gap-2">
      <label className="space-y-1 text-xs text-muted-foreground"><span className="block">{t("Quando")}</span>
        <select className={tendina + " " + campo + " text-foreground"} value={quando} onChange={e => { const nuovo = e.target.value as Trigger; setQuando(nuovo); setTitolo(t(prompts[nuovo])); }}>
          {Object.entries(triggers).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}
        </select></label>
      <label className="min-w-40 flex-1 space-y-1 text-xs text-muted-foreground"><span className="block">{t("Proponi")}</span>
        <Input maxLength={100} value={titolo} onChange={e => setTitolo(e.target.value)} className="h-9 text-foreground" /></label>
      <label className="space-y-1 text-xs text-muted-foreground"><span className="block">{t("Responsabile")}</span>
        <select className={tendina + " " + campo + " max-w-44 text-foreground"} value={chi} onChange={e => setChi(e.target.value)}>
          <option value={userId}>{t("Io")}</option>
          {colleghi.filter(u => u.id !== userId).map(u => <option key={u.id} value={u.id}>{u.first_name} {u.last_name}</option>)}
        </select></label>
      <label className="space-y-1 text-xs text-muted-foreground"><span className="block">{t("Dopo giorni")}</span>
        <Input type="number" min={0} max={90} value={giorni} onChange={e => setGiorni(e.target.value)} className="h-9 w-20 text-foreground" /></label>
      <Button type="button" size="sm" variant="outline" className="h-9" aria-label={t("Aggiungi regola")} onClick={() => salva([...regole, { when: quando, title: titolo.trim(), owner: chi, days: +giorni }])}
        disabled={!titolo.trim() || !giorni || !Number.isInteger(+giorni) || +giorni < 0 || +giorni > 90 || regole.some(r => r.when === quando && r.title === titolo.trim())}>{t("Aggiungi")}</Button>
    </div>
    {soloOra && <p role="alert" className="text-xs text-amber-700 dark:text-amber-400">{t("Questo dispositivo non salva le regole: valgono finché resti nella pagina.")}</p>}
    {regole.length > 0 && <ul className="divide-y rounded-lg border">
      {regole.map((r, i) => <li key={i} className="flex items-center gap-2 px-3 py-1.5"><span className="min-w-0 flex-1"><span className="text-muted-foreground">{t(triggers[r.when])} →</span> {r.title}{r.days > 0 && <span className="text-muted-foreground"> · +{r.days} {t("gg")}</span>}</span>
        <Button type="button" size="icon" variant="ghost" className="size-8" aria-label={t("Rimuovi") + " · " + r.title} title={t("Rimuovi")} onClick={() => salva(regole.filter(x => x !== r))}><X aria-hidden className="size-4" /></Button></li>)}
    </ul>}
    {(hr.isFetching || commesse.isFetching) && <p role="status" className="text-xs text-muted-foreground">{t("Aggiornamento delle proposte…")}</p>}
    {mancano && <p role="alert" className="text-xs text-muted-foreground">{t("Dati parziali. Non disponibili: {elenco}", { elenco: mancano })}</p>}
    {regole.length > 0 && <section>
      <h3 className="font-semibold">{t("Proposte")} <span className="font-normal tabular-nums text-muted-foreground">({bozze.length})</span></h3>
      <ul className="mt-1 divide-y">
        {bozze.map((d, i) => <li key={i} className="flex items-center gap-2 py-1.5">
          <span className="min-w-0 flex-1 truncate" title={d.title}>{d.title}</span>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{dataBreve(d.due, today)}</span>
          {d.row && <Button type="button" size="sm" variant="ghost" className="h-8 shrink-0" onClick={() => apri(d.row!)}>{t("Apri")}</Button>}
          <Button type="button" size="sm" variant="outline" className="h-8 shrink-0" disabled={busy || (!!d.order && !canLink) || (d.owner !== userId && !colleghi.some(u => u.id === d.owner))}
            onClick={() => create(d.order, d.owner, d.title, d.due, d.when === "closed" ? "☐ Verificare verbale e allegati\n☐ Confermare fine lavori\n☐ Verificare saldo ed emissione fattura" : triggers[d.when])}>{t("Prepara bozza")}</Button>
        </li>)}
        {!bozze.length && <li className="py-3 text-muted-foreground">{t("Nessuna proposta")}</li>}
      </ul>
    </section>}
  </div>;
}
