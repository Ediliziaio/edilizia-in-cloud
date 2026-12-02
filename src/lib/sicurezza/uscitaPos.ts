import type { Navigator } from "react-router-dom";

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
    window.history.go(-delta);
  };
  window.addEventListener("popstate", pop, true);
  return () => {
    window.removeEventListener("popstate", pop, true);
    if (navigator.push === pushProtetto) navigator.push = push;
    if (navigator.replace === replaceProtetto) navigator.replace = replace;
    if (navigator.go === goProtetto) navigator.go = go;
  };

}
