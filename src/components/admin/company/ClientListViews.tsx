import { VistePronte } from "@/components/admin/VistePronte";
import { clientView, type ClientView } from "@/lib/admin/clientNavigation";

export type ConteggiViste = Partial<Record<ClientView, number>>;

const VISTE: { id: ClientView; label: string; spiega: string; sempre?: boolean }[] = [
  { id: "all", label: "Tutti", spiega: "Tutte le aziende", sempre: true },
  { id: "follow", label: "Da seguire", spiega: "Attività a rischio o critica", sempre: true },
  { id: "trial", label: "In prova", spiega: "Aziende in prova", sempre: true },
  { id: "trial_expiring", label: "Prova in scadenza", spiega: "La prova finisce entro 7 giorni" },
  { id: "no_payment", label: "Senza pagamento", spiega: "Attive o in prova senza metodo di pagamento" },
  { id: "stripe_issue", label: "Stripe non attivo", spiega: "Stripe configurato ma abbonamento non attivo" },
  { id: "inactive", label: "Inattive", spiega: "Attive senza accessi da più di 14 giorni, o mai entrate" },
];
const ALTRE: { id: ClientView; label: string; spiega: string }[] = [
  { id: "paying", label: "Pagano", spiega: "Pagano davvero ogni mese" },
  { id: "complimentary", label: "Regalate", spiega: "Attive con un piano a pagamento, ma non incassato" },
  { id: "free_plan", label: "Piano gratuito", spiega: "Attive senza un piano a pagamento" },
  { id: "suspended", label: "Sospese", spiega: "Accesso sospeso" },
  { id: "expired", label: "Scadute", spiega: "Prova o abbonamento scaduto" },
];

/** Viste pronte con il loro numero, in una tendina sola. */
export function ClientListViews({ params, onChange, conteggi = {} }: {
  params: URLSearchParams; onChange: (view: ClientView) => void; conteggi?: ConteggiViste;
}) {
  const selected = clientView(params);
  return (
    <VistePronte nome="Vista clienti" vuota="all" scelta={selected} onScegli={onChange} altre={ALTRE.map(v => ({ ...v, numero: conteggi[v.id] }))}
      viste={VISTE.filter(({ id, sempre }) => sempre || selected === id || (conteggi[id] ?? 0) > 0).map(v => ({ ...v, numero: conteggi[v.id] }))} />
  );
}
