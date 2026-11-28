export interface QuotaOcrVano {
  cm: string;
  x: number;
  y: number;
}

export const MASSIMO_QUOTE_OCR = 128;

export function validaQuoteOcrVani(valore: unknown): QuotaOcrVano[] {
  if (!Array.isArray(valore)) return [];
  return valore.slice(0, MASSIMO_QUOTE_OCR).flatMap((q: unknown) => {
    if (!q || typeof q !== "object") return [];
    const { cm, x, y } = q as Partial<QuotaOcrVano>;
    if (typeof cm !== "string" || !/^[1-9]\d{1,2}\/[1-9]\d{1,2}$/.test(cm)
      || typeof x !== "number" || !Number.isInteger(x) || x < 0 || x > 1000
      || typeof y !== "number" || !Number.isInteger(y) || y < 0 || y > 1000) return [];
    return [{ cm, x, y }];
  });
}
