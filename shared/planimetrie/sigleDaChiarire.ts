// «Cosa c'è qui?»: la risposta a un riquadro del foglio che porta una lettera sola («D.»).
//
// Finché nessuno risponde l'oggetto non è nel disegno: c'è il suo posto (VerificaLettura.sigla).
// La risposta lo mette lì, nello stato di fatto e nelle proposte già aperte, e si può cambiare.

import { ARREDI_CATALOGO } from "./catalogoArredi.ts";
import type { SiglaDaChiarire, VerificaLettura } from "./letturaTipi.ts";
import type { Elemento, Planimetria, StatoPianta } from "./modello.ts";
import { SANITARI_POSSIBILI } from "./puntiRilievo.ts";
import { confermaVerifica, verificheDelDocumento } from "./verificaDocumento.ts";

const voce = (tipo: string) => ARREDI_CATALOGO.find((v) => v.tipo === tipo);

export const nomeSanitario = (tipo: string): string => voce(tipo)?.nome ?? (tipo.charAt(0).toUpperCase() + tipo.slice(1)).replace(/_/g, " ");

/** Le risposte possibili, le più probabili per prime. «Nessuno di questi» lo aggiunge chi le mostra. */
export const risposteSigla = (s: Pick<SiglaDaChiarire, "possibili">): string[] => [...new Set([...s.possibili, ...SANITARI_POSSIBILI])];

export const NESSUN_SANITARIO = "Nessun sanitario: non disegnato";

const idOggetto = (idVerifica: string) => `da-${idVerifica}`;

/** Fin dove un riquadro può essere davvero quell'oggetto, cm. Fuori valgono le misure di catalogo. */
const MISURE_PLAUSIBILI: Readonly<Record<string, { larghezza: [number, number]; profondita: [number, number] }>> = {
  doccia: { larghezza: [60, 240], profondita: [60, 160] },
  vasca: { larghezza: [100, 210], profondita: [55, 140] },
  lavabo: { larghezza: [30, 220], profondita: [20, 70] },
  wc: { larghezza: [28, 55], profondita: [40, 80] },
  bidet: { larghezza: [28, 55], profondita: [40, 80] },
  lavatrice: { larghezza: [38, 75], profondita: [33, 75] },
};

const centesimi = (n: number) => Math.round(n * 100) / 100;

function oggettoDa(s: SiglaDaChiarire, tipo: string, id: string): Elemento {
  const limiti = MISURE_PLAUSIBILI[tipo], catalogo = voce(tipo);
  const fra = (n: number, [min, max]: [number, number]) => n >= min && n <= max;
  const entra = (l: number, p: number) => !limiti || (fra(l, limiti.larghezza) && fra(p, limiti.profondita));
  const suo = !catalogo || entra(s.larghezza, s.profondita) || entra(s.profondita, s.larghezza);
  const larghezza = suo ? s.larghezza : catalogo.larghezza, profondita = suo ? s.profondita : catalogo.profondita;
  // Con le misure di catalogo l'oggetto resta appoggiato alla parete del riquadro (il retro, a rotazione zero, guarda in alto).
  const giro = (s.rotazione * Math.PI) / 180, arretra = (s.profondita - profondita) / 2;
  return {
    id, tipo,
    posizione: { x: centesimi(s.posizione.x - Math.sin(giro) * arretra), y: centesimi(s.posizione.y + Math.cos(giro) * arretra) },
    rotazione: s.rotazione, larghezza, profondita,
    ...(suo ? {} : { fonteIngombro: "catalogo" as const }),
    stato: "esistente", origine: "stimata",
  };
}

const vicini = (a: number, b: number) => Math.abs(a - b) < 0.5;
const stessoPosto = (a: Elemento, b: Elemento) => vicini(a.posizione.x, b.posizione.x) && vicini(a.posizione.y, b.posizione.y)
  && vicini(a.larghezza, b.larghezza) && vicini(a.profondita, b.profondita)
  && Math.abs(Math.sin(((a.rotazione - b.rotazione) * Math.PI) / 360)) < 0.01;

/** L'oggetto messo dalla risposta, se è ancora nel disegno. */
export function oggettoDellaSigla(doc: Planimetria, v: VerificaLettura): Elemento | undefined {
  const s = v.sigla;
  return s && doc.livelli.find((l) => l.id === s.livelloId)?.fatto.elementi.find((e) => e.id === idOggetto(v.id));
}

/**
 * Registra la risposta di chi ha misurato: un sanitario, oppure `null` per «nessuno di questi».
 * Cambiare idea cambia l'oggetto; se nel frattempo è stato spostato o ridimensionato a mano, resta dov'è.
 */
export function chiarisciSigla(doc: Planimetria, id: string, tipo: string | null, quando?: string): Planimetria {
  const s = verificheDelDocumento(doc).find((x) => x.id === id)?.sigla;
  if (!s) throw new Error("Controllo non trovato.");
  const livello = doc.livelli.find((l) => l.id === s.livelloId);
  if (tipo && !livello) throw new Error("Il piano di questo riquadro non c'è più: scegli «Nessuno di questi».");
  const mio = idOggetto(id);
  const primaVolta = !livello?.fatto.elementi.some((e) => e.id === mio);
  const conRisposta = <T extends StatoPianta>(stato: T): T => {
    const prima = stato.elementi.find((e) => e.id === mio);
    if (!tipo) {
      if (!prima) return stato;
      return { ...stato, elementi: stato.elementi.filter((e) => e !== prima),
        ...(stato.tracciatiImpianti ? { tracciatiImpianti: stato.tracciatiImpianti.filter((t) => t.daId !== mio && t.aId !== mio) } : {}) };
    }
    if (prima?.tipo === tipo) return stato;
    const nuovo = oggettoDa(s, tipo, mio);
    // In una proposta che lo toglie, l'oggetto resta tolto.
    if (!prima) return primaVolta ? { ...stato, elementi: [...stato.elementi, nuovo] } : stato;
    const cambiato: Elemento = stessoPosto(prima, oggettoDa(s, prima.tipo, mio)) ? nuovo : {
      id: mio, tipo, posizione: prima.posizione, rotazione: prima.rotazione, larghezza: prima.larghezza, profondita: prima.profondita,
      ...(prima.stato ? { stato: prima.stato } : {}), origine: prima.origine, ...(prima.origineMisure ? { origineMisure: prima.origineMisure } : {}),
    };
    return { ...stato, elementi: stato.elementi.map((e) => (e === prima ? cambiato : e)) };
  };
  const fatto = livello && conRisposta(livello.fatto), proposte = livello?.proposte.map(conRisposta) ?? [];
  // Se il disegno resta com'è, resta lo stesso anche per chi lo confronta: niente passo di annulla vuoto.
  const cambia = !!livello && (fatto !== livello.fatto || proposte.some((p, i) => p !== livello.proposte[i]));
  const aggiornato = cambia ? { ...doc, livelli: doc.livelli.map((l) => l === livello ? { ...l, fatto: fatto!, proposte } : l) } : doc;
  return confermaVerifica(aggiornato, id, { nota: tipo ? nomeSanitario(tipo) : NESSUN_SANITARIO }, quando);
}
