import { differenceInDays, isValid } from "date-fns";
import { AlertTriangle, Clock, CreditCard, ListChecks, PauseCircle, UserX, type LucideIcon } from "lucide-react";
import { isDemoCompanyId } from "@/lib/constants/demoCompany";
import { metodoValido } from "@/lib/admin/effettiAzienda";

/** Metodi che non sono un pagamento. «Regalata» invece è una scelta: non va segnalata. */
const SENZA_PAGAMENTO = new Set(["", "none", "free", "trial"]);
const STRIPE_FALLITO = new Set(["past_due", "unpaid", "incomplete_expired"]);
const GIORNI_ASSENZA = 14;

export interface SituazioneAzienda {
  id?: string;
  status: string;
  trialEndsAt: string | null;
  paymentMethod: string | null | undefined;
  stripeStatus?: string | null;
  /** null quando non si sa: allora non si consiglia niente sull'avvio. */
  onboardingPct?: number | null;
  daysSinceLastOrder?: number | null;
  /** Ultimo accesso di una persona dell'azienda. null = mai entrata, undefined = non si sa. */
  lastAccess?: string | null;
}

export interface CosaFare {
  icon: LucideIcon;
  message: string;
  /** Per la colonna dell'elenco. */
  breve: string;
  priority: "high" | "medium" | "low";
  /** Scheda dell'azienda dove si risolve. */
  tab: string;
}

const PESO = { high: 0, medium: 1, low: 2 };

/** Cosa fare con un'azienda, dalla più urgente. La stessa lista per elenco, riga aperta e scheda. */
export function cosaFareAzienda({ id, status, trialEndsAt, paymentMethod, stripeStatus, onboardingPct = null, daysSinceLastOrder = null, lastAccess }: SituazioneAzienda, oggi = new Date()): CosaFare[] {
  // La demo è nostra: non paga, non si blocca e non va richiamata.
  if (isDemoCompanyId(id)) return [];
  const cose: CosaFare[] = [];
  const senzaPagamento = SENZA_PAGAMENTO.has((paymentMethod ?? "").trim().toLowerCase());
  const inUso = status === "active" || status === "trial";

  if (status === "suspended") cose.push({ icon: PauseCircle, breve: "Sospesa", message: "Sospesa: chiarisci il motivo e riattivala", priority: "high", tab: "abbonamento" });
  if (status === "expired") cose.push({ icon: AlertTriangle, breve: "Non entra", message: "Scaduta: contattala per riattivarla", priority: "high", tab: "abbonamento" });

  if (status === "trial" && trialEndsAt && isValid(new Date(trialEndsAt))) {
    const fine = new Date(trialEndsAt);
    const giorni = differenceInDays(fine, oggi);
    if (fine < oggi) {
      cose.push({ icon: AlertTriangle, breve: "Prova finita", message: "Prova finita: proponi un piano o allungala", priority: "high", tab: "abbonamento" });
    } else if (giorni <= 7) {
      const quando = giorni === 0 ? "oggi" : giorni === 1 ? "tra 1 giorno" : `tra ${giorni} giorni`;
      cose.push({ icon: giorni <= 3 ? AlertTriangle : Clock, breve: `Prova finisce ${quando}`, message: `La prova finisce ${quando}: proponi un piano`, priority: giorni <= 3 ? "high" : "medium", tab: "abbonamento" });
    }
  }

  if (inUso && STRIPE_FALLITO.has((stripeStatus ?? "").toLowerCase())) {
    cose.push({ icon: CreditCard, breve: "Pagamento fallito", message: "Pagamento fallito: chiedi di aggiornare la carta", priority: "high", tab: "abbonamento" });
  } else if (status === "active" && !metodoValido(paymentMethod)) {
    // Attiva senza metodo: l'app le mostra solo la pagina per attivare il pagamento (BillingActivationGuard).
    cose.push({ icon: CreditCard, breve: "Bloccata", message: senzaPagamento ? "Non può lavorare: manca il metodo di pagamento" : "Non può lavorare: il metodo di pagamento va messo a carta, SEPA o bonifico", priority: "high", tab: "abbonamento" });
  }

  if (inUso && lastAccess !== undefined) {
    const giorni = lastAccess ? differenceInDays(oggi, new Date(lastAccess)) : null;
    if (giorni === null) {
      cose.push({ icon: UserX, breve: "Mai entrata", message: "Nessuno è mai entrato: chiamala", priority: "medium", tab: "note" });
    } else if (giorni > GIORNI_ASSENZA) {
      cose.push({ icon: UserX, breve: `Assente da ${giorni} giorni`, message: `Nessuno entra da ${giorni} giorni: chiamala`, priority: giorni > 30 ? "high" : "medium", tab: "note" });
    }
  }

  if (onboardingPct !== null && onboardingPct < 100) {
    cose.push({ icon: ListChecks, breve: `Avvio fermo al ${onboardingPct}%`, message: `Avvio fermo al ${onboardingPct}%: aiutala a partire`, priority: onboardingPct < 40 ? "high" : "medium", tab: "onboarding" });
  }
  if (senzaPagamento && status === "trial") {
    cose.push({ icon: CreditCard, breve: "Manca il pagamento", message: "Manca il metodo di pagamento", priority: "medium", tab: "abbonamento" });
  }
  if (daysSinceLastOrder !== null && daysSinceLastOrder > GIORNI_ASSENZA && status === "active") {
    cose.push({ icon: UserX, breve: `Nessuna commessa da ${daysSinceLastOrder} giorni`, message: `Nessuna commessa nuova da ${daysSinceLastOrder} giorni: sentila`, priority: daysSinceLastOrder > 30 ? "high" : "medium", tab: "note" });
  }
  return cose.sort((a, b) => PESO[a.priority] - PESO[b.priority]);
}
