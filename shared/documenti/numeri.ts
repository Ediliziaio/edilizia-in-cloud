/** Numeri trascritti da documenti italiani. Gli zeri restano zeri; l’assenza resta null. */
export function numeroDocumento(v: unknown, valuta = false): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  let s = v.trim().replace(/\s/g, "");
  if (valuta) s = s.replace(/€/g, "");
  if (!s || /[^\d.,+-]/u.test(s)) return null;
  s = s.replace(/^\+/, "");
  if (s.includes(",")) {
    if (!/^-?(?:\d+|\d{1,3}(?:\.\d{3})+),\d+$/.test(s)) return null;
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
