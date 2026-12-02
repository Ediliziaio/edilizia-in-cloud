import { nuovoId, type Giornata, type Intervento } from "./giornata";

export interface TrascinamentoSettimana { giorno: string; interventoId: string; personaId: string }

/** Sposta soltanto la presenza operativa della persona trascinata. I colleghi
 * e le altre attività rimangono al loro posto; nessun incarico viene revocato. */
export function spostaPersonaSettimana(sorgente: Giornata, destinazione: Giornata, spostamento: TrascinamentoSettimana): [Giornata, Giornata] {
  if (sorgente.giorno !== spostamento.giorno || sorgente.giorno === destinazione.giorno) throw new Error("Scegli una giornata diversa.");
  const intervento = sorgente.interventi.find(i => i.id === spostamento.interventoId);
  if (!intervento?.persone.includes(spostamento.personaId)) throw new Error("La programmazione della persona è cambiata. Ricarica.");
  const stesso = (i: Intervento) => i.tipo === intervento.tipo && i.orderId === intervento.orderId && i.fonteId === intervento.fonteId
    && i.faseId === intervento.faseId && i.inizio === intervento.inizio && i.fine === intervento.fine && i.momento === intervento.momento
    && (i.orderId !== null || i.fonteId != null || i.titolo === intervento.titolo);
  const esistente = destinazione.interventi.find(stesso);
  const personaId = spostamento.personaId;
  const copia: Intervento = { ...intervento, id: nuovoId(), persone: [personaId], capoId: intervento.capoId === personaId ? personaId : null,
    // Il mezzo o la ditta non seguono automaticamente una singola persona.
    mezzi: [], esterni: [] };
  return [
    { ...sorgente, interventi: sorgente.interventi.map(i => i.id === intervento.id ? { ...i, persone: i.persone.filter(p => p !== personaId), capoId: i.capoId === personaId ? null : i.capoId } : i) },
    { ...destinazione, interventi: esistente ? destinazione.interventi.map(i => i.id === esistente.id ? { ...i, persone: [...new Set([...i.persone, personaId])] } : i) : [...destinazione.interventi, copia] },
  ];
}
