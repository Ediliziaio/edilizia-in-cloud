import { AdAccountPickerDialog } from "@/components/ads/AdAccountPickerDialog";
import type { useMetaIntegration } from "@/hooks/useMetaIntegration";
import { Loader2 } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function AdAccountSelectionStep({ hook, onAltri }: { hook: ReturnType<typeof useMetaIntegration>; onAltri?: () => void }) {
  const t = useT();
  const accounts = hook.assets.filter((asset) => asset.asset_type === "ad_account");
  if (hook.isLoadingPages && accounts.length === 0) {
    return <div role="status" className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" /> {t("Caricamento account pubblicitari…")}
    </div>;
  }
  return (
    <div data-guide-id="integrazioni-meta-account" className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {t("Scegli l'account con cui fai le sponsorizzate: uno solo per azienda, e lo cambi quando vuoi. Se non fai pubblicità lascia vuoto: pagine e lead funzionano lo stesso.")}
      </p>
      {accounts.length > 0 ? (
        <AdAccountPickerDialog open onOpenChange={() => {}} companyId={hook.companyId} accounts={accounts} embedded />
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("Nessun account pubblicitario disponibile. Per le sponsorizzate verifica l’accesso al tuo account pubblicitario e aggiorna i permessi Meta.")}
        </p>
      )}
      {onAltri && (
        <p className="text-xs text-muted-foreground">
          {t("Non trovi un account?")}{" "}
          <button type="button" data-guide-id="integrazioni-meta-ricarica-account" onClick={onAltri} className="font-medium text-blue-700 underline underline-offset-2">{t("Riprendili da Facebook")}</button>
        </p>
      )}
    </div>
  );
}
