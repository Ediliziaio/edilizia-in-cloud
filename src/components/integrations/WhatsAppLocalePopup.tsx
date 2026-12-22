/**
 * Il popup della scheda «WhatsApp Locale» di Integrazioni (22/12/2026): numeri, QR e canale
 * predefinito. Prima era un pannello sempre aperto sopra la griglia. Le conversazioni restano
 * nella pagina WhatsApp Locale, che si apre anche da qui.
 */
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import CompanyWhatsappLocalePanel from "@/components/whatsapp-locale/CompanyWhatsappLocalePanel";
import type { PopupComponentProps } from "./IntegrationsCatalog";

export function WhatsAppLocalePopup({ onClose }: PopupComponentProps) {
  const navigate = useNavigate();
  const { effectiveCompany, role } = useAuth();
  const permissions = usePermissions();
  const companyId = effectiveCompany?.id;
  if (!companyId) return null;
  const vai = (indirizzo: string) => {
    onClose();
    navigate(indirizzo);
  };
  const puoChattare = permissions.canViewMarketingWhatsapp && permissions.canViewCompanyWhatsappInbox;
  return (
    <CompanyWhatsappLocalePanel
      key={companyId}
      companyId={companyId}
      compatto
      canManage={role === "company_admin" || role === "super_admin" || permissions.canEditSettingsIntegrations}
      onChat={puoChattare ? (linea) => vai(`/azienda/whatsapp-locale?tab=conversazioni&line=${encodeURIComponent(linea)}`) : undefined}
    />
  );
}
