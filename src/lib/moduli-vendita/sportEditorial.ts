import { sports, sportPhoto, type SportId } from "./sportCatalog";
import type { TetEditorialContent, TetEditorialPair } from "./fullTettiFactory";

type Sport = typeof sports[number];
const sentence = (s: string) => s[0].toUpperCase() + s.slice(1) + ".";

// La matrice alimenta sia la libreria sia gli slot del PDF. Le prove dei lavori restano vuote.
export function sportPhotos(s: Sport) {
  return {
    cover: sportPhoto(s.cover), comeFunziona: sportPhoto(s.detail),
    protezione: sportPhoto(22), controlli: sportPhoto([15,16,17,18].includes(s.cover) ? 21 : [3,4,13].includes(s.cover) ? 23 : 53),
    compreso: sportPhoto([15,16,17].includes(s.cover) ? 51 : [7,8,11,12,13].includes(s.cover) ? 50 : 24), documenti: sportPhoto(25), diario: sportPhoto(26),
    pagina_chiSiamo: sportPhoto(20), pagina_percorso: sportPhoto([15,16,17].includes(s.cover) ? 23 : 51),
    pagina_tempi: sportPhoto(27), pagina_garanzie: sportPhoto(30),
    pagina_domande: sportPhoto(28), pagina_recensioni: sportPhoto(31),
    pagina_investimento: sportPhoto(19), pagina_chiusura: sportPhoto(29),
  };
}

const introduzioni: Record<SportId, string> = {
  "sport-calcio": "Il numero di allenamenti e partite previsti nella settimana orienta la scelta della superficie. Considera anche le fasce laterali e i percorsi tra campo e spogliatoi.",
  "sport-calcio-rinnovo": "Le aree davanti alle porte possono usurarsi più del resto del campo. Distingui gli interventi localizzati dal rinnovo del manto e dalle opere sugli strati sottostanti.",
  "sport-padel": "Per valutare lo spazio disponibile considera il campo, gli ingressi e il passaggio dei giocatori tra una partita e l’altra. Verifica quali opere sono previste intorno alla struttura.",
  "sport-padel-rinnovo": "La superficie di gioco, le pareti e le chiusure possono richiedere interventi in momenti diversi. Controlla quali elementi vengono mantenuti e per quanto tempo il campo resterà indisponibile.",
  "sport-tennis": "Frequenza d’uso e tempo disponibile per la manutenzione incidono sulla scelta della superficie. Considera anche lo spazio oltre le linee di gioco e gli accessi al campo.",
  "sport-tennis-rinnovo": "Le zone di fondo campo e quelle vicino alla rete possono mostrare segni diversi. Distingui il ripristino delle aree usurate dalla nuova finitura sull’intero campo.",
  "sport-basket": "Considera sia il campo segnato a terra sia lo spazio attorno ai canestri. La posizione dei sostegni e degli accessi incide sulla disposizione delle attrezzature.",
  "sport-basket-rinnovo": "Individua le zone più utilizzate sotto i canestri. Nel preventivo puoi distinguere le riprese del fondo dal rinnovo della superficie, delle linee e delle attrezzature.",
  "sport-polivalente": "Parti dalle discipline che si alterneranno sul campo. Colori delle linee, posizione delle attrezzature e spazio per riporle incidono sul passaggio da un’attività all’altra.",
  "sport-polivalente-rinnovo": "Prima di rifare le linee, considera quali attività rimangono in programma. Verifica se le nuove tracciature coincidono con i punti di fissaggio delle attrezzature esistenti.",
  "sport-atletica": "Il numero di corsie e le specialità previste definiscono le superfici interessate. Distingui l’anello di corsa dalle pedane e dalle altre aree dedicate agli allenamenti.",
  "sport-atletica-rinnovo": "Curve, rettilinei e zone di partenza possono presentare usure diverse. Controlla quali tratti richiedono un ripristino del fondo e dove si rinnova lo strato superficiale.",
  "sport-indoor": "Le attività previste nella palestra orientano la scelta della pavimentazione. Considera anche il passaggio delle attrezzature mobili e i raccordi con porte e locali adiacenti.",
  "sport-manutenzione": "Il calendario delle gare aiuta a individuare i periodi disponibili. Confronta gli interventi ricorrenti con le attività che richiedono la chiusura di una parte dell’impianto.",
  "sport-coperture": "Per valutare la copertura considera l’altezza libera sopra l’area di gioco e l’ingombro dei sostegni. Controlla quali accessi e percorsi rimangono disponibili lungo il perimetro.",
  "sport-illuminazione": "Individua le zone utilizzate la sera e gli orari delle attività. L’illuminazione del campo, delle tribune e dei percorsi di accesso può essere prevista in voci distinte.",
  "sport-recinzioni": "Una recinzione lungo il campo può avere tratti di altezze diverse. Individua le zone dietro le porte e gli accessi necessari per giocatori, pubblico e mezzi di manutenzione.",
  "sport-centro": "Segui il percorso di chi arriva al centro, dagli ingressi agli spogliatoi e ai campi. Questo aiuta a distinguere le opere comuni da quelle dedicate alle singole discipline.",
};

function edition(s: Sport): TetEditorialContent {
  const photos = sportPhotos(s);
  const journey: TetEditorialPair[] = [
    ["Analisi e sopralluogo", "Esaminiamo sul posto " + s.survey + "."],
    ["Scelte tecniche", "Confrontiamo le alternative con il gestore e riportiamo nel computo quella scelta."],
    ["Organizzazione e lavori", "Fissiamo le date di accesso dei mezzi e indichiamo quali aree resteranno chiuse."],
    ["Verifiche e consegna", "Esaminiamo insieme il lavoro finito e annotiamo eventuali interventi ancora da completare."],
  ];
  const checks: TetEditorialPair[] = [
    ["Prima dei lavori", "Confronto tra rilievo e progetto per " + s.survey + "."],
    ["Durante l’intervento", "Riscontro con le voci approvate per " + s.work + "."],
    ["Alla consegna", sentence(s.check)],
    ["Gestione successiva", sentence(s.care)],
  ];
  const scope = "Sono comprese soltanto le voci del piano dei lavori, nelle quantità indicate. Le immagini illustrano possibili soluzioni.";
  return {
    title: s.hero, eyebrow: s.name, subtitle: s.subtitle, cover: photos.cover,
    images: Object.entries(photos).slice(1).map(([name,url]) => ({ name: s.name + " · " + name.replace("pagina_", ""), url })),
    needs: [["Il punto di partenza", sentence(s.survey)], ["Le scelte da fare", sentence(s.design)]],
    solution: [["Intervento proposto", sentence(s.work)], ["Risultato da verificare", sentence(s.check)]],
    usp: checks.slice(1), journey,
    schedule: [["Rilievo", sentence(s.survey)], ["Preparazione", sentence(s.design)], ["Esecuzione", sentence(s.work)], ["Consegna", sentence(s.check)]],
    guarantees: [
      ["Materiali", "Per i prodotti forniti valgono le condizioni applicabili riportate nelle relative schede."],
      ["Intervento", "Per posa e lavorazioni si rimanda alle condizioni della proposta e alle garanzie di legge."],
      ["Cura nel tempo", sentence(s.care)],
    ],
    faq: [
      [s.question, s.answer],
      ["Cosa portare al sopralluogo?", "Se disponibili, portate una planimetria, il calendario delle attività e le schede dei materiali già presenti."],
      ["Quando si può riprendere l’attività?", "Prima di riaprire le prenotazioni, concordate con il referente dei lavori la data di riconsegna e gli eventuali tempi di attesa indicati dai produttori."],
      ["Come si gestiscono i lavori extra?", "Prima di procedere concordiamo costi e tempi delle modifiche. Una voce distinta chiarisce se la proposta comprende " + s.option + "."],
      ["Cosa si verifica alla consegna?", "Tra i riscontri da concordare figurano " + s.check + ". Eventuali collaudi richiedono un incarico specifico."],
      ["Come programmare la manutenzione?", "La frequenza dipende dalle ore di utilizzo e dalle indicazioni sui materiali. Nel piano di cura consideriamo " + s.care + "."],
    ],
    blocks: {
      comeFunziona: { title: "Le scelte *tecniche*", intro: introduzioni[s.id],
        items: [["Scelta principale", sentence(s.design)], ["Da valutare a parte", sentence(s.option)], ["Uso quotidiano", "Chi gestirà l’impianto e quanto tempo potrà dedicare alla manutenzione?"], ["Cura programmata", sentence(s.care)]], photo: photos.comeFunziona },
      compreso: { title: "Cosa è *compreso*", intro: scope, photo: photos.compreso,
        items: [["Quantità", "Per le opere a misura, ogni riga indica quantità, unità e prezzo unitario."], ["Prezzi a corpo", "Il prezzo copre le attività descritte nella singola voce. Eventuali aggiunte richiedono un accordo scritto."]],
        excluded: [["Salvo voce espressa", sentence(s.option)], ["Incarichi separati", "Omologazioni, certificazioni o collaudi ulteriori richiedono conferma."]] },
      protezione: { title: "Organizzazione e *sicurezza*", intro: "Prima di aprire il cantiere, individuiamo insieme al gestore le attività che possono proseguire nelle aree vicine.", photo: photos.protezione,
        items: [["Accessi", "Concordare i percorsi dei mezzi e delimitare le aree operative."], ["Attività sportive", "Separare gli utenti dal cantiere e programmare le eventuali sospensioni."], ["Materiali", "Individuare i depositi e proteggere le strutture esistenti."], ["Riapertura", "Concordare pulizia, rimozione delle delimitazioni e riconsegna delle aree."]] },
      controlli: { title: "Controlli di *qualità*", intro: "I controlli riguardano le lavorazioni indicate nel preventivo.", items: checks, photo: photos.controlli },
      documenti: { title: "Documenti *di consegna*", intro: "Il fascicolo dipende dalle opere eseguite e dagli incarichi previsti.", photo: photos.documenti,
        items: [["Schede e istruzioni", "Documentazione tecnica dei materiali e indicazioni per la gestione."], ["Foto e verifiche", sentence(s.check) + " Eventuali foto e verbali secondo l’offerta."], ["Attestazioni", "Dichiarazioni e certificazioni solo ove applicabili e previste."]] },
      diario: { title: "Il diario *fotografico*", intro: "Le immagini di esempio illustrano il metodo. Se è previsto un resoconto fotografico, concordiamo le riprese con il gestore.", items: [
        ["Prima", "Vista generale dell’area e dettaglio delle parti da conservare."],
        ["Durante", "Passaggi che resteranno nascosti dopo la posa o il montaggio."],
        ["Dopo", "Vista dalla stessa posizione iniziale per confrontare il risultato."],
      ], photo: photos.diario },
    },
  };
}

export const sportContent = Object.fromEntries(sports.map(s => [s.id, edition(s)])) as Record<SportId, TetEditorialContent>;
