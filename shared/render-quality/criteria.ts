export const criteria = {
  geometry: "Geometria e prospettiva",
  material: "Materiali",
  colour: "Colore",
  layout: "Posa e disposizione",
  preservation: "Parti da conservare",
  openings: "Porte e finestre",
  realism: "Luce e realismo",
} as const;
export type Checks = Partial<Record<keyof typeof criteria, "ok" | "review">>;
export const criteriaPrompt =
  "\nExtend the same JSON object with a checks object. For " +
  Object.keys(criteria).join(", ") +
  " use ok for visibly confirmed compliance, review for a visible violation of the requirements above, omit if not relevant or uncertain. Use the same tolerance and exceptions as above. For review also set pass false and include an issue using the existing issue schema.";
export function parseChecks(input: unknown): Checks {
  const checks: Checks = {};
  if (!input || typeof input !== "object") return checks;
  for (const key of Object.keys(criteria) as (keyof Checks)[]) {
    const v = (input as Record<string, unknown>)[key];
    if (v === "review" || v === "ok") checks[key] = v;
  }
  return checks;
}
