import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { usePermissions } from "@/hooks/usePermissions";
import { bozzaBriefing, type Briefing } from "@/lib/attivita/briefing";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { daSistemare, MOTIVI, type Motivo } from "@/lib/attivita/daSistemare";
import { disponibilita } from "@/lib/attivita/datiSquadra";
import { edges } from "@/lib/attivita/operazioni";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { FinestraLavoro } from "./FinestraLavoro";
import { RigaAttivita, TestataAttivita, type RigaLavoro } from "./RigaAttivita";
import { filtroScelto, pillola, tendina } from "./taskViewStyles";

const PASSO = 50;

/** Tutto quello che chiede un intervento in un elenco solo: si filtra per motivo e per commessa. */
export function DaSistemare({ companyId, userId, today, rows, riga, project, gestione, chiudi }: {
  companyId: string; userId: string; today: string; rows: DashboardTask[]; riga: RigaLavoro;
  project: (r: DashboardTask) => string; gestione: boolean; chiudi: () => void;
}) {
  const t = useT(), p = usePermissions();
  const [motivo, setMotivo] = useState<Motivo | "">("");
  const [commessa, setCommessa] = useState("");
  const [quante, setQuante] = useState(PASSO);
  const hr = useQuery({
    queryKey: ["task-availability", companyId + ":" + userId, today, 30, p.canViewEmployees],
    enabled: gestione && !!p.canViewEmployees, retry: false, gcTime: 0, queryFn: () => disponibilita(companyId, today, 30),
  });
  const legami = useQuery({ queryKey: ["tasks", "edges", companyId, userId], enabled: gestione, retry: false, queryFn: () => edges(companyId) });
  const tutte = daSistemare(rows, riga.statuses, today, { assente: id => !!hr.data?.get(id)?.absent, dipendenze: legami.data });
  const nomi: Record<Motivo, string> = {
    scadute: t("Scadute"), rischio: t("A rischio entro 7 giorni"), urgenti: t("Urgenti"), senzaResponsabile: t("Senza responsabile"),
    inAttesa: t("In attesa"), senzaStima: t("Senza stima"), duplicati: t("Possibili duplicati"),
  };
  const perCommessa = new Map<string, number>();
  for (const { row } of tutte) perCommessa.set(project(row), (perCommessa.get(project(row)) ?? 0) + 1);
  const dellaCommessa = tutte.filter(v => !commessa || project(v.row) === commessa);
  const visibili = dellaCommessa.filter(v => !motivo || v.motivi.includes(motivo));
  const scegli = (nuovo: Motivo | "") => { setMotivo(motivo === nuovo ? "" : nuovo); setQuante(PASSO); };
  const briefing = (tipo: Briefing) => {
    chiudi();
    window.dispatchEvent(new CustomEvent("silvio:open-chat", {
      detail: { draft: bozzaBriefing(tipo, { voci: tutte, rows, statuses: riga.statuses, today, persona: riga.persona, project }) },
    }));
  };
  const parziale = [hr.isError && t("Disponibilità"), legami.isError && t("Dipendenze")].filter(Boolean).join(", ");
  return <FinestraLavoro alta titolo={t("Da sistemare")} chiudi={chiudi} comandi={<>
    <div role="group" aria-label={t("Motivo")} className="scrollbar-hide flex min-w-0 items-center gap-1.5 overflow-x-auto max-sm:-mx-4 max-sm:w-[calc(100%+2rem)] max-sm:px-4">
      <button type="button" aria-pressed={!motivo} onClick={() => scegli("")} className={pillola}>{t("Tutte")} <span className="font-normal tabular-nums">({dellaCommessa.length})</span></button>
      {MOTIVI.map(m => ({ m, n: dellaCommessa.filter(v => v.motivi.includes(m)).length })).filter(({ m, n }) => n || m === motivo).map(({ m, n }) =>
        <button type="button" key={m} aria-pressed={motivo === m} onClick={() => scegli(m)} className={pillola}>{nomi[m]} <span className="font-normal tabular-nums">({n})</span></button>)}
    </div>
    <div className="ms-auto flex items-center gap-2 max-sm:w-full">
      {perCommessa.size > 1 && <select aria-label={t("Commessa")} value={commessa} onChange={e => { setCommessa(e.target.value); setQuante(PASSO); }}
        className={cn(tendina, "h-8 min-w-0 max-w-52 rounded-md border bg-background px-2 text-xs max-sm:h-9 max-sm:max-w-none max-sm:flex-1", commessa && filtroScelto)}>
        <option value="">{t("Tutte le commesse")}</option>
        {[...perCommessa].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "it")).map(([nome, n]) => <option key={nome} value={nome}>{nome} ({n})</option>)}
      </select>}
      {gestione && <DropdownMenu>
        <DropdownMenuTrigger asChild><Button size="sm" variant="outline" className="h-8 shrink-0 gap-1.5 max-sm:hidden"><Sparkles aria-hidden className="size-4" />{t("Prepara con Silvio")}</Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => briefing("giorno")}>{t("Piano del giorno")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => briefing("riunione")}>{t("Riunione dei responsabili")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => briefing("ritardi")}>{t("Recupero dei ritardi")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>}
    </div>
  </>}>
    {parziale && <p role="alert" className="border-b px-4 py-2 text-xs text-muted-foreground">{t("Dati parziali. Non disponibili: {elenco}", { elenco: parziale })}</p>}
    <div className="task-rows">
      <TestataAttivita conCommessa className="sticky top-0 z-10 bg-muted" />
      <div className="divide-y">
        {visibili.slice(0, quante).map(({ row, motivi, blocca, assente }) => <RigaAttivita key={row.id} row={row} riga={riga} conCommessa commessa={project(row)} nota={<>
          {assente && <span className="text-amber-700 dark:text-amber-400">{t("Assente oggi")}</span>}
          {blocca > 0 && <span className="font-medium text-foreground">{t(blocca === 1 ? "Ne blocca un’altra" : "Ne blocca {n}", { n: blocca })}</span>}
          {motivi.includes("duplicati") && <span>{t("Possibile duplicato")}</span>}
          {motivi.includes("senzaStima") && <span>{t("Senza stima")}</span>}
        </>} />)}
        {!visibili.length && <p className="px-4 py-10 text-center text-sm text-muted-foreground">{t("Niente da sistemare")}</p>}
        {visibili.length > quante && <button type="button" onClick={() => setQuante(quante + PASSO)}
          className="w-full px-3 py-2.5 text-start text-xs font-medium text-primary hover:bg-muted/40">{t("Mostra altre {n}", { n: Math.min(visibili.length - quante, PASSO) })}</button>}
      </div>
    </div>
  </FinestraLavoro>;
}
