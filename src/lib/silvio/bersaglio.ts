export function bersaglio(nome: string) {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-silvio-passo]")).find(el => {
    if (el.dataset.silvioPasso !== nome || el.closest('[hidden],[inert],[aria-hidden=true],:disabled,[aria-disabled=true]')) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility === "visible";
  });
}
