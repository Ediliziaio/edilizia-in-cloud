/**
 * Azioni di Silvio che aspettano un sì: ordinate per rischio, filtrabili, con la scadenza. Il rifiuto chiede il
 * motivo (insegna a Silvio), l'approvazione a rischio alto richiede la password, ogni scelta finisce nel registro.
 */
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { format, formatDistanceStrict } from "date-fns";
import { it } from "date-fns/locale";
import { CheckCircle2, XCircle, AlertTriangle, Loader2 } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ElencoTabella, TestoLungo } from "@/components/admin/ai-shared/ElencoTabella";
import { Stato } from "@/components/admin/ai-shared/Pezzi";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import type { TonoNumero } from "@/components/admin/NumeriPagina";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { ConfirmWithPasswordDialog } from "@/components/admin/ConfirmWithPasswordDialog";
import { logAdminAuditAction } from "@/lib/admin/auditLog";
import type { PendingApproval, ApprovalRiskLevel } from "./shared";

const RISK_LABEL: Record<string, string> = {
  low: "Basso",
  medium: "Medio",
  yellow: "Medio",
  high: "Alto",
  red: "Alto",
  critical: "Critico",
};

const RISK_TONO: Record<string, TonoNumero> = {
  low: "spento",
  medium: "neutro",
  yellow: "attenzione",
  high: "attenzione",
  red: "critico",
  critical: "critico",
};

// Risk weight per ordinamento priorità (più alto = più urgente)
const RISK_WEIGHT: Record<string, number> = {
  critical: 100,
  red: 80,
  high: 70,
  yellow: 50,
  medium: 40,
  low: 10,
};

const STATUS_LITERALS = {
  approved: "approved",
  rejected: "rejected",
} as const;

type ResolveStatus = (typeof STATUS_LITERALS)[keyof typeof STATUS_LITERALS];

function normalizeRisk(value: string | null | undefined): ApprovalRiskLevel | null {
  if (!value) return null;
  const v = value.toLowerCase();
  if (v in RISK_LABEL) return v as ApprovalRiskLevel;
  return null;
}

function isCritical(risk: ApprovalRiskLevel | null): boolean {
  return risk === "critical" || risk === "red" || risk === "high";
}

export function ApprovalsTab() {
  const queryClient = useQueryClient();
  const [riskFilter, setRiskFilter] = useState<string>("all");
  const [confirmTarget, setConfirmTarget] = useState<
    | { approval: PendingApproval; status: ResolveStatus; needsPasswordAuth: boolean }
    | null
  >(null);
  const [rejectNote, setRejectNote] = useState("");

  const { data, isLoading, refetch, isFetching, dataUpdatedAt } = useQuery({
    queryKey: ["silvio-pending-approvals"],
    refetchInterval: 30_000,
    // refetchIntervalInBackground default false → niente refetch quando il
    // tab del browser non è focused (battery + cost saver)
    queryFn: async () => {
      const { data, error } = await supabase
        .from("silvio_pending_approvals")
        .select("*")
        .eq("status", "awaiting")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as PendingApproval[];
    },
  });

  // Ordinamento: prima per risk_level (critical → low), poi per created_at desc.
  const sortedFiltered = useMemo(() => {
    const list = data ?? [];
    // Stesso fallback "low" del counter: senza, le approval con risk NULL
    // erano contate come "Basso (N)" ma il filtro ne mostrava 0.
    const filtered = riskFilter === "all" ? list : list.filter((a) => (normalizeRisk(a.risk_level) ?? "low") === riskFilter);
    return [...filtered].sort((a, b) => {
      const aWeight = RISK_WEIGHT[normalizeRisk(a.risk_level) ?? "low"] ?? 0;
      const bWeight = RISK_WEIGHT[normalizeRisk(b.risk_level) ?? "low"] ?? 0;
      if (aWeight !== bWeight) return bWeight - aWeight;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [data, riskFilter]);

  const riskCounts = useMemo(() => {
    const counts: Record<string, number> = { all: data?.length ?? 0 };
    (data ?? []).forEach((a) => {
      const r = normalizeRisk(a.risk_level) ?? "low";
      counts[r] = (counts[r] ?? 0) + 1;
    });
    return counts;
  }, [data]);

  const resolveMutation = useMutation({
    mutationFn: async ({
      approval,
      status,
      note,
    }: {
      approval: PendingApproval;
      status: ResolveStatus;
      note?: string;
    }) => {
      // Type-safe RPC call (no più `as never` workaround).
      // I types in supabase/types.ts ora rispecchiano la funzione DB.
      const { error } = await supabase.rpc("silvio_admin_resolve_approval", {
        p_approval_id: approval.id,
        p_status: status,
        // `p_modified_payload` accetta Json | null — passiamo undefined per
        // delegare il default DB (NULL).
        p_resolution_note: note ?? undefined,
      });
      if (error) throw error;
      // Audit log esplicito client-side (oltre a quello DB-level dell'RPC).
      // Forensics ridondante = good practice per azioni distruttive.
      void logAdminAuditAction({
        action: status === "approved" ? "silvio_approval.approve" : "silvio_approval.reject",
        targetType: "silvio_pending_approval",
        targetId: approval.id,
        details: {
          action_id: approval.action_id,
          action_type: approval.action_type ?? null,
          risk_level: approval.risk_level ?? null,
          company_id: approval.company_id ?? null,
          resolution_note: note ?? null,
        },
      });
    },
    onSuccess: (_, { status }) => {
      toast.success(
        status === "approved" ? "Approvata · in esecuzione" : "Rifiutata · feedback registrato",
      );
      queryClient.invalidateQueries({ queryKey: ["silvio-pending-approvals"] });
      queryClient.invalidateQueries({ queryKey: ["silvio-action-queue"] });
      queryClient.invalidateQueries({ queryKey: ["ai-operate-counters"] });
      setConfirmTarget(null);
      setRejectNote("");
    },
    onError: (e: Error) => toast.error("Errore", { description: e.message }),
  });

  const openConfirm = (approval: PendingApproval, status: ResolveStatus) => {
    const risk = normalizeRisk(approval.risk_level);
    const needsPasswordAuth = status === "approved" && isCritical(risk);
    setConfirmTarget({ approval, status, needsPasswordAuth });
    setRejectNote("");
  };

  const executeResolve = (note?: string) => {
    if (!confirmTarget) return;
    resolveMutation.mutate({
      approval: confirmTarget.approval,
      status: confirmTarget.status,
      note,
    });
  };

  return (
    <>
      <ComandiPagina azioni={<BottoneAggiorna inCorso={isFetching} onClick={() => void refetch()} />} />
      <BarraElenco label="Filtra le azioni da approvare" destra={
        <p className="flex h-8 items-center text-xs text-muted-foreground">
          {riskFilter === "all" ? `${data?.length ?? 0} in attesa` : `${sortedFiltered.length} di ${data?.length ?? 0}`}
        </p>
      }>
        <Select value={riskFilter} onValueChange={setRiskFilter}>
          <SelectTrigger aria-label="Rischio" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tutti i rischi ({riskCounts.all ?? 0})</SelectItem>
            {(["critical", "red", "high", "yellow", "medium", "low"] as const).map((r) =>
              riskCounts[r] ? <SelectItem key={r} value={r}>{RISK_LABEL[r]} ({riskCounts[r]})</SelectItem> : null,
            )}
          </SelectContent>
        </Select>
      </BarraElenco>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-2 p-4"><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
          ) : !data || data.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              tone="success"
              size="md"
              title="Nessuna azione in attesa"
              description="Silvio è in pari · le approvazioni nuove appariranno qui in tempo reale"
            />
          ) : sortedFiltered.length === 0 ? (
            <EmptyState
              icon={AlertTriangle}
              size="sm"
              title="Nessuna approvazione con questo filtro"
              action={{ label: "Mostra tutte", onClick: () => setRiskFilter("all"), variant: "ghost" }}
            />
          ) : (
            <ElencoTabella
              nome="Azioni da approvare"
              righe={sortedFiltered}
              chiave={(a) => a.id}
              colonne={[
                { titolo: "Cosa farebbe Silvio", cella: (a) => <TestoLungo testo={a.preview_md.replaceAll("**", "")} className="max-md:line-clamp-3 max-md:whitespace-normal xl:max-w-xl" /> },
                { titolo: "Azione", cella: (a) => a.action_type ?? "—" },
                { titolo: "Rischio", cella: (a) => <Rischio approval={a} /> },
                { titolo: "Proposta il", cella: (a) => format(new Date(a.created_at), "dd MMM HH:mm", { locale: it }) },
                { titolo: "Scadenza", cella: (a) => <Scadenza approval={a} adesso={dataUpdatedAt} />, telefono: "destra" },
              ]}
              dettaglio={(a) => <div className="space-y-2"><TestoAzione approval={a} /><Contesto approval={a} /></div>}
              comandi={(a) => (
                <>
                  <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => openConfirm(a, STATUS_LITERALS.approved)}>Approva</Button>
                  <Button size="sm" variant="ghost" className="h-7 px-2.5 text-xs text-red-700" onClick={() => openConfirm(a, STATUS_LITERALS.rejected)}>Rifiuta</Button>
                </>
              )}
            />
          )}
        </CardContent>
      </Card>

      {/* ─── Confirm dialog (no più window.confirm nativo) ───────────────── */}
      {confirmTarget && !confirmTarget.needsPasswordAuth && (
        <ConfirmApprovalDialog
          open={!!confirmTarget}
          target={confirmTarget}
          rejectNote={rejectNote}
          onRejectNoteChange={setRejectNote}
          onCancel={() => setConfirmTarget(null)}
          onConfirm={() => executeResolve(rejectNote.trim() || undefined)}
          busy={resolveMutation.isPending}
        />
      )}

      {/* ─── Re-auth password per critical/red approvals ─────────────────── */}
      {confirmTarget?.needsPasswordAuth && (
        <ConfirmWithPasswordDialog
          open={!!confirmTarget}
          onOpenChange={(o) => !o && setConfirmTarget(null)}
          title={`Approvare azione ${normalizeRisk(confirmTarget.approval.risk_level)?.toUpperCase()} risk?`}
          description={
            <>
              Stai approvando un&apos;azione classificata come <strong>{RISK_LABEL[normalizeRisk(confirmTarget.approval.risk_level) ?? "critical"]}</strong> risk.
              {confirmTarget.approval.action_type ? (
                <> Tipo: <code className="rounded bg-muted px-1 text-[11px]">{confirmTarget.approval.action_type}</code>.</>
              ) : null}{" "}
              Una volta approvata sarà eseguita immediatamente da Silvio.
              <TestoAzione className="mt-2 block" approval={confirmTarget.approval} />
            </>
          }
          destructiveLabel="Approva con re-auth"
          onConfirmed={() => executeResolve()}
        />
      )}
    </>
  );
}

// ─── Celle dell'elenco ──────────────────────────────────────────────────────

function Rischio({ approval }: { approval: PendingApproval }) {
  const risk = normalizeRisk(approval.risk_level);
  return risk ? <Stato tono={RISK_TONO[risk]}>{RISK_LABEL[risk]}</Stato> : <Stato tono="spento">Non indicato</Stato>;
}

/** Il testo intero: va letto prima di decidere, quindi compare anche nella conferma. */
function TestoAzione({ approval, className = "" }: { approval: PendingApproval; className?: string }) {
  return <span className={`block max-h-64 max-w-3xl overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-muted/40 p-3 text-xs leading-relaxed text-foreground ${className}`}>{approval.preview_md}</span>;
}

/** Se il server l'ha allegato. */
function Contesto({ approval }: { approval: PendingApproval }) {
  const chiavi = Object.keys(approval.context ?? {}).length;
  if (!chiavi) return null;
  return (
    <details className="max-w-3xl rounded-lg border text-xs">
      <summary className="cursor-pointer px-3 py-1.5 font-medium">Mostra contesto tecnico ({chiavi} {chiavi === 1 ? "voce" : "voci"})</summary>
      <pre className="overflow-x-auto px-3 py-2 font-mono text-[11px] text-muted-foreground">{JSON.stringify(approval.context, null, 2)}</pre>
    </details>
  );
}

/** `adesso` è l'ora dell'ultima lettura: l'elenco si rilegge ogni 30 secondi. */
function Scadenza({ approval, adesso }: { approval: PendingApproval; adesso: number }) {
  const msToExpire = new Date(approval.expires_at).getTime() - adesso;
  const isExpired = msToExpire <= 0;
  const isUrgent = !isExpired && msToExpire < 15 * 60_000;
  return (
    <Stato tono={isExpired ? "critico" : isUrgent ? "attenzione" : "spento"}>
      {isExpired
        ? "Scaduta"
        : msToExpire < 60_000
          ? "Tra meno di un minuto"
          : `Tra ${formatDistanceStrict(new Date(approval.expires_at), adesso, { locale: it })}`}
    </Stato>
  );
}

// ─── Dialog conferma (sostituto di window.confirm) ──────────────────────────

function ConfirmApprovalDialog({
  open,
  target,
  rejectNote,
  onRejectNoteChange,
  onCancel,
  onConfirm,
  busy,
}: {
  open: boolean;
  target: { approval: PendingApproval; status: ResolveStatus };
  rejectNote: string;
  onRejectNoteChange: (v: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
  busy: boolean;
}) {
  const isApprove = target.status === STATUS_LITERALS.approved;

  if (isApprove) {
    return (
      <AlertDialog open={open} onOpenChange={(o) => !o && onCancel()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Approvare questa azione?</AlertDialogTitle>
            <AlertDialogDescription>
              Silvio metterà l&apos;azione{" "}
              {target.approval.action_type ? (
                <code className="rounded bg-muted px-1 text-[11px]">{target.approval.action_type}</code>
              ) : (
                "selezionata"
              )}{" "}
              in esecuzione immediata.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <TestoAzione approval={target.approval} />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Annulla</AlertDialogCancel>
            <AlertDialogAction
              onClick={onConfirm}
              disabled={busy}
            >
              {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Approva ed esegui
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  // Reject: dialog con textarea per motivazione (alimenta self-learning loop)
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <XCircle className="h-5 w-5 text-red-600" />
            Rifiutare questa azione?
          </DialogTitle>
          <DialogDescription>
            L&apos;azione non verrà eseguita. Il feedback testuale viene salvato e
            alimenta il self-learning loop di Silvio (lo migliora nel tempo).
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="reject-note" className="text-sm">
            Motivazione (consigliata)
          </Label>
          <Textarea
            id="reject-note"
            placeholder="Es: il claim non è verificabile, il contesto è incompleto, troppo aggressivo per il tono brand…"
            value={rejectNote}
            onChange={(e) => onRejectNoteChange(e.target.value)}
            rows={3}
            disabled={busy}
            autoFocus
          />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            Annulla
          </Button>
          <Button
            variant="destructive"
            onClick={onConfirm}
            disabled={busy}
            className="gap-2"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Rifiuta
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
