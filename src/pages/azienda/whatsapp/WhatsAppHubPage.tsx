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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  if (isMobile) {
    return (
      <div className="space-y-3">
        <h1 className="text-lg font-bold">{isAdminContext ? t("WhatsApp Marketing") : "WhatsApp"}</h1>
        {!isAdminContext && <CareInbox />}
        <AvvisoSoloDaComputer titolo={t("Numeri, regia AI, modelli e invii WhatsApp si impostano da computer o tablet")} />
      </div>
    );
  }

  // Testata come nelle altre pagine: titolo e schede. Via la card bianca che
  // conteneva tutta la pagina (doppio margine), il bollino «WhatsApp Business»,
  // le due righe di spiegazione e i tre riquadri «Marketing umano / Cantieri
  // con AI / Notifiche e ticket», che sembravano bottoni ma non lo erano e a
  // 1024 andavano a capo. Il nome è «WhatsApp», come nel menu e sul telefono.
  return (
    <div>
      <Tabs value={tab} onValueChange={onChangeTab} className="w-full">
        <h1 className="mb-4 text-xl font-bold tracking-tight">{isAdminContext ? t("WhatsApp Marketing") : "WhatsApp"}</h1>
        {/* Schede larghe quanto il testo (erano colonne uguali su 768px). */}
        <TabsList className="mb-4 flex h-auto flex-wrap justify-start">
          {/* Parole di tutti i giorni (09/10/2026): «Modelli» e «Invii di massa» al posto di «Template» e «Broadcast».
              Gli indirizzi (?tab=template, ?tab=broadcast) non cambiano. */}
          <TabsTrigger value="numeri">{t("Numeri")}</TabsTrigger>
          {!isAdminContext && <TabsTrigger value="assistenza">Assistenza clienti</TabsTrigger>}
          {!isAdminContext && <TabsTrigger value="regia" title={t("Regia operativa dei cantieri")}>{t("Regia")}</TabsTrigger>}
          {!isAdminContext && <TabsTrigger value="automazioni">{t("Automazioni")}</TabsTrigger>}
          {!isAdminContext && <TabsTrigger value="attivita">{t("Attività AI")}</TabsTrigger>}
          <TabsTrigger value="template">{t("Modelli")}</TabsTrigger>
          <TabsTrigger value="broadcast">{t("Invii di massa")}</TabsTrigger>
          {!isAdminContext && <TabsTrigger value="notifiche">{t("Notifiche")}</TabsTrigger>}
        </TabsList>

        {!isAdminContext && <TabsContent value="assistenza"><CareInbox /></TabsContent>}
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
