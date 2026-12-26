import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { leggiEconomiaCommesse } from "@/lib/economiaCommesse";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { QuoteCard } from "@/components/marketing/preventivi/ui/builderUI";
import { Button } from "@/components/ui/button";
import type { orderMoneyAuthorization } from "@/lib/authorization/orderMoneyAccess";

const PAGE = 25;
type Access = ReturnType<typeof orderMoneyAuthorization>;
export function OrderAuthorizedMoney({ orderId, companyId, access }: { orderId: string; companyId: string; access: Access }) {
  const t = useT(), [page, setPage] = useState(0);
  const contract = useQuery({
    queryKey: ["order-authorized-contract", companyId, orderId], enabled: access.contract,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.from("orders").select("total_amount,vat_rate,payment_type").eq("company_id", companyId).eq("id", orderId).abortSignal(signal).single();
      if (error) throw error;return data;
    },
  });
  const totals = useQuery({
    queryKey: ["order-authorized-totals", companyId, orderId], enabled: access.totals,
    queryFn: async ({ signal }) => (await leggiEconomiaCommesse<{ id: string; preventivo_totale: number | null }>([orderId], { companyId, signal, colonne: "id,preventivo_totale" }))[0],
  });
  const prices = useQuery({
    queryKey: ["order-authorized-prices", companyId, orderId, page], enabled: access.prices,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.from("order_items").select("id,name,quantity,unit_price,discount_percent").eq("order_id", orderId).order("id").range(page * PAGE, (page + 1) * PAGE - 1).abortSignal(signal);
      if (error) throw error;return data ?? [];
    },
  });
  const money = (value: number | null | undefined) => value == null ? "—" : formatCurrency(value);
  return <div className="space-y-4" data-testid="order-authorized-money">
    {access.contract && <QuoteCard title={t("Importi contrattuali")}>
      {contract.isError ? <p role="alert">{t("Dati non disponibili. Riprova.")}</p> : contract.isPending ? <p role="status">{t("Caricamento…")}</p> : <dl className="grid grid-cols-2 gap-2 text-sm">
        <dt>{t("Imponibile contratto")}</dt><dd>{money(contract.data?.total_amount)}</dd>
        <dt>{t("IVA")}</dt><dd>{contract.data?.vat_rate == null ? "—" : `${contract.data.vat_rate}%`}</dd>
      </dl>}
    </QuoteCard>}
    {access.totals && <QuoteCard title={t("Totali autorizzati")}>
      {totals.isError ? <p role="alert">{t("Dati non disponibili. Riprova.")}</p> : totals.isPending ? <p role="status">{t("Caricamento…")}</p> : <dl className="grid grid-cols-2 gap-2 text-sm"><dt>{t("Totale pattuito con lavori extra approvati")}</dt><dd>{money(totals.data?.preventivo_totale)}</dd></dl>}
    </QuoteCard>}
    {access.prices && <QuoteCard title={t("Prezzi di vendita")}>
      {prices.isError ? <p role="alert">{t("Dati non disponibili. Riprova.")}</p> : prices.isPending ? <p role="status">{t("Caricamento…")}</p> : <>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>{t("Articolo")}</th><th>{t("Quantità")}</th><th>{t("Prezzo unitario")}</th><th>{t("Sconto")}</th></tr></thead><tbody>
          {prices.data.map(item => <tr key={item.id}><td>{item.name}</td><td>{item.quantity ?? "—"}</td><td>{money(item.unit_price)}</td><td>{item.discount_percent == null ? "—" : `${item.discount_percent}%`}</td></tr>)}
        </tbody></table></div>
        {!prices.data.length && <p>{t("Nessun articolo")}</p>}
        <div className="mt-3 flex justify-end gap-2"><Button variant="outline" disabled={page === 0 || prices.isFetching} onClick={() => setPage(n => n - 1)}>{t("Precedente")}</Button><Button variant="outline" disabled={prices.data.length < PAGE || prices.isFetching} onClick={() => setPage(n => n + 1)}>{t("Successivo")}</Button></div>
      </>}
    </QuoteCard>}
  </div>;
}
