/**
 * Che cosa è andato storto quando una giornata non si legge o non si salva (24/12/2026).
 *
 * Prima ogni errore finiva nella stessa frase: «serve il permesso» quando mancava la rete, «controlla la
 * connessione» quando mancava il permesso. Dal tipo dipendono il testo e se ha senso riprovare da soli.
 */
import { isNetworkError } from "@/lib/userErrorMessage";

export type TipoErrore = "rete" | "server" | "permesso" | "sessione" | "conflitto" | "dati";

/** Senza rete una lettura non parte nemmeno: react-query la mette in pausa e un errore vero non c'è. */
export const RETE_ASSENTE: Error & { code: string } = Object.assign(new Error("Connessione assente."), { code: "RETE_ASSENTE" });

const PER_CODICE: Record<string, TipoErrore> = {
  RETE_ASSENTE: "rete",
  "42501": "permesso", PT403: "permesso",
  PGRST301: "sessione", PGRST302: "sessione", PGRST303: "sessione", PT401: "sessione",
  PT409: "conflitto", "40001": "conflitto",
};

export function tipoErrore(e: unknown): TipoErrore {
  const x = e as { code?: unknown; message?: unknown } | null | undefined;
  const codice = String(x?.code ?? "");
  if (PER_CODICE[codice]) return PER_CODICE[codice];
  // Dati rifiutati da un controllo del database: rimandarli uguali non serve.
  if (/^(22|23|P0)/.test(codice)) return "dati";
  if (/\bjwt\b/i.test(String(x?.message ?? ""))) return "sessione";
  return isNetworkError(e) ? "rete" : "server";
}

/** Rete o server: lo stesso invio, più tardi, può riuscire. Con un permesso, un conflitto o un dato sbagliato no. */
export function riprovabile(e: unknown): boolean {
  const tipo = tipoErrore(e);
  return tipo === "rete" || tipo === "server";
}

/** Al posto della pagina, quando non si leggono le persone o i cantieri del giorno. */
export function testoLettura(e: unknown): string {
  switch (tipoErrore(e)) {
    case "rete": return "Connessione assente o troppo debole: non riesco a leggere persone e cantieri del giorno.";
    case "permesso": return "Non riesco a leggere persone e cantieri del giorno. Serve il permesso «Operai» oltre a «Commesse».";
    case "sessione": return "La sessione è scaduta: ricarica la pagina ed entra di nuovo.";
    default: return "Il server non risponde: non riesco a leggere persone e cantieri del giorno. Riprova fra poco.";
  }
}

/** Accanto allo stato della giornata, quando il salvataggio non è riuscito. */
export function testoSalvataggio(e: unknown): string {
  const dalServer = String((e as { message?: unknown } | null)?.message ?? "").trim();
  switch (tipoErrore(e)) {
    case "rete": return "Non salvato: manca la connessione. Riprovo da solo appena torna.";
    case "server": return "Non salvato: il server non risponde. Riprovo da solo fra poco.";
    case "sessione": return "Non salvato: la sessione è scaduta. Ricarica la pagina ed entra di nuovo, le modifiche restano in questo browser.";
    case "permesso": return `Non salvato. ${dalServer || "Non hai il permesso di modificare la programmazione."}`;
    default: return `Non salvato. ${dalServer || "Controlla la giornata e riprova."}`;
  }
}

/** «sopralluoghi, assistenze e squadre»; oltre quattro voci si dice quante sono. */
export function elencoFonti(nomi: string[]): string {
  if (nomi.length > 4) return `${nomi.slice(0, 3).join(", ")} e altre ${nomi.length - 3} fonti`;
  return nomi.length > 1 ? `${nomi.slice(0, -1).join(", ")} e ${nomi[nomi.length - 1]}` : nomi[0] ?? "";
}
