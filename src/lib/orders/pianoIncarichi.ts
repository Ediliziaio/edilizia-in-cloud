import type { AmbitoLavoro, incarichiSottofasi, nuoviIncarichiDiretti } from "./previsionaleLavoro";

export function pianoIncarichi(ambiti: AmbitoLavoro[], periodo: { dal: string; al: string } | null,
  diretti: ReturnType<typeof nuoviIncarichiDiretti>["righe"], gruppi: ReturnType<typeof incarichiSottofasi>,
  squadre: string[], generali: string[]) {
  return {
    date: periodo ? ambiti.filter(a => a.faseId && (a.dal !== periodo.dal || a.al !== periodo.al))
      .map(a => ({ fase: a.faseId, voce: a.sottofaseId ?? null, prima_dal: a.dal ?? null, prima_al: a.al ?? null, ...periodo })) : [],
    diretti: diretti.map(r => ({ persona: r.persona, fase: r.ambito.faseId, ore: r.ore })),
    voci: gruppi.flatMap(g => g.sottofaseIds.map(voce => ({ voce, [g.tipo]: g.id }))),
    fasi: ambiti.filter(a => a.faseId && !a.voceId && !a.sottofaseId).map(a => a.faseId),
    squadre,
    generali: generali.map(squadra => ({ squadra, dal: periodo?.dal ?? null, al: periodo?.al ?? null })),
  };
}
