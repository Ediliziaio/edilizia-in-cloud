/**
 * Il periodo delle schede di Commesse → Rapportini (Rapportini, Rendiconti, Giornale, Assistenze, Manutenzioni):
 * sta nell'indirizzo (`rap_periodo`, `rap_mese`, `rap_da`, `rap_a`) ed è uno solo per tutte, così passando da una
 * scheda all'altra restano fermi sia il comando sia il mese scelto (24/12/2026).
 */
import { format, parseISO } from "date-fns";
import { useSearchParams } from "react-router-dom";
import { PeriodoDocumenti } from "@/components/orders/PeriodoDocumenti";
import { campoWorkDay } from "@/lib/campo/workDay";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { meseValido, spostaMese } from "@/lib/orders/rapportiniMese";
import { intervalloRapportini, type PeriodoRapportini } from "@/lib/orders/periodoRapportini";

const PERIODI: readonly string[] = ["tutti", "mese", "ultimi30", "anno", "personalizzato"];

/** «Dicembre 2026», con l'iniziale maiuscola in ogni scheda. */
export const nomeMeseDocumenti = (mese: string) => {
  const nome = format(parseISO(`${mese}-01`), "MMMM yyyy", { locale: dateFnsCampo() });
  return nome.charAt(0).toUpperCase() + nome.slice(1);
};

export function usePeriodoDocumenti() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const oggi = campoWorkDay();
  const meseCorrente = oggi.slice(0, 7);
  const richiesto = params.get("rap_mese");
  const mese = meseValido(richiesto) && richiesto <= meseCorrente ? richiesto : meseCorrente;
  const chiesto = params.get("rap_periodo") ?? "";
  const periodo = (PERIODI.includes(chiesto) ? chiesto : "mese") as PeriodoRapportini;
  const da = params.get("rap_da") ?? "", a = params.get("rap_a") ?? "";
  const imposta = (patch: Record<string, string | null>) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    return next;
  }, { replace: true });
  const prima = spostaMese(mese, -1);
  return {
    /** `null`: le due date del periodo personalizzato non sono ancora valide. */
    intervallo: intervalloRapportini(periodo, oggi, mese, da, a),
    periodo, mese, meseCorrente, imposta,
    /** Il comando da mettere a destra della riga dei numeri. */
    comando: <PeriodoDocumenti periodo={periodo} mese={mese} nomeMese={nomeMeseDocumenti(mese)} meseCorrente={meseCorrente} spostaMese={spostaMese} da={da} a={a} imposta={imposta} />,
    /** Per l'elenco vuoto: il mese prima («ad» davanti ad aprile e agosto) e tutti i periodi. */
    mesePrima: periodo === "mese"
      ? { etichetta: t(/-(04|08)$/.test(prima) ? "Vai ad {mese}" : "Vai a {mese}", { mese: nomeMeseDocumenti(prima).toLowerCase() }), vai: () => imposta({ rap_mese: prima, rap_giorno: null }) }
      : null,
    tuttiIPeriodi: periodo === "tutti" ? null : () => imposta({ rap_periodo: "tutti", rap_mese: null, rap_da: null, rap_a: null, rap_giorno: null }),
  };
}
