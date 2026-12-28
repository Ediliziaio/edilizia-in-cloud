/** Il QR «solo con accesso» da riaprire appena fatto l'accesso: vale per questa scheda del browser. */
const CHIAVE = "eic.qr-dopo-accesso";

export function segnaQrDopoAccesso(token: string): void {
  try { sessionStorage.setItem(CHIAVE, token); } catch { /* browser senza memoria: si riapre il QR a mano */ }
}

export function scordaQrDopoAccesso(): void {
  try { sessionStorage.removeItem(CHIAVE); } catch { /* niente */ }
}

export function percorsoQrDopoAccesso(): string | null {
  try {
    const token = sessionStorage.getItem(CHIAVE);
    return token ? `/qr/${encodeURIComponent(token)}` : null;
  } catch {
    return null;
  }
}
