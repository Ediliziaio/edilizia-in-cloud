import { useState, type ReactNode } from "react";
import { ArrowUpDown, CheckCircle, Circle, Columns3, List, ListChecks, LockKeyhole, Users, X } from "lucide-react";
import { CampoMultiplo, opzioniPriorita, opzioniStato } from "@/components/attivita/CampoRapido";
import { ProgettiBacheca } from "@/components/attivita/ProgettiBacheca";
import { TitoloGruppo } from "@/components/attivita/ProgettiElenco";
import { RigaAttivita, TestataAttivita, type RigaLavoro } from "@/components/attivita/RigaAttivita";
import { TaskBranch } from "@/components/attivita/TaskBranch";
import { TaskSignals } from "@/components/attivita/TaskSignals";
import { filtroScelto, gruppoViste, taskViewButton } from "@/components/attivita/taskViewStyles";
import { Button } from "@/components/ui/button";
import { useTaskSignals } from "@/hooks/useTaskSignals";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import type { Field } from "@/lib/attivita/editSubtask";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { isTaskBlockedStatus, isTaskDoneStatus, type TaskStatusDefinition } from "@/lib/taskStatuses";
import { cn } from "@/lib/utils";
import type { OfficeRow } from "./OfficeWorkspace";

type Props = {
  company: string;
  user: string;
  scope: string;
  /** Le attività della commessa e quelle che passano filtro e ricerca. */
  tutte: OfficeRow[];
  visible: OfficeRow[];
  /** Le chiuse della settimana: in bacheca si vedono anche guardando solo le aperte. */
  recenti?: OfficeRow[];
  /** Cambia con filtro e ricerca: la selezione riparte da capo, la vista resta. */
  chiave: string;
  editable: boolean;
  admin: boolean;
  pending: boolean;
  statuses: TaskStatusDefinition[];
  names: Map<string, string>;
  people: string[];
  who: (r: OfficeRow) => string;
  blocked: (r: OfficeRow) => string;
  stage: (r: OfficeRow) => string;
  stages: readonly (readonly [string, string])[];
  open: (id: string, messaggi?: boolean) => void;
  cambia: (row: OfficeRow, field: Field, value: string) => unknown;
  /** Dice se è andata: allora la selezione si può togliere. */
  cambiaMolte: (rows: OfficeRow[], field: Field, value: string, nome?: string) => Promise<boolean>;
  apriCompletate?: () => void;
  /** Il campo di ricerca sta sulla riga delle viste. */
  cerca?: ReactNode;
  /** Cosa mostrare quando nessuna attività passa i filtri. */
  vuoto?: ReactNode;
};
const PASSO = 50;

/** Le attività di una commessa: per fase, per responsabile o in bacheca, con le stesse righe delle altre pagine. */
export function OfficeTaskList({
  company, user, scope, tutte, visible, recenti = [], chiave, editable, admin, pending, statuses, names, people,
  who, blocked, stage, stages, open, cambia, cambiaMolte, apriCompletate, cerca, vuoto,
}: Props) {
  const t = useT();
  const [mode, setMode] = useState<"phase" | "person" | "board">("phase");
  const [perScadenza, setPerScadenza] = useState(false);
  const [chiusi, setChiusi] = useState<ReadonlySet<string>>(new Set());
  const [scegli, setScegli] = useState(false);
  const [stato, setStato] = useState({ chiave, scelte: {} as Record<string, string>, limite: PASSO });
  const { scelte, limite } = stato.chiave === chiave ? stato : { scelte: {} as Record<string, string>, limite: PASSO };
  const setScelte = (nuove: Record<string, string>) => setStato({ chiave, scelte: nuove, limite });

  const board = mode === "board";
  const waiting = (r: OfficeRow) => isTaskBlockedStatus(r.status, statuses);
  const done = (r: OfficeRow) => isTaskDoneStatus(r.status, statuses);
  const enabled = (r: OfficeRow) => editable && !waiting(r) && !!r.updated_at;
  const ordinate = perScadenza
    ? [...visible].sort((a, b) => (a.due_date || "9999").localeCompare(b.due_date || "9999"))
    : visible;
  const rows = ordinate.slice(0, limite);
  const signals = useTaskSignals(company, user, scope, board ? [] : rows.map((r) => r.id), editable);

  const available = rows.filter(enabled);
  // La versione sta con la scelta: se nel frattempo la riga cambia, non è più scelta.
  const chosen = available.filter((r) => scelte[r.id] === r.updated_at);
  const cambiaScelte = async (field: Field, value: string) => {
    if (await cambiaMolte(chosen, field, value, names.get(value))) setScelte({});
  };

  const gruppo = (r: OfficeRow) => (mode === "person" ? r.assigned_to || r.ufficio_id || "-" : stage(r));
  // Con una fase sola il suo nome su ogni scheda della bacheca non direbbe niente.
  const piuFasi = new Set(tutte.map(stage)).size > 1;
  const nomeGruppo = (id: string, r: OfficeRow) =>
    mode === "person" ? names.get(id) || who(r) : t(stages.find(([key]) => key === id)?.[1] ?? id);
  const gruppi = new Map<string, { nome: string; righe: OfficeRow[] }>();
  if (mode === "phase") for (const [id, nome] of stages) gruppi.set(id, { nome: t(nome), righe: [] });
  for (const r of rows) {
    const id = gruppo(r);
    if (!gruppi.has(id)) gruppi.set(id, { nome: nomeGruppo(id, r), righe: [] });
    gruppi.get(id)!.righe.push(r);
  }

  // Le righe condivise parlano di «attività dell'agenda»: qui i campi che usano ci sono tutti.
  const mia = (r: DashboardTask) => r as unknown as OfficeRow;
  const riga: RigaLavoro = {
    statuses,
    persona: (r) => {
      const assegnata = r.ufficio_id && names.get(r.assigned_to || "");
      return who(mia(r)) + (assegnata ? " · " + assegnata : "");
    },
    gestibile: (r) => enabled(mia(r)) && !pending,
    dataModificabile: () => true,
    persone: people.map((id) => ({ value: id, label: names.get(id) ?? "" })),
    personaModificabile: (r) => admin && !r.ufficio_id,
    cambia: (r, field, value) => void cambia(mia(r), field, value),
    apri: (r, messaggi) => open(r.id, messaggi),
  };
  const righe = (elenco: OfficeRow[]) => elenco as unknown as DashboardTask[];

  /** Un solo comando a sinistra, come nell'agenda: il cerchio che completa oppure la casella per scegliere. */
  const comando = (r: OfficeRow) => {
    if (!editable) return null;
    if (waiting(r)) return <LockKeyhole aria-hidden className="size-4 shrink-0 text-muted-foreground" />;
    if (scegli)
      return <input type="checkbox" className="size-4 shrink-0 accent-primary" aria-label={t("Seleziona attività") + " · " + r.title}
        disabled={!enabled(r) || pending} checked={chosen.includes(r)} onClick={(e) => e.stopPropagation()}
        onChange={(e) => setScelte({ ...scelte, [r.id]: e.target.checked ? r.updated_at : "" })} />;
    const nome = t(done(r) ? "Riapri" : "Completa");
    return <button type="button" disabled={!enabled(r) || pending} aria-label={nome + " · " + r.title} title={nome}
      onClick={(e) => { e.stopPropagation(); void cambia(r, "status", done(r) ? "da_fare" : "completata"); }}
      className={cn("tap-compact shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", done(r) ? "text-emerald-600" : "text-muted-foreground/60 hover:text-emerald-600")}>
      {done(r) ? <CheckCircle aria-hidden className="size-4" /> : <Circle aria-hidden className="size-4" />}
    </button>;
  };
  const chiudiScelta = () => { setScegli(false); setScelte({}); };

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 border-b px-3">
        <div role="group" aria-label={t("Organizza attività")} className={cn(gruppoViste, "my-1.5")}>
          {([["phase", "Fase", List], ["person", "Responsabile", Users], ["board", "Bacheca", Columns3]] as const).map(([id, nome, Icona]) => (
            <button key={id} type="button" className={cn(taskViewButton, "max-sm:px-2", id === "person" && "max-sm:hidden")} aria-pressed={mode === id} onClick={() => setMode(id)}>
              <Icona aria-hidden />{t(nome)}
            </button>
          ))}
        </div>
        <div className="ms-auto flex min-w-0 items-center gap-2 py-1.5 max-sm:w-full">
          {cerca}
          {!board && <Button type="button" variant="outline" size="sm" aria-pressed={perScadenza} title={t("Ordina per scadenza")} aria-label={t("Ordina per scadenza")}
            className={cn("h-8 shrink-0 gap-1.5 px-2.5 text-xs", perScadenza && filtroScelto)} onClick={() => setPerScadenza(!perScadenza)}>
            <ArrowUpDown aria-hidden className="size-3.5" /><span className="max-sm:hidden">{t("Scadenza")}</span>
          </Button>}
          {!board && editable && <Button type="button" variant="outline" size="sm" aria-pressed={scegli} title={t("Seleziona più attività")} aria-label={t("Seleziona più attività")}
            className={cn("h-8 shrink-0 gap-1.5 px-2.5 text-xs", scegli && filtroScelto)} onClick={() => (scegli ? chiudiScelta() : setScegli(true))}>
            <ListChecks aria-hidden className="size-3.5" /><span className="max-sm:hidden">{t("Seleziona")}</span>
          </Button>}
        </div>
      </div>

      {scegli && !board && (
        <div className="flex flex-wrap items-center gap-1.5 border-b bg-primary/5 px-3 py-2">
          <input type="checkbox" className="size-4 shrink-0 accent-primary" aria-label={t("Seleziona le attività gestibili di questa pagina")}
            disabled={pending || !available.length} checked={!!available.length && chosen.length === available.length}
            onChange={(e) => setScelte(e.target.checked ? Object.fromEntries(available.map((r) => [r.id, r.updated_at])) : {})} />
          <span role="status" className="me-auto ps-1 text-xs font-medium">
            {chosen.length ? t(chosen.length === 1 ? "{n} selezionata" : "{n} selezionate", { n: chosen.length }) : t("Tocca le attività da selezionare")}
          </span>
          <button type="button" className="tap-compact grid size-7 place-items-center rounded-md text-muted-foreground hover:text-foreground sm:order-last" aria-label={t("Chiudi selezione")} onClick={chiudiScelta}><X aria-hidden className="size-4" /></button>
          <div className="flex w-full flex-wrap gap-1.5 sm:w-auto">
            <CampoMultiplo field="status" quante={chosen.length} attivo={!pending && !!chosen.length} opzioni={opzioniStato(statuses, t)} salva={(value) => void cambiaScelte("status", value)} />
            <CampoMultiplo field="due_date" quante={chosen.length} attivo={!pending && !!chosen.length} salva={(value) => void cambiaScelte("due_date", value)} />
            <CampoMultiplo field="priority" quante={chosen.length} attivo={!pending && !!chosen.length} opzioni={opzioniPriorita(t)} salva={(value) => void cambiaScelte("priority", value)} />
            {admin && <CampoMultiplo field="assigned_to" quante={chosen.length} attivo={!pending && !!chosen.length && chosen.every((r) => !r.ufficio_id)} opzioni={riga.persone}
              hint={chosen.some((r) => r.ufficio_id) ? t("Un’attività d’area la prende in carico chi ne fa parte.") : undefined} salva={(value) => void cambiaScelte("assigned_to", value)} />}
          </div>
        </div>
      )}

      {!visible.length && !(board && recenti.length) ? vuoto : board ? (
        <div className="p-3 pb-0">
          <ProgettiBacheca righe={righe([...ordinate, ...recenti])} riga={riga} progetto={(r) => (waiting(mia(r)) ? blocked(mia(r)) : piuFasi ? nomeGruppo(stage(mia(r)), mia(r)) : "")}
            chiuseSettimana={!!apriCompletate} apriStato={apriCompletate} />
        </div>
      ) : (
        <div className="task-rows">
          <TestataAttivita />
          {[...gruppi].map(([id, { nome, righe: elenco }]) => {
            if (!elenco.length) return null;
            const aperto = !chiusi.has(mode + id);
            const delGruppo = tutte.filter((r) => gruppo(r) === id);
            return (
              <section key={mode + id} aria-label={nome} className="border-b last:border-b-0">
                <TitoloGruppo nome={nome} quante={ordinate.filter((r) => gruppo(r) === id).length} aperto={aperto} fatte={delGruppo.filter(done).length} totale={delGruppo.length}
                  persone={mode === "person" ? [] : [...new Set(elenco.map((r) => names.get(r.assigned_to || "") ?? "").filter(Boolean))]}
                  apriChiudi={() => setChiusi((prima) => { const dopo = new Set(prima); if (!dopo.delete(mode + id)) dopo.add(mode + id); return dopo; })} />
                {aperto && <div className="divide-y border-t">
                  {elenco.map((r) => (
                    <TaskBranch key={r.id} company={company} scope={scope} row={signals.get(r.id)} inRiga>
                      {(incarichi) => <RigaAttivita row={righe([r])[0]} riga={riga} prima={comando(r)} scelta={scegli && chosen.includes(r)} nota={<>
                        {waiting(r) && <span className="text-amber-700 dark:text-amber-400">{blocked(r)}</span>}
                        {incarichi}
                        {editable && <TaskSignals inRiga row={signals.get(r.id)} open={() => open(r.id, true)} />}
                      </>} />}
                    </TaskBranch>
                  ))}
                </div>}
              </section>
            );
          })}
          {rows.length < visible.length && (
            <button type="button" className="w-full border-t px-3 py-2.5 text-start text-xs font-medium text-primary hover:bg-muted/40" onClick={() => setStato({ chiave, scelte, limite: limite + PASSO })}>
              {t("Mostra altre {n}", { n: Math.min(PASSO, visible.length - rows.length) })}
            </button>
          )}
        </div>
      )}
    </>
  );
}
