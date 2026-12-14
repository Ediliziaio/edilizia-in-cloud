import { useState } from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Check, ChevronsUpDown } from "lucide-react";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { ContoUscita } from "@/lib/costi/contoUscita";

export function SelettoreContoPiano({ conti, corrente, etichetta, scegli, disabled }: {
  conti: ContoUscita[]; corrente?: string; etichetta: string; scegli: (conto: ContoUscita) => void; disabled?: boolean;
}) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  return (<Popover open={aperto} onOpenChange={setAperto}><PopoverTrigger asChild>
    <Button variant="outline" type="button" role="combobox" aria-label={t("Conto di costo")} aria-expanded={aperto} disabled={disabled || conti.length === 0} title={etichetta} className="h-7 max-w-full justify-between gap-2 text-xs font-normal">
      <span className="truncate">{etichetta}</span><ChevronsUpDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
    </Button>
  </PopoverTrigger><PopoverPrimitive.Content align="start" sideOffset={4} className="z-50 w-[min(30rem,calc(100vw-2rem))] rounded-md border bg-popover p-0 text-popover-foreground shadow-md outline-none">
    <Command><CommandInput placeholder={t("Cerca codice o descrizione…")} /><CommandList className="max-h-[min(18rem,calc(var(--radix-popover-content-available-height)-3rem))]"><CommandEmpty>{t("Nessun risultato")}</CommandEmpty><CommandGroup>
      {conti.map(c => <CommandItem key={c.id} value={`${c.codice} ${c.descrizione}`} onSelect={() => { setAperto(false); scegli(c); }} className="text-xs"><Check className={`mr-2 h-3.5 w-3.5 shrink-0 ${corrente === c.id ? "opacity-100" : "opacity-0"}`} /><span className="mr-2 font-mono text-muted-foreground">{c.codice}</span>{c.descrizione}</CommandItem>)}
    </CommandGroup></CommandList></Command>
  </PopoverPrimitive.Content></Popover>);
}
