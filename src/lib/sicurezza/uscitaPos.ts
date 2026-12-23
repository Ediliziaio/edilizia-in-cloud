import type { Navigator } from "react-router-dom";
import { impostaGuardiaIndietro } from "@/lib/guardiaIndietro";

export interface UscitaRichiestaPos { esegui: () => void; pronta: boolean }
const indiceCorrente = () => {
  const valore: unknown = window.history.state?.idx;
  return typeof valore === "number" && Number.isInteger(valore) ? valore : null;
};

/** Adattatore imperativo per BrowserRouter (senza data router/useBlocker).
 * Nessun dato del documento entra nella cronologia. Il cleanup ripristina
 * soltanto i metodi che appartengono ancora a questa istanza dell'editor. */
export function proteggiUscitaPos(
  navigator: Navigator,
  attivo: () => boolean,
  richiestaAttuale: () => UscitaRichiestaPos | null,
  aggiornaRichiesta: (richiesta: UscitaRichiestaPos) => void,
) {
  let indice = indiceCorrente();
  const push = navigator.push;
  const replace = navigator.replace;
  const go = navigator.go;
  let ripristino: { indice: number } | null = null;
  let autorizzato: number | null = null;
  // Il browser può scartare il ritorno (due «indietro» insieme, il secondo verso un altro sito):
  // si riprova finché si è davvero sulla pagina del POS, altrimenti la conferma resterebbe bloccata.
  let ritorno: number | undefined;
  const riporta = (tentativi = 5) => {
    window.clearTimeout(ritorno);
    const adesso = indiceCorrente();
    if (!ripristino || adesso === null || adesso === ripristino.indice) return;
    window.history.go(ripristino.indice - adesso);
    if (tentativi > 1) ritorno = window.setTimeout(() => riporta(tentativi - 1), 300);
  };
  const chiedi = (esegui: () => void, pronta = true) => {
    if (richiestaAttuale()) return;
    const nuova = { esegui, pronta };
    aggiornaRichiesta(nuova);
  };
  const pushProtetto: typeof push = (...args) => {
    if (attivo()) chiedi(() => { push.apply(navigator, args); indice = indiceCorrente(); });
    else { push.apply(navigator, args); indice = indiceCorrente(); }
  };
  const replaceProtetto: typeof replace = (...args) => {
    if (attivo()) chiedi(() => { replace.apply(navigator, args); indice = indiceCorrente(); });
    else { replace.apply(navigator, args); indice = indiceCorrente(); }
  };
  const goProtetto: typeof go = (...args) => {
    if (attivo()) chiedi(() => {
      // Il POP successivo è la stessa uscita già confermata.
      const indice = indiceCorrente();
      autorizzato = indice === null ? null : indice + args[0];
      go.apply(navigator, args);
    });
    else go.apply(navigator, args);
  };
  navigator.push = pushProtetto;
  navigator.replace = replaceProtetto;
  navigator.go = goProtetto;

  const pop = (event: PopStateEvent) => {
    const destinazione = indiceCorrente();
    if (autorizzato !== null && destinazione === autorizzato) {
      autorizzato = null;
      indice = destinazione;
      return;
    }
    if (ripristino && destinazione === ripristino.indice) {
      event.stopImmediatePropagation();
      indice = destinazione;
      ripristino = null;
      window.clearTimeout(ritorno);
      const precedente = richiestaAttuale();
      if (precedente) {
        const pronta = { ...precedente, pronta: true };
        aggiornaRichiesta(pronta);
      }
      return;
    }
    if (!attivo() || indice === null || destinazione === null || destinazione === indice) {
      indice = destinazione;
      return;
    }
    // Ripristina la URL senza consegnare a BrowserRouter una destinazione
    // che smonterebbe l'editor prima della decisione dell'utente.
    event.stopImmediatePropagation();
    const delta = destinazione - indice;
    const origine = indice;
    ripristino = { indice: origine };
    chiedi(() => {
      autorizzato = origine + delta;
      window.history.go(delta);
    }, false);
    riporta();
  };
  const togliGuardia = impostaGuardiaIndietro(pop);
  return () => {
    togliGuardia();
    window.clearTimeout(ritorno);
    if (navigator.push === pushProtetto) navigator.push = push;
    if (navigator.replace === replaceProtetto) navigator.replace = replace;
    if (navigator.go === goProtetto) navigator.go = go;
  };

}
