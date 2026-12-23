// src/components/orders/generali/moduli/CampoImprese.tsx
// Le altre imprese dell'appalto, col nome e la quota. Compare solo se la nostra quota è una parte.
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { impreseDaSalvare, leggiImprese, quotaIt, righeImprese, testoImprese, totaleQuote, type RigaImpresa } from "@/lib/orders/generali/imprese";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function CampoImprese({ valore, nostra, onCambia, disabilitato }: { valore: string; nostra: string; onCambia: (v: string) => void; disabilitato: boolean }) {
  const t = useT();
  const quota = Number(nostra.trim().replace(",", "."));
  const parte = !!nostra.trim() && quota > 0 && quota < 100;
  const righe = righeImprese(valore);
  if (!parte && righe.length === 0) return null;
  const cambia = (i: number, cosa: Partial<RigaImpresa>) => onCambia(testoImprese(righe.map((r, k) => (k === i ? { ...r, ...cosa } : r))));
  const totale = parte ? totaleQuote(quota, leggiImprese(impreseDaSalvare(valore) ?? "")) : null;
  return (
    <fieldset className="col-span-full space-y-1.5" disabled={disabilitato}>
      <legend className="text-xs font-medium">{t("Le altre imprese")}</legend>
      {righe.map((r, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <Input className="h-9 min-w-0 flex-1" maxLength={160} aria-label={t("Nome dell'impresa")} placeholder={t("Nome dell'impresa")} value={r.nome.trim() ? r.nome : ""} onChange={(e) => cambia(i, { nome: e.target.value })} />
          <Input className="h-9 w-20 shrink-0 text-right tabular-nums" inputMode="decimal" aria-label={t("Quota di {nome}", { nome: r.nome.trim() || t("questa impresa") })} placeholder="%" value={r.quota} onChange={(e) => cambia(i, { quota: e.target.value.replace(/[%:\n]/g, "") })} />
          <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground" aria-label={t("Togli {nome}", { nome: r.nome.trim() || t("questa impresa") })} onClick={() => onCambia(testoImprese(righe.filter((_, k) => k !== i)))}><X className="h-3.5 w-3.5" aria-hidden="true" /></Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        {!disabilitato && <Button type="button" size="sm" variant="ghost" className="h-8 px-2" onClick={() => onCambia(testoImprese([...righe, { nome: " ", quota: "" }]))}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />{t("Impresa")}</Button>}
        {totale !== null && totale !== 100 && <span role="status" className="text-xs text-amber-700 dark:text-amber-300">{t("Con la tua, le quote fanno {n}% e non 100%.", { n: quotaIt(totale) })}</span>}
      </div>
    </fieldset>
  );
}
