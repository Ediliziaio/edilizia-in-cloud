/**
 * Le misure delle impostazioni dell'area azienda (`styles/impostazioni.css`: campi, bottoni e spiegazioni più piccoli)
 * per il contenuto delle pagine admin fatte di moduli, o di pezzi presi da là. Sta dentro la pagina, non attorno: la barra
 * delle schede di `PaginaAzienda` ha già le sue misure.
 */
import type { ReactNode } from "react";
import "@/styles/impostazioni.css";

export function AspettoImpostazioni({ children }: { children: ReactNode }) {
  return <div className="settings-workspace"><div className="settings-content space-y-3">{children}</div></div>;
}
