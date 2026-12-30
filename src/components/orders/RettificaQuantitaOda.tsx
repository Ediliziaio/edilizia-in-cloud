import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import type { PurchaseOrderItem } from "@/hooks/usePurchaseOrders";
import { economiaOda, type ScontoOda } from "@/lib/orders/economiaOda";
import { formatCurrency } from "@/lib/formatters";
import { queryKeys } from "@/lib/queryKeys";
import { numeroScritto, testoDelNumero } from "@/lib/parseDecimalIT";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface PropsRettifica {
  item: PurchaseOrderItem;
  righe: PurchaseOrderItem[];
  sconto: ScontoOda;
  updatedAt: string;
}

/** Come il server: lo sconto fisso di riga segue la quantità, quello finale si ridistribuisce. */
export function anteprimaRettifica({ item, righe, sconto }: Omit<PropsRettifica, "updatedAt">, quantita: number) {
  const fisso = Number(item.discount_fixed ?? 0);
  const nuovoFisso = fisso > 0 ? Math.round(Number((fisso * quantita / item.quantity * 100).toFixed(6))) / 100 : 0;
  // Stesso ordine del server: la ripartizione al centesimo dipende da quello.
  const inOrdine = [...righe].sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0) || a.id.localeCompare(b.id));
  const nuovo = economiaOda(inOrdine.map((r) => (r.id === item.id ? { ...r, quantity: quantita, discount_fixed: nuovoFisso } : r)), sconto);
  return {
    scontoFisso: nuovoFisso,
    riga: nuovo.righe[inOrdine.findIndex((r) => r.id === item.id)],
    prima: economiaOda(inOrdine, sconto),
    dopo: nuovo,
  };
}

export function RettificaQuantitaOda(props: PropsRettifica) {
  const { item, updatedAt } = props;
  const t = useT();
  const qc = useQueryClient();
  const [aperto, setAperto] = useState(false);
  const [testo, setTesto] = useState("");
  const quantita = numeroScritto(testo);
  const valida = quantita !== null && Number.isFinite(quantita) && quantita > 0 && quantita >= item.quantity_received && quantita !== item.quantity;
  let anteprima: ReturnType<typeof anteprimaRettifica> | null = null;
  let errore = "";
  if (aperto && valida) {
    try { anteprima = anteprimaRettifica(props, quantita); }
    catch (e) { errore = (e as Error).message; }
  }
  const salva = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      const { error } = await supabase.rpc("oda_rettifica_quantita" as never, { p_riga: item.id, p_quantita: quantita, p_updated_at: updatedAt } as never);
      if (!error) return;
      if (error.code === "PGRST202" || error.code === "42883") throw new Error(t("Il comando non è ancora attivo: riprova dopo il prossimo aggiornamento."));
      throw error;
    },
    onSuccess: () => {
      toast.success(t("Quantità rettificata"));
      setAperto(false);
      void qc.invalidateQueries({ queryKey: queryKeys.purchaseOrders.all });
      void qc.invalidateQueries({ queryKey: ["warehouse"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <>
      <button type="button" className="mt-1 block whitespace-nowrap text-[11px] text-primary hover:underline"
        onClick={() => { setTesto(testoDelNumero(item.quantity)); setAperto(true); }}>
        {t("Rettifica quantità")}
      </button>
      <Dialog open={aperto} onOpenChange={(v) => { if (!salva.isPending) setAperto(v); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Rettifica quantità")}</DialogTitle>
            <DialogDescription>{t("La riga ha merce già ricevuta e uno sconto: lo sconto si ricalcola e la modifica resta in cronologia.")}</DialogDescription>
          </DialogHeader>
          <p className="text-sm font-medium">{item.description}</p>
          <label className="block space-y-1 text-sm">
            {t("Nuova quantità (già ricevuti: {n})", { n: testoDelNumero(item.quantity_received) })}
            <Input inputMode="decimal" value={testo} onChange={(e) => setTesto(e.target.value)} />
          </label>
          {errore && <p role="alert" className="text-sm text-destructive">{errore}</p>}
          {anteprima && (
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm tabular-nums" aria-label={t("Nuovo totale")}>
              {Number(item.discount_fixed) > 0 && <><dt>{t("Sconto riga")}</dt><dd className="text-right">{formatCurrency(Number(item.discount_fixed))} → {formatCurrency(anteprima.scontoFisso)}</dd></>}
              {Number(anteprima.riga.global_discount_amount) > 0 && <><dt>{t("Sconto finale sulla riga")}</dt><dd className="text-right">{formatCurrency(Number(anteprima.riga.global_discount_amount))}</dd></>}
              <dt>{t("Totale netto riga")}</dt><dd className="text-right">{formatCurrency(Number(anteprima.riga.line_total))}</dd>
              <dt className="font-semibold">{t("Totale ordine con IVA")}</dt><dd className="text-right font-semibold">{formatCurrency(anteprima.prima.totale)} → {formatCurrency(anteprima.dopo.totale)}</dd>
            </dl>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={salva.isPending} onClick={() => setAperto(false)}>{t("Annulla")}</Button>
            <Button type="button" disabled={!anteprima || salva.isPending} onClick={() => salva.mutate()}>
              {salva.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              {t("Salva rettifica")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
