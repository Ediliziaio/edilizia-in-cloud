import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { BarraScorrimentoOrizzontale } from "./BarraScorrimentoOrizzontale";

type Riquadro = { contenitore: HTMLElement; posto: HTMLElement };
let numero = 0;

/** Documenti ed editor: lì il testo si legge intero, non sono elenchi (vedi «Tabelle» in cornice-azienda.css). */
const FUORI = ".tabella-libera, .email-html, [contenteditable='true']";

/** Le tabelle vere e gli elenchi di attività, che sono righe a colonne scorrevoli (task-rows.css). */
const TABELLE = "table, .task-rows";

/** Il riquadro che fa scorrere la tabella di lato, se c'è: si cerca da `da` in su. */
function riquadroDi(da: HTMLElement | null, pagina: HTMLElement): HTMLElement | null {
  for (let e = da; e && e !== pagina; e = e.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(e).overflowX)) return e;
  }
  return null;
}

/**
 * La barra di trascinamento sopra ogni tabella più larga dello schermo (24/12/2026, richiesta del titolare:
 * «più colonne, tutto su una riga, e poter trascinare come nelle commesse»).
 *
 * Sta una volta sola nella cornice dell'area azienda e vale per tutte le tabelle, anche quelle scritte a mano:
 * guarda la pagina, trova i riquadri che scorrono e ci mette dentro, in cima, la stessa barra delle Commesse.
 * Una tabella che la barra se la mette da sé (`data-barra-propria`, lo scrive BarraScorrimentoOrizzontale) si salta.
 */
export function BarreTabelle() {
  const [riquadri, setRiquadri] = useState<Riquadro[]>([]);

  useEffect(() => {
    const pagina = document.getElementById("main-content");
    if (!pagina || typeof MutationObserver === "undefined" || typeof ResizeObserver === "undefined") return;
    const posti = new Map<HTMLElement, HTMLElement>();
    const seguite = new WeakSet<Element>();
    let attesa: number | undefined;
    const presto = () => { attesa ??= window.setTimeout(cerca, 120); };
    const misure = new ResizeObserver(presto);

    function togli(contenitore: HTMLElement) {
      posti.get(contenitore)?.remove();
      posti.delete(contenitore);
      contenitore.removeAttribute("data-barra-tabella");
    }
    function cerca() {
      attesa = undefined;
      let cambiato = false;
      const visti = new Set<HTMLElement>();
      if (window.innerWidth >= 640) {
        for (const tabella of pagina!.querySelectorAll<HTMLElement>(TABELLE)) {
          if (tabella.parentElement?.closest("table") || tabella.closest(FUORI)) continue;
          if (!seguite.has(tabella)) { seguite.add(tabella); misure.observe(tabella); }
          const contenitore = riquadroDi(tabella.matches("table") ? tabella.parentElement : tabella, pagina!);
          if (!contenitore || contenitore.hasAttribute("data-barra-propria")) continue;
          if (contenitore.scrollWidth <= contenitore.clientWidth + 4) continue;
          visti.add(contenitore);
          contenitore.setAttribute("data-barra-tabella", "");
          const presente = posti.get(contenitore);
          if (presente?.parentElement === contenitore) continue;
          const posto = presente ?? document.createElement("div");
          posto.className = "posto-barra-tabella";
          posto.dataset.numero ??= String(++numero);
          contenitore.prepend(posto);
          posti.set(contenitore, posto);
          cambiato = true;
        }
      }
      for (const contenitore of [...posti.keys()]) {
        if (!visti.has(contenitore)) { togli(contenitore); cambiato = true; }
      }
      if (cambiato) setRiquadri([...posti].map(([contenitore, posto]) => ({ contenitore, posto })));
    }

    const modifiche = new MutationObserver(presto);
    modifiche.observe(pagina, { childList: true, subtree: true });
    misure.observe(pagina);
    presto();
    return () => {
      window.clearTimeout(attesa);
      modifiche.disconnect();
      misure.disconnect();
      for (const contenitore of [...posti.keys()]) togli(contenitore);
    };
  }, []);

  return <>{riquadri.map(({ contenitore, posto }) => createPortal(<BarraScorrimentoOrizzontale contenitore={contenitore} automatica className="px-3 py-1.5" />, posto, posto.dataset.numero))}</>;
}
