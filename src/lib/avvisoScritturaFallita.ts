import { toast } from "sonner";
import { userErrorMessage } from "@/lib/userErrorMessage";

/**
 * L'avviso generico di una scrittura fallita, solo se chi l'ha lanciata non ha già detto il perché (22/12/2026).
 *
 * `MutationCache.onError` scatta PRIMA dell'`onError` della singola mutation: il generico usciva sempre, e un
 * rifiuto spiegato («Conferma prima la liquidazione…») arrivava insieme a «Operazione non riuscita. Riprova tra
 * poco.», che dice il contrario. Qui si aspetta un attimo: se intanto è comparso un avviso di errore, basta quello.
 * Una mutation che mostra l'errore nella pagina, senza avviso, si dichiara `meta: { silent: true }`.
 */
export const ATTESA_AVVISO_MS = 400;

export function avvisaScritturaFallita(errore: unknown): void {
  const prima = new Set<unknown>(toast.getHistory());
  setTimeout(() => {
    // Un avviso aggiornato (da «salvataggio…» a errore) è un oggetto nuovo anche lui.
    const spiegato = toast.getHistory().some((t) => !prima.has(t) && "type" in t && t.type === "error");
    if (!spiegato) toast.error(userErrorMessage(errore));
  }, ATTESA_AVVISO_MS);
}
