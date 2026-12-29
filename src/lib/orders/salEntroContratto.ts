import type { FasePerSal, PercentualiPrecedenti } from "./salDaFasi";

/** Sotto metà prezzo non è uno sconto ma un importo sbagliato: si lascia com'è, e il modulo avvisa. */
const RIDUZIONE_MASSIMA = 0.5;
const cent = (n: number | null | undefined) => Math.round((Number(n) || 0) * 100);

/**
 * Lo sconto del preventivo sta nell'importo della commessa, non nelle sue fasi: il verbale le proponeva a prezzo pieno
 * e poi non si salvava (29/12/2026). Se le fasi superano il contratto, l'importo proposto si riduce in proporzione:
 * - una fase già in un SAL emesso tiene l'importo di quel verbale: il certificato non cambia da solo;
 * - i lavori extra (`importo_extra`) restano al loro prezzo: lo sconto non li riguarda, e il contratto li comprende già;
 * - le altre si dividono il resto, al centesimo.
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

  const daDividere = Math.min(base, resto);
  const quote = scontabili.map((s) => (base > 0 ? Math.floor((s * daDividere) / base) : 0));
  // I centesimi persi negli arrotondamenti vanno alla fase più grande.
  const grande = scontabili.indexOf(Math.max(...scontabili));
  if (base > 0) quote[grande] += daDividere - quote.reduce((a, b) => a + b, 0);
  return {
    fasi: fasi.map((f, i) => (conta[i] ? { ...f, importo_venduto: (fissi[i] + quote[i]) / 100 } : f)),
    ridottoDa: totale / 100,
  };
}
