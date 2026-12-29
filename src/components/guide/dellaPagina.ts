/** Le guide della pagina in cui si è: prima quelle di questo indirizzo, poi quelle della sezione che la contiene. */
const pezzi = (indirizzo: string) => indirizzo.split(/[?#]/)[0].split("/").filter(Boolean);

export function guideDellaPagina<G extends { percorso: string }>(guide: G[], pathname: string, quante = 5): G[] {
  const qui = pezzi(pathname);
  const punti = (g: G) => {
    const p = pezzi(g.percorso);
    // «/azienda» da sola contiene tutto: vale soltanto quando si è proprio lì.
    if (p.length > qui.length || (p.length < 2 && p.length !== qui.length)) return 0;
    if (!p.every((s, i) => s.startsWith(":") || s === qui[i])) return 0;
    return p.length * 2 + (p.length === qui.length ? 1 : 0);
  };
  return guide.map(g => [punti(g), g] as const).filter(([n]) => n > 0).sort(([a], [b]) => b - a).slice(0, quante).map(([, g]) => g);
}
