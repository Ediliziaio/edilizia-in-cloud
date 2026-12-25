import { useConfirm } from "@/components/ui/confirm-dialog";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CreditCard, Pause, Play, Loader2, CalendarPlus, ExternalLink, AlertTriangle, Gift } from "lucide-react";
import { format, differenceInDays } from "date-fns";
import { it } from "date-fns/locale";
import { formatCurrency } from "@/lib/formatters";
import { queryKeys } from "@/lib/queryKeys";
import type { Company, CompanyStatus } from "@/types/auth";
import { statusConfig } from "@/lib/companyUtils";
import { eventTypeLabels } from "@/lib/adminConstants";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { AvvisoScheda } from "./AvvisoScheda";
import { ElencoDati, Riquadro, TabellaScheda } from "./Riquadro";
import { PaymentMethodCard } from "./PaymentMethodCard";
import { getEffectivePaymentStatus, getEffectiveMRR, PAYMENT_STATUS_META } from "@/lib/paymentStatus";
import { useCompanyPlanPriceOverride } from "@/hooks/useCompanyPlanPriceOverride";
import { cn } from "@/lib/utils";

// Forma minima di un piano tariffario — solo i campi letti qui.
// Evita di importare la riga completa di `subscription_plans` che contiene
// decine di colonne irrilevanti per questo componente.
interface SubscriptionPlanSummary {
  id?: string;
  name: string;
  price_monthly: number;
}

interface CurrentSubscriptionSummary {
  current_period_start?: string | null;
  current_period_end?: string | null;
}

// `subscription_logs` con join (`subscription_plans:plan_id(name)`).
// `event_type` è uno dei codici riconosciuti da `eventTypeLabels`.
interface SubscriptionLogRow {
  id: string;
  event_type: string;
  notes: string | null;
  old_status: string | null;
  new_status: string | null;
  created_at: string;
  subscription_plans: { name: string } | null;
}

interface CompanySubscriptionTabProps {
  company: Company;
  currentPlan: SubscriptionPlanSummary | null | undefined;
  currentSubscription: CurrentSubscriptionSummary | null | undefined;
  subscriptionLogs: SubscriptionLogRow[] | undefined;
  onChangePlan: () => void;
  onSuspend: () => void;
  onReactivate: () => void;
  onExtendTrial: (days: number) => void;
  isUpdatingStatus: boolean;
  isExtendingTrial: boolean;
  onUpdatePaymentMethod: (data: {
    payment_method: string;
    bank_iban: string | null;
    bank_account_holder: string | null;
    bank_name: string | null;
    payment_notes: string | null;
  }) => Promise<void>;
  isSavingPaymentMethod: boolean;
  onGenerateCheckout?: () => void;
  isGeneratingCheckout?: boolean;
  checkoutUrl?: string | null;
}

export function CompanySubscriptionTab({
  company,
  currentPlan,
  currentSubscription,
  subscriptionLogs,
  onChangePlan,
  onSuspend,
  onReactivate,
  onExtendTrial,
  isUpdatingStatus,
  isExtendingTrial,
  onUpdatePaymentMethod,
  isSavingPaymentMethod,
  onGenerateCheckout,
  isGeneratingCheckout,
  checkoutUrl,
}: CompanySubscriptionTabProps) {
  const confirm = useConfirm();
  const companyStatus = (company.status || "trial") as CompanyStatus;
  const statusCfg = statusConfig[companyStatus] || statusConfig.trial;

  // Stato di pagamento effettivo (riusa helper centrale, coerenza con Panoramica)
  const effectiveStatus = getEffectivePaymentStatus({
    status: company.status,
    payment_method: company.payment_method,
    trial_ends_at: company.trial_ends_at,
  });
  const paymentMeta = PAYMENT_STATUS_META[effectiveStatus];
  // Prezzo reale: override dal tab Billing se attivo, altrimenti listino
  // (coerente con Panoramica — prima entrambe ignoravano il prezzo custom).
  const { data: customPlanPrice } = useCompanyPlanPriceOverride(company.id);
  const nominalMrr = customPlanPrice ?? currentPlan?.price_monthly ?? 0;
  const effectiveMrr = getEffectiveMRR(
    {
      status: company.status,
      payment_method: company.payment_method,
      trial_ends_at: company.trial_ends_at,
    },
    nominalMrr,
  );
  const isPaying = effectiveStatus === "paying";

  // Trial countdown
  const trialDaysLeft =
    companyStatus === "trial" && company.trial_ends_at
      ? differenceInDays(new Date(company.trial_ends_at), new Date())
      : null;
  const trialExtensions = company.trial_extensions_count ?? 0;

  // Stripe customer link (URL sicuro: solo se ID presente)
  const stripeUrl = company.stripe_customer_id
    ? `https://dashboard.stripe.com/customers/${company.stripe_customer_id}`
    : null;

  const giorno = (d: string) => format(new Date(d), "dd/MM/yyyy", { locale: it });
  const statoAzienda = (s: string) => statusConfig[s as CompanyStatus]?.label || s;
  const cambioStato = (l: SubscriptionLogRow) =>
    l.old_status && l.new_status && l.old_status !== l.new_status ? `${statoAzienda(l.old_status)} → ${statoAzienda(l.new_status)}` : "";
  const quando = (l: SubscriptionLogRow) => format(new Date(l.created_at), "dd/MM/yy HH:mm");
  const evento = (l: SubscriptionLogRow) => eventTypeLabels[l.event_type] || l.event_type;

  return (
    <div className="space-y-3">
      {effectiveStatus === "comped" && (
        <AvvisoScheda><strong>Azienda regalata</strong> — MRR escluso (listino {formatCurrency(nominalMrr)}/mese)</AvvisoScheda>
      )}
      {effectiveStatus === "unconfigured" && (
        <AvvisoScheda tono="attenzione"><strong>Metodo di pagamento mancante</strong> — Configura metodo di pagamento qui sotto</AvvisoScheda>
      )}
      {trialDaysLeft !== null && trialDaysLeft <= 7 && trialDaysLeft >= 0 && (
        <AvvisoScheda tono={trialDaysLeft <= 3 ? "errore" : "attenzione"}>
          <strong>{trialDaysLeft === 0 ? "Trial scade oggi" : `Trial scade tra ${trialDaysLeft} giorn${trialDaysLeft === 1 ? "o" : "i"}`}</strong>
          {" — "}{format(new Date(company.trial_ends_at!), "EEEE dd MMMM", { locale: it })}. Considera upgrade o estensione.
        </AvvisoScheda>
      )}

      <div className="grid items-start gap-3 lg:grid-cols-2">
        <Riquadro titolo="Stato Abbonamento">
          <div className="space-y-2 p-3">
            <ElencoDati className="border-b" dati={[
              ["Stato", statusCfg.label],
              ["Pagamento", <span key="p" className="cursor-help" title={paymentMeta.description}>{paymentMeta.label}</span>],
              ["Piano", currentPlan?.name || "Nessun piano"],
              companyStatus === "trial" && !!company.trial_ends_at && ["Scadenza Trial", giorno(company.trial_ends_at)],
              currentPlan && ["Prezzo listino", `${formatCurrency(currentPlan.price_monthly)}/mese`],
              currentPlan && ["MRR effettivo", (
                <span key="m" className={cn("tabular-nums", isPaying ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>
                  {formatCurrency(effectiveMrr)}/mese{!isPaying && nominalMrr > 0 && " (escluso)"}
                </span>
              )],
              trialDaysLeft !== null && trialDaysLeft >= 0 && ["Trial — giorni rimanenti", (
                <span key="t" className={cn(trialDaysLeft <= 3 ? "text-destructive" : trialDaysLeft <= 7 && "text-orange-700 dark:text-orange-300")}>
                  {trialDaysLeft} giorn{trialDaysLeft === 1 ? "o" : "i"}
                </span>
              )],
              trialExtensions > 0 && ["Estensioni trial", `${trialExtensions} ${trialExtensions === 1 ? "volta" : "volte"}`],
              !!company.stripe_customer_id && ["Stripe ID", stripeUrl ? (
                <a key="s" href={stripeUrl} target="_blank" rel="noopener noreferrer" title="Apri in Stripe Dashboard" className="inline-flex max-w-full items-center gap-1 hover:underline">
                  <span className="truncate">{company.stripe_customer_id}</span><ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              ) : company.stripe_customer_id],
              !!company.stripe_subscription_status && ["Stato Stripe", (
                <span key="ss" className={cn(!["active", "trialing", "none"].includes(company.stripe_subscription_status) && "text-destructive")}>{company.stripe_subscription_status === "none" ? "Nessun abbonamento" : company.stripe_subscription_status}</span>
              )],
              !!company.dunning_status && company.dunning_status !== "none" && ["Stato Dunning", (
                <span key="d" className={company.dunning_status === "critical" ? "text-destructive" : "text-orange-700 dark:text-orange-300"}>
                  {company.dunning_status} — {company.payment_failure_count || 0} fallimenti
                </span>
              )],
              !!currentSubscription?.current_period_start && ["Inizio periodo", giorno(currentSubscription.current_period_start)],
              !!currentSubscription?.current_period_end && ["Fine periodo", giorno(currentSubscription.current_period_end)],
            ]} />
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={onChangePlan}><CreditCard />Cambia piano</Button>
              <GiftPlanButton
                companyId={company.id}
                companyName={company.name}
                currentPlanName={currentPlan?.name ?? null}
                currentPlanId={company.subscription_plan_id ?? null}
                isCurrentlyComped={effectiveStatus === "comped"}
                stripeAttivo={["active", "trialing", "past_due"].includes(String(company.stripe_subscription_status ?? ""))}
              />
              {companyStatus !== "suspended" ? (
                <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} disabled={isUpdatingStatus} onClick={async () => { if (await confirm({ title: `Sospendere ${company.name}?`, description: "L’azienda perderà temporaneamente l’accesso alla piattaforma. Potrai riattivarla da questa pagina.", confirmLabel: "Sospendi azienda", variant: "destructive" })) onSuspend(); }}>
                  {isUpdatingStatus ? <Loader2 className="animate-spin" /> : <Pause />}Sospendi
                </Button>
              ) : (
                <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} disabled={isUpdatingStatus} onClick={onReactivate}>
                  {isUpdatingStatus ? <Loader2 className="animate-spin" /> : <Play />}Riattiva
                </Button>
              )}
              {(companyStatus === "trial" || companyStatus === "expired") && (
                <ExtendTrialButton onExtendTrial={onExtendTrial} isExtendingTrial={isExtendingTrial} />
              )}
            </div>
          </div>
        </Riquadro>

        <div className="space-y-3">
          {/* La chiave ricarica i campi quando si passa a un'altra azienda. */}
          <PaymentMethodCard
            key={company.id}
            company={company}
            onSave={onUpdatePaymentMethod}
            isSaving={isSavingPaymentMethod}
            onGenerateCheckout={onGenerateCheckout}
            isGeneratingCheckout={isGeneratingCheckout}
            checkoutUrl={checkoutUrl}
          />
          <AvvisoScheda azione={
            <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} asChild><a href={`/admin/companies/${company.id}/pacchetto-custom`}>Apri configuratore</a></Button>
          }>
            <strong>Pacchetto custom à la carte</strong> — una configurazione su misura: scegli le feature da abilitare, preset rapidi e calcolo prezzo totale.
          </AvvisoScheda>
        </div>
      </div>

      <Riquadro titolo="Storico Abbonamento" nota="Ultimi eventi">
        {!subscriptionLogs || subscriptionLogs.length === 0 ? (
          <p className="px-3 py-3 text-sm text-muted-foreground">Nessun evento registrato</p>
        ) : (
          <TabellaScheda
            righe={subscriptionLogs}
            chiave={(l) => l.id}
            colonne={[
              { nome: "Evento", cella: evento, classe: "font-medium" },
              { nome: "Piano", cella: (l) => l.subscription_plans?.name || "—" },
              { nome: "Stato", cella: (l) => cambioStato(l) || "—" },
              { nome: "Note", cella: (l) => l.notes || "—", classe: "max-w-[12rem] truncate text-muted-foreground xl:max-w-[32rem]", title: (l) => l.notes ?? undefined },
              { nome: "Quando", cella: quando, destra: true },
            ]}
            telefono={(l) => (
              <>
                <div className="flex justify-between gap-2"><span className="font-medium">{evento(l)}{l.subscription_plans && ` — ${l.subscription_plans.name}`}</span><span className="shrink-0 text-xs text-muted-foreground">{quando(l)}</span></div>
                {l.notes && <p className="text-xs text-muted-foreground">{l.notes}</p>}
                {cambioStato(l) && <p className="text-xs text-muted-foreground">{cambioStato(l)}</p>}
              </>
            )}
          />
        )}
      </Riquadro>
    </div>
  );
}

function ExtendTrialButton({ onExtendTrial, isExtendingTrial }: { onExtendTrial: (days: number) => void; isExtendingTrial: boolean }) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState(7);

  return (
    <>
      <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} disabled={isExtendingTrial} onClick={() => setOpen(true)}>
        {isExtendingTrial ? <Loader2 className="animate-spin" /> : <CalendarPlus />}
        Estendi Trial
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Estendi Trial</DialogTitle>
            <DialogDescription>Scegli il numero di giorni da aggiungere al trial.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex gap-2">
              {[7, 14, 30].map((d) => (
                <Button key={d} size="sm" variant={days === d ? "default" : "outline"} onClick={() => setDays(d)}>
                  {d}gg
                </Button>
              ))}
            </div>
            <div>
              <Label htmlFor="giorni-trial">Giorni personalizzati</Label>
              <Input id="giorni-trial" type="number" min={1} max={365} value={days} onChange={(e) => setDays(Number(e.target.value))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Annulla</Button>
            <Button disabled={days < 1 || isExtendingTrial} onClick={() => { onExtendTrial(days); setOpen(false); }}>
              {isExtendingTrial && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
              Estendi di {days} giorni
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ─── Regala Piano (assegna piano + comped + log in 1 sola operazione) ──────

interface PlanOption {
  id: string;
  name: string;
  price_monthly: number;
}

/**
 * Bottone + dialog per "regalare" un piano a un'azienda:
 *   - Assegna il piano scelto (companies.subscription_plan_id)
 *   - Imposta payment_method = "comped" (esclude dal MRR)
 *   - Salva motivo + scadenza opzionale in payment_notes
 *   - Riattiva l'azienda se sospesa (status = "active")
 *   - Logga l'evento in subscription_logs (event_type = "plan_changed", note specifiche)
 *
 * NB: andiamo direttamente su DB invece dell'edge function admin-change-plan
 * perché non vogliamo trigger di sync Stripe (un'azienda comped NON deve
 * avere subscription Stripe). La transazione è "best effort": se l'insert
 * di subscription_logs fallisce, l'update principale è già committato e
 * mostriamo un warning.
 */
function GiftPlanButton({
  companyId, companyName, currentPlanName, currentPlanId, isCurrentlyComped, stripeAttivo = false,
}: {
  companyId: string;
  companyName: string;
  currentPlanName: string | null;
  currentPlanId: string | null;
  isCurrentlyComped: boolean;
  /** abbonamento Stripe ancora aperto: il regalo non lo chiude e il cliente continuerebbe a pagare */
  stripeAttivo?: boolean;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState<string>(currentPlanId ?? "");
  const [reason, setReason] = useState("");
  const [expiresAt, setExpiresAt] = useState("");

  // A ogni apertura si riparte dal piano corrente, con motivo e scadenza vuoti.
  const apri = () => { setSelectedPlanId(currentPlanId ?? ""); setReason(""); setExpiresAt(""); setOpen(true); };

  // Plans fetch lazy: solo quando il dialog si apre
  const { data: plans = [], isLoading: plansLoading } = useQuery({
    queryKey: ["gift-plan-list"],
    queryFn: async (): Promise<PlanOption[]> => {
      // Solo piani globali (no piani ad hoc dei produttori). produttore_id non nei tipi → cast.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("subscription_plans")
        .select("id, name, price_monthly, is_active")
        .eq("is_active", true)
        .is("produttore_id", null)
        .order("price_monthly", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as PlanOption[];
    },
    enabled: open,
    staleTime: 5 * 60 * 1000,
  });

  const selectedPlan = plans.find((p) => p.id === selectedPlanId);

  const giftMutation = useMutation({
    mutationFn: async () => {
      if (!selectedPlanId) throw new Error("Seleziona un piano");
      if (!reason.trim()) throw new Error("Motivo obbligatorio");

      // Piano, pagamento «comped», stato, note, registro e audit in una sola
      // transazione lato server (admin_regala_piano, 25/11/2026): prima erano
      // un UPDATE dal browser e un registro «best effort». È la stessa strada
      // dell'assistente AI collegato all'area superadmin.
      const { error } = await (supabase as unknown as {
        rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
      }).rpc("admin_regala_piano", {
        p_company_id: companyId,
        p_plan_id: selectedPlanId,
        p_motivo: reason.trim(),
        p_scadenza: expiresAt || null,
      });
      if (error) throw new Error("Errore assegnazione piano: " + error.message);
      return { warning: null as string | null };
    },
    onSuccess: (data) => {
      toast.success(`Piano "${selectedPlan?.name}" regalato a ${companyName}`, {
        description: data?.warning ?? "MRR escluso. Configurazione visibile in Panoramica.",
      });
      // Invalidazione completa delle cache dipendenti dal piano + payment_method
      queryClient.invalidateQueries({ queryKey: queryKeys.companyDetail.detail(companyId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.companyDetail.planAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.companyDetail.subscriptionLogs(companyId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.featureFlags.companyResolved(companyId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.featureFlags.list(companyId) });
      queryClient.invalidateQueries({ queryKey: ["feature-access"] });
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.companiesFull });
      setOpen(false);
      // Reset form per la prossima volta
      setReason("");
      setExpiresAt("");
    },
    onError: (e: Error) =>
      toast.error("Impossibile regalare il piano", { description: e.message }),
  });

  const expiryInvalid = !!expiresAt && expiresAt <= new Date().toISOString().slice(0, 10);

  return (
    <>
      <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={apri}><Gift />Regala piano</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Gift className="h-5 w-5 text-primary" />
              Regala un piano a {companyName}
            </DialogTitle>
            <DialogDescription>
              Assegna un piano <strong>senza addebito</strong>. L'azienda verrà
              marcata come "regalata" (esclusa dal MRR piattaforma).
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1 rounded-lg border px-3 py-2 text-xs">
            <p className="font-semibold">Cosa succede:</p>
            <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
              <li>Il piano scelto viene assegnato all'azienda (accesso completo)</li>
              <li>Metodo pagamento: <strong>Regalata</strong> (no Stripe)</li>
              <li>Status: <strong>Attiva</strong> (riattiva se sospesa)</li>
              <li>MRR piattaforma: <strong>0 €</strong> per questa azienda</li>
              <li>Evento loggato in cronologia + audit trail</li>
            </ul>
          </div>

          {plansLoading ? (
            <div className="flex items-center justify-center py-4">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : plans.length === 0 ? (
            // Edge case: nessun piano attivo configurato sulla piattaforma
            <AvvisoScheda tono="errore">
              Nessun piano attivo configurato. Crea almeno un piano in <strong>/admin/piani</strong> prima di regalare.
            </AvvisoScheda>
          ) : (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="gift-plan">
                  Piano da regalare <span className="text-destructive">*</span>
                </Label>
                <Select value={selectedPlanId} onValueChange={setSelectedPlanId}>
                  <SelectTrigger id="gift-plan">
                    <SelectValue placeholder="Seleziona piano..." />
                  </SelectTrigger>
                  <SelectContent>
                    {plans.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        <div className="flex items-center gap-2">
                          <span>{p.name}</span>
                          <span className="text-xs text-muted-foreground">
                            (listino {formatCurrency(p.price_monthly)}/mese)
                          </span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {currentPlanName && (
                  <p className="text-xs text-muted-foreground">
                    Piano attuale: <strong>{currentPlanName}</strong>
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="gift-reason">
                  Motivo <span className="text-destructive">*</span>
                </Label>
                <Textarea
                  id="gift-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Es. Demo per evento Milano · Partner strategico · Early adopter del settore serramenti..."
                  rows={2}
                />
                {/* Reason presets */}
                <div className="flex gap-1 flex-wrap">
                  {[
                    "Demo / Evento",
                    "Partner strategico",
                    "Early adopter",
                    "Referral senior",
                    "Test interno",
                  ].map((preset) => (
                    <Button
                      key={preset}
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 px-2 text-xs"
                      onClick={() => setReason(preset)}
                    >
                      {preset}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="gift-expiry">Scadenza regalo (opzionale)</Label>
                <Input
                  id="gift-expiry"
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  min={new Date().toLocaleDateString("en-CA")}
                />
                <p className="text-xs text-muted-foreground">
                  Se compilata, è una nota informativa: dovrai gestire manualmente
                  la riattivazione del pagamento alla scadenza.
                </p>
                {expiryInvalid && (
                  <p className="text-xs text-destructive flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3" />
                    La scadenza non può essere nel passato
                  </p>
                )}
              </div>

              {stripeAttivo && (
                <AvvisoScheda tono="errore" className="text-xs">
                  L'azienda ha un abbonamento Stripe ancora attivo: regalando il piano Stripe
                  continuerebbe ad addebitare. Prima annulla l'abbonamento (Stripe o «Cambia piano»).
                </AvvisoScheda>
              )}

              {isCurrentlyComped && (
                <AvvisoScheda className="text-xs">
                  Questa azienda è <strong>già regalata</strong>. Procedendo, aggiornerai il piano e la nota di regalo.
                </AvvisoScheda>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Annulla
            </Button>
            <Button
              onClick={() => giftMutation.mutate()}
              disabled={
                stripeAttivo ||
                !selectedPlanId ||
                !reason.trim() ||
                expiryInvalid ||
                giftMutation.isPending
              }
            >
              {giftMutation.isPending ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Gift className="h-4 w-4 mr-2" />
              )}
              Regala piano
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
