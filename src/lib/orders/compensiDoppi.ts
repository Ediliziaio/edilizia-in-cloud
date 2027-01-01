/**
 * Lo stesso compenso può stare in due archivi: la provvigione della commessa (`order_salespeople`) e i compensi
 * aggiunti a mano (`order_variable_compensations`). Sommarli tutti e due fa pagare due volte la stessa persona.
 *
 * È lo stesso compenso se coincidono commessa, persona, tipo e percentuale. Vale solo per le percentuali: due
 * importi fissi uguali, due premi o due rettifiche possono essere davvero due compensi.
 */
export interface CompensoConfrontabile {
  source: "legacy" | "generic" | "local";
  beneficiaryId: string;
  order: { id: string } | null;
  ruleType?: string | null;
  ruleValue?: number | string | null;
  statusInfo: { status: string };
}

export function chiaveCompenso(c: {
  orderId: string | null | undefined;
  beneficiaryId: string | null | undefined;
  ruleType?: string | null;
  ruleValue?: number | string | null;
}): string | null {
  if (!c.orderId || !c.beneficiaryId || !c.ruleType?.startsWith("percentage_")) return null;
  const valore = Number(c.ruleValue);
  return Number.isFinite(valore) && valore > 0 ? [c.orderId, c.beneficiaryId, c.ruleType, valore].join("|") : null;
}

/**
 * Toglie i doppioni: resta la provvigione della commessa, che segue contratto e varianti. Se però è pagata solo
 * l'altra riga resta quella, altrimenti un compenso già pagato tornerebbe «da pagare».
 */
export function senzaCompensiDoppi<T extends CompensoConfrontabile>(righe: readonly T[]): { righe: T[]; doppi: number } {
  const chiave = (r: T) => chiaveCompenso({ orderId: r.order?.id, beneficiaryId: r.beneficiaryId, ruleType: r.ruleType, ruleValue: r.ruleValue });
  const dellaCommessa = new Map<string, T>();
  for (const r of righe) {
    const k = r.source === "legacy" ? chiave(r) : null;
    if (k) dellaCommessa.set(k, r);
  }
  const fuori = new Set<T>();
  for (const r of righe) {
    const k = r.source === "legacy" ? null : chiave(r);
    const gemella = k ? dellaCommessa.get(k) : undefined;
    // Una gemella già uscita è stata sostituita da una riga pagata: questa è un compenso in più, e si vede.
    if (!gemella || fuori.has(gemella)) continue;
    const soloQuestaPagata = r.statusInfo.status === "paid" && gemella.statusInfo.status !== "paid";
    fuori.add(soloQuestaPagata ? gemella : r);
  }
  return { righe: righe.filter((r) => !fuori.has(r)), doppi: fuori.size };
}
