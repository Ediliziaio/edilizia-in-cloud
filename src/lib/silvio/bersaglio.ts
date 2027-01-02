export function bersaglio(nome: string) {
  const selettore = nome === "attivita" ? '[data-silvio-passo],[data-guide-id="attivita"]' : "[data-silvio-passo]";
  return Array.from(document.querySelectorAll<HTMLElement>(selettore)).find(el => {
    if ((el.dataset.silvioPasso ?? el.dataset.guideId) !== nome || el.closest('[hidden],[inert],[aria-hidden=true],:disabled,[aria-disabled=true]')) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility === "visible";
  });
}
