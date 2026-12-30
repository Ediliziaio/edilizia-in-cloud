// Contratto usato anche dal browser. Nessun testo proveniente da eccezioni o moduli.
export function diagnosticaPagina(nome: unknown, percorso: unknown) {
  const error_name = typeof nome === "string" && [
    "TypeError", "RangeError", "ReferenceError", "SyntaxError", "ChunkLoadError", "NetworkError",
  ].includes(nome) ? nome : "Error";
  const area = typeof percorso === "string"
    ? /^\/azienda(?:\/(ordini|clienti|commesse|magazzino|impostazioni|personale|attivita|scadenzario|marketing|fatturazione))?(?=[/?#]|$)/.exec(percorso)
    : null;
  return {
    error_name,
    error_message: "Impossibile visualizzare la pagina",
    url: area?.[0] ?? "Non condivisa",
  };
}
