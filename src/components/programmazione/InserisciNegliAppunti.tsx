import { useRef, useState, type ElementType } from "react";
import { Search } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

type Voce = { id: string; nome: string; dettaglio?: string | null };

export function InserisciNegliAppunti({ titolo, icona: Icona, voci, inserisci }: {
  titolo: string;
  icona: ElementType;
  voci: () => Voce[];
  inserisci: (nome: string) => void;
}) {
  const [aperto, apri] = useState(false);
  const [filtro, cerca] = useState("");
  const scelto = useRef(false);
  const risultati = aperto ? voci().filter(v => v.nome &&
    [v.nome, v.dettaglio].join(" ").toLowerCase().includes(filtro.trim().toLowerCase())
  ) : [];
  function scegli(voce: Voce) {
    scelto.current = true;
    apri(false);
    inserisci(voce.nome);
  }
  return <Popover open={aperto} onOpenChange={v => {
    if (v) { cerca(""); scelto.current = false; }
    apri(v);
  }}>
    <PopoverTrigger asChild>
      <button type="button" aria-label={"Inserisci " + titolo.toLowerCase()} className="inline-flex items-center gap-1.5 rounded-md px-1.5 sm:px-2 py-2 text-xs font-medium text-slate-700 hover:bg-white data-[state=open]:bg-white data-[state=open]:text-orange-800">
        <Icona className="max-sm:hidden" size={15} aria-hidden="true" />{titolo}
      </button>
    </PopoverTrigger>
    <PopoverContent align="start" aria-label={titolo + " negli appunti"}
      className="w-72 max-w-[90vw] rounded-xl p-2"
      onCloseAutoFocus={e => { if (scelto.current) e.preventDefault(); }}>
      <label className="flex items-center gap-2 rounded-lg border px-2 focus-within:border-orange-400">
        <Search size={16} aria-hidden="true" className="text-slate-400" />
        <input aria-label={"Cerca " + titolo.toLowerCase()} placeholder="Cerca…" value={filtro}
          onChange={e => cerca(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && risultati.length === 1) {
              e.preventDefault();
              scegli(risultati[0]);
            }
          }}
          className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none" />
      </label>
      <div className="mt-1 max-h-52 overflow-y-auto">
        {risultati.slice(0, 40).map(v => <button key={v.id} type="button"
          className="block w-full rounded-md px-2 py-2 text-left text-sm hover:bg-orange-50 focus-visible:bg-orange-50"
          onClick={() => scegli(v)}>
          <span className="block break-words font-medium">{v.nome}</span>
          {v.dettaglio && <span className="block break-words text-xs text-slate-500">{v.dettaglio}</span>}
        </button>)}
        {!risultati.length && <p className="p-3 text-sm text-slate-500">Nessun risultato. Puoi scrivere direttamente nella nota.</p>}
        {risultati.length > 40 && <p className="p-2 text-xs text-slate-500">Affina la ricerca per vedere gli altri risultati.</p>}
      </div>
    </PopoverContent>
  </Popover>;
}
