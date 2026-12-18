import { voceProgressivaInclusa } from "@/lib/preventivi/progressioneVoce";
import { arrotondaDecimale, calcolaVoce, numeroEditor, type BozzaComputo, type VoceEditor } from "./editorNativo";

/** Quanto dei lavori sta su ciascuna aliquota, prima dello sconto. */
export type QuotaIvaComputo = { aliquota: number; imponibile: number };

export type ImpostazioniIvaComputo = {
  ivaModalita?: "da-definire" | "applicata" | "non-applicabile";
  ivaAliquota?: string;
  ivaNota?: string;
  /** Le voci della bozza: se qualcuna ha un'aliquota sua, l'IVA si divide (18/12/2026). */
  voci?: VoceEditor[];
  capitoliEsclusiPdf?: string[];
  /** La stessa divisione già calcolata, per il PDF e i fogli che non hanno la bozza. */
  ivaQuote?: QuotaIvaComputo[];
};

const leggiAliquota = (raw: string | undefined) => {
  const testo = (raw ?? "").trim();
  return /^\d+(?:[.,]\d{1,4})?$/.test(testo) ? Number(testo.replace(",", ".")) : NaN;
};

/** L'aliquota di una voce: la sua, o quella del preventivo. */
export const aliquotaVoce = (voce: Pick<VoceEditor, "iva">, generale: number | null) => numeroEditor(voce.iva ?? "") ?? generale;

/** Le quote per aliquota, solo se sono almeno due: con un'aliquota sola il conto è quello di sempre. */
export function quoteIvaComputo(bozza: Pick<BozzaComputo, "voci"> & ImpostazioniIvaComputo): QuotaIvaComputo[] | undefined {
  if (bozza.ivaModalita !== "applicata" || !bozza.voci?.some(v => v.iva?.trim())) return undefined;
  const generale = leggiAliquota(bozza.ivaAliquota ?? "22");
  if (!Number.isFinite(generale)) return undefined;
  const esclusi = new Set(bozza.capitoliEsclusiPdf);
  const quote = new Map<number, number>();
  for (const v of bozza.voci) {
    if (v.opzionale || !voceProgressivaInclusa(v.progressione_dati) || esclusi.has(v.capitolo.trim() || "Opere edili")) continue;
    const importo = calcolaVoce(v).importo;
    if (!importo) continue;
    const aliquota = aliquotaVoce(v, generale)!;
    quote.set(aliquota, (quote.get(aliquota) ?? 0) + importo);
  }
  // Anche con una sola aliquota rimasta: può non essere quella generale.
  return quote.size ? [...quote].map(([aliquota, imponibile]) => ({ aliquota, imponibile: arrotondaDecimale(imponibile) })).sort((a, b) => a.aliquota - b.aliquota) : undefined;
}

export function calcolaIvaComputo(imponibile: number | null, opzioni: ImpostazioniIvaComputo) {
  const base = imponibile == null ? null : arrotondaDecimale(imponibile);
  const modalita = opzioni.ivaModalita ?? "da-definire";
  const generale = leggiAliquota(opzioni.ivaAliquota ?? "22");
  const errore = modalita === "applicata" && (!Number.isFinite(generale) || generale < 0 || generale > 100)
    ? "Inserisci un'aliquota IVA valida tra 0 e 100." : "";
  const applica = modalita === "applicata" && !errore && base != null;
  const quote = applica ? opzioni.ivaQuote ?? (opzioni.voci ? quoteIvaComputo({ ...opzioni, voci: opzioni.voci }) : undefined) : undefined;
  const somma = quote?.reduce((s, q) => s + q.imponibile, 0) ?? 0;
  // Lo sconto è generale: riduce ogni aliquota in proporzione, e l'ultima prende il resto dei centesimi.
  let resto = base ?? 0;
  const divise = quote?.length && somma ? quote : [{ aliquota: generale, imponibile: 1 }];
  const totaleQuote = quote?.length && somma ? somma : 1;
  const righeIva = applica ? divise.map((q, i) => {
    const parte = i === divise.length - 1 ? arrotondaDecimale(resto) : arrotondaDecimale(base! * q.imponibile / totaleQuote);
    resto -= parte;
    return { aliquota: q.aliquota, imponibile: parte, iva: arrotondaDecimale(parte * q.aliquota / 100) };
  }) : [];
  const iva = modalita === "non-applicabile" ? 0 : applica ? arrotondaDecimale(righeIva.reduce((s, r) => s + r.iva, 0)) : null;
  const aliquota = righeIva.length > 1 ? (base ? iva! / base * 100 : generale) : righeIva[0]?.aliquota ?? generale;
  return { imponibile: base, aliquota: Number.isFinite(aliquota) ? aliquota : null, iva, righeIva,
    totale: base != null && iva != null ? arrotondaDecimale(base + iva) : null, errore, modalita };
}

/** Le righe dell'IVA da stampare: una sola, o una per aliquota con l'importo su cui si applica. */
export function righeIvaDocumento(fiscale: ReturnType<typeof calcolaIvaComputo>, numero: (n: number) => string): [string, number][] {
  return fiscale.righeIva.length > 1
    ? fiscale.righeIva.map(r => [`IVA ${numero(r.aliquota)}% su ${r.imponibile.toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".")} €`, r.iva])
    : fiscale.iva == null ? [] : [[`IVA ${numero(fiscale.aliquota ?? 0)}%`, fiscale.iva]];
}
