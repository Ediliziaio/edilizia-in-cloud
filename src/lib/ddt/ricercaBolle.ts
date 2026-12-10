import type { DDTRicezioneWithJoins, DDTRiga } from '@/hooks/useDDTRicezione';
import { readAllOrderRows } from '@/lib/orders/listScope';

export type RigaRicercaBolla = Pick<DDTRiga, 'ddt_ricezione_id' | 'descrizione' | 'codice_articolo' | 'testo_grezzo' | 'note' | 'quantita' | 'unita_misura'>;
export const COLONNE_RICERCA_RIGHE_DDT = 'ddt_ricezione_id,descrizione,codice_articolo,testo_grezzo,note,quantita,unita_misura';

/** Child embeddings can be truncated independently: explicitly page text for the visible parents. */
export async function leggiRigheRicercaBolle(
  companyId: string, ids: readonly string[],
  read: (companyId: string, ids: string[], from: number, to: number) => PromiseLike<{ data: RigaRicercaBolla[] | null; error: unknown }>,
  signal?: AbortSignal,
): Promise<Map<string, RigaRicercaBolla[]>> {
  const assertActive = () => { if (signal?.aborted) throw signal.reason ?? new DOMException("Lettura annullata", "AbortError"); };
  assertActive();
  const out = new Map<string, RigaRicercaBolla[]>();
  const parents = [...new Set(ids)];
  for (let i = 0; i < parents.length; i += 100) {
    assertActive();
    const group = parents.slice(i, i + 100);
    const rows = await readAllOrderRows<RigaRicercaBolla>(async (from, to) => {
      assertActive();
      const page = await read(companyId, group, from, to);
      assertActive();
      return page;
    });
    const allowed = new Set(group);
    for (const row of rows) {
      if (!allowed.has(row.ddt_ricezione_id)) continue;
      const lines = out.get(row.ddt_ricezione_id) ?? [];
      lines.push(row); out.set(row.ddt_ricezione_id, lines);
    }
  }
  assertActive();
  return out;
}

/** One header or original product row per unit. Never merge unrelated products or full JSON. */
export function campiRicercaBolla(d: DDTRicezioneWithJoins): readonly unknown[] {
  return [
    [d.numero_ddt, d.purchase_orders?.oda_number,
      d.suppliers?.name ?? d.purchase_orders?.suppliers?.name,
      d.orders?.order_code ?? d.purchase_orders?.orders?.order_code,
      d.note, d.non_conformita, d.corriere, d.autista_nome, d.targa_mezzo,
      d.ricevuto_da_nome, d.ddt_file_name, d.ddt_file_name?.replace(/\.[^.]+$/, ""), d.warehouses?.name],
    ...(d.attachments ?? []).map(a => [a.name, a.name.replace(/\.[^.]+$/, "")]),
    ...(d.righe_quantita ?? []).map(r => [r.descrizione, r.codice_articolo, r.testo_grezzo, r.note, r.unita_misura]),
  ];
}
