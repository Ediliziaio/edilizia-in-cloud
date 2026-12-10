import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type ApprovalProgress = { total: number; current: number; completed: number; can_decide: boolean; steps: { label: string; state: "pending" | "approved" | "rejected" | "invalid"; approver_id: string; approver_name?: string | null }[] };
type Approval = { approval_progress?: ApprovalProgress; action_kind?: "create_task" | "send_whatsapp"; proposal_id: string; hash: string; state: string; expires_at: string; summary: string; assignee?: { id: string; name: string }; effective_action?: { type: "create_task" | "send_whatsapp"; title?: string; text?: string; notes?: string | null; priority?: string; category?: string; assigned_to?: string; due_days?: number | null }; preview_verified?: boolean; source: { id?: string; first_name?: string; last_name?: string; phone?: string } };
type Props = { companyId: string; actorId: string; flowId: string };
type RpcResult = { data: unknown; error: unknown };
type RpcBuilder = PromiseLike<RpcResult> & { setHeader: (name: string, value: string) => RpcBuilder; abortSignal: (signal: AbortSignal) => RpcBuilder };
// These RPCs are local candidates until their native SQL contract is installed.
// Resolved at call time: binding at import breaks any module that only mocks part of the client.
const rpc = ((name: string, args: Record<string, unknown>) => (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => RpcBuilder).call(supabase, name, args)) as (name: string, args: Record<string, unknown>) => RpcBuilder;
const STATES: Record<string, string> = { pending: "Da confermare", approved: "Confermata · in attesa di esecuzione", rejected: "Rifiutata", invalid: "Non più valida", claimed: "Esito da verificare · non ripetere", applied: "Eseguita", failed: "Non completata · verifica necessaria", expired: "Scaduta" };

function verifiedApprovals(data: unknown): Approval[] {
  if (!Array.isArray(data)) throw new Error("Conferme non verificabili.");
  for (const row of data) {
    if (!row || typeof row.proposal_id !== "string" || !row.proposal_id || typeof row.hash !== "string" || !row.hash
      || typeof row.summary !== "string" || !Object.hasOwn(STATES, row.state) || typeof row.expires_at !== "string" || !Number.isFinite(Date.parse(row.expires_at))) throw new Error("Conferme non verificabili.");
    if (row.approval_progress !== undefined) {
      const progress = row.approval_progress;
      if (!progress || !Number.isInteger(progress.total) || progress.total < 2 || progress.total > 3
        || !Number.isInteger(progress.completed) || progress.completed < 0 || progress.completed > progress.total
        || progress.current !== progress.completed + 1 || typeof progress.can_decide !== "boolean"
        || !Array.isArray(progress.steps) || progress.steps.length !== progress.total
        || progress.steps.some((step: ApprovalProgress["steps"][number]) => !step || typeof step.label !== "string" || !step.label.trim() || Array.from(step.label).length > 60
          || !["pending", "approved", "rejected", "invalid"].includes(step.state) || typeof step.approver_id !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(step.approver_id)
          || (step.approver_name != null && typeof step.approver_name !== "string"))) throw new Error("Ordine delle approvazioni non verificabile.");
    }
    if (!["pending", "approved"].includes(row.state)) continue;
    const action = row.effective_action;
    if (row.preview_verified !== true || !action || !["create_task", "send_whatsapp"].includes(action.type)) throw new Error("Anteprima canonica non verificata.");
    if (action.type === "send_whatsapp") {
      if (typeof action.text !== "string" || !action.text.trim() || typeof row.source?.phone !== "string" || !row.source.phone) throw new Error("Anteprima canonica non verificata.");
    } else if (typeof action.title !== "string" || !action.title || typeof action.assigned_to !== "string"
      || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(action.assigned_to)
      || typeof action.priority !== "string" || typeof action.category !== "string"
      || (action.notes != null && typeof action.notes !== "string")
      || (action.due_days != null && (!Number.isInteger(action.due_days) || action.due_days < 0 || action.due_days > 365))) throw new Error("Anteprima canonica non verificata.");
  }
  return data as Approval[];
}

export function OperationsApprovalsPanel(props: Props) {
  const auth = useAuth();
  const permissions = usePermissions();
  const t = useT();
  const [accessRevision, setAccessRevision] = useState(0);
  useEffect(() => {
    const revoked = (event: Event) => {
      const affectedCompany = (event as CustomEvent<{ companyId?: string }>).detail?.companyId;
      if (!affectedCompany || affectedCompany === props.companyId) setAccessRevision(value => value + 1);
    };
    window.addEventListener("eic:commercial-access-revoked", revoked);
    return () => window.removeEventListener("eic:commercial-access-revoked", revoked);
  }, [props.companyId]);
  const enabled = !auth.isLoading && !permissions.isLoading && !permissions.loadError && !!permissions.canViewAutomazioni
    && auth.user?.id === props.actorId && auth.effectiveCompany?.id === props.companyId && !!props.flowId;
  const scope = JSON.stringify([props.companyId, props.actorId, props.flowId, accessRevision, auth.role, auth.viewAsRole, auth.viewAsUserId, auth.impersonatedCompanyId, permissions]);
  if (!enabled) return <section aria-label={t("Conferme Operations OS")}><p role={auth.isLoading || permissions.isLoading ? "status" : "alert"} className="text-sm text-muted-foreground">{t(auth.isLoading || permissions.isLoading ? "Verifica autorizzazioni…" : "Conferme non disponibili con le autorizzazioni attuali.")}</p></section>;
  return <ApprovalsForScope key={scope} {...props} scope={scope} canDecide={!permissions.solaLettura && !auth.viewAsRole && !auth.viewAsUserId} />;
}

function ApprovalsForScope({ companyId, actorId, flowId, scope, canDecide }: Props & { scope: string; canDecide: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const key = ["operations-approvals", companyId, actorId, flowId, scope];
  const [now, setNow] = useState(Date.now);
  const mounted = useRef(true);
  const busy = useRef(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    mounted.current = true;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { mounted.current = false; window.clearInterval(timer); request.current?.abort(); };
  }, []);
  const list = useQuery({ queryKey: key, queryFn: async ({ signal }) => {
    signal.throwIfAborted();
    const { data, error } = await rpc("operations_approvals_list", { p_company: companyId, p_flow: flowId }).setHeader("x-azienda-scheda", companyId).abortSignal(signal);
    signal.throwIfAborted();
    if (error) throw new Error("Conferme non verificabili.");
    return verifiedApprovals(data);
  }, staleTime: 0, gcTime: 0, retry: false, refetchOnMount: "always", refetchOnWindowFocus: "always", refetchInterval: 15000 });
  const confirmed = list.isSuccess && !list.isFetching && !list.isError && !list.isPlaceholderData;
  const current = useRef({ confirmed, rows: list.data });
  useLayoutEffect(() => { current.current = { confirmed, rows: list.data }; }, [confirmed, list.data]);
  const decision = useMutation({ mutationFn: async ({ proposal, approved }: { proposal: Approval; approved: boolean }) => {
    const valid = current.current.confirmed && current.current.rows?.some(row => row.proposal_id === proposal.proposal_id && row.hash === proposal.hash && row.state === "pending" && (!row.approval_progress || (row.approval_progress.can_decide && row.approval_progress.completed === proposal.approval_progress?.completed)));
    if (!mounted.current || !canDecide || !valid || Date.parse(proposal.expires_at) <= Date.now()) throw new Error("Proposta cambiata, scaduta o già decisa. Aggiorna l’elenco.");
    const controller = new AbortController();
    request.current = controller;
    const { data, error } = await rpc("operations_approval_decide", { p_company: companyId, p_proposal: proposal.proposal_id, p_hash: proposal.hash, p_decision: approved ? "approved" : "rejected" }).setHeader("x-azienda-scheda", companyId).abortSignal(controller.signal);
    controller.signal.throwIfAborted();
    if (error) throw new Error("Decisione non registrata. Aggiorna e verifica lo stato prima di riprovare.");
    if (!data || typeof data !== "object" || !("changed" in data) || data.changed !== true) throw new Error("Proposta cambiata, scaduta o già decisa. Aggiorna l’elenco.");
  }, onSettled: async () => {
    if (mounted.current) await qc.invalidateQueries({ queryKey: key, exact: true });
    busy.current = false;
  } });
  const decide = (proposal: Approval, approved: boolean) => {
    if (busy.current || !current.current.confirmed || !canDecide) return;
    busy.current = true;
    decision.mutate({ proposal, approved });
  };
  const awaitingDecision = (proposal: Approval) => proposal.state === "pending" && Date.parse(proposal.expires_at) > now;
  const groups = [
    { title: "Da decidere", rows: (list.data ?? []).filter(awaitingDecision) },
    { title: "Esiti recenti", rows: (list.data ?? []).filter(proposal => !awaitingDecision(proposal)) },
  ];
  return <section className="space-y-4 border-t pt-5" aria-label={t("Conferme Operations OS")}>
    <div className="flex items-start justify-between gap-3"><div><h3 className="text-base font-semibold">{t("Azioni e risultati")}</h3><p className="mt-1 text-xs text-muted-foreground">{t("Qui decidi le singole azioni. L’approvazione non vale per tutto il flusso.")}</p></div><Button type="button" size="sm" variant="outline" disabled={list.isFetching || decision.isPending} onClick={() => { void list.refetch(); }}>{t("Aggiorna")}</Button></div>
    {!canDecide && <p className="text-xs text-muted-foreground">{t("Consultazione soltanto: torna al tuo profilo autorizzato per decidere.")}</p>}
    {list.isError ? <p role="alert" className="text-sm text-destructive">{t("Conferme non disponibili: nessuna azione autorizzata.")}</p> : !confirmed ? <p role="status" className="text-sm">{t("Verifica conferme…")}</p> : <>
      {!list.data?.length && <p className="text-sm text-muted-foreground">{t("Nessuna azione da confermare in questo flusso.")}</p>}
      {groups.filter(group => group.rows.length > 0).map(group => <div key={group.title} className="space-y-3"><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t(group.title)} · {group.rows.length}</h4>{group.rows.map(proposal => {
        const expired = ["pending", "approved"].includes(proposal.state) && Date.parse(proposal.expires_at) <= now;
        return <article key={proposal.proposal_id} className="space-y-2 border-t pt-3 first:border-t-0 first:pt-0">
          <div className="flex flex-wrap items-start justify-between gap-2"><h4 className="text-sm font-medium">{proposal.summary}</h4><span className="text-xs text-muted-foreground">{t(proposal.state === "applied" && proposal.action_kind === "create_task" ? "Attività creata" : STATES[expired ? "expired" : proposal.state])}</span></div>
          {proposal.approval_progress && <div className="space-y-2">
            <p className="text-xs font-medium">{proposal.approval_progress.completed}/{proposal.approval_progress.total} {t("conferme ricevute")}{proposal.approval_progress.completed < proposal.approval_progress.total && proposal.state === "pending" && !expired ? ` · ${t("In attesa del passaggio")} ${proposal.approval_progress.current}` : ""}</p>
            <ol aria-label={t("Percorso di approvazione")} className="space-y-1 text-xs text-muted-foreground">{proposal.approval_progress.steps.map((step, index) => <li key={index} className="flex flex-wrap gap-x-2"><span className="font-medium text-foreground">{index + 1}. {step.label}</span><span>{step.approver_name || t("Persona non più verificabile")}</span><span>{t(step.state === "approved" ? "Confermato" : step.state === "rejected" ? "Rifiutato" : step.state === "invalid" ? "Da riesaminare" : "In attesa")}</span></li>)}</ol>
            {proposal.state === "pending" && !expired && !proposal.approval_progress.can_decide && <p className="text-xs text-muted-foreground">{t("Adesso deve decidere la persona indicata nel passaggio in attesa. Le altre conferme non vengono anticipate.")}</p>}
          </div>}
          {proposal.effective_action && <p className="text-xs font-medium text-muted-foreground">{t(proposal.effective_action.type === "send_whatsapp" ? proposal.approval_progress ? "Il messaggio può partire solo dopo tutte le conferme, tramite Meta." : "Dopo la conferma il flusso può inviare questo messaggio tramite Meta." : proposal.approval_progress ? "L’attività viene creata solo dopo tutte le conferme. Non viene inviato alcun messaggio." : "Dopo la conferma viene creata un’attività interna. Non viene inviato alcun messaggio.")}</p>}
          <p className="whitespace-pre-wrap break-words text-sm">{String(proposal.effective_action?.text ?? proposal.effective_action?.title ?? "")}</p>
          {proposal.effective_action?.notes ? <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{proposal.effective_action.notes}</p> : null}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {proposal.assignee && <p>{t("Assegnata a")}: {proposal.assignee.name || t("Utente selezionato nel flusso")}</p>}
            {proposal.effective_action?.priority ? <p>{t("Priorità")}: {proposal.effective_action.priority}</p> : null}
            {proposal.effective_action?.due_days != null ? <p>{t("Scadenza, giorni dalla creazione")}: {String(proposal.effective_action.due_days)}</p> : null}
            {proposal.effective_action?.type === "send_whatsapp" && proposal.source?.phone && <p>{t("Destinatario del messaggio")}: {proposal.source.phone}</p>}
            {["pending", "approved"].includes(proposal.state) && <p>{t("Scadenza conferma")}: {new Date(proposal.expires_at).toLocaleString("it-IT", { timeZone: "Europe/Rome" })}</p>}
          </div>
          {proposal.state === "pending" && !expired && canDecide && (!proposal.approval_progress || proposal.approval_progress.can_decide) && <div className="flex flex-wrap gap-2"><Button type="button" size="sm" disabled={decision.isPending} onClick={() => decide(proposal, true)}>{t("Conferma questa azione")}</Button><Button type="button" size="sm" variant="outline" disabled={decision.isPending} onClick={() => decide(proposal, false)}>{t("Rifiuta")}</Button></div>}
        </article>;
      })}</div>)}
    </>}
    {decision.isError && <p role="alert" className="text-sm text-destructive">{decision.error instanceof Error ? decision.error.message : t("Decisione non registrata.")}</p>}
  </section>;
}
