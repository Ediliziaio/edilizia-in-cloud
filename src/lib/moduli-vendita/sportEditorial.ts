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
      ["Come si gestiscono le varianti?", "Prima di procedere concordiamo costi e tempi delle modifiche. Una voce distinta chiarisce se la proposta comprende " + s.option + "."],
      ["Cosa si verifica alla consegna?", "Tra i riscontri da concordare figurano " + s.check + ". Eventuali collaudi richiedono un incarico specifico."],
      ["Come programmare la manutenzione?", "La frequenza dipende dalle ore di utilizzo e dalle indicazioni sui materiali. Nel piano di cura consideriamo " + s.care + "."],
    ],
    blocks: {
      comeFunziona: { title: "Le scelte *tecniche*", intro: "La scelta dipende dalle condizioni del sito e dalle ore di utilizzo previste. Questi sono i punti da chiarire prima di confermare la proposta.",
        items: [["Scelta principale", sentence(s.design)], ["Da valutare a parte", sentence(s.option)], ["Uso quotidiano", "Chi gestirà l’impianto e quanto tempo potrà dedicare alla manutenzione?"], ["Cura programmata", sentence(s.care)]], photo: photos.comeFunziona },
      compreso: { title: "Cosa è *compreso*", intro: scope, photo: photos.compreso,
        items: [["Quantità", "Per le opere a misura, ogni riga indica quantità, unità e prezzo unitario."], ["Prezzi a corpo", "Il prezzo copre le attività descritte nella singola voce. Eventuali aggiunte richiedono un accordo scritto."]],
        excluded: [["Salvo voce espressa", sentence(s.option)], ["Incarichi separati", "Omologazioni, certificazioni o collaudi ulteriori richiedono conferma."]] },
      protezione: { title: "Organizzazione e *sicurezza*", intro: "Prima di aprire il cantiere, individuiamo insieme al gestore le attività che possono proseguire nelle aree vicine.", photo: photos.protezione,
        items: [["Accessi", "Concordare i percorsi dei mezzi e delimitare le aree operative."], ["Attività sportive", "Separare gli utenti dal cantiere e programmare le eventuali sospensioni."], ["Materiali", "Individuare i depositi e proteggere le strutture esistenti."], ["Riapertura", "Concordare pulizia, rimozione delle delimitazioni e riconsegna delle aree."]] },
      controlli: { title: "Controlli di *qualità*", intro: "I riscontri si riferiscono alle lavorazioni concordate.", items: checks, photo: photos.controlli },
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
