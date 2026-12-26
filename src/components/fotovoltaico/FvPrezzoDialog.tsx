import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { economiaOffertaFv, type DatiAnteprimaFv, type OpzioniAnteprimaFv } from "@/lib/fotovoltaico/anteprima";
import { percentualeIvaFv } from "@/lib/fotovoltaico/importoPreventivo";
import { parseDecimalIT } from "@/lib/parseDecimalIT";
import { formattaEuro, formattaNumero } from "@/lib/preventivatore/anteprima";
import { scontoDaApprovareFv, type RegolaScontoFv } from "../../../supabase/functions/_shared/fvSconto";

export interface PrezzoScrittoFv {
  prezzo_vendita_manuale: number | null;
  sconto_tipo: "pct" | "importo";
  sconto_valore: number | null;
}

const inTesto = (n: number | null | undefined) => (n != null && n > 0 ? String(n).replace(".", ",") : "");
const inNumero = (s: string): number | null => {
  const n = s.trim() ? parseDecimalIT(s) : 0;
  return n > 0 ? n : null;
};

interface Props {
  data: DatiAnteprimaFv;
  listino: OpzioniAnteprimaFv["listino"];
  regole: OpzioniAnteprimaFv["regoleSconto"];
  /** Chi approva gli sconti non ha bisogno dell'avviso. */
  puoApprovare: boolean;
  /** Il margine lo vede solo chi può vedere costi e margini. */
  vedeMargine: boolean;
  onApplica: (prezzo: PrezzoScrittoFv) => void;
  onChiudi: () => void;
}

/** «Cambia prezzo o sconto» dalla fase Finanza: un prezzo per tutto l'impianto e lo sconto tolto da lì. */
export function FvPrezzoDialog({ data, listino, regole, puoApprovare, vedeMargine, onApplica, onChiudi }: Props) {
  const t = useT();
  const [prezzo, setPrezzo] = useState(() => inTesto(data.prezzo_vendita_manuale));
  const [sconto, setSconto] = useState(() => inTesto(data.sconto_valore));
  const [tipo, setTipo] = useState<PrezzoScrittoFv["sconto_tipo"]>(data.sconto_tipo === "importo" ? "importo" : "pct");

  const scritto = useMemo<PrezzoScrittoFv>(
    () => ({ prezzo_vendita_manuale: inNumero(prezzo), sconto_tipo: tipo, sconto_valore: inNumero(sconto) }),
    [prezzo, sconto, tipo],
  );
  const conto = useMemo(
    () => economiaOffertaFv({ ...data, ...scritto }, { listino, regoleSconto: regole, impiantoConfigurato: true }).prezzo,
    [data, scritto, listino, regole],
  );
  const daApprovare = puoApprovare
    ? null
    : scontoDaApprovareFv(Math.max(conto.prezzoPieno, conto.prezzoBase), conto.imponibile, regole as RegolaScontoFv[]);

  return (
    <Dialog open onOpenChange={(aperto) => { if (!aperto) onChiudi(); }}>
      <DialogContent className="max-w-md">
        <form
          className="space-y-4"
          onSubmit={(e) => { e.preventDefault(); if (conto.imponibile > 0) onApplica(scritto); }}
        >
          <DialogHeader>
            <DialogTitle>{t("Prezzo e sconto")}</DialogTitle>
            <DialogDescription>{t("Un prezzo solo per tutto l'impianto: prodotti, posa e servizi.")}</DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="fv-pop-prezzo">{t("Prezzo (IVA esclusa)")}</Label>
              <div className="relative mt-1">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">€</span>
                <Input
                  id="fv-pop-prezzo"
                  inputMode="decimal"
                  className="pl-7"
                  value={prezzo}
                  placeholder={conto.prezzoPieno > 0 ? formattaNumero(conto.prezzoPieno, 2) : undefined}
                  onChange={(e) => setPrezzo(e.target.value)}
                />
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {conto.prezzoPieno > 0
                  ? t(data.kit_bundle_id ? "Kit e aggiunte: {importo}" : "Somma delle voci: {importo}", { importo: formattaEuro(conto.prezzoPieno, 2) })
                  : t("Le voci non hanno ancora un prezzo.")}
                {conto.usaPrezzoManuale && conto.prezzoPieno > 0 && (
                  <> · <button type="button" className="underline" onClick={() => setPrezzo("")}>{t("Usa questo")}</button></>
                )}
              </p>
            </div>
            <div>
              <Label htmlFor="fv-pop-sconto">{t("Sconto")}</Label>
              <div className="mt-1 flex gap-2">
                <Input id="fv-pop-sconto" inputMode="decimal" value={sconto} placeholder="0" onChange={(e) => setSconto(e.target.value)} />
                <div className="inline-flex shrink-0 overflow-hidden rounded-md border border-slate-300">
                  {(["pct", "importo"] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={tipo === v}
                      aria-label={v === "pct" ? t("Sconto (%)") : t("Sconto (€)")}
                      onClick={() => setTipo(v)}
                      className={`w-10 text-sm font-semibold ${tipo === v ? "bg-emerald-800 text-white" : "bg-white text-slate-600"}`}
                    >
                      {v === "pct" ? "%" : "€"}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <dl className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm tabular-nums">
            {conto.scontoApplicato > 0 && (
              <div className="flex justify-between text-slate-600">
                <dt>{t("Sconto")}</dt>
                <dd>−{formattaEuro(conto.scontoApplicato, 2)}</dd>
              </div>
            )}
            <div className="flex justify-between text-slate-600">
              <dt>{t("Imponibile")}</dt>
              <dd>{formattaEuro(conto.imponibile, 2)}</dd>
            </div>
            <div className="flex justify-between text-slate-600">
              <dt>IVA {percentualeIvaFv(data.iva_aliquota)}%</dt>
              <dd>{formattaEuro(conto.ivaImporto, 2)}</dd>
            </div>
            <div className="flex justify-between border-t pt-1 text-base font-bold text-slate-900">
              <dt>{t("Prezzo IVA inclusa")}</dt>
              <dd data-testid="fv-pop-totale">{formattaEuro(conto.totale, 2)}</dd>
            </div>
            {vedeMargine && conto.margineEur != null && conto.marginePct != null && (
              <div className={`flex justify-between text-xs ${conto.margineEur < 0 ? "text-rose-700" : "text-emerald-800"}`}>
                <dt>{t("Margine")}</dt>
                <dd>{formattaEuro(conto.margineEur, 2)} · {formattaNumero(conto.marginePct, 1)}%</dd>
              </div>
            )}
          </dl>

          {conto.scontoLimitato && (
            <p className="text-xs text-orange-800">
              {t("Lo sconto supera il massimo delle regole aziendali: si ferma a {importo}.", { importo: formattaEuro(conto.scontoApplicato, 2) })}
            </p>
          )}
          {daApprovare && (
            <p className="text-xs text-orange-800">
              {t("{pct}% sotto il listino: per emettere serve chi approva gli sconti.", { pct: formattaNumero(daApprovare.pct, 1) })}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onChiudi}>{t("Annulla")}</Button>
            <Button type="submit" disabled={!(conto.imponibile > 0)}>{t("Applica")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
