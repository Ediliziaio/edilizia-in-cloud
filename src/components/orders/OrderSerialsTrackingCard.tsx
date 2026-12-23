/**
 * «Seriali e garanzie» nella pagina commessa: gli articoli che hanno una matricola, con quanti
 * seriali sono assegnati e «Gestisci seriali» (manuale + scanner).
 *
 * Una matricola ce l'hanno gli articoli di magazzino tracciati pezzo per pezzo o con garanzia
 * obbligatoria, e quelli che ne hanno già una assegnata. Le righe libere della commessa (quasi
 * tutte: non sono collegate al magazzino) non si sa: restano sotto «Altri articoli».
 *
 * Una query sola per tutte le righe (batched), non una per riga.
 */
import { useMemo, useState } from "react";
import { Package, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RiquadroCommessa, StatoPill, TabellaCommessa, type ColonnaTabella } from "@/components/orders/TabellaCommessa";
import { AssignSerialsDialog } from "@/components/warehouse/AssignSerialsDialog";
import { useArticoliConSeriale, useStockUnitsByOrderItemIds, useSerialiCommessaSenzaRiga } from "@/hooks/warehouse/useStockUnits";
import type { OrderItemData } from "@/lib/orderUtils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface OrderSerialsTrackingCardProps {
  orderId: string;
  orderItems: OrderItemData[];
}

export function OrderSerialsTrackingCard({ orderId, orderItems }: OrderSerialsTrackingCardProps) {
  const t = useT();
  const [altriAperti, setAltriAperti] = useState(false);
  const [gestito, setGestito] = useState<OrderItemData | null>(null);

  // Solo materiali fisici con quantità positiva possono avere matricole.
  const trackableItems = useMemo(
    () => orderItems.filter((it) => (!it.natura_riga || it.natura_riga === "materiale") && (it.quantity ?? 0) > 0),
    [orderItems],
  );
  const itemIds = useMemo(() => trackableItems.map((it) => it.id), [trackableItems]);
  const { data: serialsByItem = new Map() } = useStockUnitsByOrderItemIds(itemIds);
  const { data: conSeriale = new Set<string>() } = useArticoliConSeriale(trackableItems.map((it) => it.stock_item_id ?? ""));

  const { data: senzaRiga = [], isError: erroreSenzaRiga } = useSerialiCommessaSenzaRiga(orderId);

  if (trackableItems.length === 0 && senzaRiga.length === 0 && !erroreSenzaRiga) return null;

  const assegnati = (it: OrderItemData): number => (serialsByItem.get(it.id) ?? []).length;
  const daSeguire = trackableItems.filter((it) => (it.stock_item_id && conSeriale.has(it.stock_item_id)) || assegnati(it) > 0);
  const altri = trackableItems.filter((it) => !daSeguire.includes(it));
  const complete = daSeguire.filter((it) => assegnati(it) >= (it.quantity ?? 0)).length;

  const colonne: ColonnaTabella<OrderItemData>[] = [
    { titolo: t("Articolo"), principale: true, cella: (it) => (
      <span className="flex flex-wrap items-center gap-2 font-medium">
        {it.name}
        {it.product_code && <span className="font-mono text-xs font-normal text-muted-foreground">{it.product_code}</span>}
      </span>
    ) },
    { titolo: t("Seriali"), cella: (it) => {
      const n = assegnati(it);
      const q = it.quantity ?? 0;
      return <StatoPill tono={n >= q ? "verde" : n > 0 ? "ambra" : "grigio"}>{n} / {q}</StatoPill>;
    } },
    { titolo: t("Azione"), intestazione: <span className="sr-only">{t("Azione")}</span>, destra: true, cella: (it) => (
      <Button variant="outline" size="sm" className="h-8" onClick={() => setGestito(it)}>
        <ScanLine className="mr-1.5 h-3.5 w-3.5" aria-hidden />{t("Gestisci seriali")}
      </Button>
    ) },
  ];

  return (
    <RiquadroCommessa icona={<Package className="h-4 w-4 text-orange-600" aria-hidden />} titolo={t("Seriali e garanzie")} conteggio={daSeguire.length}
      riassunto={daSeguire.length > 0 ? t("{completi} su {totale} completi", { completi: complete, totale: daSeguire.length }) : undefined}>
      <div className="space-y-3">
        {daSeguire.length > 0
          ? <TabellaCommessa etichetta={t("Seriali degli articoli")} colonne={colonne} righe={daSeguire} chiave={(it) => it.id} />
          : <p className="commessa-empty text-sm text-muted-foreground">{t("Nessuna matricola risulta collegata alle righe materiale elencate.")}</p>}
        {erroreSenzaRiga && <p role="alert" className="text-sm text-destructive">{t("Non è stato possibile controllare i seriali associati direttamente alla commessa.")}</p>}
        {senzaRiga.length > 0 && (
          <div className="rounded-md border p-3 space-y-2">
            <p className="font-medium">{t("Seriali della commessa da abbinare alle righe ({n})", { n: senzaRiga.length })}</p>
            <p className="text-sm text-muted-foreground">{t("Questi seriali sono associati alla commessa, ma non a una riga materiale. Non vengono conteggiati come assegnazioni complete.")}</p>
            <ul className="text-sm">{senzaRiga.map((u) => <li key={u.id}>{u.serial_number}</li>)}</ul>
          </div>
        )}
        {altri.length > 0 && (
          <Button variant="ghost" size="sm" className="h-8 text-muted-foreground" aria-expanded={altriAperti} onClick={() => setAltriAperti((v) => !v)}>
            {altriAperti ? t("Nascondi gli altri articoli") : t("Altri articoli ({n})", { n: altri.length })}
          </Button>
        )}
        {altriAperti && <TabellaCommessa etichetta={t("Altri articoli")} colonne={colonne} righe={altri} chiave={(it) => it.id} />}
      </div>
      {gestito && (
        <AssignSerialsDialog
          open
          onOpenChange={(aperto) => { if (!aperto) setGestito(null); }}
          orderId={orderId}
          orderItemId={gestito.id}
          expectedQty={gestito.quantity ?? 0}
          itemLabel={gestito.product_code ? `${gestito.name} · ${gestito.product_code}` : gestito.name}
        />
      )}
    </RiquadroCommessa>
  );
}
