interface Percorso {
  company_id: string;
  prova: boolean;
  stalled: boolean;
  total: number;
  remaining: number;
  primoPassoOre: number | null;
  mancanti: string[];
}

export function oreAlPrimoPasso(inizio: string | null, passi: { completed_at: string | null }[]) {
  const partenza = Date.parse(inizio ?? "");
  const tempi = passi.map(p => Date.parse(p.completed_at ?? "") - partenza).filter(ms => ms >= 0);
  return tempi.length ? Math.min(...tempi) / 3600000 : null;
}

// Fotografia delle prove attualmente assegnate. Non misura conversioni storiche.
export function misureProve(righe: Percorso[]) {
  const prove = righe.filter(r => r.prova);
  const tempi = prove.flatMap(r => r.primoPassoOre === null ? [] : [r.primoPassoOre]).sort((a,b) => a-b);
  const meta = Math.floor(tempi.length / 2);
  const mediana = tempi.length ? (tempi[meta] + tempi[Math.floor((tempi.length - 1) / 2)]) / 2 : null;
  const ostacoli = new Map<string, Set<string>>();
  for (const r of prove.filter(p => p.stalled)) {
    for (const titolo of r.mancanti) {
      const aziende = ostacoli.get(titolo) ?? new Set<string>();
      aziende.add(r.company_id);
      ostacoli.set(titolo, aziende);
    }
  }
  return {
    totale: prove.length,
    ferme: prove.filter(r => r.stalled).length,
    requisiti: prove.filter(r => r.total > 0 && r.remaining === 0).length,
    mediana, campione: tempi.length,
    ostacoli: [...ostacoli].map(([titolo, aziende]) => ({ titolo, numero: aziende.size }))
      .sort((a,b) => b.numero - a.numero || a.titolo.localeCompare(b.titolo, "it")).slice(0,3),
  };
}
