/** Dati giornalieri del conto selezionato. Nessun budget o conversione stimata. */
export interface SpesaGoogle {
  cliente: string;
  valuta: string;
  da: string;
  a: string;
  campagne: { codice: string; nome: string }[];
  giorni: { codice: string; giorno: string; micros: number }[];
}

export function periodoGoogleValido(da: unknown, a: unknown) {
  const valida = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)
    && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
  return valida(da) && valida(a) && da <= a;
}

type Riga = {
  customer?: { currencyCode?: string };
  campaign?: { id?: string; name?: string };
  segments?: { date?: string };
  metrics?: { costMicros?: string };
};

export async function leggiSpesaGoogle(
  cliente: string, da: string, a: string, valutaConto: string | null,
  query: (gaql: string) => Promise<Array<{ results?: unknown[] }>>,
): Promise<SpesaGoogle> {
  if (!periodoGoogleValido(da, a)) throw new Error("Periodo non valido");
  // Google omette i giorni con tutte le metriche a zero. Il catalogo distingue
  // una campagna presente senza costi da un codice estraneo al conto.
  const [catalogo, spese] = await Promise.all([
    query("SELECT customer.currency_code, campaign.id, campaign.name FROM campaign WHERE campaign.status IN ('ENABLED','PAUSED','REMOVED')"),
    query(`SELECT campaign.id, segments.date, metrics.cost_micros FROM campaign
      WHERE segments.date BETWEEN '${da}' AND '${a}' AND campaign.status IN ('ENABLED','PAUSED','REMOVED')`),
  ]);
  const righe = (blocchi: Array<{ results?: unknown[] }>) => blocchi.flatMap(b => (b.results ?? []) as Riga[]);
  const campagne = new Map<string, string>();
  let valuta = valutaConto ?? "";
  for (const r of righe(catalogo)) {
    const codice = r.campaign?.id;
    if (!codice || !r.customer?.currencyCode) throw new Error("Catalogo Google incompleto");
    if (valuta && valuta !== r.customer.currencyCode) throw new Error("Valuta del conto cambiata");
    valuta = r.customer.currencyCode;
    campagne.set(codice, r.campaign?.name ?? codice);
  }
  const viste = new Set<string>();
  const giorni = righe(spese).map(r => {
    const codice = r.campaign?.id, giorno = r.segments?.date;
    const micros = Number(r.metrics?.costMicros);
    if (!codice || !campagne.has(codice) || !giorno || !periodoGoogleValido(giorno, giorno)
      || giorno < da || giorno > a || !Number.isSafeInteger(micros) || r.metrics?.costMicros == null) {
      throw new Error("Spesa giornaliera Google incompleta");
    }
    const chiave = codice + "/" + giorno;
    if (viste.has(chiave)) throw new Error("Spesa Google duplicata");
    viste.add(chiave);
    return { codice, giorno, micros };
  });
  return { cliente, valuta, da, a, campagne: Array.from(campagne, ([codice, nome]) => ({ codice, nome })), giorni };
}
