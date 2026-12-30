type RichiestaAI = { status: string; cost_usd: number | string | null };

export function riepilogoAI(righe: RichiestaAI[]) {
  let anomalie = 0, costo = 0, mancanti = 0;
  for (const riga of righe) {
    if (riga.status !== "success") anomalie++;
    const valore = Number(riga.cost_usd);
    if (riga.cost_usd == null || !Number.isFinite(valore)) mancanti++;
    else costo += valore;
  }
  return { richieste: righe.length, anomalie, costo, mancanti };
}
