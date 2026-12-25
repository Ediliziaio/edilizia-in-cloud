/**
 * La freccia «indietro» quando non c'è una pagina prima (24/12/2026). Chi apre una scheda da una notifica, da un link
 * o riaprendo l'app non ha niente alle spalle: `navigate(-1)` lo portava fuori dall'app, su una pagina vuota.
 */
export function haPaginaPrima(): boolean {
  const idx: unknown = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof idx === "number" && idx > 0;
}

const ID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

/** Dove si torna allora: dalla modifica alla scheda, dalla scheda al suo elenco (la voce del menu accesa). */
export function paginaSopra(pathname: string, elenco: string | undefined): string {
  const pezzi = pathname.split("/").filter(Boolean);
  if (pezzi.length > 3 && ID.test(pezzi[pezzi.length - 2])) return `/${pezzi.slice(0, -1).join("/")}`;
  return elenco && elenco !== pathname ? elenco : "/azienda";
}
