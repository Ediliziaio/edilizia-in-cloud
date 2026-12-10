/** Il PDF passato all'OCR contiene una sola pagina, anche se nell'originale era la n-esima. */
export function richiestaPaginaComputo(numeroOriginale: number): string {
  if (!Number.isSafeInteger(numeroOriginale) || numeroOriginale < 1) throw new Error("Numero pagina originale non valido.");
  return `L'allegato contiene UNA SOLA PAGINA, estratta dalla pagina fisica ${numeroOriginale} del documento originale. Trascrivi interamente la SOLA PAGINA ALLEGATA. Il numero originale è un riferimento di provenienza: NON cercare una pagina ${numeroOriginale} dentro questo allegato. Ignora la numerazione stampata per scegliere la pagina. Restituisci solo il testo trascritto, senza commenti introduttivi o richieste di altri file.`;
}
/** Una risposta conversazionale sul numero di pagina non è testo OCR valido. */
export function verificaPaginaComputo(text: string, pagina: number): string {
  const normal = text.normalize("NFKC").replace(/\s+/g, " ");
  const refusal = /non (?:posso|è possibile|riesco a) (?:trascrivere|leggere|accedere)|pagina.{0,70}(?:non (?:è )?(?:presente|disponibile)|mancante)|(?:non (?:è )?(?:presente|disponibile)).{0,70}pagina|(?:inviami|inviare|caricare|caricami).{0,50}(?:pagina|file)/i;
  if (!normal.trim() || refusal.test(normal)) throw new Error(`OCR pagina ${pagina}: trascrizione non disponibile. Una risposta sulla numerazione non conferma la lettura del documento.`);
  return text;
}
