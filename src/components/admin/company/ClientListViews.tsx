import type { ReactNode } from "react";
import { VistePronte } from "@/components/admin/VistePronte";
import { clientView, type ClientView } from "@/lib/admin/clientNavigation";

export type ConteggiViste = Partial<Record<ClientView, number>>;

const VISTE: { id: ClientView; label: string; spiega: string; colore: string; sempre?: boolean }[] = [
  { id: "all", label: "Tutti", spiega: "Tutte le aziende", colore: "bg-slate-200 text-slate-800", sempre: true },
  { id: "follow", label: "Da seguire", spiega: "Attività a rischio o critica", colore: "bg-amber-200 text-amber-950", sempre: true },
  { id: "trial", label: "In prova", spiega: "Aziende in prova", colore: "bg-sky-200 text-sky-950", sempre: true },
  { id: "trial_expiring", label: "Prova in scadenza", spiega: "La prova finisce entro 7 giorni", colore: "bg-orange-200 text-orange-950" },
  { id: "no_payment", label: "Senza pagamento", spiega: "Attive o in prova senza metodo di pagamento", colore: "bg-red-200 text-red-950" },
  { id: "stripe_issue", label: "Stripe non attivo", spiega: "Stripe configurato ma abbonamento non attivo", colore: "bg-red-200 text-red-950" },
  { id: "inactive", label: "Inattive", spiega: "Attive senza accessi da più di 14 giorni, o mai entrate", colore: "bg-violet-200 text-violet-950" },
];
const ALTRE: { id: ClientView; label: string; spiega: string; colore: string }[] = [
  { id: "paying", label: "Pagano", spiega: "Pagano davvero ogni mese", colore: "bg-emerald-200 text-emerald-950" },
  { id: "complimentary", label: "Regalate", spiega: "Attive con un piano a pagamento, ma non incassato", colore: "bg-violet-200 text-violet-950" },
  { id: "free_plan", label: "Piano gratuito", spiega: "Attive senza un piano a pagamento", colore: "bg-slate-200 text-slate-800" },
  { id: "suspended", label: "Sospese", spiega: "Accesso sospeso", colore: "bg-amber-200 text-amber-950" },
  { id: "expired", label: "Scadute", spiega: "Prova o abbonamento scaduto", colore: "bg-red-200 text-red-950" },
];

/** Viste pronte con il loro numero: una sola fila al posto di schede e scorciatoie doppie. */
export function ClientListViews({ params, onChange, conteggi = {}, children }: {
  params: URLSearchParams; onChange: (view: ClientView) => void; conteggi?: ConteggiViste; children?: ReactNode;
}) {
  const selected = clientView(params);
  return (
    <VistePronte nome="Viste clienti" scelta={selected} onScegli={onChange} altre={ALTRE.map(v => ({ ...v, numero: conteggi[v.id] }))}
      viste={VISTE.filter(({ id, sempre }) => sempre || selected === id || (conteggi[id] ?? 0) > 0).map(v => ({ ...v, numero: conteggi[v.id] }))}>
      {children}
    </VistePronte>
  );
}
