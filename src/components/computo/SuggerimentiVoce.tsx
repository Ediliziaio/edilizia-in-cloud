// Mentre si scrive una voce nuova, sotto la riga compare quello che c'è già nel listino e nel prezzario. Freccia giù per
// scegliere, Invio per prendere; continuando a scrivere la voce resta scritta a mano. Il cursore non lascia mai il campo.
import { Fragment, useImperativeHandle, useRef, useState, type KeyboardEvent, type ReactNode, type Ref, type RefObject } from "react";
import { Anchor as PopoverAnchor } from "@radix-ui/react-popover";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { formatEuro } from "@/lib/computo/computoStrutturato";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import type { PickedVoce } from "@/components/ristrutturazione/ComputoEditor/types";
import { useSuggerimentiVoce } from "./useSuggerimentiVoce";

export interface TastiSuggerimenti { /** Vero se il tasto è servito all'elenco. */ tasto: (e: KeyboardEvent) => boolean }

export function SuggerimentiVoce({ testo, attivi, onScegli, comandi, children }: {
  testo: string; attivi: boolean; onScegli: (voce: PickedVoce) => void; comandi: Ref<TastiSuggerimenti>; children: ReactNode;
}) {
  const campo = useRef<HTMLDivElement>(null);
  // Chiuso con Esc, o dopo la scelta, resta chiuso finché il testo non cambia.
  const [chiusoPer, setChiusoPer] = useState<string | null>(null);
  return <>
    <div ref={campo}>{children}</div>
    {attivi && testo.trim().length >= 2 && chiusoPer !== testo && <Elenco testo={testo} campo={campo} comandi={comandi} onChiudi={setChiusoPer} onScegli={onScegli} />}
  </>;
}

function Elenco({ testo, campo, comandi, onChiudi, onScegli }: {
  testo: string; campo: RefObject<HTMLDivElement>; comandi: Ref<TastiSuggerimenti>; onChiudi: (testo: string) => void; onScegli: (voce: PickedVoce) => void;
}) {
  const t = useT();
  const companyId = useEffectiveCompanyId() ?? undefined;
  const [puntata, setPuntata] = useState<{ testo: string; n: number }>({ testo: "", n: -1 });
  const elenco = useRef<HTMLUListElement>(null);
  const { voci } = useSuggerimentiVoce(testo, companyId, true);
  const aperto = voci.length > 0;
  const n = puntata.testo === testo ? Math.min(puntata.n, voci.length - 1) : -1;
  const scegli = (voce: PickedVoce) => { onScegli(voce); onChiudi([voce.descrizione, voce.descrizione_estesa].filter(Boolean).join("\n")); };
  const punta = (nuovo: number) => {
    setPuntata({ testo, n: nuovo });
    elenco.current?.querySelectorAll('[role="option"]')[nuovo]?.scrollIntoView?.({ block: "nearest" });
  };
  useImperativeHandle(comandi, () => ({ tasto: (e) => {
    if (!aperto) return false;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (e.key === "ArrowUp" && n < 0) return false;
      e.preventDefault(); punta(e.key === "ArrowDown" ? Math.min(n + 1, voci.length - 1) : n - 1); return true;
    }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onChiudi(testo); return true; }
    if (e.key === "Enter" && n >= 0) { e.preventDefault(); scegli(voci[n].voce); return true; }
    return false;
  } }));
  return <Popover open={aperto}>
    <PopoverAnchor virtualRef={campo} />
    <PopoverContent align="start" className="w-[min(34rem,calc(100vw-1.5rem))] p-1" onOpenAutoFocus={(e) => e.preventDefault()} onCloseAutoFocus={(e) => e.preventDefault()}
      onInteractOutside={() => onChiudi(testo)}>
      <ul ref={elenco} role="listbox" aria-label={t("Voci trovate nei listini")} className="max-h-72 overflow-y-auto overscroll-contain">
        {voci.map((s, i) => <Fragment key={s.chiave}>
          {s.origine !== voci[i - 1]?.origine && <li role="presentation" className="px-2 pb-0.5 pt-1.5 text-[11px] font-medium text-muted-foreground">{s.origine === "listino" ? t("Il tuo listino") : t("Prezzario regionale")}</li>}
          {/* Col mouse il campo non deve perdere il cursore: la scelta parte alla pressione. */}
          <li role="option" aria-selected={i === n} onMouseDown={(e) => { e.preventDefault(); scegli(s.voce); }} onMouseEnter={() => setPuntata({ testo, n: i })}
            className={cn("flex cursor-pointer items-start gap-3 rounded px-2 py-1.5 text-[13px]", i === n && "bg-accent text-accent-foreground")}>
            <span className="min-w-0 flex-1"><span className="line-clamp-2">{s.voce.descrizione}</span>
              <span className="block truncate text-[11px] text-muted-foreground">{[s.voce.codice_tariffa, s.etichetta].filter(Boolean).join(" · ")}</span></span>
            <span className="shrink-0 whitespace-nowrap tabular-nums">{s.voce.prezzo_unitario ? `${formatEuro(s.voce.prezzo_unitario)} €` : "—"}<span className="text-muted-foreground">{s.voce.unita_originale ? ` / ${s.voce.unita_originale}` : ""}</span></span>
          </li>
        </Fragment>)}
      </ul>
      <p className="border-t px-2 py-1 text-[11px] text-muted-foreground max-md:hidden">{t("Freccia giù e Invio per prenderla, oppure continua a scrivere.")}</p>
    </PopoverContent>
  </Popover>;
}
