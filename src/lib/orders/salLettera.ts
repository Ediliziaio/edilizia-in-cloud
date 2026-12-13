// src/lib/orders/salLettera.ts
// Il SAL di una commessa qualsiasi (sal_records + certificato) letto come lo vuole la lettera di
// trasmissione: lavori del periodo, trattenute del periodo e netto del certificato.
// Il certificato ha importi cumulativi (tranne il netto): le trattenute del periodo sono la
// differenza con il certificato del SAL prima. Senza certificato il netto è la quota nuova.
import { certificatoATuttoOggi, certificatoDelSal, certificatoPrecedente, lordoCertificato } from "./salCertificato";
import { maturatoPrecedente, type SalPerNetto } from "./salNetto";
import type { SalLettera } from "./generali/letteraTrasmissione";

const arrotonda = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export interface VerbalePerLettera extends SalPerNetto {
  data_emissione: string | null;
  sal_certificati?: unknown;
}

export function salLetteraDaVerbale(sal: VerbalePerLettera, tutti: ReadonlyArray<VerbalePerLettera>): SalLettera {
  const precedente = maturatoPrecedente(sal, tutti);
  const cert = certificatoDelSal(sal.sal_certificati);
  const base: Pick<SalLettera, "numero" | "data" | "dal" | "al" | "precedente" | "bozza"> = {
    numero: sal.numero_sal,
    data: sal.data_emissione,
    dal: null,
    al: sal.data_emissione,
    precedente,
    bozza: sal.stato === "bozza",
  };
  if (!cert) {
    const lordo = arrotonda(num(sal.importo_totale) - precedente);
    return { ...base, lordo, ritenutaPct: 0, ritenuta: 0, recuperoPct: 0, recupero: 0, netto: lordo };
  }
  // Le trattenute già tolte prima: quelle del certificato prima, se gli acconti di questo sono il suo
  // netto a tutto oggi (come li propone l'app). Se gli acconti sono il lordo dei SAL prima, nessuna
  // trattenuta era ancora stata tolta: si tolgono qui tutte quelle cumulative.
  const primaCert = certificatoPrecedente(sal, tutti);
  const prima = primaCert && Math.abs(num(cert.acconti_precedenti) - certificatoATuttoOggi(primaCert)) < 0.01 ? primaCert : null;
  return {
    ...base,
    lordo: arrotonda(lordoCertificato(cert) - precedente),
    ritenutaPct: num(cert.ritenuta_pct),
    ritenuta: arrotonda(num(cert.ritenuta) - num(prima?.ritenuta)),
    recuperoPct: 0,
    recupero: arrotonda(num(cert.recupero_anticipazione) - num(prima?.recupero_anticipazione)),
    altreDetrazioni: arrotonda(num(cert.altre_detrazioni) - num(prima?.altre_detrazioni)),
    altreDetrazioniNota: cert.altre_detrazioni_nota ?? null,
    netto: arrotonda(num(cert.netto)),
  };
}
