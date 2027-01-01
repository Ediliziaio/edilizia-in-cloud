import { useEffect, useImperativeHandle, useRef, type ForwardedRef } from "react";

const COMANDI = 'button,[role="switch"],[role="checkbox"],[role="radio"],[role="combobox"]';
let contatore = 0;

/** Il primo testo visibile dentro `dove` che non appartiene a un altro comando. */
function primoTesto(dove: Element): HTMLElement | null {
  const giro = document.createTreeWalker(dove, NodeFilter.SHOW_TEXT);
  for (let n = giro.nextNode(); n; n = giro.nextNode()) {
    const padre = n.parentElement;
    if ((n.textContent ?? "").trim().length > 1 && padre && !padre.closest(`${COMANDI},svg,style,script,[aria-hidden="true"]`)) return padre;
  }
  return null;
}

/**
 * Interruttori, spunte, scelte e menu a tendina hanno quasi sempre la loro scritta accanto, ma non collegata: chi usa il lettore di
 * schermo sentiva solo «interruttore, spento». Se chi li usa non dà un nome, glielo dà la scritta più vicina.
 * Ci si ferma appena il riquadro contiene un altro comando dello stesso tipo: lì la scritta potrebbe essere la sua.
 */
export function collegaNomeDalTesto(comando: HTMLElement): void {
  if (comando.getAttribute("aria-label") || comando.title || (comando as HTMLButtonElement).labels?.length) return;
  const gia = comando.getAttribute("aria-labelledby");
  if (gia && document.getElementById(gia)) return;
  const stessoTipo = `[role="${comando.getAttribute("role")}"]`;
  for (let riquadro = comando.parentElement, passi = 0; riquadro && passi < 4; riquadro = riquadro.parentElement, passi++) {
    if (riquadro.querySelectorAll(stessoTipo).length > 1) return;
    const testo = primoTesto(riquadro);
    if (!testo) continue;
    testo.id ||= `nome-comando-${++contatore}`;
    comando.setAttribute("aria-labelledby", testo.id);
    return;
  }
}

export function useNomeDalTesto<T extends HTMLElement>(esterno: ForwardedRef<T>) {
  const interno = useRef<T | null>(null);
  // Una volta sola, quando il comando compare: a ogni ridisegno peserebbe sui moduli con centinaia di comandi.
  useEffect(() => { if (interno.current) collegaNomeDalTesto(interno.current); }, []);
  useImperativeHandle<T | null, T | null>(esterno, () => interno.current);
  return interno;
}
