import { useState } from "react";
import { Percent } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { percentualeListino, prezzoScontato } from "@/lib/appalto/listinoExcel";

const euro = new Intl.NumberFormat("it-IT", {style:"currency", currency:"EUR", maximumFractionDigits:4});

export function ScontoRigaRendiconto({ prezzo, applica }: { prezzo: number; applica: (netto: number, mostraPct?: number) => void }) {
  const tr = useT();
  const [aperto, apri] = useState(false);
  const [testo, scrivi] = useState("");
  const [mostra, setMostra] = useState(false);
  const pct = percentualeListino(testo);
  const netto = pct == null ? null : prezzoScontato(prezzo, pct);
  const nonValido = netto == null || netto <= 0 || (pct !== 0 && netto >= prezzo);
  return (
    <Popover open={aperto} onOpenChange={v => { apri(v); scrivi(""); setMostra(false); }}>
      <PopoverTrigger asChild>
        <button type="button" className="rounded p-1.5 text-muted-foreground hover:bg-muted" aria-label={tr("Applica sconto")} title={tr("Applica sconto")}>
          <Percent className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="grid w-64 gap-3 text-sm">
        <div className="flex justify-between">{tr("Prezzo")} <strong>{euro.format(prezzo)}</strong></div>
        <label className="flex items-center justify-between">{tr("Sconto %")}
          <input className="w-24 rounded border bg-background p-1.5 text-right" inputMode="decimal" placeholder="0"
            value={testo} aria-invalid={nonValido} onChange={e => scrivi(e.target.value)} />
        </label>
        <div aria-live="polite" className="flex justify-between">{tr("Prezzo netto")}
          {nonValido || netto == null ? <span role="alert" className="text-destructive">0 &lt; % &lt; 100</span> : <strong>{euro.format(netto)}</strong>}
        </div>
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={mostra} onChange={e => setMostra(e.target.checked)} />
          {tr("Mostra nel PDF")}
        </label>
        <Button type="button" size="sm" disabled={netto == null || netto >= prezzo || netto <= 0}
          onClick={() => { if (netto != null && netto > 0 && netto < prezzo) { if (mostra && pct != null) applica(netto, pct); else applica(netto); apri(false); } }}>
          {tr("Applica sconto")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
