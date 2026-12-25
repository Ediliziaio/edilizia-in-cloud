import { useCallback, useState } from "react";

/** Ogni finestra con chi l'ha aperta. */
const aperteDa = new WeakMap<Element, Element | null>();

/** Chi ha aperto può essere sparito: era la voce di un menu (si torna al suo pulsante) o una finestra che ha lasciato il posto a questa. */
function origine(da: Element | null): Element | null {
  if (!da || da.isConnected) return da;
  const pulsante = da.closest('[role="menu"]')?.getAttribute("aria-labelledby");
  if (pulsante) return document.getElementById(pulsante);
  const finestra = da.closest('[role="dialog"]');
  return finestra ? origine(aperteDa.get(finestra) ?? null) : null;
}

/**
 * Una finestra aperta da una riga non ha un suo «Trigger»: alla chiusura Radix lascia il fuoco in cima
 * alla pagina e chi usa la tastiera ricomincia da capo. Qui torna a chi l'ha aperta.
 * Si passa intero al contenuto della finestra: `<DialogContent {...useRitornoFuoco(open)}>`.
 */
export function useRitornoFuoco(open = true) {
  const [giro, setGiro] = useState<{ open: boolean; da: Element | null }>({ open: false, da: null });
  // Si guarda mentre la pagina è ancora quella di prima: se questa finestra ne sostituisce un'altra, un attimo dopo il pulsante premuto non c'è più.
  if (open !== giro.open) setGiro({ open, da: open ? document.activeElement : giro.da });
  const { da } = giro;
  const ref = useCallback((finestra: Element | null) => { if (finestra) aperteDa.set(finestra, da); }, [da]);
  const onCloseAutoFocus = (event: Event) => {
    event.preventDefault();
    const a = origine(da);
    // Se sopra c'è un'altra finestra aperta, il fuoco è suo.
    const sopra = [...document.querySelectorAll('[role="dialog"][data-state="open"]')].pop();
    if (a instanceof HTMLElement && (!sopra || sopra.contains(a))) a.focus({ preventScroll: true });
  };
  return { ref, onCloseAutoFocus };
}
