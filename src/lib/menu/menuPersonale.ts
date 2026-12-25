/**
 * «Preferiti» e «Aperti di recente» del menu dell'azienda (25/12/2026).
 *
 * Una voce è il suo indirizzo: la pagina com'è scritta in `sidebarConfig` («/azienda/ordini») oppure la scheda di una
 * commessa, di un cliente, di un preventivo o di un contatto («/azienda/ordini/<id>»). Sul dispositivo si salvano solo
 * gli indirizzi, mai i nomi: i nomi li dà il database ogni volta (`useNomiSchede`), quindi una scheda cestinata o che
 * non si può più vedere sparisce da sola. La chiave porta utente e azienda: cambiando azienda si legge un altro elenco.
 */
import { voceSidebarAttiva } from "@/lib/sidebarAttiva";

/** Oltre, il menu non è più corto. */
export const MAX_PREFERITI = 8;
export const RECENTI_IN_VISTA = 4;
const RECENTI_SALVATI = 10;

/** `da`: quando è entrata in elenco, decide il posto. `t`: ultima apertura, decide chi esce. */
export interface Recente { k: string; da: number; t: number }
/** `daInviare`: i preferiti sono cambiati qui e il server non lo sa ancora. */
export interface MenuSalvato { preferiti: string[]; recenti: Recente[]; daInviare?: boolean }
export const MENU_VUOTO: MenuSalvato = { preferiti: [], recenti: [] };

export type TipoScheda = "commessa" | "cliente" | "preventivo" | "contatto";
/** `voce`: la pagina del menu da cui dipende il permesso di aprire la scheda. */
const SCHEDE: { tipo: TipoScheda; voce: string }[] = [
  { tipo: "commessa", voce: "/azienda/ordini" },
  { tipo: "cliente", voce: "/azienda/clienti" },
  { tipo: "preventivo", voce: "/azienda/marketing/preventivi" },
  { tipo: "contatto", voce: "/azienda/marketing/contatti" },
];
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export interface SchedaAperta { k: string; tipo: TipoScheda; id: string; voce: string }
/** La scheda a cui porta un indirizzo, anche da una sua pagina interna («…/<id>/modifica»); null se è una pagina. */
export function schedaDaIndirizzo(indirizzo: string): SchedaAperta | null {
  for (const { tipo, voce } of SCHEDE) {
    if (!indirizzo.startsWith(voce + "/")) continue;
    const id = indirizzo.slice(voce.length + 1).split("/")[0];
    if (UUID.test(id)) return { k: `${voce}/${id}`, tipo, id, voce };
  }
  return null;
}

/** La voce del menu a cui appartiene la pagina aperta. Quelle che aprono una scheda precisa («?tab=») vincono. */
export function paginaDelMenu(pathname: string, search: string, indirizzi: readonly string[]): string | null {
  const accese = indirizzi.filter((u) => voceSidebarAttiva(u, pathname, search, indirizzi));
  return accese.find((u) => u.includes("?")) ?? accese.sort((a, b) => b.length - a.length)[0] ?? null;
}

export function alternaPreferito(stato: MenuSalvato, k: string): MenuSalvato {
  return {
    ...stato,
    daInviare: true,
    preferiti: stato.preferiti.includes(k) ? stato.preferiti.filter((x) => x !== k) : [...stato.preferiti, k],
  };
}

/**
 * Quando arriva l'elenco del server (`null` = mai salvato). Una modifica fatta qui e non ancora inviata vince; altrimenti
 * vale quello del server. Se il server non ha niente si inviano i preferiti che ci sono qui.
 */
export function unisciServer(stato: MenuSalvato, server: string[] | null): MenuSalvato {
  if (stato.daInviare) return stato;
  if (server === null) return stato.preferiti.length ? { ...stato, daInviare: true } : stato;
  const preferiti = soloInterni(server);
  return preferiti.join() === stato.preferiti.join() ? stato : { ...stato, preferiti };
}

const perApertura = (a: Recente, b: Recente) => b.t - a.t;

/**
 * Segna una voce appena aperta. Chi è già in vista resta al suo posto: l'elenco non si rimescola sotto il dito.
 * L'elenco da cui si passa per aprire una scheda («Commesse», poi la commessa) lascia il posto alla scheda.
 */
export function segnaAperta(stato: MenuSalvato, k: string, ora: number): MenuSalvato {
  const ordinati = [...stato.recenti].sort(perApertura);
  const ultima = ordinati[0];
  if (ultima?.k === k) return stato;
  const voce = schedaDaIndirizzo(k)?.voce;
  const diPassaggio = voce && ultima?.k === voce && ultima.da === ultima.t ? ultima.k : null;
  const inVista = ordinati.slice(0, RECENTI_IN_VISTA).find((r) => r.k === k);
  const recenti = [{ k, da: inVista?.da ?? ora, t: ora }, ...ordinati.filter((r) => r.k !== k && r.k !== diPassaggio)];
  return { ...stato, recenti: recenti.slice(0, RECENTI_SALVATI) };
}

/** Le voci da mostrare: le ultime aperte fra quelle ammesse, nell'ordine in cui sono entrate. */
export function recentiInVista(recenti: Recente[], ammessa: (k: string) => boolean, quante = RECENTI_IN_VISTA): string[] {
  return recenti.filter((r) => ammessa(r.k)).sort(perApertura).slice(0, quante).sort((a, b) => b.da - a.da).map((r) => r.k);
}

/* ── Sul dispositivo ──────────────────────────────────────────────────────── */

export const chiaveMenu = (utente: string, azienda: string) => `eic-menu:v1:${utente}:${azienda}`;

const interno = (k: unknown): k is string => typeof k === "string" && k.startsWith("/azienda/");
const soloInterni = (voci: unknown) => (Array.isArray(voci) ? [...new Set(voci.filter(interno))] : []);

/** Quello che è salvato, qualunque cosa ci sia scritta: un contenuto rovinato vale come vuoto. */
export function interpreta(testo: string | null): MenuSalvato {
  if (!testo) return MENU_VUOTO;
  try {
    const letto = JSON.parse(testo) as Partial<MenuSalvato> | null;
    const preferiti = soloInterni(letto?.preferiti);
    const recenti = Array.isArray(letto?.recenti)
      ? letto.recenti.filter((r) => interno(r?.k) && Number.isFinite(r.da) && Number.isFinite(r.t))
      : [];
    return letto?.daInviare === true ? { preferiti, recenti, daInviare: true } : { preferiti, recenti };
  } catch {
    return MENU_VUOTO;
  }
}
