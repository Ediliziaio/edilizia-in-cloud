/** Minuti lavorati di una giornata: si contano i tratti fra entrata e uscita, senza le pause. Un tratto aperto arriva a `adesso`. */
export function minutiTimbrati(timbrature: readonly { tipo: string; timestamp: string }[], adesso: number): number {
  let da: number | null = null, totale = 0;
  for (const { tipo, timestamp } of timbrature) {
    const ora = new Date(timestamp).getTime();
    if (tipo === "entrata" || tipo === "pausa_fine" || tipo === "fine_pausa") da ??= ora;
    else if (da !== null) { totale += ora - da; da = null; }
  }
  if (da !== null) totale += Math.max(0, adesso - da);
  return Math.max(0, Math.floor(totale / 60_000));
}
