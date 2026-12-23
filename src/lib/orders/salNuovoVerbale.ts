/**
 * Il nuovo verbale SAL in un passaggio (10/11/2026, docs/piano-verbale-sal-sottofasi.md, lotto C).
 *
 * Chi fa il SAL n. 3 trova tutto già compilato: la rata da certificare, le sole voci che avanzano
 * rispetto al SAL n. 2, e in fondo il certificato di pagamento (ritenuta, acconti, netto) che prima
 * era un passaggio a parte. I conti del certificato sono quelli di salCertificato.ts.
 *
 * Modulo puro: niente React, niente Supabase.
 */
import type { Installment } from "@/lib/orderUtils";
import { certificatoProposto, lordoCertificato, nettoCertificato, type OpzioniCertificato, type SalCertificato } from "./salCertificato";
import { rateSalDaEmettere, type SalPerRata } from "./salRate";
import type { PercentualiPrecedenti, VoceSalDraft } from "./salDaFasi";
import { salNumber } from "./salDraft";

/** La rata proposta: la prima che il piano aspetta da un SAL e che nessun verbale certifica ancora. */
export function rataProposta(rate: ReadonlyArray<Installment>, salList: ReadonlyArray<SalPerRata>): string {
  return rateSalDaEmettere(rate, salList)[0]?.id ?? "";
}

/**
 * Il SAL finale certifica il saldo (15/11/2026): quando i lavori del verbale arrivano al valore del contratto
 * e nessuna rata «al SAL» resta da certificare, la rata di saldo non incassata, non fatturata e senza verbale.
 * Senza questo legame il saldo restava una rata a parte, e «Crea fattura» lo riproponeva dopo il SAL finale.
 */
export function rataSaldoPerSalFinale(
  rate: ReadonlyArray<Installment>,
  salList: ReadonlyArray<SalPerRata>,
  cumulativo: number,
  contratto: number | undefined,
): string {
  if (!(Number(contratto) > 0) || cumulativo < Number(contratto) - 0.01) return "";
  if (rateSalDaEmettere(rate, salList).length > 0) return "";
  const saldo = rate
    .filter((r) => r.type === "balance" && !!r.id && !r.is_paid && !r.documento_fiscale_id)
    .filter((r) => !salList.some((s) => s.installment_id === r.id))
    .sort((a, b) => b.position - a.position)[0];
  return saldo?.id ?? "";
}

const pct = (s: string) => Number(String(s ?? "").replace(",", "."));

/**
 * Le voci da mostrare per default: quelle che cambiano rispetto al SAL precedente (o nuove, o con una
 * sottofase che cambia). Senza un SAL precedente, tutte. Le altre si salvano lo stesso.
 */
export function vociCheCambiano(voci: ReadonlyArray<VoceSalDraft>, prec: PercentualiPrecedenti): boolean[] {
  if (prec.numero === null) return voci.map(() => true);
  return voci.map((v) => {
    const prima = v.fase_id ? prec.perFase.get(v.fase_id) : prec.perNome.get(v.descrizione.trim().toLowerCase());
    if (prima === undefined) return true;
    if (pct(v.percentuale_avanzamento) !== prima) return true;
    // Importo da scrivere (fase senza venduto) o cambiato da una variante: la voce si deve vedere.
    const importo = salNumber(String(v.importo_contrattuale ?? ""));
    if (importo === null) return true;
    const importoPrima = v.fase_id ? prec.importoPerFase?.get(v.fase_id) : undefined;
    if (importoPrima !== undefined && Math.round(importoPrima * 100) !== Math.round(importo * 100)) return true;
    return (v.sottofasi ?? []).some((d) => {
      const p = d.sottofase_id ? prec.perSottofase.get(d.sottofase_id) : undefined;
      return p === undefined || pct(d.percentuale_avanzamento) !== p;
    });
  });
}

const tondo = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Una riga tra i nuovi lavori e il netto: `label` è la frase in italiano, `chiave` e `valori` servono a tradurla. */
export interface DetrazionePeriodo { label: string; chiave: string; valori: Record<string, string | number>; amount: number }

/** Passa dal certificato cumulativo alle detrazioni del solo periodo, senza ricalcolare il netto. */
export function detrazioniDelPeriodo(nuoviLavori: number, corrente: SalCertificato, precedente: SalCertificato | null, haSalPrecedente: boolean) {
  const righe: DetrazionePeriodo[] = [];
  const riga = (label: string, amount: number) => righe.push({ label, chiave: label, valori: {}, amount });
  if (precedente || !haSalPrecedente) {
    const pctRitenuta = String(Number(corrente.ritenuta_pct) || 0).replace(".", ",");
    righe.push({ label: `Ritenuta ${pctRitenuta}% del periodo`, chiave: "Ritenuta {pct}% del periodo", valori: { pct: pctRitenuta },
      amount: tondo((precedente?.ritenuta ?? 0) - corrente.ritenuta) });
    riga("Recupero anticipo del periodo", tondo((precedente?.recupero_anticipazione ?? 0) - corrente.recupero_anticipazione));
    riga("Altre detrazioni del periodo", tondo((precedente?.altre_detrazioni ?? 0) - corrente.altre_detrazioni));
  }
  if (precedente?.rinviato) riga("Rinviato dal SAL precedente", precedente.rinviato);
  if (corrente.rinviato) riga("Rinviato al prossimo SAL", -corrente.rinviato);
  const differenza = tondo(corrente.netto - nuoviLavori - righe.reduce((somma, voce) => somma + voce.amount, 0));
  if (differenza) riga("Conguaglio rispetto ai SAL precedenti", differenza);
  return righe.filter(voce => voce.amount !== 0);
}

/** Le frasi di `detrazioniDelPeriodo`, scritte per esteso: così il controllo delle lingue le vede. */
export const FRASI_DETRAZIONI = [
  "Ritenuta {pct}% del periodo", "Recupero anticipo del periodo", "Altre detrazioni del periodo",
  "Rinviato dal SAL precedente", "Rinviato al prossimo SAL", "Conguaglio rispetto ai SAL precedenti",
] as const;

export type Arrotondamento = 0 | 10 | 100;

/** L'arrotondamento che usava il certificato prima: chi arrotonda a 100 € lo fa ogni volta. */
export function arrotondamentoAbituale(precedente: SalCertificato | null): Arrotondamento {
  if (!precedente || !(Number(precedente.rinviato) > 0)) return 0;
  const cent = Math.round(Number(precedente.netto) * 100);
  return cent % 10000 === 0 ? 100 : cent % 1000 === 0 ? 10 : 0;
}

/**
 * Il certificato salvato con la bozza, nei campi del modulo che la riapre (22/12/2026). Quello che coincide col
 * calcolo torna vuoto e continua a seguire i lavori: prima il recupero dell'acconto restava fermo al valore salvato,
 * e cambiando le percentuali il netto usciva sbagliato (anche negativo). Quello scritto a mano torna scritto, zero
 * compreso, e l'arrotondamento è quello scelto nella bozza, non quello del certificato prima.
 * Il confronto si fa sui lavori scritti nel certificato: se le voci sono cambiate dopo, il calcolo di allora è quello.
 */
export function campiDelCertificatoSalvato(
  salvato: SalCertificato,
  p: { precedente: SalCertificato | null; giaMaturato: number } & OpzioniCertificato,
): { altreDetrazioni: number | null; recupero: number | null; varianti: number | null; arrotonda: Arrotondamento } {
  const calcolato = certificatoProposto(lordoCertificato(salvato), p.precedente, p.giaMaturato, p);
  const aMano = (scritto: unknown, proposto: unknown) => {
    const n = Number(scritto) || 0;
    return Math.abs(n - (Number(proposto) || 0)) > 0.005 ? n : null;
  };
  const abituale = arrotondamentoAbituale(p.precedente);
  return {
    altreDetrazioni: aMano(salvato.altre_detrazioni, calcolato.altre_detrazioni),
    recupero: aMano(salvato.recupero_anticipazione, calcolato.recupero_anticipazione),
    varianti: aMano(salvato.varianti, calcolato.varianti),
    arrotonda: Number(salvato.rinviato) > 0 ? arrotondamentoAbituale(salvato)
      : abituale > 0 && Math.round(Number(salvato.netto) * 100) % (abituale * 100) === 0 ? abituale : 0,
  };
}

/**
 * Il certificato del verbale nuovo: la proposta di sempre (ritenuta del certificato prima, acconti =
 * quanto certificato davvero, rinviato del certificato prima compreso), con la ritenuta % e le altre
 * detrazioni che chi compila può cambiare, e il netto arrotondato per difetto a 10 o 100 €.
 * Quello che l'arrotondamento toglie va nel «rinviato» (sal_certificati.rinviato, 10/11/2026), non
 * nelle altre detrazioni: il certificato dopo lo restituisce.
 */
export function certificatoNelModulo(p: {
  cumulativo: number;
  precedente: SalCertificato | null;
  giaMaturato: number;
  ritenutaPct?: number | null;
  altreDetrazioni?: number | null;
  /** Recupero dell'anticipazione a tutto oggi scritto a mano; senza, quello proposto. */
  recupero?: number | null;
  /** Quanto dei lavori è variante, se nel certificato della bozza è stato diviso a mano. */
  varianti?: number | null;
  nota?: string | null;
  arrotonda?: Arrotondamento;
} & OpzioniCertificato): SalCertificato {
  const base = certificatoProposto(p.cumulativo, p.precedente, p.giaMaturato, {
    anticipazione: p.anticipazione, contratto: p.contratto, ritenutaContratto: p.ritenutaContratto,
  });
  const ritenutaPct = p.ritenutaPct != null && Number.isFinite(p.ritenutaPct) ? p.ritenutaPct : base.ritenuta_pct;
  const altre = p.altreDetrazioni != null && Number.isFinite(p.altreDetrazioni) ? p.altreDetrazioni : base.altre_detrazioni;
  const varianti = p.varianti != null && Number.isFinite(p.varianti) ? tondo(Math.min(p.varianti, p.cumulativo)) : base.varianti;
  const c: SalCertificato = {
    ...base,
    varianti,
    lavori_contrattuali: tondo(lordoCertificato(base) - varianti),
    ritenuta_pct: ritenutaPct,
    ritenuta: tondo((p.cumulativo * ritenutaPct) / 100),
    altre_detrazioni: tondo(altre),
    recupero_anticipazione: p.recupero != null && Number.isFinite(p.recupero) ? tondo(p.recupero) : base.recupero_anticipazione,
    altre_detrazioni_nota: p.nota?.trim() || base.altre_detrazioni_nota || null,
  };
  const netto = nettoCertificato(c);
  const passo = p.arrotonda ?? 0;
  const rinviato = passo > 0 && netto > 0 ? tondo(netto - Math.floor(netto / passo) * passo) : 0;
  const finale = { ...c, rinviato };
  return { ...finale, netto: nettoCertificato(finale) };
}
