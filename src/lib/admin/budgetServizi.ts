import { z } from "zod";

const n = z.number().int().min(0).max(1_000_000_000);
const voce = z
  .object({
    azienda: z.string().trim().min(1).max(80),
    servizio: z.enum([
      "AI",
      "SMS",
      "Email",
      "OCR",
      "Storage",
      "Render",
      "Banda",
      "Funzioni",
    ]),
    unita: n,
    incluse: n,
    microEuro: n.nullable(),
    fissiCent: n,
    budgetCent: n.nullable(),
  })
  .strict();
export const budgetServizi = z
  .array(voce)
  .min(1)
  .max(2000)
  .refine(
    (rows) =>
      new Set(rows.map((r) => JSON.stringify([r.azienda, r.servizio]))).size ===
      rows.length,
  );
export type VoceBudget = z.infer<typeof voce>;

// Valori in centesimi. Nessuna sospensione automatica di servizi.
export function sogliaSpesa(costo: number, limite: number | null) {
  if (limite === null || costo <= 0) return null;
  if (costo >= limite) return 100;
  if (costo >= Math.ceil(limite * 0.8)) return 80;
  return costo >= limite / 2 ? 50 : null;
}
export function proiezioniCosto(voce: VoceBudget) {
  return [1, 3, 10].map((fattore) => {
    const extra = Math.max(0, voce.unita * fattore - voce.incluse);
    // Moltiplicazione in microeuro interi prima dell'arrotondamento commerciale.
    const variabile =
      extra === 0
        ? 0
        : voce.microEuro === null
          ? null
          : Number((BigInt(extra) * BigInt(voce.microEuro) + 5000n) / 10000n);
    const costoCent = variabile === null ? null : voce.fissiCent + variabile;
    return {
      fattore,
      costoCent,
      livello:
        costoCent === null ? null : sogliaSpesa(costoCent, voce.budgetCent),
    };
  });
}
