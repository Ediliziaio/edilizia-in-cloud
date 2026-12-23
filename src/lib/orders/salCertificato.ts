/**
 * Certificato di pagamento di un SAL: dal cumulativo dei lavori al netto da fatturare.
 * Tutti gli importi sono cumulativi, tranne il netto. Facoltativo: senza certificato
 * si fattura la differenza dei cumulativi (salNetto.ts).
 */
export interface SalCertificato {
  sal_id?: string;
  lavori_contrattuali: number;
  varianti: number;
  ritenuta_pct: number;
  ritenuta: number;
  recupero_anticipazione: number;
  altre_detrazioni: number;
  altre_detrazioni_nota?: string | null;
  acconti_precedenti: number;
  /**
   * Rinviato al certificato dopo (arrotondamento del netto, dal 10/11/2026). Non è una detrazione:
   * il certificato dopo lo restituisce, perché i suoi acconti sono quanto certificato davvero.
   */
  rinviato?: number;
  netto: number;
}

const arrotonda = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const numero = (n: unknown): number => {
  const v = Number(n);
  return Number.isFinite(v) ? v : 0;
};

/** Oltre questa ritenuta il database rifiuta il certificato (sal_certificati_ritenuta_pct_range). */
export const RITENUTA_MASSIMA = 20;

/** PostgREST rende un legame uno a uno come oggetto, ma un elenco vuoto non è un certificato. */
export function certificatoDelSal(valore: unknown): SalCertificato | null {
  const riga = Array.isArray(valore) ? valore[0] : valore;
  return riga && typeof riga === "object" ? (riga as SalCertificato) : null;
}

export const lordoCertificato = (c: Pick<SalCertificato, "lavori_contrattuali" | "varianti">): number =>
  arrotonda(numero(c.lavori_contrattuali) + numero(c.varianti));

/** Quanto resta del lordo dopo le trattenute: gli acconti del certificato dopo sono questo numero. */
export function restanoCertificato(c: Pick<SalCertificato, "lavori_contrattuali" | "varianti" | "ritenuta" | "recupero_anticipazione" | "altre_detrazioni">): number {
  return arrotonda(lordoCertificato(c) - numero(c.ritenuta) - numero(c.recupero_anticipazione) - numero(c.altre_detrazioni));
}

export function nettoCertificato(c: Pick<SalCertificato, "lavori_contrattuali" | "varianti" | "ritenuta" | "recupero_anticipazione" | "altre_detrazioni" | "acconti_precedenti" | "rinviato">): number {
  return arrotonda(restanoCertificato(c) - numero(c.acconti_precedenti) - numero(c.rinviato));
}

/** Quanto un certificato ha certificato davvero, a tutto oggi: gli acconti del certificato dopo. */
export function certificatoATuttoOggi(c: Pick<SalCertificato, "lavori_contrattuali" | "varianti" | "ritenuta" | "recupero_anticipazione" | "altre_detrazioni" | "rinviato">): number {
  return arrotonda(restanoCertificato(c) - numero(c.rinviato));
}

/**
 * Il recupero dell'anticipazione a tutto oggi (15/11/2026): l'acconto già fatturato o incassato si
 * riprende in proporzione ai lavori, così all'ultimo SAL è recuperato tutto e non si fattura due volte.
 * Esempio: acconto 20.000 su un contratto da 100.000, lavori a 30.000 → 6.000.
 * Senza contratto o senza acconto: 0.
 */
export function recuperoAnticipazione(anticipazione: number, cumulativo: number, contratto: number): number {
  const a = numero(anticipazione), c = numero(contratto), l = numero(cumulativo);
  if (!(a > 0) || !(c > 0) || !(l > 0)) return 0;
  return arrotonda(Math.min(a, (a * l) / c));
}

/** Gli eventi di una rata che vengono dopo i lavori: quelle rate non sono un'anticipazione. */
const EVENTI_NON_ANTICIPO = new Set(["sal_numero", "sal_percentuale", "fase_completata", "fine_lavori", "collaudo", "fattura_saldo"]);

/**
 * L'anticipazione della commessa, senza IVA: le rate d'acconto (non legate a un SAL né alla fine dei lavori)
 * già fatturate o incassate. Le rate sono IVA inclusa; il certificato lavora sull'imponibile.
 */
export function anticipazioneDalPiano(
  rate: ReadonlyArray<{ type?: string | null; trigger_evento?: string | null; amount: number; is_paid?: boolean | null; documento_fiscale_id?: string | null; invoice_id?: string | null }>,
  aliquotaIva: number,
): number {
  const iva = Number.isFinite(aliquotaIva) && aliquotaIva >= 0 ? aliquotaIva : 0;
  const lordo = rate
    .filter((r) => r.type === "deposit" && !EVENTI_NON_ANTICIPO.has(r.trigger_evento ?? ""))
    .filter((r) => !!r.is_paid || !!r.documento_fiscale_id || !!r.invoice_id)
    .reduce((t, r) => t + numero(r.amount), 0);
  return arrotonda(lordo / (1 + iva / 100));
}

/** La percentuale di `orders.ritenuta_garanzia` ({percentuale: "5" | 5, …}); null se non c'è o non si legge. */
export function percentualeRitenutaContratto(valore: unknown): number | null {
  if (!valore || typeof valore !== "object") return null;
  const grezza = (valore as { percentuale?: unknown }).percentuale;
  const n = typeof grezza === "number" ? grezza : Number(String(grezza ?? "").trim().replace(",", "."));
  return String(grezza ?? "").trim() !== "" && Number.isFinite(n) && n > 0 && n <= 100 ? n : null;
}

export interface OpzioniCertificato {
  /** Anticipazione fatturata o incassata, senza IVA (anticipazioneDalPiano). */
  anticipazione?: number;
  /** Valore del contratto senza IVA, varianti comprese: la base del recupero. */
  contratto?: number;
  /** Ritenuta concordata nel contratto (orders.ritenuta_garanzia), se il certificato prima non la dice. */
  ritenutaContratto?: number | null;
}

/**
 * Il certificato nuovo parte da quello prima: stessa ritenuta, acconti pari a ciò che era già maturato.
 * Senza un certificato prima, gli acconti sono il cumulativo dei SAL già emessi (giaMaturato):
 * con zero si riproporrebbe in fattura tutto il già fatturato.
 * Con SAL senza certificato fra quello prima e questo (06/11/2026): quei SAL hanno fatturato la differenza
 * dei cumulativi, quindi agli acconti si aggiunge quanto è maturato dopo il certificato (giaMaturato − il suo
 * lordo). Prima si ripartiva dal certificato e quei SAL si fatturavano due volte.
 * La ritenuta (15/11/2026): quella del certificato prima, altrimenti quella del contratto, altrimenti
 * nessuna. Prima era il 10% d'ufficio, anche dove il cliente non l'aveva mai chiesta.
 * Il recupero dell'anticipazione (15/11/2026): in proporzione ai lavori quando c'è un acconto, altrimenti
 * quello del certificato prima. Prima restava a zero e l'acconto si fatturava una seconda volta nei SAL.
 */
export function certificatoProposto(cumulativo: number, precedente: SalCertificato | null, giaMaturato = 0, opzioni: OpzioniCertificato = {}): SalCertificato {
  const lavori = arrotonda(numero(cumulativo) - numero(precedente?.varianti));
  const contrattuale = numero(opzioni.ritenutaContratto);
  const pct = precedente ? numero(precedente.ritenuta_pct) : contrattuale > 0 && contrattuale <= 100 ? contrattuale : 0;
  const recupero = numero(opzioni.anticipazione) > 0 && numero(opzioni.contratto) > 0
    ? Math.max(recuperoAnticipazione(numero(opzioni.anticipazione), numero(cumulativo), numero(opzioni.contratto)), numero(precedente?.recupero_anticipazione))
    : numero(precedente?.recupero_anticipazione);
  const bozza = {
    lavori_contrattuali: lavori,
    varianti: numero(precedente?.varianti),
    ritenuta_pct: pct,
    ritenuta: arrotonda(numero(cumulativo) * pct / 100),
    recupero_anticipazione: recupero,
    altre_detrazioni: numero(precedente?.altre_detrazioni),
    altre_detrazioni_nota: precedente?.altre_detrazioni_nota ?? null,
    // Il rinviato del certificato prima torna qui: gli acconti sono quanto certificato davvero.
    acconti_precedenti: precedente
      ? arrotonda(certificatoATuttoOggi(precedente) + Math.max(0, numero(giaMaturato) - lordoCertificato(precedente)))
      : numero(giaMaturato),
    rinviato: 0,
  };
  return { ...bozza, netto: nettoCertificato(bozza) };
}

/** Importo scritto da una persona: «1.234,56», «1234,56», «1.234» (migliaia) e «1234.56». */
export function leggiImportoItaliano(testo: string): number {
  const t = testo.trim();
  if (!t) return NaN;
  if (t.includes(",")) return /^\d{1,3}(\.\d{3})*,\d*$|^\d+,\d*$/.test(t) ? Number(t.replace(/\./g, "").replace(",", ".")) : NaN;
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) return Number(t.replace(/\./g, ""));
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}

/** Un motivo con la frase da tradurre e i suoi valori: chi mostra la pagina la passa al traduttore. */
export interface MotivoSal { chiave: string; valori: Record<string, string | number> }

/**
 * Perché un certificato non si cambia più (06/11/2026): la sua rata è già fatturata o incassata, oppure un
 * certificato dopo parte dai suoi numeri. Cambiarlo vorrebbe dire una fattura che non torna più col certificato.
 * Dal 22/12/2026 anche lo stato, come nel database (`sal_certificati_controlla`): un SAL firmato non si tocca,
 * uno approvato tiene il certificato che ha (il primo si può ancora aggiungere). Prima il pulsante c'era e il
 * salvataggio veniva rifiutato.
 */
export function motivoCertificatoBloccato(
  sal: { numero_sal: number; installment_id?: string | null; stato?: string; sal_certificati?: unknown },
  tutti: ReadonlyArray<{ numero_sal: number; stato: string; sal_certificati?: unknown }>,
  rate: ReadonlyArray<{ id?: string | null; documento_fiscale_id?: string | null; is_paid?: boolean | null }> = [],
): MotivoSal | null {
  if (sal.stato === "bozza") return null;
  if (sal.stato === "firmato") return { chiave: "Il SAL è firmato: il certificato resta com'è.", valori: {} };
  if (sal.stato === "approvato" && certificatoDelSal(sal.sal_certificati)) return { chiave: "Il SAL è approvato: il certificato resta com'è.", valori: {} };
  const rata = sal.installment_id ? rate.find((r) => r.id === sal.installment_id) : undefined;
  if (rata?.documento_fiscale_id) return { chiave: "La rata di questo SAL è già fatturata: il certificato resta com'è.", valori: {} };
  if (rata?.is_paid) return { chiave: "La rata di questo SAL è già incassata: il certificato resta com'è.", valori: {} };
  const dopo = tutti.find((s) => s.numero_sal > sal.numero_sal && s.stato !== "bozza" && certificatoDelSal(s.sal_certificati));
  if (dopo) return { chiave: "Il certificato del SAL n. {n} parte da questo: per cambiarlo, cambia prima quello.", valori: { n: dopo.numero_sal } };
  return null;
}

/** Lo stesso motivo, già scritto in italiano. */
export function certificatoBloccato(...p: Parameters<typeof motivoCertificatoBloccato>): string | null {
  const m = motivoCertificatoBloccato(...p);
  return m && Object.entries(m.valori).reduce((t, [k, v]) => t.replace(`{${k}}`, String(v)), m.chiave);
}

/** Il certificato da cui parte quello nuovo: l'ultimo di un SAL emesso prima di questo. */
export function certificatoPrecedente(
  sal: { numero_sal: number },
  tutti: ReadonlyArray<{ numero_sal: number; stato: string; sal_certificati?: unknown }>,
): SalCertificato | null {
  const prima = tutti
    .filter((s) => s.numero_sal < sal.numero_sal && s.stato !== "bozza" && certificatoDelSal(s.sal_certificati))
    .sort((x, y) => y.numero_sal - x.numero_sal)[0];
  return prima ? certificatoDelSal(prima.sal_certificati) : null;
}

/** I campi del certificato come si scrivono nel modulo: numeri in testo, virgola italiana. */
export interface BozzaCertificato {
  lavori_contrattuali: string;
  varianti: string;
  ritenuta_pct: string;
  ritenuta: string;
}

/**
 * La trattenuta segue la percentuale (29/11/2026). Prima i due campi erano indipendenti: si
 * scriveva «0,5%» e la ritenuta restava 0,00 €, così il certificato diceva una cosa e ne faceva
 * un'altra. La trattenuta è sempre cumulativa, sul lavoro fatto a tutto oggi (lavori + varianti);
 * scrivendo l'importo a mano, quello vale e la percentuale resta scritta com'è.
 */
export function conRitenutaRifatta<B extends BozzaCertificato>(bozza: B, campo: keyof B & string, valore: string): B {
  const nuova = { ...bozza, [campo]: valore } as B;
  if (campo !== "ritenuta_pct" && campo !== "lavori_contrattuali" && campo !== "varianti") return nuova;
  const pct = leggiImportoItaliano(nuova.ritenuta_pct);
  const lordo = leggiImportoItaliano(nuova.lavori_contrattuali) + leggiImportoItaliano(nuova.varianti);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100 || !Number.isFinite(lordo) || lordo < 0) return nuova;
  return { ...nuova, ritenuta: String(Math.round(lordo * pct) / 100).replace(".", ",") } as B;
}
