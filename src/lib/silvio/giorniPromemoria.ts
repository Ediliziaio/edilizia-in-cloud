/**
 * I giorni dei promemoria, nel fuso di chi usa l'app.
 *
 * Con `toISOString()` la mezzanotte italiana è ancora il giorno prima: dopo mezzanotte «Domani» voleva dire oggi, e a
 * qualunque ora un promemoria settimanale del mercoledì si rinnovava al martedì, poi al lunedì.
 */
const giorno = (d: Date) => d.toLocaleDateString("en-CA");

export const todayISO = () => giorno(new Date());

export const addDaysISO = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return giorno(d);
};

const stepDate = (d: Date, rec: string) => {
  if (rec === "daily") d.setDate(d.getDate() + 1);
  else if (rec === "weekly") d.setDate(d.getDate() + 7);
  else if (rec === "monthly") d.setMonth(d.getMonth() + 1);
  else if (rec === "yearly") d.setFullYear(d.getFullYear() + 1);
};

/** La prima ricorrenza dopo oggi. */
export const nextOccurrence = (iso: string, rec: string) => {
  const d = new Date(`${iso}T00:00:00`);
  const today = todayISO();
  let guard = 0;
  do {
    stepDate(d, rec);
    guard++;
  } while (giorno(d) <= today && guard < 120 && rec !== "none");
  return giorno(d);
};
