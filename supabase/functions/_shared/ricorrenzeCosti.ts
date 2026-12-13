/** Giorni civili ISO. La scadenza del 31 torna al 31 dopo febbraio. */
export function* dateRicorrenti(
  base: string,
  frequenza: string,
  dal: string,
  al: string,
  includiBase = false,
) {
  const origine = Date.parse(base + "T00:00:00Z");
  const inizio = Date.parse(dal + "T00:00:00Z");
  if (
    !Number.isFinite(origine) ||
    !Number.isFinite(inizio) ||
    base === "9999-12-31" ||
    base > al ||
    dal > al ||
    new Date(origine).toISOString().slice(0, 10) !== base
  )
    return;
  const prima = includiBase ? 0 : 1;
  if (frequenza === "weekly") {
    const settimana = 604800000;
    for (
      let n = Math.max(prima, Math.ceil((inizio - origine) / settimana));
      ;
      n++
    ) {
      const data = origine + n * settimana;
      if (data > Date.UTC(9999, 11, 31)) return;
      const iso = new Date(data).toISOString().slice(0, 10);
      if (iso > al) return;
      yield iso;
    }
  }
  const passo =
    frequenza === "monthly"
      ? 1
      : frequenza === "quarterly"
        ? 3
        : frequenza === "yearly"
          ? 12
          : 0;
  if (!passo) return;
  const [anno, mese, giorno] = base.split("-").map(Number);
  const mesi =
    (Number(dal.slice(0, 4)) - anno) * 12 + Number(dal.slice(5, 7)) - mese;
  for (let n = Math.max(prima, Math.floor(mesi / passo)); ; n++) {
    const m = mese - 1 + n * passo;
    if (anno + Math.floor(m / 12) > 9999) return;
    const fine = new Date(Date.UTC(anno, m + 1, 0)).getUTCDate();
    const iso = new Date(Date.UTC(anno, m, Math.min(fine, giorno)))
      .toISOString()
      .slice(0, 10);
    if (iso > al) return;
    if (iso >= dal) yield iso;
  }
}
