import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
/**
 * Il totale in testa alla barra delle fasi: sempre in vista, dal primo passo, con imponibile e IVA accanto
 * quando c'è posto. Il margine compare solo con la vista «Impresa» accesa: davanti al cliente non si vede.
 */
export interface TotaleInTesta {
  valore: string;
  etichetta?: string;
  imponibile?: string;
  iva?: string;
  /** «IVA mista»: più aliquote nello stesso preventivo. */
  ivaMista?: boolean;
  margine?: string | null;
}

export function TotaleBarra({ totale }: { totale: TotaleInTesta }) {
  const t = useT();
  const colonna = (etichetta: string, valore: string, classe?: string) => (
    <div className={cn("flex flex-col items-end leading-tight max-[1439px]:hidden", classe)}>
      <span className="text-[11px] text-slate-500">{etichetta}</span>
      <span className="text-sm font-medium tabular-nums text-slate-700">{valore}</span>
    </div>
  );
  return (
    <div className="flex items-center gap-4" aria-live="polite">
      {totale.margine && colonna(t("Margine"), totale.margine)}
      {totale.imponibile && colonna(t("Imponibile"), totale.imponibile)}
      {totale.iva && colonna(totale.ivaMista ? t("IVA mista") : t("IVA"), totale.iva)}
      <div className="flex flex-col items-end justify-center leading-none">
        {/* Tra 1024 e 1279 px la barra laterale dell'app toglie 240 px: l'etichetta cede il posto alle fasi. */}
        <span className="text-[11px] font-medium text-slate-500 lg:max-xl:hidden">{totale.etichetta ?? t("Totale IVA incl.")}</span>
        <span className="text-xl font-bold leading-6 tabular-nums tracking-tight text-slate-900">{totale.valore}</span>
      </div>
    </div>
  );
}
