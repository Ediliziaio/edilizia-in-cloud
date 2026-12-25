import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Calculator, CheckCircle2, RotateCcw, Save, SlidersHorizontal } from "lucide-react";
import { Avviso, Riquadro, Valori } from "@/components/admin/ai-shared/Pezzi";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import {
  DEFAULT_REFERRAL_COMMISSION_POLICY,
  REFERRAL_COMMISSION_POLICY_KEY,
  normalizeReferralCommissionPolicy,
  parseReferralCommissionPolicy,
  simulateReferralCommission,
  type ReferralCommissionPolicy,
} from "@/lib/referralRules";
import { toast } from "sonner";
import type { ReferralFraudLog, ReferralLedgerEntry, ReferralPayout, Referrer } from "@/pages/admin/ReferralDashboard";

interface Props {
  referrers: Referrer[];
  ledger: ReferralLedgerEntry[];
  payouts: ReferralPayout[];
  fraudLogs: ReferralFraudLog[];
}

type NumericPolicyKey = {
  [K in keyof ReferralCommissionPolicy]: ReferralCommissionPolicy[K] extends number ? K : never;
}[keyof ReferralCommissionPolicy];

type BooleanPolicyKey = {
  [K in keyof ReferralCommissionPolicy]: ReferralCommissionPolicy[K] extends boolean ? K : never;
}[keyof ReferralCommissionPolicy];

function toNumber(value: string, fallback = 0) {
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function policyToJson(policy: ReferralCommissionPolicy) {
  return JSON.stringify(normalizeReferralCommissionPolicy(policy), null, 2);
}

function Campo({ etichetta, children }: { etichetta: string; children: ReactNode }) {
  return <div className="flex h-full flex-col justify-between gap-1"><Label className="text-xs font-normal text-muted-foreground">{etichetta}</Label>{children}</div>;
}

function Scelta({ etichetta, valore, onCambia, opzioni, segnaposto }: { etichetta: string; valore: string; onCambia: (v: string) => void; opzioni: [string, string][]; segnaposto?: string }) {
  return (
    <Select value={valore} onValueChange={onCambia}>
      <SelectTrigger className="h-9" aria-label={etichetta}><SelectValue placeholder={segnaposto} /></SelectTrigger>
      <SelectContent>{opzioni.map(([id, nome]) => <SelectItem key={id} value={id}>{nome}</SelectItem>)}</SelectContent>
    </Select>
  );
}

export function ReferralRulesPanel({ referrers, ledger, payouts, fraudLogs }: Props) {
  const queryClient = useQueryClient();
  // Quello che si sta scrivendo; finché non si tocca niente valgono le regole salvate.
  const [bozza, setBozza] = useState<ReferralCommissionPolicy | null>(null);
  const [referrerId, setReferrerId] = useState(referrers[0]?.id || "");
  const [mrr, setMrr] = useState("249");
  const [monthsActive, setMonthsActive] = useState("2");
  const [qualityScore, setQualityScore] = useState("85");
  const [errorRate, setErrorRate] = useState("0");
  const [volume, setVolume] = useState("1");
  const [hasFraud, setHasFraud] = useState("no");

  const { data: savedPolicy, isError: policyError, isLoading: policyLoading } = useQuery({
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

  const policy = bozza ?? savedPolicy ?? DEFAULT_REFERRAL_COMMISSION_POLICY;

  const savePolicyMutation = useMutation({
    mutationFn: async (nextPolicy: ReferralCommissionPolicy) => {
      const { error } = await supabase.from("platform_settings").upsert(
        {
          key: REFERRAL_COMMISSION_POLICY_KEY,
          value: policyToJson(nextPolicy),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "key" },
      );
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["platform_settings", REFERRAL_COMMISSION_POLICY_KEY] });
      toast.success("Regole referral salvate");
    },
    onError: (error: unknown) => {
      toast.error("Salvataggio non riuscito", {
        description: error instanceof Error ? error.message : "Controlla i permessi SuperAdmin.",
      });
    },
  });

  const selectedReferrer = referrers.find((referrer) => referrer.id === referrerId) || referrers[0];

  const simulation = useMemo(() => {
    const monthlyRevenue = Math.max(0, toNumber(mrr));
    const base = selectedReferrer?.commission_type === "percentage"
      ? monthlyRevenue * (Number(selectedReferrer.commission_value || 0) / 100)
      : Number(selectedReferrer?.commission_value || 0);

    return simulateReferralCommission({
      baseAmount: base,
      qualityScore: toNumber(qualityScore, 100),
      errorRate: toNumber(errorRate),
      volumeDeals: toNumber(volume, 1),
      monthsActive: toNumber(monthsActive, 0),
      hasFraud: hasFraud === "yes",
      policy,
    });
  }, [errorRate, hasFraud, monthsActive, mrr, policy, qualityScore, selectedReferrer, volume]);

  const updateNumericPolicy = (key: NumericPolicyKey, value: string) => {
    setBozza((current) => normalizeReferralCommissionPolicy({
      ...(current ?? policy),
      [key]: toNumber(value, (current ?? policy)[key]),
    }));
  };

  const updateBooleanPolicy = (key: BooleanPolicyKey, value: string) => {
    setBozza((current) => ({ ...(current ?? policy), [key]: value === "yes" }));
  };

  const pendingLedger = ledger.filter((row) => row.status === "pending");
  const openPayouts = payouts.filter((payout) => payout.status === "pending" || payout.status === "approved" || payout.status === "processing");
  const policyIsDefault = policyToJson(policy) === policyToJson(DEFAULT_REFERRAL_COMMISSION_POLICY);

  const euro = (importi: (number | null)[]) => formatCurrency(importi.reduce<number>((sum, x) => sum + Number(x || 0), 0));

  const numerico = (key: NumericPolicyKey, etichetta: string, inputMode: "numeric" | "decimal" = "decimal") => (
    <Campo etichetta={etichetta}><Input className="h-9" aria-label={etichetta} value={policy[key]} onChange={(event) => updateNumericPolicy(key, event.target.value)} inputMode={inputMode} /></Campo>
  );
  const siNo = (key: BooleanPolicyKey, etichetta: string, si: string, no: string) => (
    <Campo etichetta={etichetta}><Scelta etichetta={etichetta} valore={policy[key] ? "yes" : "no"} onCambia={(value) => updateBooleanPolicy(key, value)} opzioni={[["yes", si], ["no", no]]} /></Campo>
  );
  const prova = (etichetta: string, valore: string, onCambia: (v: string) => void, inputMode: "numeric" | "decimal") => (
    <Campo etichetta={etichetta}><Input className="h-9" aria-label={etichetta} value={valore} onChange={(event) => onCambia(event.target.value)} inputMode={inputMode} /></Campo>
  );

  return (
    <div className="space-y-3">
      {policyError && <Avviso>Regole salvate non caricate: qui sotto ci sono i valori standard finché non salvi.</Avviso>}

      <NumeriPagina titolo="Regole" numeri={[
        { nome: "Attribuzione", valore: `${policy.attributionWindowDays} giorni`, spiega: "Tempo massimo tra click e conversione" },
        { nome: "Clawback", valore: `${policy.clawbackDays} giorni`, spiega: "Blocca il pagamento se il cliente è troppo recente" },
        { nome: "Soglia", valore: formatCurrency(policy.minPayoutAmount), spiega: "Importo minimo per pagare il partner" },
        { nome: "Frodi", valore: policy.autoBlockFraud ? "Blocco auto" : "Solo avviso", spiega: "Con il blocco automatico un'anomalia ferma anche il simulatore" },
        { nome: "In sospeso", valore: `${pendingLedger.length} · ${euro(pendingLedger.map((row) => row.commission_amount))}`, spiega: "Commissioni calcolate e non ancora pagate" },
        { nome: "Pagamenti aperti", valore: `${openPayouts.length} · ${euro(openPayouts.map((row) => row.amount))}`, spiega: "In attesa, approvati o da riconciliare" },
        { nome: "Anomalie", valore: fraudLogs.length, tono: fraudLogs.length > 0 ? "critico" : undefined, spiega: "Frodi registrate" },
      ]} />

      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1.15fr)_minmax(360px,0.85fr)]">
        <Riquadro titolo="Regole commissioni" icona={SlidersHorizontal} azioni={<>
          <Button type="button" variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => setBozza(DEFAULT_REFERRAL_COMMISSION_POLICY)} disabled={policyIsDefault || savePolicyMutation.isPending}>
            <RotateCcw aria-hidden="true" /> Valori standard
          </Button>
          <Button type="button" variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => savePolicyMutation.mutate(policy)} disabled={savePolicyMutation.isPending || policyLoading}>
            <Save aria-hidden="true" /> Salva regole
          </Button>
        </>}>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {numerico("attributionWindowDays", "Finestra attribuzione (giorni)", "numeric")}
            {numerico("clawbackDays", "Clawback (giorni)", "numeric")}
            {numerico("minPayoutAmount", "Soglia pagamento (€)")}
            {numerico("qualityThreshold", "Soglia qualità lead")}
            {numerico("qualityPenaltyPct", "Penalità qualità (%)")}
            {numerico("errorThresholdPct", "Soglia errori (%)")}
            {numerico("errorPenaltyPct", "Penalità errori (%)")}
            {numerico("volumeBonusMinDeals", "Bonus da vendite", "numeric")}
            {numerico("volumeBonusPct", "Bonus volume (%)")}
            {siNo("autoBlockFraud", "Frodi e anomalie", "Blocca", "Solo avviso")}
            {siNo("requireAcceptedTerms", "Termini partner", "Obbligatori", "Non obbligatori")}
            {siNo("requirePayoutDetails", "Dati pagamento", "Obbligatori", "Non obbligatori")}
          </div>
        </Riquadro>

        <Riquadro titolo="Simulatore" icona={Calculator}>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <div className="col-span-full">
              <Campo etichetta="Partner"><Scelta etichetta="Partner" valore={selectedReferrer?.id || ""} onCambia={setReferrerId} opzioni={referrers.map((referrer) => [referrer.id, referrer.name])} segnaposto="Seleziona partner" /></Campo>
            </div>
            {prova("MRR cliente", mrr, setMrr, "decimal")}
            {prova("Mesi attivo", monthsActive, setMonthsActive, "numeric")}
            {prova("Qualità lead", qualityScore, setQualityScore, "numeric")}
            {prova("Errori dati (%)", errorRate, setErrorRate, "decimal")}
            {prova("Vendite mese", volume, setVolume, "numeric")}
            <Campo etichetta="Anomalia"><Scelta etichetta="Anomalia" valore={hasFraud} onCambia={setHasFraud} opzioni={[["no", "No"], ["yes", "Sì"]]} /></Campo>
          </div>
          <Valori className="border-t pt-3" voci={[
            { nome: "Commissione base", valore: formatCurrency(simulation.baseAmount) },
            { nome: "Commissione finale", valore: formatCurrency(simulation.finalAmount), tono: simulation.blocked ? "critico" : "neutro" },
          ]} />
          {simulation.adjustments.length > 0
            ? <Avviso critico={simulation.blocked}>{simulation.adjustments.join(" · ")}</Avviso>
            : <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><CheckCircle2 aria-hidden="true" className="size-4" />Nessuna rettifica applicata dalle regole.</p>}
        </Riquadro>
      </div>
    </div>
  );
}
