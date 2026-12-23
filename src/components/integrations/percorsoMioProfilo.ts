/**
 * Dove si collegano il proprio calendario e la propria casella: il profilo dell'area in cui ci si trova.
 * I popup di Integrazioni servono sia all'azienda sia al superadmin: con l'indirizzo fisso «/azienda/…» il
 * superadmin finiva fuori dalla sua area.
 */
import { useLocation } from "react-router-dom";

/** Vero nell'area superadmin: lì la posta arriva in «Email», non in «Conversazioni». */
export function useInAreaAdmin(): boolean {
  return useLocation().pathname.startsWith("/admin");
}

export function usePercorsoMioProfilo(): string {
  return useInAreaAdmin() ? "/admin/impostazioni/mio-profilo" : "/azienda/impostazioni/mio-profilo";
}
