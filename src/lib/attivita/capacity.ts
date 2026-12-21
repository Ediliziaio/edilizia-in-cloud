import type { lavoroSquadra } from "./squadra";
type Groups = ReturnType<typeof lavoroSquadra>;

export function capacityPlan(
  groups: Groups,
  hours: Record<string, string>,
  today: string,
  until: string,
) {
  const people = groups.map((group, index) => {
    const week = group.open.filter(
      (r) =>
        r.due_date &&
        r.due_date.slice(0, 10) >= today &&
        r.due_date.slice(0, 10) <= until,
    );
    const missing = week.filter((r) => r.estimated_hours == null).length;
    const need = week.reduce(
      (sum, r) =>
        sum + Math.max(0, (r.estimated_hours ?? 0) - (r.actual_hours ?? 0)),
      0,
    );
    const raw = hours[group.id]?.trim();
    const available =
      group.id !== "none" && raw && Number.isFinite(+raw) && +raw >= 0
        ? +raw
        : null;
    const balance = available === null ? null : available - need;
    return {
      group,
      alias: group.id === "none" ? "Non assegnate" : "P" + (index + 1),
      need,
      missing,
      available,
      balance,
    };
  });
  const free = people
    .filter(
      (p) =>
        p.balance !== null &&
        p.balance > 0 &&
        !p.missing &&
        !p.group.overdue.length,
    )
    .map((p) => ({ person: p, left: p.balance! }));
  const proposals = [];
  for (const source of people
    .filter((p) => p.balance !== null && p.balance < 0)
    .sort((a, b) => a.balance! - b.balance!)) {
    let excess = -source.balance!;
    for (const target of free.sort((a, b) => b.left - a.left)) {
      if (excess <= 0 || target.left <= 0) continue;
      const amount = Math.min(excess, target.left);
      proposals.push({ source, target: target.person, amount });
      target.left -= amount;
      excess -= amount;
    }
  }
  return { people, proposals };
}

export function planningDraft(
  plan: ReturnType<typeof capacityPlan>,
  recap: string,
) {
  const rows = plan.people
    .slice(0, 40)
    .map(({ alias, group, need, available, missing }) =>
      [
        alias,
        group.overdue.length,
        group.waiting.length,
        group.due.length,
        +need.toFixed(2),
        available ?? "?",
        missing,
      ].join(" | "),
    );
  return [
    "Suggerisci tre priorità operative, possibili riassegnazioni e scadenze da rivedere. Usa solo gli aggregati visibili. Non eseguire azioni.",
    "Le disponibilità sono simulate. Non dedurre competenze o disponibilità mancanti. Indica cosa verificare prima di spostare il lavoro.",
    recap,
    "Gruppo | scadute | in attesa | oggi | ore residue a 7 giorni | ore disponibili | stime mancanti",
    ...rows,
    plan.people.length > rows.length
      ? "Dettaglio limitato ai primi 40 gruppi."
      : "",
  ].join("\n");
}
