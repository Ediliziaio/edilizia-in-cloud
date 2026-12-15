type Profile = {
  health_label_latest: string | null;
  health_score_latest: number | null;
  health_snapshot_date: string | null;
  login_count_30d: number | null;
  features_used_30d_count: number | null;
  stripe_subscription_status: string | null;
  angry_msgs_30d: number | null;
  is_at_risk: boolean | null;
};

export function assessment(p: Profile, now = Date.now()) {
  const age = now - Date.parse(p.health_snapshot_date ?? "");
  const measured = !!p.health_label_latest && p.health_score_latest != null &&
    age >= -86400000 && age < 3 * 86400000 &&
    ((p.login_count_30d ?? 0) > 0 || (p.features_used_30d_count ?? 0) > 0);
  const payment = ["unpaid", "past_due", "canceled"].includes(p.stripe_subscription_status ?? "");
  const complaints = (p.angry_msgs_30d ?? 0) >= 2;
  const reason = payment ? "Abbonamento da verificare" : complaints ? "Messaggi da verificare"
    : measured && p.is_at_risk ? "Utilizzo da verificare" : null;
  return { measured, reason, score: measured ? p.health_score_latest : null };
}

export function progressForCompany(requiredIds: string[], steps: { step_id: string; completed_at: string | null }[], started: string | null, status: string, now = Date.now()) {
  const done = new Set(steps.map(step => step.step_id));
  const remaining = requiredIds.filter(id => !done.has(id)).length;
  const last = steps.reduce((time, step) => Math.max(time, Date.parse(step.completed_at ?? "") || 0), Date.parse(started ?? "") || 0);
  const active = status === "in_progress";
  return {
    ready: active && requiredIds.length > 0 && !remaining,
    stalled: active && remaining > 0 && last > 0 && now - last >= 7 * 86400000,
    remaining,
  };
}
