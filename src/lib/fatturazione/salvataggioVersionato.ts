export class ConflittoDocumento extends Error {
  readonly code = "40001";
  constructor(message = "Il documento è cambiato in un'altra sessione. Le tue modifiche restano qui: scaricane una copia e ricarica la versione online prima di continuare.") {
    super(message);
    this.name = "ConflittoDocumento";
  }
}

export function eConflittoDocumento(errore: unknown): boolean {
  return !!errore && typeof errore === "object" && "code" in errore && ["40001", "PT409"].includes(String(errore.code));
}

/** Un PDF rigenerato o un controllo automatico può incrementare la versione
 * senza modificare il documento. Solo in quel caso è sicuro riprovare l'UPDATE.
 * Stato SDI, importi incassati, righe e ogni dato utente partecipano al confronto. */
export function documentoInvariatoPerSalvataggio(prima: object, dopo: object): boolean {
  const normalizza = (valore: unknown): unknown => {
    if (valore == null) return null;
    if (Array.isArray(valore)) return valore.map(normalizza);
    if (typeof valore === "object") return Object.fromEntries(Object.entries(valore).sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => [k, normalizza(v)]));
    return valore;
  };
  const a = prima as Record<string, unknown>, b = dopo as Record<string, unknown>;
  const ignorati = new Set(["version", "updated_at", "pdf_url", "storno_sdi"]);
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(k =>
    ignorati.has(k) || JSON.stringify(normalizza(a[k])) === JSON.stringify(normalizza(b[k])));
}
