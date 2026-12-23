import { useCallback } from "react";
import { useLocation, useNavigate, type NavigateOptions } from "react-router-dom";

/**
 * Le pagine di marketing si aprono sia dall'area azienda sia da quella superadmin: un indirizzo scritto
 * «/azienda/…» dentro un pannello comune portava il superadmin fuori dalla sua area.
 */
export function percorsoArea(pathname: string, url: string): string {
  if (!pathname.startsWith("/admin")) return url;
  if (url.startsWith("/azienda/marketing/pubblicita")) return "/admin/impostazioni/integrazioni?apri=meta";
  return url.replace(/^\/azienda\/(marketing|impostazioni)\//, "/admin/$1/");
}

export function usePercorsoArea() {
  const { pathname } = useLocation();
  return useCallback((url: string) => percorsoArea(pathname, url), [pathname]);
}

/** Come `useNavigate`, ma resta nell'area in cui ci si trova. */
export function useAreaNavigate() {
  const navigate = useNavigate();
  const percorso = usePercorsoArea();
  return useCallback((url: string, opzioni?: NavigateOptions) => navigate(percorso(url), opzioni), [navigate, percorso]);
}
