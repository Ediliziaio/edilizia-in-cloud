/** Un filtro delle dashboard: il bottone dice già cosa è scelto, l'elenco si apre sotto. */
import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

/** Fin qui l'elenco si legge con un'occhiata; oltre, serve poter scrivere un nome. */
const SENZA_RICERCA = 8;

export function FiltroMenu({ tutti, piu, voci, scelte, onCambia, unica, className }: {
  /** Cosa si legge senza filtro: «Tutti i commerciali». */
  tutti: string;
  /** Con più di una scelta: «3 commerciali». */
  piu?: (quante: number) => string;
  voci: ReadonlyArray<{ id: string; nome: string }>;
  scelte: readonly string[];
  onCambia: (scelte: string[]) => void;
  /** Una per volta: si tocca e si chiude. */
  unica?: boolean;
  className?: string;
}) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const [cerca, setCerca] = useState("");
  const attivo = scelte.length > 0;
  const etichetta = !attivo ? tutti : scelte.length === 1 ? voci.find((v) => v.id === scelte[0])?.nome ?? tutti : piu?.(scelte.length) ?? tutti;
  const cercato = cerca.trim().toLowerCase();
  const trovate = voci.filter((v) => v.nome.toLowerCase().includes(cercato));

  return (
    <Popover open={aperto} onOpenChange={(si) => { setAperto(si); setCerca(""); }}>
      <PopoverTrigger asChild>
        <Button variant={attivo ? "scelta" : "outline"} size="sm" className={cn("h-8 gap-1.5 px-2.5 text-xs", className)}>
          <span className="max-w-[9.5rem] truncate font-semibold">{etichetta}</span>
          <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 opacity-70" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 p-0">
        {voci.length > SENZA_RICERCA && (
          <div className="border-b p-2">
            <Input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={t("Cerca")} aria-label={t("Cerca")} className="h-8" />
          </div>
        )}
        <ul className="max-h-72 space-y-0.5 overflow-y-auto p-2">
          {trovate.map((v) => {
            const scelta = scelte.includes(v.id);
            const riga = "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted";
            return (
              <li key={v.id}>
                {unica ? (
                  <button type="button" aria-pressed={scelta} onClick={() => { onCambia(scelta ? [] : [v.id]); setAperto(false); }} className={cn(riga, "justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", scelta && "bg-muted font-semibold")}>
                    <span className="truncate">{v.nome}</span>
                    {scelta && <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                ) : (
                  <label className={riga}>
                    <Checkbox checked={scelta} onCheckedChange={() => onCambia(scelta ? scelte.filter((s) => s !== v.id) : [...scelte, v.id])} />
                    <span className="truncate">{v.nome}</span>
                  </label>
                )}
              </li>
            );
          })}
          {trovate.length === 0 && <li className="px-2 py-3 text-center text-xs text-muted-foreground">{t("Nessun risultato")}</li>}
        </ul>
        {attivo && (
          <div className="border-t p-1.5">
            <Button variant="ghost" size="sm" className="h-8 w-full text-xs" onClick={() => { onCambia([]); setAperto(false); }}>{t("Mostra tutti")}</Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
