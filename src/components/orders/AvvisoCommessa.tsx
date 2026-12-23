import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Le righe del riquadro «Da fare» della Panoramica (LinkedAppointments): tessera con l'icona, la cosa da fare in
 * grassetto, sotto una riga piccola di contesto, a destra l'azione scritta in blu. Si tocca tutta la riga.
 * Niente fondo colorato (23/12/2026: il giallo era troppo invasivo) e niente righe larghe quanto la pagina.
 */
export function AvvisoCommessa({ nome, children }: { nome: string; children: ReactNode }) {
  return <section aria-label={nome} className="divide-y">{children}</section>;
}

/** Il quadratino con l'icona (o con il giorno, per gli appuntamenti): stessa misura per tutte le righe. */
export function TesseraVoce({ urgente, className, children }: { urgente?: boolean; className?: string; children: ReactNode }) {
  return (
    <span aria-hidden="true" className={cn("tessera-voce grid h-9 w-9 shrink-0 place-items-center rounded-lg", urgente ? "text-red-600 dark:text-red-300" : "text-orange-500", className)}>
      {children}
    </span>
  );
}

export function VoceAvviso({ icona, titolo, dettaglio, urgente, azione, onAzione, altro }: {
  icona: ReactNode;
  titolo: string;
  /** Su una riga si taglia: per intero sta nel suggerimento. */
  dettaglio?: string;
  urgente?: boolean;
  azione: string;
  onAzione: () => void;
  /** Un secondo pulsante, solo da schermo grande. */
  altro?: ReactNode;
}) {
  return (
    <div className="relative flex min-h-[3.25rem] items-center gap-3 px-4 py-2 hover:bg-muted/40">
      <TesseraVoce urgente={urgente}>{icona}</TesseraVoce>
      <p title={dettaglio} className="min-w-0 flex-1">
        <span className={cn("block break-words text-sm font-semibold leading-5", urgente ? "text-red-700 dark:text-red-300" : "text-foreground")}>{titolo}</span>
        {dettaglio && <span className="block truncate text-xs text-muted-foreground">{dettaglio}</span>}
      </p>
      {altro && <span className="relative z-10 shrink-0">{altro}</span>}
      <button type="button" onClick={onAzione}
        className="tap-compact flex shrink-0 items-center gap-0.5 rounded text-xs font-semibold text-[color:var(--blu)] after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary">
        <span className="max-sm:sr-only">{azione}</span><ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
      </button>
    </div>
  );
}
