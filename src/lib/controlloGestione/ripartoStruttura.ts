export const criteriStruttura = {
  uniforme: "Quote uguali",
  fatturato: "Fatturato netto",
  ore: "Ore interne",
  diretti: "Costi diretti",
  misto: "Misto",
  manuale: "Pesi manuali",
};
export type CriterioStruttura = keyof typeof criteriStruttura;
export type BaseRiparto = {
  id: string;
  nome: string;
  fatturato: number;
  ore: number;
  diretti: number;
};

/** Distribuzione ai maggiori resti. La ricerca nella tabella non altera mai i pesi. */
export function ripartisciStruttura(
  mensile: number,
  righe: BaseRiparto[],
  criterio: CriterioStruttura,
  opzioni: { percentualeDiretti?: number; pesi?: Record<string, number> } = {},
) {
  const cent = Math.round(mensile * 100);
  if (
    !Number.isSafeInteger(cent) ||
    cent <= 0 ||
    !righe.length ||
    new Set(righe.map((r) => r.id)).size !== righe.length
  )
    return null;
  const quota = (opzioni.percentualeDiretti ?? 50) / 100;
  const diretti = righe.reduce((s,r)=>s+Math.max(0,r.diretti),0);
  if (criterio === "misto" && (quota < 0 || quota > 1 || (quota > 0 && !diretti))) return null;
  const pesi = righe.map(r => {
    if (criterio === "uniforme") return 1;
    if (criterio === "manuale") return opzioni.pesi?.[r.id] ?? NaN;
    if (criterio === "misto") return (1-quota)/righe.length + (quota ? quota*Math.max(0,r.diretti)/diretti : 0);
    return Math.max(0,r[criterio]);
  });
  if (pesi.some(n=>!Number.isFinite(n) || n<0)) return null;
  const totale = pesi.reduce((s, n) => s + n, 0);
  if (!Number.isFinite(totale) || totale <= 0) return null;
  const voci = righe.map((r, i) => {
    const peso = pesi[i] / totale;
    const valore = cent * peso;
    return {
      ...r,
      peso,
      quota: Math.floor(valore),
      resto: valore - Math.floor(valore),
    };
  });
  const residuo = cent - voci.reduce((s, v) => s + v.quota, 0);
  const priorita = [...voci].sort(
    (a, b) => b.resto - a.resto || a.id.localeCompare(b.id),
  );
  for (let i = 0; i < residuo; i++) priorita[i].quota++;
  return voci.map((v) => ({ ...v, quota: v.quota / 100 }));
}
