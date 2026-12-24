/**
 * I numeri di una pagina superadmin su una fascia sola, la stessa dell'area azienda (`OperationalSummary fascia`).
 * Prima ogni pagina aveva i suoi: fascia blu con cifre bianche, quattro riquadri alti, card con icone colorate.
 *
 * `spiega` si legge passando sopra; `dettaglio` si legge accanto alla cifra dove c'è posto, altrimenti passando sopra.
 */
import type { ReactNode } from "react";
import { ChartNoAxesColumn, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { cn } from "@/lib/utils";

export type TonoNumero = "neutro" | "buono" | "attenzione" | "critico" | "spento";

export interface NumeroPagina {
  nome: string;
  valore: ReactNode;
  spiega?: string;
  dettaglio?: ReactNode;
  variazione?: { testo: string; su: boolean };
  tono?: TonoNumero;
  icona?: LucideIcon;
  /** Porta a un'altra pagina. */
  to?: string;
  /** Oppure filtra l'elenco: `attivo` se il filtro è applicato. */
  onClick?: () => void;
  attivo?: boolean;
}

export function NumeriPagina({ numeri, titolo = "Riepilogo", icona = ChartNoAxesColumn, destra, inAttesa, errore }: {
  numeri: readonly NumeroPagina[];
  titolo?: string;
  icona?: LucideIcon;
  /** In fondo a destra: periodo, ora dell'ultimo aggiornamento. */
  destra?: ReactNode;
  inAttesa?: boolean;
  errore?: boolean;
}) {
  if (!numeri.length && !destra && !errore) return null;
  return (
    <OperationalSummary fascia label={titolo} title={titolo} icon={icona} destra={destra} error={errore}>
      {numeri.map(({ nome, valore, spiega, dettaglio, variazione, tono, icona: Icona, to, onClick, attivo }) => {
        const testo = [spiega, typeof dettaglio === "string" ? dettaglio : ""].filter(Boolean).join(" · ");
        const cifra = dettaglio || variazione ? <>
          {valore}
          {variazione && <span className={cn("ml-1.5 text-xs font-medium", variazione.su ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-300")}>{variazione.testo}</span>}
          {dettaglio && numeri.length <= 5 && <span className="ml-1.5 hidden text-xs font-normal tracking-normal text-muted-foreground min-[1600px]:inline">{dettaglio}</span>}
        </> : valore;
        const numero = (
          <OperationalSummaryMetric key={nome} label={nome} value={cifra} hint={testo || undefined} icon={Icona} isLoading={inAttesa} active={attivo} onClick={onClick}
            tone={tono === "critico" ? "red" : tono === "attenzione" ? "amber" : undefined} />
        );
        return to
          ? <Link key={nome} to={to} className="rounded-lg transition-colors hover:bg-orange-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-white/10">{numero}</Link>
          : numero;
      })}
    </OperationalSummary>
  );
}
