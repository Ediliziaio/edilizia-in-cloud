/**
 * La bolla si ferma se dello stesso fornitore c'è merce arrivata senza bolla (difetto 102): l'avviso resta
 * nella scheda e porta all'ordine, dove la si collega o si segna che è un'altra consegna.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Il rifiuto che il database dà per le ricezioni ancora da collegare. */
export const bloccataDaRicezioni = (messaggio: string) => /ricezioni precedenti da collegare/i.test(messaggio);

type Ordine = { id: string; oda_number: string | null };

async function ordiniDaCollegare(companyId: string, supplierId: string | null, ddtId: string): Promise<Ordine[]> {
  let q = supabase
    .from("purchase_orders")
    .select("id, oda_number, purchase_order_items!inner(quantity_received)")
    .eq("company_id", companyId)
    .gt("purchase_order_items.quantity_received", 0)
    .order("created_at", { ascending: false })
    .limit(30);
  if (supplierId) q = q.or(`supplier_id.eq.${supplierId},supplier_id.is.null`);
  const { data, error } = await q;
  if (error) throw error;
  const trovati = await Promise.all(((data ?? []) as unknown as Ordine[]).map(async (o) => {
    const risposta = await supabase.rpc("ricezione_autonoma_candidati_ddt" as never, { p_oda: o.id, p_dopo_ricezione: null, p_dopo_riga: null } as never);
    const candidati = (risposta.data as unknown as { candidati?: Array<{ ddt_id: string; esclusa: boolean; residuo_ricezione: number }> } | null)?.candidati ?? [];
    return candidati.some((c) => c.ddt_id === ddtId && !c.esclusa && Number(c.residuo_ricezione) > 0) ? o : null;
  }));
  return trovati.filter((o): o is Ordine => !!o);
}

export function AvvisoRicezioniPrecedenti({ companyId, supplierId, ddtId }: { companyId: string; supplierId: string | null; ddtId: string }) {
  const t = useT();
  const ordini = useQuery({
    queryKey: ["bolla-ricezioni-da-collegare", companyId, supplierId, ddtId],
    queryFn: () => ordiniDaCollegare(companyId, supplierId, ddtId),
    staleTime: 0,
  });
  return (
    <div role="alert" className="space-y-1 rounded-md border border-orange-200 bg-card p-3 text-sm">
      <p>{t("La bolla non è confermata: c’è merce arrivata senza bolla. Apri l’ordine per collegarla o segnare che è un’altra consegna, poi conferma di nuovo.")}</p>
      {!ordini.isLoading && (
        <ul className="flex flex-wrap gap-3">
          {ordini.data?.length
            ? ordini.data.map((o) => (
              <li key={o.id}><Link className="text-primary underline" to={`/azienda/ordini-acquisto/${o.id}`}>{t("Apri l'ordine d'acquisto {numero}", { numero: o.oda_number ?? "" })}</Link></li>
            ))
            : <li><Link className="text-primary underline" to="/azienda/ordini-acquisto">{t("Apri l’ordine d’acquisto")}</Link></li>}
        </ul>
      )}
    </div>
  );
}
