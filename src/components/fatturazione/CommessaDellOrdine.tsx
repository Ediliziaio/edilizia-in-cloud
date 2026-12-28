/**
 * La commessa di una fattura che sta su un ordine d'acquisto (28/12/2026).
 *
 * Il costo di quella fattura arriva sulla commessa passando dall'ordine: i margini saltano i costi legati a un ordine e
 * contano l'ordine. Quindi non si possono scrivere le quote sulla fattura (il costo sparirebbe dalla commessa senza dirlo):
 * si dà la commessa all'ordine, oppure si stacca la fattura dall'ordine e la si divide. Prima non si poteva fare né l'una
 * né l'altra cosa: con un ordine senza commessa la riga diceva «Nessuna» e il pulsante spariva.
 */
import { useRef, useState } from "react";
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

export interface OrdineDellaFattura { id: string; oda_number: string; commessa: { id: string; order_code: string } | null }

export function CommessaDellOrdine({ companyId, fatturaId, ordini, contabilizzata, onFatto }: {
  companyId: string; fatturaId: string; ordini: OrdineDellaFattura[];
  /** Il costo c'è già ed è dell'ordine: la fattura non si stacca più. */
  contabilizzata: boolean;
  onFatto: () => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const [scelte, setScelte] = useState<Record<string, { id: string; codice: string }>>({});
  const [inCorso, setInCorso] = useState<"salva" | "stacca" | null>(null);
  const occupato = useRef(false);
  const senza = ordini.filter((o) => !o.commessa);
  const daSalvare = senza.filter((o) => scelte[o.id]);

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
      <ul className="space-y-2">
        {ordini.map((o) => (
          <li key={o.id} className="grid items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(7rem,max-content)_minmax(0,1fr)]">
            <Link to={`/azienda/ordini-acquisto/${o.id}`} className="font-medium text-primary hover:underline">{o.oda_number}</Link>
            {o.commessa ? <span>{o.commessa.order_code}</span> : (
              <OrderSelectCombobox filtroIniziale="all" generaliSempre companyId={companyId} value={scelte[o.id]?.id} placeholder={t("Cerca la commessa…")}
                ariaLabel={t("Commessa di {numero}", { numero: o.oda_number })}
                onChange={(id, ordine) => setScelte((s) => ({ ...s, [o.id]: { id, codice: ordine?.order_code ?? "" } }))} />
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        {contabilizzata ? <p className="text-xs text-muted-foreground">{t("La fattura è già nei costi dell’ordine: non si può più staccare.")}</p> : (
          <button type="button" className="text-left text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground disabled:opacity-50" disabled={!!inCorso} onClick={() => void stacca()}>
            {t("Stacca dall’ordine e dividi tra più commesse")}
          </button>
        )}
        {senza.length > 0 && (
          <Button type="button" disabled={!!inCorso || !daSalvare.length} onClick={() => void salva()}>
            {inCorso === "salva" && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}{t("Salva")}
          </Button>
        )}
      </div>
    </div>
  );
}
