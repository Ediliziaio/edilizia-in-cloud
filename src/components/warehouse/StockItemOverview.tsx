import { Link } from "react-router-dom";
import { MapPin } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { isSottoScorta, type StockItem } from "@/types/warehouse";
import type { InArrivoArticolo } from "@/hooks/useMagazzinoRiepilogo";
import { formatCurrency } from "@/lib/formatters";
import { valoreGiacenza } from "@/lib/magazzino/valoreGiacenza";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Situazione di un articolo nella finestra di dettaglio del magazzino.
 *
 * 25/12/2026: sei numeri nella fascia comune e, sotto, solo ciò che conta oggi (dove sta, se è sotto scorta,
 * cosa deve arrivare). L'anagrafica è in `DatiArticolo`, più in basso nella scheda.
 */
export function StockItemOverview({ item, sectionName, warehouseName, inArrivo, arriviUnavailable, canViewCosts }: {
  item: StockItem;
  sectionName?: string;
  warehouseName?: string;
  inArrivo?: InArrivoArticolo;
  arriviUnavailable?: boolean;
  canViewCosts: boolean;
}) {
  const t = useT();
  const quantity = (n: number) => Number(n).toLocaleString(intlCampo(), { maximumFractionDigits: 6 });
  const um = item.unita_misura || undefined;
  const disponibile = Number(item.quantity_available ?? item.quantity);
  const sottoScorta = isSottoScorta(item);
  const valore = valoreGiacenza(item);
  const arrivo = !arriviUnavailable && inArrivo && inArrivo.quantita > 0 ? inArrivo.quantita : 0;

  return <section aria-label={t("Situazione articolo")} className="min-w-0 space-y-2">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
      {(item.internal_code || item.barcode) && <span className="font-mono text-xs">{item.internal_code || item.barcode}</span>}
      {(warehouseName || sectionName) && <span className="inline-flex min-w-0 items-center gap-1"><MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{[warehouseName, sectionName].filter(Boolean).join(" · ")}</span>}
      {(sottoScorta || disponibile <= 0) && <Badge variant="outline" className={sottoScorta ? "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : "text-muted-foreground"}>{sottoScorta ? t("Sotto scorta") : t("Non disponibile")}</Badge>}
    </div>
    <FasciaNumeri>
      <Dato nome={t("Giacenza")} valore={quantity(item.quantity)} extra={um} />
      <Dato nome={t("Impegnato")} valore={quantity(item.quantity_reserved ?? 0)} extra={um} />
      <Dato nome={t("Disponibile")} valore={quantity(disponibile)} extra={um} tono={sottoScorta ? "fare" : undefined} />
      <Dato nome={t("In arrivo")} valore={arriviUnavailable ? "—" : quantity(arrivo)} extra={arriviUnavailable ? undefined : um} />
      <Dato nome={t("Scorta minima")} valore={item.min_stock_level ? quantity(item.min_stock_level) : "—"} extra={item.min_stock_level ? um : undefined} />
      {canViewCosts && <Dato nome={t("Valore totale")} valore={valore.valore == null ? t("Da valorizzare") : formatCurrency(valore.valore)} />}
    </FasciaNumeri>
    {item.description && <p className="text-sm text-muted-foreground">{item.description}</p>}
    {arriviUnavailable ? <p className="text-sm text-muted-foreground">{t("Arrivi non verificati: consulta gli ordini fornitore.")}</p> : inArrivo && inArrivo.quantita > 0 && <div className="text-sm">
      <p>{t("{quantita} {unita} previste, escluse dalla giacenza disponibile.", { quantita: quantity(inArrivo.quantita), unita: item.unita_misura || t("unità") })}</p>
      <ul className="mt-0.5 flex flex-wrap gap-x-3">{inArrivo.ordini.map((order) => <li key={order.id}><Link className="text-primary hover:underline" to={`/azienda/ordini-acquisto/${order.id}`}>{order.numero}</Link>{order.consegna && <span className="text-muted-foreground"> · {new Date(`${order.consegna.slice(0, 10)}T12:00:00`).toLocaleDateString(intlCampo())}</span>}</li>)}</ul>
    </div>}
  </section>;
}

/** L'anagrafica: serve di rado, sta sotto i movimenti. */
export function DatiArticolo({ item, supplierName, sectionName, warehouseName, canViewCosts }: {
  item: StockItem; supplierName?: string; sectionName?: string; warehouseName?: string; canViewCosts: boolean;
}) {
  const t = useT();
  const valore = valoreGiacenza(item);
  const voci: Array<[string, string]> = [
    // Il codice è già in cima alla scheda; il barcode compare qui solo se è un altro codice.
    ...(item.internal_code && item.barcode ? [["Barcode", item.barcode] as [string, string]] : []),
    ["Unità di misura", item.unita_misura || t("Non indicata")],
    ["Magazzino", warehouseName || t("Non indicato")],
    ["Ubicazione / zona", sectionName || t("Non indicata")],
    ["Fornitore", supplierName || t("Non indicato")],
  ];
  if (canViewCosts) {
    voci.push(["Costo unitario", valore.costo == null ? t("Da definire") : `${formatCurrency(valore.costo)}${valore.provvisorio ? ` · ${t("provvisorio")}` : ""}`]);
    voci.push(["IVA", item.vat_rate != null ? `${item.vat_rate}%` : "—"]);
  }
  voci.push(["Tracciamento", item.tracking_mode === "serialized" ? t("Con matricola") : t("A quantità")]);
  if (item.requires_warranty || item.default_warranty_months) voci.push(["Garanzia", item.default_warranty_months ? t("{n} mesi", { n: item.default_warranty_months }) : t("Obbligatoria")]);
  voci.push(["Ultimo aggiornamento", item.updated_at ? new Date(item.updated_at).toLocaleDateString(intlCampo()) : "—"]);
  return <section aria-label={t("Dati dell'articolo")} className="space-y-1.5 border-t pt-3">
    <h3 className="text-sm font-semibold">{t("Dati dell'articolo")}</h3>
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm md:grid-cols-4">
      {voci.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-xs text-muted-foreground">{t(label)}</dt><dd className="truncate" title={value}>{value}</dd></div>)}
    </dl>
  </section>;
}
