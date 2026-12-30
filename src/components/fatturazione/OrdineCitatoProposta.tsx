/**
 * La fattura cita un nostro ordine nei DatiOrdineAcquisto ma non è collegata: si propone il
 * collegamento con un clic (30/12/2026). Serve soprattutto alle fatture già contabilizzate, dove
 * «Collega» è nascosto e l'unica strada sembrava «Disfa».
 *
 * L'ordine lo riconosce il database (`acquisti_ordini_dal_numero`: numero, fornitore, anno, serie).
 * Il collegamento passa da `collega_fattura_a_ordini`, come il collegamento a mano.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";

export interface FatturaCheCita {
  id: string;
  company_cost_id?: string | null;
  xml_raw?: string | null;
}

export async function leggiOrdineCitato(fattura: FatturaCheCita, companyId: string) {
  const db = supabase as any;
  const { data, error } = await db.rpc("acquisti_ordini_dal_numero", { p_fattura: fattura.id });
  if (error) throw error;
  const citati = new Map<string, string>();
  for (const r of (data ?? []) as Array<{ esito: string; oda_id: string | null; oda_numero: string }>) {
    if (r.esito === "collegamento" && r.oda_id) citati.set(r.oda_id, r.oda_numero);
  }
  // Più ordini citati: le quote le decide una persona dalla scelta degli ordini.
  if (citati.size !== 1) return null;
  const [id, numero] = [...citati][0];

  const [ordine, rifiuti] = await Promise.all([
    db.from("purchase_orders").select("status").eq("id", id).eq("company_id", companyId).maybeSingle(),
    db.from("acquisti_collegamenti").select("id").eq("company_id", companyId).eq("da_tipo", "fattura_ricevuta")
      .eq("da_id", fattura.id).eq("a_tipo", "ordine").eq("a_id", id).in("stato", ["rifiutato", "annullato"]),
  ]);
  if (ordine.error) throw ordine.error;
  if (rifiuti.error) throw rifiuti.error;
  if (!["inviato", "confermato", "parziale", "ricevuto"].includes(ordine.data?.status) || rifiuti.data?.length) return null;

  // Stesso controllo del database quando si conferma un collegamento: fattura già contabilizzata e
  // ordine col costo della merce arrivata = il costo conterebbe due volte.
  let doppio = false;
  if (fattura.company_cost_id) {
    const costi = await db.from("company_costs").select("id").eq("company_id", companyId).eq("purchase_order_id", id).neq("id", fattura.company_cost_id);
    if (costi.error) throw costi.error;
    const ids = ((costi.data ?? []) as Array<{ id: string }>).map((c) => c.id);
    if (ids.length) {
      const conFattura = await db.from("fatture_ricevute").select("company_cost_id").eq("company_id", companyId).in("company_cost_id", ids);
      if (conFattura.error) throw conFattura.error;
      const usati = new Set(((conFattura.data ?? []) as Array<{ company_cost_id: string }>).map((r) => r.company_cost_id));
      doppio = ids.some((c) => !usati.has(c));
    }
  }
  return { id, numero, doppio };
}

export function OrdineCitatoProposta({ fattura, companyId, onCollegata }: { fattura: FatturaCheCita; companyId: string; onCollegata?: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { data: ordine } = useQuery({
    queryKey: ["fattura-ordine-citato", companyId, fattura.id, fattura.company_cost_id ?? null],
    enabled: !!fattura.xml_raw?.includes("DatiOrdineAcquisto"),
    queryFn: () => leggiOrdineCitato(fattura, companyId),
  });
  const collega = useMutation({
    mutationFn: async (odaId: string) => {
      const { error } = await (supabase as any).rpc("collega_fattura_a_ordini", { p_fattura_id: fattura.id, p_quote: [{ purchase_order_id: odaId }] });
      if (error) throw error;
    },
    onSuccess: () => {
      refreshFinancialQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["fatture-quote-ordini"] });
      onCollegata?.();
      toast.success(t("Fattura collegata all'ordine"));
    },
    onError: (e: Error) => toast.error(t("Errore: {message}", { message: e.message })),
  });
  if (!ordine) return null;
  return (
    <span className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      <span>{t("La fattura cita l'ordine {numero}.", { numero: ordine.numero })}</span>
      {ordine.doppio ? (
        <span className="text-muted-foreground">
          {t("Non si collega da qui: l'ordine ha già il costo della merce arrivata e si conterebbe due volte. Sistema prima il costo dell'ordine.")}
        </span>
      ) : (
        <Button variant="outline" size="sm" disabled={collega.isPending} onClick={() => collega.mutate(ordine.id)}>
          {t("Collega a {numero}", { numero: ordine.numero })}
        </Button>
      )}
    </span>
  );
}
