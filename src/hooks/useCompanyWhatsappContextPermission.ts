import { usePermissions } from "@/hooks/usePermissions";
import type { CompanyWhatsappContextType } from "@/components/whatsapp-locale/CompanyWhatsappAction";

export function useCompanyWhatsappContextPermission(type: CompanyWhatsappContextType) {
  const p = usePermissions();
  const permission: Record<CompanyWhatsappContextType, boolean> = {
    customer: p.canEditCustomers,
    opportunity: p.canEditMarketingOpportunities,
    appointment: !p.solaLettura &&
      (p.canEditOrders || p.canEditMarketingOpportunities),
    quote: p.canEditPreventivi,
    order: p.canEditOrders,
    supplier: p.canManageSuppliers,
    employee: p.canEditOperai || p.canEditPersone,
    team: p.canEditSettingsOrders,
  };
  const allowed = !p.isLoading && !p.solaLettura &&
    permission[type];
  return allowed;
}

