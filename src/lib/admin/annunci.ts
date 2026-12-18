/** Regole degli annunci di piattaforma, usate sia dal banner delle aziende sia dalla pagina admin. */
export interface AnnuncioVisibile {
  id: string;
  title: string;
  content: string;
  type: string;
  target_status: string;
  expires_at: string | null;
}

const CHIAVE_CHIUSI = "annunci-chiusi";
const MASSIMO_RICORDATI = 50;

export const annuncioScaduto = (a: { expires_at: string | null }, adesso = Date.now()) =>
  !!a.expires_at && new Date(a.expires_at).getTime() <= adesso;

/** Finché lo stato dell'azienda non è noto passano solo gli annunci per tutti. */
export const annuncioPerAzienda = (a: { target_status: string }, statoAzienda: string | null | undefined) =>
  a.target_status === "all" || a.target_status === statoAzienda;

/** Se il testo cambia è un altro annuncio: chi aveva chiuso il vecchio lo rivede. */
export const improntaAnnuncio = (a: Pick<AnnuncioVisibile, "id" | "title" | "content">) => `${a.id}|${a.title}|${a.content}`;

export function leggiAnnunciChiusi(): string[] {
  try {
    const valore: unknown = JSON.parse(localStorage.getItem(CHIAVE_CHIUSI) ?? "[]");
    return Array.isArray(valore) ? valore.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export function ricordaAnnuncioChiuso(impronta: string): string[] {
  const chiusi = [...leggiAnnunciChiusi().filter((v) => v !== impronta), impronta].slice(-MASSIMO_RICORDATI);
  try {
    localStorage.setItem(CHIAVE_CHIUSI, JSON.stringify(chiusi));
  } catch {
    // Memoria del browser piena o bloccata: resta chiuso fino alla ricarica.
  }
  return chiusi;
}
