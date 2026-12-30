const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function esclusioniValide(ids: unknown): ids is string[] {
  return Array.isArray(ids) && ids.length <= 100 && ids.every(x => typeof x === "string" && uuid.test(x));
}

type Riga = { fattura_id: string; error?: string; costo_da_verificare?: boolean };
export async function classificaLotti(
  leggi: (escluse: string[]) => Promise<Riga[]>,
  progresso: (n: number) => void,
  attese?: number,
) {
  const fallite = new Set<string>();
  const viste = new Set<string>();
  let fatte = 0, daVerificare = 0;
  for (let giro = 0; giro < 40; giro++) {
    const lotto = await leggi([...fallite]);
    if (!Array.isArray(lotto) || lotto.length > 25) throw Error("Risposta di classificazione incompleta.");
    if (!lotto.length) return { fatte, fallite: fallite.size, daVerificare, interrotto: false };
    const prima = fatte;
    for (const r of lotto) {
      if (!r || !esclusioniValide([r.fattura_id]) || viste.has(r.fattura_id))
        throw Error("Risposta duplicata o non valida. Ricarica le fatture prima di riprovare.");
      viste.add(r.fattura_id);
      if (r.error) fallite.add(r.fattura_id);
      else {
        fatte++;
        if (r.costo_da_verificare) daVerificare++;
      }
    }
    progresso(fatte);
    if (viste.size === attese) return { fatte, fallite: fallite.size, daVerificare, interrotto: false };
    if (fatte === prima || fallite.size >= 100) break;
  }
  return { fatte, fallite: fallite.size, daVerificare, interrotto: true };
}

// Le condizioni sono applicate allo stesso UPDATE, anche se la risposta arriva in ritardo.
export function stessaVersione<T extends { eq(c: string, v: unknown): T; is(c: string, v: null): T }>(
  query: T, f: Record<string, unknown>,
): T {
  for (const campo of ["updated_at","categoria_ai","conto_costo_origine","company_cost_id","order_id_suggerito","ai_classificata_at"]) {
    if (f[campo] === undefined) throw Error("Versione fattura incompleta.");
    query = f[campo] === null ? query.is(campo, null) : query.eq(campo, f[campo]);
  }
  return query;
}

// Al massimo 40 lotti da 25 per ogni conferma.
export const limiteConferma = 40 * 25;

type Fattura = { id: string; categoria_ai: string | null };
export function fattureDaClassificare(elenco: readonly Fattura[]) {
  return [...new Set(elenco.filter(f => f.categoria_ai === null).map(f => f.id))];
}

export function lottoValido(ids: unknown): ids is string[] {
  return esclusioniValide(ids) && ids.length > 0 && ids.length <= 25 && new Set(ids).size === ids.length;
}

export function lottoInvariato(ids: string[], fatture: Fattura[]) {
  const presenti = new Set(fattureDaClassificare(fatture));
  return presenti.size === ids.length && ids.every(id => presenti.has(id));
}

// Congela il perimetro alla conferma. Nessuna richiesta aggiuntiva per cercare altri documenti.
export function classificaConfermate(
  companyId: string, ids: readonly string[],
  invia: (body: { company_id: string; fatture_confermate: string[] }) => Promise<Riga[]>,
  progresso: (n: number) => void,
) {
  let posizione = 0;
  return classificaLotti(async () => {
    const lotto = ids.slice(posizione, posizione + 25);
    if (!lotto.length) return [];
    if (!lottoValido(lotto)) throw Error("Elenco fatture non valido.");
    const esiti = await invia({ company_id: companyId, fatture_confermate: lotto });
    if (esiti.length !== lotto.length || esiti.some(r => !lotto.includes(r?.fattura_id)))
      throw Error("Risposta di classificazione incompleta.");
    posizione += lotto.length;
    return esiti;
  }, progresso, ids.length);
}
