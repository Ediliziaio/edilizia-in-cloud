/**
 * Cosa non torna nella pianta che si sta guardando, in un elenco solo: i problemi del controllo
 * geometrico e le stanze che si aprono una nell'altra. Ogni voce dice dove andare. Non cambia il documento e non entra nelle quantità.
 */
import type { Problema } from "../../../shared/planimetrie/controllo";
import { eAmbienteInterno, statoDelLivello, ambitiDi, type Planimetria, type StatoPianta } from "../../../shared/planimetrie/modello";
import { puntoInterno, puntoNelPoligono, ricostruisciLocali } from "../../../shared/planimetrie/geometria";
import { nomiAmbienti } from "./nomiAmbienti";

export type VoceDaSistemare = {
  chiave: string;
  gravita: "errore" | "avviso";
  /** Frase intera, oppure modello coi segnaposto di `parti`. */
  testo: string;
  parti?: Record<string, string>;
  livelloId?: string;
  piano?: string;
  oggetto?: { tipo: "muro" | "apertura" | "locale"; id: string };
};

/** Coppie di stanze con nomi diversi che stanno nello stesso vano: fra loro manca una parete. */
export function stanzeSenzaParete(stato: StatoPianta): Array<{ id: string; nomi: string[] }> {
  if (!stato.muri.length) return [];
  const vani = ricostruisciLocali(stato.muri);
  const nomi = nomiAmbienti(stato.locali);
  return vani.flatMap(vano => {
    const dentro = stato.locali.filter(l => {
      if (l.aperto || !eAmbienteInterno(l)) return false;
      const p = puntoInterno(l.contorno);
      return !!p && puntoNelPoligono(p, vano.contorno);
    });
    return dentro.length > 1 ? [{ id: dentro[0].id, nomi: dentro.map(l => nomi.get(l.id) ?? l.nome) }] : [];
  });
}

export function vociDelDisegno(documento: Planimetria, ambito: string, problemi: readonly Problema[]): VoceDaSistemare[] {
  const voci: VoceDaSistemare[] = [];
  const chiave = ambitiDi(documento).find(a => a.chiave === ambito);
  for (const livello of documento.livelli) {
    const stato = (chiave && statoDelLivello(livello, chiave)) ?? livello.fatto;
    const dove = { livelloId: livello.id, ...(documento.livelli.length > 1 ? { piano: livello.nome } : {}) };
    for (const p of problemi) {
      if (p.livelloId !== livello.id) continue;
      const id = p.oggettoId;
      const tipo = !id ? undefined : stato.muri.some(m => m.id === id) ? "muro" as const
        : stato.aperture.some(a => a.id === id) ? "apertura" as const : stato.locali.some(l => l.id === id) ? "locale" as const : undefined;
      voci.push({ chiave: `${livello.id}:${p.codice}:${id ?? voci.length}`, gravita: p.gravita, testo: p.messaggio, ...dove, ...(tipo && id ? { oggetto: { tipo, id } } : {}) });
    }
    for (const s of stanzeSenzaParete(stato)) voci.push({ chiave: `${livello.id}:senza-parete:${s.id}`, gravita: "avviso",
      testo: "Fra {stanze} manca una parete: disegnala o unisci le stanze.", parti: { stanze: s.nomi.map(n => `«${n}»`).join(", ") }, ...dove, oggetto: { tipo: "locale", id: s.id } });
  }
  for (const p of problemi) if (!p.livelloId) voci.push({ chiave: `forma:${voci.length}`, gravita: "errore", testo: p.messaggio });
  const peso = { errore: 0, avviso: 1 };
  return voci.sort((a, b) => peso[a.gravita] - peso[b.gravita]);
}
