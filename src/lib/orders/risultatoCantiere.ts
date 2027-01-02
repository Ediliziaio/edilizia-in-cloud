export type CriterioQuota = "storico" | "ricavi" | "costi" | "ore" | "mesi" | "importo";

const cent = (n: number) => Math.round(n * 100);

// Il criterio alternativo sostituisce la quota storica solo nel confronto.
// Non scriviamo le rettifiche nei costi, nel budget o nelle stime condivise.
export function risultatoCantiere(input: {
  ricavi: number | null; costi: number | null; rettifica: number;
  struttura: number | null; criterio: CriterioQuota; valore: string;
  ore: number | null; mesi: number | null;
}) {
  const {ricavi, costi, rettifica, struttura, criterio, valore, ore, mesi} = input;
  if (costi == null || !Number.isFinite(costi) || !Number.isFinite(rettifica)) return null;
  // La spesa esiste anche prima del primo SAL. In quel caso nessun margine
  // e nessuna quota basata sui ricavi, nemmeno se il contratto è valorizzato.
  const ricavo = ricavi != null && Number.isSafeInteger(cent(ricavi)) && cent(ricavi)>0 ? cent(ricavi) : null;
  const spesa = cent(costi) + cent(rettifica);
  if (spesa < 0 || !Number.isSafeInteger(spesa)) return null;
  const diretto = ricavo == null ? null : ricavo - spesa;
  const numero = /^\d{1,9}([,.]\d{1,2})?$/.test(valore.trim()) ? Number(valore.replace(",", ".")) : NaN;
  const basi = {ricavi: ricavo == null ? null : ricavo/10000, costi: spesa/10000, ore, mesi, importo: 1};
  const base = criterio === "storico" ? null : basi[criterio];
  const quota = criterio === "storico" ? struttura :
    base != null && base > 0 && Number.isFinite(numero) ? base * numero : null;
  const q = quota != null && quota >= 0 && Number.isSafeInteger(cent(quota)) ? cent(quota) : null;
  return {costi: spesa / 100, diretto: diretto == null ? null : diretto / 100, quota: q == null ? null : q/100,
    dopo: q == null || diretto == null ? null : (diretto-q)/100,
    pct: q == null || diretto == null || ricavo == null ? null : Math.round((diretto-q)*10000/ricavo)/100};
}
