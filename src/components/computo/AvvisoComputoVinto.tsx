/** Un computo già vinto non si riscrive: lo si dice in cima all'editor, con la strada per cambiarlo (28/12/2026). */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { getModuleQuote } from "@/lib/moduli/quoteBridge";
import { mapClassicoStato } from "@/lib/preventivi/statoUnificato";
import { NuovaVersioneDialog } from "@/components/marketing/preventivi/VersioniSerie";

export function AvvisoComputoVinto({ companyId, draftId }: { companyId: string; draftId: string }) {
  const t = useT();
  const perm = usePermissions();
  const [chiedo, setChiedo] = useState(false);
  const { data: q } = useQuery({ queryKey: ["module-quote", companyId, "computo", draftId], queryFn: () => getModuleQuote(companyId, "computo", draftId) });
  if (!q || mapClassicoStato(q.status ?? "bozza") !== "vinto") return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950 dark:border-blue-500/40 dark:bg-blue-500/10 dark:text-blue-200">
      <p className="min-w-0 flex-1 max-sm:basis-full">{t("Questo preventivo è già vinto: voci e importi restano quelli accettati. Per cambiarlo crea una nuova versione.")}</p>
      {perm.canEditPreventivi && !perm.solaLettura && <Button size="sm" variant="outline" onClick={() => setChiedo(true)}>{t("Crea la nuova versione")}</Button>}
      {chiedo && <NuovaVersioneDialog company={companyId} tipo="computo" id={draftId} numero={q.quote_number ?? ""} conCommessa={q.status === "convertita"} chiudi={() => setChiedo(false)} />}
    </div>
  );
}
