/**
 * Dove si è rimasti su una pianta: com'è oggi o il progetto. Lo scrive l'editor, in questo browser;
 * la scheda riparte da lì quando il collegamento non dice quale disegno aprire. Prima, dopo un'ora
 * di progetto, tornava sempre su «Stato di fatto» e il lavoro sembrava sparito.
 */
type Vista = "fatto" | "progetto";

export const chiaveVista = (companyId: string, planimetriaId: string) => `planimetria-vista:${companyId}:${planimetriaId}`;

export function vistaRicordata(chiave: string | undefined): Vista {
  try { return chiave && localStorage.getItem(chiave) === "progetto" ? "progetto" : "fatto"; }
  catch { return "fatto"; }
}

export function ricordaVista(chiave: string | undefined, vista: Vista) {
  if (chiave) try { localStorage.setItem(chiave, vista); } catch { /* Archiviazione locale disabilitata. */ }
}
