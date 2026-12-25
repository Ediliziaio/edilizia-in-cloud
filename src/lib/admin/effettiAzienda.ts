import type { ConfirmOptions } from "@/components/ui/confirm-dialog";
import { isDemoCompanyId } from "@/lib/constants/demoCompany";
import { GIFTED_EXEMPT_METHODS } from "@/lib/paymentStatus";

const SBLOCCANO = new Set(["stripe", "sepa_debit", "bank_transfer"]);
/** Col suo metodo di pagamento un'azienda attiva può lavorare? Stessa regola di useBillingActivationGate. */
export function metodoValido(metodo: string | null | undefined): boolean {
  const m = (metodo ?? "").trim().toLowerCase();
  return SBLOCCANO.has(m) || GIFTED_EXEMPT_METHODS.has(m);
}

/**
 * Cosa succede davvero a chi lavora nell'azienda, stato per stato. Lo decidono usePaymentMethodGate
 * (strumenti a consumo) e useBillingActivationGate (accesso): se cambiano loro, si cambiano le frasi.
 */
export function effettoStato(stato: string, metodo?: string | null, id?: string): string {
  if (isDemoCompanyId(id)) return "È la demo: si continua a entrare e a lavorare come prima, cambia solo l'etichetta.";
  const regalata = GIFTED_EXEMPT_METHODS.has((metodo ?? "").trim().toLowerCase());
  if (stato === "suspended") {
    return regalata
      ? "È regalata: continua a entrare e a lavorare come prima, esce solo dai conteggi delle attive."
      : "Continua a entrare e a lavorare, ma si spengono email, WhatsApp, AI, render, firma e invio delle fatture. Nessun dato viene toccato: la riattivi quando vuoi.";
  }
  if (stato === "expired") {
    return regalata
      ? "È regalata: continua a entrare come prima, ma risulta scaduta."
      : "Nessuno può più lavorare: chi entra vede solo la pagina per attivare il pagamento. Nessun dato viene toccato: la riattivi quando vuoi.";
  }
  if (stato === "active") {
    return metodoValido(metodo)
      ? "Torna a usare tutto quello che prevede il suo piano, da subito."
      : "Attenzione: non ha un metodo di pagamento valido. Finché non lo aggiunge vede solo la pagina per attivarlo. Se vuoi farla lavorare subito, allungale la prova o segnala come regalata.";
  }
  if (stato === "trial") return "Usa l'app come in prova. Quando la prova finisce passa da sola a «Scaduto». Se la data di fine è già passata, allungala: altrimenti resta fuori.";
  return "";
}

const VERBO: Record<string, string> = { suspended: "Sospendi", active: "Attiva", trial: "Metti in prova", expired: "Segna scaduta" };

export function confermaStato({ name, id, payment_method }: { name: string; id?: string; payment_method?: string | null }, stato: string): ConfirmOptions {
  const verbo = VERBO[stato] ?? "Cambia stato";
  return {
    title: `${verbo}: ${name}?`,
    description: effettoStato(stato, payment_method, id),
    confirmLabel: verbo,
    variant: stato === "suspended" || stato === "expired" ? "destructive" : "default",
  };
}

export const confermaAccesso = (nome: string): ConfirmOptions => ({
  title: `Entrare in ${nome}?`,
  description: "Vedi i suoi dati veri e quello che modifichi resta salvato, come se lo facesse l'azienda. L'accesso viene registrato.",
  confirmLabel: "Entra",
});
