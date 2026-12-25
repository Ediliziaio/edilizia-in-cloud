import { numeroReport, percentoReport, useDurata } from "@/components/reporting/PezziReport";
import { ConfrontoDue, type VoceConfronto } from "@/components/reporting/shared/ConfrontoDue";
import type { CallCenterKPI } from "@/hooks/useCallCenterReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function OperatoriConfronto({ kpiList }: { kpiList: CallCenterKPI[] }) {
  const t = useT();
  const durata = useDurata();
  const voci: VoceConfronto<CallCenterKPI>[] = [
    { nome: "Appuntamenti fissati", valore: (k) => k.appuntamenti_fissati, testo: numeroReport },
    { nome: "Contatti chiamati", valore: (k) => k.pct_lead_lavorati, testo: percentoReport },
    { nome: "Tempo alla prima chiamata", valore: (k) => k.avg_speed_to_lead_min, testo: durata, meglioSeMinore: true },
    { nome: "Hanno risposto", valore: (k) => k.tasso_contatto, testo: percentoReport },
    { nome: "Appuntamenti su chi risponde", valore: (k) => k.tasso_app_su_contattati, testo: percentoReport },
    { nome: "Si sono presentati", valore: (k) => k.tasso_show_up, testo: percentoReport },
    { nome: "Chiamate al giorno", valore: (k) => k.chiamate_per_giorno, testo: numeroReport },
    { nome: "Durata media", valore: (k) => k.durata_media_min, testo: durata },
  ];
  return (
    <ConfrontoDue voci={voci} vuoto={t("Servono almeno 2 operatori con dati per il confronto.")}
      persone={kpiList.filter((k) => k.operatore_id).map((k) => ({ id: k.operatore_id, nome: k.nome_operatore || k.email_operatore, dati: k }))} />
  );
}
