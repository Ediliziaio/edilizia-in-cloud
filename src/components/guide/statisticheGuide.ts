import { createContext, useContext } from "react";

export const nomi = {
  passoLetto: "Passaggi mostrati",
  azioneOsservata: "Comandi usati durante la guida",
  esitoConfermato: "Risultati confermati dalla persona",
  ricerca: "Ricerche iniziate",
  apertura: "Guide aperte",
  destinazione: "Collegamenti seguiti",
  utile: "Giudizi positivi",
  nonUtile: "Giudizi negativi",
  canali: "Passaggi dalle guide all’assistenza",
  chat: "Aperture della chat con il team",
  ticket: "Ticket confermati",
  erroreTicket: "Tentativi di apertura ticket non confermati",
  richiamata: "Richiamate richieste",
} as const;

type Evento = keyof typeof nomi;
type Stato = { attivo: boolean; conteggi: Partial<Record<Evento, number>>; tempoFeedback: number };

// Una sola istanza in memoria per il contesto utente/azienda corrente.
// Nessun testo libero, percorso, identificativo, orario assoluto o elenco di eventi.
export function creaMetricheGuide() {
  let sessione = {};
  let stato: Stato = { attivo: true, conteggi: {}, tempoFeedback: 0 };
  const osservatori = new Set<() => void>();
  function aggiorna(nuovo: Stato) {
    stato = nuovo;
    osservatori.forEach(fn => fn());
  }
  return {
    sessione: () => sessione,
    leggi: () => stato,
    osserva(fn: () => void) {
      osservatori.add(fn);
      return () => { osservatori.delete(fn); };
    },
    attiva(attivo: boolean) {
      sessione = {};
      aggiorna({ attivo, conteggi: {}, tempoFeedback: 0 });
    },
    registra(evento: Evento, durata = 0) {
      if (!stato.attivo || !Object.hasOwn(nomi, evento)) return;
      const conteggi = { ...stato.conteggi, [evento]: (stato.conteggi[evento] ?? 0) + 1 };
      const tempo = (evento === "utile" || evento === "nonUtile") && Number.isFinite(durata) ? Math.max(0, durata) : 0;
      aggiorna({ ...stato, conteggi, tempoFeedback: stato.tempoFeedback + tempo });
    },
  };
}

export const ContestoStatistiche = createContext<ReturnType<typeof creaMetricheGuide> | null>(null);
export const useMetricheGuide = () => useContext(ContestoStatistiche);
