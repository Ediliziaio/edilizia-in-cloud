/**
 * L'archivio delle guide: file statici generati da scripts/guide/costruisci-archivio.mjs.
 * Si scarica solo quando si apre il pannello, e i testi completi solo per le guide che si leggono.
 */
import { creaRicerca, perAccesso, scaldaRicerca, type GuidaIndicizzata } from "./ricerca";

export interface VoceArchivio extends GuidaIndicizzata { verificata: boolean; blocco: number; video?: boolean; durata?: number; lettura?: number }
export type FonteSchermata = string | [idGuida: string, video: string, secondo: number];
export interface DettaglioGuida {
  noteSchermate?: Record<number, string>;
  immagini?: Record<number, FonteSchermata>;
  passi: string[]; attenzione?: string; verifica?: string; risposta?: string; requisiti?: string;
  percorsoMenu?: string; video?: string; notaVideo?: string;
  /** Per ogni passo: secondo del video e, se c'è qualcosa da premere, dove (da 0 a 1 in larghezza e altezza). */
  schermate?: ([number] | [number, number, number] | null)[]; campi?: string; esempio?: string; effetti?: string; correzione?: string; dopo?: string;
  errori: [string, string][]; faq: [string, string][]; correlate: string[];
}
export interface Archivio { guide: VoceArchivio[]; dettaglio: (voce: VoceArchivio) => Promise<DettaglioGuida> }

/** In sviluppo si vedono anche le guide non ancora provate, se l'archivio di prova è stato generato. */
const CARTELLE = import.meta.env.DEV ? ["/guide/prova/", "/guide/"] : ["/guide/"];

async function leggiJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  // Un file che non c'è torna come pagina dell'app, con esito 200: si riconosce dal tipo.
  if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) throw new Error(`Guide non disponibili: ${url}`);
  return r.json() as Promise<T>;
}

let inCorso: Promise<Archivio> | undefined;

async function scarica(): Promise<Archivio> {
  let ultimo: unknown;
  for (const cartella of CARTELLE) {
    try {
      const { versione, guide } = await leggiJson<{ versione: string; guide: VoceArchivio[] }>(cartella + "indice.json");
      const blocchi = new Map<number, Promise<Record<string, DettaglioGuida>>>();
      return {
        guide,
        async dettaglio(voce) {
          let blocco = blocchi.get(voce.blocco);
          if (!blocco) {
            blocco = leggiJson<Record<string, DettaglioGuida>>(`${cartella}blocco-${voce.blocco}.json?v=${versione}`);
            blocchi.set(voce.blocco, blocco);
            blocco.catch(() => blocchi.delete(voce.blocco));
          }
          const d = (await blocco)[voce.id];
          if (!d) throw new Error(`Guida ${voce.id} non trovata`);
          return d;
        },
      };
    } catch (e) { ultimo = e; }
  }
  throw ultimo;
}

/** Una sola lettura per tutti; se fallisce, la volta dopo si riprova. */
export function caricaArchivio(): Promise<Archivio> {
  inCorso ??= scarica().catch(e => { inCorso = undefined; throw e; });
  return inCorso;
}

const pulito = (url: string) => url.split(/[?#]/)[0].replace(/\/$/, "");

/** Pagine che nel menu non compaiono ma si aprono da un'altra voce. */
const SOTTO: Record<string, string> = { "/azienda/marketing/fotovoltaico": "/azienda/marketing/preventivi" };

/**
 * Una guida si mostra solo a chi può aprire la sua pagina. La pagina si riconosce dalla voce di menu più precisa
 * che la contiene; se nessuna la contiene, la vede solo un amministratore.
 */
export function filtroPermessi({ menu, ammesse, impostazioni, isAdmin }: { menu: string[]; ammesse: string[]; impostazioni: string[]; isAdmin: boolean }) {
  const tutte = [...new Set(menu.map(pulito))].filter(u => u !== "/azienda").sort((a, b) => b.length - a.length);
  const si = new Set(ammesse.map(pulito));
  const pagineImpostazioni = new Set(impostazioni.map(pulito));
  return (percorso: string) => {
    let p = pulito(percorso);
    if (p.startsWith("/azienda/impostazioni")) return pagineImpostazioni.has(p);
    if (p === "/azienda") return true;
    for (const [da, a] of Object.entries(SOTTO)) if (p === da || p.startsWith(da + "/")) p = a;
    const voce = tutte.find(u => p === u || p.startsWith(u + "/"));
    return voce ? si.has(voce) : isAdmin;
  };
}

/** I percorsi con un pezzo variabile («/ordini/:id») non si possono aprire con un pulsante. */
export const apribile = (percorso: string) => !percorso.includes(":");

export { creaRicerca, perAccesso, scaldaRicerca };
