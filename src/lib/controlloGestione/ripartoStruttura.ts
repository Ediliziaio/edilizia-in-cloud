export const criteriStruttura = {
  uniforme: "Quote uguali",
  fatturato: "Fatturato netto",
  ore: "Ore interne",
  diretti: "Costi diretti",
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
) {
  const cent = Math.round(mensile * 100);
  if (
    !Number.isSafeInteger(cent) ||
    cent <= 0 ||
    !righe.length ||
    new Set(righe.map((r) => r.id)).size !== righe.length
  )
    return null;
  const pesi = righe.map((r) =>
    criterio === "uniforme" ? 1 : Math.max(0, r[criterio]),
  );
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
