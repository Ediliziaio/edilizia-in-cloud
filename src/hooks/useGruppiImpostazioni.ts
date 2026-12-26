/** I gruppi del menu delle impostazioni con le sole voci che l'utente può aprire (piano, permessi, telefono, modo di gestione). */
import { useMemo } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePermissions } from "@/hooks/usePermissions";
import { useSezioniSpente } from "@/hooks/useSezioni";
import { useStatoPiano } from "@/hooks/useStatoPiano";
import { isCompanyPathAvailable } from "@/lib/companyManagementMode";
import { buildSettingsGroups, type SettingsNavGroup } from "@/lib/impostazioni/navigazioneImpostazioni";

export function useGruppiImpostazioni(): SettingsNavGroup[] {
  const permissions = usePermissions();
  const { effectiveCompany } = useAuth();
  const managementMode = effectiveCompany?.management_mode;
  const { stato: piano } = useStatoPiano();
  const isMobile = useIsMobile();
  const { urlSpento } = useSezioniSpente();
  return useMemo(
    () => buildSettingsGroups(permissions.isAdmin, permissions, piano, isMobile)
      .map((g) => ({ ...g, items: g.items.filter((i) => i.visible && isCompanyPathAvailable(managementMode, i.to) && !urlSpento(i.to)) }))
      .filter((g) => g.items.length > 0),
    [permissions, piano, isMobile, managementMode, urlSpento],
  );
}
