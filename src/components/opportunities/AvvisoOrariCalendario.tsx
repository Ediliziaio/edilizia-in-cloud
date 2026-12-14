import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { useCommercialCapabilities } from "@/hooks/useCommercialAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  azienda: string;
  calendario: string;
  messaggio: string;
}

// Un giorno chiuso e un intervallo esaurito non implicano che manchino gli orari.
// Controlliamo anche le date speciali fuori dalla finestra del popup.
export function AvvisoOrariCalendario({ azienda, calendario, messaggio }: Props) {
  const t = useT();
  const permessi = usePermissions();
  const stato = useQuery({
    queryKey: ["calendar-hours-status", azienda, calendario],
    refetchOnWindowFocus: "always",
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("marketing_calendar_availability")
        .select("is_enabled").eq("company_id", azienda).eq("calendar_id", calendario)
        .order("is_enabled", { ascending: false }).limit(1);
      if (error) throw error;
      return data?.[0]?.is_enabled ?? null;
    },
  });
  const verificaAccesso = stato.isSuccess && !stato.data && !permessi.solaLettura &&
    !permessi.isLoading && !permessi.loadError &&
    (permessi.isAdmin || (permessi.canViewSettingsCustomization && permessi.canEditSettingsCustomization));
  const accesso = useCommercialCapabilities(azienda, "calendar", verificaAccesso ? [calendario] : []);

  if (stato.isError) return <button type="button" className="text-sm text-primary" onClick={() => void stato.refetch()}>
    {t("Disponibilità non verificate · Riprova")}
  </button>;
  if (stato.isPending) return <p role="status">{t("Verifica disponibilità…")}</p>;
  if (stato.data) return <p className="text-sm text-muted-foreground">{messaggio}</p>;

  return <div role="status" className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
    <p className="font-medium">{stato.data === null ? t("Calendario senza orari configurati") : t("Nessuna fascia oraria attiva")}</p>
    {verificaAccesso && accesso.can(calendario, "configure") ?
      <a target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium underline underline-offset-4"
        href={`/${azienda === PLATFORM_ADMIN_COMPANY_ID ? "admin" : "azienda"}/impostazioni/calendari?tab=availability&calendarId=${encodeURIComponent(calendario)}`}>
        {t("Imposta gli orari")}<ExternalLink aria-hidden="true" className="size-4" />
      </a> : <p>{t("Chiedi al responsabile del calendario di impostare gli orari.")}</p>}
  </div>;
}
