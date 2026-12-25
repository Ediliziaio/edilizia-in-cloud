import type { FieldSurveyListRow } from "@/hooks/useFieldSurveys";
export type FieldSurveyFilter = "all" | "todo" | "office" | "done";
export const fieldSurveyGroup = (
  status: string,
): Exclude<FieldSurveyFilter, "all"> =>
  status === "completed"
    ? "office"
    : ["draft", "in_progress"].includes(status)
      ? "todo"
      : "done";
const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("it-IT")
    .trim();
export function filterFieldSurveys(
  rows: FieldSurveyListRow[],
  filter: FieldSurveyFilter,
  query: string,
) {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  return rows.filter(
    (s) =>
      (filter === "all" || fieldSurveyGroup(s.status) === filter) &&
      terms.every((term) =>
        normalize(
          [s.code, s.address, s.city, s.template?.name]
            .filter(Boolean)
            .join(" "),
        ).includes(term),
      ),
  );
}
/** Oggi per primo, poi i prossimi, poi quelli con la data passata, infine quelli senza data; i consegnati in fondo. */
export function ordinaFieldSurveys(rows: FieldSurveyListRow[], adesso = new Date()) {
  const inizio = new Date(adesso.getFullYear(), adesso.getMonth(), adesso.getDate()).getTime();
  const quando = (s: FieldSurveyListRow) => (s.scheduled_at ? Date.parse(s.scheduled_at) : NaN);
  const posto = (s: FieldSurveyListRow) => {
    if (fieldSurveyGroup(s.status) !== "todo") return 3;
    const q = quando(s);
    return Number.isNaN(q) ? 2 : q >= inizio ? 0 : 1;
  };
  return [...rows].sort((a, b) => {
    const p = posto(a) - posto(b);
    if (p) return p;
    // Da fare e futuri: il più vicino prima. Passati e conclusi: il più recente prima.
    const d = (quando(a) || 0) - (quando(b) || 0);
    return posto(a) === 0 ? d : -d;
  });
}
