/** Da quanto tempo un cliente aspetta: «12 min», «3 h», «2 g». Breve, perché sta in una riga d'elenco. */
export function attesaDa(iso: string | null | undefined, adesso = Date.now()): string | null {
  const inizio = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(inizio)) return null;
  const minuti = Math.max(1, Math.floor((adesso - inizio) / 60_000));
  if (minuti < 60) return `${minuti} min`;
  const ore = Math.floor(minuti / 60);
  return ore < 48 ? `${ore} h` : `${Math.floor(ore / 24)} g`;
}
