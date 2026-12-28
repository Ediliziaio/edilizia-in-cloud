/**
 * La commessa di una fattura che sta su un ordine d'acquisto (28/12/2026).
 *
 * Il costo di quella fattura arriva sulla commessa passando dall'ordine: i margini saltano i costi legati a un ordine e
 * contano l'ordine. Quindi non si possono scrivere le quote sulla fattura (il costo sparirebbe dalla commessa senza dirlo):
 * si dà la commessa all'ordine, oppure si stacca la fattura dall'ordine e la si divide. Prima non si poteva fare né l'una
 * né l'altra cosa: con un ordine senza commessa la riga diceva «Nessuna» e il pulsante spariva.
 */
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { OrderSelectCombobox } from "@/components/warehouse/OrderSelectCombobox";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { logger } from "@/utils/logger";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { refreshMaterialQueries } from "@/lib/orders/refreshMaterialQueries";

export interface OrdineDellaFattura { id: string; oda_number: string; commessa: { id: string; order_code: string } | null;
  /** Le sue righe hanno già una destinazione ciascuna: la commessa in testata non si può più mettere. */
  destinazioni?: boolean }

export function CommessaDellOrdine({ companyId, fatturaId, ordini, contabilizzata, puoModificareOrdine, onFatto, onModificata }: {
  companyId: string; fatturaId: string; ordini: OrdineDellaFattura[];
  /** Il costo c'è già ed è dell'ordine: la fattura non si stacca più. */
  contabilizzata: boolean;
  /** Come nella scheda della commessa: collegare un ordine chiede di poter modificare le commesse. */
  puoModificareOrdine: boolean;
  onFatto: () => void;
  onModificata?: (modificata: boolean) => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const [scelte, setScelte] = useState<Record<string, { id: string; codice: string }>>({});
  const [inCorso, setInCorso] = useState<"salva" | "stacca" | null>(null);
  const occupato = useRef(false);
  const [chiedeStacco, setChiedeStacco] = useState(false);
  const daDare = ordini.filter((o) => !o.commessa && !o.destinazioni);
  const senza = puoModificareOrdine ? daDare : [];
  const daSalvare = senza.filter((o) => scelte[o.id]);
  const modificata = daSalvare.length > 0;
  useEffect(() => { onModificata?.(modificata); }, [modificata, onModificata]);
  useEffect(() => () => onModificata?.(false), [onModificata]);

  const aggiorna = () => {
    refreshFinancialQueries(queryClient);
    refreshMaterialQueries(queryClient);
    for (const k of ["fattura-ricevuta-riepilogo", "fatture-ricevute", "fatture-quote-ordini", "linked-purchase-orders", "unlinked-purchase-orders"]) void queryClient.invalidateQueries({ queryKey: [k] });
  };
  const esegui = async (cosa: "salva" | "stacca", lavoro: () => Promise<void>) => {
    if (occupato.current) return;
    occupato.current = true;
    setInCorso(cosa);
    try {
      await lavoro();
    } catch (e) {
      toast.error(t("Collegamento non salvato"), { description: messaggioErrore(e) });
    } finally {
      // Con più ordini il primo può essere già passato: si rilegge comunque.
      aggiorna();
      occupato.current = false;
      setInCorso(null);
    }
  };
  const salva = () => esegui("salva", async () => {
    for (const o of daSalvare) {
      const { id, codice } = scelte[o.id];
      // `is null`: se nel frattempo un collega ha già dato la commessa all'ordine, non gliela si cambia.
      const { data, error } = await supabase.from("purchase_orders").update({ order_id: id })
        .eq("id", o.id).eq("company_id", companyId).is("order_id", null).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error(t("L’ordine {numero} ha già una commessa, oppure non hai il permesso di modificarlo.", { numero: o.oda_number }));
      const { error: diario } = await supabase.from("order_events" as never).insert({
        order_id: id, company_id: companyId, event_type: "ordine_fornitore_collegato", payload: { po_id: o.id, order_code: codice },
      } as never);
      if (diario) logger.error("[CommessaDellOrdine] evento diario non registrato:", diario);
    }
    toast.success(t("Commessa collegata"));
    onFatto();
  });
  const stacca = () => esegui("stacca", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any).rpc("collega_fattura_a_ordini", { p_fattura_id: fatturaId, p_quote: [] });
    if (error) throw error;
    toast.success(t("Fattura scollegata dagli ordini"));
  });

  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted-foreground">
        {senza.length
          ? t("La commessa di questa fattura è quella del suo ordine d’acquisto, che non ne ha ancora una. Sceglila qui: vale per tutto l’ordine.")
          : t("La commessa di questa fattura è quella del suo ordine d’acquisto. Per cambiarla apri l’ordine.")}
      </p>
      {daDare.length > 0 && !puoModificareOrdine && <p className="text-xs text-muted-foreground">{t("Per dare la commessa all’ordine serve il permesso di modificare le commesse.")}</p>}
      <ul className="space-y-2">
        {ordini.map((o) => (
          <li key={o.id} className="grid items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(7rem,max-content)_minmax(0,1fr)]">
            <Link to={`/azienda/ordini-acquisto/${o.id}`} className="font-medium text-primary hover:underline">{o.oda_number}</Link>
            {o.commessa ? <span>{o.commessa.order_code}</span> : o.destinazioni ? <span className="text-muted-foreground">{t("Le destinazioni sono sulle righe dell’ordine.")}</span> : !puoModificareOrdine ? <span className="text-muted-foreground">{t("Nessuna")}</span> : (
              <OrderSelectCombobox filtroIniziale="all" generaliSempre companyId={companyId} value={scelte[o.id]?.id} placeholder={t("Cerca la commessa…")}
                ariaLabel={t("Commessa di {numero}", { numero: o.oda_number })}
                onChange={(id, ordine) => setScelte((s) => ({ ...s, [o.id]: { id, codice: ordine?.order_code ?? "" } }))} />
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        {chiedeStacco ? (
          <div role="alert" className="flex w-full flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
            <span className="min-w-0 flex-1">{t("La fattura esce da {ordini} e le sue quote sugli ordini si tolgono. Poi scegli tu le commesse.", { ordini: ordini.map((o) => o.oda_number).join(", ") })}</span>
            <Button type="button" variant="ghost" size="sm" disabled={!!inCorso} onClick={() => setChiedeStacco(false)}>{t("Annulla")}</Button>
            <Button type="button" size="sm" disabled={!!inCorso} onClick={() => void stacca()}>{inCorso === "stacca" && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}{t("Stacca")}</Button>
          </div>
        ) : contabilizzata ? <p className="text-xs text-muted-foreground">{t("La fattura è già nei costi dell’ordine: non si può più staccare.")}</p> : (
          <button type="button" className="text-left text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground disabled:opacity-50" disabled={!!inCorso} onClick={() => setChiedeStacco(true)}>
            {t("Stacca dall’ordine e dividi tra più commesse")}
          </button>
        )}
        {senza.length > 0 && !chiedeStacco && (
          <Button type="button" disabled={!!inCorso || !daSalvare.length} onClick={() => void salva()}>
            {inCorso === "salva" && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}{t("Salva")}
          </Button>
        )}
      </div>
    </div>
  );
}
