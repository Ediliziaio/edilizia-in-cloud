import { TestataScheda } from "@/components/orders/TestataScheda";
import { useWhatsAppAccess } from "@/hooks/useWhatsAppAccess";
import { LinkWhatsAppPersonale } from "@/components/hr/LinkWhatsAppPersonale";
// MP04 + MP-FINAL — Hub WhatsApp con sub-tabs (Numeri/Template/Broadcast/Notifiche).
//
// Variante ADMIN MARKETING (/admin/marketing/whatsapp): mostra SOLO la parte
// marketing (Numeri, Template, Broadcast). "Regia operativa" (cantieri con AI)
// e "Notifiche" (ticket/cantieri) sono strumenti operativi per-azienda, fuori
// scope nell'area marketing del superadmin — richiesta esplicita di Florin.
// Il tenant (/azienda/whatsapp) resta invariato con tutti e 5 i tab.

import { CareInbox } from "@/components/whatsapp/CustomerCareDesk";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { Activity, Bell, Bot, FileText, Headset, Megaphone, Smartphone, Sparkles } from "lucide-react";
import { WhatsAppSegno } from "@/components/integrations/brand-logos";
import { WhatsAppMultiNumeroTab } from "@/components/whatsapp-multi/WhatsAppMultiNumeroTab";
import TemplatesPage from "./TemplatesPage";
import NotificheConfigPage from "./NotificheConfigPage";
import BroadcastListPage from "./BroadcastListPage";
import OperationalControlPage from "./OperationalControlPage";
import AutomazioniBotPage from "./AutomazioniBotPage";
import AttivitaAiWhatsApp from "@/components/whatsapp/AttivitaAiWhatsApp";
import { useSearchParams } from "react-router-dom";
import { useWhatsAppBase } from "./useWhatsAppBase";
import { useIsMobile } from "@/hooks/use-mobile";
import { AvvisoSoloDaComputer } from "@/components/mobile/SoloDaComputer";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const ALL_TABS = ["numeri", "assistenza", "regia", "automazioni", "attivita", "template", "broadcast", "notifiche"] as const;
const MARKETING_TABS = ["numeri", "template", "broadcast"] as const;
type WhatsAppHubTab = typeof ALL_TABS[number];

export default function WhatsAppHubPage() {
  const t = useT();
  const access = useWhatsAppAccess();
  const [params, setParams] = useSearchParams();
  const { isAdminContext } = useWhatsAppBase();
  const validTabs: readonly WhatsAppHubTab[] = isAdminContext ? MARKETING_TABS : ALL_TABS;

  const normalizeTab = (value: string | null): WhatsAppHubTab =>
    validTabs.includes(value as WhatsAppHubTab) ? (value as WhatsAppHubTab) : "numeri";
  const tab = normalizeTab(params.get("tab"));

  const onChangeTab = (value: string) => {
    const next = new URLSearchParams(params);
    next.set("tab", normalizeTab(value));
    setParams(next, { replace: true });
  };

  // Telefono: tutto l'hub è impostazione (collegare i numeri, regia di Silvio,
  // modelli Meta, invii di massa, notifiche) e si fa da computer o tablet.
  // Le conversazioni si leggono e si rispondono dal CRM, dove stanno.
  const isMobile = useIsMobile();
  const titolo = isAdminContext ? t("WhatsApp Marketing") : "WhatsApp";
  const testata = isMobile ? <TestataScheda titolo={titolo} icona={WhatsAppSegno} classeIcona="eic-icona-whatsapp" /> : (
    <header className="flex min-w-0 items-center gap-2.5">
      <span className="eic-workspace-icon eic-icona-pagina eic-icona-whatsapp"><WhatsAppSegno /></span>
      <h1 className="text-xl font-bold leading-tight tracking-tight max-md:text-lg">{titolo}</h1>
    </header>
  );
  if (isMobile) {
    const regia = !isAdminContext && access.read && tab === "regia";
    return (
      <div className="eic-workspace space-y-3">
        {testata}
        {!isAdminContext && access.read ? (
          <Tabs value={regia ? "regia" : "assistenza"} onValueChange={onChangeTab}>
            <WorkspaceTabs label="WhatsApp" selected={regia ? "regia" : "assistenza"} onCambia={onChangeTab}
              items={[
                { id: "assistenza", label: t("Assistenza"), icon: Headset },
                { id: "regia", label: t("Regia"), icon: Activity },
              ]} />
            <TabsContent value="assistenza"><CareInbox /></TabsContent>
            <TabsContent value="regia"><OperationalControlPage /></TabsContent>
          </Tabs>
        ) : !isAdminContext && <CareInbox />}
        {!regia && <AvvisoSoloDaComputer titolo={t("Numeri, modelli e invii WhatsApp si impostano da computer o tablet")} />}
      </div>
    );
  }

  // Parole di tutti i giorni (09/10/2026): «Modelli» e «Invii di massa» al posto di «Template» e
  // «Broadcast». Gli indirizzi (?tab=template, ?tab=broadcast) non cambiano.
  const voci = [
    { id: "numeri", label: t("Numeri"), icon: Smartphone },
    { id: "assistenza", label: t("Assistenza clienti"), icon: Headset },
    { id: "regia", label: t("Regia"), title: t("Regia operativa dei cantieri"), icon: Activity },
    { id: "automazioni", label: t("Automazioni"), icon: Bot },
    { id: "attivita", label: t("Attività AI"), icon: Sparkles },
    { id: "template", label: t("Modelli"), icon: FileText },
    { id: "broadcast", label: t("Invii di massa"), icon: Megaphone },
    { id: "notifiche", label: t("Notifiche"), icon: Bell },
  ].filter((voce) => validTabs.includes(voce.id as WhatsAppHubTab));

  return (
    <div className="eic-workspace space-y-3">
      {testata}
      <Tabs value={tab} onValueChange={onChangeTab} className="w-full">
        <div className="eic-barra-fissa eic-barra-fitta mb-3">
          <WorkspaceTabs label="WhatsApp" selected={tab} items={voci} onCambia={onChangeTab} />
        </div>

        {!isAdminContext && <TabsContent value="assistenza" className="mt-0"><CareInbox /></TabsContent>}
        <TabsContent value="numeri" className="mt-0">
          <fieldset disabled={!isAdminContext && !access.configure}><WhatsAppMultiNumeroTab /></fieldset>
          {!isAdminContext && <LinkWhatsAppPersonale />}
        </TabsContent>
        {!isAdminContext && (
          <TabsContent value="regia" className="mt-0">
            <OperationalControlPage />
          </TabsContent>
        )}
        {!isAdminContext && (
          <TabsContent value="automazioni" className="mt-0">
            <AutomazioniBotPage />
          </TabsContent>
        )}
        {!isAdminContext && (
          <TabsContent value="attivita" className="mt-0">
            <AttivitaAiWhatsApp />
          </TabsContent>
        )}
        <TabsContent value="template" className="mt-0">
          <fieldset disabled={!isAdminContext && !access.configure}><TemplatesPage /></fieldset>
        </TabsContent>
        <TabsContent value="broadcast" className="mt-0">
          <BroadcastListPage nelHub />
        </TabsContent>
        {!isAdminContext && (
          <TabsContent value="notifiche" className="mt-0">
            <NotificheConfigPage />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
