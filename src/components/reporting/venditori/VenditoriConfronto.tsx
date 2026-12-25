import { importoReport, numeroReport, percentoReport } from "@/components/reporting/PezziReport";
import { ConfrontoDue, type VoceConfronto } from "@/components/reporting/shared/ConfrontoDue";
import type { VendorKPI } from "@/hooks/useVendorReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const euro = (v: number) => importoReport(Math.round(v) * 100);

export function VenditoriConfronto({ kpiList }: { kpiList: VendorKPI[] }) {
  const t = useT();
  // Importo medio e tempi senza una vendita non esistono: non «perdono» contro nessuno.
  const seVinte = (campo: "importo_medio_chiusura" | "avg_giorni_chiusura") => (k: VendorKPI) => (k.opp_vinte > 0 ? k[campo] : null);
  const voci: VoceConfronto<VendorKPI>[] = [
    { nome: "Valore trattative vinte", valore: (k) => k.fatturato_generato, testo: euro },
    { nome: "Trattative vinte", valore: (k) => k.opp_vinte, testo: numeroReport },
    { nome: "Vinte su chiuse", valore: (k) => k.tasso_chiusura, testo: percentoReport },
    { nome: "Importo medio", valore: seVinte("importo_medio_chiusura"), testo: euro },
    { nome: "Tempo per vendere", valore: seVinte("avg_giorni_chiusura"), testo: (v) => t("{n} giorni", { n: numeroReport(v) }), meglioSeMinore: true },
    { nome: "Appuntamenti fatti sui fissati", valore: (k) => k.tasso_show_up, testo: percentoReport },
    { nome: "Vendite sugli appuntamenti fatti", valore: (k) => k.tasso_app_to_close, testo: percentoReport },
    { nome: "Trattative aperte", valore: (k) => k.pipeline_valore, testo: euro },
    { nome: "Nuovi contatti", valore: (k) => k.nuovi_contatti, testo: numeroReport },
  ];
  return <ConfrontoDue voci={voci} persone={kpiList.map((k) => ({ id: k.agent_id, nome: k.nome_agente, dati: k }))} vuoto={t("Servono almeno 2 venditori con dati per il confronto.")} />;
}
