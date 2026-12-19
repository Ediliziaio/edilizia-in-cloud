// Millimetri di stampa. Lo spazio della testata resta fisso a ogni dimensione.
export function misureLogoFv(blocchi?: Record<string, unknown> | null) {
  function mm(value: unknown, min: number, max: number) {
    return typeof value === "number" && Number.isFinite(value)
      ? Math.min(max, Math.max(min, Math.round(value)))
      : max;
  }
  return {
    copertina: mm(blocchi?.logo_copertina_mm, 14, 30),
    testata: mm(blocchi?.logo_testata_mm, 6, 12),
  };
}
