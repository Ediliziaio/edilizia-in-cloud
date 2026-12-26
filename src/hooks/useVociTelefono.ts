/**
 * Che cosa può aprire chi ha in mano il telefono: permessi, moduli del piano e modalità dell'azienda, in un posto solo.
 * Lo usano il menu «Altro», la barra in basso e il «+»: se una voce non si può aprire non compare da nessuna parte.
 */
import { useMemo } from "react";
import { useBillingMode } from "@/contexts/BillingModeContext";
import { useAuth } from "@/contexts/AuthContext";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { useSezioniSpente } from "@/hooks/useSezioni";
import { usePermissions } from "@/hooks/usePermissions";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { actionDestinationTitle, actionDestinationUrl, sidebarDestinationAccess } from "@/lib/authorization/navigationAccess";
import { canEnterHrSites } from "@/lib/authorization/hrSitesAccess";
import { isCompanyPathAvailable } from "@/lib/companyManagementMode";
import { isDemoCompanyId } from "@/lib/constants/demoCompany";
import { canAccessMediaLibrary } from "@/lib/mediaLibrary";
import { macroAreas, type NavItem } from "@/lib/sidebarConfig";
import { useGarePilot } from "@/modules/gare-appalti/useGarePilot";

/**
 * Voci nascoste SOLO sul menu app mobile (la sidebar desktop le mostra
 * comunque se l'utente ha i permessi). Richiesta utente: snellire l'app
 * mobile rimuovendo tool marketing/automazione poco usati in mobilità.
 */
const MOBILE_HIDDEN_URLS = new Set<string>([
  "/azienda/marketing/pubblicita",
  "/azienda/marketing/social",
  "/azienda/marketing/reputazione",
  "/azienda/marketing/email",
  // 2026-07-16 (richiesta utente): anche WhatsApp esce dall'app mobile,
  // insieme all'intera sezione "Automazioni & AI" (vedi MOBILE_HIDDEN_AREAS).
  "/azienda/whatsapp",
  "/azienda/agenti-ai",
  "/azienda/sms",
  // 2026-09-05: strumenti da scrivania (analisi, previsionale, contabilità,
  // authoring corsi, simulatore e report commerciali) fuori dal menu mobile.
  // «Il meno c'è, meglio è»: sul telefono resta quello che serve in cantiere
  // e in giro. La sidebar desktop non cambia.
  "/azienda/controllo-gestione",
  "/azienda/analisi-acquisti",
  "/azienda/previsionale",
  "/azienda/prima-nota",
  "/azienda/corsi",
  "/azienda/marketing/reportistica",
  // 23/11/2026 (founder): da telefono non compaiono proprio; da tablet sì. Se ci si arriva da un
  // link, la pagina dice dove trovarla (SoloDaTabletOComputer).
  "/azienda/contabilita-generale",
  "/azienda/planimetrie",
  "/azienda/fabbisogno-materiali",
]);

export function useVociTelefono() {
  const permissions = usePermissions();
  const { isModuleEnabled, isLoading: limitsLoading } = useSubscriptionLimits({ includeUsageCounts: false });
  const { mode: billingMode } = useBillingMode();
  const { isFeatureEnabled, isLoading: flagsLoading } = useFeatureFlags();
  const { effectiveCompany } = useAuth();
  const isDemoBaseline = isDemoCompanyId(effectiveCompany?.id);
  const showGarePilot = !!useGarePilot().role;
  const { urlSpento } = useSezioniSpente();
  /** Le voci consentite, con i loro indirizzi originali: `apribili` si confronta con quelli. */
  const visibili = useMemo(() => {
    return (items: NavItem[]) => {
      if (permissions.isLoading) {
        return items.filter((item) => {
          if ((item.garePilotOnly && !showGarePilot) || urlSpento(item.url)) return false;
          if (!isCompanyPathAvailable(effectiveCompany?.management_mode, item.url)) return false;
          if (MOBILE_HIDDEN_URLS.has(item.url) && !(effectiveCompany?.management_mode === "accounting" && item.url === "/azienda/prima-nota")) return false;
          if (item.url === "/azienda/contenuti-multimediali") return true;
          if (item.demoCompanyOnly && !isDemoBaseline) return false;
          if (item.featureKey === "billing_external" && billingMode !== "external") return false;
          if (item.featureKey === "billing_native" && billingMode !== "native") return false;
          if (item.featureKey && item.featureKey !== "billing_external" && item.featureKey !== "billing_native" && !isFeatureEnabled(item.featureKey)) return false;
          return true;
        });
      }
      return items.map((item) =>
        // Chi gestisce solo le sedi HR trova quelle, non l'elenco delle persone.
        item.url === "/azienda/personale" && !permissions.isAdmin && !permissions.canViewPersone ? { ...item, title: "Sedi HR e GPS" } : item,
      ).filter((item) => {
        if ((item.garePilotOnly && !showGarePilot) || urlSpento(item.url)) return false;
        if (!isCompanyPathAvailable(effectiveCompany?.management_mode, item.url)) return false;
        // Permesso per azione: `undefined` lascia decidere il permesso di sempre.
        const perAzione = sidebarDestinationAccess(item.url, permissions);
        if (perAzione === false) return false;
        if (MOBILE_HIDDEN_URLS.has(item.url) && !(effectiveCompany?.management_mode === "accounting" && item.url === "/azienda/prima-nota")) return false;
        if (item.url === "/azienda/contenuti-multimediali" && !canAccessMediaLibrary(permissions)) return false;
        if (item.demoCompanyOnly && !isDemoBaseline) return false;
        if (item.url === "/azienda/cruscotto") {
          if (!permissions.canViewCruscotto && !permissions.canViewDashboard && !permissions.canViewMarketingDashboard && !permissions.canViewCallcenterDashboard) return false;
        } else if (
          item.permissionKey &&
          perAzione !== true &&
          !(item.url === "/azienda/personale" && canEnterHrSites(permissions)) &&
          permissions[item.permissionKey as keyof typeof permissions] !== true &&
          !(item.orPermissionKey && permissions[item.orPermissionKey as keyof typeof permissions] === true)
        ) {
          return false;
        }
        if (item.moduleKey && !isModuleEnabled(item.moduleKey)) return false;
        // billing_* = billingMode + flag di piano (fatturazione/documenti),
        // come la sidebar desktop e le FeatureRoute.
        if (item.featureKey === "billing_external" && (billingMode !== "external" || !isFeatureEnabled("fatturazione"))) return false;
        if (item.featureKey === "billing_native" && (billingMode !== "native" || !isFeatureEnabled("documenti"))) return false;
        if (item.featureKey && item.featureKey !== "billing_external" && item.featureKey !== "billing_native" && !isFeatureEnabled(item.featureKey)) return false;
        return true;
      });
    };
  }, [showGarePilot, urlSpento, permissions, isModuleEnabled, billingMode, isFeatureEnabled, isDemoBaseline, effectiveCompany?.management_mode]);

  /** Come `visibili`, ma ogni voce porta alla parte che si può aprire davvero. */
  const filtra = useMemo(() => (items: NavItem[]) => {
    const voci = visibili(items);
    if (permissions.isLoading) return voci;
    return voci.map((item) => ({ ...item, url: actionDestinationUrl(item.url, permissions), title: actionDestinationTitle(item.url, item.title, permissions) }));
  }, [visibili, permissions]);

  /** Gli indirizzi delle voci di menu che questa persona vede da telefono. */
  const apribili = useMemo(() => new Set(visibili(macroAreas.flatMap((a) => a.items)).map((i) => i.url)), [visibili]);
  return { filtra, apribili, inArrivo: limitsLoading || flagsLoading };
}
