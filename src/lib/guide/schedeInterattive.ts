import { utilizzabile } from "@/lib/silvio/controlliPagina";

// Solo schede dell'app, mai pulsanti di salvataggio o valori dei campi.
// I nomi rimangono locali e non vengono copiati nelle istruzioni o nel DOM.
export const nomiSchede = new WeakMap<HTMLElement, string>();

export function schedaDelPasso(frase: string) {
  const match = /^(?:Apri|Premi|Seleziona|Scegli|Vai (?:su|in))[^«]*«([^»]+)»(.*)$/i.exec(frase);
  if (!match) return;
  const candidati = Array.from(document.querySelectorAll<HTMLElement>('[data-ui="tabs-trigger"]'))
    .filter(el => nomiSchede.get(el) === match[1] && utilizzabile(el));
  if (candidati.length !== 1) return;
  return { el: candidati[0], singolo: /^[.!]?$/.test(match[2].trim()) };
}
