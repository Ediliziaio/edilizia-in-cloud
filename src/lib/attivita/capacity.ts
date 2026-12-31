import type { DashboardTask } from "./dashboardTasks";
import type { lavoroSquadra } from "./squadra";
type Groups = ReturnType<typeof lavoroSquadra>;

/** Ore ancora da fare entro il giorno indicato. L'arretrato è lavoro da fare adesso, quindi conta. */
export function caricoEntro(rows: DashboardTask[], until: string) {
  const entro = rows.filter(
    (r) => r.due_date && r.due_date.slice(0, 10) <= until,
  );
  return {
    ore: entro.reduce(
      (sum, r) =>
        sum + Math.max(0, (r.estimated_hours ?? 0) - (r.actual_hours ?? 0)),
      0,
    ),
    senzaStima: entro.filter((r) => r.estimated_hours == null).length,
  };
}

export function capacityPlan(
  groups: Groups,
  hours: Record<string, string>,
  until: string,
) {
  const people = groups.map((group, index) => {
    const { ore: need, senzaStima: missing } = caricoEntro(group.open, until);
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
      senzaData: group.open.filter((r) => !r.due_date).length,
    };
  });
  const free = people
    .filter(
      (p) =>
        p.balance !== null &&
        p.balance > 0 &&
        !p.missing &&
        !p.senzaData &&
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

export type Risorsa = {
  id: string;
  nome: string;
  residue: number;
  cantieri: Set<string>;
  competenze: Set<string>;
};

/** Pianificazione indicativa. Ogni ora può finanziare una sola proposta. */
export function sostituti(
  incarichi: DashboardTask[],
  persone: Risorsa[],
  competenza: string,
) {
  const candidati = persone
    .filter((p) => !competenza || p.competenze.has(competenza))
    .map((p) => ({ ...p }));
  const risultati = [];
  const inOrdine = [...incarichi].sort(
    (a, b) =>
      (a.due_date ?? "").localeCompare(b.due_date ?? "") ||
      Number(b.priority === "urgente") - Number(a.priority === "urgente") ||
      a.id.localeCompare(b.id),
  );
  for (const row of inOrdine) {
    const ore = (row.estimated_hours ?? 0) - (row.actual_hours ?? 0);
    if (!(ore > 0)) continue;
    const presente = (p: Risorsa) =>
      !!row.order_id && p.cantieri.has(row.order_id);
    const candidato = candidati
      .filter((p) => p.id !== row.assigned_to && p.residue >= ore)
      .sort(
        (a, b) =>
          Number(presente(b)) - Number(presente(a)) ||
          b.residue - a.residue ||
          a.id.localeCompare(b.id),
      )[0];
    if (!candidato) continue;
    candidato.residue -= ore;
    risultati.push({
      row,
      ore,
      stessoCantiere: presente(candidato),
      candidato: { ...candidato },
    });
  }
  return risultati;
}
