import type { RisorsaCosto } from "./analisiCosti";

/** La data di elaborazione della stima non è la data del prezzo di origine. */
export function provenienzaRisorsaCosto(risorsa: Pick<RisorsaCosto, "fonte" | "stima">, al = new Date()) {
  const fonte = risorsa.fonte.trim();
  const data = fonte.match(/\bDati al (\d{4}-\d{2}-\d{2})\b/)?.[1] ?? null;
  const storico = risorsa.stima?.origine === "storico" || /^Storico\b/.test(fonte);
  const dataValida = data !== null && Number.isFinite(Date.parse(data));
  const recente = dataValida && al.getTime() >= Date.parse(data) && al.getTime() - Date.parse(data) <= 365 * 86400000;
  const indicativa = storico && recente && fonte.includes("· Indicativa ·");
  const proposta = /^Proposta Silvio\b/.test(fonte);
  const attendibilita = proposta ? "Da verificare" : storico ? (indicativa ? "Indicativa" : "Da verificare") : "Non dichiarata";
  return {
    fonte: fonte || "Fonte da indicare", data, attendibilita,
    motivo: proposta ? "Proposta AI: completa quantità e prezzi con fonti aziendali prima di confermare." : storico ? "Stima da lavori precedenti: conferma costi e condizioni attuali."
      : "La fonte indicata non certifica da sola la validità del prezzo.",
  };
}

export type ConsuntivoCostoCollegato = {
  companyId: string;
  commessaId: string;
  /** Euro: stesso perimetro del costo previsto, non il prezzo di vendita. */
  costo: number | null;
  completo: boolean;
};

/** Solo il consuntivo della commessa collegata; nessun confronto con mediane storiche. */
export function confrontoConsuntivoPreventivo(
  previsto: number | null,
  reale: ConsuntivoCostoCollegato | null,
  contesto: { companyId: string; commessaId: string | null },
) {
  if (!contesto.companyId || !contesto.commessaId || !reale || !reale.completo ||
    reale.companyId !== contesto.companyId || reale.commessaId !== contesto.commessaId ||
    previsto === null || !Number.isFinite(previsto) || previsto < 0 ||
    reale.costo === null || !Number.isFinite(reale.costo) || reale.costo < 0) return null;
  const centesimi = (n: number) => Math.round(n * 100);
  const differenza = (centesimi(reale.costo) - centesimi(previsto)) / 100;
  return { previsto, reale: reale.costo, differenza,
    percentuale: previsto > 0 ? differenza / previsto * 100 : null };
}
