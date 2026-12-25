import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { RiquadroRiepilogo } from "@/lib/orders/riepilogoCommesse";

/** I primi tre numeri scelti dall'azienda; al posto dell'incassato quello che manca, che è ciò su cui si agisce. */
export function numeriStriscia(riquadri: RiquadroRiepilogo[]): RiquadroRiepilogo[] {
  return [...new Set(riquadri.map((id) => (id === "incassato" ? "da_incassare" : id)))].slice(0, 3);
}

/** L'anno e il mese stanno già nei filtri: qui ruberebbero il posto al nome. */
const senzaAnno = (nome: string) => nome.replace(/\s+\d{4}$/, "");

/**
 * Il riepilogo delle commesse sul telefono: una riga di numeri che si apre con un tocco. Prima quattro riquadri
 * prendevano mezzo schermo e le commesse, che è quello che si cerca, cominciavano sotto.
 */
export function StrisciaRiepilogo({ voci, aperto, onCambia, errore }: {
  voci: { id: string; nome: string; valore: string; inAttesa?: boolean }[];
  aperto: boolean;
  onCambia: () => void;
  /** I numeri non sono arrivati: lo si dice qui, il «Riprova» sta nel riepilogo aperto. */
  errore?: boolean;
}) {
  const t = useT();
  if (!voci.length) return null;
  return (
    <button type="button" aria-expanded={aperto} onClick={onCambia}
      className="flex min-h-[3.25rem] w-full items-center gap-2 rounded-xl border bg-card px-3 py-1.5 text-left active:bg-muted">
      {aperto || errore
        ? <span className="min-w-0 flex-1 text-sm font-semibold">{aperto ? t("Chiudi riepilogo") : t("Riepilogo non disponibile.")}</span>
        : voci.map((v, i) => (
          <span key={v.id} className={cn("min-w-0 flex-1", i === 2 && "max-[359px]:hidden")} aria-busy={v.inAttesa || undefined}>
            <span className="block truncate text-[11px] leading-4 text-muted-foreground">{senzaAnno(v.nome)}</span>
            {v.inAttesa ? <span className="mt-0.5 block h-4 w-16 animate-pulse rounded bg-muted" />
              : <span className="block truncate text-sm font-bold tabular-nums text-[color:var(--blu)] dark:text-foreground">{v.valore}</span>}
          </span>
        ))}
      <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform", aperto && "rotate-180")} />
    </button>
  );
}
