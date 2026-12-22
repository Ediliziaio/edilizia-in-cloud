/**
 * Cosa registrare quando Stripe comunica che un abbonamento è cambiato (customer.subscription.updated).
 *
 * 22/12/2026: il webhook aggiornava solo stato e date. Chi cambiava piano dalla pagina Abbonamento pagava il piano
 * nuovo su Stripe e restava su quello vecchio nell'app; chi disdiceva a fine periodo non lo vedeva scritto da nessuna
 * parte. Qui si decide, senza rete né database, cosa è cambiato.
 */
export interface PianoConPrezzi {
  id: string;
  name?: string | null;
  stripe_price_monthly_id: string | null;
  stripe_price_yearly_id: string | null;
}

export interface AbbonamentoStripe {
  status?: string | null;
  cancel_at_period_end?: boolean | null;
  cancel_at?: number | null;
  canceled_at?: number | null;
  items?: { data?: Array<{ price?: { id?: string | null; recurring?: { interval?: string | null } | null } | null }> } | null;
}

/** Abbonamenti Stripe che non sono il piano: hanno il loro percorso, e il portale del piano non li deve toccare. */
const TIPI_EXTRA = new Set(["whatsapp_addon", "ai_subscription"]);
export function eAbbonamentoDelPiano(sub: { metadata?: Record<string, string> | null }): boolean {
  return !TIPI_EXTRA.has(sub.metadata?.type ?? "");
}

/**
 * Vero solo se l'evento dice che è cambiato proprio il prezzo. Un rinnovo non basta: un'azienda può avere un piano
 * concordato a mano e pagare un prezzo di listino, e a ogni rinnovo si ritroverebbe il piano di listino.
 */
export function prezzoCambiato(sub: AbbonamentoStripe, precedente: AbbonamentoStripe | null | undefined): boolean {
  const prima = precedente ? prezzoDellAbbonamento(precedente) : null;
  const adesso = prezzoDellAbbonamento(sub);
  return !!prima && !!adesso && prima !== adesso;
}

/** L'id del prezzo Stripe dell'abbonamento, se c'è. */
export function prezzoDellAbbonamento(sub: AbbonamentoStripe): string | null {
  return sub.items?.data?.[0]?.price?.id ?? null;
}

/** Ciclo di fatturazione letto dal prezzo; null se Stripe non lo dice (non si inventa «mensile»). */
export function cicloDellAbbonamento(sub: AbbonamentoStripe): "monthly" | "yearly" | null {
  const intervallo = sub.items?.data?.[0]?.price?.recurring?.interval;
  return intervallo === "year" ? "yearly" : intervallo === "month" ? "monthly" : null;
}

/** Data della disdetta programmata: valorizzata finché è in programma, null se è stata ritirata. */
export function disdettaProgrammata(sub: AbbonamentoStripe, adesso = new Date()): string | null {
  if (!sub.cancel_at_period_end && !sub.cancel_at) return null;
  return (sub.canceled_at ? new Date(sub.canceled_at * 1000) : adesso).toISOString();
}

/**
 * Il piano che corrisponde al prezzo pagato. Null se l'abbonamento non è in regola (il piano nuovo si dà a chi lo ha
 * pagato), se il prezzo non è di listino (offerte con importo in linea) o se lo condividono più piani.
 */
export function pianoPagato(sub: AbbonamentoStripe, piani: PianoConPrezzi[]): PianoConPrezzi | null {
  if (sub.status !== "active" && sub.status !== "trialing") return null;
  const prezzo = prezzoDellAbbonamento(sub);
  if (!prezzo) return null;
  const trovati = piani.filter((p) => p.stripe_price_monthly_id === prezzo || p.stripe_price_yearly_id === prezzo);
  return trovati.length === 1 ? trovati[0] : null;
}
