import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { documentiDb as db } from "@/lib/ddt/documentiPersistenti";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { consumoAcquisto } from "@/lib/orders/consumoAcquisto";
import { readAllOrderRows } from "@/lib/orders/listScope";

type Ordine = { id: string; ordinato: number; registrato: number; oda_number: string | null };
type Riga = { id: string; purchase_order_id: string; quantity: number; order_item_id: string | null; unit_of_measure: string; line_total: number };
type Consegna = { riga_id: string; purchase_order_item_id: string; order_item_id: string; quantita: number; unita_misura: string; tipo: string };
type Quota = { id: string; ddt_riga: string; quantita_ddt: number; rettifica_di: string | null; fattura: { stato: string } | null };

async function leggi(company: string, order: string, signal: AbortSignal) {
  const [saldi, righe, consegne] = await Promise.all([
    readAllOrderRows((a,b) => supabase.rpc("saldi_materiali_cantiere", { p_order_id: order }).order("riga").range(a,b).abortSignal(signal)),
    readAllOrderRows<Riga>((a,b) => db.from("purchase_order_items")
      .select("id,purchase_order_id,quantity,order_item_id,unit_of_measure,line_total,purchase_orders!inner(order_id,status)")
      .eq("company_id",company).eq("purchase_orders.order_id",order).in("purchase_orders.status",["inviato","confermato","parziale","ricevuto"])
      .order("id").range(a,b).abortSignal(signal)),
    readAllOrderRows<Consegna>((a,b) => db.from("ddt_consegne")
      .select("riga_id,purchase_order_item_id,order_item_id,quantita,unita_misura,tipo")
      .eq("company_id",company).eq("order_id",order).eq("destinazione","cantiere").order("id").range(a,b).abortSignal(signal)),
  ]);
  const ids = [...new Set(consegne.map(c => c.riga_id).filter(Boolean))];
  const quote: Quota[] = [];
  for (let i=0; i<ids.length; i+=80) {
    quote.push(...await readAllOrderRows<Quota>((a,b) => db.from("fattura_ddt_quantita")
      .select("id,ddt_riga,quantita_ddt,rettifica_di,fattura:fatture_ricevute(stato)")
      .eq("company_id",company).in("ddt_riga",ids.slice(i,i+80)).order("id").range(a,b).abortSignal(signal)));
  }
  return { saldi, righe, consegne, quote };
}

function riconcilia(o: Ordine, { saldi, righe, consegne, quote }: Awaited<ReturnType<typeof leggi>>) {
  const articoli = righe.filter(r => r.purchase_order_id === o.id);
  const r = articoli[0];
  if (articoli.length !== 1 || !r.order_item_id || !r.unit_of_measure || r.line_total !== o.ordinato ||
      righe.filter(x => x.order_item_id === r.order_item_id).length !== 1) return null;
  const saldo = saldi.find(s => s.riga === r.order_item_id);
  if (!saldo || saldo.disponibili == null || !saldo.usati) return null;
  const bolle = consegne.filter(c => c.order_item_id === r.order_item_id);
  if (!bolle.length || bolle.some(c => c.tipo !== "ingresso" || c.purchase_order_item_id !== r.id ||
    c.unita_misura !== r.unit_of_measure || consegne.filter(x => x.riga_id === c.riga_id).length !== 1) ||
    bolle.reduce((s,c) => s+c.quantita,0) !== saldo.consegnati) return null;
  const q = quote.filter(x => bolle.some(c => x.ddt_riga === c.riga_id));
  if (q.some(x => x.rettifica_di || x.fattura?.stato !== "contabilizzata")) return null;
  return consumoAcquisto({ usati: saldo.usati, rientrati: saldo.rientrati, consegnati: saldo.consegnati, quantita: r.quantity, ordinato: o.ordinato,
    registrato: o.registrato, fatturati: q.reduce((s,x) => s+x.quantita_ddt,0) });
}

export function ConsumiAcquisti({ orderId, ordini }: { orderId: string; ordini: Ordine[] }) {
  const t = useT();
  const { effectiveCompany, user, role, viewAsRole, viewAsUserId } = useAuth();
  const p = usePermissions();
  const company = effectiveCompany?.id;
  const attivo = !!company && !!user && !p.isLoading && !p.loadError && !p.actionPolicyInvalid &&
    p.canViewWarehouse && p.canViewCosts && p.canManagePurchasing && p.canViewBilling;
  const lettura = useQuery({
    queryKey: ["commessa-consumi-acquisti",company,orderId,user?.id,role,viewAsRole,viewAsUserId,p.actionPermissionsRevision],
    enabled: attivo, staleTime: 60_000, retry: 1,
    queryFn: ({signal}) => leggi(company!,orderId,signal),
  });
  if (!attivo) return null;
  if (lettura.isError) return <button type="button" className="min-h-10 underline" onClick={() => void lettura.refetch()}>{t("Materiali")} · {t("Riprova")}</button>;
  if (!lettura.data || lettura.isFetching || lettura.isPaused) return <p role="status">{t("Aggiornamento in corso…")}</p>;
  const dati = lettura.data;
  return <ul className="space-y-2 py-2">{ordini.map(o => {
    const d = riconcilia(o,dati);
    return <li key={o.id}><b>{o.oda_number ?? t("Ordine di acquisto")}</b> · {d ?
      <>{t("Consumo")} ≈ {formatCurrency(d.consumato)} · {t("Da fatturare")} ≈ {formatCurrency(d.provvisorio)} · {t("Residuo")} ≈ {formatCurrency(d.residuo)}</>
      : t("Importo da verificare")}</li>;
  })}</ul>;
}
