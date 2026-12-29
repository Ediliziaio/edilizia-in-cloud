import type { FasePerSal, PercentualiPrecedenti } from "./salDaFasi";

/** Sotto metà prezzo non è uno sconto ma un importo sbagliato: si lascia com'è, e il modulo avvisa. */
const RIDUZIONE_MASSIMA = 0.5;
const cent = (n: number | null | undefined) => Math.round((Number(n) || 0) * 100);

/** Divide un totale in proporzione ai pesi, in centesimi: quello che si perde negli arrotondamenti va al più grande. */
export function dividiCentesimi(pesi: ReadonlyArray<number>, totale: number): number[] {
  const base = pesi.reduce((a, b) => a + b, 0);
  if (base <= 0) return pesi.map(() => 0);
  const quote = pesi.map((p) => Math.floor((p * totale) / base));
  quote[pesi.indexOf(Math.max(...pesi))] += totale - quote.reduce((a, b) => a + b, 0);
  return quote;
}

/** Le voci di una fase ridotta, ridotte allo stesso modo: insieme valgono la parte ridotta della loro somma. */
export function vociInProporzione<T extends { importo: number | null }>(voci: ReadonlyArray<T>, pieno: number, ridotto: number): T[] {
  if (!(pieno > 0) || cent(pieno) === cent(ridotto)) return [...voci];
  const pesi = voci.map((v) => Math.max(0, cent(v.importo)));
  const quote = dividiCentesimi(pesi, Math.round((pesi.reduce((a, b) => a + b, 0) * cent(ridotto)) / cent(pieno)));
  return voci.map((v, i) => (pesi[i] > 0 ? { ...v, importo: quote[i] / 100 } : v));
}

/**
 * Lo sconto del preventivo sta nell'importo della commessa, non nelle sue fasi: il verbale le proponeva a prezzo pieno
 * e poi non si salvava (29/12/2026). Se le fasi superano il contratto, l'importo proposto si riduce in proporzione:
 * - una fase già in un SAL emesso tiene l'importo di quel verbale: il certificato non cambia da solo;
 * - i lavori extra (`importo_extra`) restano al loro prezzo: lo sconto non li riguarda, e il contratto li comprende già;
 * - le altre si dividono il resto, al centesimo.
 * La stessa regola vale per la fattura dalle lavorazioni (30/12/2026), così SAL e fattura dicono lo stesso importo.
 * `ridottoDa` è quanto valevano prima, o null se non è cambiato niente. Il venduto della fase non si scrive mai qui.
 */
export function fasiEntroContratto<T extends FasePerSal>(
  fasi: ReadonlyArray<T>, contratto: number | null | undefined, precedenti?: Pick<PercentualiPrecedenti, "importoPerFase">,
): { fasi: T[]; ridottoDa: number | null } {
  const invariate = { fasi: [...fasi], ridottoDa: null as number | null };
  const tetto = cent(contratto);
  // Le fasi senza nome non diventano voci del verbale: non contano nemmeno qui.
  const conta = fasi.map((f) => !!f.name?.trim() && cent(f.importo_venduto) > 0);
  const pieni = fasi.map((f, i) => (conta[i] ? cent(f.importo_venduto) : 0));
  const totale = pieni.reduce((a, b) => a + b, 0);
  if (tetto <= 0 || totale <= tetto + 1 || tetto < totale * RIDUZIONE_MASSIMA) return invariate;

  const certificati = fasi.map((f, i) => (conta[i] && f.id ? precedenti?.importoPerFase?.get(f.id) : undefined));
  const fissi = fasi.map((f, i) => certificati[i] !== undefined ? cent(certificati[i]) : Math.min(pieni[i], Math.max(0, cent(f.importo_extra))));
  const scontabili = pieni.map((p, i) => (certificati[i] !== undefined ? 0 : p - fissi[i]));
  const base = scontabili.reduce((a, b) => a + b, 0);
  const resto = tetto - fissi.reduce((a, b) => a + b, 0);
  // I verbali già emessi superano il contratto (per esempio è sceso dopo): decide chi compila.
  if (resto < 0 || (base > 0 && resto < base * RIDUZIONE_MASSIMA)) return invariate;

  const quote = dividiCentesimi(scontabili, Math.min(base, resto));
  return {
    fasi: fasi.map((f, i) => (conta[i] ? { ...f, importo_venduto: (fissi[i] + quote[i]) / 100 } : f)),
    ridottoDa: totale / 100,
  };
}
