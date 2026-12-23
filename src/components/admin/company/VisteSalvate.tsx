import { useState } from "react";
import { Bookmark, ChevronDown, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { NON_SCELTA, PILLOLA, SCELTA } from "@/components/admin/vistePronteStile";
import { impronta, indirizzoVista, type SavedCompanyView } from "@/lib/admin/savedCompanyViews";
import { cn } from "@/lib/utils";

/** «Le mie»: filtri, ordine e divisione in colonne salvati con un nome, in questo browser. */
export function VisteSalvate({ viste, params, etichetta = "Nome della vista aziende", onApri, onSalva, onElimina }: {
  etichetta?: string;
  viste: SavedCompanyView[]; params: URLSearchParams;
  onApri: (vista: SavedCompanyView) => void; onSalva: (nome: string) => void; onElimina: (nome: string) => void;
}) {
  const [aperto, setAperto] = useState(false);
  const [nome, setNome] = useState("");
  const attuale = impronta(params);
  const scelta = attuale ? viste.find(v => impronta(indirizzoVista(v)) === attuale) : undefined;
  const pulito = nome.trim();
  const salva = () => { if (!pulito || !attuale) return; onSalva(pulito); setNome(""); setAperto(false); };
  return (
    <Popover open={aperto} onOpenChange={setAperto}>
      <PopoverTrigger asChild>
        <button type="button" className={cn(PILLOLA, scelta ? SCELTA : NON_SCELTA)} title={scelta?.name} aria-label={scelta ? `Le mie viste, scelta: ${scelta.name}` : "Le mie viste"}>
          <Bookmark aria-hidden="true" className="h-3.5 w-3.5 text-blue-700 dark:text-blue-300" />
          <span>Le mie</span>
          <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 space-y-2 p-2">
        {viste.length > 0 && (
          <ul className="max-h-60 overflow-y-auto">
            {viste.map(v => (
              <li key={v.name} className={cn("flex items-center rounded", v === scelta ? "bg-blue-50 dark:bg-blue-950" : "hover:bg-muted")}>
                <button type="button" aria-current={v === scelta || undefined} onClick={() => { onApri(v); setAperto(false); }} className="min-w-0 flex-1 truncate rounded px-2 py-1.5 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{v.name}</button>
                <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" aria-label={`Rimuovi vista ${v.name}`} onClick={() => onElimina(v.name)}><X className="h-3.5 w-3.5" /></Button>
              </li>
            ))}
          </ul>
        )}
        {attuale ? (
          <form className={cn("flex gap-1.5", viste.length > 0 && "border-t pt-2")} onSubmit={e => { e.preventDefault(); salva(); }}>
            <Input value={nome} onChange={e => setNome(e.target.value)} maxLength={60} placeholder="Dai un nome alla vista" aria-label={etichetta} className="h-8 text-sm" />
            <Button type="submit" size="sm" className="h-8" disabled={!pulito}>{viste.some(v => v.name === pulito) ? "Aggiorna" : "Salva"}</Button>
          </form>
        ) : <p className="px-2 py-1 text-xs text-muted-foreground">Per salvare una vista, imposta prima una ricerca, un filtro o un ordine.</p>}
      </PopoverContent>
    </Popover>
  );
}
