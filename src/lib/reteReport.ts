const calendario = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" });

export function giornoRoma(data: Date | string) {
  return calendario.format(new Date(data));
}

export function ripetizioni(visite: { device_hash: string | null; dedupe_key: string | null }[]) {
  const visti = new Set<string>();
  let totale = 0;
  for (const visita of visite) {
    const chiavi = [visita.device_hash && "d:" + visita.device_hash, visita.dedupe_key && "k:" + visita.dedupe_key];
    if (chiavi.some(k => k && visti.has(k))) totale++;
    for (const k of chiavi) if (k) visti.add(k);
  }
  return totale;
}

type Evento = { created_at: string | null; converted?: boolean | null; revenue?: number | null };

// Le finestre mobili includono due giornate parziali. Manteniamo entrambe.
export function serieRoma(da: Date, a: Date, visite: Evento[], conversioni?: Evento[]) {
  const serie = new Map<string, {date: string; click: number; conversioni: number; revenue: number}>();
  const fine = giornoRoma(a);
  for (let d = new Date(giornoRoma(da)); d.toISOString().slice(0,10) <= fine; d.setUTCDate(d.getUTCDate()+1)) {
    const key = d.toISOString().slice(0,10);
    serie.set(key, { date: key.slice(8) + "/" + key.slice(5,7), click: 0, conversioni: 0, revenue: 0 });
  }
  const punto = (e: Evento) => {
    if (!e.created_at) return;
    const d = new Date(e.created_at);
    if (d >= da && d <= a) return serie.get(giornoRoma(d));
  };
  for (const e of visite) {
    const r = punto(e);
    if (!r) continue;
    r.click++;
    if (!conversioni && e.converted) r.conversioni++;
  }
  for (const e of conversioni ?? []) {
    const r = punto(e);
    if (!r) continue;
    r.conversioni++;
    r.revenue += Number(e.revenue || 0);
  }
  return Array.from(serie.values());
}

export function costoRete(prezzo: number, sconto: number) {
  return Math.round(Math.round(prezzo * 100) * (100 - sconto) / 100) / 100;
}
