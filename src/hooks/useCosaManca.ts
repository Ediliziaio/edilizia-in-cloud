/** Cosa manca da completare nelle impostazioni, dai dati veri dell'azienda. Solo per l'amministratore: è lui che configura, e legge tutto. */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { puntiAvvio, type DatiAvvio, type PuntoAvvio } from "@/lib/impostazioni/cosaManca";
import { sezioneDaPercorso } from "@/lib/impostazioni/gruppiImpostazioni";
import type { SettingsNavGroup } from "@/lib/impostazioni/navigazioneImpostazioni";

/** Una lettura fallita vale «non lo so»: la riga sparisce, le altre restano. */
async function leggi(companyId: string): Promise<DatiAvvio> {
  const [azienda, fattura, squadre, condizioni] = await Promise.all([
    supabase.from("companies").select("vat_number, legal_address, logo_url, billing_mode, billing_mode_set_at").eq("id", companyId).maybeSingle(),
    supabase.from("anagrafica_azienda").select("iban_principale, conti_fatturazione").eq("company_id", companyId).maybeSingle(),
    supabase.from("external_teams").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("is_active", true),
    supabase.from("condizioni_modelli").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("attivo", true),
  ]);
  const conti = fattura.data?.conti_fatturazione;
  const altriIban = Array.isArray(conti) && conti.some((c) => Boolean(c && typeof c === "object" && !Array.isArray(c) && c.iban));
  return {
    azienda: azienda.error ? null : azienda.data,
    iban: fattura.error ? null : Boolean(fattura.data?.iban_principale) || altriIban,
    squadre: squadre.error ? null : squadre.count,
    condizioni: condizioni.error ? null : condizioni.count,
  };
}

export function useCosaManca(gruppi: SettingsNavGroup[]): { punti: PuntoAvvio[]; mancano: PuntoAvvio[]; inAttesa: boolean } {
  const { effectiveCompany } = useAuth();
  const { isAdmin, isLoading } = usePermissions();
  const companyId = effectiveCompany?.id;
  const { data, isLoading: legge } = useQuery({
    queryKey: ["impostazioni-cosa-manca", companyId],
    enabled: Boolean(companyId) && isAdmin && !isLoading,
    queryFn: () => leggi(companyId!),
    staleTime: 30_000,
    retry: false,
  });
  return useMemo(() => {
    const apribili = new Set(gruppi.flatMap((g) => g.items.flatMap((i) => (i.indirizzi ?? [i.to]).map(sezioneDaPercorso))));
    const punti = data && isAdmin ? puntiAvvio(data).filter((p) => apribili.has(p.sezione)) : [];
    return { punti, mancano: punti.filter((p) => !p.fatto), inAttesa: legge };
  }, [data, gruppi, isAdmin, legge]);
}
