type Plan = {
  id: string;
  name: string;
  slug: string | null;
  stripe_price_monthly_id: string | null;
  stripe_price_yearly_id: string | null;
};
type Subscription = {
  id: string;
  metadata?: Record<string, string>;
  items: { data: { price: { id?: string } }[] };
};

// Price IDs follow upgrades even when checkout metadata is stale.
// Never infer a plan from an amount or a shared Stripe customer.
export function resolvePlan(
  sub: Subscription,
  plans: Plan[],
  links: { stripe_subscription_id: string | null; plan_id: string | null }[],
) {
  const prices = new Set(sub.items.data.map((i) => i.price.id).filter(Boolean));
  const matches = plans.filter(
    (p) =>
      prices.has(p.stripe_price_monthly_id || "") ||
      prices.has(p.stripe_price_yearly_id || ""),
  );
  if (matches.length === 1) return matches[0].name;
  const meta = sub.metadata ?? {};
  const linked = links.filter(
    (l) => l.stripe_subscription_id === sub.id && l.plan_id,
  );
  const candidates = matches.length ? matches : plans;
  for (const id of [
    linked.length === 1 ? linked[0].plan_id : null,
    meta.plan_id,
  ]) {
    const plan = id && candidates.find((p) => p.id === id);
    if (plan) return plan.name;
  }
  const bySlug = candidates.filter(
    (p) => meta.plan_slug && p.slug === meta.plan_slug,
  );
  if (bySlug.length === 1) return bySlug[0].name;
  return matches.length
    ? "sconosciuto"
    : meta.plan_name?.trim() || "sconosciuto";
}
