import { useState, type ReactNode } from "react";
import { ChevronDown, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { isTaskDoneStatus } from "@/lib/taskStatuses";
import { cn } from "@/lib/utils";
import { Iniziali } from "./CelleAttivita";
import type { ChiaveColonna } from "./colonneAttivita";
import { RigaAttivita, TestataAttivita, type RigaLavoro } from "./RigaAttivita";

export type GruppoProgetto = {
  id: string; nome: string;
  /** Le righe che passano i filtri; `tutte` serve all'avanzamento, che non cambia cercando. */
  righe: DashboardTask[]; tutte: DashboardTask[];
  puoAggiungere: boolean; conUfficio?: boolean;
  /** Il gruppo delle scadute: il nome è in rosso. */
  inRitardo?: boolean;
};
const PASSO = 20;

/** Il titolo di un gruppo: si apre e si chiude, dice quante righe ha e quanto è avanti. */
export function TitoloGruppo({ nome, inRitardo, quante, aperto, apriChiudi, persone = [], fatte, totale, children }: {
  nome: string; inRitardo?: boolean; quante: number; aperto: boolean; apriChiudi: () => void;
  persone?: string[]; fatte: number; totale: number; children?: ReactNode;
}) {
  const t = useT();
  const completate = t("{fatte} di {totale} completate", { fatte, totale });
  return <div className="titolo-gruppo flex min-h-10 items-center gap-2 bg-muted/20 px-3 py-1">
    <h3 className="min-w-0 flex-1 text-sm font-semibold">
      <button type="button" aria-expanded={aperto} onClick={apriChiudi} className="flex w-full items-center gap-2 py-1 text-start hover:text-primary">
        <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform", !aperto && "-rotate-90 rtl:rotate-90")} />
        <span className={cn("truncate", inRitardo && "text-destructive")} title={nome}>{nome}</span>
        <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">{quante}</span>
      </button>
    </h3>
    {persone.length > 1 && <span className="flex shrink-0 -space-x-1.5 max-sm:hidden">
      {persone.slice(0, 4).map(nome => <Iniziali key={nome} nome={nome} className="border-2 border-card" />)}
      {persone.length > 4 && <span className="grid size-6 place-items-center rounded-full border-2 border-card bg-muted text-[10px] tabular-nums" title={persone.slice(4).join(", ")}>+{persone.length - 4}</span>}
    </span>}
    {totale > 0 && <span className="flex shrink-0 items-center gap-2 text-xs tabular-nums text-muted-foreground" title={completate}>
      <span aria-hidden className="h-1.5 w-16 overflow-hidden rounded-full bg-muted max-sm:hidden"><span className="block h-full rounded-full bg-emerald-500" style={{ width: (100 * fatte) / totale + "%" }} /></span>
      <span aria-hidden className="min-w-10 text-end">{fatte}/{totale}</span>
      <span className="sr-only">{completate}</span>
    </span>}
    {children}
  </div>;
}

/** Le attività raggruppate per commessa, progetto o giorno: una tabella sola, con un titolo per gruppo. */
export function ProgettiElenco({ gruppi, riga, aggiungi, apriUfficio, commessa, colonne, testata, prima, scelta, chiuseRipiegate }: {
  gruppi: GruppoProgetto[]; riga: RigaLavoro; aggiungi: (id: string) => void; apriUfficio?: (id: string) => void;
  /** Dove il gruppo non è la commessa, la commessa diventa una colonna. */
  commessa?: (row: DashboardTask) => string;
  colonne?: readonly ChiaveColonna[];
  /** Ordine e scelta delle colonne, nella testata. */
  testata?: Omit<Parameters<typeof TestataAttivita>[0], "colonne" | "conCommessa" | "senzaPersona">;
  /** I comandi prima del titolo (scegliere, completare) e le righe scelte. */
  prima?: (row: DashboardTask) => ReactNode; scelta?: (row: DashboardTask) => boolean;
  /** Le attività chiuse stanno dietro «Mostra completate»: sono passate, non lavoro da fare. */
  chiuseRipiegate?: boolean;
}) {
  const t = useT();
  const [chiusi, setChiusi] = useState<ReadonlySet<string>>(new Set());
  const [quante, setQuante] = useState<Record<string, number>>({});
  const [conChiuse, setConChiuse] = useState<ReadonlySet<string>>(new Set());
  const cambiaChiuse = (id: string) => setConChiuse(prima => {
    const dopo = new Set(prima);
    if (!dopo.delete(id)) dopo.add(id);
    return dopo;
  });
  const apriChiudi = (id: string) => setChiusi(prima => {
    const dopo = new Set(prima);
    if (!dopo.delete(id)) dopo.add(id);
    return dopo;
  });
  return <div className="task-rows overflow-hidden rounded-xl border bg-card">
    <TestataAttivita conCommessa={!!commessa} colonne={colonne} {...testata} />
    {gruppi.map(gruppo => {
      const aperto = !chiusi.has(gruppo.id);
      const fatte = gruppo.tutte.filter(row => isTaskDoneStatus(row.status, riga.statuses)).length;
      const chiuse = chiuseRipiegate ? gruppo.righe.filter(row => isTaskDoneStatus(row.status, riga.statuses)) : [];
      const correnti = chiuse.length ? gruppo.righe.filter(row => !chiuse.includes(row)) : gruppo.righe;
      const elenco = conChiuse.has(gruppo.id) ? [...correnti, ...chiuse] : correnti;
      const persone = [...new Set(correnti.filter(row => row.assigned_to).map(riga.persona))];
      const visibili = elenco.slice(0, quante[gruppo.id] ?? PASSO);
      const restano = elenco.length - visibili.length;
      return <section key={gruppo.id} aria-label={gruppo.nome} className="border-b last:border-b-0">
        <TitoloGruppo nome={gruppo.nome} inRitardo={gruppo.inRitardo} quante={correnti.length} aperto={aperto} apriChiudi={() => apriChiudi(gruppo.id)}
          persone={persone} fatte={fatte} totale={gruppo.tutte.length}>
          {gruppo.conUfficio && apriUfficio && <Button size="sm" variant="ghost" className="h-7 shrink-0 px-2 text-xs max-sm:hidden" aria-label={t("Gestisci") + " · " + gruppo.nome} title={t("Attività della commessa")} onClick={() => apriUfficio(gruppo.id)}>{t("Gestisci")}</Button>}
          {gruppo.puoAggiungere && <Button size="sm" variant="ghost" className="size-7 shrink-0 p-0" aria-label={t("Nuova attività") + " · " + gruppo.nome} title={t("Nuova attività")} onClick={() => aggiungi(gruppo.id)}><Plus aria-hidden className="size-4" /></Button>}
        </TitoloGruppo>
        {aperto && <div className="divide-y border-t">
          {visibili.map(row => <RigaAttivita key={row.id} row={row} riga={riga} conCommessa={!!commessa} commessa={commessa?.(row)} colonne={colonne} prima={prima?.(row)} scelta={scelta?.(row)} />)}
          {!correnti.length && !conChiuse.has(gruppo.id) && <p className="px-3 py-2.5 text-sm text-muted-foreground">{t(chiuse.length ? "Nessuna attività aperta" : "Nessuna attività")}</p>}
          {restano > 0 && <button type="button" className="w-full px-3 py-2 text-start text-xs font-medium text-primary hover:bg-muted/40"
            onClick={() => setQuante(prima => ({ ...prima, [gruppo.id]: visibili.length + 50 }))}>{t("Mostra altre {n}", { n: Math.min(restano, 50) })}</button>}
          {chiuse.length > 0 && <button type="button" aria-expanded={conChiuse.has(gruppo.id)} className="block w-full px-3 py-1.5 text-start text-xs text-muted-foreground hover:bg-muted/40 hover:text-foreground"
            onClick={() => cambiaChiuse(gruppo.id)}>{conChiuse.has(gruppo.id) ? t("Nascondi completate") : t("Mostra completate ({n})", { n: chiuse.length })}</button>}
        </div>}
      </section>;
    })}
  </div>;
}
