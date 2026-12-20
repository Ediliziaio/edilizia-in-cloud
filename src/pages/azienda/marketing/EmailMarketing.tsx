import { useMarketingEmailAccess } from "@/hooks/useMarketingEmailAccess";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { UpgradeScopriWall } from "@/components/subscription/UpgradeScopriBanner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BarChart3, FileText, Send } from "lucide-react";
import { EmailStatsTab } from "@/components/email-marketing/EmailStatsTab";
import { EmailCampaignsTab } from "@/components/email-marketing/EmailCampaignsTab";
import { EmailTemplatesTab } from "@/components/email-marketing/EmailTemplatesTab";
import { EmailCreditsBanner } from "@/components/email-marketing/EmailCreditsBanner";
import { ApiHealthBanner } from "@/components/marketing/ApiHealthBanner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useMarketingDomainGate } from "@/hooks/useMarketingDomainGate";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const EmailMarketing = () => {
  const t = useT();
  const access = useMarketingEmailAccess();
  const navigate = useNavigate();
  const { effectiveCompany } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  // Default = "campagne" (primo tab): all'apertura si atterra sulla lista
  // campagne, non sulle statistiche (ora ultimo tab, dopo Modelli).
  const activeTab = requestedTab === "modelli" || requestedTab === "statistiche" ? requestedTab : "campagne";
  const { isScopriPlan } = useSubscriptionLimits();
  const domainGate = useMarketingDomainGate();
  const isMobile = useIsMobile();
  const candidate = !domainGate.allowed
    ? isMobile || activeTab === "statistiche" ? "statistiche" : "modelli"
    : isMobile && activeTab === "modelli" ? "campagne" : activeTab;
  const schedaVisibile = candidate === "statistiche"
    ? (access.results ? candidate : "campagne")
    : (access.list ? candidate : "statistiche");

  const handleTabChange = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value === "campagne") next.delete("tab");
    else next.set("tab", value);
    setSearchParams(next);
  };

  if (access.loading) return <p>{t("Caricamento...")}</p>;
  if (!access.list && !access.results) return <p>{t("Accesso negato")}</p>;

  if (isScopriPlan) return <UpgradeScopriWall type="marketing" inline />;

  // Gate dominio proprio: senza un dominio email verificato l'azienda non
  // può fare email marketing (stessa policy del server, che resta autorità).
  if (domainGate.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }
  if (domainGate.isError) return (
    <div role="alert" className="flex items-center justify-between gap-4 rounded-lg border p-4">
      <h1>{t("Email Marketing")}</h1>
      <Button variant="outline" onClick={() => domainGate.retry()}>{t("Riprova")}</Button>
    </div>
  );

  return (
    <div className="space-y-6 max-sm:space-y-3">
      <ApiHealthBanner filter={["email_marketing"]} />

      {/* Solo il titolo, come sul telefono e nelle altre pagine: da tablet
          c'erano un riquadro sfumato, l'icona e un sottotitolo che ripeteva
          le schede qui sotto. */}
      <div>
        <h1 className="text-xl font-bold leading-tight tracking-tight text-foreground max-sm:text-lg">{t("Email Marketing")}</h1>
        <p className="text-[11px] text-muted-foreground sm:hidden">{t("le campagne si creano da computer o tablet")}</p>
      </div>

      {/* Banner riepilogo crediti — minimal, mostra alert solo se saldo basso o
          quota superata. Saldo/Speso/Ricaricato + Quota mese sono nella pagina
          dedicata Impostazioni → Crediti & Saldo (link in basso al banner). */}
      {domainGate.allowed ? <EmailCreditsBanner /> : (
        <section className="flex flex-wrap items-center gap-4 rounded-xl border border-orange-200 bg-orange-50/50 p-4 dark:bg-orange-950/20">
          <div className="min-w-0 flex-1 basis-64">
            <h2 className="font-semibold">{t("Collega il dominio email della tua azienda")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {isMobile ? t("Per inviare campagne serve il dominio email dell'azienda: si collega da computer o tablet") :
                t("Per inviare campagne di email marketing devi prima collegare e verificare il tuo dominio")}
            </p>
          </div>
          {!isMobile && <Button onClick={() => navigate(effectiveCompany?.id === PLATFORM_ADMIN_COMPANY_ID ? "/admin/impostazioni/email?scheda=dominio" : "/azienda/impostazioni/dominio-email")}>
            {t("Configura il dominio email")}
          </Button>}
        </section>
      )}

      <Tabs key={effectiveCompany?.id} value={schedaVisibile} onValueChange={handleTabChange}>
        {/* Telefono: Campagne e Statistiche; i modelli si preparano dal computer.
            Da tablet le schede standard dell'app: prima stavano in una card con
            ombra e la scheda attiva era arancione, diversa da ogni altra pagina. */}
        <TabsList className="gap-1 max-sm:h-auto max-sm:w-full max-sm:rounded-xl max-sm:border max-sm:bg-card max-sm:p-1">
          <TabsTrigger disabled={!domainGate.allowed || !access.list}
            value="campagne" className="gap-1.5 max-sm:flex-1 max-sm:data-[state=active]:bg-orange-50 max-sm:data-[state=active]:text-orange-700 max-sm:dark:data-[state=active]:bg-orange-950/50 max-sm:dark:data-[state=active]:text-orange-300">
            <Send className="h-4 w-4 max-sm:hidden" />
            {t("Campagne")}
          </TabsTrigger>
          <TabsTrigger
            disabled={!access.list}
            value="modelli" className="gap-1.5 max-sm:hidden">
            <FileText className="h-4 w-4" />
            {t("Modelli")}
          </TabsTrigger>
          <TabsTrigger
            disabled={!access.results}
            value="statistiche" className="gap-1.5 max-sm:flex-1 max-sm:data-[state=active]:bg-orange-50 max-sm:data-[state=active]:text-orange-700 max-sm:dark:data-[state=active]:bg-orange-950/50 max-sm:dark:data-[state=active]:text-orange-300">
            <BarChart3 className="h-4 w-4 max-sm:hidden" />
            {t("Statistiche")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="statistiche">
          {access.results && <EmailStatsTab />}
        </TabsContent>

        <TabsContent value="campagne">
          {domainGate.allowed && access.list && <EmailCampaignsTab />}
        </TabsContent>

        <TabsContent value="modelli">
          {access.list && <EmailTemplatesTab />}
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default EmailMarketing;
