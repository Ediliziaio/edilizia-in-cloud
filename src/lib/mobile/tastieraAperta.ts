/**
 * Nell'app Android la tastiera accorcia la pagina: la barra in basso le resta appoggiata sopra e copre il campo in cui si
 * scrive. Finché si scrive, `html[data-tastiera]` la toglie (index.css). Su iPhone e nei browser la tastiera sta SOPRA la
 * pagina, l'altezza non cambia e qui non succede niente.
 */
const DI_TESTO = "textarea, [contenteditable=true], input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=range], [type=file], [type=color])";

export function seguiTastiera(): void {
  if (!window.matchMedia?.("(pointer: coarse)").matches) return;
  let larga = 0, alta = 0;
  const guarda = () => {
    // Girando il telefono si riparte: l'altezza piena è un'altra.
    if (innerWidth !== larga) { larga = innerWidth; alta = innerHeight; }
    alta = Math.max(alta, innerHeight);
    const scrive = Boolean(document.activeElement?.matches(DI_TESTO));
    document.documentElement.toggleAttribute("data-tastiera", scrive && alta - innerHeight > 150);
  };
  guarda();
  for (const evento of ["resize", "focusin", "focusout"]) window.addEventListener(evento, guarda);
}
