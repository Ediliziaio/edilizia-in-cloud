/**
 * Il riparto di una fattura ricevuta sulle commesse, come lo propone lo studio e come lo
 * vede l'azienda prima di approvarlo. Modulo puro: le regole sono quelle del server
 * (`studio_proponi_riparto`, `fattura_collega_commesse`), qui servono a dirle prima di inviare.
 */

export interface QuotaRiparto { order_id: string; commessa?: string | null; importo: number }

const cent = (n: number) => Math.round(n * 100) / 100;

export interface ControlloRiparto { totale: number; residuo: number; errori: string[]; pronto: boolean }

/** Le quote vanno bene? Somma, doppioni, importi: gli stessi rifiuti del server, detti prima. */
export function controllaRiparto(imponibile: number, quote: ReadonlyArray<{ order_id: string; importo: number | null }>): ControlloRiparto {
  const errori: string[] = [];
  const piene = quote.filter((q) => q.order_id);
  const totale = cent(piene.reduce((s, q) => s + (Number.isFinite(q.importo) ? Number(q.importo) : 0), 0));
  const residuo = cent(imponibile - totale);
  if (!piene.length) errori.push("Scegli almeno una commessa.");
  if (piene.some((q) => !q.importo || q.importo <= 0)) errori.push("Ogni commessa ha bisogno di un importo.");
  if (new Set(piene.map((q) => q.order_id)).size !== piene.length) errori.push("Una commessa compare due volte.");
  if (imponibile <= 0) errori.push("La fattura non ha un importo da ripartire.");
  else if (totale > imponibile + 0.01) errori.push(`Le quote superano l’imponibile di ${(-residuo).toFixed(2).replace(".", ",")} €.`);
  return { totale, residuo, errori, pronto: errori.length === 0 };
}

export interface RigaConfronto { order_id: string; commessa: string; prima: number; dopo: number; differenza: number }

/** Commessa per commessa: quanto costo aveva prima, quanto dopo. Le commesse tolte restano, a zero. */
export function confrontaRiparto(prima: ReadonlyArray<QuotaRiparto>, dopo: ReadonlyArray<QuotaRiparto>): RigaConfronto[] {
  const righe = new Map<string, RigaConfronto>();
  const metti = (q: QuotaRiparto, lato: "prima" | "dopo") => {
    const r = righe.get(q.order_id) ?? { order_id: q.order_id, commessa: q.commessa || "Commessa", prima: 0, dopo: 0, differenza: 0 };
    r[lato] = cent(r[lato] + q.importo);
    if (q.commessa) r.commessa = q.commessa;
    righe.set(q.order_id, r);
  };
  prima.forEach((q) => metti(q, "prima"));
  dopo.forEach((q) => metti(q, "dopo"));
  return [...righe.values()].map((r) => ({ ...r, differenza: cent(r.dopo - r.prima) }))
    .sort((a, b) => a.commessa.localeCompare(b.commessa, "it"));
}

/** Lo stato di una richiesta di modifica detto per quello che è successo davvero. */
export function esitoRichiesta(r: { status: string; resource_type: string; payload: Record<string, unknown> }):
  "In attesa" | "Rifiutata" | "Scaduta" | "Approvata e applicata" | "Approvata, da eseguire" {
  if (r.status === "pending") return "In attesa";
  if (r.status === "rejected") return "Rifiutata";
  if (r.status === "expired") return "Scaduta";
  // La descrizione della commessa e il riparto si applicano nella stessa operazione dell'approvazione;
  // una richiesta libera approvata resta da eseguire a mano.
  if (r.resource_type === "commessa_descrizione" || (r.resource_type === "fattura_riparto" && r.payload.applicata)) return "Approvata e applicata";
  return "Approvata, da eseguire";
}
