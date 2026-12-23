import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, isToday, isYesterday } from "date-fns";
import { ArrowRight } from "lucide-react";
import { TaskStatusBadge } from "@/components/tasks/TaskStatusBadge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { supabase } from "@/integrations/supabase/client";
import type { Action } from "@/lib/attivita/collaboration";
import { vociCronologia, type Cambio, type Passaggio } from "@/lib/attivita/cronologia";
import { dataBreve } from "@/lib/attivita/dataBreve";
import { matchesTask } from "@/lib/attivita/workspace";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { caricaProfiliPerId, nomeProfilo } from "@/lib/profilesLookup";
import { PRIORITY_CONFIG, prioritaNota } from "@/lib/taskPriorities";
import { getTaskStatusLabel, type TaskStatusDefinition } from "@/lib/taskStatuses";
import { useInternalProjects } from "./ProgettiInterni";
import { RIGHE_REGISTRO, useTaskLog } from "./taskRecord";
import { TaskSearch } from "./TaskFilter";

function NomeProgetto({ company, id }: { company: string; id: string }) {
  const { user } = useAuth(), t = useT();
  const elenco = useInternalProjects(company, user!.id);
  return <>{elenco.data?.list.find(p => p.id === id)?.name ?? t("Progetto")}</>;
}

/** Da cosa a cosa: «4 dic → 24 dic», con lo stato nel suo colore. */
export function CambioVoce({ cambio: { campo, prima, dopo }, company, statuses, nome }: {
  cambio: Cambio; company: string; statuses: TaskStatusDefinition[]; nome: (id: string) => string;
}) {
  const t = useT();
  const lato = (valore: string | null) => !valore ? "—"
    : campo === "status" ? <TaskStatusBadge status={valore} statuses={statuses} compact className="h-5 px-1.5" />
      : campo === "priority" ? t(PRIORITY_CONFIG[prioritaNota(valore)].label)
        : campo === "assigned_to" ? nome(valore)
          : campo === "internal_project_id" ? <NomeProgetto company={company} id={valore} />
            : campo === "title" ? valore : dataBreve(valore);
  return <span className="inline-flex max-w-full flex-wrap items-center gap-1.5 text-foreground">
    <span className="min-w-0 text-muted-foreground [overflow-wrap:anywhere]">{lato(prima)}</span>
    <ArrowRight size={13} aria-label={t("diventa")} className="shrink-0 text-muted-foreground rtl:rotate-180" />
    <span className="min-w-0 [overflow-wrap:anywhere]">{lato(dopo)}</span>
  </span>;
}

/** Tutto ciò che è successo all'attività, dal più recente: incarichi, richieste e modifiche in un elenco solo. */
export function Cronologia({ company, id, azioni, persona, registro, nascita }: {
  company: string; id: string;
  /** Manca finché non è arrivato. */
  azioni?: Action[];
  /** Nome e cognome di chi è nel team, anche di chi guarda: «Io ha affidato» non si legge. */
  persona: (id: string) => string;
  /** Chi può solo leggere non vede il registro delle modifiche. */
  registro: boolean; nascita?: { quando: string; chi: string | null };
}) {
  const t = useT();
  const { user } = useAuth();
  const { statuses } = useTaskStatuses(company);
  const [cerca, setCerca] = useState("");
  const log = useTaskLog(company, registro ? id : undefined);
  const passaggi = useQuery({
    queryKey: ["tasks", "history", company, id, user?.id],
    retry: false,
    meta: { silent: true },
    queryFn: async () => {
      const { data, error } = await supabase.from("task_transitions" as never)
        .select("id,actor,assigned_to,previous_status,next_status,previous_project,next_project,created_at")
        .eq("company_id", company).eq("task_id", id).order("id", { ascending: false }).limit(50);
      if (error) throw error;
      return data as unknown as Passaggio[];
    },
  });
  const ignoti = [...new Set([
    ...(azioni ?? []).flatMap(a => [a.actor, a.recipient]), ...(passaggi.data ?? []).flatMap(p => [p.actor, p.assigned_to]), nascita?.chi,
  ])].filter((uid): uid is string => !!uid && !persona(uid)).sort();
  // Chi ha lasciato il team resta scritto col suo nome.
  const profili = useQuery({
    queryKey: ["tasks", "history-people", company, ignoti],
    enabled: ignoti.length > 0,
    staleTime: 300_000,
    meta: { silent: true },
    queryFn: () => caricaProfiliPerId(ignoti),
  });
  const nome = (uid: string) => persona(uid) || nomeProfilo(profili.data?.get(uid), t("Utente"));
  // Finché il registro non risponde i passaggi del database sembrerebbero modifiche a sé: si aspetta.
  const attesa = !azioni || passaggi.isLoading || log.isLoading;
  const voci = attesa ? [] : vociCronologia({ azioni, registro: log.data, passaggi: passaggi.data, nascita, nome, t });
  const viste = voci.filter(v => matchesTask(cerca, v.chi, v.frase, v.testo, ...v.cambi.flatMap(c => [c.prima, c.dopo].map(x => x && c.campo === "status" ? t(getTaskStatusLabel(x, statuses)) : x))));
  const giorno = (iso: string) => {
    const data = new Date(iso);
    return isToday(data) ? t("Oggi") : isYesterday(data) ? t("Ieri") : format(data, "EEEE d MMMM yyyy", { locale: dateFnsCampo() });
  };
  return <div className="space-y-2">
    {voci.length > 5 && <TaskSearch value={cerca} change={setCerca} label={t("Cerca") + " · " + t("Cronologia")} />}
    {(log.isError || passaggi.isError) && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 px-3 py-2 text-xs">
      {t("Non riesco a leggere tutte le modifiche.")}
      <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => { if (log.isError) void log.refetch(); if (passaggi.isError) void passaggi.refetch(); }}>{t("Riprova")}</Button>
    </div>}
    {attesa ? <div role="status" aria-label={t("Caricamento…")} className="space-y-3 py-2">{[1, 2, 3].map(n => <div key={n} className="h-4 animate-pulse rounded bg-muted" />)}</div>
      : !viste.length ? <p className="py-2 text-sm text-muted-foreground">{cerca ? t("Nessun risultato") : t("Nessun aggiornamento registrato.")}</p>
        : <ol aria-label={t("Cronologia")} className="text-sm">
          {viste.map((v, i) => <Fragment key={v.id}>
            {(!i || giorno(v.quando) !== giorno(viste[i - 1].quando)) && <li className="pb-1 pt-3 text-xs font-medium text-muted-foreground first:pt-0">{giorno(v.quando)}</li>}
            <li className="flex items-baseline gap-3 py-1.5">
              <div className="min-w-0 flex-1 text-muted-foreground [overflow-wrap:anywhere]">
                <span className="font-medium text-foreground">{v.chi}</span> {v.frase}{v.volte > 1 && ` ×${v.volte}`}
                {v.cambi.length > 0 && <div className="mt-1 flex flex-col items-start gap-1 text-[13px]">{v.cambi.map(c => <CambioVoce key={c.campo} cambio={c} company={company} statuses={statuses} nome={nome} />)}</div>}
                {v.testo && <p className="mt-0.5 line-clamp-3 text-foreground">{v.testo}</p>}
              </div>
              <time dateTime={v.quando} className="shrink-0 text-xs tabular-nums text-muted-foreground">{format(new Date(v.quando), "HH:mm")}</time>
            </li>
          </Fragment>)}
        </ol>}
    {log.data?.length === RIGHE_REGISTRO && !cerca && <p className="text-xs text-muted-foreground">{t("Mostro le ultime {n} modifiche.", { n: RIGHE_REGISTRO })}</p>}
  </div>;
}
