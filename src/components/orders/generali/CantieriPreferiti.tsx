import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Star, X } from "lucide-react";

// Si salvano solo gli id. I nomi e la visibilità vengono sempre dalla mappa autorizzata.
function leggi(chiave: string): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(chiave) ?? "[]");
    return Array.isArray(ids) ? [...new Set(ids.filter((id): id is string => typeof id === "string"))] : [];
  } catch { return []; }
}

export function CantieriPreferiti({ nomi, profilo }: { nomi: Map<string, string>; profilo: string }) {
  return <Preferiti key={profilo} nomi={nomi} chiave={`ordini:preferiti:${profilo}`} />;
}

function Preferiti({ nomi, chiave }: { nomi: Map<string, string>; chiave: string }) {
  const [ids, setIds] = useState(() => leggi(chiave));
  const [modifica, setModifica] = useState(false);
  const [temporaneo, setTemporaneo] = useState(false);
  const visibili = ids.filter(id => nomi.has(id));
  function salva(nuovi: string[]) {
    setIds(nuovi);
    try { localStorage.setItem(chiave, JSON.stringify(nuovi)); setTemporaneo(false); }
    catch { setTemporaneo(true); }
  }
  return <nav aria-label="Cantieri preferiti" className="flex flex-wrap items-center gap-2 text-sm">
    <button type="button" className="inline-flex min-h-10 items-center gap-1 font-medium text-primary"
      aria-expanded={modifica} onClick={() => setModifica(!modifica)}>
      <Star className="size-4" />{modifica ? "Fine" : "Cantieri preferiti"}
    </button>
    {visibili.map((id, i) => <div key={id} className="flex max-w-full items-center rounded-md border bg-card">
      <Link to={`/azienda/ordini/${id}`} title={nomi.get(id)} className="max-w-56 truncate px-3 py-2.5 hover:underline">{nomi.get(id)}</Link>
      {modifica && <>
        {i > 0 && <button type="button" aria-label={`Sposta prima ${nomi.get(id)}`} className="p-3" onClick={() => {
          const nuovi = [...visibili];
          [nuovi[i - 1], nuovi[i]] = [nuovi[i], nuovi[i - 1]];
          salva(nuovi);
        }}><ArrowLeft className="size-4" /></button>}
        <button type="button" aria-label={`Rimuovi dai preferiti ${nomi.get(id)}`} className="p-3"
          onClick={() => salva(visibili.filter(x => x !== id))}><X className="size-4" /></button>
      </>}
    </div>)}
    {modifica && <>
      {visibili.length < nomi.size && <select aria-label="Aggiungi cantiere preferito" className="min-h-10 max-w-full rounded-md border bg-background px-2"
        value="" onChange={e => { if (e.target.value) salva([...visibili, e.target.value]); }}>
        <option value="">Aggiungi cantiere…</option>
        {[...nomi].filter(([id]) => !visibili.includes(id)).sort((a,b) => a[1].localeCompare(b[1], "it", { numeric:true }))
          .map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
      </select>}
      <span className="text-xs text-muted-foreground">Ordine personale su questo dispositivo</span>
    </>}
    {temporaneo && <span role="alert">Il browser non ha salvato le preferenze.</span>}
  </nav>;
}
