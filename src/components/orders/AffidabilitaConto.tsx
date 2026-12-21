import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowRight, CheckCircle2, ChevronDown, CircleHelp } from "lucide-react";
import { useAffidabilitaConto } from "@/hooks/useAffidabilitaConto";
import type { CodiceControllo, ControlloFallito } from "@/lib/orders/affidabilitaConto";
import { formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";

/** Come si chiama, in parole, un controllo che non si è potuto fare. */
const NON_CONTROLLATO: Record<CodiceControllo, string> = {
  fatture_fornitore_non_collegate: "fatture dei fornitori",
  ore_senza_costo: "ore lavorate",
  subappalto_senza_maturato: "subappalti",
  ripartizione_non_100: "costi ripartiti",
  oda_ricevuti_senza_fattura: "ordini d'acquisto",
  costi_senza_conto: "conti di costo",
  costi_senza_fase: "fasi dei costi",
  lavorazioni_senza_previsto: "costi previsti",
};

interface AffidabilitaContoProps {
  soloAvvisi?: boolean;
  orderId: string;
  className?: string;
  /** Aperto in partenza (per esempio quando ci si arriva da un avviso). */
  apertoAllInizio?: boolean;
  /** Il contenitore vuole aprire le righe da sé (un dialogo, un filtro) invece di cambiare pagina. */
  onApri?: (controllo: ControlloFallito) => void;
}

/**
 * «Cosa manca perché questi numeri siano veri»: una riga compatta sotto il
 * conto economico della commessa, che si apre nell'elenco dei controlli falliti
 * con l'importo in gioco e dove andare a sistemare. Autonomo: basta l'id della
 * commessa. Chi non vede i costi non lo vede.
 */
export function AffidabilitaConto({ orderId, ...props }: AffidabilitaContoProps) {
  const dati = useAffidabilitaConto(orderId);
  return <EsitoAffidabilita dati={dati} {...props} />;
}

export function EsitoAffidabilita({ dati, className, soloAvvisi, apertoAllInizio = false, onApri }:
  Omit<AffidabilitaContoProps, "orderId"> & { dati: ReturnType<typeof useAffidabilitaConto> }) {
  const t = useT();
  const { esito, parziale, visibile, isLoading, isError } = dati;
  const [aperto, setAperto] = useState(apertoAllInizio);

  if (!visibile) return null;
  if (isLoading) return <Skeleton className={cn("h-9 w-full", className)} data-testid="affidabilita-conto-attesa" />;
  if (isError || !esito) {
    return (
      <div className={cn("flex items-center gap-2 rounded-md border px-3 py-2 text-sm text-muted-foreground", className)} data-testid="affidabilita-conto">
        <CircleHelp className="h-4 w-4 shrink-0" aria-hidden />
        <span>{t("Non riesco a controllare se i numeri sono completi. Riprova.")}</span>
      </div>
    );
  }

  const saltati = esito.nonControllati.map((codice) => t(NON_CONTROLLATO[codice]));
  const notaSaltati = saltati.length > 0
    ? t("Non controllato: {elenco}.", { elenco: [...new Set(saltati)].join(", ") })
    : null;

  if (esito.daSistemare === 0 && esito.completo && soloAvvisi && !parziale) return null;
  if (esito.daSistemare === 0) {
    return (
      <div className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border px-3 py-2 text-sm", className)} data-testid="affidabilita-conto">
        {esito.completo && !parziale
          ? <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600" aria-hidden />
          : <CircleHelp className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
        <span className="font-medium">{esito.completo && !parziale ? t("Numeri completi") : t("Nessun problema trovato, ma il controllo non è completo")}</span>
        {parziale && <span className="text-muted-foreground">{t("La commessa ha molte righe: l'elenco può non essere completo.")}</span>}
        {notaSaltati && <span className="text-muted-foreground">{notaSaltati}</span>}
      </div>
    );
  }

  const sulMargine = esito.controlli.some((k) => k.gravita === "margine");
  const titolo = esito.daSistemare === 1 ? t("1 cosa da sistemare") : t("{n} cose da sistemare", { n: esito.daSistemare });
  const dubbio = esito.inDubbio > 0
    ? t(esito.inDubbioPerDifetto ? "almeno {importo} in dubbio" : "{importo} in dubbio", { importo: formatCurrency(esito.inDubbio) })
    : null;

  return (
    <Collapsible open={aperto} onOpenChange={setAperto} className={cn("rounded-md border text-sm", className)} data-testid="affidabilita-conto">
      <CollapsibleTrigger className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-muted/50">
        <AlertTriangle className={cn("h-4 w-4 shrink-0", sulMargine ? "text-amber-600" : "text-muted-foreground")} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="font-medium">{titolo}</span>
          {dubbio && <span className="text-muted-foreground"> · {dubbio}</span>}
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", aperto && "rotate-180")} aria-hidden />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="divide-y border-t">
          {esito.controlli.map((k) => (
            <li key={k.codice} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-3 py-2" data-testid={`affidabilita-${k.codice}`}>
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {t(k.frase, k.parametri)}
                  <span className={cn("ml-2 rounded px-1.5 py-0.5 text-xs font-normal",
                    k.gravita === "margine" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700")}>
                    {k.gravita === "margine" ? t("Cambia il margine") : t("Solo dettaglio")}
                  </span>
                </p>
                <p className="text-muted-foreground">{t(k.spiegazione)}</p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span className="tabular-nums">
                  {k.importo == null
                    ? <span className="text-muted-foreground">{t("importo non stimabile")}</span>
                    : <>{k.importoStimato && <span className="text-muted-foreground">{t("circa")} </span>}{formatCurrency(k.importo)}</>}
                </span>
                {onApri
                  ? (
                    <button type="button" className="inline-flex items-center gap-1 text-primary hover:underline" onClick={() => onApri(k)}>
                      {t(k.azione)}<ArrowRight className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  )
                  : (
                    <Link to={k.percorso} className="inline-flex items-center gap-1 text-primary hover:underline">
                      {t(k.azione)}<ArrowRight className="h-3.5 w-3.5" aria-hidden />
                    </Link>
                  )}
              </div>
            </li>
          ))}
        </ul>
        {(notaSaltati || parziale) && (
          <p className="border-t px-3 py-2 text-xs text-muted-foreground">
            {notaSaltati}{notaSaltati && parziale ? " " : ""}
            {parziale && t("La commessa ha molte righe: l'elenco può non essere completo.")}
          </p>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
