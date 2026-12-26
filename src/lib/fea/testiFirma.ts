type T = (frase: string, valori?: Record<string, string | number>) => string;

/** Da quanto aspetta una firma. */
export function daQuanto(t: T, giorni: number | null): string {
  if (giorni === null) return "";
  return giorni === 0 ? t("da oggi") : giorni === 1 ? t("da ieri") : t("da {n} giorni", { n: giorni });
}

/** Quanto manca alla scadenza del link; vuoto se è già passata. */
export function quantoMancaTradotto(t: T, giorni: number | null): string {
  if (giorni === null || giorni < 0) return "";
  return giorni === 0 ? t("scade oggi") : giorni === 1 ? t("scade domani") : t("scade tra {n} giorni", { n: giorni });
}
