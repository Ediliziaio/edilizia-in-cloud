import { ALIQUOTE_IVA } from "@/lib/orders/generali/pianoIva";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function BaseImporto({ valore, cambia, disabilitato }: {
  valore: string; cambia: (v: string) => void; disabilitato: boolean;
}) {
  const t = useT();
  return <label className="flex flex-wrap items-center gap-2 text-sm">
    {t("Importi nel foglio")}
    <select className="rounded-md border bg-background p-2" value={valore} disabled={disabilitato}
      onChange={e => cambia(e.target.value)}>
      <option value="netto">{t("Senza IVA")}</option>
      {ALIQUOTE_IVA.map(a => <option key={a} value={a}>{t("Con IVA")} · {a}%</option>)}
    </select>
    {valore !== "netto" && <span className="text-xs text-muted-foreground">
      {t("Totali al netto. Importa separatamente le aliquote diverse.")}
    </span>}
  </label>;
}
