import type { CostoRiga } from "@/hooks/useCostiDirettiPerTipo";
import { quoteDelCosto } from "@/lib/fatturazione/ripartizioneFattura";

type Lettore = {
  rpc: (
    nome: string,
    args: { p_ordine: string; p_costi: string[] },
  ) => PromiseLike<{
    data: { costo_id: string; parti: unknown }[] | null;
    error: unknown;
  }>;
};

/** Lettura per le fatture miste, anche con una sola destinazione. Nessuna query per singola fattura. */
export async function costiPerDestinazione<T extends CostoRiga>(
  db: Lettore,
  costi: T[],
  orderId: string,
): Promise<T[]> {
  const mirati = costi.filter(
    (c) =>
      !c.purchase_order_id &&
      !c.order_external_team_id &&
      Array.isArray(c.ripartizione_categorie) &&
      c.ripartizione_categorie.length > 0,
  );
  if (!mirati.length) return costi;
  const ids = mirati.map((c) => c.id);
  const perCosto = new Map<string, unknown>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db.rpc("parti_costi_commessa", {
      p_ordine: orderId,
      p_costi: ids.slice(i, i + 100),
    });
    if (error) throw error;
    for (const r of data ?? []) perCosto.set(r.costo_id, r.parti);
  }
  const richiesti = new Set(ids);
  return costi.map((c) => {
    if (!richiesti.has(c.id)) return c;
    const parti = perCosto.get(c.id);
    // Documenti condivisi, storici incompleti o senza permesso: conservare il costo senza inventare la voce.
    if (!perCosto.has(c.id) && !quoteDelCosto(c).some(q => q.order_id === orderId && q.righe?.length))
      return c; // Riparto manuale senza fattura o documento storico, intero o per percentuale.
    if (!Array.isArray(parti) || !parti.length)
      return {
        ...c,
        category: null,
        conto_generale_id: null,
        ripartizione_categorie: [],
        suppliers: c.suppliers ? { ...c.suppliers, tipo: null } : null,
      };
    return { ...c, ripartizione_categorie: parti };
  });
}

/** Le allocazioni storiche hanno solo pct. Distribuire i resti per ordine stabile, anche negli storni. */
export function quotaAllocata(
  costo: Pick<CostoRiga, "amount" | "allocations">,
  orderId: string,
): number {
  const valore = Number(costo.amount) || 0;
  const quote = quoteDelCosto(costo).filter((q) => q.pct >= 0);
  if (!Number.isFinite(valore)) return 0;
  const segno = Math.sign(valore);
  const totale = Math.round(Math.abs(valore) * 100);
  if (
    quote.length &&
    quote.every((q) => q.importo != null && Number.isFinite(q.importo))
  ) {
    const cent = (q: (typeof quote)[number]) =>
      Math.round(Math.abs(q.importo!) * 100);
    if (quote.reduce((s, q) => s + cent(q), 0) <= totale)
      return (
        (segno *
          quote.reduce(
            (s, q) => (q.order_id === orderId ? s + cent(q) : s),
            0,
          )) /
        100
      );
  }
  const pesi = quote.map((q) => ({
    id: q.order_id,
    peso: Math.round(q.pct * 10000),
  }));
  const somma = pesi.reduce((s, q) => s + q.peso, 0);
  if (!somma || !totale) return 0;
  const base = 1000000n;
  const n = BigInt(totale);
  const parti = pesi
    .map((q) => {
      const v = n * BigInt(q.peso);
      return { id: q.id, cent: Number(v / base), resto: Number(v % base) };
    })
    .sort(
      (a, b) => b.resto - a.resto || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  const resti =
    Number((n * BigInt(somma) + base / 2n) / base) -
    parti.reduce((s, p) => s + p.cent, 0);
  return (
    (segno *
      parti.reduce(
        (s, p, i) => s + (p.id === orderId ? p.cent + Number(i < resti) : 0),
        0,
      )) /
    100
  );
}
