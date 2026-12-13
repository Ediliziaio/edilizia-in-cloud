import type { InvoiceRow } from './forecastLedger.ts';
/** Adapter del DTO condiviso, senza una seconda formula economica. */
export function fatturaCanonicaForecast(row: InvoiceRow): InvoiceRow {
  const stati: Record<string,string> = { bozza:'draft',annullata:'cancelled',stornata:'credited',pagata:'paid',parzialmente_pagata:'issued',emessa:'issued',scaduta:'issued' };
  return { ...row, status: stati[row.status] ?? row.status };
}
