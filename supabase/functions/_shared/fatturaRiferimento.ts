/** Estremi della fattura originaria: validazione condivisa fra editor e invio. */
export function erroriFatturaRiferimento(rif: { numero?: unknown; data?: unknown } | null | undefined, dataNota?: string): string[] {
  const errori: string[] = [];
  const numero = typeof rif?.numero === "string" ? rif.numero : "";
  const data = typeof rif?.data === "string" ? rif.data : "";
  if (!numero.trim()) errori.push("Inserisci il numero della fattura originaria");
  else if (numero.length > 20) errori.push("Il numero della fattura originaria deve avere al massimo 20 caratteri");
  const valida = /^\d{4}-\d{2}-\d{2}$/.test(data) && !Number.isNaN(Date.parse(data)) && new Date(data).toISOString().slice(0, 10) === data;
  if (!valida) errori.push("Inserisci una data valida per la fattura originaria");
  else if (dataNota && data > dataNota) errori.push("La nota di credito non può precedere la fattura originaria");
  return errori;
}
