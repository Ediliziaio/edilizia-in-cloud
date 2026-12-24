/**
 * Mattoncini comuni alle pagine dell'area Fatturato e aziende del super admin
 * (Insoluti, Cohort, Modelli recupero, Produttori, Commercialisti, Piani…).
 *
 * Stessa forma ovunque, così l'occhio impara la pagina una volta:
 *   1. IntestazioneArea — titolo + una riga di spiegazione + azioni a destra.
 *      Da telefono la spiegazione sparisce (regola del progetto: niente testi
 *      descrittivi su mobile) e le azioni secondarie restano icone.
 *   2. RigaRiepilogo — i numeri che contano, su una fascia sola (NumeriPagina).
 *   3. StatoVuoto — cosa manca e cosa fare, non solo «nessun dato».
 */
import type { LucideIcon } from "lucide-react";
import { NumeriPagina, type TonoNumero } from "@/components/admin/NumeriPagina";

interface IntestazioneAreaProps {
  icona: LucideIcon;
  titolo: string;
  /** Una riga sola: cosa trovi qui. Nascosta da telefono. */
  spiegazione?: string;
  /** Pulsanti a destra: le secondarie icon-only su telefono le decide chi chiama. */
  azioni?: React.ReactNode;
  /** Piccolo badge accanto al titolo (es. «12 aziende»). */
  badge?: React.ReactNode;
}

export function IntestazioneArea({ icona: Icona, titolo, spiegazione, azioni, badge }: IntestazioneAreaProps) {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
        <Icona className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="truncate text-lg font-semibold tracking-tight md:text-xl">{titolo}</h1>
          {badge}
        </div>
        {spiegazione && <p className="hidden truncate text-sm text-muted-foreground sm:block">{spiegazione}</p>}
      </div>
      {azioni && <div className="flex shrink-0 items-center gap-2">{azioni}</div>}
    </div>
  );
}

export interface VoceRiepilogo {
  etichetta: string;
  valore: React.ReactNode;
  dettaglio?: React.ReactNode;
  tono?: TonoNumero;
  icona?: LucideIcon;
  /** Link interno: il numero porta al dettaglio. */
  to?: string;
  /** Oppure un'azione (es. filtro): il numero diventa un pulsante. */
  onClick?: () => void;
  /** Filtro applicato. */
  attivo?: boolean;
}

export function RigaRiepilogo({ voci, titolo, destra }: { voci: VoceRiepilogo[]; titolo?: string; destra?: React.ReactNode }) {
  return <NumeriPagina titolo={titolo} destra={destra} numeri={voci.map(({ etichetta, ...voce }) => ({ nome: etichetta, ...voce }))} />;
}

export function StatoVuoto({ icona: Icona, titolo, testo, azione }: { icona: LucideIcon; titolo: string; testo?: string; azione?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
      <Icona className="h-9 w-9 text-muted-foreground/40" aria-hidden="true" />
      <p className="text-sm font-medium">{titolo}</p>
      {testo && <p className="max-w-md text-sm text-muted-foreground">{testo}</p>}
      {azione}
    </div>
  );
}
