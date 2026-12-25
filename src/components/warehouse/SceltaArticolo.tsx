import { useMemo, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cercaArticoli, type ArticoloCercabile } from "@/lib/magazzino/cercaArticoli";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

export interface ArticoloDaScegliere extends ArticoloCercabile {
  id: string;
  /** A destra del nome: il disponibile, il magazzino. */
  nota?: string;
}

export type LetturaArticoli = "pronta" | "in corso" | "fallita";

/** Oltre, l'elenco non si scorre: si scrive. */
const QUANTI = 50;

/** La scelta di un articolo con la ricerca: una tendina con migliaia di voci non si può usare (25/12/2026). */
export function SceltaArticolo({ id, articoli, valore, onScegli, etichetta, disabled, className, lettura = "pronta" }: {
  id?: string; articoli: ReadonlyArray<ArticoloDaScegliere>; valore: string; onScegli: (id: string) => void;
  etichetta: string; disabled?: boolean; className?: string;
  /** Finché l'elenco non è letto non si dice «nessun articolo». */
  lettura?: LetturaArticoli;
}) {
  const t = useT();
  const [aperta, setAperta] = useState(false);
  const [testo, setTesto] = useState("");
  const trovati = useMemo(() => cercaArticoli([...articoli], testo), [articoli, testo]);
  const scelto = articoli.find((a) => a.id === valore);
  return (
    <Popover open={aperta} onOpenChange={(v) => { setAperta(v); if (!v) setTesto(""); }} modal>
      <PopoverTrigger asChild>
        <Button id={id} type="button" variant="outline" role="combobox" aria-expanded={aperta} aria-label={etichetta} disabled={disabled}
          className={cn("h-9 min-w-0 justify-between gap-2 px-3 text-sm font-normal max-md:h-11", className)}>
          <span className={cn("min-w-0 truncate", !scelto && "text-muted-foreground")} title={scelto?.name}>{scelto?.name ?? t("Scegli un articolo")}</span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(34rem,calc(100vw-2rem))] p-0">
        <Command shouldFilter={false}>
          <CommandInput value={testo} onValueChange={setTesto} placeholder={t("Cerca per nome o codice...")} />
          <CommandList className="max-h-72">
            <CommandEmpty>{lettura === "in corso" ? t("Caricamento articoli…") : lettura === "fallita" ? t("Elenco non disponibile") : t("Nessun articolo con questo nome o codice.")}</CommandEmpty>
            <CommandGroup>
              {trovati.slice(0, QUANTI).map((a) => (
                <CommandItem key={a.id} value={a.id} onSelect={() => { onScegli(a.id); setAperta(false); setTesto(""); }} className="gap-2 max-md:min-h-11">
                  <Check className={cn("h-4 w-4 shrink-0", a.id === valore ? "opacity-100" : "opacity-0")} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate" title={a.name}>{a.name}</span>
                    {a.internal_code && <span className="block truncate font-mono text-xs text-muted-foreground">{a.internal_code}</span>}
                  </span>
                  {a.nota && <span className="max-w-[45%] shrink-0 truncate text-xs tabular-nums text-muted-foreground">{a.nota}</span>}
                </CommandItem>
              ))}
            </CommandGroup>
            {trovati.length > QUANTI && <p role="status" className="border-t px-3 py-2 text-xs text-muted-foreground">{t("Altri {n} articoli: scrivi per trovarli.", { n: trovati.length - QUANTI })}</p>}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
