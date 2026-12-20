/** Coordinate della cascata su un asse comune. Importi già calcolati dal conto. */
export type ValoriRisultato = {
  ricavi: number | null;
  costi: number | null;
  margineDiretto: number | null;
  struttura: number | null;
  margineDopo: number | null;
};

export function graficoRisultato(v: ValoriRisultato, limite = false) {
  const righe: { key: keyof ValoriRisultato; nome: string; colore: string; inizio: number; valore: number }[] = [];
  function aggiungi(key: keyof ValoriRisultato, nome: string, colore: string, inizio = 0, costo = false) {
    const n = v[key];
    if (n == null || !Number.isFinite(n)) return;
    const valore = costo ? -n : n;
    righe.push({ key, nome, colore: !costo && valore < 0 ? "#c33846" : colore, inizio, valore });
  }
  aggiungi("ricavi", "Ricavi", "#2864cc");
  aggiungi("costi", limite ? "Costi già certi" : "Costi diretti", "#ed8936", v.ricavi ?? 0, true);
  aggiungi("margineDiretto", limite ? "Margine massimo" : "Margine diretto", "#0c9480");
  if (!limite && v.struttura != null) {
    aggiungi("struttura", "Quota struttura", "#9175cc", v.margineDiretto ?? 0, true);
    aggiungi("margineDopo", "Dopo la struttura", "#087865");
  }
  const punti = righe.flatMap((r) => [r.inizio, r.inizio + r.valore]);
  const min = Math.min(0, ...punti);
  const scala = Math.max(0, ...punti) - min || 1;
  return righe.map((r) => ({
    ...r,
    zero: (-min / scala) * 100,
    sinistra: ((Math.min(r.inizio, r.inizio + r.valore) - min) / scala) * 100,
    larghezza: (Math.abs(r.valore) / scala) * 100,
  }));
}
