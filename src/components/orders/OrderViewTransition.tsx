import type { ReactNode } from "react";
import { DescrizioneVista } from "./SezioneCommessa";
import "./order-view-transition.css";

/**
 * Il contenuto di una vista della commessa. Cambia e basta: la dissolvenza a ogni clic, insieme allo
 * scorrimento, disorientava (richiesta dell'utente, 23/12/2026). Senza `key`, così i moduli non si rimontano.
 */
export function OrderViewTransition({ viewKey, descrizione, children }: {
  viewKey: string;
  /** Cosa si trova nella vista: compare sotto al titolo del riquadro principale. */
  descrizione?: string;
  children: ReactNode;
}) {
  return (
    <div data-order-view={viewKey} className="space-y-3 sm:space-y-4">
      <DescrizioneVista.Provider value={descrizione}>{children}</DescrizioneVista.Provider>
    </div>
  );
}
