/**
 * @file index.tsx
 * @description Hub SMS unificato — sostituisce la divisione fra
 *              /azienda/sms-marketing (campagne+contatti+template) e
 *              /azienda/sms (compose+storico+automazioni). I termini "Marketing"
 *              vs "Transazionale" creavano confusione per gli imprenditori edili.
 *              Tutto qui dentro, 7 tab logiche.
 * @date 2026-05-25
 */

import { TestataScheda } from "@/components/orders/TestataScheda";
import { useSmsMarketingAccess } from "@/hooks/useSmsMarketingAccess";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { UpgradeScopriWall } from "@/components/subscription/UpgradeScopriBanner";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { Skeleton } from "@/components/ui/skeleton";
import {
  BarChart3,
  Send,
  Megaphone,
  Zap,
  Users,
  FileText,
  History,
  MessageSquare,
} from "lucide-react";
import { useSmsProviderConfig } from "@/hooks/useSmsProviderConfig";
import { useTelnyxSetup } from "@/hooks/useTelnyxSetup";
import { useIsMobile } from "@/hooks/use-mobile";
import { AvvisoSoloDaComputer } from "@/components/mobile/SoloDaComputer";

// Componenti "Campagne" (ex sms-marketing)
import { SmsDashboard as SmsMarketingDashboard } from "@/pages/azienda/sms-marketing/components/SmsDashboard";
import { SmsCampagneList } from "@/pages/azienda/sms-marketing/components/SmsCampagneList";
import { SmsContattiList } from "@/pages/azienda/sms-marketing/components/SmsContattiList";
import { SmsTemplateList } from "@/pages/azienda/sms-marketing/components/SmsTemplateList";
import { SmsOnboarding } from "@/pages/azienda/sms-marketing/components/SmsOnboarding";
import { PlatformSmsActivationCard } from "./PlatformSmsActivationCard";
import { SmsWalletBadge } from "@/pages/azienda/sms-marketing/components/SmsWalletBadge";
import { SmsRicaricaModal } from "@/pages/azienda/sms-marketing/components/SmsRicaricaModal";
import { useSmsRicaricaEsito } from "@/hooks/useSmsWallet";
import { formatCurrency } from "@/lib/formatters";
import { Button } from "@/components/ui/button";

// Componenti "Singolo" (esistenti in questa cartella)
import { SmsCompose } from "./SmsCompose";
import { SmsHistory } from "./SmsHistory";
import { SmsAutomations } from "./SmsAutomations";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface SmsHubPageProps {
  defaultTab?: string;
  /** Area super admin: la piattaforma non paga il canone €30/mese
   *  (è il prezzo rivenduto alle aziende) → onboarding dedicato. */
  platformMode?: boolean;
}

// Mapping retro-compatibile per i vecchi tab name di sms-marketing
const TAB_ALIASES: Record<string, string> = {
  dashboard: "panoramica",
  campagne: "campagne",
  contatti: "contatti",
  template: "template",
  invio: "invia",
  storico: "storico",
  automazioni: "automazioni",
};

// Telefono: si manda un SMS e si guarda cosa è partito. Campagne, automazioni,
// contatti e modelli si preparano da computer o tablet.
const SCHEDE_TELEFONO = ["panoramica", "invia", "storico"];

export default function SmsPage({ defaultTab = "panoramica", platformMode = false }: SmsHubPageProps) {
  const t = useT();
  const access = useSmsMarketingAccess();
  const [params] = useSearchParams();
  // «?tab=» arriva dai vecchi indirizzi /sms-marketing/…: prima apriva sempre la Panoramica.
  const initial = TAB_ALIASES[params.get("tab") ?? ""] ?? TAB_ALIASES[defaultTab] ?? defaultTab;
  const [activeTab, setActiveTab] = useState(initial);
  const isMobile = useIsMobile();
  const tabAllowed = (tab: string) => tab === "invia" ? access.send : tab === "panoramica" || tab === "storico" ? access.results : tab === "automazioni" ? access.native : access.readSources;
  const fallback = access.results ? "panoramica" : access.send ? "invia" : "campagne";
  const desiredTab = isMobile && !SCHEDE_TELEFONO.includes(activeTab) ? fallback : activeTab;
  const schedaVisibile = tabAllowed(desiredTab) ? desiredTab : fallback;
  const [ricaricaOpen, setRicaricaOpen] = useState(false);
  const esitoRicarica = params.get("ricarica");
  const sessionId = params.get("session_id");
  const sessioneValida = esitoRicarica === "in_attesa" && sessionId && /^cs_(test|live)_[a-zA-Z0-9_]+$/.test(sessionId);
  const ricevuta = useSmsRicaricaEsito(access.native && sessioneValida ? sessionId : null);
  const { isScopriPlan } = useSubscriptionLimits({ includeUsageCounts: false });

  const { config, isLoading: isLoadingConfig } = useSmsProviderConfig();
  const { isOnboardingCompleto, isLoading: isLoadingTelnyx } = useTelnyxSetup();
  const onboardingOk = config?.onboarding_completato || isOnboardingCompleto;

  if (access.loading || isLoadingConfig || isLoadingTelnyx) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (isScopriPlan) return <UpgradeScopriWall type="marketing" inline />;

  return (
    <div className="eic-workspace space-y-3">
      {/* Testata: icona, titolo e credito. */}
      {isMobile ? (
        <TestataScheda titolo="SMS" icona={MessageSquare} />
      ) : (
      <header className="flex flex-wrap items-center justify-between gap-3 max-md:gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="eic-workspace-icon eic-icona-pagina"><MessageSquare aria-hidden="true" className="size-5" /></span>
          <h1 className="text-xl font-bold leading-tight tracking-tight max-md:text-lg">SMS</h1>
        </div>
        {access.native && onboardingOk && <SmsWalletBadge onRicarica={() => setRicaricaOpen(true)} />}
      </header>
      )}

      {access.native && esitoRicarica === "annullata" && (
        <div role="status" className="rounded-xl border bg-card p-3 text-sm">{t("Pagamento annullato. Puoi avviare un’altra ricarica.")}</div>
      )}
      {access.native && sessioneValida && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3 text-sm">
          {ricevuta.data ? (
            <span><strong>{t("Crediti accreditati.")}</strong> {t("{importo} aggiunti al portafoglio SMS.", { importo: formatCurrency(ricevuta.data.credit_cents / 100) })}</span>
          ) : (
            <>
              <span>
                {ricevuta.isError ? t("Impossibile verificare l’accredito.") : t("Pagamento in verifica. L’accredito risulterà qui appena registrato.")}
              </span>
              <Button size="sm" variant="outline" disabled={ricevuta.isFetching} onClick={() => void ricevuta.refetch()}>
                {t("Verifica accredito")}
              </Button>
            </>
          )}
        </div>
      )}

      {/* Onboarding bloccante: se manca Telnyx, mostra solo l'onboarding.
          In platformMode (super admin) niente paywall €30/mese. */}
      {!onboardingOk && access.native ? (
        isMobile ? (
          // Telefono: il numero (acquisto e verifica) si attiva da computer o tablet.
          <AvvisoSoloDaComputer titolo={t("Il numero SMS si attiva da computer o tablet")} />
        ) : platformMode ? (
          <PlatformSmsActivationCard />
        ) : (
          <SmsOnboarding onCompleted={() => { /* react-query si invalida automaticamente */ }} />
        )
      ) : (
        <Tabs value={schedaVisibile} onValueChange={setActiveTab}>
          {/* Sette voci: sul tablet la barra perde le icone e resta su una riga (eic-barra-fitta). */}
          <div className="eic-barra-fissa eic-barra-fitta mb-3">
            <WorkspaceTabs label="SMS" selected={schedaVisibile} items={[
              { id: "panoramica", label: t("Panoramica"), icon: BarChart3 },
              { id: "invia", label: t("Invia ora"), icon: Send },
              { id: "campagne", label: t("Campagne"), icon: Megaphone },
              { id: "automazioni", label: t("Automazioni"), icon: Zap },
              { id: "contatti", label: t("Contatti"), icon: Users },
              { id: "template", label: t("Template"), icon: FileText },
              { id: "storico", label: t("Storico"), icon: History },
            ].filter((voce) => tabAllowed(voce.id) && (!isMobile || SCHEDE_TELEFONO.includes(voce.id)))} onCambia={setActiveTab} />
          </div>
          {isMobile && access.native && <div className="mb-3"><SmsWalletBadge onRicarica={() => setRicaricaOpen(true)} /></div>}

          {tabAllowed("panoramica") && <TabsContent value="panoramica" className="mt-0">
            <SmsMarketingDashboard onRicarica={access.native ? () => setRicaricaOpen(true) : undefined} />
          </TabsContent>}

          {tabAllowed("invia") && <TabsContent value="invia" className="mt-0">
            <div className="max-w-lg">
              <SmsCompose />
            </div>
          </TabsContent>}

          {tabAllowed("campagne") && <TabsContent value="campagne" className="mt-0">
            <SmsCampagneList />
          </TabsContent>}

          {tabAllowed("automazioni") && <TabsContent value="automazioni" className="mt-0">
            <SmsAutomations />
          </TabsContent>}

          {tabAllowed("contatti") && <TabsContent value="contatti" className="mt-0">
            <SmsContattiList />
          </TabsContent>}

          {tabAllowed("template") && <TabsContent value="template" className="mt-0">
            <SmsTemplateList />
          </TabsContent>}

          {tabAllowed("storico") && <TabsContent value="storico" className="mt-0">
            <SmsHistory />
          </TabsContent>}
        </Tabs>
      )}

      {access.native && <SmsRicaricaModal open={ricaricaOpen} onOpenChange={setRicaricaOpen} />}
    </div>
  );
}
