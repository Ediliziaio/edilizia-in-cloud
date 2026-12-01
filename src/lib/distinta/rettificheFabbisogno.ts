import { arrotondaPerAcquisto, type RigaDistintaCalcolata } from "./generaDistinta";

export interface CorrezioneFabbisogno {
  chiave: string;
  /** Identità del calcolo sorgente: non è una firma di sicurezza. */
  impronta_origini: string;
  quantita_netta?: number;
  sfrido_percentuale?: number;
  fornitura?: "impresa" | "committente" | "altra_impresa" | "recupero";
  motivazione: string;
  fonte_tecnica?: string;
  utente: string;
  data: string;
}

export interface RettificaFabbisogno extends CorrezioneFabbisogno {
  versione: 1;
  stato: "applicata" | "sospesa";
  quantita_netta_precedente: number;
  sfrido_precedente: number | null;
}

const canonico = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(canonico).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b))
    .map(([k, x]) => `${JSON.stringify(k)}:${canonico(x)}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
};

/** Fonti ordinate per identità: cambiare ordine di lettura non invalida una correzione. */
export function improntaOriginiFabbisogno(r: RigaDistintaCalcolata): string {
  return canonico({ chiave: r.chiave, unita: r.unita_misura, netta: r.quantita_netta, lorda: r.quantita_calcolata, sfrido: r.sfrido,
    origini: r.origini.map(o => canonico(o)).sort() });
}

/** Rettifica il fabbisogno, mai le voci originali. Una revisione non eredita una rettifica vecchia. */
export function applicaCorrezioniFabbisogno(righe: RigaDistintaCalcolata[], correzioni: Record<string, CorrezioneFabbisogno>): RigaDistintaCalcolata[] {
  return righe.map(r => {
    const c = correzioni[r.chiave];
    if (!c) return r;
    if (c.chiave !== r.chiave || !c.motivazione.trim() || !c.utente.trim() || !Number.isFinite(Date.parse(c.data))) throw new Error("Rettifica incompleta: servono motivazione, autore e data.");
    if (c.quantita_netta !== undefined && (!Number.isFinite(c.quantita_netta) || c.quantita_netta < 0)) throw new Error("Quantità rettificata non valida.");
    if (c.sfrido_percentuale !== undefined && (!Number.isFinite(c.sfrido_percentuale) || c.sfrido_percentuale < 0)) throw new Error("Sfrido rettificato non valido.");
    if (c.fornitura && !["impresa", "committente", "altra_impresa", "recupero"].includes(c.fornitura)) throw new Error("Responsabile della fornitura non valido.");
    const sfridoDaDefinire = r.sfrido == null && c.sfrido_percentuale === undefined && c.quantita_netta !== undefined;
    const sospesa = c.impronta_origini !== improntaOriginiFabbisogno(r) || sfridoDaDefinire;
    // Sfridi diversi non si trasformano implicitamente in uno sfrido zero.
    const netta = sospesa ? r.quantita_netta : c.quantita_netta ?? r.quantita_netta;
    const sfrido = sospesa ? r.sfrido : c.sfrido_percentuale ?? r.sfrido;
    const esclude = !sospesa && !!c.fornitura && c.fornitura !== "impresa";
    const lorda = sospesa ? r.quantita_calcolata : esclude ? 0 : c.quantita_netta === undefined && c.sfrido_percentuale === undefined
      ? r.quantita_calcolata : netta * (1 + (sfrido ?? 0) / 100);
    if (!Number.isFinite(lorda)) throw new Error("Calcolo della rettifica fuori intervallo.");
    const rettifica: RettificaFabbisogno = { ...c, versione: 1, stato: sospesa ? "sospesa" : "applicata", quantita_netta_precedente: r.quantita_netta, sfrido_precedente: r.sfrido };
    const motivo = sfridoDaDefinire ? "Le fonti hanno sfridi diversi: rettifica sospesa, indica lo sfrido da applicare."
      : sospesa ? "Le fonti sono cambiate: rettifica sospesa, verifica e applicala di nuovo."
      : esclude ? "Fornitura del committente, di altra impresa o di recupero: esclusa dai nuovi acquisti."
        : !c.fonte_tecnica?.trim() ? "Quantità o sfrido rettificati: indica una fonte tecnica prima di acquistare." : null;
    const verifica = motivo ? { stato: "da_verificare" as const, motivi: [...new Set([...(r.verifica_acquisto?.motivi ?? []), motivo])],
      campi_mancanti: [...new Set([...(r.verifica_acquisto?.campi_mancanti ?? []), sospesa ? "revisione_rettifica" : esclude ? "perimetro_fornitura" : "fonte_tecnica"])] } : r.verifica_acquisto;
    return { ...r, quantita_netta: netta, quantita_calcolata: arrotondaPerAcquisto(lorda, r.unita_misura), sfrido,
      rettifica_fabbisogno: rettifica, ...(verifica ? { verifica_acquisto: verifica } : {}),
      note: [...r.note, `Rettifica ${sospesa ? "sospesa" : "manuale"}: ${c.motivazione}${c.fonte_tecnica ? ` · ${c.fonte_tecnica}` : ""}`] };
  });
}
