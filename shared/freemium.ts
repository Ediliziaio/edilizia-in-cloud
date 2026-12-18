// The generic status "free" is also used by legacy contracts.
export const FREE_PLAN_ID = "b757a5a2-f1e7-4e16-86a6-915c0636ba99";
export function isNativeFree(
  company?: { subscription_plan_id?: unknown } | null,
) {
  return company?.subscription_plan_id === FREE_PLAN_ID;
}
export const MONTH_TRIAL_ID = "6fb6e4aa-f985-4e0d-9810-c3728c847b0a";
export function blocksBankConnection(company?: { subscription_plan_id?: unknown } | null) {
  return isNativeFree(company) || isMonthTrial(company);
}
export function isMonthTrial(company?: { subscription_plan_id?: unknown } | null) {
  return company?.subscription_plan_id === MONTH_TRIAL_ID;
}
export const upgradeMessages = {
  billing_external: "Puoi importare le fatture e i file XML. Il collegamento a un programma di fatturazione esterno non è incluso nel piano.",
  bank_psd2:
    "Puoi importare gli estratti conto. Per sincronizzare la banca scegli un piano con collegamento bancario.",
  sdi_live:
    "Puoi importare le fatture emesse e ricevute. Per inviare e ricevere tramite SdI scegli un piano con fatturazione elettronica.",
};

// Explicit catalogue, excludes negotiated and producer plans.
export const freeUpgradeSlugs = ["starter", "pro", "business", "enterprise"];
export function verifiedFreeUpgrade(session: Record<string, unknown>, sub: {
  id?: string;
  customer?: string;
  status?: string;
  items?: { data?: Array<{ quantity?: number; price?: { id?: string } }> };
}, price: string) {
  const items = sub.items?.data;
  return session.mode === "subscription" && session.payment_status === "paid" &&
    Number(session.amount_total) > 0 && !!sub.id &&
    sub.id === session.subscription &&
    !!sub.customer && sub.customer === session.customer &&
    sub.status === "active" &&
    !!price && items?.length === 1 && items[0].quantity === 1 &&
    items[0].price?.id === price;
}
