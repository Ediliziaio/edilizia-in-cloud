/** Lo stato della fattura in una riga di chip sotto la testata (11/12/2026): solo presentazione, i dati sono quelli già letti dal riepilogo. */
export type ChipStato = { chiave: string; testo: string; tono: "ok" | "avviso" | "critico" | "neutro" };

const TONI: Record<ChipStato["tono"], string> = {
  ok: "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200",
  avviso: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200",
  critico: "border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200",
  neutro: "border-border bg-muted/40 text-muted-foreground",
};

export function StatoFatturaChip({ chip, etichetta }: { chip: ChipStato[]; etichetta: string }) {
  if (!chip.length) return null;
  return (
    <ul aria-label={etichetta} className="ricevuta-chip m-0 flex list-none flex-wrap gap-1.5 p-0">
      {chip.map((c) => (
        <li key={c.chiave} data-tono={c.tono} className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${TONI[c.tono]}`}>{c.testo}</li>
      ))}
    </ul>
  );
}
