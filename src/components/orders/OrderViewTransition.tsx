import type { ReactNode } from "react";
import "./order-view-transition.css";

/**
 * Il contenuto di una vista della commessa. Cambia e basta: la dissolvenza a ogni clic, insieme allo
 * scorrimento, disorientava (richiesta dell'utente, 23/12/2026). Senza `key`, così i moduli non si rimontano.
 */
export function OrderViewTransition({ viewKey, children }: { viewKey: string; children: ReactNode }) {
  return (
    <div data-order-view={viewKey} className="space-y-3 sm:space-y-4">
      {children}
    </div>
  );
}
