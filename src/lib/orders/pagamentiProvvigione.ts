/**
 * Quando matura una provvigione e quanto ne resta da pagare, dopo i pagamenti già fatti.
 * La quota maturata la dà il database (`provvigioni_maturate`): qui si fanno solo le sottrazioni.
 */
import { calculateStoredCommissionNet } from "@/lib/commissions";

export const QUANDO_SI_PAGA = {
  contratto: "Subito, dal contratto",
  incassi: "In proporzione agli incassi",
  saldo: "A saldo del cliente",
  fine_lavori: "A fine lavori",
} as const;
export type QuandoSiPaga = keyof typeof QUANDO_SI_PAGA;

export interface PagamentoProvvigione { id: string; importo: number; data: string }

interface RigaProvvigione {
  id?: string;
  commission_amount: number | null;
  deduction_amount: number | null;
  is_paid: boolean | null;
  paid_date?: string | null;
  pagamenti?: PagamentoProvvigione[] | null;
}

const cent = (n: number) => Math.round(n * 100) / 100;
const pagatoDi = (pagamenti: readonly PagamentoProvvigione[]) => cent(pagamenti.reduce((s, p) => s + Number(p.importo), 0));

/** `quota`: parte maturata, da 0 a 1; `undefined` = non letta, e allora non si dice maturata. */
export function situazioneProvvigione(riga: RigaProvvigione, quota: number | undefined, netto = calculateStoredCommissionNet(riga.commission_amount, riga.deduction_amount)) {
  const righe = riga.pagamenti ?? [];
  // Pagata prima che esistessero i pagamenti: vale tutta.
  const pagato = riga.is_paid && righe.length === 0 ? netto : pagatoDi(righe);
  const resta = riga.is_paid ? 0 : cent(Math.max(0, netto - pagato));
  const maturato = riga.is_paid ? netto : cent(netto * Math.min(1, Math.max(0, quota ?? 0)));
  return { netto, pagato, resta, maturato, pagabile: Math.min(resta, cent(Math.max(0, maturato - pagato))) };
}

/**
 * Per la cassa: ogni pagamento alla sua data e il resto ancora da pagare. Chi non ha pagamenti, o ne ha uno solo che salda
 * tutto, resta la riga di prima. L'id di un pagamento è «provvigione:pagamento».
 */
export function dividiPerPagamento<T extends RigaProvvigione>(provvigioni: readonly T[]): T[] {
  return provvigioni.flatMap((riga) => {
    const righe = riga.pagamenti ?? [];
    if (righe.length === 0 || (riga.is_paid && righe.length === 1)) return [riga];
    const { resta } = situazioneProvvigione(riga, 1);
    return [
      ...righe.map((p) => ({ ...riga, id: `${riga.id}:${p.id}`, commission_amount: Number(p.importo), deduction_amount: 0, is_paid: true, paid_date: p.data, pagamenti: [] as PagamentoProvvigione[] })),
      ...(resta > 0 ? [{ ...riga, commission_amount: resta, deduction_amount: 0, pagamenti: [] as PagamentoProvvigione[] }] : []),
    ];
  });
}

/** Chi la paga tutta la segna «pagata»; una parte, o una percentuale che cresce ancora con gli incassi, è un pagamento a sé. */
export const siSegnaPagata = (tipo: string, importo: number, resta: number) => tipo !== "percentage_collected" && importo >= resta;
