/**
 * IVA mista 10%/22% scritta a mano sul prezzo manuale (come la commessa, vedi
 * `lib/orders/ivaMista.ts`): da usare solo quando il prezzo scritto a mano è
 * attivo. A interruttore spento resta l'aliquota unica del campo IVA sopra
 * (`iva_pct`), identica a prima — qui si attiva solo la ripartizione.
 */
import { useState } from "react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  quoteIvaVuote, cambiaModalitaQuote, calcolaQuoteIva, leggiIvaMista,
  type QuoteIvaMista, type IvaMistaSalvata,
} from "@/lib/orders/ivaMista";

interface Props {
  value: IvaMistaSalvata | null | undefined;
  onChange: (v: IvaMistaSalvata | null) => void;
}

export function IvaMistaPrezzoManuale({ value, onChange }: Props) {
  const t = useT();
  const [attiva, setAttiva] = useState(value != null);
  const [draft, setDraft] = useState<QuoteIvaMista>(() => (value ? leggiIvaMista(value) : null) ?? quoteIvaVuote());
  const risultato = calcolaQuoteIva(draft);

  const aggiorna = (next: QuoteIvaMista) => {
    setDraft(next);
    const r = calcolaQuoteIva(next);
    onChange(r.error ? null : { version: 1, input_mode: next.mode, quota_10: r.rows[0].entered, quota_22: r.rows[1].entered });
  };

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="iva-mista-switch" className="text-xs font-medium text-slate-700">
          {t("Dividi l'IVA tra 10% e 22% su questo prezzo")}
        </Label>
        <Switch
          id="iva-mista-switch"
          checked={attiva}
          onCheckedChange={(v) => {
            setAttiva(v);
            onChange(v ? (calcolaQuoteIva(draft).error ? null : { version: 1, input_mode: draft.mode, quota_10: calcolaQuoteIva(draft).rows[0].entered, quota_22: calcolaQuoteIva(draft).rows[1].entered }) : null);
          }}
        />
      </div>
      {attiva && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500">{t("Le quote sono:")}</span>
            {(["net", "gross"] as const).map((m) => (
              <button key={m} type="button" onClick={() => aggiorna(cambiaModalitaQuote(draft, m))}
                className={cn("rounded-full border px-2 py-0.5", draft.mode === m ? "border-primary bg-primary/10 text-primary" : "border-slate-200 text-slate-600")}>
                {m === "net" ? t("IVA esclusa") : t("IVA inclusa")}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor="iva-mista-10" className="text-xs">{t("Quota al 10%")}</Label>
              <Input id="iva-mista-10" value={draft.amount10} placeholder="0,00" onChange={(e) => aggiorna({ ...draft, amount10: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="iva-mista-22" className="text-xs">{t("Quota al 22%")}</Label>
              <Input id="iva-mista-22" value={draft.amount22} placeholder="0,00" onChange={(e) => aggiorna({ ...draft, amount22: e.target.value })} />
            </div>
          </div>
          {risultato.error ? (
            <p className="text-xs font-medium text-allerta-700">{t(risultato.error)}</p>
          ) : (
            <p className="text-xs text-muted-foreground">
              {t("Imponibile {net} + IVA {vat}", { net: risultato.net.toFixed(2), vat: risultato.vat.toFixed(2) })}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export default IvaMistaPrezzoManuale;
