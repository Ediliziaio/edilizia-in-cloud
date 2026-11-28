import { areaPoligono } from "../../../shared/planimetrie/geometria.ts";
import { eAmbienteInterno, origineMisura, type Livello, type Planimetria, type StatoPianta } from "../../../shared/planimetrie/modello.ts";

export function superficiDiConfronto(doc: Planimetria, livello: Livello, stato: StatoPianta) {
  const localiFatto = new Map(livello.fatto.locali.map(l => [l.id, l]));
  const localiVista = new Map(stato.locali.map(l => [l.id, l]));
  const ids = new Set([...localiVista.keys(), ...localiFatto.keys()]);
  // Le vecchie letture hanno chiavi di locale senza livello. Un ID condiviso tra
  // più piani non permette di attribuire con certezza la cifra della legenda.
  const altriIds = new Set(doc.livelli.filter(l => l.id !== livello.id)
    .flatMap(l => [l.fatto, ...l.proposte].flatMap(s => s.locali.map(c => c.id))));
  return [...ids].map(id => {
    const attuale = localiVista.get(id), base = localiFatto.get(id);
    const locale = (attuale ?? base)!;
    const scritta = attuale?.superficieDichiarataMq ?? base?.superficieDichiarataMq
      ?? (!altriIds.has(id) ? doc.letturaDocumento?.superficiScritteMq[id] : undefined);
    const fatto = base && areaPoligono(base.contorno) / 10000;
    const disegno = attuale && areaPoligono(attuale.contorno) / 10000;
    const differenza = scritta !== undefined && disegno !== undefined ? disegno - scritta : undefined;
    return { id, nome: locale.nome, interno: eAmbienteInterno(locale), origine: origineMisura(locale, "contorno"), scritta, fatto, disegno, differenza };
  });
}
