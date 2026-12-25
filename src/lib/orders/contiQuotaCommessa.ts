import {
  vociFattura,
  type QuotaSalvata,
} from "@/lib/fatturazione/ripartizioneFattura";
import { chiaveRiga } from "@/lib/fatturazione/contoPerRiga";

// Le quote senza riferimenti alle righe conservano il criterio proporzionale storico.
export function contiQuotaCommessa(
  quote: QuotaSalvata[],
  netto: number,
  documento: { righe?: unknown; conti_righe?: unknown },
  categoria: string | null,
) {
  if (
    !quote.length ||
    !quote.every((q) => q.righe?.length) ||
    !Array.isArray(documento.righe) ||
    !(netto > 0)
  )
    return null;
  const numeri = quote.flatMap((q) => q.righe ?? []);
  const unici = new Set(numeri);
  if (unici.size !== numeri.length) return null;
  const conti = (documento.conti_righe ?? {}) as Record<string, unknown>;
  const voci = vociFattura(documento.righe).filter((v) => unici.has(v.numero));
  if (
    voci.length !== unici.size ||
    new Set(voci.map((v) => v.numero)).size !== unici.size
  )
    return null;
  const chiavi = new Map(
    documento.righe.map((r, i) => [
      Number(r?.numero_linea) || i + 1,
      chiaveRiga(r, i),
    ]),
  );
  const perConto = new Map<string, number>();
  for (const voce of voci) {
    const conto =
      conti[chiavi.get(voce.numero) ?? String(voce.numero)] ?? categoria;
    if (typeof conto !== "string" || !conto.trim()) return null;
    perConto.set(
      conto,
      (perConto.get(conto) ?? 0) + Math.round(voce.imponibile * 100),
    );
  }
  if (
    [...perConto.values()].reduce((s, n) => s + n, 0) !==
    Math.round(netto * 100)
  )
    return null;
  return Array.from(perConto, ([categoria, cent]) => ({
    categoria,
    importo: cent / 100,
  }));
}
