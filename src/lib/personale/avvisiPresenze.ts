/** Presenze: ciò che l'elenco delle giornate da solo non dice. Funzioni pure. */
import type { RigaMensile } from "./hrMensile";

export interface AssenzaScheda { id: string; hr_profilo_id: string; tipo: string; data_inizio: string; data_fine: string | null }
export interface AvvisoAssenza { id: string; nome: string; tipo: string; dal: string; al: string; risultaPresente: boolean }

const nomeDi = (r: RigaMensile) => `${r.persona.cognome} ${r.persona.nome}`.trim();

export function avvisiPresenze(righe: readonly RigaMensile[], assenze: readonly AssenzaScheda[], dal: string, al: string, oggi: string) {
  const perId = new Map(righe.map((r) => [r.persona.id, r]));
  const daScheda = assenze.flatMap((a): AvvisoAssenza[] => {
    const riga = perId.get(a.hr_profilo_id);
    const fine = a.data_fine ?? a.data_inizio;
    if (!riga || a.data_inizio > al || fine < dal) return [];
    const risultaPresente = [...riga.celle].some(([giorno, c]) =>
      giorno >= dal && giorno <= al && giorno >= a.data_inizio && giorno <= fine && c.giornata?.stato === "presente");
    return [{ id: a.id, nome: nomeDi(riga), tipo: a.tipo, dal: a.data_inizio, al: fine, risultaPresente }];
  });
  // Un giorno futuro è vuoto per tutti: si guarda solo ciò che è già passato.
  const fino = al < oggi ? al : oggi;
  const senzaGiornate = dal > oggi ? [] : righe.filter(({ persona: p, celle }) =>
    p.attivo && (!p.data_assunzione || p.data_assunzione <= fino) && (!p.data_cessazione || p.data_cessazione >= dal)
    && ![...celle].some(([giorno, c]) => giorno >= dal && giorno <= al && (c.giornata || c.oreCantiere.length || c.timbrature.length))).map(nomeDi);
  let timbrateSenzaOre = 0;
  for (const { celle } of righe) for (const [giorno, c] of celle)
    if (giorno >= dal && giorno <= al && c.timbrature.length && !c.giornata && !c.oreCantiere.length) timbrateSenzaOre++;
  return { daScheda, senzaGiornate, timbrateSenzaOre };
}
