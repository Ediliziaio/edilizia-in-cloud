import { Checkbox } from "@/components/ui/checkbox";
import { numero } from "@/components/admin/report-lead/dati";

/** «Scegli tutte», e poi quante sono scelte. */
export function SceltaTutte({ prese, libere, bloccata, scegli }: { prese: number; libere: number; bloccata: boolean; scegli: (tutte: boolean) => void }) {
  if (!libere) return null;
  return (
    <label className="flex cursor-pointer items-center gap-2 whitespace-nowrap">
      <Checkbox className="data-[state=indeterminate]:opacity-50" disabled={bloccata} checked={prese === libere ? true : prese ? "indeterminate" : false} onCheckedChange={() => scegli(prese !== libere)} />
      {prese ? numero(prese) + (prese === 1 ? " scelta" : " scelte") + " su " + numero(libere) : "Scegli tutte (" + numero(libere) + ")"}
    </label>
  );
}

/** Il nome con la casella davanti; chi non si può scegliere resta allineato. */
export function NomeConScelta({ libera, scelta, bloccata, etichetta, cambia, children }: { libera: boolean; scelta: boolean; bloccata: boolean; etichetta: string; cambia: (si: boolean) => void; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-2.5">
      {libera ? <Checkbox disabled={bloccata} checked={scelta} aria-label={"Scegli " + etichetta} onCheckedChange={(si) => cambia(si === true)} /> : <span aria-hidden="true" className="w-4 shrink-0" />}
      <span className="min-w-0 truncate">{children}</span>
    </span>
  );
}
