/** Due commesse dello stesso cliente possono avere anche lo stesso indirizzo. */
export function titoloLavoro(titolo: string, codice?: string | null) {
  const id = codice?.trim();
  return id && titolo !== id && !titolo.startsWith(id + " · ") ? `${id} · ${titolo}` : titolo;
}
