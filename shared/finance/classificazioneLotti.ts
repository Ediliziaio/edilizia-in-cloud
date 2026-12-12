const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function esclusioniValide(ids: unknown): ids is string[] {
  return Array.isArray(ids) && ids.length <= 100 && ids.every(x => typeof x === "string" && uuid.test(x));
}

type Riga = { fattura_id: string; error?: string; costo_da_verificare?: boolean };
export async function classificaLotti(
  leggi: (escluse: string[]) => Promise<Riga[]>,
  progresso: (n: number) => void,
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
