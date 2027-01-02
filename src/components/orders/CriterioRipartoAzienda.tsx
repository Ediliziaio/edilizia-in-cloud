import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { RipartoAzienda } from "@/lib/controlloGestione/strutturaStorica";
import { OfficeSelect } from "./OfficeSelect";

export function CriterioRipartoAzienda({ criterio }: { criterio: RipartoAzienda }) {
  const { effectiveCompany, user } = useAuth();
  const permessi = usePermissions();
  const azienda = effectiveCompany?.id;
  const autore = user?.id;
  return azienda && autore && permessi.canEditSettingsOrders && !permessi.solaLettura
    ? <Scelta key={[azienda, autore, criterio].join(":")} {...{ azienda, autore, criterio }} /> : null;
}

function Scelta({ azienda, autore, criterio }: { azienda: string; autore: string; criterio: RipartoAzienda }) {
  const t = useT();
  const cache = useQueryClient();
  const [bozza, scegli] = useState(criterio);
  const [stato, aggiorna] = useState<"pronto" | "salvo" | "errore">("pronto");
  async function salva() {
    if (stato === "salvo" || bozza === criterio) return;
    aggiorna("salvo");
    try {
      const { error } = await supabase.from("cg_impostazioni" as never).upsert({
        company_id: azienda, riparto_struttura: bozza, updated_by: autore, updated_at: new Date().toISOString(),
      } as never, { onConflict: "company_id" }).select("riparto_struttura").single();
      if (error) throw error;
      await cache.invalidateQueries({ queryKey: ["economics", "company-structure", azienda] });
      aggiorna("pronto");
    } catch {
      aggiorna("errore");
    }
  }
  return <div className="my-2 flex flex-wrap items-center gap-2 text-xs">
    <strong>{t("Riparto aziendale")}</strong>
    <OfficeSelect label={t("Riparto aziendale")} value={bozza} disabled={stato === "salvo"}
      options={[{ value: "uguali", label: t("Parti uguali") }, { value: "valore", label: t("Valore del contratto") }]}
      className="h-9 w-auto text-xs" onValueChange={v => { scegli(v as RipartoAzienda); aggiorna("pronto"); }} />
    {bozza !== criterio && <button type="button" className="rounded-md bg-primary px-3 py-2 text-primary-foreground"
      disabled={stato === "salvo"} onClick={salva}>{t("Salva per l'azienda")}</button>}
    {stato === "errore" && <span role="alert">{t("Salvataggio non riuscito")}</span>}
    {(bozza !== criterio || bozza === "valore") && <span className="basis-full text-muted-foreground">
      {t("Solo mesi aperti. Se manca un valore, quel giorno si divide in parti uguali.")}
    </span>}
  </div>;
}
