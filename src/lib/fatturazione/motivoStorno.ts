/**
 * Il «Motivo storno» di una nota di credito (28/12/2026): un appunto dell'azienda, salvato sul documento.
 * Non entra nell'XML, nel PDF né nelle email: chi riceve la nota legge la causale, come prima.
 * I valori sono gli stessi del vincolo `documenti_fiscali_motivo_storno_check`.
 */
export const MOTIVI_STORNO = [
  { valore: "reso", nome: "Reso" },
  { valore: "annullamento", nome: "Annullamento" },
  { valore: "errore", nome: "Errore" },
  { valore: "sconto_postvendita", nome: "Sconto post-vendita" },
  { valore: "altro", nome: "Altro" },
] as const;

export const nomeMotivoStorno = (valore: string | null | undefined): string | null =>
  MOTIVI_STORNO.find((m) => m.valore === valore)?.nome ?? null;
