/**
 * Dove sarà l'impianto, alla creazione del preventivo. È facoltativo: il preventivo nasce anche senza e la posizione
 * si chiede quando si calcola la resa. Se le coordinate ci sono, devono esserci tutte e due ed essere in Italia.
 */
export function posizioneImpianto(p: { indirizzo?: unknown; latitudine?: unknown; longitudine?: unknown }):
  { errore: string } | { indirizzo: string; latitudine: number | null; longitudine: number | null } {
  // La colonna non accetta il vuoto assente: senza indirizzo si scrive una stringa vuota.
  const indirizzo = typeof p.indirizzo === "string" ? p.indirizzo.trim() : "";
  const lat = p.latitudine ?? null, lng = p.longitudine ?? null;
  if (lat === null && lng === null) return { indirizzo, latitudine: null, longitudine: null };
  if (typeof lat !== "number" || !(lat >= 35 && lat <= 48)) return { errore: "latitudine fuori range Italia (35-48)" };
  if (typeof lng !== "number" || !(lng >= 6 && lng <= 19)) return { errore: "longitudine fuori range Italia (6-19)" };
  return { indirizzo, latitudine: lat, longitudine: lng };
}
