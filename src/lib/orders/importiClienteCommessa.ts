import { calculateGrossFromNet } from "@/lib/vatUtils";

export interface BaseIvaCommessa {
  pattuito: number;
  aliquota: number;
  lordoMisto?: number;
  salIvato?: number | null;
}

export function importiClienteCommessa(base: BaseIvaCommessa, ricavo: number, sal?: number | null) {
  const { pattuito, aliquota, lordoMisto } = base;
  const cent = (n: number) => Math.round(n * 100);
  const mista = lordoMisto != null;
  const coerente = mista && pattuito > 0 && cent(ricavo) === cent(pattuito) &&
    Number.isFinite(lordoMisto) && lordoMisto >= pattuito;
  const riga = (netto: number | null | undefined, progressivo: boolean) => {
    if (netto == null || !Number.isFinite(netto) || netto <= 0) return null;
    const daQuote = progressivo && base.salIvato != null && Number.isFinite(base.salIvato) && base.salIvato >= netto;
    const lordo = daQuote ? base.salIvato! : mista
      ? !coerente ? null : progressivo ? cent(netto * lordoMisto / pattuito) / 100 : lordoMisto
      : Number.isFinite(aliquota) && aliquota >= 0 ? calculateGrossFromNet(netto, aliquota).grossAmount : null;
    return { netto, iva: lordo == null ? null : (cent(lordo) - cent(netto)) / 100, lordo, media: !daQuote && mista && progressivo };
  };
  return { contratto: riga(ricavo, false), sal: riga(sal, true) };
}

export type ImportiCliente = ReturnType<typeof importiClienteCommessa>;
