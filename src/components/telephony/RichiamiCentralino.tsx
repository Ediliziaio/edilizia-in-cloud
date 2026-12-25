import {AiCallButton} from "./AiCallButton";
import { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronDown, ClipboardCheck, Phone, PhoneOutgoing } from "lucide-react";
import { toast } from "sonner";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { getTaskStatusLabel } from "@/lib/taskStatuses";
import { centralinoCallbackHref } from "@/lib/centralinoNavigation";
import { queryKeys } from "@/lib/queryKeys";
import { supabase } from "@/integrations/supabase/client";
import { useCallTranscript } from "@/hooks/useCallTranscript";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import { closedCallbackStatuses, fishCallbackOutcomes, phoneForFishCallback, saveFishCallbackOutcome, useFishCallbacks,
  type FishCallbackOutcome, type FishCallbackTask,
  puoModificareAttivita,
} from "@/lib/fishCallbacks";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useSoftphoneOptional } from "@/components/telephony/SoftphoneProvider";
import { CallTranscript } from "@/components/telephony/CallTranscript";
import { datiRichiamo, scadenzaRichiamo } from "@/lib/centralinoCoda";
import { cn } from "@/lib/utils";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const TaskDialog = lazy(() => import("@/components/tasks/TaskDialog").then(({ TaskDialog }) => ({ default: TaskDialog })));

function CallbackTaskEditor({ id, companyId, close }: { id: string; companyId: string; close: () => void }) {
  const t = useT();
  const cache = useQueryClient();
  const task = useQuery({
    queryKey: ["fish-callback-task", companyId, id],
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("tasks").select("*").eq("company_id", companyId).eq("id", id).single();
      if (error) throw new Error(t("Attività non disponibile."));
      return data;
    },
  });
  if (task.isPending) return <p role="status" className="text-sm">{t("Carico l’attività…")}</p>;
  if (task.isError) return <p role="alert" className="text-sm">{task.error.message}</p>;
  const scope = task.data.activity_scope;
  return (
    <Suspense fallback={<p role="status" className="text-sm">{t("Apro l’attività…")}</p>}>
      <TaskDialog workspace open onOpenChange={open => { if (!open) close(); }}
        task={{
          ...task.data,
          notes: task.data.notes || "",
          activity_scope: scope === "ufficio" || scope === "cantiere" ? scope : "generale",
        }}
        onSaved={() => {
          void cache.invalidateQueries({ queryKey: ["fish-callbacks", companyId] });
          void cache.invalidateQueries({ queryKey: ["fish-callback-task", companyId, id] });
          void cache.invalidateQueries({ queryKey: queryKeys.tasks.all });
          close();
        }}
      />
    </Suspense>
  );
}

/** Esito e nota già scritti: cambiare filtro o scheda smonta la riga, ma non deve cancellarli. */
const bozzeEsito = new Map<string, { outcome: FishCallbackOutcome | ""; detail: string }>();

function CallbackRow({ callback, companyId, focused, canViewContact, canEdit, canDial, closed, statusLabel, mioId, primo }: {
  callback: FishCallbackTask;
  companyId: string;
  focused: boolean;
  canViewContact: boolean;
  canEdit: boolean;
  canDial: boolean;
  closed: boolean;
  statusLabel: string;
  mioId?: string;
  /** Il richiamo scaduto da più tempo: l'unico col pulsante pieno. */
  primo?: boolean;
}) {
  const t = useT();
  const detailId = useId();
  const [open, setOpen] = useState(focused);
  const [editing, setEditing] = useState(false);
  const chiaveBozza = `${mioId}:${callback.id}`;
  const [bozza] = useState(() => bozzeEsito.get(chiaveBozza));
  const [outcomeOpen, setOutcomeOpen] = useState(!!bozza);
  const [outcome, setOutcome] = useState<FishCallbackOutcome | "">(bozza?.outcome ?? "");
  const [detail, setDetail] = useState(bozza?.detail ?? "");
  useEffect(() => {
    if (outcome || detail.trim()) bozzeEsito.set(chiaveBozza, { outcome, detail });
    else bozzeEsito.delete(chiaveBozza);
  }, [chiaveBozza, outcome, detail]);
  const formId = useId();
  const { isAdmin } = usePermissions();
  const modificabile = puoModificareAttivita(callback, { isAdmin, id: mioId });
  const canWork = canEdit && !closed && modificabile;
  // Telefonare si può anche se il richiamo è di un collega; scrivere l'esito no.
  const canCall = canEdit && !closed && canDial;
  const softphone = useSoftphoneOptional();
  const callBusy = !!softphone && softphone.status !== "idle";
  const phone = phoneForFishCallback(callback.notes);
  const cache = useQueryClient();
  const transcript = useCallTranscript(companyId, open ? callback.fish_call_id : undefined);
  const result = useMutation({
    retry: false,
    // L'errore resta scritto sotto il modulo: niente secondo avviso generico.
    meta: { silent: true },
    mutationFn: (selection: FishCallbackOutcome) => saveFishCallbackOutcome(companyId, callback, selection, detail),
    onSuccess: (_data, selection) => {
      bozzeEsito.delete(chiaveBozza);
      setOutcomeOpen(false);
      setOutcome("");
      setDetail("");
      toast.success(selection === "Contattato" ? t("Esito salvato. Richiamo completato.") : t("Esito salvato. Il richiamo resta da gestire."));
      void cache.invalidateQueries({ queryKey: ["fish-callback-task", companyId, callback.id] });
      void cache.invalidateQueries({ queryKey: queryKeys.tasks.all });
      void cache.invalidateQueries({ queryKey: ["my-task-count"] });
    },
    onSettled: () => cache.invalidateQueries({ queryKey: ["fish-callbacks", companyId] }),
  });

  const prendendo = useRef(false);
  const claim=useMutation({
    meta:{silent:true},
    mutationFn:async()=>{
      const {data:{user}}=await supabase.auth.getUser();
      if(!user)throw new Error();
      const {data,error}=await supabase.from("tasks").update({assigned_to:user.id})
        .eq("company_id",companyId).eq("id",callback.id).eq("fish_call_id",callback.fish_call_id)
        .eq("updated_at",callback.updated_at).is("assigned_to",null).select("id").maybeSingle();
      if(error || !data)throw new Error();
    },
    onSuccess:()=>toast.success(t("Richiamo assegnato a te")),
    onError:()=>toast.error(t("Richiamo già modificato o non assegnabile. Controlla la coda.")),
    onSettled:async()=>{ await cache.invalidateQueries({queryKey:["fish-callbacks",companyId]}); prendendo.current=false; }
  });
  function prendi() {
    if (prendendo.current) return;
    prendendo.current = true;
    claim.mutate();
  }
  function callBack() {
    if (!canCall || !phone || !softphone || callBusy) return;
    const name = callback.title.match(/^Richiamare (.+?) \(assistente AI\)$/)?.[1];
    softphone.startCall(phone, { name, contactId: callback.contact_id ?? undefined });
    if (canWork) setOutcomeOpen(true);
  }
  const { nome, motivo, ultimoEsito, tentativi } = datiRichiamo(callback.title, callback.notes);
  const scadenza = closed ? null : scadenzaRichiamo(callback.due_date, intlCampo());
  const note = callback.notes?.replace(/(?:^|\r?\n)Richiesta raccolta dall'assistente AI\.\r?$/m, "").trim();
  const incarico = callback.assigned_to == null ? null
    : mioId && callback.assigned_to === mioId ? "In carico a te" : "In carico a un collega";
  const soloLettura = canEdit && !closed && !modificabile && callback.assigned_to == null ? "Da assegnare da un amministratore" : null;
  const statoVisibile = scadenza && callback.status !== "da_fare" ? statusLabel : null;
  return (
    <article data-tono={closed ? "chiuso" : "azzurro"} aria-label={callback.title}>
      <div className="centralino-riga centralino-riga-richiamo">
        <PhoneOutgoing aria-hidden="true" className="size-4 shrink-0" />
        <div className="centralino-chi">
          <h3 className="truncate font-semibold" aria-label={`Richiamare ${nome}`}>{nome}</h3>
          {phone && <span className="tabular-nums text-muted-foreground">{phone}</span>}
        </div>
        <p className="centralino-nota">
          <span className="line-clamp-2">{motivo ?? "Motivo non indicato"}</span>
          {(ultimoEsito || incarico || statoVisibile) && <span className="block text-xs text-muted-foreground">
            {[statoVisibile, ultimoEsito && `${t(ultimoEsito.esito)} il ${ultimoEsito.quando}${tentativi > 1 ? ` · ${tentativi} tentativi` : ""}`, incarico, soloLettura].filter(Boolean).join(" · ")}
          </span>}
          {canWork && callback.assigned_to === null && <button type="button" className="centralino-prendi" disabled={claim.isPending} onClick={prendi}>{t("Prendi in carico")}</button>}
        </p>
        <span className="centralino-quando">
          {scadenza ? <span className="centralino-etichetta" data-tono={scadenza.tono}>{scadenza.testo}</span>
            : <span className="centralino-etichetta" data-tono={closed ? "chiuso" : "futuro"}>{statusLabel}</span>}
        </span>
        <div className="centralino-azioni">
          {canCall && <Button size="sm" variant={primo ? "default" : "outline"} className={primo ? undefined : "centralino-richiama"} disabled={!phone || !softphone || callBusy || result.isPending}
            title={phone ?? t("Recapito del richiamo non disponibile")} onClick={callBack}>
            <Phone className="mr-1.5 h-4 w-4" /> {t("Richiama")}
          </Button>}
          {canWork && <Button size="sm" variant="outline" aria-expanded={outcomeOpen} aria-controls={formId}
            onClick={() => setOutcomeOpen(current => !current)}>
            <ClipboardCheck className="mr-1.5 h-4 w-4" /> {t("Segna esito")}
          </Button>}
          <Button size="icon" variant="ghost" className="size-9" aria-expanded={open} aria-controls={detailId}
            aria-label={`${open ? "Chiudi" : "Apri"} i dettagli di ${nome}`} onClick={() => setOpen(current => !current)}>
            <ChevronDown className={cn("size-4 motion-safe:transition-transform", open && "rotate-180")} />
          </Button>
        </div>
      </div>
      {canWork && outcomeOpen && (
        <form id={formId} aria-label={t("Registra esito")} className="space-y-3 border-t bg-orange-50/50 p-3 dark:bg-orange-950/20"
          onSubmit={event => {
            event.preventDefault();
            if (outcome && !callBusy && !result.isPending) result.mutate(outcome);
          }}>
          <div className="grid gap-3 sm:grid-cols-[13rem_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor={`${formId}-outcome`}>{t("Esito del richiamo")}</Label>
              <select id={`${formId}-outcome`} required value={outcome} disabled={result.isPending}
                className="flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                onChange={event => setOutcome(fishCallbackOutcomes.find(value => value === event.target.value) ?? "")}>
                <option value="">{t("Seleziona esito")}</option>
                {fishCallbackOutcomes.map(value => <option key={value} value={value}>{t(value)}</option>)}
              </select>
              {outcome && <p className="text-xs text-muted-foreground">
                {outcome === "Contattato" ? t("Il richiamo verrà completato.") : t("Il richiamo resterà da gestire.")}
              </p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${formId}-note`}>{t("Nota facoltativa")}</Label>
              <Textarea id={`${formId}-note`} rows={2} maxLength={500} value={detail} disabled={result.isPending}
                onChange={event => setDetail(event.target.value)} />
            </div>
          </div>
          {callBusy && <p role="status" className="text-xs text-muted-foreground">{t("Puoi salvare l’esito al termine della chiamata.")}</p>}
          {result.isError && <p role="alert" className="text-sm text-destructive">{result.error.message}</p>}
          <Button type="submit" size="sm" className="eic-motion-button" disabled={!outcome || callBusy || result.isPending}>
            {result.isPending ? t("Salvataggio…") : t("Salva esito")}
          </Button>
        </form>
      )}
      <div id={detailId} hidden={!open} className="space-y-3 border-t bg-muted/20 p-3 text-sm">
        {open && <>
          <div className="flex flex-wrap items-center gap-2">
            {canCall && canViewContact && callback.contact_id && phone && !callBusy &&
              <AiCallButton callback={callback} phone={phone} contactId={callback.contact_id}/>}
            {canViewContact && callback.contact_id && (
              <Button size="sm" variant="outline" asChild>
                <Link to={`/azienda/marketing/contatti/${callback.contact_id}?pannello=chiamate`}>{t("Apri scheda CRM")}</Link>
              </Button>
            )}
            {canEdit && <Button size="sm" variant="outline" onClick={() => setEditing(current => !current)}>{t("Gestisci richiamo")}</Button>}
          </div>
          {note && <p className="whitespace-pre-line break-words">{note}</p>}
          {transcript.isPending ? <p role="status" className="text-sm">{t("Carico la trascrizione…")}</p>
            : transcript.isError ? (
              <p role="alert" className="text-sm">{transcript.error.message}{" "}
                <Button size="sm" variant="ghost" onClick={() => void transcript.refetch()}>{t("Riprova")}</Button>
              </p>
            ) : <CallTranscript turns={transcript.data} />}
        </>}
      </div>
      {editing && canEdit && <CallbackTaskEditor id={callback.id} companyId={companyId} close={() => setEditing(false)} />}
    </article>
  );
}

export function RichiamiCentralino({ callbackId, mioId }: { callbackId?: string; mioId?: string }) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const permissions = usePermissions();
  const [params] = useSearchParams();
  const [showAll, setShowAll] = useState(false);
  const allowed = permissions.isAdmin || permissions.canViewOrders;
  const { statuses } = useTaskStatuses(allowed ? companyId : undefined);
  const closedStatuses=closedCallbackStatuses(statuses);
  const query = useFishCallbacks(companyId, { callbackId, closedStatuses: !callbackId && !showAll ? closedStatuses : undefined }, allowed);
  const primo = query.data?.filter(r => !closedStatuses.includes(r.status) && scadenzaRichiamo(r.due_date)?.tono === "scaduto")
    .sort((a, b) => Date.parse(a.due_date!) - Date.parse(b.due_date!))[0]?.id;
  if (permissions.isLoading) return <p role="status" className="text-sm">{t("Verifico i permessi…")}</p>;
  if (!allowed) return <p className="rounded-lg border p-3 text-sm">{t("Serve l’accesso alle attività per consultare i richiami.")}</p>;
  return (
    <section aria-label={t("Richiami del centralino")} className="w-full space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{callbackId ? t("Richiamo collegato") : t("Richiami")}</h2>
        {callbackId ? (
          <Button asChild variant="outline" size="sm"><Link to={centralinoCallbackHref(undefined, params)}>{t("Torna alla coda")}</Link></Button>
        ) : (
          <div role="group" aria-label={t("Stato dei richiami")} className="centralino-scelta">
            <button type="button" aria-pressed={!showAll} onClick={() => setShowAll(false)}>{t("Da gestire")}</button>
            <button type="button" aria-pressed={showAll} onClick={() => setShowAll(true)}>{t("Tutti")}</button>
          </div>
        )}
      </div>
      {!companyId || query.isPending ? <p role="status" className="text-sm">{t("Carico i richiami…")}</p>
        : query.isError ? (
          <p role="alert" className="text-sm">{query.error.message}{" "}
            <Button size="sm" variant="ghost" onClick={() => void query.refetch()}>{t("Riprova")}</Button>
          </p>
        ) : !query.data.length ? (
          <p className="rounded-xl border bg-card px-3 py-3 text-sm text-muted-foreground">
            {callbackId ? t("Richiamo non disponibile.") : showAll ? t("La coda è vuota.") : t("Non ci sono richiami da gestire.")}
          </p>
        )
          : <div className="centralino-righe">{query.data.map(callback => (
            <CallbackRow mioId={mioId} key={callback.id} primo={callback.id === primo} companyId={companyId} callback={callback}
              focused={!!callbackId} statusLabel={getTaskStatusLabel(callback.status, statuses)} canViewContact={permissions.canViewMarketingContacts}
              closed={closedStatuses.includes(callback.status)} canDial={permissions.isAdmin || permissions.canViewMarketingAiAgent}
              canEdit={!permissions.solaLettura && (permissions.isAdmin || permissions.canEditOrders)} />
          ))}</div>}
      {query.data && query.data.length >= 100 && <p className="text-xs text-muted-foreground">Sono mostrati i primi 100{showAll ? ", dai più recenti" : ", dalla scadenza più vicina"}.</p>}
    </section>
  );
}
