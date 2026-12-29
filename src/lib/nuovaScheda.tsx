/**
 * Righe e voci che si aprono anche in un'altra scheda del browser: Cmd/Ctrl+clic, tasto centrale e, sul nome, il menu del
 * tasto destro. Il clic normale resta quello di prima.
 */
import type { MouseEvent, ReactNode } from "react";
import { Link, type LinkProps } from "react-router-dom";

type Tasti = Pick<MouseEvent, "metaKey" | "ctrlKey" | "shiftKey">;
export const vuoleNuovaScheda = (e: Tasti) => e.metaKey || e.ctrlKey || e.shiftKey;

/** Senza «noopener»: è la stessa app, e la scheda nuova eredita azienda scelta e accesso di quella da cui si parte. */
export const apriNuovaScheda = (indirizzo: string) => { window.open(indirizzo, "_blank"); };

const CONTROLLI = 'button, a, input, select, textarea, [role="checkbox"], [role="menu"], [role="menuitem"], [role="dialog"]';
const suUnControllo = (e: MouseEvent) => {
  const vicino = (e.target as HTMLElement).closest?.(CONTROLLI);
  return !!vicino && vicino !== e.currentTarget && e.currentTarget.contains(vicino);
};

/** I gesti di una riga intera. `apri` è il clic di sempre. */
export function gestiRiga(indirizzo: string, apri: (e: MouseEvent) => void) {
  return {
    onClick: (e: MouseEvent) => {
      if (vuoleNuovaScheda(e)) { if (!suUnControllo(e)) apriNuovaScheda(indirizzo); return; }
      apri(e);
    },
    // Senza, su Windows il tasto centrale accende lo scorrimento automatico.
    onMouseDown: (e: MouseEvent) => { if (e.button === 1 && !suUnControllo(e)) e.preventDefault(); },
    onAuxClick: (e: MouseEvent) => {
      if (e.button !== 1 || suUnControllo(e)) return;
      e.preventDefault();
      apriNuovaScheda(indirizzo);
    },
  };
}

/** Un collegamento vero il cui clic normale fa altro (apre il popup, o passa dallo stato dell'elenco). */
export function LinkApribile({ apri, inNuova, children, ...resto }: Omit<LinkProps, "onClick"> & {
  apri: () => void; children: ReactNode;
  /** Quando si apre in un'altra scheda. */
  inNuova?: () => void;
}) {
  return <Link {...resto} onClick={(e) => {
    e.stopPropagation();
    if (vuoleNuovaScheda(e)) { inNuova?.(); return; }
    e.preventDefault();
    apri();
  }}>{children}</Link>;
}
