/**
 * Le regole dell'area agenzia scritte per esteso, con le soglie vere (§8: «soglie e regole
 * trasparenti»). I numeri vengono dalle costanti che il calcolo usa davvero: se una soglia cambia
 * nel codice, cambia anche qui. Il test `agenziaRegole` controlla che ogni segnalazione abbia la sua regola.
 */
import { BASE_MINIMA } from "./storico";
import { SOGLIE } from "./segnalazioni";
import { titoloSeguito } from "./seguito";

export interface Regola {
  /** Per le segnalazioni: il tipo di problema (seconda parte dell'id). */
  id: string;
  gruppo: "Da verificare oggi" | "Obiettivi del mese" | "Confronti e report";
  nome: string;
  quando: string;
  perche: string;
  urgente: string | null;
  chi: string | null;
  /** L'attività che nasce da «Crea attività». */
  attivita: string | null;
}

const pct = (q: number) => `${Math.round(q * 100)}%`;
const att = (id: string) => titoloSeguito({ id: `x:${id}`, titolo: "" });

export const REGOLE: readonly Regola[] = [
  { id: "meta", gruppo: "Da verificare oggi", nome: "Collegamento Meta da rifare",
    quando: "Il collegamento Meta del cliente è scaduto, revocato, scollegato, in errore o da completare.",
    perche: "Viene prima di ogni giudizio sui numeri: con Meta fermo spesa e lead dei moduli possono mancare, e un calo sarebbe finto.",
    urgente: "Sempre.", chi: "Integrazioni", attivita: att("meta") },
  { id: "spesa-senza-lead", gruppo: "Da verificare oggi", nome: "Spesa attiva, nessun lead nel CRM",
    quando: `Nel periodo nessun lead è entrato nel CRM e la spesa è almeno il doppio del costo per lead obiettivo (o solito; ${SOGLIE.cplRiferimento} € se non c'è), mai sotto ${SOGLIE.spesaSenzaLeadMinima} €, dopo almeno ${SOGLIE.giorniSpesaSenzaLead} giorni di periodo.`,
    perche: "Si paga senza ricevere niente: quasi sempre un modulo scollegato o lead finiti altrove.",
    urgente: "Sempre.", chi: "Integrazioni", attivita: att("spesa-senza-lead") },
  { id: "senza-risposta", gruppo: "Da verificare oggi", nome: "Lead senza risposta",
    quando: "Almeno un lead degli ultimi 30 giorni non ha nessun tentativo registrato da 48 ore (o ha scritto e aspetta da 24), qualunque sia il periodo scelto: il primo del mese i lead di ieri non spariscono.",
    perche: "Un lead non richiamato è spesa buttata, e più passa il tempo meno risponde.",
    urgente: `Da ${SOGLIE.senzaRispostaGrave} lead in su.`, chi: "Call center", attivita: att("senza-risposta") },
  { id: "lenti", gruppo: "Da verificare oggi", nome: "Primo contatto lento",
    quando: `La mediana dal lead al primo tentativo di una persona supera ${SOGLIE.orePrimoContatto} ore, su almeno ${SOGLIE.baseMinima} lead. Non scatta se c'è già «lead senza risposta».`,
    perche: `Oltre ${SOGLIE.orePrimoContatto} ore il lead ha spesso già sentito un concorrente. La mediana non si fa trascinare da un lead richiamato dopo un mese; i messaggi automatici non contano come tentativo.`,
    urgente: null, chi: "Call center", attivita: att("lenti") },
  { id: "calo-lead", gruppo: "Da verificare oggi", nome: "Lead in calo",
    quando: `I lead sono scesi di più del ${pct(SOGLIE.calo)} rispetto al periodo prima, che ne aveva almeno ${SOGLIE.baseMinima}.`,
    perche: `Sotto il ${pct(SOGLIE.calo)} è oscillazione normale; su meno di ${SOGLIE.baseMinima} lead una percentuale non dice niente.`,
    urgente: null, chi: "Agenzia", attivita: att("calo-lead") },
  { id: "fermo", gruppo: "Da verificare oggi", nome: "Nessun lead da giorni",
    quando: `L'ultimo lead è arrivato ${SOGLIE.giorniSenzaLead} o più giorni fa, e nel periodo prima ne arrivavano.`,
    perche: "Un flusso che si interrompe di colpo è un guasto o una campagna spenta, non un calo.",
    urgente: "Se intanto c'è spesa.", chi: "Integrazioni se c'è spesa, Agenzia se no", attivita: att("fermo") },
  { id: "pochi-dati", gruppo: "Da verificare oggi", nome: "Pochi dati per giudicare",
    quando: `Meno di ${SOGLIE.baseMinima} lead in entrambi i periodi e nessuna spesa.`,
    perche: "Il cliente non si giudica: si dice soltanto che i dati sono pochi.",
    urgente: null, chi: null, attivita: null },

  { id: "obiettivo-budget", gruppo: "Obiettivi del mese", nome: "Spesa contro budget",
    quando: "Fuori: spesa oltre il budget. Attenzione: a questo passo si sfora di più del 10%, o resta non speso più del 20%.",
    perche: "La previsione tiene il passo dei giorni passati; nei primi 5 giorni del mese si aspetta, perché non dice niente.",
    urgente: "Quando il budget è già superato.", chi: "Agenzia", attivita: "Obiettivo spesa del mese" },
  { id: "obiettivo-conteggi", gruppo: "Obiettivi del mese", nome: "Lead e vendite contro obiettivo",
    quando: "Attenzione: a questo passo si arriva sotto l'80% dell'obiettivo. A mese chiuso: fuori sotto l'80%, attenzione fra 80% e 100%.",
    perche: "Un margine del 20% evita di segnalare mesi normali; i primi 5 giorni non contano.",
    urgente: "A mese chiuso sotto l'80%.", chi: "Agenzia", attivita: null },

  { id: "solito", gruppo: "Confronti e report", nome: "Rispetto al solito",
    quando: "Il periodo contro la media dei tre mesi (o tre settimane) prima; se il periodo è in corso, contro il ritmo giornaliero.",
    perche: `Sotto ${BASE_MINIMA} casi niente percentuale; colore solo oltre il 10%; la spesa non ha un verso buono e non si colora.`,
    urgente: null, chi: null, attivita: null },
  { id: "verifica", gruppo: "Confronti e report", nome: "Quando ricontrollare",
    quando: "Un'attività nata da una segnalazione scade domani se è urgente, fra tre giorni se no.",
    perche: "Una segnalazione con un'attività aperta e non scaduta scende in fondo: è già in carico. Se l'attività è in ritardo torna al suo posto.",
    urgente: null, chi: null, attivita: null },
  { id: "report", gruppo: "Confronti e report", nome: "Tre punti nel report al cliente",
    quando: "Le prime tre segnalazioni del cliente, con le stesse regole di «Da verificare oggi».",
    perche: "Al cliente si mostrano i punti più urgenti con chi li segue, non l'elenco completo.",
    urgente: null, chi: null, attivita: null },
];

export const GRUPPI_REGOLE = ["Da verificare oggi", "Obiettivi del mese", "Confronti e report"] as const;
