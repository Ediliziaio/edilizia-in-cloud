/** Parole e testi dei modelli WhatsApp, uguali in elenco modelli, invii a molti e chat. */
interface Pezzo { type?: string; format?: string; text?: string; buttons?: unknown }

/** «promo_infissi_primavera» → «Promo infissi primavera»: il nome vero resta quello, cambia come si legge. */
export function nomeModello(nome: string | null | undefined): string {
  const testo = (nome ?? "").replace(/_+/g, " ").trim();
  return testo ? testo[0].toUpperCase() + testo.slice(1) : "—";
}

/** I pezzi del modello come li tiene Meta: a volte un elenco, a volte dentro `components`. */
export function pezziModello(json: unknown): Pezzo[] {
  const elenco = Array.isArray(json) ? json : (json as { components?: unknown } | null)?.components;
  return Array.isArray(elenco) ? elenco as Pezzo[] : [];
}
export const testoModello = (json: unknown) => pezziModello(json).find((p) => p.type === "BODY")?.text ?? "";

/** Stato di un invio a molti: la parola e il tono (uno solo per significato). */
export function statoInvio(stato: string | null | undefined): { nome: string; tono: string } {
  const verde = "bg-emerald-100 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-500/20 dark:text-emerald-200";
  const azzurro = "bg-sky-100 text-sky-800 hover:bg-sky-100 dark:bg-sky-500/20 dark:text-sky-200";
  const rosso = "bg-red-100 text-red-800 hover:bg-red-100 dark:bg-red-500/20 dark:text-red-200";
  const neutro = "bg-muted text-muted-foreground hover:bg-muted";
  switch ((stato ?? "").toLowerCase()) {
    case "scheduled": return { nome: "Programmato", tono: azzurro };
    case "sending": return { nome: "In invio", tono: azzurro };
    case "completed": return { nome: "Completato", tono: verde };
    case "failed": return { nome: "Non riuscito", tono: rosso };
    case "cancelled": return { nome: "Annullato", tono: neutro };
    case "draft": return { nome: "Bozza", tono: neutro };
    default: return { nome: stato || "—", tono: neutro };
  }
}

/** Stato di un singolo destinatario. */
export function statoDestinatario(stato: string | null | undefined): string {
  const nomi: Record<string, string> = {
    pending: "In attesa", queued: "In attesa", sending: "In invio", sent: "Inviato", delivered: "Consegnato",
    read: "Letto", replied: "Ha risposto", failed: "Non riuscito", skipped: "Saltato", cancelled: "Annullato",
  };
  return nomi[(stato ?? "").toLowerCase()] ?? stato ?? "—";
}

/** Categoria di Meta in parole di tutti i giorni. Conta: decide quanto Meta fa pagare il messaggio. */
export function categoriaModello(categoria: string | null | undefined): string {
  const nomi: Record<string, string> = { MARKETING: "Promozionale", UTILITY: "Di servizio", AUTHENTICATION: "Codice di accesso" };
  return nomi[(categoria ?? "").toUpperCase()] ?? categoria ?? "—";
}

/** Un invio programmato la cui ora è passata da mezz'ora e che non è partito: va detto, non basta «Programmato». */
export function invioFermo(invio: { status?: string | null; scheduled_at?: string | null; started_at?: string | null }, adesso = Date.now()): boolean {
  return invio.status === "scheduled" && !invio.started_at && !!invio.scheduled_at && adesso - Date.parse(invio.scheduled_at) > 30 * 60_000;
}
