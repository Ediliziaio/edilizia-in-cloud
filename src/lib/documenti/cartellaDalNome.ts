const parole = (testo: string) => testo.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((p) => p.length >= 3);
/** Singolare e plurale contano uguale: «Fatture» e «fattura_12.pdf». */
const radice = (p: string) => (p.length >= 5 ? p.slice(0, -1) : p);

/**
 * La cartella del Drive da proporre: quella il cui nome compare tutto nel nome di ogni file. Con file diversi o due
 * cartelle ugualmente adatte non si propone niente.
 */
export function cartellaDalNome(nomiFile: string[], cartelle: { id: string; name: string }[]): string | null {
  if (!nomiFile.length) return null;
  let scelta: string | null = null;
  for (const nome of nomiFile) {
    const nelFile = new Set(parole(nome.replace(/\.[^.]+$/, "")).map(radice));
    const adatte = cartelle
      .map((c) => ({ id: c.id, cerca: parole(c.name.split("/").pop() ?? "").map(radice) }))
      .filter(({ cerca }) => cerca.length > 0 && cerca.every((p) => nelFile.has(p)))
      .sort((a, b) => b.cerca.length - a.cerca.length);
    if (!adatte.length || (adatte[1] && adatte[1].cerca.length === adatte[0].cerca.length)) return null;
    if (scelta && scelta !== adatte[0].id) return null;
    scelta = adatte[0].id;
  }
  return scelta;
}
