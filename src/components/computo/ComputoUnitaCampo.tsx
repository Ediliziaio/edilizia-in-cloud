import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { unitaStandard } from "@/lib/computo/unitaStandard";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** L'unità si scrive a mano o si sceglie dall'elenco: la freccia sta dentro il campo. */
export function ScegliUnita({ etichetta, valore, onScegli }: { etichetta: string; valore: string; onScegli: (unita: string) => void }) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  return <Popover open={aperto} onOpenChange={setAperto}>
    <PopoverTrigger asChild><button type="button" tabIndex={-1} aria-label={etichetta} className="absolute inset-y-0 right-0 flex w-7 items-center justify-center rounded-r text-slate-400 hover:text-slate-700"><ChevronDown className="h-3.5 w-3.5" /></button></PopoverTrigger>
    <PopoverContent align="end" className="max-h-72 w-56 overflow-y-auto p-1">
      <ul role="listbox" aria-label={t("Unità di misura")}>{unitaStandard.filter(([u]) => u !== "a corpo").map(([u, nome]) =>
        <li key={u}><button type="button" role="option" aria-selected={valore === u} className="flex w-full items-baseline gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-slate-100 aria-selected:bg-blue-50 aria-selected:font-medium"
          onClick={() => { onScegli(u); setAperto(false); }}><span className="w-12 shrink-0">{t(u)}</span><span className="truncate text-xs text-muted-foreground">{t(nome)}</span></button></li>)}</ul>
    </PopoverContent>
  </Popover>;
}

/** Lo stesso campo nel dettaglio della voce: testo libero con l'elenco a portata di clic. */
export default function ComputoUnitaCampo({ id, value, onChange }: { id?: string; value: string; onChange: (value: string) => void }) {
  const t = useT();
  return <div className="relative">
    <Input id={id} maxLength={40} className="pr-8" value={value} placeholder={t("es. mq, cad, a corpo")} onChange={e => onChange(e.target.value)} />
    <ScegliUnita etichetta={t("Scegli unità di misura")} valore={value} onScegli={onChange} />
  </div>;
}
