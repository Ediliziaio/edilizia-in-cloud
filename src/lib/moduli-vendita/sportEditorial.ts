import { sports, sportPhoto, type SportId } from "./sportCatalog";
import type { TetEditorialContent, TetEditorialPair } from "./fullTettiFactory";

type Sport = typeof sports[number];
const sentence = (s: string) => s[0].toUpperCase() + s.slice(1) + ".";

// La matrice alimenta sia la libreria sia gli slot del PDF. Le prove dei lavori restano vuote.
export function sportPhotos(s: Sport) {
  return {
    cover: sportPhoto(s.cover), comeFunziona: sportPhoto(s.detail),
    protezione: sportPhoto(22), controlli: sportPhoto([15,16,17,18].includes(s.cover) ? 21 : 53),
    compreso: sportPhoto(24), documenti: sportPhoto(25), diario: sportPhoto(26),
    pagina_chiSiamo: sportPhoto(20), pagina_percorso: sportPhoto(51),
    pagina_tempi: sportPhoto(27), pagina_garanzie: sportPhoto(30),
    pagina_domande: sportPhoto(28), pagina_recensioni: sportPhoto(31),
    pagina_investimento: sportPhoto(19), pagina_chiusura: sportPhoto(29),
  };
}

function edition(s: Sport): TetEditorialContent {
  const photos = sportPhotos(s);
  const journey: TetEditorialPair[] = [
    ["Analisi e sopralluogo", "Il rilievo si concentra su " + s.survey + "."],
    ["Scelte tecniche", "Il punto da definire con il gestore riguarda " + s.design + "."],
    ["Organizzazione e lavori", "La fase operativa riguarda " + s.work + "."],
    ["Verifiche e consegna", "Prima della riapertura valutiamo " + s.check + "."],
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
    needs: journey.slice(0,2), solution: journey.slice(2), usp: checks.slice(1), journey,
    schedule: [["Rilievo", sentence(s.survey)], ["Preparazione", sentence(s.design)], ["Esecuzione", sentence(s.work)], ["Consegna", sentence(s.check)]],
    guarantees: [
      ["Materiali", "Per i prodotti forniti valgono le condizioni applicabili riportate nelle relative schede."],
      ["Intervento", "Per posa e lavorazioni si rimanda alle condizioni della proposta e alle garanzie di legge."],
      ["Cura nel tempo", sentence(s.care)],
    ],
    faq: [
      ["Cosa occorre rilevare sul posto?", "Per definire il progetto servono informazioni su " + s.survey + "."],
      ["Come si sceglie la soluzione?", "Confrontiamo uso previsto e condizioni del sito per definire " + s.design + "."],
      ["Quando si può riprendere l’attività?", "Il calendario dipende dai tempi necessari per " + s.work + ". La riapertura va concordata con il gestore."],
      ["Quali extra vanno verificati?", "Per " + s.option + " serve una voce espressa. Le variazioni si concordano prima dei lavori."],
      ["Cosa si verifica alla consegna?", "Tra i riscontri da concordare figurano " + s.check + ". Eventuali collaudi richiedono un incarico specifico."],
      ["Come programmare la manutenzione?", "Nel piano di gestione va valutata questa attività in base all’uso effettivo. " + sentence(s.care)],
    ],
    blocks: {
      comeFunziona: { title: "Le scelte *tecniche*", intro: s.subtitle, items: journey, photo: photos.comeFunziona },
      compreso: { title: "Cosa è *compreso*", intro: scope, photo: photos.compreso,
        items: [["Preparazione da verificare", sentence(s.design)], ["Opere da confrontare con il computo", sentence(s.work)]],
        excluded: [["Salvo voce espressa", sentence(s.option)], ["Incarichi separati", "Omologazioni, certificazioni o collaudi ulteriori richiedono conferma."]] },
      protezione: { title: "Organizzazione e *sicurezza*", intro: "Con il gestore si definiscono i periodi di fermo per " + s.work + ".", photo: photos.protezione,
        items: [["Accessi", "Concordare i percorsi dei mezzi e delimitare le aree operative."], ["Attività sportive", "Separare gli utenti dal cantiere e programmare le eventuali sospensioni."], ["Materiali", "Individuare i depositi e proteggere le strutture esistenti."], ["Riapertura", "Concordare pulizia, rimozione delle delimitazioni e riconsegna delle aree."]] },
      controlli: { title: "Controlli di *qualità*", intro: "I riscontri si riferiscono alle lavorazioni concordate.", items: checks, photo: photos.controlli },
      documenti: { title: "Documenti *di consegna*", intro: "Il fascicolo dipende dalle opere eseguite e dagli incarichi previsti.", photo: photos.documenti,
        items: [["Schede e istruzioni", "Documentazione tecnica dei materiali e indicazioni per la gestione."], ["Foto e verifiche", sentence(s.check) + " Eventuali foto e verbali secondo l’offerta."], ["Attestazioni", "Dichiarazioni e certificazioni solo ove applicabili e previste."]] },
      diario: { title: "Il diario *fotografico*", intro: "Fasi da documentare se previste. La foto di serie ha valore illustrativo.", items: checks.slice(0,3), photo: photos.diario },
    },
  };
}

export const sportContent = Object.fromEntries(sports.map(s => [s.id, edition(s)])) as Record<SportId, TetEditorialContent>;
