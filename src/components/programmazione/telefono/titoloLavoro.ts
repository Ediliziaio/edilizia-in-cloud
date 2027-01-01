/** Il nome del cliente senza il codice davanti: è quello che si cerca con gli occhi. */
export function nomeLavoro(titolo: string, codice?: string | null) {
  const id = codice?.trim();
  return id && titolo.startsWith(id + " · ") ? titolo.slice(id.length + 3) : titolo;
}
/** Nome e poi codice: due commesse dello stesso cliente possono avere anche lo stesso indirizzo. */
export function titoloLavoro(titolo: string, codice?: string | null) {
  const id = codice?.trim(), nome = nomeLavoro(titolo, codice);
  return id && nome !== id ? `${nome} · ${id}` : nome;
}
/** Il codice da scrivere sulla seconda riga; niente se il titolo è già il codice. */
export const codiceSotto = (titolo: string, codice?: string | null) => { const id = codice?.trim(); return id && titolo !== id ? id : null; };
