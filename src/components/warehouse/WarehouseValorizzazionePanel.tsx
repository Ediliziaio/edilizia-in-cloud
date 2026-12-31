/**
 * Pannello Valorizzazione Magazzino — KPI + tabella articoli con metodo
 * MEDIA / FIFO / LIFO selezionabile.
 *
 * Usa wh_get_valorizzazione (RPC): «media» è il costo della scheda, lo stesso delle rimanenze a oggi;
 * FIFO e LIFO leggono i lotti di stock_lotti, e dove il costo del lotto non si sa usano la media.
 *
 * Bug pre-fix: il valore di magazzino non veniva mai calcolato → "Rimanenze"
 * nello SP riclassificato era sempre 0.
 */

import { Button } from "@/components/ui/button";
import { lazy, Suspense, useState, type ReactNode } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { BarraElenco, VisteElenco } from "@/components/orders/BarraElenco";
import { DaSistemare } from "@/components/shared/DaSistemare";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import {
  useValorizzazione, type ValorizzazioneMethod,
} from "@/hooks/warehouse/useWarehouseValorizzazione";
import { riepilogoValore } from "@/lib/magazzino/riepiloghiMagazzino";
import { formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { Calculator, FileText, TrendingUp } from "lucide-react";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { usePermissions } from "@/hooks/usePermissions";
import { AssegnaUnitaDialog } from "./AssegnaUnitaDialog";
import { ArticoloMagazzinoDialog } from "./ArticoloMagazzinoDialog";

const RimanenzeAllaData = lazy(() => import("./RimanenzeAllaData"));

interface Props {
  warehouseId?: string | null;
  /** Lo stesso deposito col suo nome, per la stampa. */
  magazzino?: { id: string; nome: string } | null;
  /** Inventario | Lotti | Valore, a destra nella barra. */
  sottoViste?: ReactNode;
}

export function WarehouseValorizzazionePanel({ warehouseId = null, magazzino = null, sottoViste }: Props) {
  const t = useT();
  const [method, setMethod] = useState<ValorizzazioneMethod>("media");
  const [assegnaUnita, setAssegnaUnita] = useState(false);
  const [rimanenze, setRimanenze] = useState(false);
  const { effectiveCompany } = useAuth();
  const [articoloAperto, setArticoloAperto] = useState<string | null>(null);
  const permissions = usePermissions();
  const q = useValorizzazione(method, warehouseId);

  if (q.isLoading) {
    return <div className="space-y-3"><Skeleton className="h-11 w-full rounded-xl" /><BarraElenco label={t("Metodo")} destra={sottoViste}>{null}</BarraElenco><Skeleton className="h-[320px] w-full rounded-xl" /></div>;
  }
  if (q.isError) {
    return (
      <div className="space-y-3"><BarraElenco label={t("Metodo")} destra={sottoViste}>{null}</BarraElenco>
      <Card className="rounded-2xl border-destructive/30 bg-destructive/5">
        <CardContent className="p-4 text-sm text-destructive">
          {t("Impossibile verificare la valorizzazione.")} <Button variant="outline" size="sm" onClick={()=>void q.refetch()}>{t("Riprova valorizzazione")}</Button>
        </CardContent>
      </Card></div>
    );
  }
  if (!q.data) return null;

  const { kpi, articoli } = q.data;
  const summary = riepilogoValore(articoli);
  const avvisi = [
    articoli.some((a) => a.copertura_lotti_incompleta) && t("Valore stimato per gli articoli con lotti incompleti: la quota senza lotto usa il costo medio registrato in magazzino."),
    articoli.some((a) => a.prezzo_da_definire) && t("Valore parziale: alcuni articoli hanno prezzi ancora da confermare."),
    kpi.n_articoli > 0 && kpi.n_articoli_con_lotti === 0 && t("La valorizzazione usa il costo unitario dell'anagrafica articoli (fallback). Per un calcolo preciso FIFO/LIFO, registra i carichi con bolle di ricezione con costo unitario. In quel modo ogni lotto entra a magazzino col suo prezzo storico."),
  ].filter((avviso): avviso is string => !!avviso);

  return (
    <div className="space-y-3">
      {/* 23/12/2026: numeri nella fascia comune, metodo a sinistra e viste a destra nella barra; gli avvisi
          (prima fino a tre strisce gialle) stanno in «Da sistemare». */}
      <OperationalSummary label={t("Valorizzazione Magazzino")} title={t("Riepilogo")} icon={Calculator}
        note={t("Costo dei materiali in giacenza secondo il metodo selezionato. Confluisce nella voce \"Rimanenze\" dello Stato Patrimoniale.")}>
        <OperationalSummaryMetric label={t("Valore totale magazzino")} value={formatCurrency(kpi.valore_totale)} hint={`${t("Metodo:")} ${method}`} />
        <OperationalSummaryMetric label={t("Articoli a stock")} value={summary.articoli} hint={t("{conLotti} con tracciamento lotti", { conLotti: String(summary.conLotti ?? "") })} />
        <OperationalSummaryMetric label={t("Quantità per unità")} value={summary.quantita.length ? summary.quantita.map(([unit, quantity]) => `${quantity.toLocaleString(intlCampo(), { maximumFractionDigits: 6 })} ${unit}`).join(" · ") : "—"} />
        <OperationalSummaryMetric label={t("Valore senza lotti")} value={formatCurrency(summary.valoreSenzaLotti)} hint={t("calcolato dal costo anagrafico")} />
        <DaSistemare n={avvisi.length + (summary.unitaDaVerificare > 0 ? 1 : 0)}>
          {summary.unitaDaVerificare > 0 && <li className="px-3 py-1.5 text-sm">
            {t("{unitaDaVerificare} articoli con unità da verificare", { unitaDaVerificare: String(summary.unitaDaVerificare ?? "") })}
            {permissions.canEditWarehouse && <Button variant="link" className="ml-1 h-auto p-0 text-sm font-semibold" onClick={() => setAssegnaUnita(true)}>{t("Assegna l'unità")}</Button>}
          </li>}
          {avvisi.map((avviso) => <li key={avviso} className="px-3 py-1.5 text-sm">{avviso}</li>)}
        </DaSistemare>
      </OperationalSummary>

      <BarraElenco label={t("Metodo")} destra={sottoViste}>
        <VisteElenco label={t("Metodo")} valore={method} onCambia={setMethod} viste={[
          { id: "media", nome: t("Costo medio") },
          { id: "fifo", nome: "FIFO" },
          { id: "lifo", nome: "LIFO" },
        ]} />
        <Button size="sm" variant="outline" className="h-8" onClick={() => setRimanenze(true)}><FileText aria-hidden="true" />{t("Rimanenze a una data")}</Button>
      </BarraElenco>
      {rimanenze && effectiveCompany?.id && <Suspense fallback={null}><RimanenzeAllaData companyId={effectiveCompany.id} magazzino={magazzino} onClose={() => setRimanenze(false)} /></Suspense>}

      {assegnaUnita && (
        <AssegnaUnitaDialog
          open
          onOpenChange={setAssegnaUnita}
          articoli={articoli.filter((a) => Number(a.quantity) > 0 && !a.unita_misura?.trim())}
        />
      )}

      {/* Clic sulla riga = la finestra dell'articolo, come nelle Giacenze (26/11/2026). */}
      {articoloAperto && <ArticoloMagazzinoDialog stockItemId={articoloAperto} onClose={() => setArticoloAperto(null)} />}

      {/* Tabella dettaglio */}
      <Card className="rounded-xl">
        <CardContent className="p-0">
          {articoli.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              {t("Nessun articolo a magazzino.")}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl">
              <table className="w-full text-sm">
                <thead className="bg-muted/40">
                  <tr>
                    <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                      {t("Articolo")}
                    </th>
                    <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                      {t("Codice")}
                    </th>
                    <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">
                      {t("Quantità")}
                    </th>
                    <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">
                      {t("Costo unit.")}
                    </th>
                    <th className="px-3 py-2 text-right text-xs font-medium text-muted-foreground">
                      {t("Valore")}
                    </th>
                    <th className="px-3 py-2 text-center text-xs font-medium text-muted-foreground">
                      {t("Lotti")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {articoli.map((a) => (
                    <tr key={a.id} className="cursor-pointer border-t hover:bg-muted/20 [&>td]:whitespace-nowrap [&>td]:py-1.5" onClick={() => setArticoloAperto(a.id)}>
                      <td className="max-w-[320px] truncate px-3 py-1.5 font-medium" title={a.name}>{a.name}</td>
                      <td className="px-3 py-2 font-mono text-xs text-muted-foreground">
                        {a.internal_code ?? "—"}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {a.quantity.toLocaleString(intlCampo())} {a.unita_misura ?? ""}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatCurrency(a.unit_cost)}
                      </td>
                      <td
                        className={cn(
                          "px-3 py-2 text-right tabular-nums font-semibold",
                          a.valore > 0 ? "text-foreground" : "text-muted-foreground",
                        )}
                      >
                        {formatCurrency(a.valore)}
                      </td>
                      <td className="px-3 py-2 text-center">
                        {a.ha_lotti ? (
                          <Badge variant="outline" className="bg-emerald-50 text-emerald-700 text-[10px]">
                            <TrendingUp className="mr-1 h-3 w-3" /> {t("tracciato")}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] text-muted-foreground">
                            {t("Costo medio")}
                          </Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t bg-muted/30 font-bold">
                  <tr>
                    <td className="px-3 py-2.5" colSpan={4}>{t("TOTALE MAGAZZINO ({method})", { method: String(method ?? "") })}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-base">
                      {formatCurrency(kpi.valore_totale)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
