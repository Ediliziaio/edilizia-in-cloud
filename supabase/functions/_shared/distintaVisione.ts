import type { EffettoLetto } from "./distintaTestoEffetti.ts";

// Una risposta parziale può quadrare per coincidenza. Non eliminare singole righe.
export function leggiVisione(content: string): EffettoLetto[] {
  const dati = JSON.parse(content);
  if (!Array.isArray(dati?.effetti)) throw new Error("Formato effetti");
  return dati.effetti.map((r: Record<string, unknown>, i: number) => {
    const importo = r?.importo;
    if (
      typeof importo !== "number" ||
      !Number.isSafeInteger(Math.round(importo * 100)) ||
      importo === 0 ||
      Math.abs(importo * 100 - Math.round(importo * 100)) > 1e-6
    ) {
      throw new Error("Importo non leggibile");
    }
    const campo = (v: unknown, max: number) => {
      if (v == null) return null;
      if (typeof v !== "string" || v.length > max) {
        throw new Error("Campo non leggibile");
      }
      return v.trim() || null;
    };
    return {
      numero: campo(r.numero, 100),
      fornitore: campo(r.fornitore, 200),
      importo,
      riga: i + 1,
    };
  });
}
