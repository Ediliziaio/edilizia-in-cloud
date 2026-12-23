/**
 * «I commerciali»: una riga a testa con lead ricevuti, appuntamenti, contratti e lavoro fatto
 * (23/12/2026). Prima erano tre tabelle in tre schede, ognuna con i suoi nomi e le sue colonne.
 */
import type { ReactNode } from "react";
import { Users } from "lucide-react";
import { Pannello } from "@/components/dashboard/PezziCruscotti";
import { TabellaPersone, type ColonnaPersone } from "@/components/dashboard/TabellaPersone";
import { tempo } from "@/components/marketing/dashboard/PercorsoLead";
import { fmt } from "@/components/marketing/dashboard/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";
import type { RigaCommerciale } from "@/lib/cruscotto/marketing";
import { TINTA_DI } from "@/lib/cruscotto/tinte";

const intero = (n: number | null) => (n === null ? "—" : fmt(n));
const cento = (n: number | null) => (n === null ? "—" : `${Math.round(n)}%`);

export function CommercialiMarketing({ righe, periodo, attesa, conAttivita, obiettivi, onScegli, azione }: {
  righe: readonly RigaCommerciale[];
  periodo: string;
  attesa: boolean;
  /** Falso con una fonte o una pipeline scelta: presenze e attività non si dividono così. */
  conAttivita: boolean;
  /** Fatturato da raggiungere nel mese, per persona: solo quando si guarda il mese e qualcuno l'ha messo. */
  obiettivi: ReadonlyMap<string, number> | null;
  /** Un clic sul nome filtra tutta la pagina su di lui. Assente per chi vede solo i propri numeri. */
  onScegli?: (id: string) => void;
  azione?: ReactNode;
}) {
  const t = useT();
  const colonne: ColonnaPersone<RigaCommerciale>[] = [
    { id: "lead", nome: t("Lead"), spiega: t("Lead arrivati nel periodo e assegnati a questa persona"), cella: (r) => intero(r.lead) },
    { id: "contatto", nome: t("Primo contatto"), spiega: t("Metà dei suoi lead è stata contattata entro questo tempo"), soloComputer: true, cella: (r) => tempo(r.orePrimoContatto) },
    { id: "appuntamenti", nome: t("Appuntamenti"), spiega: t("Con la data nel periodo, senza annullati e riprogrammati"), cella: (r) => fmt(r.appuntamenti) },
    ...(conAttivita ? [{ id: "presenti", nome: t("Presenti"), spiega: t("Clienti che si sono presentati, sugli appuntamenti con un esito"), soloComputer: true, cella: (r: RigaCommerciale) => cento(r.presenti) }] : []),
    { id: "contratti", nome: t("Contratti"), spiega: t("Preventivi firmati e opportunità vinte senza preventivo"), cella: (r) => <strong className="font-bold">{fmt(r.contratti)}</strong> },
    { id: "valore", nome: t("Valore"), spiega: t("Dei contratti firmati, IVA esclusa"), soloComputer: true, cella: (r) => (r.valore > 0 ? formatEuroRiquadro(r.valore) : "—") },
    { id: "vinte", nome: t("Vinte su chiuse"), spiega: t("Opportunità vinte su quelle chiuse, vinte o perse"), soloComputer: true, cella: (r) => cento(r.vinteSuChiuse) },
    ...(conAttivita ? [{ id: "attivita", nome: t("Attività"), spiega: t("Chiamate, note, messaggi e cambi di fase"), soloComputer: true, cella: (r: RigaCommerciale) => intero(r.attivita) }] : []),
    ...(obiettivi ? [{ id: "obiettivo", nome: t("Obiettivo"), spiega: t("Quanto dell'obiettivo del mese è già firmato"), soloComputer: true, cella: (r: RigaCommerciale) => { const o = obiettivi.get(r.id); return o ? cento((r.valore / o) * 100) : "—"; } }] : []),
  ];

  return (
    <Pannello icona={Users} tinta={TINTA_DI.squadra} titolo={t("I commerciali")} nota={periodo} azione={azione}>
      <TabellaPersone
        chi={t("Commerciale")}
        righe={righe.map((r) => (r.id === "nessuno" ? { ...r, nome: t("Non assegnati") } : r))}
        colonne={colonne}
        attesa={attesa}
        vuoto={t("Nessun movimento dei commerciali nel periodo.")}
        nessuno="nessuno"
        onScegli={onScegli}
      />
    </Pannello>
  );
}
