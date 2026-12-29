import { calcolaRiga } from "@/lib/fatturazione/calcoli";
import { arrotondaCentesimi } from "@/lib/numberUtils";
import type { RigaDocumento } from "@/types/fatturazione";

/**
 * Lo sconto sul totale del preventivo sta nell'importo della commessa, non nei suoi articoli: un documento fatto dagli
 * articoli usciva a prezzo pieno (29/12/2026). Quanto valgono gli articoli in più del contratto, senza IVA; 0 se non lo superano
 * o se l'importo della commessa manca (o chi guarda non lo può vedere).
 */
export function articoliOltreContratto(articoli: ReadonlyArray<Pick<RigaDocumento, "imponibile">>, contratto: number | null | undefined): number {
  if (!contratto || contratto <= 0) return 0;
  const oltre = arrotondaCentesimi(articoli.reduce((s, r) => s + r.imponibile, 0) - contratto);
  return oltre > 0.01 ? oltre : 0;
}

/**
 * Le righe «Sconto» che riportano gli articoli scelti all'importo della commessa: una per aliquota, in proporzione.
 * Con tutti gli articoli la somma torna al centesimo; con una parte, lo sconto è quello della parte.
 */
export function righeScontoContratto(scelti: readonly RigaDocumento[], tutti: readonly RigaDocumento[], contratto: number | null | undefined, descrizione: string): RigaDocumento[] {
  const oltre = articoliOltreContratto(tutti, contratto);
  const somma = tutti.reduce((s, r) => s + r.imponibile, 0);
  const base = scelti.reduce((s, r) => s + r.imponibile, 0);
  if (!oltre || somma <= 0 || base <= 0) return [];
  const daTogliere = arrotondaCentesimi(oltre * base / somma);
  const perAliquota = new Map<string, number>();
  for (const r of scelti) perAliquota.set(r.aliquota_iva, (perAliquota.get(r.aliquota_iva) ?? 0) + r.imponibile);
  let resto = daTogliere;
  const quote = [...perAliquota].filter(([, v]) => v > 0);
  return quote.flatMap(([aliquota, imponibile], i) => {
    const quota = i === quote.length - 1 ? arrotondaCentesimi(resto) : arrotondaCentesimi(daTogliere * imponibile / base);
    resto -= quota;
    return quota ? [calcolaRiga({
      id: `sconto-contratto-${aliquota}`, numero_linea: 0, descrizione, quantita: 1, unita_misura: "pz",
      prezzo_unitario: -quota, imponibile: 0, aliquota_iva: aliquota, imposta: 0, totale_riga: 0,
    })] : [];
  });
}
