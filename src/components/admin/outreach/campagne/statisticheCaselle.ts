/**
 * Le caselle nelle Statistiche: con 90 caselle l'elenco non si legge più in
 * ordine di invii. Si ordina per ciò che serve guardare (chi rimbalza, chi fa
 * rispondere) e si riassume lo stato in una riga.
 */
import type { StatisticheCasella } from "./useCampagneOutreach";

export type OrdineCaselle = "inviati" | "risposte" | "rimbalzi";

/** Sotto i 20 invii una percentuale di rimbalzi non dice niente: 1 su 3 non è il 33%. */
export const INVII_MINIMI_PER_RISCHIO = 20;

export function tasso(n: number, inviati: number): number {
  return inviati > 0 ? n / inviati : 0;
}

export function casellaARischio(c: Pick<StatisticheCasella, "inviati" | "rimbalzi">): boolean {
  return c.inviati >= INVII_MINIMI_PER_RISCHIO && tasso(c.rimbalzi, c.inviati) > 0.03;
}

/**
 * Risposte e rimbalzi si ordinano per tasso, non per numero: 9 rimbalzi su 400
 * stanno meglio di 6 su 110. A parità, prima chi ha mandato di più.
 */
export function ordinaCaselle(caselle: StatisticheCasella[], ordine: OrdineCaselle): StatisticheCasella[] {
  const chiave = (c: StatisticheCasella) =>
    ordine === "inviati" ? c.inviati
      : ordine === "risposte" ? tasso(c.risposte, c.inviati)
      // Le caselle troppo giovani non salgono in cima per un rimbalzo solo.
      : c.inviati >= INVII_MINIMI_PER_RISCHIO ? tasso(c.rimbalzi, c.inviati) : -1;
  return [...caselle].sort((a, b) => chiave(b) - chiave(a) || b.inviati - a.inviati || a.email.localeCompare(b.email));
}

export const STATO_CASELLA: Record<string, string> = {
  warming: "in riscaldamento",
  active: "attiva",
  paused: "in pausa",
};

/** «88 in riscaldamento · 2 in pausa · 3 a rischio». */
export function riassuntoCaselle(caselle: StatisticheCasella[]): string {
  const perStato = new Map<string, number>();
  for (const c of caselle) perStato.set(c.stato, (perStato.get(c.stato) ?? 0) + 1);
  const parti = [...perStato.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([stato, n]) => `${n} ${STATO_CASELLA[stato] ?? stato}`);
  const rischio = caselle.filter(casellaARischio).length;
  if (rischio) parti.push(`${rischio} oltre il 3% di rimbalzi`);
  return parti.join(" · ");
}
