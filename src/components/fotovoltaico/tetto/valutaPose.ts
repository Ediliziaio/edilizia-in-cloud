import type { PropostaPosa } from "./propostePosa";
export type StimaPosa = {
  kwp: number;
  totale: number | null;
  produzione?: number | null;
  consumo?: number | null;
  costo?: number | null;
  ombraManuale?: boolean; ombra?: number | null;
};
export type ObiettivoPosa = "energia" | "risparmio" | "rendimento" | "moduli";
export function valutaPosa(stima: StimaPosa, quota: number) {
  const { produzione, consumo, costo, totale } = stima;
  const energia =
    produzione != null && Number.isFinite(produzione) && produzione > 0
      ? produzione
      : null;
  const risparmio =
    energia != null &&
    consumo != null &&
    consumo > 0 &&
    Number.isFinite(consumo) &&
    costo != null &&
    costo >= 0 &&
    Number.isFinite(costo) &&
    quota >= 0 &&
    quota <= 100
      ? Math.min(consumo, (energia * quota) / 100) * costo
      : null;
  const rendimento =
    risparmio != null && totale != null && totale > 0 && Number.isFinite(totale)
      ? risparmio / totale
      : null;
  return { energia, risparmio, rendimento };
}
export function classificaPose<
  T extends { proposta: PropostaPosa; stima: StimaPosa },
>(pose: T[], quota: number, obiettivo: ObiettivoPosa) {
  const righe = pose.map((p) => ({
    ...p,
    ...valutaPosa(p.stima, quota),
    moduli: p.proposta.moduliFalda,
  }));
  const criterio = righe.every((p) => p[obiettivo] != null)
    ? obiettivo
    : righe.every((p) => p.energia != null)
      ? "energia"
      : "moduli";
  return {
    criterio,
    righe: righe.sort(
      (a, b) =>
        b[criterio]! - a[criterio]! ||
        (b.energia ?? 0) - (a.energia ?? 0) ||
        b.moduli - a.moduli,
    ),
  };
}
