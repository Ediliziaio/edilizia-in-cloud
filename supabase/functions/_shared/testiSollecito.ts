/**
 * I testi del sollecito di pagamento che dipendono dalla sospensione automatica
 * (`platform_settings.dunning_auto_suspend_enabled`). A interruttore spento non
 * si parla di sospensione né di accesso a rischio: sarebbe una minaccia finta.
 */

/** Giorni di tolleranza dopo la scadenza, prima della sospensione. */
export const GRACE_DAYS = 7;

/** La frase nel riquadro colorato dell'email. */
export function fraseSollecito(daysExpired: number, sospensioneAttiva: boolean): string {
  if (daysExpired < 3) {
    return sospensioneAttiva
      ? "Il tuo abbonamento è scaduto. Rinnova ora per continuare senza interruzioni."
      : "Il tuo abbonamento è scaduto. Puoi saldarlo adesso dal link qui sotto.";
  }
  // Senza pavimento, a giorno 10 l'email diceva "sospeso tra -3 giorni".
  const mancano = Math.max(0, GRACE_DAYS - daysExpired);
  const quando = mancano === 0 ? "oggi" : mancano === 1 ? "domani" : `fra ${mancano} giorni`;
  const frase = sospensioneAttiva
    ? `Il tuo accesso verrà sospeso ${quando}.`
    : "Il pagamento dell'abbonamento non è ancora arrivato.";
  return daysExpired >= GRACE_DAYS ? `Ultimo avviso. ${frase}` : frase;
}

/** L'oggetto dell'email: dice cosa è successo, senza promettere date sbagliate. */
export function oggettoSollecito(
  tipo: string,
  dati: { importo?: string | null; daysExpired: number; sospensioneAttiva: boolean },
): string {
  switch (tipo) {
    case "dunning_day0":
      return `Pagamento${dati.importo ? ` di ${dati.importo}` : ""} non riuscito — rinnova l'abbonamento`;
    case "dunning_day3":
      return dati.sospensioneAttiva
        ? "Sollecito: abbonamento scaduto, il tuo accesso è a rischio"
        : "Sollecito: il pagamento dell'abbonamento non è ancora arrivato";
    case "dunning_day7":
      return `Ultimo avviso: abbonamento scaduto da ${dati.daysExpired} giorni`;
    default:
      return "Abbonamento — serve la tua attenzione";
  }
}
