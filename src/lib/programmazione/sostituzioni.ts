import {
  aggiorna,
  proponiRiempimento,
  type Giornata,
  type Avviso,
} from "./giornata";

export function suggerisciCambio(
  input: Parameters<typeof proponiRiempimento>[0],
  avvisi: Avviso[],
) {
  // Se si accavallano solo perché manca un'ora di fine, prima si completa l'orario: non si cambia persona.
  const a = avvisi.find(
    (x) => x.tipo === "assente" || (x.tipo === "doppio_persona" && !x.presunto),
  );
  if (!a || !(a.tipo === "assente" || a.tipo === "doppio_persona")) return;
  const id = a.tipo === "assente" ? a.interventoId : a.interventi[1];
  const da = input.giornata.interventi.find((i) => i.id === id);
  const uscente = input.persone.find((p) => p.id === a.personaId);
  if (!da || !uscente || !da.persone.includes(uscente.id)) return;
  const rimasti = da.persone.filter((p) => p !== uscente.id);
  const necessarie = (da.richiede ?? []).filter(
    (k) =>
      !input.persone.some(
        (p) => rimasti.includes(p.id) && p.abilitazioni?.includes(k),
      ),
  );
  const candidati = input.persone.filter(
    (p) =>
      p.id !== uscente.id &&
      !p.daCompletare &&
      p.ruolo === uscente.ruolo &&
      necessarie.every((k) => p.abilitazioni?.includes(k)),
  );
  const obiettivo = { ...da, persone: rimasti, servono: rimasti.length + 3 };
  const altri = input.giornata.interventi
    .filter((i) => i.id !== id && i.persone.length)
    .map((i) => ({ ...i, servono: i.persone.length }));
  const opzioni = proponiRiempimento({
    ...input,
    persone: candidati,
    verificaTrasferimenti: true,
    giornata: { ...input.giornata, interventi: [obiettivo, ...altri] },
  })
    .filter((x) => x.interventoId === id)
    .map((x) => ({
      ...x,
      persona: candidati.find((p) => p.id === x.personaId)!,
    }));
  return { da, uscente, opzioni };
}
export function sostituisci(
  g: Giornata,
  cambio: NonNullable<ReturnType<typeof suggerisciCambio>>,
  id: string,
) {
  const { da, uscente, opzioni } = cambio;
  if (!g.interventi.includes(da) || !opzioni.some((o) => o.personaId === id))
    return g;
  return aggiorna(g, da.id, {
    persone: da.persone.map((p) => (p === uscente.id ? id : p)),
    capoId: da.capoId === uscente.id ? null : da.capoId,
  });
}
