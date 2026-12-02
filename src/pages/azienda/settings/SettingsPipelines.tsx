// MP-IMP-001 Fase 2 — wrapper minimo.
// Route protetta in companyRoutes.tsx con withCompanyPermission("canViewSettingsCustomization").
import { CommercialAccessWorkspace } from "@/components/commercial/CommercialAccessWorkspace";
import { PipelinesConfig } from "@/components/settings/PipelinesConfig";

export default function SettingsPipelines() {
  return <><PipelinesConfig /><CommercialAccessWorkspace /></>;
}
