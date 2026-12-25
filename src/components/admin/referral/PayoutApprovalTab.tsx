import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ElencoTabella, TestoLungo, type ColonnaElenco } from "@/components/admin/ai-shared/ElencoTabella";
import { Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { AlertTriangle, Check, Clock, Download, History, Landmark, Loader2 } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { exportToCSV } from "@/lib/csvExport";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { toast } from "sonner";
import { transitionReferralPayout } from "@/lib/referralPayouts";
import {
  DEFAULT_REFERRAL_COMMISSION_POLICY,
  REFERRAL_COMMISSION_POLICY_KEY,
  evaluateReferralPayoutEligibility,
  parseReferralCommissionPolicy,
} from "@/lib/referralRules";
import {
  bankVerificationLabel,
  contractApprovalLabel,
  getPartnerPayoutCompliance,
} from "@/lib/referralCompliance";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Riga = any;

const METODI: Record<string, string> = { bank_transfer: "Bonifico", paypal: "PayPal", other: "Altro" };

export function PayoutApprovalTab() {
  const queryClient = useQueryClient();
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [bankRejected, setBankRejected] = useState(false);
  const [confirmPayout, setConfirmPayout] = useState<{ id: string; amount: number } | null>(null);
  const [bankReference, setBankReference] = useState("");
  const [approveConfirmId, setApproveConfirmId] = useState<string | null>(null);
  const [approveConfirmData, setApproveConfirmData] = useState<{ referrerName: string; amount: number } | null>(null);

  const { data: pendingPayouts = [], isLoading, isError } = useQuery({
    queryKey: ["admin-pending-payouts"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("referral_payouts")
        .select("*")
        .in("status", ["pending", "approved", "processing"])
        .order("created_at", { ascending: false });
      if (error) throw error;
      const rows = data ?? [];
      // Enrich with referrer info
      if (rows.length === 0) return [];
      const referrerIds = [...new Set(rows.map((p: any) => p.referrer_id).filter(Boolean))];
      const { data: referrers, error: referrersError } = referrerIds.length > 0
        ? await supabase
          .from("referrers")
          .select("id, name, email, payout_method, payout_details, has_accepted_terms")
          .in("id", referrerIds)
        : { data: [] as any[], error: null };
      if (referrersError) throw referrersError;
      return rows.map((p: any) => ({
        ...p,
        referrer: referrers?.find((r: any) => r.id === p.referrer_id),
      }));
    },
  });

  const { data: paidPayouts = [] } = useQuery({
    queryKey: ["admin-paid-payouts"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("referral_payouts")
        .select("*")
        .in("status", ["paid", "rejected"])
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      const rows = data ?? [];
      if (rows.length === 0) return [];
      const referrerIds = [...new Set(rows.map((p: any) => p.referrer_id).filter(Boolean))];
      const { data: referrers, error: referrersError } = referrerIds.length > 0
        ? await supabase
          .from("referrers")
          .select("id, name, email")
          .in("id", referrerIds)
        : { data: [] as any[], error: null };
      if (referrersError) throw referrersError;
      return rows.map((p: any) => ({
        ...p,
        referrer: referrers?.find((r: any) => r.id === p.referrer_id),
      }));
    },
  });

  const { data: payoutPolicy = DEFAULT_REFERRAL_COMMISSION_POLICY } = useQuery({
    queryKey: ["platform_settings", REFERRAL_COMMISSION_POLICY_KEY],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("platform_settings")
        .select("value")
        .eq("key", REFERRAL_COMMISSION_POLICY_KEY)
        .maybeSingle();
      if (error) throw error;
      return parseReferralCommissionPolicy(data?.value);
    },
    staleTime: 60000,
  });

  const { data: recentFraudLogs = [] } = useQuery({
    queryKey: ["referral_fraud_log", "payout-eligibility"],
    queryFn: async () => {
      const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
      const { data, error } = await supabase
        .from("referral_fraud_log")
        .select("id, referrer_id, fraud_type, detected_at")
        .gte("detected_at", since)
        .order("detected_at", { ascending: false, nullsFirst: false })
        .limit(200);
      if (error) throw error;
      return data ?? [];
    },
    staleTime: 60000,
  });

  const refreshPayouts = () => {
    for (const key of ["admin-pending-payouts", "admin-paid-payouts", "pending-payout-count",
      "referral-payout-balance", "referral_payouts", "referrers"]) {
      queryClient.invalidateQueries({ queryKey: [key] });
    }
  };

  const approveMutation = useMutation({
    mutationFn: (id: string) => transitionReferralPayout(id, "approve"),
    onSuccess: () => { refreshPayouts(); toast.success("Richiesta approvata"); },
    onError: (error) => toast.error(error.message),
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      transitionReferralPayout(id, bankRejected ? "bank_rejected" : "reject", reason),
    onSuccess: () => {
      refreshPayouts();
      setRejectId(null);
      setRejectReason("");
      setBankRejected(false);
      toast.success("Richiesta chiusa. Importo restituito al saldo disponibile.");
    },
    onError: (error) => toast.error(error.message),
  });

  const prepareMutation = useMutation({
    mutationFn: ({ id }: { id: string; download: boolean }) => transitionReferralPayout(id, "prepare"),
    onSuccess: (instruction, { download }) => {
      refreshPayouts();
      if (!download) {
        toast.success("Pagamento pronto per la riconciliazione");
        return;
      }
      exportToCSV([{
        beneficiary: instruction.beneficiary ?? "",
        iban: instruction.iban ?? "",
        amount: Number(instruction.amount).toFixed(2),
        reference: instruction.reference,
      }], [
        { key: "beneficiary", label: "Beneficiario" },
        { key: "iban", label: "IBAN" },
        { key: "amount", label: "Importo EUR" },
        { key: "reference", label: "Causale" },
      ], `distinta-${instruction.reference}.csv`);
    },
    onError: (error) => toast.error(error.message),
  });

  const markPaid = useMutation({
    mutationFn: ({ id, reference }: { id: string; reference: string }) =>
      transitionReferralPayout(id, "confirm", reference),
    onSuccess: () => {
      refreshPayouts();
      setConfirmPayout(null);
      setBankReference("");
      toast.success("Pagamento riconciliato");
    },
    onError: (error) => toast.error(error.message),
  });

  const exportCSV = () => {
    const allPayouts = [...pendingPayouts, ...paidPayouts];
    exportToCSV(
      allPayouts.map((p: any) => ({
        partner: p.referrer?.name || "-",
        email: p.referrer?.email || "-",
        amount: String(p.amount ?? 0),
        method: p.payment_method || "-",
        status: p.status || "-",
        date: p.created_at || "-",
        reference: p.transaction_reference || "",
      })),
      [
        { key: "partner", label: "Partner" },
        { key: "email", label: "Email" },
        { key: "amount", label: "Importo" },
        { key: "method", label: "Metodo" },
        { key: "status", label: "Stato" },
        { key: "date", label: "Data" },
        { key: "reference", label: "Riferimento" },
      ],
      "payout-export.csv",
    );
  };

  const pending = pendingPayouts.filter((p: Riga) => p.status === "pending");
  const approved = pendingPayouts.filter((p) => p.status === "approved" || p.status === "processing");

  const fraudCountByReferrer = useMemo(() => {
    const map = new Map<string, number>();
    recentFraudLogs.forEach((log: Riga) => {
      if (!log.referrer_id) return;
      map.set(log.referrer_id, (map.get(log.referrer_id) || 0) + 1);
    });
    return map;
  }, [recentFraudLogs]);

  const getEligibility = (payout: Riga) => evaluateReferralPayoutEligibility({
    amount: Number(payout.amount || 0),
    referrer: payout.referrer,
    fraudLogCount: fraudCountByReferrer.get(payout.referrer_id) || 0,
    policy: payoutPolicy,
  });

  const getCompliance = (payout: Riga) => getPartnerPayoutCompliance({
    payoutDetails: payout.referrer?.payout_details,
    hasAcceptedTerms: payout.referrer?.has_accepted_terms,
  });

  const blockedPendingCount = pending.filter((p: Riga) => !getEligibility(p).eligible || !getCompliance(p).ready).length;
  const blockedApprovedCount = approved.filter((p) => p.status === "approved" && (!getEligibility(p).eligible || !getCompliance(p).ready)).length;

  const handleApproveClick = (payout: Riga) => {
    const eligibility = getEligibility(payout);
    const compliance = getCompliance(payout);
    if (!eligibility.eligible || !compliance.ready) {
      toast.error("Payout bloccato dalla policy", {
        description: [...compliance.blockers, ...eligibility.blockers].join(" · "),
      });
      return;
    }

    setApproveConfirmId(payout.id);
    setApproveConfirmData({ referrerName: payout.referrer?.name ?? "—", amount: payout.amount });
  };

  const statoPagamento = (status: string) => {
    switch (status) {
      case "paid": return <Stato tono="buono">Pagato</Stato>;
      case "approved": return <Stato>Approvato</Stato>;
      case "processing": return <Stato tono="attenzione">Da riconciliare</Stato>;
      case "rejected": return <Stato tono="critico">Rifiutato</Stato>;
      default: return <Stato tono="spento">In attesa</Stato>;
    }
  };

  const metodo = (p: Riga) => METODI[p.payment_method] || p.payment_method || "—";
  const siPuoPagare = (p: Riga) => getEligibility(p).eligible && getCompliance(p).ready;

  // Se il partner si può pagare: conto e contratto non a posto sono sempre scritti tra i motivi.
  const colonneControllo: ColonnaElenco<Riga>[] = [
    { titolo: "Controllo",
      suggerimento: (p) => { const c = getCompliance(p); return `Conto: ${bankVerificationLabel(c.bankStatus)} · Contratto: ${contractApprovalLabel(c.contractStatus)}`; },
      cella: (p) => <Stato tono={siPuoPagare(p) ? "buono" : "critico"}>{siPuoPagare(p) ? "Eleggibile" : "Bloccato"}</Stato> },
    { titolo: "Motivi", telefono: "intera", cella: (p) => { const { blockers, warnings } = getEligibility(p); return <TestoLungo testo={[...getCompliance(p).blockers, ...blockers, ...warnings].join(" · ")} className="md:max-w-48" />; } },
  ];

  if (isLoading) {
    return <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  }

  if (isError) return <p role="alert" className="text-sm text-destructive">Impossibile caricare le richieste di pagamento.</p>;

  const somma = (righe: Riga[]) => formatCurrency(righe.reduce((tot, p) => tot + Number(p.amount || 0), 0));
  const bloccati = blockedPendingCount + blockedApprovedCount;

  return (
    <div className="space-y-3">
      {/* Le esportazioni non si offrono da telefono. */}
      <ComandiPagina azioni={
        <Button variant="outline" size="sm" onClick={exportCSV} className={cn(BOTTONE_SECONDARIO, "hidden sm:inline-flex")}><Download aria-hidden="true" /> Esporta CSV</Button>
      } />

      <NumeriPagina titolo="Pagamenti" numeri={[
        { nome: "Da approvare", valore: pending.length, tono: pending.length > 0 ? "attenzione" : undefined, dettaglio: somma(pending) },
        { nome: "Approvati o da riconciliare", valore: approved.length, dettaglio: somma(approved) },
        { nome: "Bloccati dalle regole", valore: bloccati, tono: bloccati > 0 ? "critico" : undefined, spiega: "Il motivo è scritto nella riga" },
      ]} />

      <Riquadro pieno titolo={`Richieste da approvare (${pending.length})`} icona={Clock}>
        {pending.length === 0 ? <StatoVuoto icona={Clock} titolo="Nessuna richiesta in attesa" /> : (
          <ElencoTabella<Riga> nome="Richieste da approvare" righe={pending} chiave={(p) => p.id} colonne={[
            { titolo: "Partner", cella: (p) => p.referrer?.name || "—" },
            { titolo: "Email", telefono: "intera", cella: (p) => <span className="text-muted-foreground">{p.referrer?.email}</span> },
            { titolo: "Importo", numero: true, telefono: "destra", cella: (p) => <span className="font-semibold">{formatCurrency(p.amount)}</span> },
            { titolo: "Richiesto il", cella: (p) => format(new Date(p.created_at), "dd MMM yyyy", { locale: it }) },
            { titolo: "Origine", cella: (p) => (p.requested_by_referrer ? "Partner" : p.auto_generated ? "Ciclo mensile" : "—") },
            { titolo: "Metodo", cella: metodo },
            ...colonneControllo,
          ]} comandi={(p) => (
            <>
              <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => handleApproveClick(p)} disabled={approveMutation.isPending || !siPuoPagare(p)}>
                <Check aria-hidden="true" /> Approva
              </Button>
              <Button size="sm" variant="ghost" className={cn(BOTTONE_SECONDARIO, "text-destructive")} onClick={() => { setBankRejected(false); setRejectId(p.id); }}>Rifiuta</Button>
            </>
          )} />
        )}
      </Riquadro>

      {approved.length > 0 && (
        <Riquadro pieno titolo={`Pagamenti approvati e da riconciliare (${approved.length})`} icona={Landmark}>
          <ElencoTabella<Riga> nome="Pagamenti approvati e da riconciliare" righe={approved} chiave={(p) => p.id} colonne={[
            { titolo: "Partner", cella: (p) => p.referrer?.name || "—" },
            { titolo: "Stato", cella: (p) => statoPagamento(p.status ?? "") },
            { titolo: "Importo", numero: true, telefono: "destra", cella: (p) => <span className="font-semibold">{formatCurrency(p.amount)}</span> },
            { titolo: "Metodo", cella: metodo },
            ...colonneControllo,
          ]} comandi={(p) => p.status === "approved" ? (
            <>
              <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} disabled={prepareMutation.isPending || !siPuoPagare(p)}
                onClick={() => prepareMutation.mutate({ id: p.id, download: false })}>
                {p.payment_method === "bank_transfer" ? "Prepara bonifico" : "Prepara pagamento"}
              </Button>
              <Button size="sm" variant="ghost" className={cn(BOTTONE_SECONDARIO, "text-destructive")} onClick={() => { setBankRejected(false); setRejectId(p.id); }}>Rifiuta</Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} disabled={prepareMutation.isPending}
                onClick={() => prepareMutation.mutate({ id: p.id, download: p.payment_method === "bank_transfer" })}>
                {p.payment_method === "bank_transfer" ? <><Download aria-hidden="true" /> Distinta CSV</> : "Dati pagamento"}
              </Button>
              <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => setConfirmPayout({ id: p.id, amount: p.amount })}>Riconcilia</Button>
              <Button size="sm" variant="ghost" className={cn(BOTTONE_SECONDARIO, "text-destructive")} onClick={() => { setBankRejected(true); setRejectId(p.id); }}>Pagamento respinto</Button>
            </>
          )} />
        </Riquadro>
      )}

      {paidPayouts.length > 0 && (
        <Riquadro pieno titolo="Storico" icona={History} nota="Gli ultimi 20 pagamenti chiusi">
          <ElencoTabella<Riga> nome="Storico pagamenti" righe={paidPayouts} chiave={(p) => p.id} colonne={[
            { titolo: "Partner", cella: (p) => p.referrer?.name || "—" },
            { titolo: "Stato", cella: (p) => statoPagamento(p.status) },
            { titolo: "Importo", numero: true, telefono: "destra", cella: (p) => formatCurrency(p.amount) },
            { titolo: "Data", cella: (p) => format(new Date(p.paid_at ?? p.created_at), "dd/MM/yyyy") },
            { titolo: "Riferimento", telefono: "intera", cella: (p) => <span className="text-muted-foreground">{p.transaction_reference || "—"}</span> },
          ]} />
        </Riquadro>
      )}

      <Dialog open={!!confirmPayout} onOpenChange={(open) => {
        if (!open) { setConfirmPayout(null); setBankReference(""); }
      }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Riconcilia pagamento</DialogTitle>
            <DialogDescription>
              Verifica l’addebito di {formatCurrency(confirmPayout?.amount ?? 0)} prima di registrare il riferimento.
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={(event) => {
            event.preventDefault();
            if (confirmPayout) markPaid.mutate({ id: confirmPayout.id, reference: bankReference });
          }}>
            <label className="block text-sm font-medium" htmlFor="payout-bank-reference">Riferimento transazione</label>
            <Input id="payout-bank-reference" value={bankReference} maxLength={120}
              onChange={(event) => setBankReference(event.target.value)} />
            <Button type="submit" disabled={markPaid.isPending || bankReference.trim().length < 3}>
              Conferma incrocio con la banca
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Reject dialog */}
      <Dialog open={!!rejectId} onOpenChange={(open) => { if (!open) { setRejectId(null); setRejectReason(""); setBankRejected(false); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{bankRejected ? "Registra pagamento respinto" : "Rifiuta richiesta"}</DialogTitle>
            <DialogDescription>{bankRejected ? "Verifica lo scarto con la banca e indica il motivo e il riferimento." : "Inserisci il motivo del rifiuto."}</DialogDescription>
          </DialogHeader>
          <Input aria-label="Motivo del rifiuto" maxLength={500} placeholder="Motivo…" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
          <Button
            variant="destructive"
            onClick={() => rejectId && rejectMutation.mutate({ id: rejectId, reason: rejectReason })}
            disabled={rejectMutation.isPending || rejectReason.trim().length < 3}
          >
            Conferma Rifiuto
          </Button>
        </DialogContent>
      </Dialog>

      {/* Approve confirmation dialog — double confirmation required (P3 governance) */}
      <AlertDialog
        open={!!approveConfirmId}
        onOpenChange={(open) => { if (!open) { setApproveConfirmId(null); setApproveConfirmData(null); } }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-orange-600" />
              Conferma Approvazione Payout
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2">
              <span className="block">Stai per approvare un payout a <strong>{approveConfirmData?.referrerName}</strong>.</span>
              <span className="block">
                Importo{" "}
                <strong className="text-foreground">
                  {approveConfirmData ? new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(approveConfirmData.amount) : "—"}
                </strong>
              </span>
              <span className="block">Verranno registrati data e utente che approva.</span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (approveConfirmId) {
                  approveMutation.mutate(approveConfirmId);
                  setApproveConfirmId(null);
                  setApproveConfirmData(null);
                }
              }}
            >
              <Check className="h-4 w-4 mr-1" />
              Sì, Approva Payout
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
