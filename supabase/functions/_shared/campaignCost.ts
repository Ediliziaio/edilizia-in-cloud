// Both the UI estimate and the server use the same company quota snapshot.
// The wallet remains authoritative for the actual debit.
export function campaignCost(
  raw: unknown,
  companyId: string,
  recipients: number,
) {
  if (
    !raw || typeof raw !== "object" || !companyId ||
    !Number.isSafeInteger(recipients) || recipients < 0
  ) return null;
  const q = raw as Record<string, unknown>;
  const remaining = q.remaining;
  const price = q.effective_price_eur;
  if (
    q.company_id !== companyId || typeof q.is_free !== "boolean" ||
    typeof q.wallet_sends_blocked !== "boolean" ||
    typeof remaining !== "number" || !Number.isSafeInteger(remaining) ||
    remaining < -1 ||
    typeof price !== "number" || !Number.isFinite(price) || price < 0 ||
    typeof q.wallet_balance_eur !== "number" ||
    !Number.isFinite(q.wallet_balance_eur)
  ) return null;
  const included = q.is_free || remaining === -1
    ? recipients
    : Math.min(recipients, remaining);
  const amount = (count: number) =>
    Number((Math.max(0, count - included) * price).toFixed(8));
  const total = amount(recipients);
  if (!Number.isFinite(total)) return null;
  return {
    included,
    total,
    balance: q.wallet_balance_eur,
    blocked: q.wallet_sends_blocked,
    refund(failed: number) {
      if (!Number.isInteger(failed) || failed < 0 || failed > recipients) {
        throw Error("Numero di invii non valido");
      }
      return Number((total - amount(recipients - failed)).toFixed(8));
    },
  };
}
