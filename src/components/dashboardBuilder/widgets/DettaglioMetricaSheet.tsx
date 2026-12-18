/**
 * «Vedi le righe» — le righe che compongono il numero di una scheda, nel suo periodo.
 *
 * In testa: quante righe, il loro totale e il numero della scheda. Se i due non
 * coincidono lo si dice, con la differenza: non si nasconde e non si aggiusta.
 * Le righe si leggono solo quando il pannello si apre, a pagine, fino a 5.000.
 */
import { useMemo } from "react";
import { AlertTriangle, CheckCircle2, Download, Info, Loader2 } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { nomeMetrica } from "@/lib/dashboardBuilder/metricRegistry";
import {
  TETTO_RIGHE,
  confrontaColNumero,
  csvDelDettaglio,
  dataCsv,
  dettaglioDellaMetrica,
  giornoUtc,
  intervalloDettaglio,
  nomeFileCsv,
  numeroDellaScheda,
  scaricaFileCsv,
  totaleDelleRighe,
  valoreDellaRiga,
  type ColonnaDettaglio,
  type DettaglioMetrica,
  type RigaDettaglio,
} from "@/lib/dashboardBuilder/dettaglioMetrica";
import { useDettaglioMetrica } from "@/lib/dashboardBuilder/useDettaglioMetrica";
import type { DashboardWidget, ResolvedWidget } from "@/lib/dashboardBuilder/types";

/** A schermo se ne disegnano poche: il CSV le contiene tutte. */
const RIGHE_A_SCHERMO = 300;

const euro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
const intero = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 });

function mostra(def: DettaglioMetrica, n: number): string {
  return def.valuta ? euro.format(n) : intero.format(n);
}

function cella(colonna: ColonnaDettaglio, riga: RigaDettaglio, def: DettaglioMetrica): string {
  const v = riga[colonna.chiave];
  if (v == null || v === "") return "—";
  if (colonna.tipo === "importo") return euro.format(valoreDellaRiga(def, riga));
  if (colonna.tipo === "data") return dataCsv(v);
  if (colonna.tipo === "ora") return String(v).slice(0, 5);
  return String(v);
}

function Numero({ etichetta, valore, nota }: { etichetta: string; valore: string; nota?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">{etichetta}</p>
      <p className="text-base font-semibold tabular-nums truncate">{valore}</p>
      {nota && <p className="text-[10px] text-muted-foreground">{nota}</p>}
    </div>
  );
}

interface Props {
  widget: DashboardWidget;
  resolved: ResolvedWidget | undefined;
  aperto: boolean;
  onChiudi: () => void;
}

export default function DettaglioMetricaSheet({ widget, resolved, aperto, onChiudi }: Props) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const def = dettaglioDellaMetrica(widget.config?.metric);
  // L'intervallo si fissa all'apertura: è quello su cui è stato calcolato il numero.
  const intervallo = useMemo(
    () => intervalloDettaglio(widget, resolved),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [widget.id, resolved?.meta?.period_from, resolved?.meta?.period_to],
  );
  const lettura = useDettaglioMetrica({ def, companyId: effectiveCompany?.id, intervallo, aperto });

  if (!def) return null;

  const nome = widget.config?.title?.trim() || t(nomeMetrica(def.metrica));
  const righe = lettura.data?.righe ?? [];
  const troncato = lettura.data?.troncato ?? false;
  const totale = totaleDelleRighe(def, righe);
  const numero = numeroDellaScheda(widget, resolved);
  const confronto = lettura.data ? confrontaColNumero(totale, numero, troncato) : null;
  const periodo = intervallo
    ? t("Dal {dal} al {al}", { dal: dataCsv(giornoUtc(intervallo.da)), al: dataCsv(giornoUtc(intervallo.a)) })
    : null;

  const scarica = () => scaricaFileCsv(nomeFileCsv(nome, intervallo), csvDelDettaglio(def, righe, t));

  return (
    <Sheet open={aperto} onOpenChange={(o) => { if (!o) onChiudi(); }}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-2xl p-0 flex flex-col gap-0"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <SheetHeader className="px-5 pt-5 pb-3 border-b text-left space-y-1">
          <SheetTitle className="text-base leading-tight pr-8">{nome}</SheetTitle>
          <SheetDescription className="text-xs">
            {t("Le righe che compongono il numero.")}{periodo ? ` ${periodo}.` : ""}
          </SheetDescription>
        </SheetHeader>

        {!effectiveCompany?.id || !intervallo ? (
          <p className="p-5 text-sm text-muted-foreground">{t("Per questa scheda le righe non sono disponibili.")}</p>
        ) : lettura.isLoading ? (
          <div className="flex-1 flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> {t("Leggo le righe…")}
          </div>
        ) : lettura.isError ? (
          <div className="p-5 space-y-3">
            <p className="text-sm text-destructive flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              {t("Non sono riuscito a leggere le righe. Il numero della scheda resta quello mostrato.")}
            </p>
            <Button size="sm" variant="outline" onClick={() => lettura.refetch()}>{t("Riprova")}</Button>
          </div>
        ) : (
          <>
            <div className="px-5 py-3 border-b space-y-3">
              <div className="grid grid-cols-3 gap-3">
                <Numero etichetta={t("Righe")} valore={intero.format(righe.length)} />
                <Numero
                  etichetta={t("Totale delle righe")}
                  valore={mostra(def, totale)}
                  nota={troncato ? t("parziale") : undefined}
                />
                <Numero etichetta={t("Numero della scheda")} valore={numero == null ? "—" : mostra(def, numero)} />
              </div>

              {troncato && (
                <p role="status" className="text-xs rounded-md border border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200 px-3 py-2 flex items-start gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                  {t("Mostrate le prime {n} righe: ce ne sono altre. Il totale delle righe è parziale e non si confronta col numero della scheda. Restringi il periodo per vederle tutte.", { n: intero.format(TETTO_RIGHE) })}
                </p>
              )}
              {confronto?.esito === "coincide" && (
                <p role="status" className="text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  {t("Il totale delle righe coincide col numero della scheda.")}
                </p>
              )}
              {confronto?.esito === "diverso" && (
                <p role="alert" className="text-xs rounded-md border border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200 px-3 py-2 flex items-start gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                  <span>
                    {t("Il totale delle righe non coincide col numero della scheda: differenza {d}.", {
                      d: `${confronto.differenza > 0 ? "+" : "−"}${mostra(def, Math.abs(confronto.differenza))}`,
                    })}{" "}
                    {t("Può dipendere da righe che non hai il permesso di vedere, o da dati cambiati dopo l'ultimo aggiornamento della scheda.")}
                  </span>
                </p>
              )}
              {confronto?.esito === "senza_numero" && (
                <p role="status" className="text-xs text-muted-foreground flex items-start gap-1.5">
                  <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                  {t("Questa scheda non mostra un totale unico: le righe non si possono confrontare con un numero.")}
                </p>
              )}
            </div>

            <div className="flex-1 overflow-auto">
              {righe.length === 0 ? (
                <p className="p-5 text-sm text-muted-foreground">{t("Nessuna riga nel periodo.")}</p>
              ) : (
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-background border-b z-[1]">
                    <tr>
                      {def.colonne.map((c) => (
                        <th
                          key={c.chiave}
                          className={cn(
                            "px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap",
                            c.tipo === "importo" ? "text-right" : "text-left",
                          )}
                        >
                          {t(c.etichetta)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {righe.slice(0, RIGHE_A_SCHERMO).map((r, i) => (
                      <tr key={String(r.id ?? i)} className="border-b border-border/40 last:border-b-0">
                        {def.colonne.map((c) => (
                          <td
                            key={c.chiave}
                            className={cn(
                              "px-3 py-1.5 align-top",
                              c.tipo === "importo" && "text-right tabular-nums whitespace-nowrap",
                              (c.tipo === "data" || c.tipo === "ora") && "tabular-nums whitespace-nowrap",
                            )}
                          >
                            {cella(c, r, def)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {righe.length > RIGHE_A_SCHERMO && (
                <p className="px-5 py-3 text-[11px] text-muted-foreground border-t">
                  {t("A schermo le prime {n} righe: il CSV contiene tutte le {tot} lette.", {
                    n: intero.format(RIGHE_A_SCHERMO),
                    tot: intero.format(righe.length),
                  })}
                </p>
              )}
            </div>

            <div className="px-5 py-3 border-t flex items-center justify-between gap-3">
              <p className="text-[11px] text-muted-foreground leading-snug">
                {t("Vedi solo le righe che il tuo ruolo può vedere.")}
              </p>
              <Button size="sm" variant="outline" onClick={scarica} disabled={righe.length === 0} className="shrink-0">
                <Download className="h-3.5 w-3.5 mr-1.5" /> {t("Scarica CSV")}
              </Button>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
