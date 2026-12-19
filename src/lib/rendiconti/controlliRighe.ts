import type { RigaRendiconto } from "./rendicontiGiornalieri";

const normalizza = (s?: string | null) => s?.trim().toLowerCase().replace(/\s+/g, " ") ?? "";

/** Solo un avviso. Due prestazioni uguali possono essere due interventi distinti. */
export function possibiliDuplicati(righe: readonly RigaRendiconto[]) {
  const viste = new Set<string>();
  const ripetute = new Set<string>();
  for (const r of righe) {
    if (!normalizza(r.descrizione) || !(r.quantita > 0)) continue;
    const k = JSON.stringify([r.categoria, normalizza(r.descrizione), normalizza(r.unita),
      r.quantita, r.prezzo_unitario, r.maggiorazione_pct, r.employee_id, r.mezzo_id,
      r.subappaltatore_id, r.fase_id, r.voce_computo_id, r.extra_contratto, r.listino_voce_id,
      r.appalto_tariffa_id, r.prelievo_stock_id, r.da_rapportino_id, normalizza(r.note), r.viaggio]);
    if (viste.has(k)) ripetute.add(r.chiave);
    viste.add(k);
  }
  return ripetute;
}

export function righeInPerdita<T extends {stato:string; margine:number|null}>(righe:readonly T[], autorizzato:boolean) {
  if (!autorizzato) return [];
  return righe.filter(r => ["bozza","confermata","in_sal","fatturata"].includes(r.stato)
    && r.margine != null && Number(r.margine) < 0);
}
