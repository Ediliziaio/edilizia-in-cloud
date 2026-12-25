/**
 * SettingsCredits — Crediti & saldo.
 *
 * Il credito in euro è uno solo (company_credit_pool dal 07/09/2026): AI, email e WhatsApp attingono tutti da lì,
 * i render si comprano a pacchetti a parte. La pagina mostra il saldo, la ricarica (anche automatica), come si
 * usano i crediti, lo storico e il consumo dell'AI per persona.
 *
 * 09/10/2026: una testata sola (il titolo lo mette il layout delle impostazioni, il saldo sta nel riquadro) e una
 * sola frase per i servizi bloccati, anche dentro Piano abbonamento → Crediti. Nel menu «Ricarica» restano due voci:
 * «Agenti AI» e «WhatsApp» facevano pagare un prodotto Stripe che accredita lo specchio non più letto (vedi
 * stripe-webhook, `ai_credits`/`whatsapp_credits`): chi pagasse da lì non riceverebbe credito. Il webhook non è
 * cambiato; la correzione (far passare quei prodotti da `pool_ricarica`) è un lavoro a parte.
 *
 * 22/12/2026: ogni saldo una volta sola. L'autonomia si calcola su tutto quello che esce dal portafoglio, non più
 * sulle sole email, e il grafico delle sole email lascia il posto a quello di tutti i servizi.
 */

import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { formatEur } from "@/modules/ai-agents/lib/creditCalculator";
import { useWallets, type WalletType } from "@/hooks/credits/useWallets";
import { WalletCard } from "@/components/credits/WalletCard";
import { SmsWalletCard } from "@/components/credits/SmsWalletCard";
import { RechargeDialog } from "@/components/credits/RechargeDialog";
import { UnifiedAutoTopupCard } from "@/components/credits/UnifiedAutoTopupCard";
import { ConsumptionByService } from "@/components/credits/ConsumptionByService";
import { CreditsHistory } from "@/components/credits/CreditsHistory";
import { EmailQuotaWidget } from "@/components/email-marketing/EmailQuotaWidget";
import TeamAIUsage from "@/components/credits/TeamAIUsage";
import { DebitoAiAlert } from "@/components/credits/DebitoAiAlert";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import {
  Wallet, AlertTriangle, TrendingDown, Clock, Bot, Plus, Sparkles,
} from "lucide-react";
import { autonomiaCredito, FINESTRA_AUTONOMIA } from "@/lib/crediti/portafoglio";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { subDays } from "date-fns";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const LOW_BALANCE_THRESHOLD = 5;

/**
 * @prop embedded — Se true la pagina è dentro Piano abbonamento → Crediti: cambia solo l'elenco in fondo
 *                  (voci chiuse invece di schede), la testata non c'è in nessuno dei due casi.
 */
interface SettingsCreditsProps {
  embedded?: boolean;
}

export default function SettingsCredits({ embedded = false }: SettingsCreditsProps = {}) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const [searchParams] = useSearchParams();
  // v8.8 — auto-ricarica spostata in alto come card unica (UnifiedAutoTopupCard):
  // i Tabs gestiscono solo storico e consumo AI team.
  const [activeTab, setActiveTab] = useState<"team_ai" | "storico">("storico");
  const { wallets, totalBalanceEur, hasBlocked, isLoading, isError, refetch } = useWallets();
  const [adesso] = useState(() => Date.now());

  // Dialog state per ricarica
  const [rechargeWallet, setRechargeWallet] = useState<WalletType | null>(null);

  // Toast su success/cancel pagamento
  useEffect(() => {
    const payment = searchParams.get("payment");
    if (payment === "success") {
      toast.success(t("Pagamento completato! I crediti verranno accreditati a breve."));
    } else if (payment === "cancelled") {
      toast.info(t("Pagamento annullato."));
    }
  }, [searchParams, t]);

  // Tutto quello che è uscito dal portafoglio nelle ultime due settimane: da qui l'autonomia.
  const { data: uscite } = useQuery({
    queryKey: ["credits-uscite-14g", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("company_credit_pool_ledger")
        .select("amount_eur, created_at")
        .eq("company_id", companyId!)
        .eq("direction", "out")
        .gte("created_at", subDays(new Date(), FINESTRA_AUTONOMIA).toISOString())
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!companyId,
  });

  const emailWallet = wallets.find((w) => w.type === "email");
  const autonomia = uscite ? autonomiaCredito(totalBalanceEur, uscite, adesso) : undefined;
  const inclusi = emailWallet?.freeBalance ?? 0;
  // Ricaricato a zero ma crediti del piano ancora disponibili: l'AI va avanti, non «è tutto fermo».
  const vannoGliInclusi = hasBlocked && inclusi > 0 && !emailWallet?.aiFerma;

  // Wallets con saldo basso (non bloccati)
  const lowWallets = wallets.filter(
    (w) =>
      w.currency === "eur" &&
      w.balance > 0 &&
      w.balance < LOW_BALANCE_THRESHOLD &&
      !w.blocked,
  );

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-48" />
          <Skeleton className="h-48" />
          <Skeleton className="h-48" />
          <Skeleton className="h-48" />
        </div>
      </div>
    );
  }

  // Un errore di lettura non è un saldo a zero.
  if (isError) {
    return (
      <Card>
        <CardContent role="alert" className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
          {t("Non riusciamo a leggere il saldo. I tuoi crediti non cambiano.")}
          <Button size="sm" variant="outline" onClick={refetch}>{t("Riprova")}</Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Niente testata: il titolo della pagina lo mette già il layout delle impostazioni (un solo h1) e il saldo
          sta nel riquadro qui sotto. Una sola frase per i servizi bloccati, sia qui sia dentro Piano abbonamento. */}
      {emailWallet?.welcomeAI && (
        <Alert><AlertDescription>
          {(emailWallet.freeBalance ?? 0) > 0
            ? t("Il credito di benvenuto è riservato all’AI e separato dalle ricariche aziendali.")
            : t("Credito di benvenuto esaurito. I tuoi documenti e le funzioni manuali restano disponibili.")}
        </AlertDescription></Alert>
      )}
      {vannoGliInclusi && !emailWallet?.welcomeAI && (
        <Alert className="border-orange-300 bg-orange-50/50 dark:border-orange-900/50 dark:bg-orange-950/20">
          <AlertTriangle className="h-4 w-4 text-orange-600" />
          <AlertDescription className="text-orange-900 dark:text-orange-200">
            {t("Le ricariche sono finite. L'AI continua con i {inclusi} inclusi nel piano; email e WhatsApp a consumo restano fermi finché non ricarichi.", { inclusi: formatEur(inclusi) })}
          </AlertDescription>
        </Alert>
      )}
      {hasBlocked && !vannoGliInclusi && !emailWallet?.welcomeAI && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>
            <strong>{t("Uno o più servizi sono fermi")}</strong> {t("per saldo insufficiente. Ricarica i crediti per farli ripartire.")}
          </AlertDescription>
        </Alert>
      )}

      {!hasBlocked && lowWallets.length > 0 && (
        <Alert className="border-orange-300 bg-orange-50/50 dark:border-orange-900/50 dark:bg-orange-950/20">
          <TrendingDown className="h-4 w-4 text-orange-600" />
          <AlertDescription className="text-orange-900 dark:text-orange-200">
            <strong>{t("Saldo in esaurimento")}</strong>{" "}
            {t("su {servizi}. Ricarica prima che i servizi vengano sospesi.", { servizi: lowWallets.map((w) => t(w.label)).join(", ") })}
          </AlertDescription>
        </Alert>
      )}

      {/* AI fatta a credito finito: si scala alla prossima ricarica (16/11/2026). */}
      <DebitoAiAlert companyId={companyId} />

      <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 p-4">
              <div className="min-w-0">
                <p className="text-sm text-muted-foreground">{t("Saldo ricaricato")}</p>
                <p className="text-xl font-semibold tabular-nums">{formatEur(totalBalanceEur)}</p>
                <p className="text-xs text-muted-foreground">
                  {t("Vale per AI, email e WhatsApp e non scade.")}{" "}
                  {autonomia === null ? t("Nessuna spesa negli ultimi 14 giorni.")
                    : autonomia && totalBalanceEur > 0 ? (
                      <span className={autonomia.giorni < 7 ? "font-medium text-destructive" : undefined}>
                        {autonomia.giorni > 90 ? t("Al ritmo di oggi dura più di 3 mesi")
                          : autonomia.giorni < 1.5 ? t("Al ritmo di oggi dura circa un giorno")
                            : t("Al ritmo di oggi dura circa {n} giorni", { n: Math.round(autonomia.giorni) })}
                        {autonomia.giorni <= 90 && <> ({t("{importo} al giorno", { importo: formatEur(autonomia.alGiorno) })})</>}.
                      </span>
                    ) : null}
                </p>
                {emailWallet && (
                  <p className="text-xs text-muted-foreground">
                    {t("Finora: speso {speso}, ricevuto {ricevuto} fra ricariche e bonus.", { speso: formatEur(emailWallet.spent), ricevuto: formatEur(emailWallet.recharged) })}
                  </p>
                )}
              </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button className="gap-2">
                  <Plus className="h-4 w-4" /> {t("Ricarica")}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {/* Il credito è uno solo: AI, email e WhatsApp si ricaricano da qui. I render hanno i loro pacchetti. */}
                <DropdownMenuItem onClick={() => setRechargeWallet("email")}>
                  <Wallet className="mr-2 h-4 w-4 text-violet-600" /> {t("Crediti (AI, email, WhatsApp)")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setRechargeWallet("render")}>
                  <Sparkles className="mr-2 h-4 w-4 text-pink-600" /> {t("Render AI (pacchetti)")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </CardContent>
        </Card>

      {/* Gli altri saldi: la quota AI del piano, i render a pacchetti, gli SMS. */}
      <section>
        <h2 className="mb-2 text-sm font-semibold">{t("Saldo per servizio")}</h2>
        <div className="grid grid-cols-1 gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr))]">
          {wallets.filter((w) => w.currency === "count" || (w.freeGranted ?? 0) > 0).map((w) => (
            <WalletCard
              key={w.type}
              wallet={w}
              lowBalanceThreshold={LOW_BALANCE_THRESHOLD}
              onRecharge={w.currency === "count" ? () => setRechargeWallet(w.type) : undefined}
            />
          ))}
          <SmsWalletCard />
        </div>
      </section>

      <EmailQuotaWidget />

      <UnifiedAutoTopupCard onRecharge={() => setRechargeWallet("email")} />

      <ConsumptionByService />

      {/* ─── Sezioni aggiuntive ──────────────────────────────────────────────
          v8.6.61 — In embedded mode (dashboard abbonamento), niente doppio
          livello di tab nested: usiamo Accordion stacked. Standalone tiene i
          Tabs storici per chi naviga direttamente a /crediti. */}
      {embedded ? (
        <Accordion type="multiple" className="space-y-2">
          <AccordionItem value="storico" className="border rounded-lg px-4">
            <AccordionTrigger className="text-sm font-semibold hover:no-underline">
              <span className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-muted-foreground" />
                {t("Storico transazioni")}
                <span className="text-xs font-normal text-muted-foreground">
                  {t("Filtra per servizio, tipo e data")}
                </span>
              </span>
            </AccordionTrigger>
            <AccordionContent className="pt-2 pb-4">
              <CreditsHistory />
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="team_ai" className="border rounded-lg px-4">
            <AccordionTrigger className="text-sm font-semibold hover:no-underline">
              <span className="flex items-center gap-2">
                <Bot className="h-4 w-4 text-muted-foreground" />
                {t("Consumo AI per persona")}
                <span className="text-xs font-normal text-muted-foreground">
                  {t("Chi usa di più")}
                </span>
              </span>
            </AccordionTrigger>
            <AccordionContent className="pt-2 pb-4">
              <TeamAIUsage />
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      ) : (
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)}>
          <TabsList className="h-auto flex-wrap gap-1">
            <TabsTrigger value="storico" className="gap-1.5">
              <Clock className="h-4 w-4" /> {t("Storico")}
            </TabsTrigger>
            <TabsTrigger value="team_ai" className="gap-1.5">
              <Bot className="h-4 w-4" /> {t("Consumo AI per persona")}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="team_ai" className="space-y-4 mt-4">
            <TeamAIUsage />
          </TabsContent>

          <TabsContent value="storico" className="mt-4">
            <CreditsHistory />
          </TabsContent>
        </Tabs>
      )}

      {/* ── Dialog Ricarica ──────────────────────────────────────────── */}
      {rechargeWallet && (
        <RechargeDialog
          open={!!rechargeWallet}
          onOpenChange={(v) => !v && setRechargeWallet(null)}
          walletType={rechargeWallet}
        />
      )}
    </div>
  );
}
