import { useMemo } from "react";
import { useCostoDaCedolini } from "@/hooks/useCostoDaCedolini";
import type { useCostoPrevistoCommessa } from "@/hooks/useCostoPrevistoCommessa";
import { costoDaCedolini } from "@/lib/orders/costoDaCedolini";
import { residuoManodopera } from "@/lib/orders/proiezioneManodopera";

export function useConfrontoPaghe(ordine: string, piano: ReturnType<typeof useCostoPrevistoCommessa>, chiusa: boolean) {
  const {allAssignments,phases} = piano.fonti ?? {};
  const r = useMemo(() => residuoManodopera(allAssignments ?? [], phases ?? [], piano.pianiManodopera, chiusa),
    [allAssignments,phases,piano.pianiManodopera,chiusa]);
  const ids = r.persone.map(p => p.id);
  const dati = useCostoDaCedolini(ordine,ids,piano.riconciliaPaghe && r.fatte > 0);
  const confronto = useMemo(() => piano.riconciliaPaghe && dati.data && !dati.isError && r.fatte > 0
    ? costoDaCedolini({persone:r.persone, ...dati.data}) : null,[piano.riconciliaPaghe,dati.data,dati.isError,r]);
  return {r,dati,confronto};
}
