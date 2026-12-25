import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { calcolaIvaComputo, type ImpostazioniIvaComputo } from "@/lib/computo/ivaComputo";
import { formatEuro } from "@/lib/computo/computoStrutturato";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export default function ComputoIva({ value, imponibile, onChange, righePrima = [], compatto = false, mostraTotali = true }: {
  value: ImpostazioniIvaComputo; imponibile: number; onChange: (patch: ImpostazioniIvaComputo) => void;
  /** Righe sopra l'imponibile, nel riquadro dei totali: il totale dei lavori e lo sconto. */
  righePrima?: [string, string][];
  compatto?: boolean;
  mostraTotali?: boolean;
}) {
  const t = useT();
  const fiscale = calcolaIvaComputo(imponibile, value);
  const aliquote = ["0", "4", "5", "10", "22"];
  const [personalizzata, setPersonalizzata] = useState(false);
  const custom = personalizzata || !aliquote.includes(value.ivaAliquota ?? "22");
  // La nota serve quando l'IVA non si applica (lì va scritto il perché); altrimenti si apre a richiesta.
  const [notaAperta, setNotaAperta] = useState(false);
  const conNota = value.ivaModalita !== "da-definire" && (!compatto || notaAperta || value.ivaModalita === "non-applicabile" || !!value.ivaNota?.trim());
  return <section aria-label={t("IVA del preventivo")} className={compatto ? "min-w-0" : "grid gap-3 rounded-lg border bg-white p-3 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"}>
    <div className="min-w-0 space-y-2">
    <h3 className="text-sm font-semibold">{compatto ? "IVA" : t("IVA e totale")}</h3>
    <div className={compatto ? "flex flex-wrap items-end gap-2" : "grid gap-3 sm:grid-cols-2"}>
      <div className={`space-y-1 ${compatto ? "w-full sm:w-44" : ""}`}><Label htmlFor="computo-iva-modalita" className="text-xs">{t("Trattamento IVA")}</Label>
        <Select value={value.ivaModalita ?? "da-definire"} onValueChange={v => onChange({ ivaModalita: v as ImpostazioniIvaComputo["ivaModalita"] })}>
          <SelectTrigger id="computo-iva-modalita" className="h-9"><SelectValue /></SelectTrigger><SelectContent>
            <SelectItem value="da-definire">{t("Da definire")}</SelectItem><SelectItem value="applicata">{t("Applica IVA")}</SelectItem><SelectItem value="non-applicabile">{t("IVA non applicabile")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {value.ivaModalita === "applicata" && <div className={`space-y-1 ${compatto ? "w-32 self-start" : ""}`}><Label htmlFor="computo-iva-aliquota" className="text-xs">{t("Aliquota IVA")}</Label>
        <Select value={custom ? "custom" : value.ivaAliquota ?? "22"} onValueChange={v => { setPersonalizzata(v === "custom"); onChange({ ivaAliquota: v === "custom" ? "" : v }); }}>
          <SelectTrigger id="computo-iva-aliquota" className="h-9"><SelectValue /></SelectTrigger><SelectContent>
            {aliquote.map(a => <SelectItem key={a} value={a}>{a}%</SelectItem>)}<SelectItem value="custom">{t("Personalizzata")}</SelectItem>
          </SelectContent>
        </Select>
        {custom && <Input aria-label={t("Aliquota IVA personalizzata")} className="h-9" inputMode="decimal" maxLength={40} value={value.ivaAliquota ?? ""} onChange={e => onChange({ ivaAliquota: e.target.value })} />}
      </div>}
      {conNota && <div className={`min-w-0 space-y-1 ${compatto ? "min-w-[9rem] flex-1 self-start" : "sm:col-span-2"}`}><Label htmlFor="computo-iva-nota" className="text-xs">{t("Nota IVA")}</Label><Input id="computo-iva-nota" className="h-9" autoFocus={notaAperta} maxLength={1000} value={value.ivaNota ?? ""} onChange={e => { setNotaAperta(true); onChange({ ivaNota: e.target.value }); }} /></div>}
      {!conNota && value.ivaModalita !== "da-definire" && <Button type="button" variant="ghost" size="sm" className="h-9 text-xs text-muted-foreground" onClick={() => setNotaAperta(true)}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />{t("Nota IVA")}</Button>}
    </div>
    {fiscale.righeIva.length > 1 && <p className="text-xs text-muted-foreground">{t("Alcune voci hanno un'aliquota loro: l'IVA è divisa.")} {fiscale.righeIva.map(r => `${r.aliquota}%: ${formatEuro(r.iva)} €`).join(" · ")}</p>}
    {fiscale.errore && <p role="alert" className="text-sm text-allerta-800">{fiscale.errore}</p>}
    </div>
    {mostraTotali && <dl className="space-y-2 self-end rounded-md bg-slate-50 p-3 text-sm tabular-nums">
      {righePrima.map(([etichetta, valore]) => <div key={etichetta} className="flex justify-between gap-4 text-muted-foreground"><dt>{etichetta}</dt><dd>{valore}</dd></div>)}
      <div className={`flex justify-between gap-4 ${righePrima.length ? "font-medium" : ""}`}><dt>{t("Imponibile")}</dt><dd>{formatEuro(imponibile)} €</dd></div>
      {fiscale.righeIva.length > 1 && fiscale.righeIva.map(r => <div key={r.aliquota} className="flex justify-between gap-4 text-muted-foreground"><dt>{r.aliquota}% · {formatEuro(r.imponibile)} €</dt><dd>{formatEuro(r.iva)} €</dd></div>)}
      <div className="flex justify-between gap-4"><dt>IVA</dt><dd>{fiscale.iva == null ? t("Da definire") : `${formatEuro(fiscale.iva)} €`}</dd></div>
      <div className="flex justify-between gap-4 border-t pt-2 font-semibold"><dt>{t("Totale")}{fiscale.modalita === "applicata" ? ` ${t("IVA inclusa")}` : ""}</dt><dd>{fiscale.totale == null ? t("Da definire") : `${formatEuro(fiscale.totale)} €`}</dd></div>
    </dl>}
  </section>;
}
