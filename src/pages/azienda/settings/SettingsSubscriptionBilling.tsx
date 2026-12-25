/**
 * Piano abbonamento — il piano di EdiliziaInCloud, i pagamenti, le sue fatture e i crediti.
 *
 * Tre schede (gli indirizzi `?tab=` non cambiano, solo i nomi che si leggono):
 *   1. Piano (`abbonamenti`) — piano corrente, attivazione, passaggio all'annuale, cambio e annullamento
 *   2. Pagamenti (`pagamenti`) — metodo di pagamento, dati fiscali, fatture dell'abbonamento
 *   3. Crediti (`portafoglio`) — saldo, ricarica anche automatica, consumi
 *
 * 09/10/2026: via la scheda «Notifiche» (un elenco fisso di cinque email, due delle quali con regole che il
 * codice smentiva, un link che non apriva la scheda giusta e una promessa senza data) e via la
 * sotto-scheda «Consumi crediti» dei Pagamenti, che conteneva solo un rimando. Un vecchio indirizzo
 * `?tab=notifiche` apre il Piano.
 */
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";
import { lazy, Suspense, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ExternalLink, Download, AlertTriangle, CreditCard, Clock,
  Sparkles, ArrowRight, Wallet, Layers, Receipt, ShieldCheck, Loader2, Gift,
  ArrowUpRight, ArrowDownRight, XCircle,
} from "lucide-react";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card, CardContent, CardHeader, CardTitle, CardDescription,
} from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Pencil } from "lucide-react";
import { useBillingInfo, useInvoices, useOpenBillingPortal, useSelectablePlans, useStripePaymentMethod, useAutoTopupFailure, useStartCardSetup, useStartPlanCheckout, abbonamentoDaAttivare, abbonamentoSuStripe, pagamentoFuoriDaStripe, risparmioAnnuale, ivaDaAggiungere, type BillingInfo } from "@/hooks/useBilling";
import { useBillingDetails } from "@/hooks/useBillingDetails";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { erroriDatiFatturazione } from "@/lib/impostazioni/datiFatturazione";
import { formatCurrency } from "@/lib/formatters";
import { format } from "date-fns";
import { BillingDetailsCard } from "@/components/billing/BillingDetailsCard";
import { PlanChangeDialog, CancelPlanDialog } from "@/components/billing/PlanChangeDialog";
import { EMAIL_ASSISTENZA } from "@/lib/impostazioni/contattiEdiliziaInCloud";

import { useIsMobile } from "@/hooks/use-mobile";
import { AvvisoSoloDaComputer } from "@/components/mobile/SoloDaComputer";
import { SpazioArchiviazioneCard } from "@/components/billing/SpazioArchiviazioneCard";
import { useT, intlCampo, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
// Lazy-load contenuto Portafoglio (la pagina Crediti & Saldo ha già tutta la logica)
const SettingsCrediti = lazy(() => import("@/pages/azienda/settings/SettingsCredits"));

const VALID_TABS = new Set(["abbonamenti", "pagamenti", "portafoglio"]);

/** Aziende che pagano fuori da Stripe: qui non c'è una carta da aggiungere. */
const PAGAMENTO_A_PARTE: Record<string, string> = {
  comped: "Piano offerto: nessun pagamento richiesto.",
  bank_transfer: "Paghi con bonifico: non serve una carta.",
  sepa_debit: "Paghi con addebito SEPA concordato: non serve una carta.",
  other: "Pagamento concordato a parte: non serve una carta.",
};

/* ═══════════════════════════════════════════════════════════════════════════
   UTILITY
═══════════════════════════════════════════════════════════════════════════ */
function formatEurCents(centesimi: number, currency = "eur"): string {
  return new Intl.NumberFormat(intlCampo(), {
    style: "currency",
    currency: currency.toUpperCase(), useGrouping: "always" }).format(centesimi / 100);
}

function formatPeriod(start: string | null, end: string | null): string {
  if (!start || !end) return "—";
  const s = new Date(start);
  const e = new Date(end);
  // Stripe sulla prima fattura mette period_start = period_end (stesso giorno):
  // "15 lug 2026 → 15 lug 2026" è rumore, mostriamo la sola data.
  if (s.toDateString() === e.toDateString()) return format(s, "d MMM yyyy", { locale: dateFnsCampo() });
  return `${format(s, "d MMM yyyy", { locale: dateFnsCampo() })} → ${format(e, "d MMM yyyy", { locale: dateFnsCampo() })}`;
}

/** Il giorno del pagamento; per una fattura non pagata, quello di emissione. */
function dataFattura(inv: { paidAt: string | null; createdAt: string; periodStart: string | null }): string {
  const giorno = inv.paidAt ?? inv.createdAt ?? inv.periodStart;
  return giorno ? format(new Date(giorno), "d MMM yyyy", { locale: dateFnsCampo() }) : "—";
}

/** Restituisce label + colore brand pulito (visa, mastercard, amex…). */
function brandLabel(brand?: string): { label: string; className: string } {
  const b = (brand ?? "").toLowerCase();
  const map: Record<string, { label: string; className: string }> = {
    visa:       { label: "VISA",       className: "bg-blue-700 text-white" },
    mastercard: { label: "MasterCard", className: "bg-orange-600 text-white" },
    amex:       { label: "AMEX",       className: "bg-sky-600 text-white" },
    american_express: { label: "AMEX", className: "bg-sky-600 text-white" },
    discover:   { label: "Discover",   className: "bg-orange-500 text-white" },
    diners:     { label: "Diners",     className: "bg-slate-700 text-white" },
    jcb:        { label: "JCB",        className: "bg-emerald-700 text-white" },
    unionpay:   { label: "UnionPay",   className: "bg-red-600 text-white" },
  };
  return map[b] ?? { label: b.toUpperCase() || "CARD", className: "bg-slate-700 text-white" };
}

/** Lo stato di una fattura di Stripe, in parole: prima «aperta» diventava «In scadenza» e il resto usciva grezzo. */
function StatoFattura({ stato }: { stato: string }) {
  const t = useT();
  if (stato === "paid") return <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100 text-[10px]">{t("Pagata")}</Badge>;
  const etichette: Record<string, string> = {
    open: "Da pagare",
    draft: "Bozza",
    void: "Annullata",
    uncollectible: "Non incassata",
  };
  return <Badge variant={stato === "open" ? "secondary" : "outline"} className="text-[10px]">{etichette[stato] ? t(etichette[stato]) : t("In elaborazione")}</Badge>;
}

function companyStatusBadge(status: string, t: (testo: string) => string) {
  const map: Record<string, { label: string; className: string }> = {
    trial:     { label: "Periodo di prova", className: "bg-blue-100 text-blue-700 border-blue-200" },
    active:    { label: "Attivo",           className: "bg-emerald-100 text-emerald-700 border-emerald-200" },
    suspended: { label: "Sospeso",          className: "bg-rose-100 text-rose-700 border-rose-200" },
    expired:   { label: "Scaduto",          className: "bg-muted text-muted-foreground border-border" },
    free:      { label: "Piano Scopri",     className: "bg-slate-100 text-slate-700 border-slate-200" },
  };
  const cfg = map[status] ?? { label: status, className: "" };
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${cfg.className}`}>
      {t(cfg.label)}
    </span>
  );
}

/** Attivazione del piano assegnato: mensile o annuale, con quello che si paga davvero e quando. */
function AttivaPiano({ billing, inColonna = false }: { billing: BillingInfo; inColonna?: boolean }) {
  const t = useT();
  const { mutate: attiva, isPending } = useStartPlanCheckout();
  const risparmio = risparmioAnnuale(billing.planPriceMonthly, billing.planPriceYearly);
  const [ciclo, setCiclo] = useState<"monthly" | "yearly">("monthly");
  const [adesso] = useState(() => Date.now());
  // Stripe sposta il primo addebito a fine prova solo se mancano più di 48 ore (create-checkout-session).
  const fineProva = billing.trialEndsAt && new Date(billing.trialEndsAt).getTime() > adesso + 48 * 3600_000
    ? format(new Date(billing.trialEndsAt), "d MMMM yyyy", { locale: dateFnsCampo() })
    : null;
  const scelte = [
    { valore: "monthly" as const, titolo: t("Mensile"), prezzo: t("{prezzo} + IVA al mese", { prezzo: formatCurrency(billing.planPriceMonthly) }), nota: "" },
    ...(risparmio > 0 ? [{ valore: "yearly" as const, titolo: t("Annuale"), prezzo: t("{prezzo} + IVA all'anno", { prezzo: formatCurrency(billing.planPriceYearly) }), nota: t("Risparmi {importo}", { importo: formatCurrency(risparmio) }) }] : []),
  ];
  return (
    <div className={inColonna ? "space-y-3" : "mt-5 space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-4"}>
      <div>
        <p className="text-sm font-semibold">{t("Abbonamento da attivare")}</p>
        <p className="text-xs text-muted-foreground">
          {t("Paghi con carta o addebito SEPA sulla pagina sicura di Stripe.")}{" "}
          {fineProva ? t("Il primo addebito parte alla fine della prova, il {data}.", { data: fineProva }) : t("Il primo addebito è immediato.")}
        </p>
      </div>
      {scelte.length > 1 ? (
        <div role="radiogroup" aria-label={t("Ciclo di pagamento")} className="grid grid-cols-2 gap-2">
          {scelte.map((s) => (
            <button
              key={s.valore} type="button" role="radio" aria-checked={ciclo === s.valore}
              onClick={() => setCiclo(s.valore)}
              className={`rounded-lg border bg-background p-3 text-left transition-colors ${ciclo === s.valore ? "border-primary ring-1 ring-primary" : "hover:border-muted-foreground/40"}`}
            >
              <span className="block text-xs text-muted-foreground">{s.titolo}</span>
              <span className="block text-sm font-semibold tabular-nums">{s.prezzo}</span>
              {s.nota && <span className="block text-xs font-medium text-emerald-700 dark:text-emerald-400">{s.nota}</span>}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-sm font-semibold tabular-nums">{scelte[0].prezzo}</p>
      )}
      <Button onClick={() => billing.planId && attiva({ planId: billing.planId, billingPeriod: ciclo })} disabled={isPending} className="w-full sm:w-auto">
        {isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
        {t("Attiva abbonamento")}
      </Button>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   TAB 1 — ABBONAMENTI
═══════════════════════════════════════════════════════════════════════════ */
function TabAbbonamenti() {
  const t = useT();
  const { data: billing, isLoading, refetch, isFetching } = useBillingInfo();
  const { mutate: openPortal, isPending } = useOpenBillingPortal();
  // Di ritorno da Stripe il webhook arriva un attimo dopo: niente secondo pagamento nel frattempo.
  const [searchParams] = useSearchParams();
  const appenaPagato = searchParams.get("payment") === "success";
  const { data: piani = [] } = useSelectablePlans();
  const navigate = useNavigate();
  const { data: fatture } = useInvoices();
  const daPagare = fatture?.find((f) => f.status === "open");
  // Dialog "Modifica abbonamento" (stile GHL): upgrade / downgrade / annulla.
  // Ogni voce apre un SECONDO popup dedicato (selezione piano o retention),
  // poi si atterra sulla pagina Stripe di conferma — mai direttamente fuori.
  const [modifyOpen, setModifyOpen] = useState(false);
  const [planDialog, setPlanDialog] = useState<"upgrade" | "downgrade" | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [adesso] = useState(() => Date.now());

  if (isLoading) {
    return (
      <Card>
        <CardHeader><Skeleton className="h-6 w-48" /></CardHeader>
        <CardContent><Skeleton className="h-32 w-full" /></CardContent>
      </Card>
    );
  }

  // Mai una scheda vuota: si dice che la lettura non è riuscita e si riprova.
  if (!billing) {
    return (
      <Card>
        <CardContent className="pt-6 space-y-4">
          <div>
            <h2 className="text-xl font-bold tracking-tight">{t("Il tuo abbonamento")}</h2>
            <p className="text-sm text-muted-foreground mt-1">
              {t("Non riusciamo a caricare i dettagli del piano in questo momento. Riprova tra poco: il tuo abbonamento non cambia.")}
            </p>
          </div>
          <Button onClick={() => void refetch()} disabled={isFetching} className="gap-1.5">
            {isFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t("Riprova")}
          </Button>
        </CardContent>
      </Card>
    );
  }

  const suStripe = abbonamentoSuStripe(billing);
  const fuoriStripe = pagamentoFuoriDaStripe(billing);
  const offerto = fuoriStripe && billing.paymentMethod === "comped";
  const isYearly = suStripe && billing.billingCycle === "yearly";
  const prezzo = isYearly ? billing.planPriceYearly : billing.planPriceMonthly;
  const priceLabel = offerto ? t("Offerto") : prezzo > 0 ? formatCurrency(prezzo) : t("Gratuito");
  const piuIva = ivaDaAggiungere(billing, fatture);
  const risparmio = risparmioAnnuale(billing.planPriceMonthly, billing.planPriceYearly);
  const passaAnnuale = suStripe && billing.billingCycle === "monthly" && !billing.cancelAtPeriodEnd && !billing.isInDunning
    && risparmio > 0 && piani.some((p) => p.id === billing.planId && p.hasYearlyPrice);
  // «Vedi tutti i piani» solo a chi può davvero salire: sui piani in vendita, non su quelli ad hoc o spenti.
  const pianiSuperiori = !fuoriStripe && piani.some((p) => p.priceMonthly > billing.planPriceMonthly);
  const daAttivare = abbonamentoDaAttivare(billing) && !appenaPagato;

  return (
    <div className="space-y-5">
      {/* ── Card piano principale ── */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-2xl font-bold tracking-tight">{billing.planName}</h2>
              <div className="mt-1 flex items-center gap-2 flex-wrap">
                <p className="text-sm text-muted-foreground">{t("Gestisci il tuo piano")}</p>
                {companyStatusBadge(billing.status, t)}
              </div>
            </div>
            <div className="text-right">
              <div className="flex items-baseline gap-1 justify-end">
                <span className="text-4xl font-bold tabular-nums">{priceLabel}</span>
                {!offerto && prezzo > 0 && <span className="text-sm text-muted-foreground">{piuIva ? `+ ${t("IVA")} ` : ""}/ {isYearly ? t("anno") : t("mese")}</span>}
              </div>
            </div>
          </div>

          {fuoriStripe && (
            <div className="mt-5 flex items-start gap-3 rounded-lg border bg-muted/30 p-3 text-sm">
              {offerto ? <Gift className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <Receipt className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}
              <p className="min-w-0">
                {t(PAGAMENTO_A_PARTE[billing.paymentMethod ?? ""] ?? PAGAMENTO_A_PARTE.other)}{" "}
                <span className="text-muted-foreground">{t("Per cambiare o chiudere il piano scrivici: lo facciamo noi.")}</span>
              </p>
            </div>
          )}

          {/* Piano a pagamento senza abbonamento: il portale Stripe non si apre finché
              non c'è un primo pagamento, quindi qui si paga il piano assegnato. */}
          {daAttivare && <AttivaPiano billing={billing} />}
          {appenaPagato && abbonamentoDaAttivare(billing) && (
            <Alert className="mt-5">
              <Clock className="h-4 w-4" />
              <AlertDescription>
                {t("Pagamento ricevuto: l'abbonamento si attiva in pochi secondi. Ricarica la pagina per vederlo attivo.")}
              </AlertDescription>
            </Alert>
          )}

          {/* Passaggio all'annuale: solo con un abbonamento Stripe mensile in corso e un annuale che conviene.
              Apre la conferma di Stripe per lo stesso piano, non il portale generico. */}
          {passaAnnuale && (
            <div className="mt-5 flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900 dark:bg-emerald-950/20 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <Gift className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{t("Con l'annuale risparmi {importo} l'anno", { importo: formatCurrency(risparmio) })}</p>
                  <p className="text-xs text-muted-foreground">
                    {t("{annuale} + IVA una volta l'anno invece di {dodici} + IVA in dodici mesi. Vedi l'importo esatto e confermi su Stripe.", { annuale: formatCurrency(billing.planPriceYearly), dodici: formatCurrency(billing.planPriceMonthly * 12) })}
                  </p>
                </div>
              </div>
              <Button onClick={() => openPortal({ flow: "change_plan", planId: billing.planId ?? undefined, billingPeriod: "yearly" })} disabled={isPending} className="w-full shrink-0 sm:w-auto">
                {isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                {t("Passa all'annuale")}
              </Button>
            </div>
          )}

          {/* Trial banner — distingue trial attivo vs trial già scaduto (status=trial
              ma data passata: il backend non ha ancora flippato lo stato). */}
          {billing.status === "trial" && billing.trialEndsAt && !fuoriStripe && !suStripe && (() => {
            const trialEnd = new Date(billing.trialEndsAt);
            const isExpired = trialEnd.getTime() < adesso;
            const dateLabel = format(trialEnd, "d MMMM yyyy", { locale: dateFnsCampo() });
            return isExpired ? (
              <Alert variant="destructive" className="mt-5">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>
                  {t("Il periodo di prova è terminato il")} <strong>{dateLabel}</strong>{t(". Attiva l'abbonamento per tornare a usare tutto.")}
                </AlertDescription>
              </Alert>
            ) : (
              <Alert className="mt-5">
                <Clock className="h-4 w-4" />
                <AlertDescription>
                  {t("Il periodo di prova termina il")} <strong>{dateLabel}</strong>{t(". Attiva l'abbonamento per continuare senza interruzioni.")}
                </AlertDescription>
              </Alert>
            );
          })()}

          {/* Dunning */}
          {billing.isInDunning && (
            <Alert variant="destructive" className="mt-5">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>
                <p>
                  {t("Il tuo ultimo pagamento non è andato a buon fine.")}{" "}
                  {billing.dunningDaysLeft > 1
                    ? t("Hai ancora {n} giorni per pagare ed evitare la sospensione dell'account.", { n: billing.dunningDaysLeft })
                    : billing.dunningDaysLeft === 1
                      ? t("Hai ancora un giorno per pagare ed evitare la sospensione dell'account.")
                      : t("I giorni di tolleranza sono finiti: l'account può essere sospeso finché la fattura resta aperta.")}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {daPagare?.invoiceUrl && (
                    <Button asChild size="sm" variant="destructive" className="gap-1.5">
                      <a href={daPagare.invoiceUrl} target="_blank" rel="noopener noreferrer">
                        <CreditCard className="h-3.5 w-3.5" />
                        {t("Paga {importo}", { importo: formatEurCents(daPagare.amountDue, daPagare.currency) })}
                      </a>
                    </Button>
                  )}
                  {billing.stripeCustomerId && (
                    <Button size="sm" variant="outline" className="gap-1.5 text-foreground" onClick={() => openPortal()} disabled={isPending}>
                      {isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                      {t("Cambia il metodo di pagamento")}
                    </Button>
                  )}
                </div>
              </AlertDescription>
            </Alert>
          )}

          {/* Cancellazione programmata — l'abbonamento resta attivo fino a fine periodo. */}
          {suStripe && billing.cancelAtPeriodEnd && (
            <Alert className="mt-5 border-amber-200 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-900">
              <Clock className="h-4 w-4" />
              <AlertDescription>
                {t("Abbonamento in")} <strong>{t("cancellazione")}</strong>{t(": resta attivo")}
                {billing.currentPeriodEnd ? <> {t("fino al")} <strong>{format(new Date(billing.currentPeriodEnd), "d MMMM yyyy", { locale: dateFnsCampo() })}</strong></> : ` ${t("fino a fine periodo")}`}{t(", poi non verrà rinnovato. Puoi riattivarlo dal portale prima di quella data.")}
              </AlertDescription>
            </Alert>
          )}

          {/* Date ciclo */}
          {suStripe && (billing.currentPeriodStart || billing.currentPeriodEnd) && (
            <div className="mt-5 grid gap-3 sm:grid-cols-3 rounded-lg border bg-muted/30 p-3">
              {billing.currentPeriodStart && (
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wide">{t("Inizio periodo")}</p>
                  <p className="text-sm font-semibold">{format(new Date(billing.currentPeriodStart), "d MMM yyyy", { locale: dateFnsCampo() })}</p>
                </div>
              )}
              {billing.currentPeriodEnd && (
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wide">
                    {billing.cancelAtPeriodEnd ? t("Scade il") : t("Prossima fattura")}
                  </p>
                  <p className="text-sm font-semibold">{format(new Date(billing.currentPeriodEnd), "d MMMM yyyy", { locale: dateFnsCampo() })}</p>
                </div>
              )}
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wide">{t("Ciclo")}</p>
                <p className="text-sm font-semibold">{isYearly ? t("Annuale") : t("Mensile")}</p>
              </div>
            </div>
          )}

          {/* Footer azioni — v8.6.75 label corta su mobile, w-full mobile.
              Prima il bottone "Vuoi modificare/annullare il tuo abbonamento?"
              tracimava dalla card su 375px (label 280px+ vs viewport 343px utili). */}
          <div className="mt-5 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3 pt-4 border-t">
            {suStripe && <Button
              variant="outline"
              onClick={() => setModifyOpen(true)}
              className="gap-1.5 w-full sm:w-auto justify-center sm:justify-start"
            >
              <CreditCard className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t("Cambia o annulla il piano")}</span>
              <span className="sm:hidden">{t("Gestisci abbonamento")}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>}
            <p className="text-xs text-muted-foreground text-center sm:text-left">
              {t("Hai una domanda?")} <a href={`mailto:${EMAIL_ASSISTENZA}`} className="text-primary hover:underline">{t("Scrivici")}</a>
            </p>
          </div>
        </CardContent>
      </Card>

      <SpazioArchiviazioneCard />

      {/* ── Cross-sell: mostrato se l'utente non è sul piano top.
            Il confronto è con i piani in vendita (no hardcoded). ── */}
      {pianiSuperiori && (
        <Card className="border-orange-200 bg-orange-50/40 dark:bg-orange-950/20">
          <CardContent className="pt-6 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-orange-600" />
                {t("Vuoi più funzionalità?")}
              </h3>
              <p className="text-sm text-muted-foreground mt-1">
                {t("Esplora i piani superiori per sbloccare AI, multi-sede, banca PSD2 e molto altro.")}
              </p>
            </div>
            <Button className="bg-orange-600 hover:bg-orange-700 text-white" onClick={() => navigate("/prezzi")}>
              {t("Vedi tutti i piani")}
              <ArrowRight className="h-4 w-4 ml-1.5" />
            </Button>
          </CardContent>
        </Card>
      )}

      {/* ── Dialog "Modifica abbonamento" (stile GHL): upgrade / downgrade / annulla ── */}
      <Dialog open={modifyOpen} onOpenChange={setModifyOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Modifica abbonamento")}</DialogTitle>
            <DialogDescription>{t("Scegli cosa vuoi fare con il tuo piano.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {/* Upgrade — evidenziato */}
            <div className="rounded-xl border-2 border-primary/30 bg-primary/5 p-4 flex items-center gap-3">
              <div className="h-9 w-9 rounded-full bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center shrink-0">
                <ArrowUpRight className="h-5 w-5 text-emerald-600" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-sm">{t("Passa a un piano superiore")}</p>
                <p className="text-xs text-muted-foreground">{isYearly ? t("Più funzioni da subito. Ora paghi {prezzo} / anno.", { prezzo: piuIva ? `${priceLabel} + ${t("IVA")}` : priceLabel }) : t("Più funzioni da subito. Ora paghi {prezzo} / mese.", { prezzo: piuIva ? `${priceLabel} + ${t("IVA")}` : priceLabel })}</p>
              </div>
              <Button size="sm" className="shrink-0" onClick={() => { setModifyOpen(false); setPlanDialog("upgrade"); }}>
                {t("Scegli il piano")}
              </Button>
            </div>
            {/* Downgrade */}
            <button
              type="button"
              onClick={() => { setModifyOpen(false); setPlanDialog("downgrade"); }}
              className="w-full rounded-xl border p-4 flex items-center gap-3 text-left hover:bg-muted/50 transition-colors"
            >
              <div className="h-9 w-9 rounded-full bg-amber-100 dark:bg-amber-900/40 flex items-center justify-center shrink-0">
                <ArrowDownRight className="h-5 w-5 text-amber-600" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-sm">{t("Passa a un piano più economico")}</p>
                <p className="text-xs text-muted-foreground">{t("Scegli un piano che costa meno")}</p>
              </div>
              <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
            </button>
            {/* Annulla piano — apre il popup di retention, NON il portale diretto */}
            <button
              type="button"
              onClick={() => { setModifyOpen(false); setCancelOpen(true); }}
              className="w-full rounded-xl border p-4 flex items-center gap-3 text-left hover:bg-muted/50 transition-colors"
            >
              <div className="h-9 w-9 rounded-full bg-rose-100 dark:bg-rose-900/40 flex items-center justify-center shrink-0">
                <XCircle className="h-5 w-5 text-rose-600" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-sm">{t("Annulla il piano")}</p>
                <p className="text-xs text-muted-foreground">{t("Interrompi l'abbonamento")}</p>
              </div>
              <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Secondo step: selezione piano (upgrade/downgrade) e retention annullamento ── */}
      <PlanChangeDialog
        open={planDialog !== null}
        onOpenChange={(o) => { if (!o) setPlanDialog(null); }}
        direction={planDialog ?? "upgrade"}
      />
      <CancelPlanDialog open={cancelOpen} onOpenChange={setCancelOpen} />
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   TAB 2 — PAGAMENTI
═══════════════════════════════════════════════════════════════════════════ */
function TabPagamenti() {
  const t = useT();
  const isMobile = useIsMobile();
  const { data: billing } = useBillingInfo();
  const { data: invoices, isLoading: invoicesLoading, isError: fattureInErrore, refetch: rileggiFatture } = useInvoices();
  const { data: billingDetails, isLoading: datiInLettura, isError: datiInErrore, refetch: rileggiDati } = useBillingDetails();
  const { data: pm, isLoading: pmLoading, isError: cartaInErrore, refetch: rileggiCarta } = useStripePaymentMethod();
  const { mutate: openPortal, isPending } = useOpenBillingPortal();
  const { mutate: aggiungiCarta, isPending: aggiuntaCartaInCorso } = useStartCardSetup();
  const [searchParams, setSearchParams] = useSearchParams();
  const [datiAperti, setDatiAperti] = useState(false);
  const [datiModificati, setDatiModificati] = useState(false);
  const confermaUscita = useSettingsDraftGuard(datiAperti && datiModificati);
  const [adesso] = useState(() => Date.now());

  const hasStripeCustomer = !!billing?.stripeCustomerId;
  // Di ritorno da Stripe il webhook arriva un attimo dopo: niente secondo pagamento nel frattempo.
  const daAttivare = abbonamentoDaAttivare(billing) && searchParams.get("payment") !== "success";
  const pagamentoAParte = pagamentoFuoriDaStripe(billing) ? PAGAMENTO_A_PARTE[billing?.paymentMethod ?? ""] : undefined;
  const daPagare = invoices?.filter((f) => f.status === "open" && f.amountDue > 0) ?? [];
  const prezzo = billing ? (billing.billingCycle === "yearly" ? billing.planPriceYearly : billing.planPriceMonthly) : 0;
  const piuIva = ivaDaAggiungere(billing, invoices);
  // L'ultimo giorno buono di una carta è l'ultimo del mese stampato: avviso due mesi prima.
  const fineCarta = pm?.hasMethod && pm.expMonth && pm.expYear ? new Date(pm.expYear, pm.expMonth, 1).getTime() : null;
  const carta = fineCarta === null ? null : fineCarta <= adesso ? "scaduta" : fineCarta - adesso < 60 * 86400_000 ? "in-scadenza" : null;
  const campiMancanti = billingDetails ? Object.keys(erroriDatiFatturazione(billingDetails)).length : 0;

  return (
    <div className="space-y-4">
      {/* Una fattura aperta viene prima di tutto: prima «Paga ora» era solo in fondo alla tabella. */}
      {daPagare.map((f) => (
        <div key={f.id} role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm">
          <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
          <span className="min-w-0 flex-1">
            {t("Fattura da pagare: {importo}", { importo: formatEurCents(f.amountDue, f.currency) })}{" "}
            {f.periodStart && f.periodEnd && <span className="text-muted-foreground">{formatPeriod(f.periodStart, f.periodEnd)}</span>}
          </span>
          {f.invoiceUrl && (
            <Button asChild size="sm" variant="destructive">
              <a href={f.invoiceUrl} target="_blank" rel="noopener noreferrer">{t("Paga {importo}", { importo: formatEurCents(f.amountDue, f.currency) })}</a>
            </Button>
          )}
        </div>
      ))}
      {/* Prossimo addebito — a colpo d'occhio, stile GHL */}
      {billing?.currentPeriodEnd && abbonamentoSuStripe(billing) && billing.planPriceMonthly > 0 && (
        <div className="rounded-xl border bg-muted/30 px-4 py-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <Clock className="h-4 w-4 text-muted-foreground shrink-0" />
          {billing.cancelAtPeriodEnd ? (
            <span>
              {t("Piano attivo fino al")} <strong>{format(new Date(billing.currentPeriodEnd), "d MMMM yyyy", { locale: dateFnsCampo() })}</strong> {t("— nessun rinnovo previsto.")}
            </span>
          ) : (
            <span>
              {t("Prossimo addebito:")} <strong>{formatCurrency(prezzo)}{piuIva ? ` + ${t("IVA")}` : ""}</strong> {t("il")}{" "}
              <strong>{format(new Date(billing.currentPeriodEnd), "d MMMM yyyy", { locale: dateFnsCampo() })}</strong>
              {pm?.hasMethod && pm.last4 ? <>{" "}{pm.type === "sepa_debit" ? t("sul conto •••• {last4}", { last4: pm.last4 }) : t("su {label} •••• {last4}", { label: String(brandLabel(pm.brand).label ?? ""), last4: String(pm.last4 ?? "") })}</> : null}
              {piuIva && <span className="text-muted-foreground"> · {t("{totale} IVA compresa", { totale: formatCurrency(Math.round(prezzo * 122) / 100) })}</span>}
            </span>
          )}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {/* Card Metodo di pagamento */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-muted-foreground" />
              {t("Metodo di pagamento")}
            </CardTitle>
            {/* Il portale Stripe esiste solo dopo il primo pagamento. */}
            {hasStripeCustomer && (
              <Button
                variant="outline" size="sm" className="h-7 px-2 gap-1 text-xs"
                onClick={() => openPortal()} disabled={isPending}
                aria-label={t("Modifica metodo di pagamento")}
              >
                {isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <ExternalLink className="h-3 w-3" />}
                {t("Gestisci")}
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {pmLoading ? (
              <div className="flex items-center gap-3">
                <Skeleton className="h-10 w-14 rounded" />
                <div className="flex-1">
                  <Skeleton className="h-4 w-32 mb-2" />
                  <Skeleton className="h-3 w-48" />
                </div>
              </div>
            ) : cartaInErrore ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">{t("Non riusciamo a leggere il metodo di pagamento.")}</p>
                <Button size="sm" variant="outline" onClick={() => void rileggiCarta()}>{t("Riprova")}</Button>
              </div>
            ) : pm?.hasMethod && pm.type === "sepa_debit" ? (
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-14 items-center justify-center rounded bg-slate-700 text-[10px] font-bold tracking-wider text-white">SEPA</div>
                <div className="min-w-0">
                  <p className="text-sm font-medium">{t("Addebito SEPA")} •••• {pm.last4}</p>
                  <p className="text-xs text-muted-foreground">{t("L'abbonamento si paga dal conto corrente.")}</p>
                </div>
              </div>
            ) : pm?.hasMethod ? (
              <div className="flex items-center gap-3">
                <div className={`h-10 w-14 rounded flex items-center justify-center text-[10px] font-bold tracking-wider ${brandLabel(pm.brand).className}`}>
                  {brandLabel(pm.brand).label}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium flex items-center gap-2">
                    {brandLabel(pm.brand).label} •••• {pm.last4}
                    <Badge variant="secondary" className="text-[10px] font-normal">{t("Predefinita")}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {pm.expMonth && pm.expYear ? (
                      <>{t("Scade {valore}/{valore2}", { valore: String(pm.expMonth).padStart(2, "0"), valore2: String(pm.expYear).slice(-2) })}</>
                    ) : (
                      t("Carta registrata")
                    )}
                    {carta && <span className={carta === "scaduta" ? "font-medium text-destructive" : "font-medium text-amber-700 dark:text-amber-400"}> · {carta === "scaduta" ? t("scaduta: cambiala con «Gestisci»") : t("sta per scadere: cambiala con «Gestisci»")}</span>}
                    {pm.funding ? ` · ${pm.funding === "credit" ? t("Credito") : pm.funding === "debit" ? t("Debito") : pm.funding}` : null}
                  </p>
                </div>
              </div>
            ) : daAttivare && billing ? (
              <AttivaPiano billing={billing} inColonna />
            ) : pagamentoAParte ? (
              <p className="text-sm text-muted-foreground text-center py-4">{t(pagamentoAParte)}</p>
            ) : hasStripeCustomer ? (
              <div className="flex items-center gap-3">
                <div className="h-10 w-14 rounded border bg-white flex items-center justify-center text-[10px] font-bold text-slate-600">
                  CARD
                </div>
                <div className="flex-1">
                  <p className="text-sm font-medium">{t("Nessuna carta predefinita")}</p>
                  <p className="text-xs text-muted-foreground">{t("Aggiungi un metodo di pagamento dal portale Stripe.")}</p>
                </div>
              </div>
            ) : (
              <div className="text-center py-4">
                <p className="text-sm text-muted-foreground mb-3">{t("Nessun metodo di pagamento")}</p>
                {/* Senza cliente Stripe il portale non si apre: la carta si aggiunge col checkout. */}
                <Button size="sm" onClick={() => aggiungiCarta()} disabled={aggiuntaCartaInCorso}>
                  {aggiuntaCartaInCorso ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
                  {t("Aggiungi metodo di pagamento")}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Card Informazioni fiscali */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-muted-foreground" />
              {t("Informazioni fiscali")}
            </CardTitle>
            {billingDetails && !datiInErrore && (
              <Button variant="outline" size="sm" className="h-7 px-2 gap-1 text-xs" aria-label={t("Apri modifica informazioni fiscali")} onClick={() => setDatiAperti(true)}>
                <Pencil className="h-3 w-3" /> {t("Modifica")}
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {/* Nessun «Verificato» accanto alla P.IVA: si controllano le cifre, non che esista davvero. */}
            {datiInLettura ? (
              <div className="space-y-2"><Skeleton className="h-4 w-48" /><Skeleton className="h-4 w-32" /></div>
            ) : datiInErrore ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">{t("Non riusciamo a leggere i dati di fatturazione.")}</p>
                <Button size="sm" variant="outline" onClick={() => void rileggiDati()}>{t("Riprova")}</Button>
              </div>
            ) : billingDetails ? (
              <div className="space-y-3">
                <dl className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
                  {([
                    [t("Ragione sociale"), billingDetails.legal_name],
                    [t("Partita IVA"), billingDetails.vat_number || null],
                    [t("Codice Fiscale"), billingDetails.vat_number ? null : billingDetails.tax_code],
                    [t("Sede legale"), [billingDetails.address_line1, [billingDetails.postal_code, billingDetails.city, billingDetails.province && `(${billingDetails.province})`].filter(Boolean).join(" ")].filter(Boolean).join(", ")],
                    [t("Dove ricevi la fattura"), billingDetails.sdi_code && billingDetails.sdi_code !== "0000000" ? `SDI ${billingDetails.sdi_code}` : billingDetails.pec],
                    [t("Email fatturazione"), billingDetails.invoice_email],
                  ] as [string, string | null | undefined][]).filter(([, valore]) => valore).map(([nome, valore]) => (
                    <div key={nome} className="min-w-0">
                      <dt className="text-xs text-muted-foreground">{nome}</dt>
                      <dd className="break-words text-sm font-medium">{valore}</dd>
                    </div>
                  ))}
                </dl>
                {campiMancanti > 0 && (
                  <p className="flex flex-wrap items-center gap-x-2 text-xs text-amber-700 dark:text-amber-400">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    {campiMancanti === 1 ? t("Un campo manca o è da correggere.") : t("{n} campi mancano o sono da correggere.", { n: campiMancanti })}
                    <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => setDatiAperti(true)}>{t("Completa")}</Button>
                  </p>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="min-w-0 flex-1 text-sm text-muted-foreground">{t("Mancano i dati con cui intestare le tue fatture.")}</p>
                <Button size="sm" onClick={() => setDatiAperti(true)}>{t("Compila i dati")}</Button>
              </div>
            )}
          </CardContent>
        </Card>
        <Dialog open={datiAperti} onOpenChange={(apri) => { if (apri || confermaUscita()) { setDatiAperti(apri); setDatiModificati(false); } }}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{t("Dati di fatturazione")}</DialogTitle>
              <DialogDescription>
                {t("A chi intestiamo le fatture di EdiliziaInCloud. Possono essere diversi dai dati della tua azienda.")}
              </DialogDescription>
            </DialogHeader>
            <BillingDetailsCard onModificato={setDatiModificati} onSalvato={() => { setDatiModificati(false); setDatiAperti(false); }} />
          </DialogContent>
        </Dialog>
      </div>

      {/* Le fatture dell'abbonamento (Stripe). I consumi dei crediti non stanno qui: un rimando alla scheda Crediti. */}
      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <Receipt className="h-4 w-4 text-muted-foreground" />
                {t("Cronologia dei pagamenti")}
              </CardTitle>
              <CardDescription className="text-xs">{t("Le fatture dell'abbonamento")}</CardDescription>
            </div>
            <Button
              variant="link"
              size="sm"
              className="h-auto justify-start p-0 text-xs sm:justify-end"
              onClick={() => setSearchParams({ tab: "portafoglio" }, { replace: true })}
            >
              {t("Consumi dei crediti → Crediti")}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {invoicesLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : fattureInErrore ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 py-4">
              <p className="text-sm">{t("Non riusciamo a leggere le fatture dell'abbonamento.")}</p>
              <Button size="sm" variant="outline" onClick={() => void rileggiFatture()}>{t("Riprova")}</Button>
            </div>
          ) : !invoices || invoices.length === 0 ? (
            <div className="rounded-lg border border-dashed px-4 py-5 text-center">
              <p className="text-sm font-medium">{t("Nessun pagamento ancora registrato")}</p>
              <p className="text-sm text-muted-foreground mt-1">
                {pagamentoAParte ? t("Qui compaiono solo gli addebiti fatti con Stripe.") : t("I pagamenti appariranno qui dopo il primo addebito.")}
              </p>
            </div>
          ) : (
            <div>
              {/* MOBILE: card-list compatta — solo cose che contano (data, importo, stato, azioni) */}
              <ul className="space-y-2 sm:hidden">
                {invoices.map((inv) => (
                  <li key={inv.id} className="rounded-lg border p-3 flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="text-sm font-semibold">
                          {dataFattura(inv)}
                        </span>
                        <StatoFattura stato={inv.status} />
                      </div>
                      <p className="text-xs text-muted-foreground truncate">{formatPeriod(inv.periodStart, inv.periodEnd)}</p>
                      <p className="text-base font-semibold tabular-nums mt-1">
                        {inv.status === "paid"
                          ? formatEurCents(inv.amountPaid, inv.currency)
                          : formatEurCents(inv.amountDue, inv.currency)}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      {/* Niente export su telefono. */}
                      {!isMobile && inv.invoicePdf && (
                        <Button
                          variant="ghost" size="icon" aria-label={t("Scarica PDF fattura")} className="h-8 w-8"
                          onClick={() => window.open(inv.invoicePdf!, "_blank")}
                        >
                          <Download className="h-4 w-4" />
                        </Button>
                      )}
                      {inv.invoiceUrl && inv.status === "open" && (
                        <Button asChild size="sm" className="h-8 px-2 text-xs">
                          <a href={inv.invoiceUrl} target="_blank" rel="noopener noreferrer">{t("Paga ora")}</a>
                        </Button>
                      )}
                      {inv.invoiceUrl && inv.status !== "open" && (
                        <Button
                          variant="ghost" size="icon" aria-label={t("Apri fattura online")} className="h-8 w-8"
                          onClick={() => window.open(inv.invoiceUrl!, "_blank")}
                        >
                          <ExternalLink className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>

              {/* DESKTOP/TABLET: tabella completa */}
              <div className="hidden sm:block overflow-x-auto">
              {/* Un solo TooltipProvider per tutta la tabella, no N provider per riga. */}
              <TooltipProvider delayDuration={200}>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("Data")}</TableHead>
                      <TableHead>{t("Descrizione")}</TableHead>
                      <TableHead className="text-right">{t("Importo")}</TableHead>
                      <TableHead>{t("Stato")}</TableHead>
                      <TableHead className="text-right">{t("Azioni")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {invoices.map((inv) => (
                      <TableRow key={inv.id}>
                        <TableCell className="text-sm whitespace-nowrap">
                          {dataFattura(inv)}
                        </TableCell>
                        <TableCell>
                          <p className="text-sm font-medium">{t("Abbonamento")}</p>
                          <p className="text-xs text-muted-foreground">{formatPeriod(inv.periodStart, inv.periodEnd)}</p>
                        </TableCell>
                        <TableCell className="font-semibold text-right tabular-nums">
                          {inv.status === "paid"
                            ? formatEurCents(inv.amountPaid, inv.currency)
                            : formatEurCents(inv.amountDue, inv.currency)}
                        </TableCell>
                        <TableCell>
                          <StatoFattura stato={inv.status} />
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            {inv.invoicePdf && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  {/* Niente export su telefono. */}
                                  {!isMobile && (
                                    <Button
                                      variant="ghost" size="icon" className="h-9 w-9 md:h-7 md:w-7"
                                      onClick={() => window.open(inv.invoicePdf!, "_blank")}
                                      aria-label={t("Scarica PDF")}
                                    >
                                      <Download className="h-3.5 w-3.5" />
                                    </Button>
                                  )}
                                </TooltipTrigger>
                                <TooltipContent>{t("Scarica PDF")}</TooltipContent>
                              </Tooltip>
                            )}
                            {inv.invoiceUrl && inv.status === "open" && (
                              <Button asChild size="sm" className="h-7 px-2 text-xs">
                                <a href={inv.invoiceUrl} target="_blank" rel="noopener noreferrer">{t("Paga ora")}</a>
                              </Button>
                            )}
                            {inv.invoiceUrl && inv.status !== "open" && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    variant="ghost" size="icon" className="h-9 w-9 md:h-7 md:w-7"
                                    onClick={() => window.open(inv.invoiceUrl!, "_blank")}
                                    aria-label={t("Apri online")}
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>{t("Apri online")}</TooltipContent>
                              </Tooltip>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TooltipProvider>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground text-center">
        {t("I pagamenti sono gestiti in modo sicuro da")}{" "}
        <a href="https://stripe.com" target="_blank" rel="noopener noreferrer" className="underline">
          {t("Stripe")}
        </a>{t(". Non memorizziamo i dati della carta di credito.")}
      </p>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   TAB 3 — CREDITI (delega a SettingsCrediti: stesso componente della pagina Crediti)
═══════════════════════════════════════════════════════════════════════════ */
function TabPortafoglio() {
  // v8.6.60 — Niente intestazione doppia: SettingsCrediti (embedded) ha già
  // l'hero card con saldo totale + KPI. L'header del tab era ridondante.
  return (
    <Suspense
      fallback={
        <Card>
          <CardContent className="py-12 flex items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </CardContent>
        </Card>
      }
    >
      <SettingsCrediti embedded />
    </Suspense>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   MAIN — Page con header + tabs
═══════════════════════════════════════════════════════════════════════════ */
/* ═══════════════════════════════════════════════════════════════════════════
   BANNER — RICARICA AUTOMATICA FALLITA (carta rifiutata)
   Il tentativo di addebito falliva in silenzio: registrato solo su
   company_auto_topup, invisibile in app. L'utente vedeva solo l'email. Qui lo
   mostriamo sulla pagina a cui l'email rimanda, con l'azione per aggiornare la
   carta (portale Stripe: la sezione "Metodo di pagamento").
═══════════════════════════════════════════════════════════════════════════ */
/** Traduce in italiano i messaggi di rifiuto piu' comuni di Stripe (in inglese). */
function localizzaMotivoRifiuto(reason: string | null): string {
  const r = (reason ?? "").toLowerCase();
  if (!r) return "la carta è stata rifiutata";
  if (r.includes("insufficient funds")) return "la carta non aveva fondi sufficienti";
  if (r.includes("expired")) return "la carta risulta scaduta";
  if (r.includes("security code") || r.includes("cvc")) return "il codice di sicurezza della carta non era corretto";
  if (r.includes("incorrect number") || r.includes("card number")) return "il numero della carta non era corretto";
  if (r.includes("do not honor") || r.includes("does not support") || r.includes("not support"))
    return "la banca ha rifiutato il pagamento";
  if (r.includes("declined")) return "la carta è stata rifiutata";
  return "la carta è stata rifiutata";
}

function AutoTopupFailureBanner() {
  const t = useT();
  const { data: failure } = useAutoTopupFailure();
  const { mutate: openPortal, isPending } = useOpenBillingPortal();

  if (!failure) return null;

  const motivo = t(localizzaMotivoRifiuto(failure.reason));
  const ultimo = failure.lastFailureAt
    ? format(new Date(failure.lastFailureAt), "d MMM yyyy 'alle' HH:mm", { locale: dateFnsCampo() })
    : null;
  const prossimo = failure.nextAttemptAt
    ? format(new Date(failure.nextAttemptAt), "d MMM yyyy", { locale: dateFnsCampo() })
    : null;

  return (
    <div
      role="alert"
      className="rounded-lg border border-rose-200 bg-rose-50 p-4 dark:border-rose-900/50 dark:bg-rose-950/30"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" aria-hidden="true" />
        <div className="flex-1 space-y-2">
          <div>
            <h3 className="font-semibold text-rose-900 dark:text-rose-100">{t("Ricarica automatica non riuscita")}</h3>
            <p className="text-sm text-rose-800 dark:text-rose-200">
              {t("Abbiamo provato ad addebitare la tua carta per ricaricare il credito, ma")} {motivo}
              {failure.failureCount > 1 ? t(" ({failureCount} tentativi)", { failureCount: String(failure.failureCount ?? "") }) : ""}.
              {ultimo ? t(" Ultimo tentativo il {ultimo}.", { ultimo: String(ultimo ?? "") }) : ""}
            </p>
            <p className="mt-1 text-sm text-rose-800 dark:text-rose-200">
              {failure.exhausted
                ? t("Abbiamo sospeso i tentativi automatici: aggiorna il metodo di pagamento per riattivarli.")
                : prossimo
                  ? t("Riproveremo automaticamente il {prossimo}. Per non aspettare, aggiorna subito la carta.", { prossimo: String(prossimo ?? "") })
                  : t("Aggiorna il metodo di pagamento per riprovare subito.")}
            </p>
          </div>
          <Button
            onClick={() => openPortal()}
            disabled={isPending}
            className="gap-1.5 bg-rose-600 hover:bg-rose-700 text-white"
          >
            {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
            {t("Aggiorna il metodo di pagamento")}
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function SettingsSubscriptionBilling() {
  const t = useT();
  const { isScopriPlan, isLoading: limitsLoading } = useSubscriptionLimits();
  const permissions = usePermissions();
  const canManagePlan = permissions.isAdmin;
  // Dal telefono l'abbonamento non si attiva, non si paga e non si rinnova:
  // solo dal computer (regola dell'utente, 25/09/2026).
  const isMobile = useIsMobile();
  const [params, setParams] = useSearchParams();
  const tabParam = params.get("tab") ?? "";
  // Chi prima accedeva solo alla pagina Crediti continua a vedere SOLO Crediti.
  const activeTab = !canManagePlan ? "portafoglio" : VALID_TABS.has(tabParam) ? tabParam : "abbonamenti";

  const setTab = (v: string) => {
    const next = new URLSearchParams(params);
    next.set("tab", v);
    setParams(next, { replace: true });
  };

  const esito = activeTab === "portafoglio" ? null
    : params.get("payment") === "cancelled" ? "Pagamento annullato: non ti è stato addebitato niente."
      : params.get("card") === "success" ? "Carta salvata. Se non la vedi ancora, ricarica la pagina tra qualche secondo."
        : params.get("card") === "cancelled" ? "Aggiunta della carta annullata: non è cambiato niente." : null;

  // Mantieni vecchia logica "Scopri" (paywall onboarding)
  const navigate = useNavigate();
  if (limitsLoading || permissions.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  // «Consultare consumi e crediti» (trasversale.10.3) negato: chi non gestisce il piano non vede il portafoglio.
  if (permissions.loadError || (!canManagePlan && (!permissions.canViewBilling || azioneNegata(permissions, "trasversale.10.3", false)))) {
    return <p role="alert">{t("Non hai i permessi per accedere a questa sezione.")}</p>;
  }

  const pianoScopri = (
      <div className="space-y-6">
        {/* Niente h1 — SettingsLayout monta già "Piano abbonamento" nell'header */}
        <p className="text-muted-foreground">{t("Stai usando il Piano Scopri gratuito.")}</p>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="h-10 w-10 rounded-full bg-slate-100 flex items-center justify-center text-xl">🔍</div>
              <div>
                <div className="font-semibold">{t("Piano Scopri")}</div>
                <div className="text-sm text-muted-foreground">{t("Gratuito · Per sempre · Nessuna carta")}</div>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="border-orange-200 bg-orange-50/50">
          <CardContent className="pt-6">
            <h3 className="font-semibold mb-1">{t("Pronto a fare sul serio?")}</h3>
            <p className="text-sm text-muted-foreground mb-4">
              {t("Commesse illimitate, fatturazione SDI, personale e magazzino. Confronta i piani e i prezzi aggiornati.")}
            </p>
            <Button className="bg-orange-600 hover:bg-orange-700" onClick={() => navigate("/prezzi")}>
              <Sparkles className="h-4 w-4 mr-1.5" />
              {t("Vedi tutti i piani")}
              <ArrowRight className="h-4 w-4 ml-1.5" />
            </Button>
          </CardContent>
        </Card>
      </div>
  );

  return (
    <div className="space-y-5">
      {/* Niente h1 — SettingsLayout monta già "Piano abbonamento" nell'header */}
      {/* Carta rifiutata sulla ricarica automatica: sopra ai tab, sempre visibile */}
      {canManagePlan && !isMobile && <AutoTopupFailureBanner />}
      {/* Di ritorno da Stripe: l'esito va detto, prima si tornava su una pagina muta. */}
      {canManagePlan && !isMobile && esito && (
        <Alert>
          <Clock className="h-4 w-4" />
          <AlertDescription>{t(esito)}</AlertDescription>
        </Alert>
      )}
      <Tabs value={activeTab} onValueChange={setTab} className="w-full">
        <TabsList className={`grid w-full max-w-md ${canManagePlan ? "grid-cols-3" : "grid-cols-1"}`}>
          {canManagePlan && <>
          <TabsTrigger value="abbonamenti" className="gap-1.5">
            <Layers className="h-3.5 w-3.5" />
            {t("Piano")}
          </TabsTrigger>
          <TabsTrigger value="pagamenti" className="gap-1.5">
            <CreditCard className="h-3.5 w-3.5" />
            {t("Pagamenti")}
          </TabsTrigger>
          </>}
          <TabsTrigger value="portafoglio" className="gap-1.5">
            <Wallet className="h-3.5 w-3.5" />
            {t("Crediti")}
          </TabsTrigger>
        </TabsList>

        {canManagePlan && <>
          <TabsContent value="abbonamenti" className="mt-5">
            {isMobile ? <AvvisoSoloDaComputer titolo={t("L'abbonamento si gestisce e si rinnova dal computer")} /> : isScopriPlan ? pianoScopri : <TabAbbonamenti />}
          </TabsContent>
          <TabsContent value="pagamenti" className="mt-5">
            {isMobile ? <AvvisoSoloDaComputer titolo={t("I pagamenti dell'abbonamento si gestiscono dal computer")} /> : <TabPagamenti />}
          </TabsContent>
        </>}
        <TabsContent value="portafoglio" className="mt-5">
          <TabPortafoglio />
        </TabsContent>
      </Tabs>
    </div>
  );
}
