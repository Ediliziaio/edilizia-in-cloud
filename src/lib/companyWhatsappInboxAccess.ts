import type { CompanyWaStatus } from '@/hooks/useCompanyWhatsappLocale';
import type { Permissions } from '@/hooks/usePermissions';
/** Global conversations use the dedicated company scope, never aggregate CRM rights. */
export function companyWhatsappInboxAccess(
  companyId: string | null | undefined,
  status: CompanyWaStatus | undefined,
  permissions: Pick<Permissions, 'isLoading' | 'solaLettura' | 'canViewCompanyWhatsappInbox' | 'canSendCompanyWhatsapp'>,
) {
  const canRead = !!companyId && companyId !== '00000000-0000-0000-0000-000000000001' &&
    !permissions.isLoading && permissions.canViewCompanyWhatsappInbox &&
    !status?.record_only && !!(status?.enabled || status?.history_allowed);
  return {
    canRead,
    canSend: canRead && !permissions.solaLettura && permissions.canSendCompanyWhatsapp &&
      !!status?.enabled && !status.suspended,
  };
}
