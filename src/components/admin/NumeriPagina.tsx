/**
 * I numeri di una pagina superadmin su una fascia sola, la stessa dell'area azienda (`OperationalSummary`).
 * Prima ogni pagina aveva i suoi: fascia blu con cifre bianche, quattro riquadri alti, card con icone colorate.
 *
 * `spiega` si legge passando sopra; `dettaglio` si legge accanto alla cifra dove c'è posto, altrimenti passando sopra.
 */
import type { ReactNode } from "react";
import { ChartNoAxesColumn, type LucideIcon } from "lucide-react";
import { Dato } from "@/components/shared/FasciaNumeri";
import { OperationalSummary } from "@/components/shared/OperationalSummary";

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
    <OperationalSummary label={titolo} title={titolo} icon={icona} destra={destra} error={errore}>
      {numeri.map(({ nome, valore, spiega, dettaglio, variazione, tono, icona: Icona, to, onClick, attivo }) => (
        <Dato key={nome} nome={nome} valore={valore} icona={Icona} inAttesa={inAttesa} to={to} onClick={onClick} attivo={onClick ? !!attivo : undefined}
          spiega={[spiega, typeof dettaglio === "string" ? dettaglio : ""].filter(Boolean).join(" · ") || undefined}
          tono={tono === "critico" ? "urgente" : tono === "attenzione" ? "fare" : undefined}
          extra={variazione && <span className={variazione.su ? "text-emerald-800 dark:text-emerald-300" : "text-red-800 dark:text-red-300"}>{variazione.testo}</span>}
          dettaglio={dettaglio} />
      ))}
    </OperationalSummary>
  );
}
