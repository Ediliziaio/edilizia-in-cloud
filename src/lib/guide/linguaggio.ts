/**
 * Il vocabolario delle guide: come parla il cliente → come si chiama nel gestionale.
 *
 * Ogni concetto raccoglie i modi di dire la stessa cosa. Vale nei due versi: se la domanda e la guida contengono
 * anche solo due espressioni diverse dello stesso concetto, si trovano. Per insegnare una parola nuova basta
 * aggiungerla qui: le prove in ricercaGuide.test.ts dicono se peggiora qualcos'altro.
 *
 * Le espressioni si scrivono senza accenti e al singolare o al plurale indifferentemente (le desinenze cadono).
 */
export interface Concetto {
  id: string; frasi: string[];
  /** Racconta già un problema preciso: da solo basta per rispondere, senza chiedere altro. */
  fatto?: true;
  /** Dice dove o con cosa, non che cosa: conta poco («dal telefono»). */
  contorno?: true;
}

export const CONCETTI: Concetto[] = [
  // Chi non ha ancora capito come si usa: vuole la mappa, non il singolo comando.
  { id: "funziona", frasi: ["come funziona", "come funzionano", "come si usa", "come si usano", "non ho capito", "spiegami", "a cosa serve", "a cosa servono", "che cos e", "cos e", "da dove parto", "da dove comincio", "sono nuovo"] },
  // ── Soldi e fatture
  { id: "fattura", frasi: ["fattura", "fatturazione", "fatturare", "parcella"] },
  { id: "cliente", contorno: true, frasi: ["cliente", "committente"] },
  { id: "fornitore", frasi: ["fornitore", "fornitori", "grossista", "grossisti", "rivenditore"] },
  { id: "scarto", fatto: true, frasi: ["scartata", "scarto", "rifiutata", "respinta", "tornata indietro", "non accettata", "non e stata accettata", "non viene accettata", "non ha accettato", "non accetta", "bocciata", "errore sdi", "non passa", "non passata", "non e passata allo sdi", "non e passata", "mi da errore la fattura", "notifica di scarto"] },
  { id: "notacredito", frasi: ["nota di credito", "note di credito", "nota credito", "stornare", "storno", "stornata", "merce resa", "mi ha reso", "ha reso il materiale", "ha restituito", "fargli la nota", "annullare una fattura", "annullare la fattura", "annullo la fattura", "annullo una fattura", "fattura gia inviata sbagliata"] },
  { id: "dacredito", fatto: true, frasi: ["insoluto", "moroso", "morosi", "insoluti", "crediti scaduti", "rata non pagata", "non mi paga", "mi paga da", "non paga da", "non mi ha pagato", "non ha pagato", "non hanno pagato", "non ha ancora pagato", "non hanno ancora pagato", "non mi hanno pagato", "non paga", "non pagano", "non pagata", "non e stata pagata", "non ancora pagata", "chi mi deve", "mi deve", "mi devono", "deve ancora", "devono ancora", "deve dei soldi", "devono dei soldi", "da incassare", "crediti clienti", "insoluto", "moroso", "in ritardo con i pagamenti", "in ritardo a pagare", "quanto devo incassare", "devo incassare", "devo prendere", "soldi fuori", "fatture scoperte", "non ha saldato", "chi deve pagare"] },
  { id: "sollecito", fatto: true, frasi: ["ricordare al cliente", "sollecito", "sollecitare", "sollecito di pagamento", "ricordare al cliente di pagare", "ricordare di pagare", "farmi pagare", "farsi pagare", "recuperare i soldi"] },
  { id: "incasso", frasi: ["soldi sul conto", "accreditato", "assegno dal cliente", "incasso", "incassare", "incassata", "registrare un incasso", "mi ha pagato", "ha pagato", "hanno pagato", "fatto un bonifico", "ricevuto un bonifico", "arrivato un bonifico", "arrivato il bonifico", "bonifico di un cliente", "bonifico del cliente", "l hanno pagata", "ha saldato", "e pagata", "e stata pagata", "segnare pagata", "segna pagata", "segnare come pagata", "pagamento di un cliente", "pagamento del cliente", "pagamento cliente", "arrivato il bonifico", "arrivati i soldi", "ha saldato", "bonifico ricevuto", "ricevuto un bonifico", "ricevuto il bonifico", "ho preso i soldi"] },
  { id: "acconto", frasi: ["chiedere un acconto", "acconto", "anticipo", "caparra", "una parte", "solo una parte", "pagato meta", "la meta", "pagamento parziale", "mezza fattura", "meta fattura"] },
  { id: "dapagare", frasi: ["quanto gli liquido", "liquidare la ditta", "manca da pagare", "devo pagare", "quanto devo", "da pagare", "pagare i fornitori", "pagare un fornitore", "pagare il fornitore", "pagamento di un fornitore", "pagamento fornitore", "pagato un fornitore", "pagato il fornitore", "ho pagato"] },
  { id: "invio", frasi: ["inviare", "invio", "inviata", "mandare", "mando", "mandata", "spedire", "spedisco", "trasmettere", "emettere", "emetto"] },
  { id: "sdi", frasi: ["sdi", "agenzia delle entrate", "fattura elettronica", "fatturazione elettronica", "cassetto fiscale", "sistema di interscambio"] },
  { id: "nonricevuta", fatto: true, frasi: ["non ha ricevuto", "non ha ricevuto la fattura", "non gli e arrivata", "non e arrivata", "non trova la fattura", "non vede la fattura", "non la riceve", "non mi arrivano", "non arrivano", "non arriva"] },
  { id: "passiva", frasi: ["fattura ricevuta", "fatture ricevute", "fattura fornitore", "fattura di un fornitore", "fattura del fornitore", "fatture dei fornitori", "fatture fornitori", "fattura passiva", "fatture passive", "fattura di acquisto", "fatture d acquisto", "fattura che ho ricevuto"] },
  { id: "ritenuta", frasi: ["ritenuta", "ritenute", "ritenuta d acconto", "trattenuta", "trattenute", "ritenuta a garanzia", "ritenute di garanzia"] },
  { id: "parlante", frasi: ["bonifico parlante", "bonus casa", "bonifico per detrazione", "trattenuto l 11", "11 per cento", "arrivato meno"] },
  { id: "ivaaliquota", frasi: ["aliquota", "iva a 10", "iva 10", "iva a 22", "iva 22", "iva a 4", "iva 4", "iva agevolata", "10 per cento", "iva al 10", "iva al 22", "22 per cento", "cambiare iva", "cambiare l iva", "iva sbagliata", "reverse charge", "inversione contabile", "senza iva", "esente iva"] },
  { id: "primanota", frasi: ["prima nota"] },
  { id: "ddt", frasi: ["ddt", "bolla", "bolle", "bolla di consegna", "documento di trasporto", "bolla di accompagnamento", "documento di consegna"] },
  { id: "proforma", frasi: ["pro forma", "proforma", "preavviso di fattura", "preavviso", "fattura di prova"] },
  { id: "bozza", frasi: ["bozza", "non ancora inviata", "ancora da inviare", "prima di inviarla"] },
  { id: "scadenza", frasi: ["scadenza", "scade", "scadono", "scaduta", "scadenzario", "termine di pagamento"] },
  { id: "banca", frasi: ["banca", "conto corrente", "estratto conto", "movimenti bancari", "home banking", "disconnettere il conto", "collegare il conto", "collego il conto", "conto della banca"] },
  { id: "commercialista", frasi: ["commercialista", "ragioniere", "consulente fiscale", "studio contabile"] },
  { id: "numerofattura", frasi: ["numero di fattura", "numero fattura", "numero della fattura", "numerazione", "prossimo numero", "saltato un numero"] },
  { id: "margine", frasi: ["margine", "marginalita", "guadagno", "guadagnare", "quanto guadagno", "ci sto guadagnando", "ci sto perdendo", "ci perdo", "utile", "in perdita", "quanto mi resta", "rendimento", "quanto ho speso", "quanto sto spendendo", "quanto mi costa davvero", "quanto mi sta costando", "costa davvero", "costi veri"] },
  { id: "costo", frasi: ["costo", "spesa", "spese", "quanto costa"] },
  // ── Persone
  { id: "operaio", frasi: ["i ragazzi", "gli uomini", "squadra", "maestranze", "operaio", "operai", "dipendente", "dipendenti", "lavoratore", "muratore", "posatore", "ragazzi in cantiere", "personale", "manovale"] },
  { id: "capocantiere", frasi: ["capocantiere", "capo cantiere", "caposquadra", "capo squadra"] },
  { id: "ore", frasi: ["ho staccato", "ha staccato", "quando stacco", "quando ho iniziato", "cinque ore", "ore dichiarate", "staccato", "uscita e entrata", "straordinari", "dimenticato di uscire", "dimenticato di entrare", "dimenticata di uscire", "dimenticato di timbrare", "entrata e uscita", "ore lavorate", "ore degli operai", "ore di lavoro", "segnare le ore", "inserisco le ore", "inserire le ore", "mettere le ore", "le ore", "timbratura", "timbrature", "timbrare", "presenza", "presenze", "cartellino"] },
  { id: "rapportino", frasi: ["resoconto della giornata", "resoconto serale", "resoconto di fine giornata", "rapportino", "rapportini", "rapporto giornaliero", "giornaliera", "foglio ore", "rapportino di cantiere"] },
  { id: "ferie", frasi: ["malato", "ammalato", "influenza", "ferie", "permesso dal lavoro", "ferie e permessi", "malattia", "assenza", "assenze", "giorno libero", "giorni liberi", "a casa malato"] },
  { id: "toglieraccesso", fatto: true, frasi: ["dimissioni", "dimesso", "se n e andato", "e andato via", "va via", "togliere l accesso", "tolgo l accesso", "tolgo accesso", "togliere accesso", "sospendo l accesso", "sospendere l accesso", "bloccare l accesso", "bloccare un utente", "non lavora piu", "si e licenziato", "si e licenziata", "licenziato", "ha lasciato l azienda", "e andato via", "sospendo", "disattivare un utente"] },
  { id: "nonentra", fatto: true, frasi: ["resto fuori", "sono rimasto fuori", "non accedo", "non mi entra", "password persa", "non ricordo la password", "non riesce piu a entrare", "non riesce a entrare", "non riesce ad entrare", "non riesco a entrare", "non riesco ad entrare", "non entra", "non entro", "non riesce ad accedere", "non riesco ad accedere", "accesso bloccato", "bloccato fuori", "account bloccato", "sbloccare un account", "sblocco un account", "non mi fa entrare", "non fa entrare", "password dimenticata", "dimenticato la password", "ho perso la password", "scordato la password", "non ricordo la password", "non ricorda la password"] },
  { id: "utente", frasi: ["geometra", "ragazzo nuovo", "persona nuova nel programma", "al programma", "accesso al programma", "utente", "account", "utenza", "collaboratore", "accesso al gestionale"] },
  { id: "permesso", frasi: ["non deve sapere", "chi vede", "cosa vede", "permessi di un utente", "permesso di vedere", "cosa puo vedere", "chi puo vedere", "non deve vedere", "abilitare", "autorizzazione", "autorizzare", "ruolo"] },
  { id: "nascondiprezzi", fatto: true, frasi: ["ma non i costi", "ma non i prezzi", "senza i costi", "non i costi", "nascondere gli importi", "nascondere i prezzi", "nascondo gli importi", "nascondo i prezzi", "non deve vedere i prezzi", "non far vedere i prezzi", "non vedere i prezzi", "limitare la vista degli importi"] },
  { id: "subappaltatore", frasi: ["artigiano", "artigiani", "ditte", "piastrellista", "idraulico", "elettricista", "cartongessista", "imbianchino", "a terzi", "subappaltatore", "subappalto", "ditta esterna", "impresa esterna", "artigiano esterno", "squadra esterna"] },
  { id: "stipendio", frasi: ["quanto prendo", "quanto prende", "quanto guadagna un operaio", "contributi", "paghe", "buste paga", "netto", "lordo", "costo aziendale", "costo azienda", "stipendio", "busta paga", "cedolino", "paga oraria", "costo orario"] },
  // ── Lavori
  { id: "commessa", frasi: ["lavoro appena preso", "ha accettato il lavoro", "commessa", "cantiere", "lavoro nuovo", "nuovo lavoro"] },
  { id: "sal", frasi: ["sal", "stato avanzamento", "stato avanzamento lavori", "avanzamento lavori", "avanzamento"] },
  { id: "materiale", frasi: ["gres", "tasselli", "chiodi", "cartongesso", "mattonelle", "legname", "prodotto", "prodotti", "piastrelle", "sacchi", "colla", "roba", "mattoni", "cemento", "materiale", "merce", "articolo", "articoli"] },
  { id: "magazzino", frasi: ["a deposito", "in negativo", "inventario", "magazzino", "giacenza", "giacenze", "scorta", "scorte", "quanto materiale ho", "quanto ne ho", "deposito"] },
  { id: "ordine", frasi: ["ordine al fornitore", "ordine fornitore", "ordinare materiale", "ordine di acquisto", "ordinare la merce", "comprare materiale"] },
  { id: "appuntamento", frasi: ["appuntamenti di oggi", "impegni di oggi", "appuntamento", "appuntamenti", "agenda", "calendario", "prenotazione", "fissare un incontro"] },
  { id: "programmazione", frasi: ["fare i turni", "mandare in cantiere", "chi e libero", "chi e disponibile", "programma dei lavori", "chi va a lavorare", "dove vanno", "lavorare domani", "programmazione", "programmare la squadra", "turno", "turni", "assegnare un lavoro", "assegno un lavoro", "assegnare la squadra", "mandare la squadra", "chi va dove", "chi mando", "chi mandare", "chi va in cantiere", "chi lavora domani", "pianificare"] },
  { id: "impegnato", fatto: true, frasi: ["da due parti", "in due posti", "due lavori lo stesso giorno", "gia impegnato", "gia impegnata", "gia occupato", "gia da un altra parte", "gia in un altro cantiere", "in due cantieri", "orari sovrapposti", "orario occupato", "doppio impegno"] },
  { id: "sopralluogo", frasi: ["uscita per le misure", "rilevare le misure", "prendere misure", "la visita", "prenotare la visita", "sopralluogo", "rilievo", "vedere il lavoro", "andare a vedere", "vado a vedere", "passare a vedere", "vedere la casa", "visita dal cliente", "prendere le misure", "misure in cantiere"] },
  { id: "attivita", frasi: ["attivita", "compito", "cosa da fare", "promemoria", "to do"] },
  { id: "mezzo", frasi: ["trapano", "laser", "martello", "betoniera", "gru", "trabattello", "ponteggio", "automezzi", "mezzo", "furgone", "camion", "escavatore", "attrezzatura", "attrezzo", "automezzo"] },
  // ── Vendita
  { id: "preventivo", frasi: ["fare il prezzo", "devo fargli il prezzo", "il prezzo per", "fargli il conto", "preventivo", "offerta", "quotazione", "computo"] },
  { id: "firma", frasi: ["firma", "firmare", "firmato", "far firmare", "da firmare", "faccio firmare", "firma il preventivo", "accettare il preventivo", "accettazione"] },
  { id: "chiedepreventivo", frasi: ["vuole un preventivo", "vogliono un preventivo", "chiede un preventivo", "ha chiesto un preventivo", "mi ha chiesto un preventivo", "richiesta di preventivo", "richiesta di un preventivo", "salvo una richiesta"] },
  { id: "rapido", frasi: ["preventivo rapido", "preventivo veloce", "prezzo veloce", "prezzo al volo", "preventivo al volo", "due righe di preventivo"] },
  { id: "richiamare", fatto: true, frasi: ["richiamare", "richiamo", "richiami", "ricontattare", "ricontatto", "risentire", "non mi ha risposto", "non ha risposto", "non mi ha piu risposto", "non risponde", "non si fa sentire", "sparito"] },
  { id: "sconto", frasi: ["sconto", "scontare", "scontato", "abbassare il prezzo", "calare il prezzo", "prezzo piu basso", "costa troppo", "troppo caro"] },
  { id: "rifiuto", fatto: true, frasi: ["ha detto no", "ha detto di no", "non gli interessa", "ha scelto un altro", "ha scelto un altra ditta", "ha rifiutato il preventivo", "preventivo rifiutato", "preventivo perso", "trattativa persa", "opportunita persa", "non se ne fa niente"] },
  { id: "lead", frasi: ["trattative", "mi ha chiamato", "mi ha telefonato", "mi hanno chiamato", "richiesta di lavoro", "vuole rifare", "vogliono rifare", "vuole ristrutturare", "lead", "contatto", "trattativa", "opportunita", "richiesta dal sito", "possibile cliente"] },
  { id: "listino", frasi: ["listino", "prezzario", "prezziario", "tariffa", "tariffe"] },
  { id: "bagno", frasi: ["bagno", "bagni"] },
  { id: "infisso", frasi: ["infisso", "infissi", "finestra", "finestre", "serramento", "serramenti", "porta finestra"] },
  { id: "render", frasi: ["render", "simulazione fotografica", "vedere come viene", "immagine del lavoro finito"] },
  { id: "accettato", fatto: true, frasi: ["preventivo firmato", "trattativa chiusa positiva", "trattativa vinta", "offerta accettata", "ha detto di si", "ha detto si", "ha accettato", "ha dato l ok", "mi ha confermato il lavoro", "ha firmato il preventivo"] },
  { id: "arrivomerce", fatto: true, frasi: ["arrivato il camion", "arrivata la merce", "e arrivato il materiale", "consegnato il materiale", "scaricato dal camion"] },
  // ── Parole di cantiere e d'ufficio che indicano un lavoro preciso
  { id: "computo", frasi: ["computo", "computo metrico", "capitolato", "misurazioni"] },
  { id: "extra", frasi: ["lavoro extra", "lavori extra", "extra", "variante", "varianti", "lavoro in piu", "lavori in piu", "aggiunta", "aggiunte", "fuori preventivo"] },
  { id: "giroconto", frasi: ["giroconto", "tra i miei conti", "tra conti", "da una banca all altra", "da un conto all altro", "bonifico a me stesso", "conti propri"] },
  { id: "liquidita", frasi: ["arrivo a fine mese", "arrivare a fine mese", "soldi che aspetto", "liquidita", "in rosso", "sotto zero in banca", "finisco i soldi", "senza soldi", "soldi a fine mese", "previsione di cassa", "previsione", "cassa prevista", "buco di cassa", "quando la cassa va sotto", "flusso di cassa"] },
  { id: "contanti", frasi: ["contanti", "cassa contanti", "di tasca", "spesa di cassa", "spesa in contanti"] },
  { id: "rendiconto", frasi: ["a economia", "lavoro a economia", "lavori a economia", "rendiconto", "rendiconti", "in economia", "a consuntivo", "a ore e materiale"] },
  { id: "matricola", frasi: ["matricola", "matricole", "numero di serie", "numeri di serie", "seriale", "lotto", "lotti"] },
  { id: "confezione", frasi: ["confezione", "confezioni", "pacchi", "scatole", "a pacchi", "a scatole"] },
  { id: "automazione", frasi: ["automazione", "automazioni", "flusso", "sequenza", "messaggio automatico", "messaggi automatici", "in automatico", "regole automatiche"] },
  { id: "corso", frasi: ["corso", "corsi", "lezione", "lezioni", "formazione", "academy"] },
  { id: "sicurezza", frasi: ["pos", "psc", "piano di sicurezza", "piano operativo di sicurezza", "coordinatore", "sicurezza"] },
  { id: "durc", frasi: ["durc", "in regola", "regolarita contributiva"] },
  { id: "gara", frasi: ["gara", "gare", "bando", "bandi", "appalto pubblico", "gara d appalto"] },
  { id: "campagna", frasi: ["campagna", "campagne", "newsletter", "pubblicita", "invio di massa"] },
  { id: "social", frasi: ["social", "facebook", "instagram", "post", "pubblicazione"] },
  { id: "postvendita", frasi: ["garanzia", "pezzi cambiati", "pezzi di ricambio", "garanzia sui lavori", "in garanzia", "riparazione", "intervento", "assistenza dal cliente", "reclamo", "si lamenta", "perde ancora", "perde acqua", "ricambi", "ricambio"] },
  { id: "guasto", fatto: true, frasi: ["guasto", "guasta", "e rotto", "rotto", "rotta", "in officina", "non parte il motore", "fuori uso"] },
  { id: "carburante", frasi: ["carburante", "gasolio", "nafta", "benzina", "diesel", "chilometri"] },
  { id: "assistente", frasi: ["silvio", "assistente", "intelligenza artificiale", "crediti ai", "crediti rimasti", "consumo ai"] },
  { id: "abbonamento", frasi: ["abbonati", "abbonarmi", "abbonarsi", "periodo gratis", "periodo gratuito", "addebito dell abbonamento", "abbonamento", "periodo di prova", "finita la prova", "scade la prova", "la prova", "piano a pagamento", "attivare il piano"] },
  { id: "notecliente", frasi: ["note interne", "le mie note", "area riservata", "portale cliente", "portale del cliente"] },
  { id: "cruscotto", frasi: ["cruscotto", "bacheca", "dashboard", "pagina iniziale", "prima schermata"] },
  { id: "pipeline", frasi: ["pipeline", "colonne delle trattative", "fasi della vendita", "fasi di vendita", "tappe della vendita"] },
  { id: "referente", frasi: ["referente", "referenti", "con chi parlo"] },
  { id: "alternativa", frasi: ["alternativa", "alternative", "due proposte", "due versioni", "nuova versione", "revisione", "duplicare", "copiare"] },
  { id: "mappa", frasi: ["mappa", "cartina"] },
  { id: "paginaaccesso", frasi: ["login", "pagina di accesso", "schermata di accesso"] },
  { id: "doppio", fatto: true, frasi: ["2 volte", "si raddoppiano", "inserito due volte", "due volte", "doppio", "doppia", "doppi", "doppie", "doppione", "doppioni", "duplicato", "duplicati"] },
  { id: "arrivoparziale", fatto: true, frasi: ["arrivati meno", "consegna parziale", "arrivata solo una parte", "manca meta della merce", "residuo dell ordine", "arrivata meta"] },
  { id: "ritardo", frasi: ["in ritardo", "ritardo", "non arriva la merce", "la merce non arriva", "doveva arrivare", "doveva essere consegnata"] },
  { id: "filtri", frasi: ["filtro", "filtri", "non trovo piu", "sparito dall elenco", "sparita dall elenco", "elenco vuoto", "l elenco e vuoto"] },
  { id: "invito", frasi: ["invito", "invitare", "invitato"] },
  { id: "chiusura", frasi: ["chiudere il cantiere", "chiudere la commessa", "fine lavori"] },
  { id: "fasi", frasi: ["fase", "fasi", "lavorazione", "lavorazioni", "cronoprogramma"] },
  { id: "pagadopo", frasi: ["paga tardi", "paga piu avanti", "spostare la scadenza", "rimandare il pagamento", "paga dopo"] },
  // ── Strumenti
  { id: "logo", frasi: ["carta intestata", "intestazione", "logo", "marchio", "stemma"] },
  { id: "importare", frasi: ["lista in excel", "l ho in excel", "in excel la lista", "elenco in excel", "importare", "importo da excel", "importa da excel", "importo i", "importo un", "importazione", "caricare da excel", "da excel", "da csv", "caricare un elenco", "portare dentro i dati"] },
  { id: "esportare", frasi: ["esportare", "esporta", "esportazione", "scaricare", "scarico", "scarica", "in excel", "in csv", "tirare fuori i dati"] },
  { id: "stampa", frasi: ["stampa", "stampare", "stampo", "pdf"] },
  { id: "email", frasi: ["email", "mail", "posta elettronica", "casella di posta"] },
  { id: "whatsapp", frasi: ["whatsapp", "wa", "wathsapp", "whatsup", "watsapp", "whats app"] },
  { id: "telefonoapp", contorno: true, frasi: ["app", "applicazione", "dal telefono", "dal cellulare", "sul cellulare", "da telefono", "smartphone", "telefonino"] },
  { id: "collegare", frasi: ["collegare", "collego", "connettere", "connetto", "associare", "agganciare", "attaccare", "integrare"] },
];

/** Cosa vuole fare la persona. Una guida che «elimina» non risponde a chi vuole «creare». */
export const AZIONI: Record<string, string[]> = {
  creare: ["creare", "creo", "crea", "fare", "faccio", "facciamo", "emettere", "emetto", "fatturare", "aggiungere", "aggiungo", "inserire", "inserisco", "nuova", "nuovo", "aprire", "apro", "registrare", "registro", "metto", "mettere", "caricare", "carico", "preparo", "preparare", "compilo", "compilare"],
  correggere: ["correggere", "correggo", "modificare", "modifico", "cambiare", "cambio", "sbagliato", "sbagliata", "sbagliati", "errore", "aggiornare", "aggiorno", "sistemare", "sistemo", "rettificare", "sostituire"],
  eliminare: ["eliminare", "elimino", "cancellare", "cancello", "togliere", "tolgo", "rimuovere", "rimuovo", "scollegare", "scollego", "buttare", "archivio", "archiviare"],
  vedere: ["vedere", "vedo", "controllare", "controllo", "sapere", "trovare", "trovo", "ritrovo", "cercare", "cerco", "dove", "quanto", "quanti", "quante", "quali", "chi", "verificare", "verifico", "leggere", "leggo", "distinguo", "confronto", "confrontare"],
};

/** Parole che non aiutano a capire l'argomento. */
export const VUOTE = new Set(("a ad al alla alle ai agli all lo il la le li gli i un una uno l d che come cosa se quando posso puo devo deve mi ci si ti vi ne per perche con su sul sulla sui di da dal dalla dai nel nella nei dei delle del dell degli della in e ed o ma anche ho ha hai abbiamo hanno sono sta stai sto essere era cui quello quella quelli questo questa questi queste mio mia miei mie suo sua noi io tu lui lei voglio vorrei riesco riesce bisogna serve servirebbe aiuto aiutami scusa scusate ciao salve buongiorno grazie favore cortesia per piacere gentilmente volevo vorresti sapere buonasera urgente urgentemente help nn xke xche xk cmq devi poi ancora gia piu meno molto tutto tutti tutte altro altra qualcosa qualche adesso ora sempre mai cosi allora quindi insomma praticamente dentro fuori gestionale programma sistema piattaforma edilizia cloud impostazioni non problema problemi difficolta aiutare aiuta spiegami spiega dimmi capisco capire fa fai fanno va vanno dopo prima lavora lavorare volta modo tipo parte stata stato stati state nell all dall sull quell cento soldi gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre lunedi martedi mercoledi giovedi venerdi sabato domenica ieri qui la li gia davvero proprio solo ogni tramite anche invece insieme").split(" "));

/**
 * Fatti che si capiscono solo mettendo insieme più cose. «Ho sbagliato» + «fattura» + «già inviata» = nota di credito,
 * mentre «ho sbagliato» + «fattura» da solo può essere una bozza.
 */
export const REGOLE: { se: string[]; azione?: string; parola: RegExp; tranne?: RegExp; allora: string }[] = [
  { se: ["fattura"], azione: "correggere", parola: /\b(inviat|spedit|mandat|trasmess|emess|gia andat|gia partit)\w*/, tranne: /\bnon\b.*\b(inviat|spedit|mandat|trasmess|emess|partit)/, allora: "notacredito" },
  { se: ["fattura"], parola: /\b(due volte|doppi[ao]|duplicat[ao])\b/, allora: "notacredito" },
  { se: ["fattura"], azione: "correggere", parola: /\bnon\b.*\b(inviat|spedit|mandat|trasmess|emess)/, allora: "bozza" },
  { se: ["fattura"], azione: "eliminare", parola: /\bnon\b.*\b(inviat|spedit|mandat|trasmess|emess)/, allora: "bozza" },
];
