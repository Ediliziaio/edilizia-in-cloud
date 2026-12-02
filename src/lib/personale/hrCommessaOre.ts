export interface ConfrontoOreCommessa {
  companyId: string; orderId: string; start: string; end: string;
  workedHours: number | null; billableHours: number | null;
  laborCost: number | null; revenue: number | null; laborMargin: number | null;
  reports: number; pendingReports: number; missingSnapshots: number; invalidSnapshots: number;
  confirmedLines: number | null; draftLines: number | null; invoicedLines: number | null;
  nonHourlyLines: number | null; missingPrices: number | null;
}
const amounts = ["workedHours", "billableHours", "laborCost", "revenue", "laborMargin"] as const;
const counts = ["reports", "pendingReports", "missingSnapshots", "invalidSnapshots", "confirmedLines", "draftLines", "invoicedLines", "nonHourlyLines", "missingPrices"] as const;

/** Fail closed: nessuna risposta del tenant/periodo precedente può diventare il riepilogo corrente. */
export function leggiConfrontoOre(value: unknown, scope: Pick<ConfrontoOreCommessa, "companyId" | "orderId" | "start" | "end">): ConfrontoOreCommessa {
  if (!value || typeof value !== "object") throw new Error("Riepilogo delle ore non disponibile.");
  const obj = value as Record<string, unknown>;
  for (const key of ["companyId", "orderId", "start", "end"] as const) {
    if (obj[key] !== scope[key]) throw new Error("Il riepilogo non corrisponde alla commessa o al periodo selezionato.");
  }
  for (const key of [...amounts, ...counts]) {
    const n = obj[key];
    if (n === null && !["reports", "pendingReports", "missingSnapshots", "invalidSnapshots"].includes(key)) continue;
    if (typeof n !== "number" || !Number.isFinite(n) || Math.abs(n) > Number.MAX_SAFE_INTEGER ||
        (key !== "laborMargin" && n < 0) || (counts.includes(key as typeof counts[number]) && !Number.isSafeInteger(n))) {
      throw new Error("Riepilogo incompleto o non valido: riprova dopo la verifica dei dati.");
    }
  }
  return value as ConfrontoOreCommessa;
}

export function limitaConfrontoOre(data: ConfrontoOreCommessa, rights: { costs: boolean; amounts: boolean; margins: boolean }): ConfrontoOreCommessa {
  return { ...data, laborCost: rights.costs ? data.laborCost : null,
    revenue: rights.amounts ? data.revenue : null, billableHours: rights.amounts ? data.billableHours : null,
    laborMargin: rights.costs && rights.amounts && rights.margins ? data.laborMargin : null,
    confirmedLines: rights.amounts ? data.confirmedLines : null, draftLines: rights.amounts ? data.draftLines : null,
    invoicedLines: rights.amounts ? data.invoicedLines : null, nonHourlyLines: rights.amounts ? data.nonHourlyLines : null,
    missingPrices: rights.amounts ? data.missingPrices : null };
}
