import { jsonPayload } from "@/lib/jsonPayload";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { formatCurrency, formatDateShort, formatDateTime } from "@/lib/formatters";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  bankVerificationLabel,
  contractApprovalLabel,
  getBankVerificationStatus,
  getContractApprovalStatus,
  getReferralPayoutDetails,
  type BankVerificationStatus,
  type ContractApprovalStatus,
} from "@/lib/referralCompliance";
import type {
  ReferralClick,
  ReferralCompany,
  ReferralEvent,
  ReferralFraudLog,
  ReferralLedgerEntry,
  ReferralPayout,
  Referrer,
} from "@/pages/admin/ReferralDashboard";

interface Props {
  referrer: Referrer | null;
  onOpenChange: () => void;
  referralCompanies: ReferralCompany[];
  payouts: ReferralPayout[];
  clicks: ReferralClick[];
  events: ReferralEvent[];
  ledger: ReferralLedgerEntry[];
  fraudLogs: ReferralFraudLog[];
}

const methodLabels: Record<string, string> = {
  bank_transfer: "Bonifico",
  paypal: "PayPal",
  other: "Altro",
};

function toValidTime(value: string | null | undefined) {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function Dati({ voci }: { voci: [string, string | null | undefined][] }) {
  return (
    <dl className="space-y-1.5 text-xs">
      {voci.map(([nome, valore]) => (
        <div key={nome} className="flex justify-between gap-3"><dt className="shrink-0 text-muted-foreground">{nome}</dt><dd className="min-w-0 break-words text-right">{valore || "—"}</dd></div>
      ))}
    </dl>
  );
}

export function ReferrerDetailDialog({
  referrer,
  onOpenChange,
  referralCompanies,
  payouts,
  clicks,
  events,
  ledger,
  fraudLogs,
}: Props) {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const complianceMutation = useMutation({
    mutationFn: async ({
      target,
      status,
      reason,
    }: {
      target: "bank" | "contract";
      status: BankVerificationStatus | ContractApprovalStatus;
      reason?: string;
    }) => {
      if (!referrer) throw new Error("Partner non disponibile");
      const details = getReferralPayoutDetails(referrer.payout_details);
      const now = new Date().toISOString();
      const payoutDetails = target === "bank"
        ? {
          ...details,
          bank_verification: {
            ...(details.bank_verification || {}),
            status,
            verified_at: status === "verified" ? now : details.bank_verification?.verified_at || null,
            rejected_at: status === "rejected" ? now : details.bank_verification?.rejected_at || null,
            reviewed_by: user?.id || null,
            rejection_reason: status === "rejected" ? reason || "Verifica conto respinta" : null,
          },
        }
        : {
          ...details,
          contract: {
            ...(details.contract || {}),
            status,
            approved_at: status === "approved" ? now : details.contract?.approved_at || null,
            rejected_at: status === "rejected" ? now : details.contract?.rejected_at || null,
            reviewed_by: user?.id || null,
            rejection_reason: status === "rejected" ? reason || "Contratto respinto" : null,
          },
        };

      const { error } = await supabase
        .from("referrers")
        .update({ payout_details: jsonPayload(payoutDetails) })
        .eq("id", referrer.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["referrers"] });
      queryClient.invalidateQueries({ queryKey: ["admin-pending-payouts"] });
      toast.success("Stato partner aggiornato");
    },
    onError: (err) => {
      toast.error("Errore", { description: err instanceof Error ? err.message : "Errore imprevisto" });
    },
  });

  if (!referrer) return null;

  const vuoto = (testo: string) => <p className="py-8 text-center text-sm text-muted-foreground">{testo}</p>;

  const payoutDetails = getReferralPayoutDetails(referrer.payout_details);
  const bankStatus = getBankVerificationStatus(payoutDetails);
  const contractStatus = getContractApprovalStatus(payoutDetails, referrer.has_accepted_terms);

  const timeline = [
    ...events.map((event) => ({
      id: `event-${event.id}`,
      date: event.created_at,
      title: `Evento: ${event.event_type}`,
      description: event.referral_code ? `Codice ${event.referral_code}` : "Evento referral",
    })),
    ...clicks.map((click) => ({
      id: `click-${click.id}`,
      date: click.created_at,
      title: click.converted ? "Click convertito" : "Click referral",
      description: [click.utm_source, click.utm_campaign, click.landing_page].filter(Boolean).join(" · ") || click.referral_code,
    })),
    ...referralCompanies.map((company) => ({
      id: `company-${company.id}`,
      date: company.referred_at,
      title: company.is_active ? "Azienda attiva attribuita" : "Azienda attribuita",
      description: company.company?.name || company.company_id,
    })),
    ...ledger.map((entry) => ({
      id: `ledger-${entry.id}`,
      date: entry.calculated_at,
      title: `Commissione ${entry.status || "calcolata"}`,
      description: `${entry.period_month}/${entry.period_year} · ${formatCurrency(Number(entry.commission_amount || 0))}`,
    })),
    ...payouts.map((payout) => ({
      id: `payout-${payout.id}`,
      date: payout.paid_at || payout.created_at,
      title: `Payout ${payout.status || "registrato"}`,
      description: formatCurrency(Number(payout.amount || 0)),
    })),
    ...fraudLogs.map((log) => ({
      id: `fraud-${log.id}`,
      date: log.detected_at,
      title: `Anomalia: ${log.fraud_type}`,
      description: "Verifica richiesta prima del payout",
      critico: true,
    })),
  ]
    .sort((a, b) => toValidTime(b.date) - toValidTime(a.date))
    .slice(0, 40);

  return (
    <Dialog open={!!referrer} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[82vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{referrer.name}</DialogTitle>
          <DialogDescription>
            Codice: <code className="bg-muted px-2 py-0.5 rounded text-xs">{referrer.referral_code}</code>
            {" · "}{referrer.email}
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="companies" className="mt-2">
          <TabsList className="grid h-auto w-full grid-cols-2 gap-1 md:grid-cols-5">
            <TabsTrigger value="companies">Aziende portate ({referralCompanies.length})</TabsTrigger>
            <TabsTrigger value="payouts">Pagamenti ({payouts.length})</TabsTrigger>
            <TabsTrigger value="compliance">Conto e contratto</TabsTrigger>
            <TabsTrigger value="timeline">Cronologia ({timeline.length})</TabsTrigger>
            <TabsTrigger value="ledger">Commissioni ({ledger.length})</TabsTrigger>
          </TabsList>

          <TabsContent value="companies">
            {referralCompanies.length === 0 ? vuoto("Nessuna azienda portata") : (
              <Card className="overflow-hidden"><ElencoTabella nome="Aziende portate" righe={referralCompanies} chiave={(rc) => rc.id} colonne={[
                { titolo: "Azienda", cella: (rc) => rc.company?.name || "—" },
                { titolo: "Data", cella: (rc) => formatDateShort(rc.referred_at) },
                { titolo: "Stato", telefono: "destra", cella: (rc) => <Stato tono={rc.is_active ? "buono" : "spento"}>{rc.is_active ? "Attiva" : "Inattiva"}</Stato> },
                { titolo: "MRR", numero: true, cella: (rc) => (rc.plan ? formatCurrency(rc.plan.price_monthly) : "—") },
              ]} /></Card>
            )}
          </TabsContent>

          <TabsContent value="payouts">
            {payouts.length === 0 ? vuoto("Nessun pagamento registrato") : (
              <Card className="overflow-hidden"><ElencoTabella nome="Storico pagamenti" righe={payouts} chiave={(p) => p.id} colonne={[
                { titolo: "Periodo", cella: (p) => `${formatDateShort(p.period_start)} — ${formatDateShort(p.period_end)}` },
                { titolo: "Importo", numero: true, telefono: "destra", cella: (p) => formatCurrency(p.amount) },
                { titolo: "Metodo", cella: (p) => methodLabels[p.payment_method || ""] || p.payment_method || "—" },
                { titolo: "Data", cella: (p) => formatDateShort(p.paid_at || p.created_at) },
              ]} /></Card>
            )}
          </TabsContent>

          <TabsContent value="compliance">
            <div className="grid gap-3 md:grid-cols-2">
              <Riquadro titolo="Verifica conto corrente" nota="IBAN, intestatario e dati fiscali per i pagamenti."
                azioni={<Stato tono={bankStatus === "verified" ? "buono" : bankStatus === "rejected" ? "critico" : "attenzione"}>{bankVerificationLabel(bankStatus)}</Stato>}>
                <Dati voci={[
                  ["IBAN", payoutDetails.iban],
                  ["Intestatario", payoutDetails.account_holder],
                  ["Banca", payoutDetails.bank],
                  ["Codice fiscale", payoutDetails.fiscal_code],
                ]} />
                {payoutDetails.bank_verification?.rejection_reason && (
                  <p className="rounded-md bg-destructive/10 p-2 text-xs text-destructive">{payoutDetails.bank_verification.rejection_reason}</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm" variant="outline" className={BOTTONE_SECONDARIO}
                    onClick={() => complianceMutation.mutate({ target: "bank", status: "verified" })}
                    disabled={complianceMutation.isPending || !payoutDetails.iban || !payoutDetails.account_holder}
                  >
                    Approva conto
                  </Button>
                  <Button
                    size="sm" variant="ghost" className={cn(BOTTONE_SECONDARIO, "text-destructive")}
                    onClick={() => {
                      const reason = window.prompt("Motivo respingimento conto:");
                      if (reason?.trim()) complianceMutation.mutate({ target: "bank", status: "rejected", reason });
                    }}
                    disabled={complianceMutation.isPending}
                  >
                    Respingi
                  </Button>
                </div>
              </Riquadro>

              <Riquadro titolo="Contratto partner" nota="Firma digitale e approvazione legale."
                azioni={<Stato tono={contractStatus === "approved" ? "buono" : contractStatus === "rejected" ? "critico" : "attenzione"}>{contractApprovalLabel(contractStatus)}</Stato>}>
                <Dati voci={[
                  ["Firmatario", payoutDetails.contract?.signed_name],
                  ["Versione", payoutDetails.contract?.version],
                  ["Firmato il", formatDateTime(payoutDetails.contract?.signed_at || "")],
                  ["IP firma", payoutDetails.contract?.ip_address],
                ]} />
                {payoutDetails.contract?.rejection_reason && (
                  <p className="rounded-md bg-destructive/10 p-2 text-xs text-destructive">{payoutDetails.contract.rejection_reason}</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm" variant="outline" className={BOTTONE_SECONDARIO}
                    onClick={() => complianceMutation.mutate({ target: "contract", status: "approved" })}
                    disabled={complianceMutation.isPending || contractStatus === "missing"}
                  >
                    Approva contratto
                  </Button>
                  <Button
                    size="sm" variant="ghost" className={cn(BOTTONE_SECONDARIO, "text-destructive")}
                    onClick={() => {
                      const reason = window.prompt("Motivo respingimento contratto:");
                      if (reason?.trim()) complianceMutation.mutate({ target: "contract", status: "rejected", reason });
                    }}
                    disabled={complianceMutation.isPending || contractStatus === "missing"}
                  >
                    Respingi
                  </Button>
                </div>
              </Riquadro>
            </div>
          </TabsContent>

          <TabsContent value="timeline">
            {timeline.length === 0 ? vuoto("Nessun evento disponibile") : (
              <Card className="overflow-hidden"><ElencoTabella nome="Cronologia" righe={timeline} chiave={(v) => v.id} colonne={[
                { titolo: "Evento", cella: (v) => <span className={cn("critico" in v && "text-destructive")}>{v.title}</span> },
                { titolo: "Dettaglio", telefono: "intera", classe: "max-w-xs truncate", suggerimento: (v) => v.description, cella: (v) => <span className="text-muted-foreground">{v.description}</span> },
                { titolo: "Quando", cella: (v) => formatDateTime(v.date || "") },
              ]} /></Card>
            )}
          </TabsContent>

          <TabsContent value="ledger">
            {ledger.length === 0 ? vuoto("Nessuna commissione registrata") : (
              <Card className="overflow-hidden"><ElencoTabella nome="Commissioni" righe={ledger} chiave={(v) => v.id} colonne={[
                { titolo: "Periodo", cella: (v) => `${v.period_month}/${v.period_year}` },
                { titolo: "Piano", cella: (v) => v.subscription_plan_name || "—" },
                { titolo: "Tipo", cella: (v) => v.commission_type || "—" },
                { titolo: "Stato", telefono: "destra", cella: (v) => <Stato tono={v.status === "paid" ? "buono" : "neutro"}>{v.status || "calcolata"}</Stato> },
                { titolo: "Importo", numero: true, cella: (v) => formatCurrency(Number(v.commission_amount || 0)) },
              ]} /></Card>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
