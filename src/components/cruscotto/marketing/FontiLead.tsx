/** «Da dove arrivano i lead» (23/12/2026): le fonti minori insieme e chi non ne ha una sono grigi. */
import { AnelloParti, useTinteStabili } from "@/components/dashboard/AnelloParti";
import { fmt } from "@/components/marketing/dashboard/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";
import { SENZA_FONTE, type RigaCanale } from "@/lib/cruscotto/marketing";
import { GRIGIO_ALTRE, GRIGIO_SENZA } from "@/lib/cruscotto/tinte";

const eSenzaFonte = (r: RigaCanale) => r.nome === SENZA_FONTE;

export function FontiLead({ righe, url }: {
  righe: readonly RigaCanale[];
  /** I contatti di una fonte: assente per chi non li può aprire. */
  url?: (fonte: string) => string | undefined;
}) {
  const t = useT();
  const tinta = useTinteStabili(righe.filter((r) => !r.altre && !eSenzaFonte(r)).map((r) => r.id));
  const totale = righe.reduce((somma, r) => somma + r.lead, 0);
  return (
    <AnelloParti
      centro={fmt(totale)} unita={t("lead")} etichetta={t("{n} lead nel periodo", { n: fmt(totale) })}
      parti={righe.map((r) => ({
        id: r.id,
        nome: r.altre ? t("Altre {n} fonti", { n: r.altre }) : eSenzaFonte(r) ? t("Senza fonte") : r.nome,
        valore: r.lead,
        testo: fmt(r.lead),
        colore: r.altre ? GRIGIO_ALTRE : eSenzaFonte(r) ? GRIGIO_SENZA : tinta(r.id),
        sotto: [
          r.contratti > 0 ? t(r.contratti === 1 ? "{n} contratto" : "{n} contratti", { n: r.contratti }) : "",
          r.costoPerLead !== null ? t("{importo} a lead", { importo: formatEuroRiquadro(r.costoPerLead) }) : "",
          r.spesaAVuoto ? t("{importo} spesi", { importo: formatEuroRiquadro(r.spesaAVuoto) }) : "",
        ].filter(Boolean).join(" · "),
        to: r.altre || r.lead === 0 || eSenzaFonte(r) ? undefined : url?.(r.nome),
      }))}
    />
  );
}
