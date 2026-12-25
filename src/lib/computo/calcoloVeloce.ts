// Lo stesso conto di `calcolaVoce`, fatto una volta per voce. L'editor non modifica mai una voce sul posto: quella
// toccata è un oggetto nuovo, le altre restano le stesse, quindi con 1.000 voci a ogni tasto se ne ricalcola una sola.
import { calcolaVoce, type VoceEditor } from "./editorNativo";

type Calcolo = ReturnType<typeof calcolaVoce>;
const conPrezzi = new WeakMap<VoceEditor, Calcolo>();
const soloQuantita = new WeakMap<VoceEditor, Calcolo>();

export function calcolaVoceVeloce(voce: VoceEditor, senzaPrezzi = false): Calcolo {
  const memoria = senzaPrezzi ? soloQuantita : conPrezzi;
  let calcolo = memoria.get(voce);
  if (!calcolo) memoria.set(voce, calcolo = calcolaVoce(voce, senzaPrezzi));
  return calcolo;
}
