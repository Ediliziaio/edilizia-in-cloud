import { useState } from "react";
import { ArrowDown, ArrowUp, ListOrdered } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

type Elemento = { id: string; name: string };
type Lista = readonly Elemento[];

function Posizione({ elenco, indice, salva, occupato }: {
  elenco: Lista; indice: number; salva: (ids: string[]) => void; occupato: boolean;
}) {
  const [scelta, setScelta] = useState(false);
  const nome = elenco[indice].name;
  function sposta(destinazione: number) {

    if (occupato || destinazione === indice || destinazione < 0 || destinazione >= elenco.length) return;
    const ids = elenco.map(e => e.id);
    ids.splice(destinazione, 0, ...ids.splice(indice, 1));
    salva(ids);
  }
  return <div className="flex items-center gap-1">
    <select aria-label={`Posizione di ${nome}`} className="h-8 rounded border bg-background px-1 text-sm tabular-nums"
      disabled={occupato || elenco.length < 2} value={indice} onPointerDown={() => setScelta(true)} onFocus={() => setScelta(true)}
      onBlur={() => setScelta(false)} onChange={e => sposta(Number(e.target.value))}>
      {scelta ? elenco.map((e, i) => <option key={e.id} value={i}>{i + 1}</option>) : <option value={indice}>{indice + 1}</option>}
    </select>
    {([-1, 1] as const).map(d => {
      const Icona = d < 0 ? ArrowUp : ArrowDown;
      return <Button key={d} type="button" className="size-8" variant="ghost" size="icon"
        aria-label={`Sposta ${d < 0 ? "su" : "giù"} ${nome}`} disabled={occupato || !elenco[indice + d]}
        onClick={() => sposta(indice + d)}><Icona className="size-4" /></Button>;
    })}
  </div>;
}

export function RiordinaLavorazioni({ fasi, sottofasi, salvaFasi, salvaVoci, occupato, aperto, onAperto }: {
  fasi: Lista; sottofasi: ReadonlyMap<string, Lista>; salvaFasi: (ids: string[]) => void;
  salvaVoci: (ids: string[]) => void; occupato: boolean;
  /** Aperta da un menu: il pulsante suo non serve. */
  aperto?: boolean; onAperto?: (v: boolean) => void;
}) {
  return <Dialog open={aperto} onOpenChange={onAperto}>
    {!onAperto && <DialogTrigger asChild><Button type="button" size="sm" variant="outline" className="h-8 text-xs"><ListOrdered className="size-4" />Riordina</Button></DialogTrigger>}
    <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Riordina fasi e sottofasi</DialogTitle>
        <DialogDescription>Scegli la posizione o usa le frecce. Ogni spostamento viene salvato subito. Le date già assegnate restano invariate.</DialogDescription>
      </DialogHeader>
      {occupato && <p role="status" className="text-sm text-muted-foreground">Salvataggio ordine…</p>}
      <div className="min-h-0 divide-y overflow-y-auto" aria-busy={occupato}>
        {fasi.map((f, i) => {
          const voci = sottofasi.get(f.id) ?? [];
          return <div key={f.id}>
            <div className="flex items-center justify-between gap-2 rounded bg-muted p-2">
              <strong className="min-w-0 break-words text-sm">{f.name}</strong>
              <Posizione elenco={fasi} indice={i} salva={salvaFasi} occupato={occupato} />
            </div>
            {!!voci.length && <details className="ml-4 border-l pl-3">
              <summary className="cursor-pointer py-2 text-sm text-primary">{voci.length} {voci.length === 1 ? "sottofase" : "sottofasi"}</summary>
              {voci.map((v, j) => <div key={v.id} className="flex items-center justify-between gap-2 border-t py-1 pr-2 text-xs">
                <span className="min-w-0 break-words">{v.name}</span>
                <Posizione elenco={voci} indice={j} salva={salvaVoci} occupato={occupato} />
              </div>)}
            </details>}
          </div>;
        })}
      </div>
    </DialogContent>
  </Dialog>;
}
