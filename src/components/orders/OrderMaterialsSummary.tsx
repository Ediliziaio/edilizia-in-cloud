import { useState } from "react";
import { Link } from "react-router-dom";
import { useMaterialProcurement, useUnmappedPurchaseOrders } from "@/hooks/useMaterialProcurement";
import { planMaterial, type ProcurementItem } from "@/lib/orders/materialProcurement";
import { quantitaConUnita } from "@/lib/distinta/statoMateriale";
import { ContatoriFiltro } from "./ContatoriFiltro";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function OrderMaterialsSummary({ items, orderId, inRiquadro = false }: { items: ProcurementItem[]; orderId: string; /** Dentro il riquadro degli ordini: senza un bordo suo. */ inRiquadro?: boolean }) {
  const t = useT();
  const coverage = useMaterialProcurement(items);
  const unmapped = useUnmappedPurchaseOrders(orderId);
  const [aperta, setAperta] = useState<string | null>(null);
  // Dentro il riquadro degli ordini la spiegazione la dà il suo messaggio vuoto: due riquadri uno sull'altro erano uno di troppo.
  if (!items.length) return inRiquadro ? null : (
    <section aria-label={t("Flusso materiali")} className="rounded-lg border bg-muted/20 p-4 space-y-1">
      <h3 className="font-medium">{t("Organizza i materiali della commessa")}</h3>
      <p className="text-sm text-muted-foreground">{t("Aggiungi gli articoli e scegli il fornitore oppure la giacenza. Poi prepara l’ordine, registra le ricezioni e collega le uscite verso il cantiere.")}</p>
    </section>
  );
  if (coverage.isPending || coverage.isError || unmapped.isPending || unmapped.isError) return null; // The actionable panel owns loading/errors.
  const plans = items.map(i => planMaterial(i, coverage.data ?? []));
  const blocked = new Set((unmapped.data ?? []).map(o => o.supplier_id));
  const counts = [
    ["Da acquistare", plans.filter(p => p.canOrder && !blocked.has(p.item.supplier_id ?? ""))],
    ["In bozza OdA", plans.filter(p => p.drafted > 0)],
    ["In attesa di ricezione", plans.filter(p => p.issued > p.received)],
    ["Ricevuti", plans.filter(p => p.ricevuto)],
    ["Da verificare", plans.filter(p => p.review || p.overOrdered || blocked.has(p.item.supplier_id ?? ""))],
  ] as const;
  const elenco = counts.find(([label]) => label === aperta)?.[1] ?? [];
  return (
    <section aria-label={t("Riepilogo materiali")} className={inRiquadro ? undefined : "rounded-lg border bg-background p-4 max-sm:p-3"}>
      <ContatoriFiltro etichetta={t("Materiali per stato")} attivo={aperta} onScegli={setAperta}
        voci={counts.map(([label, righe]) => ({ chiave: label, etichetta: t(label), valore: righe.length, avviso: label === "Da verificare" }))} />
      {elenco.length > 0 && (
        <ul aria-label={t("Articoli: {stato}", { stato: t(aperta ?? "") })} className="mt-2 divide-y rounded-md border text-sm">
          {elenco.map(p => (
            <li key={p.item.id ?? p.item.name} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-2">
              <span className="min-w-0 font-medium">{p.item.name}</span>
              <span className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
                <span className="tabular-nums">{quantitaConUnita(Number(p.item.quantity), p.item.unita_misura)}</span>
                {p.ordini.map(o => <Link key={o.id} to={`/azienda/ordini-acquisto/${o.id}`} className="font-mono underline underline-offset-2">{o.oda_number}</Link>)}
              </span>
              {aperta === "Da verificare" && <span className="w-full text-xs text-muted-foreground">{p.review ?? (p.overOrdered ? t("Quantità ordinata superiore al previsto") : t("Il fornitore ha un ordine da riconciliare"))}</span>}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs text-muted-foreground max-sm:hidden">{t("Conteggio per articolo: una riga può essere acquistata o ricevuta in più parti. La bozza non è un ordine inviato; la ricezione non è il consumo in cantiere.")}</p>
    </section>
  );
}
