// Quante volte si avvisa della stessa scadenza (01/01/2027). Funzioni pure, in un file a parte per poterle provare.
//
// Prima l'anti-doppione guardava solo gli ultimi 7 giorni: passata la settimana ripartiva lo stesso avviso, con lo
// stesso testo, e per il personale senza fine. Adesso al massimo tre, e ognuno dice una cosa nuova:
// 1. entra in scadenza; 2. manca una settimana; 3. è scaduta.
// Si riconosce dal testo già mandato, che porta la data (o i km): se il documento si rinnova la data cambia e si
// riparte da capo, anche quando la riga è la stessa.

export type AvvisoMandato = { user_id: string; entity_id: string; title: string; body: string | null; created_at: string };

/** Oltre questi giorni lo scaduto si guarda in elenco: non si avvisa più. */
export const GIORNI_SCADUTO_RECENTE = 30;
const ULTIMA_SETTIMANA = 7;

const giornoRoma = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(d);
const giorniFra = (da: string, a: string) =>
  Math.round((Date.parse(a + "T00:00:00Z") - Date.parse(da + "T00:00:00Z")) / 864e5);

/** I titoli di scaduto: «Visita medica scaduto — Mario», «Documento scaduto: …», «Scadenza passata: …», «Scaduto: …». */
const eDiScaduto = (titolo: string) => /^(Scadenza passata|Documento scaduto|Scaduto): | scaduto — /.test(titolo);

export function scadutoDaTroppo(dataScadenza: string | null, oggi: string): boolean {
  return dataScadenza != null && giorniFra(dataScadenza, oggi) > GIORNI_SCADUTO_RECENTE;
}

/**
 * Questa persona sa già a che punto è la scadenza?
 * `traguardi`: le scritte che identificano la scadenza nel testo («31/12/2026», «a 59.000 km»): devono esserci tutte.
 */
export function giaAvvisato(
  mandati: AvvisoMandato[],
  s: { scaduto: boolean; dataScadenza: string | null; traguardi: string[]; oggi: string },
): boolean {
  const suoi = mandati.filter((m) => s.traguardi.every((t) => (m.body ?? "").includes(t)));
  if (s.scaduto) return suoi.some((m) => eDiScaduto(m.title));
  const ultimaSettimana = s.dataScadenza != null && giorniFra(s.oggi, s.dataScadenza) <= ULTIMA_SETTIMANA;
  if (!ultimaSettimana) return suoi.length > 0;
  return suoi.some((m) => giorniFra(giornoRoma(new Date(m.created_at)), s.dataScadenza!) <= ULTIMA_SETTIMANA);
}

/** Gli avvisi già mandati, per «utente|cosa». */
export function perPersonaECosa(righe: AvvisoMandato[]): Map<string, AvvisoMandato[]> {
  const m = new Map<string, AvvisoMandato[]>();
  for (const r of righe) {
    const k = `${r.user_id}|${r.entity_id}`;
    const l = m.get(k);
    if (l) l.push(r); else m.set(k, [r]);
  }
  return m;
}
