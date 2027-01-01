/**
 * Il lavoro aperto sul telefono (e quello che se ne sta cambiando) sta nella cronologia: il tasto indietro e lo
 * scorrimento dal bordo tornano alla schermata prima, invece di uscire dalla Programmazione.
 */
import { useCallback, useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";

export type CosaCambiare = "chi" | "quando" | "mezzi";
type Aperto = { id: string; cosa?: CosaCambiare };

export function usePaginaLavoro() {
  const via = useLocation(), naviga = useNavigate();
  const stato = via.state as { lavoroTelefono?: Aperto; [k: string]: unknown } | null;
  const apri = useCallback((id: string, cosa?: CosaCambiare) =>
    naviga({ pathname: via.pathname, search: via.search }, { state: { ...stato, lavoroTelefono: { id, cosa } } }), [naviga, via.pathname, via.search, stato]);
  const chiudi = useCallback(() => naviga(-1), [naviga]);
  return useMemo(() => ({ aperto: stato?.lavoroTelefono ?? null, apri, chiudi }), [stato, apri, chiudi]);
}
