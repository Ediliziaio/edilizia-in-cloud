/**
 * Scegliere una voce da un elenco lungo (333 voci di manodopera, 500 articoli) scrivendo: una tendina con ricerca.
 *
 * Nei pacchetti era un <Select> semplice: con centinaia di voci bisognava scorrere a mano, senza prezzo né unità.
 * Qui si scrive, la tendina filtra per nome (e per il testo accanto), e ogni proposta dice prezzo e unità.
 * Come `CampoCapitolo`: niente Portal, la tendina resta nel DOM della finestra (dentro un Dialog il Portal si
 * prende il cursore), ed Esc chiude la tendina e non la finestra.
 */
import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface OpzioneVoce {
  id: string;
  nome: string;
  /** A destra, in grigio: prezzo e unità («35,00 € / ora»). */
  dettaglio?: string | null;
}

interface Props {
  id: string;
  value: string | null;
  onChange: (id: string) => void;
  opzioni: readonly OpzioneVoce[];
  placeholder?: string;
  /** Nome dell'elenco per chi usa il lettore di schermo («Voci di manodopera»). */
  etichettaElenco: string;
  className?: string;
}

const chiave = (s: string) => s.trim().toLocaleLowerCase("it");
const MASSIMO = 80;

export function SceltaVoce({ id, value, onChange, opzioni, placeholder, etichettaElenco, className }: Props) {
  const tr = useT();
  const idElenco = useId();
  const [aperto, setAperto] = useState(false);
  const [testo, setTesto] = useState<string | null>(null);
  const [evidenziato, setEvidenziato] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const scelta = opzioni.find((o) => o.id === value) ?? null;
  const filtrate = useMemo(() => {
    const q = chiave(testo ?? "");
    const tutte = q ? opzioni.filter((o) => chiave(`${o.nome} ${o.dettaglio ?? ""}`).includes(q)) : opzioni;
    return tutte.slice(0, MASSIMO);
  }, [opzioni, testo]);
  const totaleFiltrate = useMemo(() => {
    const q = chiave(testo ?? "");
    return q ? opzioni.filter((o) => chiave(`${o.nome} ${o.dettaglio ?? ""}`).includes(q)).length : opzioni.length;
  }, [opzioni, testo]);

  const chiudi = () => { setAperto(false); setTesto(null); };
  const scegli = (o: OpzioneVoce) => { onChange(o.id); chiudi(); inputRef.current?.focus(); };
  const tasti = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!aperto) { setAperto(true); setEvidenziato(0); return; }
      setEvidenziato((i) => Math.min(i + 1, filtrate.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setEvidenziato((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && aperto && filtrate[evidenziato]) {
      e.preventDefault();
      scegli(filtrate[evidenziato]);
    } else if (e.key === "Escape" && aperto) {
      e.preventDefault();
      e.stopPropagation();
      chiudi();
    }
  };

  return (
    <div className="relative">
      <Input
        ref={inputRef}
        id={id}
        role="combobox"
        aria-expanded={aperto}
        aria-controls={idElenco}
        aria-autocomplete="list"
        autoComplete="off"
        value={testo ?? scelta?.nome ?? ""}
        placeholder={placeholder}
        onChange={(e) => { setTesto(e.target.value); setAperto(true); setEvidenziato(0); }}
        onFocus={(e) => { setAperto(true); e.currentTarget.select(); }}
        onBlur={chiudi}
        onKeyDown={tasti}
        className={cn("pr-9", className)}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label={tr("Mostra l'elenco")}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => { setAperto((a) => !a); inputRef.current?.focus(); }}
        className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-muted-foreground hover:text-foreground"
      >
        <ChevronDown className={cn("h-4 w-4 transition-transform", aperto && "rotate-180")} aria-hidden />
      </button>
      {aperto && (
        <ul
          id={idElenco}
          role="listbox"
          aria-label={etichettaElenco}
          className="absolute z-50 mt-1 max-h-72 w-full min-w-[320px] overflow-y-auto rounded-md border bg-popover p-1 text-sm shadow-md"
        >
          {filtrate.length === 0 && <li className="px-2 py-1.5 text-muted-foreground">{tr("Nessun risultato.")}</li>}
          {filtrate.map((o, i) => (
            <li
              key={o.id}
              role="option"
              aria-selected={o.id === value}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setEvidenziato(i)}
              onClick={() => scegli(o)}
              className={cn("flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5", i === evidenziato && "bg-accent text-accent-foreground")}
            >
              <Check className={cn("h-4 w-4 shrink-0", o.id === value ? "opacity-100" : "opacity-0")} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{o.nome}</span>
              {o.dettaglio && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{o.dettaglio}</span>}
            </li>
          ))}
          {totaleFiltrate > filtrate.length && (
            <li className="px-2 py-1.5 text-xs text-muted-foreground">
              {tr("Altre {n}: scrivi per restringere.", { n: totaleFiltrate - filtrate.length })}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
