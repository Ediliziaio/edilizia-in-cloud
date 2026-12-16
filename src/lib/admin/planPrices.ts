export function cents(raw: string) {
  const value = raw.trim();
  if (!/^\d{1,10}([.,]\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(/[.,]/);
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
export function annualComparison(month: number, year: number) {
  const total = month * 12;
  const saving = total - year;
  return { total, saving, monthlyEquivalent: Math.round(year / 12), percent: total ? (100 * saving) / total : null };
}

export function planEconomics(mrr: number, active: number, unitCents: number | null) {
  const revenue = Math.round(mrr * 100);
  const cost = active === 0 ? 0 : unitCents === null ? null : unitCents * active;
  const margin = cost === null ? null : revenue - cost;
  return { cost, margin, percent: margin === null || revenue <= 0 ? null : (100 * margin) / revenue };
}
export function localPlanCost(owner: string | undefined, id: string) {
  const key = "eic:plan-cost:v1:" + owner + ":" + id;
  return {
    read() {
      try {
        if (!owner) return null;
        const raw = localStorage.getItem(key);
        return raw !== null && /^\d{1,12}$/.test(raw) ? Number(raw) : null;
      } catch {
        return null;
      }
    },
    write(amount: number | null) {
      if (!owner) throw Error("Utente non disponibile");
      if (amount === null) localStorage.removeItem(key);
      else localStorage.setItem(key, String(amount));
    },
  };
}
export function portfolio(rows: { paidMrr: number; accessCompanies: number; unit: number | null }[]) {
  let revenue = 0,
    cost = 0,
    missing = 0;
  for (const r of rows) {
    revenue += Math.round(r.paidMrr * 100);
    const e = planEconomics(r.paidMrr, r.accessCompanies, r.unit);
    if (e.cost === null) missing++;
    else cost += e.cost;
  }
  const margin = missing ? null : revenue - cost;
  return { revenue, cost, missing, margin, percent: margin === null || !revenue ? null : (100 * margin) / revenue };
}
