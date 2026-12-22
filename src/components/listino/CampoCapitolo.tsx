/**
 * Il capitolo di una voce: si sceglie da una tendina con TUTTI i capitoli del listino, oppure se ne scrive uno nuovo.
 *
 * Prima era un <input list> con <datalist>: il browser mostra solo le proposte che cominciano col testo scritto,
 * quindi con un capitolo già scelto («Demolizioni e opere murarie») la freccia non apriva niente e per cambiarlo
 * bisognava cancellare il testo a mano. Qui la tendina mostra tutto finché il testo è un capitolo esistente, e filtra
 * solo quando si sta scrivendo qualcosa di diverso.
 */
import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  id: string;
  value: string;
  onChange: (valore: string) => void;
  capitoli: readonly string[];
  placeholder?: string;
  className?: string;
  "aria-describedby"?: string;
}

const chiave = (s: string) => s.trim().toLocaleLowerCase("it");

export function CampoCapitolo({ id, value, onChange, capitoli, placeholder, className, ...resto }: Props) {
  const tr = useT();
  const idElenco = useId();
  const [aperto, setAperto] = useState(false);
  const [evidenziato, setEvidenziato] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const esistente = capitoli.some((c) => chiave(c) === chiave(value));
  const proposte = useMemo(() => {
    const unici = [...new Set(capitoli.map((c) => c.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "it"));
    if (!value.trim() || esistente) return unici;
    return unici.filter((c) => chiave(c).includes(chiave(value)));
  }, [capitoli, value, esistente]);
  const nuovo = value.trim() && !esistente ? value.trim() : null;
  const righe = [...proposte, ...(nuovo ? [nuovo] : [])];

  const scegli = (c: string) => {
    onChange(c);
    setAperto(false);
    inputRef.current?.focus();
  };
  const tasti = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!aperto) { setAperto(true); setEvidenziato(0); return; }
      setEvidenziato((i) => Math.min(i + 1, righe.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setEvidenziato((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && aperto && righe[evidenziato] != null) {
      e.preventDefault();
      scegli(righe[evidenziato]);
    } else if (e.key === "Escape" && aperto) {
      // Chiude la tendina, non la finestra.
      e.preventDefault();
      e.stopPropagation();
      setAperto(false);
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
        value={value}
        placeholder={placeholder}
        onChange={(e) => { onChange(e.target.value); setAperto(true); setEvidenziato(0); }}
        onFocus={() => setAperto(true)}
        onBlur={() => setAperto(false)}
        onKeyDown={tasti}
        className={cn("pr-9", className)}
        {...resto}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label={tr("Mostra tutti i capitoli")}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => { setAperto((a) => !a); inputRef.current?.focus(); }}
        className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-muted-foreground hover:text-foreground"
      >
        <ChevronDown className={cn("h-4 w-4 transition-transform", aperto && "rotate-180")} aria-hidden />
      </button>
      {aperto && righe.length > 0 && (
        <ul
          id={idElenco}
          role="listbox"
          aria-label={tr("Capitoli")}
          className="absolute z-50 mt-1 max-h-64 w-full overflow-y-auto rounded-md border bg-popover p-1 text-sm shadow-md"
        >
          {righe.map((c, i) => {
            const eNuovo = nuovo != null && i === righe.length - 1;
            const scelto = !eNuovo && chiave(c) === chiave(value);
            return (
              <li
                key={`${eNuovo ? "nuovo" : "c"}-${c}`}
                role="option"
                aria-selected={scelto}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setEvidenziato(i)}
                onClick={() => scegli(c)}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5",
                  i === evidenziato && "bg-accent text-accent-foreground",
                  eNuovo && "border-t text-orange-700",
                )}
              >
                {eNuovo ? <Plus className="h-4 w-4 shrink-0" aria-hidden /> : <Check className={cn("h-4 w-4 shrink-0", scelto ? "opacity-100" : "opacity-0")} aria-hidden />}
                <span className="truncate">{eNuovo ? tr("Nuovo capitolo: «{nome}»", { nome: c }) : c}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
