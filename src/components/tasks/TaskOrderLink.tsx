import { useId } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, X, HardHat } from "lucide-react";
import { OrderSelectCombobox } from "@/components/warehouse/OrderSelectCombobox";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Link an existing commessa without replacing the independent CRM links. */
export function TaskOrderLink({ companyId, value, onChange, disabled, fixed, compatto }: {
  /** Fra gli altri campi della scheda nuova: solo la scelta, senza nome a fianco né note sotto. */
  compatto?: boolean;
  companyId?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  fixed?: boolean;
}) {
  const id = useId();
  const t = useT();
  const scelta = <div className="flex min-w-0 items-start gap-1.5">
      <OrderSelectCombobox id={id} companyId={companyId} value={value || undefined} compatto={compatto}
        icona={compatto && <HardHat size={15} aria-hidden className="shrink-0 text-muted-foreground" />}
        soloOperative onChange={onChange} disabled={disabled || fixed} filtroIniziale="all"
        placeholder={compatto ? t("Commessa") : t("Cerca commessa per codice, cliente o cantiere…")} />
      {value && !disabled && !fixed && <Button type="button" variant="ghost" size="icon" className="h-10 w-8 shrink-0"
        aria-label={t("Togli il collegamento alla commessa")} onClick={() => onChange("")}><X className="h-4 w-4" /></Button>}
    </div>;
  if (compatto) return scelta;
  return <div className="task-line space-y-1.5">
    <Label htmlFor={id}><HardHat size={15} aria-hidden className="task-line-icon" />{t("Commessa")}</Label>
    {scelta}
    {value && <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground" data-line-note>
      {!fixed && <span>{t("Al salvataggio sarà visibile anche nell’Ufficio della commessa.")}</span>}
      <Link className="inline-flex items-center gap-1 text-primary hover:underline"
        to={`/azienda/ordini/${encodeURIComponent(value)}?tab=cantiere&vista_cantiere=ufficio`}>
        {t("Apri ufficio")} <ExternalLink className="h-3 w-3" />
      </Link>
    </div>}
  </div>;
}
