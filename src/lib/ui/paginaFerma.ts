/**
 * Cambiando scheda la pagina non si muove (23/12/2026), come nella singola commessa (`useOrderDetailNavigation`).
 */

/** A scorrere è la finestra; da telefono è `<main>`, sotto la testata dell'app. */
function areaCheScorre(elemento: HTMLElement): Element {
  let padre = elemento.parentElement;
  while (padre && padre !== document.body) {
    if (/auto|scroll/.test(getComputedStyle(padre).overflowY) && padre.scrollHeight > padre.clientHeight) return padre;
    padre = padre.parentElement;
  }
  return document.scrollingElement ?? document.documentElement;
}

/**
 * Passando a una scheda più corta (o mentre la nuova si carica) il browser tirerebbe su la pagina. Finché si è
 * scesi, la pagina resta alta quanto basta perché quel punto esista ancora; risalendo, lo spazio si ritira.
 */
export function fermaAltezza(pagina: HTMLElement): () => void {
  let frame = 0;
  const misura = () => {
    frame = 0;
    const area = areaCheScorre(pagina);
    const sotto = Math.max(0, area.scrollHeight - area.scrollTop - area.clientHeight);
    const serve = area.scrollTop > 0 ? Math.floor(pagina.offsetHeight - sotto) : 0;
    pagina.style.minHeight = serve > 0 ? `${serve}px` : "";
  };
  const chiedi = () => { frame ||= requestAnimationFrame(misura); };
  // In cattura: lo scorrimento di `<main>` non risale fino al documento.
  document.addEventListener("scroll", chiedi, { capture: true, passive: true });
  window.addEventListener("resize", chiedi);
  return () => {
    cancelAnimationFrame(frame);
    document.removeEventListener("scroll", chiedi, { capture: true });
    window.removeEventListener("resize", chiedi);
    pagina.style.minHeight = "";
  };
}

/** Solo se l'inizio della scheda è già coperto dalla barra ferma, la scheda nuova riparte da subito sotto, di colpo. */
export function ripartiSottoLaBarra(pagina: HTMLElement) {
  const barra = pagina.querySelector<HTMLElement>(".eic-barra-fissa");
  const pannello = barra?.parentElement?.querySelector<HTMLElement>(':scope > [role="tabpanel"][data-state="active"]');
  if (!barra || !pannello) return;
  const coperto = barra.getBoundingClientRect().bottom + 12 - pannello.getBoundingClientRect().top;
  // «instant», non «auto»: il CSS del sito rende morbido ogni scorrimento «auto».
  if (coperto > 1) areaCheScorre(pagina).scrollBy?.({ top: -coperto, behavior: "instant" });
}
