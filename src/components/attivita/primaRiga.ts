/** Cambiando pagina si riparte dalla prima riga, non dal fondo dell'elenco. */
export function primaRiga(elenco: HTMLElement | null) {
  if (!elenco) return;
  elenco.scrollTop = 0;
  // 80 = l'altezza della barra in alto, che copre l'inizio dell'elenco.
  if (elenco.getBoundingClientRect().top < 80) elenco.scrollIntoView?.({ block: "start" });
}
