/**
 * «Chi fa cosa» (10/11/2026, lotto 4 di docs/piano-subappalto-computo-listino.md): i conti della vista.
 *
 * Una voce della commessa si affida a una o più ditte per attività e quote di quantità (subappalto_affidamenti).
 * Le quantità di attività differenti non si sommano; il ricavo della voce resta unico.
 * Qui, senza rete: quanto resta di ogni voce, il venduto e il costo di ciò che è affidato, il margine
 * e cosa resta senza ditta. Il venduto si divide in proporzione alla quantità.
 * Il margine tiene conto di cosa comprende il prezzo della ditta: con «solo posa» i materiali della
 * voce li compra l'impresa, quindi si tolgono anche quelli (rischio R9 del piano).
 */

export interface VoceChiFaCosa {
  id: string;
  phase_id: string;
  descrizione: string;
  unita: string | null;
  quantita: number;
  /** Venduto della voce, senza IVA. */
  importo: number | null;
  /** Costo dei materiali per unità, senza IVA. */
  costo_materiali: number;
}

export interface AffidamentoChiFaCosa {
  id: string;
  voce_id: string;
  /** Attività eseguita sulla voce; vuoto per gli affidamenti precedenti. */
  attivita?: string;
  subappaltatore_id: string;
  quantita: number;
  prezzo_unitario: number | null;
  origine_prezzo: "listino_ditta" | "costo_aziendale" | "manuale";
  comprende: "posa" | "fornitura_e_posa";
  stato: "bozza" | "a_contratto";
  /** Il contratto che la contiene (lotto 5): una quota a contratto si cambia dal contratto. */
  contratto_id?: string | null;
  /** Il nome della ditta, quando chi legge può vederla. */
  ditta?: { ragione_sociale: string } | null;
}

/** La chiave della cache degli affidamenti di una commessa. */
export const chiaveAffidamenti = (orderId: string) => ["subappalto-affidamenti", orderId] as const;

export const chiaveAttivita = (nome?: string | null) => (nome ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase("it");
export const quoteAttivita = <T extends { attivita?: string | null }>(quote: readonly T[], attivita = ""): T[] =>
  quote.filter(a => chiaveAttivita(a.attivita) === chiaveAttivita(attivita));
export const descrizioneAttivita = (descrizione: string, attivita?: string | null) =>
  attivita?.trim() && !descrizione.endsWith(` · ${attivita.trim()}`) ? `${descrizione} · ${attivita.trim()}` : descrizione;

/** Le quantità di attività differenti riguardano la stessa voce, non si sommano. */
export function quantitaCoperta(quote: readonly Pick<AffidamentoChiFaCosa, "attivita" | "quantita">[]): number {
  const gruppi = new Map<string, number>();
  for (const a of quote) { const k = chiaveAttivita(a.attivita); gruppi.set(k, (gruppi.get(k) ?? 0) + num(a.quantita)); }
  return Math.max(0, ...gruppi.values());
}

const cent = (n: number) => Math.round(n * 100) / 100;
const num = (n: unknown) => (Number.isFinite(Number(n)) ? Number(n) : 0);

export interface StatoVoce {
  affidata: number;
  residua: number;
  /** Tutta la quantità ha una ditta. */
  piena: boolean;
  /** Affidato più della voce: la voce è scesa dopo (variante del computo). Da rivedere (R12). */
  oltre: number;
  quote: AffidamentoChiFaCosa[];
  /** Venduto della parte affidata e della parte senza ditta. */
  vendutoAffidato: number;
  vendutoResiduo: number;
  /** Costo delle ditte sulla voce (quote × prezzo); le quote senza prezzo valgono 0 e si contano. */
  costoDitte: number;
  senzaPrezzo: number;
  /** Materiali a carico dell'impresa sulle quote «solo posa». */
  materialiNostri: number;
  /** Venduto affidato − costo ditte − materiali nostri. null se non c'è niente di affidato. */
  margine: number | null;
  attivitaDistinte: boolean;
}

export function statoVoce(v: VoceChiFaCosa, affidamenti: ReadonlyArray<AffidamentoChiFaCosa>): StatoVoce {
  const quote = affidamenti.filter((a) => a.voce_id === v.id);
  const totale = Math.max(0, num(v.quantita));
  const affidata = quantitaCoperta(quote);
  const residua = Math.max(0, Math.round((totale - affidata) * 1000) / 1000);
  const venduto = num(v.importo);
  const unitVenduto = totale > 0 ? venduto / totale : 0;
  const vendutoAffidato = cent(unitVenduto * Math.min(affidata, totale));
  const costoDitte = cent(quote.reduce((t, a) => t + num(a.quantita) * num(a.prezzo_unitario), 0));
  const attivitaDistinte = quote.some(a => !!chiaveAttivita(a.attivita));
  const materialiNostri = attivitaDistinte ? 0 : cent(quote.filter((a) => a.comprende === "posa").reduce((t, a) => t + num(a.quantita) * num(v.costo_materiali), 0));
  return {
    affidata, residua, piena: totale > 0 && residua <= 0.0005, quote,
    oltre: Math.max(0, Math.round((affidata - totale) * 1000) / 1000),
    vendutoAffidato, vendutoResiduo: cent(venduto - vendutoAffidato),
    costoDitte, senzaPrezzo: quote.filter((a) => a.prezzo_unitario == null).length, materialiNostri,
    attivitaDistinte,
    margine: quote.length && !attivitaDistinte ? cent(vendutoAffidato - costoDitte - materialiNostri) : null,
  };
}

export interface RiepilogoChiFaCosa {
  venduto: number;
  vendutoAffidato: number;
  vendutoSenzaDitta: number;
  costoDitte: number;
  materialiNostri: number;
  /** Margine sulla parte affidata. */
  margine: number | null;
  attivitaDistinte: boolean;
  marginePct: number | null;
  voci: number;
  vociSenzaDitta: number;
  quoteSenzaPrezzo: number;
  ditte: number;
}

export function riepilogoChiFaCosa(voci: ReadonlyArray<VoceChiFaCosa>, affidamenti: ReadonlyArray<AffidamentoChiFaCosa>): RiepilogoChiFaCosa {
  let venduto = 0, vendutoAffidato = 0, vendutoSenzaDitta = 0, costoDitte = 0, materialiNostri = 0, vociSenzaDitta = 0, quoteSenzaPrezzo = 0;
  for (const v of voci) {
    const s = statoVoce(v, affidamenti);
    venduto += num(v.importo);
    vendutoAffidato += s.vendutoAffidato;
    vendutoSenzaDitta += s.vendutoResiduo;
    costoDitte += s.costoDitte;
    materialiNostri += s.materialiNostri;
    quoteSenzaPrezzo += s.senzaPrezzo;
    if (!s.piena) vociSenzaDitta += 1;
  }
  const attivitaDistinte = affidamenti.some(a => !!chiaveAttivita(a.attivita));
  const margine = attivitaDistinte ? null : cent(vendutoAffidato - costoDitte - materialiNostri);
  return {
    attivitaDistinte,
    venduto: cent(venduto), vendutoAffidato: cent(vendutoAffidato), vendutoSenzaDitta: cent(vendutoSenzaDitta),
    costoDitte: cent(costoDitte), materialiNostri: cent(materialiNostri), margine,
    marginePct: margine != null && vendutoAffidato > 0 ? Math.round((margine / vendutoAffidato) * 1000) / 10 : null,
    voci: voci.length, vociSenzaDitta, quoteSenzaPrezzo,
    ditte: new Set(affidamenti.map((a) => a.subappaltatore_id)).size,
  };
}

/** Per ditta: quante voci, venduto e costo affidati, per il riepilogo in testa. */
export function perDitta(voci: ReadonlyArray<VoceChiFaCosa>, affidamenti: ReadonlyArray<AffidamentoChiFaCosa>) {
  const perId = new Map(voci.map((v) => [v.id, v]));
  const contate = new Map<string, Set<string>>();
  const vociConAttivita = new Set(affidamenti.filter(a => !!chiaveAttivita(a.attivita)).map(a => a.voce_id));
  const out = new Map<string, { voci: number; venduto: number; costo: number; aContratto: number }>();
  for (const a of affidamenti) {
    const v = perId.get(a.voce_id);
    if (!v) continue;
    const r = out.get(a.subappaltatore_id) ?? { voci: 0, venduto: 0, costo: 0, aContratto: 0 };
    const tot = Math.max(0, num(v.quantita));
    const ids = contate.get(a.subappaltatore_id) ?? new Set<string>();
    ids.add(a.voce_id); contate.set(a.subappaltatore_id, ids); r.voci = ids.size;
    r.venduto = cent(r.venduto + (!vociConAttivita.has(v.id) && tot > 0 ? (num(v.importo) / tot) * num(a.quantita) : 0));
    r.costo = cent(r.costo + num(a.quantita) * num(a.prezzo_unitario));
    if (a.stato === "a_contratto") r.aContratto += 1;
    out.set(a.subappaltatore_id, r);
  }
  return out;
}

/** Margine previsionale. Una voce venduta si distribuisce una sola volta tra
 * affidamenti a contratto. Nessuna associazione per nome o per importo. */
export function margineAffidato(
  id: string, contratto: number, voci: readonly VoceChiFaCosa[],
  affidamenti: readonly AffidamentoChiFaCosa[],
) {
  const confermati = affidamenti.filter(a => a.stato === "a_contratto");
  const propri = confermati.filter(a => a.contratto_id === id);
  if (!propri.length) return { motivo: "Manca il collegamento tra contratto e voci vendute." };
  if (!Number.isFinite(contratto) || new Set(confermati.map(a=>a.id)).size !== confermati.length)
    return { motivo: "Verifica importo e affidamenti duplicati." };
  let ricavo = 0, materiali = 0;
  const perId = new Map(voci.map(v=>[v.id,v]));
  for (const voceId of new Set(propri.map(a=>a.voce_id))) {
    const v = perId.get(voceId);
    if (!v || v.importo == null || !Number.isFinite(v.importo) || !(v.quantita > 0))
      return { motivo: "Venduto o quantità non disponibili per una voce affidata." };
    const quote = confermati.filter(a=>a.voce_id === voceId).sort((a,b)=>a.id.localeCompare(b.id));
    if (quote.some(a=> !a.contratto_id || !Number.isFinite(a.quantita) || a.quantita <= 0))
      return { motivo: "Quantità o contratto mancanti." };
    const stato = statoVoce(v,quote);
    if (stato.attivitaDistinte || stato.oltre > 0)
      return { motivo: "Verifica la ripartizione tra attività o quantità eccedenti." };
    if (quote.some(a=>a.contratto_id === id && a.comprende === "posa") && !(v.costo_materiali > 0))
      return { motivo: "Verifica il costo dei materiali a carico dell’impresa." };
    // Differenze tra cumulati in centesimi per conservare i resti.
    let q = 0, posa = 0;
    const valore = (x: number) => Math.round(v.importo! * x / v.quantita * 100);
    for (const a of quote) {
      const m = a.comprende === "posa" ? a.quantita : 0;
      if (a.contratto_id === id) {
        ricavo += valore(q+a.quantita) - valore(q);
        materiali += Math.round((posa+m)*v.costo_materiali*100) - Math.round(posa*v.costo_materiali*100);
      }
      q += a.quantita;
      posa += m;
    }
  }
  const margine = ricavo - Math.round(contratto*100) - materiali;
  return { ricavo: ricavo/100, materiali: materiali/100, margine: margine/100,
    percentuale: ricavo > 0 ? Math.round(margine/ricavo*10000)/100 : null };
}
