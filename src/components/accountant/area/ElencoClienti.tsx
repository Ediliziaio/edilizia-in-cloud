/** Scelta di uno o più clienti, con ricerca. */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { contieneParole, type ClienteStudio } from "@/lib/commercialista/clientiStudio";
import { CercaStudio } from "./comuni";

export function ElencoClienti({ clienti, scelti, onChange, alto = "max-h-48" }: { clienti: ClienteStudio[]; scelti: ReadonlySet<string>; onChange: (s: ReadonlySet<string>) => void; alto?: string }) {
  const [cerca, setCerca] = useState("");
  const visti = clienti.filter((c) => contieneParole(cerca, c.nome, c.piva, c.citta));
  const tutti = visti.length > 0 && visti.every((c) => scelti.has(c.company_id));
  const cambia = (ids: string[], dentro: boolean) => { const s = new Set(scelti); for (const id of ids) if (dentro) s.add(id); else s.delete(id); onChange(s); };
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-sm font-medium">Clienti ({scelti.size} di {clienti.length})</legend>
      <div className="flex flex-wrap items-center gap-2">
        <CercaStudio etichetta="Cerca cliente" valore={cerca} onChange={setCerca} />
        <Button type="button" size="sm" variant="outline" className="h-9" disabled={visti.length === 0} onClick={() => cambia(visti.map((c) => c.company_id), !tutti)}>{tutti ? "Togli tutti" : "Scegli tutti"}</Button>
      </div>
      <ul className={`mt-2 divide-y overflow-y-auto rounded-md border ${alto}`}>
        {visti.length === 0 && <li className="p-3 text-sm text-muted-foreground">Nessun cliente con questo nome.</li>}
        {visti.map((c) => <li key={c.company_id}><label className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm hover:bg-muted/50"><input type="checkbox" className="size-4 shrink-0" checked={scelti.has(c.company_id)} onChange={(e) => cambia([c.company_id], e.target.checked)} /><span className="min-w-0 break-words">{c.nome}</span></label></li>)}
      </ul>
    </fieldset>
  );
}
