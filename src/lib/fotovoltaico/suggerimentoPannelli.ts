import type { WizardData } from "@/pages/azienda/fotovoltaico/FotovoltaicoWizard/types";
import { stimaProduzioneFv } from "./anteprima";
import type { ArticoloFv } from "./componentiConfigurazione";

const positivo = (n: number) => Number.isFinite(n) && n > 0;

/** Quanti pannelli servono per produrre in un anno quello che il cliente consuma. */
export function suggerimentoPannelliFv(data: WizardData, pannelli: ArticoloFv[]) {
  const consumo = Number(data.consumo_annuo_kwh);
  const aumento = data.analisi_consumi?.profilo.aumentoConsumiPct ?? 0;
  const fabbisogno = consumo * (1 + aumento / 100);
  const resa = data.tetto_mock ? 0 : stimaProduzioneFv({ ...data, potenza_kwp: 1 });
  const watt = Number(pannelli.find((p) => p.id === data.pannello_id)?.potenza_w);
  const consumiPronti = positivo(consumo) && positivo(fabbisogno);
  const pronto = consumiPronti && positivo(resa);
  const potenza = pronto ? fabbisogno / resa : 0;
  const quantita = pronto && positivo(watt) ? Math.ceil((potenza * 1000) / watt) : null;
  return { aumento, consumiPronti, fabbisogno, resa, watt, pronto, potenza, quantita };
}
