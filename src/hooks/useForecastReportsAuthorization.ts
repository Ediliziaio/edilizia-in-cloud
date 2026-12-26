import { usePermissions } from "@/hooks/usePermissions";
import { useActionPermissions } from "@/contexts/ActionPermissionsContext";
import { forecastReportsAuthorization, esportazioneMovimentiConsentita } from "@/lib/authorization/forecastReportsAccess";

export function useForecastReportsAuthorization() {
  const permissions = usePermissions();
  const { decide } = useActionPermissions();
  return { ...forecastReportsAuthorization(permissions, decide), exportMovements: esportazioneMovimentiConsentita(permissions) };
}
