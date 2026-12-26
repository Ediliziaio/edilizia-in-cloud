import { TestataScheda } from "@/components/orders/TestataScheda";
import { useMarketingEmailAccess } from "@/hooks/useMarketingEmailAccess";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { UpgradeScopriWall } from "@/components/subscription/UpgradeScopriBanner";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { BarChart3, FileText, Send, Mail } from "lucide-react";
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
  const { isScopriPlan } = useSubscriptionLimits({ includeUsageCounts: false });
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
    <div className="eic-workspace">
      <div role="alert" className="flex items-center justify-between gap-4 rounded-xl border bg-card p-4">
        <h1 className="font-bold">{t("Email Marketing")}</h1>
        <Button variant="outline" onClick={() => domainGate.retry()}>{t("Riprova")}</Button>
      </div>
    </div>
  );

  return (
    <div className="eic-workspace">
      {isMobile ? (
        <div className="mb-3"><TestataScheda titolo={t("Email Marketing")} icona={Mail} /></div>
      ) : (
      <header className="mb-3 flex min-w-0 items-center gap-2.5">
        <span className="eic-workspace-icon eic-icona-pagina"><Mail aria-hidden="true" className="size-5" /></span>
        <div className="min-w-0">
          <h1 className="text-xl font-bold leading-tight tracking-tight max-sm:text-lg">{t("Email Marketing")}</h1>
        </div>
      </header>
      )}

      <Tabs key={effectiveCompany?.id} value={schedaVisibile} onValueChange={handleTabChange} className="space-y-3">
        {/* Telefono: Campagne e Statistiche; i modelli si preparano dal computer.
            Gli avvisi stanno sotto la barra: così le schede non cambiano mai posto. */}
        <div className="eic-barra-fissa">
          <WorkspaceTabs label={t("Email Marketing")}
            selected={schedaVisibile} items={[
            { id: "campagne", label: t("Campagne"), icon: Send, disabled: !domainGate.allowed || !access.list },
            ...(isMobile || !access.list
            ? [] : [{ id: "modelli", label: t("Modelli"), icon: FileText }]),
            {
            disabled: !access.results, id: "statistiche", label: t("Statistiche"), icon: BarChart3 },
          ]} onCambia={handleTabChange} />
        </div>
        {isMobile && <p className="text-xs text-muted-foreground">{t("le campagne si creano da computer o tablet")}</p>}

        <ApiHealthBanner filter={["email_marketing"]} />

        {/* Banner riepilogo crediti — minimal, mostra alert solo se saldo basso o
            quota superata. Saldo/Speso/Ricaricato + Quota mese sono nella pagina
            dedicata Impostazioni → Crediti & Saldo (link in basso al banner). */}
        {domainGate.allowed ? <EmailCreditsBanner /> : (
          <section className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border bg-card p-4 lg:px-5">
            <Mail aria-hidden="true" className="eic-icona-vuoto max-md:hidden" />
            <div className="min-w-0 flex-1 basis-64">
              <h2 className="text-lg font-bold tracking-tight text-[color:var(--blu)] max-md:text-sm">{t("Collega il dominio email della tua azienda")}</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {isMobile ? t("Per inviare campagne serve il dominio email dell'azienda: si collega da computer o tablet") :
                  t("Per inviare campagne di email marketing devi prima collegare e verificare il tuo dominio")}
              </p>
            </div>
            {!isMobile && <Button onClick={() => navigate(effectiveCompany?.id === PLATFORM_ADMIN_COMPANY_ID ? "/admin/impostazioni/email?scheda=dominio" : "/azienda/impostazioni/dominio-email")}>
              {t("Configura il dominio email")}
            </Button>}
          </section>
        )}

        <TabsContent value="statistiche" className="mt-0">
          {access.results && <EmailStatsTab />}
        </TabsContent>

        <TabsContent value="campagne" className="mt-0">
          {domainGate.allowed && access.list && <EmailCampaignsTab />}
        </TabsContent>

        {/* Senza dominio l'azione in evidenza è collegarlo: «Nuovo modello» resta un bottone chiaro. */}
        <TabsContent value="modelli" className="mt-0">
          {access.list && <EmailTemplatesTab inSecondoPiano={!domainGate.allowed} />}
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default EmailMarketing;
