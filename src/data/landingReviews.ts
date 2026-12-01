export interface LandingReview {
  id: number;
  quote: string;
  topic: string;
  /** Display pseudonym, not an asserted customer identity or company affiliation. */
  displayName: string;
}

/** Texts supplied by the site owner, 1 December 2026. No ratings were supplied. */
export const landingReviews: readonly LandingReview[] = [
  { id: 1, displayName: "Marco R.", topic: "DDT, fatture e margini", quote: "Ho scoperto Edilizia in Cloud sui social e ad oggi devo dire che ho migliorato parecchio la gestione dei DDT, delle fatture, della parte finanziaria e soprattutto il controllo dei margini sui singoli cantieri." },
  { id: 2, displayName: "Andrea B.", topic: "Un gestionale per l'edilizia", quote: "Ottimo gestionale, finalmente qualcosa di specifico per il nostro settore." },
  { id: 3, displayName: "Luca F.", topic: "Da Excel al gestionale", quote: "Siamo una piccola impresa di ristrutturazioni e prima avevamo praticamente tutto su Excel. Non vi dico il casino ogni volta che dovevamo fare i conti a fine cantiere. Adesso abbiamo una situazione molto più chiara." },
  { id: 4, displayName: "Paolo M.", topic: "Assistenza", quote: "Bravi ragazzi, sempre disponibili anche dopo l'acquisto." },
  { id: 5, displayName: "Roberto C.", topic: "Costi per cantiere", quote: "La funzione che preferisco è quella dei costi per cantiere. Prima pensavo di guadagnare determinate cifre, poi facendo bene i conti mi sono accorto che non era proprio così." },
  { id: 6, displayName: "Stefano G.", topic: "Esperienza d'uso", quote: "Sono cliente da qualche mese e mi trovo molto bene." },
  { id: 7, displayName: "Alessandro P.", topic: "La situazione dell'azienda", quote: "Cercavo da tempo un gestionale che facesse qualcosa in più rispetto alla semplice fatturazione. Con Edilizia in Cloud riesco a vedere i costi, gli incassi, le scadenze e soprattutto a capire come sta andando l'azienda." },
  { id: 8, displayName: "Davide S.", topic: "Collegamento con la banca", quote: "Molto comodo il collegamento con la banca." },
  { id: 9, displayName: "Francesco L.", topic: "Dalla demo all'utilizzo", quote: "Ho conosciuto questo programma tramite una pubblicità su Facebook. Inizialmente ero abbastanza titubante, anche perché ne avevo già provati altri. Dopo la dimostrazione ho deciso di provarlo e devo dire che mi ha sorpreso positivamente." },
  { id: 10, displayName: "Giorgio T.", topic: "Il valore del gestionale", quote: "Buon programma e prezzo onesto per quello che offre." },
  { id: 11, displayName: "Matteo V.", topic: "Serramenti e amministrazione", quote: "Abbiamo un'impresa di serramenti e finalmente siamo riusciti a mettere insieme la parte commerciale con quella amministrativa. Prima utilizzavamo diversi programmi e non comunicavano tra loro." },
  { id: 12, displayName: "Simone D.", topic: "Assistenza", quote: "Ottima esperienza anche con l'assistenza." },
  { id: 13, displayName: "Fabio N.", topic: "Preventivi e commesse", quote: "Lo utilizzo principalmente per fare preventivi, controllare le fatture dei fornitori e gestire le commesse. Ci sono tante altre funzioni che devo ancora provare." },
  { id: 14, displayName: "Massimo A.", topic: "Gestione dei DDT", quote: "La gestione dei DDT mi ha risolto un bel problema." },
  { id: 15, displayName: "Giovanni E.", topic: "Anche dal cantiere", quote: "Non sono uno che ama particolarmente i computer, faccio l'imprenditore edile da tanti anni e sono abituato a lavorare diversamente. Però devo ammettere che avere tutto sotto controllo anche quando sono in cantiere è una bella comodità." },
  { id: 16, displayName: "Enrico Z.", topic: "Aggiornamenti", quote: "Sempre in aggiornamento, ogni volta trovo qualche funzione nuova." },
  { id: 17, displayName: "Daniele O.", topic: "Margini dei lavori", quote: "Finalmente riesco a capire quali lavori mi fanno guadagnare e quali invece mi fanno perdere soldi. Per me già solo questa cosa vale il costo del gestionale." },
  { id: 18, displayName: "Claudio I.", topic: "Più cantieri aperti", quote: "Molto valido per chi ha più cantieri aperti." },
  { id: 19, displayName: "Michele U.", topic: "Tutto nello stesso programma", quote: "Abbiamo iniziato ad utilizzarlo principalmente per i preventivi, poi pian piano abbiamo spostato anche il resto della gestione aziendale. Comodo avere tutto nello stesso programma senza dover aprire mille cose diverse." },
  { id: 20, displayName: "Antonio S.", topic: "Esperienza d'uso", quote: "Molto soddisfatto, lo consiglierei sicuramente ad altri colleghi." },
  { id: 21, displayName: "Federico P.", topic: "Organizzazione dell'ufficio", quote: "In ufficio utilizzavamo diversi file per controllare i pagamenti, le fatture e le spese dei cantieri. Il problema era tenerli tutti aggiornati. Adesso lavoriamo molto meglio e soprattutto abbiamo meno confusione." },
  { id: 22, displayName: "Luigi R.", topic: "Lettura delle fatture", quote: "La lettura automatica delle fatture è veramente una bella funzione." },
  { id: 23, displayName: "Nicola L.", topic: "Avvio e assistenza", quote: "Ci vuole un po' di tempo per capire tutte le funzionalità perché il programma è veramente completo. Comunque i ragazzi dell'assistenza mi hanno seguito bene durante la fase iniziale." },
  { id: 24, displayName: "Vincenzo D.", topic: "Esperienza d'uso", quote: "Programma fatto bene, continuate così." },
  { id: 25, displayName: "Salvatore R.", topic: "Materiali e ristrutturazioni", quote: "Ho un'impresa che si occupa di ristrutturazioni chiavi in mano. Una delle difficoltà più grandi era capire quanto materiale veniva acquistato per ogni lavoro e quanto ci rimaneva realmente in tasca. Da quando abbiamo iniziato a registrare tutto nel gestionale abbiamo una visione molto più precisa." },
  { id: 26, displayName: "Pietro B.", topic: "Scadenze dei pagamenti", quote: "Ottima la possibilità di gestire le scadenze dei pagamenti." },
  { id: 27, displayName: "Carlo F.", topic: "Ascolto dei clienti", quote: "La cosa che apprezzo è che ascoltano anche le richieste dei clienti. Avevo segnalato alcune esigenze legate al nostro modo di lavorare e ho trovato persone disponibili al confronto." },
  { id: 28, displayName: "Riccardo M.", topic: "Controllo economico", quote: "Prima per sapere la situazione economica dell'azienda dovevo aspettare il commercialista. Adesso almeno riesco a farmi un'idea durante il mese e prendere delle decisioni prima che sia troppo tardi." },
  { id: 29, displayName: "Tommaso C.", topic: "Operai e rapportini", quote: "Molto utile anche per la gestione degli operai e dei rapportini giornalieri." },
  { id: 30, displayName: "Alberto G.", topic: "La gestione, nel suo insieme", quote: "Sinceramente non conoscevo Edilizia in Cloud, l'ho scoperto per caso guardando un video sui social. Quello che mi ha convinto è stato il fatto che non fosse il classico programma di fatturazione. Abbiamo iniziato inserendo i cantieri, poi le fatture, i DDT e collegato il conto corrente. Oggi riesco a controllare molto meglio le spese, i margini dei lavori e la situazione finanziaria dell'impresa. Devo ancora sfruttare tutte le funzionalità ma per il momento sono molto contento della scelta fatta." },
];
