import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { usePermissions } from "@/hooks/usePermissions";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { leggiAvvio, type Ambito } from "./leggiAvvio";

export function AvvioTitolare(props: Ambito) {
  const p = usePermissions();
  const piano = useSubscriptionLimits({ includeUsageCounts: false });
  if (p.isLoading || p.loadError || !p.isAdmin || !p.canViewCosts || !p.canViewOrders || !p.canEditOrders ||
      !p.canEditSettingsProfile || !p.canViewSettingsProfile || piano.isLoading || !piano.isModuleEnabled("orders")) return null;
  return <VerificaAvvio {...props} />;
}

export function VerificaAvvio(props: Ambito) {
  const t = useT();
  const [aperto, apri] = useState(false);
  const stato = useQuery({
    queryKey: ["verifica-avvio", props.azienda, props.utente, !!props.campo],
    queryFn: () => leggiAvvio(props), enabled: aperto, retry: false, gcTime: 0,
  });
  return <div className="rounded-xl border bg-card px-4 py-2 text-sm">
    <button type="button" className="min-h-10 font-medium text-primary" aria-expanded={aperto}
      onClick={() => apri(!aperto)}>{aperto ? t("Nascondi verifica") : props.campo ? t("Verifica il primo rapportino") : t("Verifica la prima commessa")}</button>
    {aperto && <div aria-live="polite" className="pb-2">
      {stato.isFetching ? t("Verifica in corso…") : stato.isError || !stato.data
        ? <button type="button" onClick={() => void stato.refetch()}>{t("Verifica non riuscita. Riprova")}</button>
        : <><p>{t(stato.data.testo)}</p><Link className="inline-flex min-h-11 items-center underline" to={stato.data.url}>{t(stato.data.azione)}</Link></>}
    </div>}
  </div>;
}
