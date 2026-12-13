import type { CommessaRiga } from "@/hooks/controlloGestione/useMarginalitaCommesse";

type Base = Pick<CommessaRiga, "preventivo" | "consuntivo" | "costo_atteso" | "dati_economici_completi">;

/** Le due ipotesi sono costi futuri disgiunti, al netto dei resi già registrati.
 * La proiezione lineare resta solo un termine di confronto. */
export function scenarioCantiere(base: Base, impegni: string, altri: string) {
  function leggi(testo: string) {
    return /^\d{1,12}([,.]\d{1,2})?$/.test(testo.trim())
      ? Math.round(Number(testo.replace(",", ".")) * 100) : NaN;
  }
  if (!base.dati_economici_completi) return null;
  const ricavo = Math.round(base.preventivo * 100);
  const maturato = Math.round(base.consuntivo * 100);
  const residuo = leggi(impegni) + leggi(altri);
  const finale = maturato + residuo;
  if (![ricavo, maturato, finale].every(Number.isSafeInteger) || ricavo <= 0 || maturato < 0) return null;
  const atteso = base.costo_atteso == null ? null : Math.round(base.costo_atteso * 100);
  return {
    aFinire: residuo / 100,
    finale: finale / 100,
    margine: (ricavo - finale) / 100,
    scostamentoCosto: atteso != null && Number.isSafeInteger(atteso) ? (finale - atteso) / 100 : null,
  };
}
