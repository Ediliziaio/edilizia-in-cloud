import { traduciMessaggio } from "@/lib/campo/lingua/traduciMessaggio";
import { quandoRataModello, quantoRata, type RataModello } from "@/lib/orders/modelliPagamento";

type Traduci = (testo: string, valori?: Record<string, string | number>) => string;
type Rata = Pick<RataModello, "percent" | "evento" | "numero" | "base" | "importo" | "soglia" | "fase">;

/** «alla firma del contratto», «al SAL n. 2», «a completamento di: Strutture», nella lingua di chi legge. */
export function quandoSiPaga(r: Rata, t: Traduci): string {
  const fase = r.evento === "fase_completata" ? r.fase?.trim() : "";
  return fase ? t("a completamento di: {fase}", { fase }) : traduciMessaggio(quandoRataModello(r), t);
}

/** «30%», «5.000 €», «a misura», «il resto». */
export const quantoSiPaga = (r: Rata, t: Traduci): string => traduciMessaggio(quantoRata(r), t);

/** «30% alla firma del contratto · il resto a fine lavori». */
export const riepilogoPagamento = (righe: ReadonlyArray<Rata>, t: Traduci): string =>
  righe.map((r) => `${quantoSiPaga(r, t)} ${quandoSiPaga(r, t)}`).join(" · ");
