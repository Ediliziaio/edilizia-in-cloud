import { testoDelNumero } from "@/lib/parseDecimalIT";

export type RigaArrivo = { id: string; sku: string | null; description: string | null };
export type ArticoloArrivo = { id: string; name: string | null; internal_code: string | null; barcode: string | null };
export type VoceEstratta = { description?: string | null; quantity?: number | string | null; code?: string | null };
const normalizza = (value: string | null | undefined) => (value ?? "").trim().toLowerCase();

/** Riceve solo articoli già filtrati per il deposito scelto. */
export function abbinaArticoliArrivo<T extends ArticoloArrivo>(righe: RigaArrivo[], articoli: T[]): Record<string, T> {
  const codici = new Map<string, T[]>();
  const nomi = new Map<string, T[]>();
  for (const a of articoli) {
    for (const codice of [a.internal_code, a.barcode]) {
      const k = normalizza(codice);
      if (k && !(codici.get(k) ?? []).some((v) => v.id === a.id)) codici.set(k, [...(codici.get(k) ?? []), a]);
    }
    const nome = normalizza(a.name);
    if (nome) nomi.set(nome, [...(nomi.get(nome) ?? []), a]);
  }
  const out: Record<string, T> = {};
  for (const r of righe) {
    const sku = normalizza(r.sku), nome = normalizza(r.description);
    const candidati = (sku ? codici.get(sku) : nome ? nomi.get(nome) : undefined) ?? [];
    if (candidati.length === 1) out[r.id] = candidati[0];
  }
  return out;
}

/** L'OCR propone soltanto quantità attribuibili univocamente e non eccedenti. */
export function proponiQuantitaEstratte(righe: RigaArrivo[], residuo: Record<string, number>, voci: VoceEstratta[]) {
  const quantita: Record<string, string> = Object.fromEntries(righe.map(r => [r.id, "0"]));
  const usate = new Set<string>();
  const conflitti = new Set<string>();
  for (const voce of voci) {
    const q = Number(voce.quantity ?? 0), codice = normalizza(voce.code), desc = normalizza(voce.description);
    if (!Number.isFinite(q) || q <= 0) continue;
    const candidati = righe.filter(r => {
      const sku = normalizza(r.sku);
      if (codice) return !!sku && codice === sku;
      const nome = normalizza(r.description);
      return !!nome && !!desc && nome === desc;
    });
    if (candidati.length !== 1) continue;
    const id = candidati[0].id;
    if (usate.has(id) || q > (residuo[id] ?? 0)) { conflitti.add(id); quantita[id] = "0"; continue; }
    if (conflitti.has(id)) continue;
    usate.add(id);
    quantita[id] = testoDelNumero(q);
  }
  return { quantita, abbinate: [...usate].filter(id => !conflitti.has(id)).length };
}
