import { useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { filtroRicercaComando } from "@/lib/search/commandFilter";
import { SENZA_AZIENDA } from "@/lib/admin/userDirectory";
import { cn } from "@/lib/utils";

/**
 * Scelta azienda cercabile. L'elenco si apre in linea, dentro il pannello dei
 * filtri: niente finestre annidate che bloccano lo scorrimento su telefono.
 */
export function CompanyPicker({ value, companies, onChange }: {
  value: string; companies: Array<{ id: string; name: string }>; onChange: (id: string) => void;
}) {
  const [aperto, setAperto] = useState(false);
  const pulsante = useRef<HTMLButtonElement>(null);
  const voci = [
    { id: "", name: "Tutte le aziende" },
    { id: SENZA_AZIENDA, name: "Senza azienda principale" },
    ...companies,
  ];
  const scelta = voci.find((v) => v.id === value)?.name ?? "Azienda selezionata";
  return (
    <div className="space-y-1">
      <Button ref={pulsante} type="button" variant="outline" className="w-full justify-between gap-2 font-normal"
        aria-label={`Azienda accessibile: ${scelta}`} aria-expanded={aperto} onClick={() => setAperto((v) => !v)}>
        <span className="truncate">{scelta}</span>
        <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 opacity-50" />
      </Button>
      {aperto && (
        <Command className="rounded-md border" filter={(_valore, ricerca, parole) => filtroRicercaComando(parole?.join(" ") ?? "", ricerca)}>
          <CommandInput autoFocus aria-label="Cerca azienda" placeholder="Scrivi il nome dell’azienda…" />
          <CommandList className="max-h-56">
            <CommandEmpty>Nessuna azienda trovata</CommandEmpty>
            {voci.map((v) => (
              <CommandItem key={v.id || "tutte"} value={v.id || "tutte"} keywords={[v.name]} title={v.name}
                onSelect={() => { setAperto(false); pulsante.current?.focus(); onChange(v.id); }}>
                <Check aria-hidden="true" className={cn("mr-2 h-4 w-4 shrink-0", v.id === value ? "opacity-100" : "opacity-0")} />
                <span className="truncate">{v.name}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      )}
    </div>
  );
}
