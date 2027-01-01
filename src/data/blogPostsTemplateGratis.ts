import { FLO_AVATAR } from "./blogAuthor";
import type { BlogPost } from "./blogPosts";

/**
 * Cluster "Template e Gratis" — 7 articoli SEO/AEO su keyword transazionali
 * a basso volume ma alta intenzione (modelli, fac simile, strumenti gratuiti,
 * opinioni, incentivi). I link interni nel corpo NON vanno scritti a mano:
 * vengono generati automaticamente da linkifyInternal (src/lib/blog/internalLinks.tsx)
 * sulle frasi chiave (preventivo edile, gestionale di cantiere, DURC, DDT,
 * computo metrico, gestione dei subappaltatori, timbratura digitale, ecc.).
 */
export const blogPostsTemplateGratis: BlogPost[] = [
  {
    id: "t1",
    slug: "modello-preventivo-edile",
    title: "Modello Preventivo Edile: il Fac Simile che Chiude i Lavori",
    excerpt:
      "Il preventivo scritto bene chiude il lavoro. Quello scritto male lo chiude al concorrente. Fac simile di preventivo edile sezione per sezione, con esempi.",
    category: "Commerciale",
    tags: ["modello preventivo edile", "fac simile preventivo", "preventivi edilizia", "documenti impresa edile"],
    publishedAt: "2026-07-25",
    readTime: 8,
    author: { name: "Florin Andriciuc", role: "Founder", avatar: FLO_AVATAR },
    coverImage:
      "/blog/covers/modello-preventivo-edile.jpg",
    faqs: [
      { q: "Cosa deve contenere un preventivo edile per essere completo?", a: "Otto sezioni: intestazione con dati di impresa e cliente, descrizione dei lavori, voci con quantità e prezzi unitari, esclusioni esplicite, tempi di esecuzione, condizioni di pagamento, validità dell'offerta e firma di accettazione. Se ne manca una, il documento è esposto a contestazioni. E ogni contestazione ha un costo: tempo, sconti forzati, lavori fermi." },
      { q: "Il preventivo firmato vale come contratto?", a: "Sì. Un preventivo accettato per iscritto dal cliente è un accordo vincolante tra le parti. Per questo esclusioni e condizioni di pagamento si scrivono prima della firma, non si discutono a lavori iniziati. Per lavori sopra i 30.000 euro conviene comunque affiancare un contratto di appalto vero e proprio." },
      { q: "Quanto deve essere dettagliato l'elenco delle voci?", a: "Ogni voce vuole descrizione, unità di misura, quantità e prezzo unitario. La riga unica — ristrutturazione completa, 45.000 euro — è la prima causa di litigi sulle varianti. Il cliente non sa cosa è incluso. E tu non hai una base per farti pagare gli extra." },
      { q: "Quanto tempo deve valere un preventivo edile?", a: "Tra 15 e 30 giorni. I prezzi dei materiali possono muoversi del 5-10% in un trimestre: una validità più lunga ti espone a lavorare in perdita. Scrivi la data di scadenza in chiaro. Una data che si avvicina, tra l'altro, spinge il cliente a decidere." },
      { q: "Meglio Word, Excel o un software per fare i preventivi?", a: "Word ed Excel vanno bene per partire. Ma ogni preventivo riparte da zero, e gli errori di formula o di copia-incolla sono frequenti. Un software con listino integrato porta il tempo per preventivo da ore a minuti e tiene lo storico di prezzi e conversioni. Sotto i 10 preventivi al mese ti arrangi; sopra, il tempo perso costa più dell'abbonamento." },
      { q: "Devo indicare l'IVA nel preventivo?", a: "Sempre, con l'aliquota giusta: 10% per manutenzioni e ristrutturazioni su abitazioni private, 22% nei casi ordinari, 4% in casi particolari come la prima casa in costruzione. Scrivi prezzi imponibili più IVA separata. Il totale ambiguo è tra le contestazioni più frequenti alla fattura." },
    ],
    content: [
      {
        type: "intro",
        body: "Venerdì sera, 21:30. Il cliente aspetta il preventivo da tre giorni. Tu sei ancora al tavolo con la calcolatrice e i fogli del fornitore. Un modello di preventivo edile completo ha otto sezioni: intestazione, descrizione dei lavori, voci con quantità e prezzi, esclusioni, tempi, pagamenti, validità e firma. Qui trovi il fac simile sezione per sezione, con gli esempi da copiare. E una verità semplice da tenere davanti mentre scrivi: il preventivo scritto bene chiude il lavoro. Quello scritto male lo chiude al tuo concorrente.",
      },
      {
        type: "section",
        heading: "Sezione 1: Intestazione e Dati",
        body: "Il cliente riceve tre preventivi e li mette in fila sul tavolo. Il tuo deve sembrare un documento, non un foglio volante. In alto a sinistra la tua impresa: ragione sociale, partita IVA, indirizzo, telefono, email, logo se ce l'hai. A destra il cliente: nome o ragione sociale, indirizzo del cantiere se diverso dalla residenza. Poi le tre righe che quasi tutti dimenticano. Numero del preventivo, tipo PRV-2026-041. Data di emissione. Oggetto in una riga secca: Rifacimento bagno completo — appartamento via Roma 12, Monza. Il numero serve a te per ritrovarlo e al cliente per citarlo. Un preventivo senza numero e senza data finisce in fondo a un cassetto. E dai cassetti non firma nessuno.",
      },
      {
        type: "section",
        heading: "Sezione 2: la Descrizione che Vende il Sopralluogo",
        body: "Qui il cliente capisce se hai guardato casa sua o un documento vecchio. Sotto l'intestazione, 5-10 righe in italiano semplice: stato attuale, intervento, risultato finale. Esempio: demolizione dei rivestimenti esistenti, rifacimento completo dell'impianto idrico ed elettrico del bagno, nuova impermeabilizzazione, posa di pavimento e rivestimento in gres, installazione dei sanitari sospesi forniti dal cliente. Niente prezzi, in questa sezione. Solo la prova che hai capito il suo problema. Chi legge 40 preventivi l'anno riconosce al volo il copia-incolla con il nome cambiato. E il copia-incolla perde. Anche quando costa meno.",
      },
      {
        type: "list",
        heading: "Sezione 3: le Voci — Dove si Vince il Confronto",
        items: [
          "Ogni voce su una riga: descrizione, unità di misura (mq, ml, cad, a corpo), quantità, prezzo unitario, totale voce",
          "Esempio: demolizione pavimento e rivestimento esistente — mq 22 x 18 euro = 396 euro",
          "Esempio: fornitura e posa gres porcellanato 60x60 — mq 22 x 48 euro = 1.056 euro",
          "Raggruppa per fase: demolizioni, impianti, posa, finiture. Il cliente segue il lavoro come un racconto",
          "Le quantità arrivano dal computo metrico fatto al sopralluogo, non a occhio: sbagliare i mq del 15% è regalare il 15%",
          "Chiudi con totale imponibile, IVA con aliquota indicata (10% o 22%), totale complessivo",
        ],
      },
      {
        type: "section",
        heading: "Sezione 4: le Esclusioni — i Soldi che Non Regali",
        body: "Metà cantiere. Il cliente indica il muro e chiede: ma questo non era compreso? Se le esclusioni non sono scritte, quella domanda te la paghi tu. Subito dopo i totali, un elenco intitolato Esclusioni: tutto quello che NON è nel prezzo. Opere murarie non indicate. Pratiche edilizie e oneri comunali. Smaltimenti speciali oltre i quantitativi indicati. Spostamento mobili. Fornitura sanitari e rubinetteria. Ponteggi oltre i 15 giorni. Sono dieci minuti di scrittura, una volta sola. Le imprese che scrivono esclusioni chiare recuperano il 70-80% delle varianti come extra pagati. Le altre se le mangiano a margine. Cantiere dopo cantiere.",
      },
      {
        type: "section",
        heading: "Sezioni 5-6: Tempi e Pagamenti",
        body: "Il saldo unico a fine lavori è il modo più rapido di finanziare il cliente con i tuoi soldi. Lo standard che funziona: 30% all'accettazione, 40% a stato avanzamento lavori concordato, 30% a fine lavori entro 7 giorni dalla consegna. Su commesse lunghe, lega gli acconti a fasi verificabili. Indica il metodo di pagamento (bonifico) e, con committenti aziendali, cosa succede al ritardo: interessi di mora e sospensione dei lavori dopo 15 giorni di mancato pagamento. Per i tempi: durata stimata in giorni lavorativi e condizioni di partenza. Esempio: inizio lavori entro 15 giorni dall'accettazione, durata stimata 20 giorni lavorativi salvo imprevisti strutturali documentati. Chi scrive i tempi comanda il cantiere. Chi non li scrive, li subisce.",
      },
      {
        type: "section",
        heading: "Sezioni 7-8: Validità e Firma",
        body: "Un preventivo senza scadenza autorizza il cliente a decidere tra sei mesi. Ai prezzi di oggi. Scrivi: la presente offerta è valida 30 giorni dalla data di emissione. Con i listini materiali che si muovono, oltre i 30 giorni prometti prezzi che potresti non riuscire a mantenere. E la scadenza è anche una leva commerciale: una data che si avvicina fa decidere. Chiudi con il blocco firma: per accettazione, data e firma del cliente, più la tua firma e timbro. Firmato è un accordo. Non firmato è una proposta. Se lavori in digitale, la firma elettronica dal telefono chiude mentre il cliente è ancora caldo. Senza il giro di stampe, scansioni e giorni persi — che spesso sono i giorni in cui cambia idea.",
      },
      {
        type: "list",
        heading: "I 5 Errori che Regalano il Lavoro al Concorrente",
        items: [
          "Prezzo unico a corpo senza voci: il cliente non capisce il valore e confronta solo il totale con gli altri preventivi",
          "Niente esclusioni: ogni variante diventa una discussione, e ogni discussione un costo tuo",
          "Consegna lenta: dopo 7 giorni di attesa il 50% dei clienti ha già scelto un altro. Consegna entro 48-72 ore",
          "Zero presentazione: righe storte, refusi, nessun logo. Il cliente giudica il cantiere dal documento",
          "Nessun seguito: la decisione arriva al secondo o terzo contatto, ma quasi nessuno richiama dopo l'invio",
        ],
      },
      {
        type: "section",
        heading: "Perché il Preventivo Curato Vince Anche a Prezzo Più Alto",
        body: "Il cliente privato non sa valutare la qualità della tua posa. Valuta quello che vede. E prima del cantiere vede una cosa sola: il documento che gli hai mandato. Tra un foglio Excel con tre righe e un preventivo edile ordinato — voci chiare, esclusioni oneste, piano pagamenti ragionevole — il secondo vince anche con un prezzo del 10-15% più alto. Perché racconta come gestirai il cantiere. Non è estetica: è la prova concreta di come lavori. Per il metodo completo di costruzione dell'offerta, leggi anche la guida su come fare un preventivo in edilizia che trovi sul blog. Il conto finale è semplice: due ore in più sul documento oggi, un lavoro in più chiuso questo mese.",
      },
      {
        type: "cta",
        heading: "Il Prossimo Venerdì Sera, il Preventivo È Già Partito",
        body: "Con Edilizia in Cloud il modello è già pronto: listino integrato, voci riutilizzabili, esclusioni salvate, firma digitale dal telefono del cliente. Dieci minuti, non due ore. Provalo gratis per 31 giorni.",
      },
    ],
  },
  {
    id: "t2",
    slug: "contratto-subappalto-edile-fac-simile",
    title: "Contratto Subappalto Edile: Fac Simile e Clausole Chiave",
    excerpt:
      "Ogni clausola del contratto di subappalto sono soldi che non perdi in contenzioso: oggetto, DURC, penali, risoluzione. Fac simile commentato voce per voce.",
    category: "Normativa",
    tags: ["contratto subappalto edile", "fac simile subappalto", "subappalto edilizia", "clausole contratto appalto", "modello contratto subappalto", "contratto subappalto tra imprese edili", "reverse charge subappalto", "responsabilità solidale appalti"],
    publishedAt: "2026-07-25",
    updatedAt: "2026-08-03",
    readTime: 16,
    author: { name: "Florin Andriciuc", role: "Founder", avatar: FLO_AVATAR },
    coverImage:
      "/blog/covers/contratto-subappalto-edile-fac-simile.jpg",
    faqs: [
      { q: "Il subappalto va sempre autorizzato dal committente?", a: "Nei lavori privati sì: l'art. 1656 del Codice Civile vieta all'appaltatore di subappaltare senza autorizzazione del committente. Negli appalti pubblici va dichiarato in offerta e autorizzato dalla stazione appaltante secondo l'art. 119 del D.Lgs 36/2023. Un subappalto non autorizzato è causa di risoluzione del contratto principale. Tradotto: perdi la commessa." },
      { q: "Cosa rischio se il subappaltatore non paga i suoi operai?", a: "Rischi di pagare tu. In base all'art. 29 del D.Lgs 276/2003, committente e appaltatore rispondono in solido, entro due anni dalla fine dell'appalto, di retribuzioni e contributi non versati dal subappaltatore. Per questo nel contratto servono DURC a ogni pagamento e la facoltà di pagare direttamente i lavoratori, con rivalsa." },
      { q: "Quanto trattenere come ritenuta di garanzia al subappaltatore?", a: "Tra il 5% e il 10% di ogni stato avanzamento. Si svincola a collaudo o dopo un periodo concordato — di solito 6-12 mesi — a copertura di vizi e difetti. Va scritta nel contratto: percentuale, momento di svincolo, condizioni. Una ritenuta applicata a voce, senza clausola, è una lite quasi garantita." },
      { q: "Quali documenti devo farmi dare prima di far entrare il subappaltatore in cantiere?", a: "Sei documenti prima dell'ingresso: visura camerale, DURC in corso di validità, idoneità tecnico-professionale con i documenti dell'allegato XVII del D.Lgs 81/2008, POS specifico per il cantiere, elenco nominativo dei lavoratori con idoneità sanitarie e formazione, e dal 1° ottobre 2024 la patente a crediti. Senza questi documenti il cantiere è irregolare anche per te." },
      { q: "Le penali per ritardo sono obbligatorie nel subappalto?", a: "Nei lavori privati no, non sono obbligatorie. Ma senza penale scritta, il ritardo del subappaltatore lo paghi tu verso il committente. La prassi, mutuata dagli appalti pubblici: penale giornaliera tra lo 0,3 e l'1 per mille dell'importo contrattuale, con tetto complessivo di solito al 10%, oltre il quale scatta la risoluzione." },
      { q: "Serve il contratto scritto anche per un piccolo subappalto da 10.000 euro?", a: "Sì, sempre. La cifra è piccola, i rischi sono gli stessi: responsabilità solidale su paghe e contributi, sicurezza, danni a terzi. Un contratto sintetico di 3-4 pagine con oggetto, prezzo, tempi, DURC, sicurezza e risoluzione copre il 90% dei problemi. E lo prepari una volta sola, come modello riutilizzabile." },
      { q: "Che differenza c'è tra subappalto e contratto d'opera?", a: "Il subappalto è affidato a un'impresa che esegue la lavorazione con propria organizzazione, propri mezzi e propri dipendenti, assumendone il rischio (art. 1655 c.c.). Il contratto d'opera dell'art. 2222 c.c. riguarda invece chi si obbliga a compiere un'opera prevalentemente con il proprio lavoro, tipicamente l'artigiano senza dipendenti. La distinzione conta perché cambia la disciplina applicabile: chiamare \"subappalto\" quello che in concreto è una fornitura di sola manodopera, con tuoi mezzi e tue direttive, espone al rischio di riqualificazione in somministrazione illecita di lavoro." },
      { q: "Il subappalto può essere a sua volta subappaltato?", a: "Solo se lo consenti per iscritto, e nel pubblico entro i limiti fissati dalla stazione appaltante e dal disciplinare di gara. Il modo corretto di gestirlo è vietarlo per default in contratto e valutare caso per caso: un terzo soggetto che non hai mai verificato entra comunque nel tuo cantiere, con i tuoi obblighi di sicurezza e la tua responsabilità solidale sulle retribuzioni." },
      { q: "Il contratto di subappalto va registrato?", a: "In linea generale i contratti di appalto e subappalto redatti per scrittura privata non autenticata sono soggetti a registrazione in caso d'uso, salvo diverse previsioni; se sono stipulati con corrispondenza commerciale valgono regole particolari. Sono aspetti da verificare con il proprio consulente, perché dipendono dalla forma dell'atto e dal regime IVA applicato all'operazione. Il punto pratico è un altro: la mancata registrazione non toglie valore al contratto fra le parti, quindi non è mai una buona ragione per non farlo scritto." },
    ],
    content: [
      {
        type: "intro",
        body: "Lunedì, ore 7. La squadra del subappaltatore non c'è. Il telefono squilla a vuoto, e il vostro accordo è una stretta di mano. Un contratto di subappalto edile completo — il fac simile che trovi qui clausola per clausola — contiene: oggetto e ambito dei lavori, corrispettivo e pagamenti, obblighi DURC e regolarità contributiva, sicurezza, ritenuta di garanzia, penali e risoluzione. Ogni clausola sono soldi che non perderai in contenzioso. Ogni clausola mancante, soldi che escono dalla tua tasca per errori di qualcun altro.",
      },
      {
        type: "section",
        heading: "Prima del Contratto: Cosa Dice la Legge",
        body: "Due binari, e conviene conoscerli entrambi. Nei lavori privati vale l'art. 1656 del Codice Civile: non subappalti senza autorizzazione del committente. Mettila per iscritto nel contratto principale, o fattela dare via PEC. Negli appalti pubblici comanda l'art. 119 del D.Lgs 36/2023: subappalto dichiarato in offerta e autorizzato dalla stazione appaltante. Il vecchio tetto generale del 30% non esiste più, ma il bando può fissare limiti sulle lavorazioni prevalenti: leggi sempre il disciplinare. Su tutto pesa l'art. 29 del D.Lgs 276/2003, la responsabilità solidale: per due anni rispondi di paghe e contributi non versati dal tuo subappaltatore. Il contratto serve prima di tutto a gestire questo rischio. Perché due anni sono lunghi. E le vertenze arrivano quando il cantiere è già chiuso e i margini già spesi.",
      },
      {
        type: "table",
        heading: "Subappalto nei lavori privati e negli appalti pubblici: cosa cambia",
        headers: ["", "Lavoro privato", "Appalto pubblico"],
        rows: [
          ["Autorizzazione", "Del committente, art. 1656 c.c. — meglio se scritta nel contratto principale", "Della stazione appaltante, art. 119 D.Lgs 36/2023, previa indicazione in offerta"],
          ["Limiti quantitativi", "Nessuno per legge: valgono solo quelli scritti nel contratto principale", "Il vecchio tetto generale del 30% non c'è più, ma il bando può limitare le lavorazioni prevalenti"],
          ["Subappalto a cascata", "Vietato se non lo autorizzi tu", "Disciplinato dal Codice e dal disciplinare di gara: si legge caso per caso"],
          ["Responsabilità solidale", "Sì, art. 29 D.Lgs 276/2003: due anni su retribuzioni e contributi", "Sì, con in più le verifiche e i pagamenti diretti previsti dal Codice"],
          ["Forma del contratto", "Libera, ma senza scrittura non provi nulla", "Scritta, con i contenuti e le trasmissioni richiesti dalla stazione appaltante"],
          ["Se subappalti senza autorizzazione", "Causa di risoluzione del contratto principale", "Causa di risoluzione, con conseguenze anche sulla qualificazione dell'impresa"],
          ["Chi controlla", "Solo tu, e gli organi di vigilanza in caso di ispezione", "Anche il RUP e il direttore dei lavori, in modo continuativo"],
        ],
      },
      {
        type: "section",
        heading: "Subappalto, Contratto d'Opera o Fornitura di Manodopera: la Distinzione che Salva",
        body: "Prima ancora di scrivere il contratto, va chiarito che tipo di rapporto stai instaurando — perché sbagliare qui non è un errore di terminologia, è un errore che l'ispettore contesta.\n\nIl subappalto vero è l'affidamento di una parte dell'opera a un'impresa che la esegue con propria organizzazione, propri mezzi, propri dipendenti e assumendosi il rischio del risultato: è la struttura dell'appalto descritta dall'art. 1655 del Codice Civile, applicata a valle. Il contratto d'opera dell'art. 2222 c.c. è una cosa diversa: riguarda chi si obbliga a compiere un'opera prevalentemente con il proprio lavoro, cioè l'artigiano senza dipendenti, e non ha la stessa disciplina.\n\nIl caso pericoloso è il terzo. Se quella che chiami \"impresa subappaltatrice\" in concreto ti manda solo delle persone, che lavorano con i tuoi mezzi, sotto le direttive del tuo capocantiere, e vengono pagate a giornata o a ora, quello non è un subappalto: è fornitura di sola manodopera. Se il soggetto che la fornisce non è un'agenzia autorizzata, il rapporto può essere contestato come somministrazione illecita, con conseguenze che ricadono su di te — a partire dalla possibile imputazione diretta dei rapporti di lavoro.\n\nLa prova di realtà è semplice e va fatta prima di firmare. Chi dà gli ordini agli operai in cantiere? Di chi sono i ponteggi, i mezzi, le attrezzature? Il compenso è legato a una quantità di opera eseguita o alle ore delle persone? Se le risposte dicono \"le mie, io, le ore\", quello che stai per firmare è un contratto sbagliato, e il modo giusto di sistemarlo è cambiare la sostanza del rapporto, non il titolo del documento. Il nome sul foglio non ha mai salvato nessuno in ispezione.",
      },
      {
        type: "section",
        heading: "Clausola 1: Oggetto e Ambito dei Lavori",
        body: "Le liti sulle quantità nascono quasi tutte qui, nella prima clausola scritta male. Non scrivere opere di cartongesso. Scrivi: fornitura e posa di contropareti e controsoffitti in cartongesso come da elaborati allegati, piani 1 e 2, esclusa rasatura finale e tinteggiatura. Allega computo, disegni e capitolato, e richiamali come parte integrante del contratto. Qui dentro metti anche il divieto di ulteriore subappalto senza tuo consenso scritto. Nei cantieri pubblici il subappalto a cascata ha regole strette. In quelli privati, un terzo soggetto che non hai mai verificato è un rischio che non ti serve. Ogni parola generica in questa clausola è una discussione futura. E le discussioni a fine cantiere si misurano in migliaia di euro.",
      },
      {
        type: "section",
        heading: "Clausola 2: Corrispettivo e Pagamenti",
        body: "Il pagamento è la tua leva più forte. Usala per iscritto. Indica se il prezzo è a corpo o a misura, l'importo, il meccanismo: stati avanzamento mensili contabilizzati insieme, fattura a seguire, bonifico a 30 o 60 giorni. Tre protezioni da scrivere sempre. Primo: nessun pagamento senza DURC in corso di validità. Secondo: in caso di irregolarità contributiva sospendi i pagamenti e puoi pagare direttamente enti o lavoratori, con rivalsa sul dovuto. Terzo: il prezzo comprende ogni onere per mezzi, attrezzature e sfridi, salvo esclusioni scritte. Occhio all'IVA: nei subappalti edili tra imprese si applica in genere il reverse charge (art. 17, comma 6, DPR 633/72). La fattura arriva senza IVA e la integri tu. Sbagliare qui non è un dettaglio contabile: sono sanzioni.",
      },
      {
        type: "list",
        heading: "Clausola 3: Documenti e Regolarità — la Checklist",
        items: [
          "DURC in corso di validità alla firma e a ogni singolo pagamento (vale 120 giorni)",
          "Visura camerale con oggetto sociale coerente con le lavorazioni affidate",
          "Idoneità tecnico-professionale: documenti dell'allegato XVII del D.Lgs 81/2008",
          "POS consegnato prima dell'ingresso in cantiere, coordinato con il PSC se presente",
          "Elenco nominativo dei lavoratori, con ogni variazione comunicata prima dell'ingresso",
          "Patente a crediti, obbligatoria dal 1° ottobre 2024 per chi opera nei cantieri",
          "Nei lavori soggetti: verifica di congruità della manodopera prima del saldo finale",
        ],
      },
      {
        type: "table",
        heading: "I documenti prima dell'ingresso: chi li rilascia e quanto durano",
        headers: ["Documento", "Chi lo rilascia", "Quanto vale", "Se manca"],
        rows: [
          ["DURC", "INPS, INAIL e Cassa Edile in via telematica", "120 giorni dalla data di richiesta", "Non puoi pagare, e in caso di irregolarità rispondi in solido"],
          ["Visura camerale", "Camera di Commercio", "Va richiesta aggiornata a ogni nuovo contratto", "Non sai se l'oggetto sociale copre le lavorazioni affidate"],
          ["Idoneità tecnico-professionale", "Il subappaltatore, con i documenti dell'allegato XVII D.Lgs 81/2008", "Da verificare a ogni affidamento", "La verifica omessa ricade su di te come committente della lavorazione"],
          ["POS", "Il subappaltatore, specifico per quel cantiere", "Per la durata dei suoi lavori, da aggiornare se cambiano le lavorazioni", "Ingresso in cantiere irregolare"],
          ["Elenco nominativo lavoratori", "Il subappaltatore, con idoneità sanitarie e attestati di formazione", "Da aggiornare prima di ogni variazione della squadra", "Persone in cantiere che non risultano da nessuna parte"],
          ["Patente a crediti", "Ispettorato Nazionale del Lavoro, in portale", "Obbligatoria dal 1° ottobre 2024 per chi opera nei cantieri", "L'impresa non può operare in cantiere"],
          ["Polizza RCT", "La compagnia assicurativa", "Fino a scadenza: verifica anche il pagamento del premio", "Un danno a terzi risale la filiera e arriva a te"],
        ],
      },
      {
        type: "section",
        heading: "Clausola 4: Sicurezza in Cantiere",
        body: "Un infortunio di un operaio del subappaltatore apre una sola domanda: chi ha verificato cosa, e quando. La clausola sicurezza deve prevedere: rispetto di PSC e POS, tesserino di riconoscimento per ogni lavoratore, uso dei DPI, partecipazione alle riunioni di coordinamento. E la tua facoltà di allontanare dal cantiere personale non in regola, senza che questo sia inadempimento tuo. Aggiungi che gli oneri della sicurezza sono quantificati a parte e non ribassabili. Non è burocrazia: gli ispettori partono dalla catena documentale. La gestione dei subappaltatori ordinata, con scadenze documenti tracciate, è la differenza tra una verifica chiusa in un'ora e un'indagine. E un'indagine ferma il cantiere: ogni giorno fermo è un giorno che paghi tu.",
      },
      {
        type: "section",
        heading: "Clausole 5-6: Ritenuta di Garanzia e Penali",
        body: "La squadra che sparisce a metà lavoro non è un'ipotesi da manuale. Succede. E va scritta prima. Ritenuta di garanzia: trattieni il 5-10% da ogni stato avanzamento, svincolo a collaudo o dopo 6-12 mesi dalla fine dei lavori. Scrivi percentuale, momento di svincolo e cosa succede se emergono difetti. Senza clausola scritta, trattenere soldi è inadempimento tuo. Penali: giornaliera per ritardo tra lo 0,3 e l'1 per mille dell'importo, tetto al 10%, oltre il quale puoi risolvere il contratto. Aggiungi il diritto di sostituire il subappaltatore in caso di abbandono del cantiere, addebitandogli il maggior costo. È la clausola che trasforma la squadra sparita da disastro a danno recuperabile. La differenza, su una commessa media, vale decine di migliaia di euro.",
      },
      {
        type: "section",
        heading: "Clausola 7: Risoluzione ed Elenco Finale",
        body: "La clausola risolutiva espressa (art. 1456 c.c.) elenca i casi in cui il contratto si scioglie con una semplice comunicazione: DURC irregolare non sanato entro 15 giorni, violazioni gravi in materia di sicurezza, abbandono del cantiere per più di 5 giorni senza giustificazione, superamento del tetto penali, subappalto non autorizzato a terzi. Chiudi con durata e cronoprogramma, assicurazione RCT del subappaltatore con massimale adeguato — per lavori medi almeno 1-2 milioni di euro — foro competente e firma di entrambe le parti su ogni pagina. Il modello lo prepari una volta, con il tuo legale. Poi adattarlo a ogni nuovo subappalto richiede 20 minuti. Non due ore di studio legale a cantiere: quelle, moltiplicate per un anno, sono una parcella che non serviva.",
      },
      {
        type: "section",
        heading: "Il Fac Simile: Intestazione e Articoli 1-5",
        body: "Qui sotto trovi il testo, nella forma in cui lo useresti. È una traccia da far vidimare al tuo legale prima del primo utilizzo — dopo di che diventa il tuo modello e lo riadatti in venti minuti a ogni nuovo affidamento. Le parti fra parentesi quadre sono quelle da compilare.\n\n«CONTRATTO DI SUBAPPALTO — Tra [Impresa appaltatrice], con sede in [indirizzo], P.IVA [numero], in persona del legale rappresentante [nome], di seguito \"Appaltatore\", e [Impresa subappaltatrice], con sede in [indirizzo], P.IVA [numero], in persona del legale rappresentante [nome], di seguito \"Subappaltatore\". Premesso che l'Appaltatore ha assunto da [Committente] l'esecuzione dei lavori di [descrizione] presso il cantiere sito in [indirizzo cantiere]; che il Committente ha autorizzato il subappalto con [atto/PEC del giorno …]; che il Subappaltatore dichiara di possedere l'idoneità tecnico-professionale e i requisiti di legge per l'esecuzione delle lavorazioni oggetto del presente atto; si conviene quanto segue.\n\nArt. 1 — Oggetto. Il Subappaltatore assume l'esecuzione, con propria organizzazione di mezzi e personale e con gestione a proprio rischio, delle seguenti lavorazioni: [descrizione analitica], come da computo metrico, elaborati grafici e capitolato allegati sub A, B e C, che costituiscono parte integrante e sostanziale del presente contratto. Sono espressamente escluse: [elenco esclusioni].\n\nArt. 2 — Corrispettivo. Il corrispettivo è pattuito [a corpo / a misura] in € [importo] oltre IVA, di cui € [importo] per oneri della sicurezza non soggetti a ribasso. Il corrispettivo si intende comprensivo di ogni onere per mezzi d'opera, attrezzature, ponteggi di servizio, sfridi, pulizia e allontanamento dei materiali di risulta, salvo quanto espressamente escluso all'art. 1.\n\nArt. 3 — Pagamenti. I pagamenti avvengono per stati di avanzamento [mensili / al raggiungimento delle percentuali …], contabilizzati in contraddittorio fra le parti. Ciascun pagamento è subordinato: (a) all'acquisizione di DURC in corso di validità; (b) alla consegna della documentazione di cui all'art. 6. In caso di inadempienza contributiva o retributiva del Subappaltatore, l'Appaltatore ha facoltà di sospendere i pagamenti e di provvedere direttamente al versamento agli enti o ai lavoratori, con integrale rivalsa sulle somme dovute.\n\nArt. 4 — Termini di esecuzione. I lavori avranno inizio il [data] e dovranno essere ultimati entro il [data], secondo il cronoprogramma allegato sub D. Il Subappaltatore si obbliga a garantire una presenza media in cantiere di [n.] operatori e a comunicare per iscritto, con almeno [n.] giorni di preavviso, ogni variazione della squadra.\n\nArt. 5 — Ritenuta di garanzia. A garanzia della buona esecuzione, l'Appaltatore tratterrà il [5/10]% dell'imponibile di ciascuno stato di avanzamento. Le somme trattenute saranno svincolate entro 30 giorni dalla data del verbale di collaudo o di accettazione della lavorazione da parte del Committente e, comunque, non oltre [n.] mesi dall'ultimazione. Il Subappaltatore ha facoltà di sostituire la ritenuta con garanzia fideiussoria di pari importo, a prima richiesta.»",
      },
      {
        type: "section",
        heading: "Il Fac Simile: Articoli 6-12 e Sottoscrizione",
        body: "«Art. 6 — Documenti e regolarità. Prima dell'ingresso in cantiere il Subappaltatore consegna: visura camerale aggiornata; DURC in corso di validità; documentazione di idoneità tecnico-professionale ai sensi dell'allegato XVII del D.Lgs 81/2008; POS specifico per il cantiere; elenco nominativo dei lavoratori con relative idoneità sanitarie e attestati di formazione; patente a crediti in corso di validità; copia della polizza RCT di cui all'art. 9. Ogni variazione è comunicata per iscritto prima dell'ingresso del nuovo personale.\n\nArt. 7 — Sicurezza. Il Subappaltatore si obbliga al rispetto del PSC, ove previsto, e del proprio POS, alla dotazione e all'uso dei DPI, all'esposizione della tessera di riconoscimento da parte di ciascun lavoratore e alla partecipazione alle riunioni di coordinamento. L'Appaltatore ha facoltà di allontanare dal cantiere il personale non in regola, senza che ciò costituisca inadempimento né dia diritto a compensi o proroghe.\n\nArt. 8 — Divieto di ulteriore subappalto. È vietato al Subappaltatore affidare a terzi, in tutto o in parte, le lavorazioni oggetto del presente contratto, salvo preventiva autorizzazione scritta dell'Appaltatore e, ove necessario, del Committente.\n\nArt. 9 — Assicurazione. Il Subappaltatore dichiara di essere titolare di polizza di responsabilità civile verso terzi e prestatori d'opera con massimale non inferiore a € [importo] e si obbliga a mantenerla efficace per tutta la durata dei lavori, consegnandone copia e quietanza di pagamento del premio.\n\nArt. 10 — Penali. In caso di ritardo nell'ultimazione rispetto al termine di cui all'art. 4, si applica una penale pari al [0,3–1] per mille dell'importo contrattuale per ogni giorno naturale e consecutivo di ritardo, fino a un massimo del 10% dell'importo. Al superamento di tale limite l'Appaltatore ha facoltà di risolvere il contratto ai sensi dell'art. 11. In caso di abbandono del cantiere, l'Appaltatore può affidare a terzi il completamento delle lavorazioni, addebitando al Subappaltatore il maggior costo sostenuto.\n\nArt. 11 — Clausola risolutiva espressa. Ai sensi e per gli effetti dell'art. 1456 c.c., il presente contratto si risolve di diritto, con semplice comunicazione scritta dell'Appaltatore, nei seguenti casi: irregolarità del DURC non sanata entro 15 giorni; violazione grave delle norme in materia di salute e sicurezza; abbandono del cantiere per più di [5] giorni consecutivi senza giustificato motivo; superamento del limite massimo delle penali; ulteriore subappalto non autorizzato; perdita dei requisiti di legge per operare in cantiere.\n\nArt. 12 — Varianti, foro e norme applicabili. Ogni variazione delle lavorazioni, dei prezzi o dei termini è valida solo se concordata per iscritto, anche a mezzo posta elettronica. Per quanto non espressamente previsto si rinvia alle norme del Codice Civile in materia di appalto. Per ogni controversia è competente in via esclusiva il Foro di [città].\n\nLuogo e data. L'Appaltatore ____________  Il Subappaltatore ____________\n\nAi sensi degli artt. 1341 e 1342 c.c. il Subappaltatore approva specificamente le clausole di cui agli articoli 3 (sospensione dei pagamenti e pagamento diretto), 5 (ritenuta di garanzia), 7 (allontanamento del personale), 10 (penali) e 12 (foro competente). Il Subappaltatore ____________»\n\nQuell'ultimo capoverso è la riga che quasi tutti dimenticano: alcune clausole, quando il contratto è predisposto da una parte sola, richiedono una seconda sottoscrizione specifica per essere efficaci. Senza quella firma, la penale che hai scritto con tanta cura rischia di non valere.",
      },
      {
        type: "section",
        heading: "Come Adattarlo al Tuo Cantiere in Venti Minuti",
        body: "Il modello lo fai vidimare una volta. Poi, a ogni nuovo subappalto, la sequenza è sempre la stessa e sta in quattro passaggi.\n\nPrimo: gli allegati. Sono la parte che fa la differenza in caso di lite, e sono l'unica parte che cambia davvero ogni volta. Computo con quantità e prezzi unitari, elaborati grafici, capitolato, cronoprogramma. Vanno allegati e richiamati in contratto: un contratto perfetto senza computo allegato è una discussione sulle quantità rimandata di sei mesi.\n\nSecondo: le esclusioni. È il campo su cui si litiga di più e quello che si compila con più fretta. Scrivi cosa non è compreso in modo esplicito — ponteggi, tiro in alto, pulizia finale, smaltimenti, assistenze murarie, allacci — perché tutto ciò che non è escluso, in caso di contestazione, si presume compreso o comunque diventa oggetto di trattativa.\n\nTerzo: i numeri. Percentuale della ritenuta, penale giornaliera, massimale RCT, giorni di preavviso, giorni di abbandono che fanno scattare la risoluzione. Sono cinque numeri: decidi una volta la tua politica aziendale e tienila uguale su tutti i subappalti, così eviti di doverla ripensare — e di doverla difendere — ogni volta.\n\nQuarto: la verifica documentale prima della firma, non dopo. È il passaggio che salta più spesso, perché il cantiere ha fretta e la squadra è già in strada. Il contratto firmato dopo l'ingresso in cantiere lascia scoperti proprio i giorni di rischio massimo, che sono i primi.\n\nUn'ultima raccomandazione, che vale più di tutto il testo qui sopra: questo è un modello, non una consulenza. Le clausole che pesano — penali, risoluzione, pagamento diretto — vanno tarate sul tuo modo di lavorare e sul contratto principale che hai firmato a monte. Un'ora di legale sul modello, una volta sola, è l'investimento con il ritorno più alto di tutta la gestione dei subappalti.",
      },
      {
        type: "section",
        heading: "Reverse Charge: Come si Fattura Davvero un Subappalto Edile",
        body: "È il punto in cui si sbaglia più spesso, e l'errore non è una svista contabile: è una sanzione.\n\nNei rapporti fra imprese del settore edile, per le prestazioni rese da subappaltatori nei confronti dell'impresa appaltatrice, si applica in genere il meccanismo dell'inversione contabile previsto dall'art. 17, comma 6, del DPR 633/72. In pratica il subappaltatore emette fattura senza addebitare l'IVA, indicando la norma di riferimento, e sei tu appaltatore a integrare il documento e ad assolvere l'imposta.\n\nLe conseguenze pratiche sono due, e vanno capite prima di firmare. La prima riguarda la cassa: pagando il subappaltatore al netto dell'IVA, l'esborso finanziario è più basso di quanto la maggior parte delle imprese si aspetta quando fa il budget di commessa. La seconda riguarda gli errori: se il subappaltatore emette la fattura con IVA quando andava in reverse charge, o viceversa, il problema non resta suo. Va gestito prima, non in sede di registrazione.\n\nL'ambito di applicazione, però, non è automatico per qualunque prestazione: dipende dal tipo di operazione, dai codici attività e dalla natura del rapporto contrattuale, e ci sono casi — a partire dai rapporti diretti con il committente — che seguono regole diverse. La regola operativa è semplice: prima di emettere il primo documento, verifica il regime con il tuo commercialista e scrivilo nel contratto, così entrambe le parti fatturano allo stesso modo per tutta la durata dei lavori. Un contratto che dice come si fattura evita il novanta per cento delle note di credito.",
      },
      {
        type: "section",
        heading: "I 3 Punti che Valgono Più Soldi di Tutti",
        body: "Primo: nessun pagamento senza DURC. Mai, nemmeno un acconto piccolo. La responsabilità solidale dura due anni e non guarda gli importi. Secondo: ciò che è promesso a voce non esiste. Varianti, extra e proroghe valgono solo per iscritto — basta anche una mail, se il contratto lo prevede. Terzo: le scadenze documenti vanno tracciate. Un DURC scade dopo 120 giorni. Un'idoneità sanitaria dopo un anno. Un documento scaduto in cantiere è una sanzione tua, non del subappaltatore. Un gestionale di cantiere con lo scadenzario documenti dei subappaltatori ti avvisa prima, non dopo. Per il quadro completo della normativa, leggi anche la guida al subappalto in edilizia sul blog. Ognuno di questi tre punti, ignorato, presenta un conto a quattro zeri.",
      },
      {
        type: "list",
        heading: "Gli Errori che si Pagano Cari",
        items: [
          "Contratto firmato dopo l'ingresso in cantiere: sei scoperto proprio nei giorni di rischio massimo",
          "Computo e disegni non allegati: ogni contestazione sulle quantità diventa parola contro parola",
          "DURC chiesto solo alla firma e mai più: vale 120 giorni, su un cantiere di 8 mesi servono 2-3 verifiche",
          "Ritenuta di garanzia applicata senza clausola scritta: il subappaltatore può pretendere il pagamento integrale",
          "Varianti concordate a voce al telefono: a fine cantiere valgono zero, da entrambe le parti",
          "Assicurazione RCT mai verificata: un danno a terzi senza copertura risale la filiera e arriva a te",
        ],
      },
      {
        type: "section",
        heading: "In Sintesi: le Sette Cose da Ricordare",
        body: "Primo: verifica che quello che stai per firmare sia davvero un subappalto — se gli operai lavorano con i tuoi mezzi e sotto le tue direttive, il nome sul documento non ti protegge. Secondo: l'autorizzazione del committente serve sempre, nel privato per l'art. 1656 c.c. e nel pubblico secondo il Codice, e senza di quella rischi la risoluzione del contratto principale. Terzo: la responsabilità solidale su retribuzioni e contributi dura due anni e non guarda gli importi, quindi nessun pagamento senza DURC, nemmeno un acconto da mille euro. Quarto: gli allegati valgono quanto il contratto — computo, disegni, capitolato e cronoprogramma richiamati come parte integrante, altrimenti ogni contestazione sulle quantità è parola contro parola. Quinto: le esclusioni si scrivono per esteso, perché tutto ciò che non è escluso finisce per essere discusso. Sesto: ritenuta di garanzia e penali esistono solo se sono scritte, e alcune clausole richiedono la doppia sottoscrizione per essere efficaci. Settimo: le scadenze dei documenti vanno tracciate, non ricordate — un DURC vale 120 giorni e su un cantiere di otto mesi ne servono almeno due o tre.",
      },
      {
        type: "cta",
        heading: "Contratti, DURC e Scadenze dei Subappaltatori in un Posto Solo",
        body: "Con Edilizia in Cloud gestisci contratti, DURC, scadenze documenti e pagamenti dei subappaltatori in un unico posto, con avvisi automatici prima che un documento scada. Provalo gratis per 31 giorni: il prossimo contratto lo prepari in 20 minuti.",
      },
    ],
  },
  {
    id: "t3",
    slug: "software-gestione-cantieri-gratis",
    title: "Software Gestione Cantieri Gratis: Dove Regge, Dove Cede",
    excerpt:
      "Il gratis va benissimo, finché regge. Cosa fai davvero con Excel, Trello e chat, dove si rompe con più cantieri e quanto ti costa in ore ogni settimana.",
    category: "Digitalizzazione",
    tags: ["software gestione cantieri gratis", "gestionale edilizia gratuito", "excel cantieri", "strumenti gratuiti edilizia"],
    publishedAt: "2026-07-25",
    readTime: 7,
    author: { name: "Florin Andriciuc", role: "Founder", avatar: FLO_AVATAR },
    coverImage:
      "/blog/covers/software-gestione-cantieri-gratis.jpg",
    faqs: [
      { q: "Esiste un software di gestione cantieri completamente gratis?", a: "No: un gestionale completo per l'edilizia, gratis per sempre, non esiste. Esistono strumenti generici gratuiti — Excel, Google Sheets, Trello, Drive — adattabili al cantiere, e versioni di prova dei gestionali verticali. I generici coprono pezzi singoli: un elenco, una tabella, un archivio. Non collegano ore, costi, preventivi e fatture tra loro." },
      { q: "Fino a che punto posso gestire i cantieri con Excel?", a: "Con 1-2 cantieri e una squadra piccola, Excel regge: un foglio per il preventivo, uno per le ore, uno per i costi. I problemi iniziano con più cantieri in parallelo: file duplicati, versioni diverse tra ufficio e cantiere, formule rotte, nessun dato in tempo reale. Il limite non è il numero di righe. È quante persone devono aggiornare gli stessi dati." },
      { q: "Quanto mi costa davvero gestire tutto gratis?", a: "Il costo è in ore. Raccogliere le ore per telefono, ricopiare dati tra fogli, cercare documenti nelle chat: per un'impresa da 5-10 persone sono tipicamente 4-6 ore a settimana. A 25 euro l'ora fanno 5.000-7.800 euro l'anno. Più gli errori che non vedi: ore non fatturate, materiali non addebitati." },
      { q: "Le versioni free dei software di project management vanno bene per l'edilizia?", a: "Organizzano liste, non cantieri. Trello, Asana o Notion in versione gratuita non sanno nulla di edilizia: niente ore per commessa, niente stato avanzamento lavori, niente DDT, niente margine per cantiere. Funzionano come lavagna attività per una squadra piccola. Non come controllo dei costi di commessa." },
      { q: "Quando ha senso passare da gratis a un gestionale a pagamento?", a: "A tre segnali: più di 2-3 cantieri in parallelo, un errore amministrativo che ti è già costato soldi (ore non fatturate, variante non addebitata, documento scaduto), o più di mezza giornata a settimana persa a rincorrere dati. Da lì, un abbonamento da 50-150 euro al mese costa meno del tempo che stai bruciando." },
    ],
    content: [
      {
        type: "intro",
        body: "Sabato mattina, di nuovo in ufficio. Sul desktop tre versioni dello stesso Excel, e non sai qual è quella buona. Il cliente intanto ha chiesto la variante. Un software di gestione cantieri gratis, completo e per sempre, non esiste: esistono strumenti generici gratuiti — Excel, Google Sheets, Trello, WhatsApp, Drive — che coprono pezzi del lavoro, e prove gratuite dei gestionali verticali. Qui trovi cosa ottieni gratis davvero, la scena esatta in cui il gratis si rompe, e il conto — in ore e in euro — di quanto ti sta già costando.",
      },
      {
        type: "section",
        heading: "Cosa Hai Gratis Oggi: la Mappa Onesta",
        body: "Diciamolo subito: il gratis va benissimo, finché va bene. Gratis oggi hai: fogli di calcolo — Excel con la licenza Office che probabilmente già paghi, o Google Sheets davvero gratuito — per preventivi, ore e costi. Trello o Asana in versione free per le liste attività. WhatsApp per le comunicazioni con le squadre. Google Drive o Dropbox base per i documenti. Google Calendar per la pianificazione. Messi insieme coprono le funzioni di base di un ufficio tecnico. E per chi parte — un artigiano solo, 2-3 persone, un cantiere alla volta — questa combinazione basta davvero. Nessuno deve venderti niente. Il problema non è partire. È il giorno in cui i cantieri diventano tre e le persone otto: da lì il gratis inizia a presentarti il conto.",
      },
      {
        type: "section",
        heading: "La Scena Esatta in Cui si Rompe",
        body: "Il cliente chiede la variante. Tu apri il preventivo: tre versioni, in tre cartelle diverse. Quale gli avevi mandato? Il limite del gratis non è la qualità dei singoli strumenti: è che non si parlano. Le ore segnate su WhatsApp non finiscono nel costo della commessa. Il preventivo in Excel non si confronta da solo con i costi reali. Il DDT fotografato in chat non aggiorna nessun magazzino. Ogni passaggio lo fai tu, a mano, la sera o il sabato. E con più cantieri arrivano i classici: la formula rotta che nessuno nota per un mese, il documento del subappaltatore scaduto che salta fuori durante l'ispezione. Soprattutto: nessun foglio ti dice la sola cosa che conta. Su questo cantiere sto guadagnando o perdendo?",
      },
      {
        type: "list",
        heading: "Facciamo il Conto Insieme: Ore per Euro",
        items: [
          "Raccolta ore a voce o su carta: 2-3 ore a settimana di telefonate e trascrizioni per una squadra di 8-10 persone",
          "Ricopiatura dati tra fogli: 1-2 ore a settimana, con gli errori di battitura che finiscono nei conti",
          "Totale: 4-6 ore a settimana. Prendi la cifra bassa: 4 ore x 25 euro l'ora = 100 euro. A settimana",
          "100 euro x 52 settimane = 5.200 euro l'anno. Solo di tempo. Con 6 ore arrivi a 7.800",
          "Aggiungi le ore dimenticate: anche solo 2 ore a settimana non fatturate = oltre 3.000 euro l'anno a prezzi medi",
          "E le varianti fatte e mai addebitate perché non tracciate: da 500 a 5.000 euro a cantiere",
          "Totale tipico per un'impresa da 5-10 persone: 5.000-10.000 euro l'anno. Il gratis più caro che ci sia",
        ],
      },
      {
        type: "section",
        heading: "La Domanda Giusta: Non Quanto Costa, ma Quanto Ti Mangia",
        body: "Il confronto vero non è gratis contro abbonamento. È ore contro euro. Cinque ore a settimana su fogli e chat, al tuo costo orario reale, valgono più di qualsiasi canone. E sono ore tolte a preventivi, sopralluoghi e clienti: le uniche attività che portano fatturato. Poi c'è il costo che non vedi. Senza dati collegati, il margine reale di un cantiere lo scopri a lavori finiti. Quando è troppo tardi per correggere. Chi monitora i costi in tempo reale interviene sulle commesse in perdita prima della fine. È lì che un gestionale ripaga l'abbonamento: non nella grafica dei report, ma nel cantiere in perdita fermato in tempo.",
      },
      {
        type: "section",
        heading: "La Via di Mezzo: il Test con i Tuoi Numeri",
        body: "Tra il gratis per sempre con i suoi costi nascosti e l'acquisto al buio c'è una terza via: la prova gratuita di un gestionale verticale per l'edilizia. Con 31 giorni di prova completa fai un test vero. Carichi un cantiere reale. Fai timbrare le ore alla squadra per due settimane. Emetti un paio di preventivi edili dal listino. A fine mese confronti i numeri con il tuo metodo attuale. Se il tempo risparmiato e gli errori evitati non valgono l'abbonamento, torni ai fogli senza aver speso un euro. Se invece trovi ore mai fatturate e margini diversi da come li immaginavi — capita a molti — hai la risposta. Per capire le cifre in gioco, sul blog trovi la guida su quanto costa un gestionale per un'impresa edile.",
      },
      {
        type: "section",
        heading: "Verdetto da Imprenditore a Imprenditore",
        body: "Da solo o in due, con un cantiere alla volta? Resta sul gratis: un foglio ore fatto bene e un modello di preventivo curato bastano, davvero. Con una squadra e più cantieri? Il gratis ti sta già costando più di un abbonamento. Solo che il costo è spalmato in ore serali e ricavi mancati, quindi in fattura non lo vedi. In quel caso l'unica scelta razionale è misurare: un mese di prova gratuita con dati veri, e decidi sui numeri tuoi. Non sulle promesse di un venditore — nemmeno sulle mie. I sabati in ufficio, intanto, hanno un prezzo. E lo conosci già.",
      },
      {
        type: "cta",
        heading: "Riprenditi il Sabato: Fai il Test con un Cantiere Vero",
        body: "Prova Edilizia in Cloud gratis per 31 giorni: cantieri, ore, preventivi e costi collegati tra loro. Se non fa per te, torni ai fogli senza aver perso nulla — ma almeno l'avrai misurato.",
      },
    ],
  },
  {
    id: "t4",
    slug: "app-gestione-cantieri-gratis",
    title: "App Gestione Cantieri Gratis: Dove Arrivano Davvero",
    excerpt:
      "Le app gratuite registrano tutto e non collegano niente: ore, SAL e DDT restano in chat. Il confronto onesto con un'app di cantiere vera, numeri alla mano.",
    category: "Digitalizzazione",
    tags: ["app gestione cantieri gratis", "app cantiere", "app edilizia gratuita", "gestione cantiere da smartphone"],
    publishedAt: "2026-07-25",
    readTime: 6,
    author: { name: "Florin Andriciuc", role: "Founder", avatar: FLO_AVATAR },
    coverImage:
      "/blog/covers/app-gestione-cantieri-gratis.jpg",
    faqs: [
      { q: "Quali app gratuite si usano di più in cantiere?", a: "WhatsApp per comunicazioni e foto, Google Foto o Drive per l'archivio immagini, Google Keep o Notes per gli appunti, Trello per le liste attività, Google Calendar per la pianificazione e fogli Google per le ore. Coprono comunicazione e memoria. Nessuna collega quello che registri ai costi o alla fatturazione della commessa." },
      { q: "Posso rilevare le presenze della squadra con un'app gratuita?", a: "Puoi farti mandare un messaggio a inizio e fine turno, o usare un foglio condiviso. Con 2-3 persone funziona. Con squadre più grandi diventa trascrizione: qualcuno trasforma i messaggi in ore per cantiere, ogni settimana. Le app di timbratura vere, con GPS e ore già assegnate alla commessa, sono quasi sempre a pagamento: pochi euro a dipendente al mese." },
      { q: "Cosa significa che le app gratuite non collegano i dati?", a: "Significa che il lavoro lo finisci tu, in ufficio. La foto del DDT resta in chat: nessuno scarica la merce dal magazzino né la addebita al cantiere. Le ore scritte su Keep non diventano costo manodopera. Le foto di avanzamento non generano lo stato avanzamento lavori da fatturare. Ogni informazione va ricopiata a mano: è lì che si perdono ore e si infilano gli errori." },
      { q: "Un'app verticale per l'edilizia quanto costa rispetto al gratis?", a: "Per una piccola impresa, in genere 50-150 euro al mese tutto compreso, spesso con utenti operai illimitati o a costo ridotto. Il confronto va fatto con le 4-6 ore a settimana di trascrizioni e telefonate che il gratis richiede: a costi orari reali, se ti fa risparmiare anche solo un'ora a settimana, si ripaga." },
      { q: "La mia squadra non è pratica di tecnologia: ce la fa con un'app di cantiere?", a: "Se usa WhatsApp, ce la fa. Un'app pensata per il cantiere chiede un tocco per timbrare e una foto più due righe per il rapportino: meno passaggi di una telefonata più un foglio. Parti dai capisquadra per le prime due settimane, poi estendi al resto della squadra." },
      { q: "Come faccio una prova seria di un'app di cantiere?", a: "Un cantiere attivo, un mese di prova gratuita, dati veri. Timbrature al posto dei messaggi, rapportini con foto a fine giornata, DDT fotografati nell'app. A fine mese confronti: ore di trascrizione risparmiate, errori trovati, e se il costo manodopera per commessa corrisponde a quello che credevi. Decidi sui tuoi numeri." },
    ],
    content: [
      {
        type: "intro",
        body: "Ore 19:40. Il gruppo WhatsApp del cantiere segna 118 messaggi. Da qualche parte, lì in mezzo, c'è il DDT di stamattina. Le app di gestione cantieri gratis sono quasi sempre app generiche adattate: WhatsApp per foto e comunicazioni, Google Keep per le note, Trello per le attività, fogli condivisi per le ore. Registrano tutto, e in cantiere funzionano. Ma niente di ciò che registri si collega a ore, SAL, DDT e costi della commessa. Il collegamento sei tu. A mano, fuori orario.",
      },
      {
        type: "section",
        heading: "Cosa Fanno Bene le App Gratuite (Sul Serio)",
        body: "Diamo al gratis quello che merita. WhatsApp ha risolto la comunicazione di cantiere: foto in tempo reale, gruppi per squadra, note vocali. Google Foto archivia migliaia di immagini georeferenziate senza costi. Keep e le note del telefono battono il taccuino di carta. Trello in versione free tiene una lavagna attività decorosa per una squadra piccola. Un foglio Google condiviso raccoglie le ore, se la squadra è disciplinata. Per un artigiano con 1-2 collaboratori e un cantiere alla volta, questo pacchetto copre la giornata operativa. È quello che usa la maggioranza delle micro imprese italiane, e fin qui fa bene così. Nessun motivo di spendere un euro.",
      },
      {
        type: "section",
        heading: "Il Punto Cieco: i Soldi",
        body: "Il gratis registra. Non collega. E i soldi, in un'impresa edile, stanno tutti nel collegamento: tra quello che succede in cantiere e quello che finisce in fattura. Le ore in chat non diventano costo manodopera della commessa: le ricopia qualcuno, tipicamente tu, la sera. La foto del DDT non scarica il magazzino né addebita il materiale al cantiere giusto. Le foto di avanzamento non producono lo stato avanzamento lavori da mandare in fattura: il SAL lo ricostruisci a memoria, a fine mese. E nessuna app generica sa dirti quante ore sono andate su ogni cantiere questa settimana. Che è il numero da cui dipende il tuo margine. Prova a chiedertelo adesso: quante ore ha preso il cantiere di via Verdi, questa settimana? Se la risposta è un giro di telefonate, il punto cieco è lì. Tutto il resto è contorno. Questo numero, quando manca, costa caro.",
      },
      {
        type: "list",
        heading: "Confronto Onesto: App Gratuite vs App Verticale",
        items: [
          "Presenze — Gratis: messaggio in chat, poi trascrizione a mano. Verticale: timbratura digitale con GPS, ore già sulla commessa giusta",
          "Rapportino — Gratis: foto sparse in chat, ricostruzione a memoria. Verticale: foto, note e fasi archiviate per cantiere",
          "DDT e materiali — Gratis: foto in galleria, nessun addebito. Verticale: DDT registrato, collegato a magazzino e commessa",
          "SAL — Gratis: ricostruito a fine mese da foto e memoria. Verticale: avanzamento registrato in cantiere, SAL pronto da fatturare",
          "Costo commessa — Gratis: lo scopri a lavori finiti, se lo calcoli. Verticale: ore e materiali sommati in tempo reale",
          "Prezzo — Gratis: 0 euro al mese, più 4-6 ore a settimana di ufficio. Verticale: 50-150 euro al mese, trascrizioni azzerate",
        ],
      },
      {
        type: "section",
        heading: "Il Punto di Rottura: Quando le Chat Non Bastano Più",
        body: "Arriva quasi sempre allo stesso modo. Terzo cantiere in parallelo. Squadra sopra le 5-6 persone. E il sabato mattina passato a ricostruire la settimana da tre gruppi WhatsApp. I segnali classici: ore che non tornano tra quanto dicono gli operai e quanto ricordi tu. Materiali comprati due volte, perché la foto del DDT era sepolta in chat. Un SAL fatturato con tre settimane di ritardo, perché andava ricostruito. E tre settimane di ritardo sulla fattura sono tre settimane senza cassa: i fornitori, intanto, non aspettano. Ogni episodio vale da decine a centinaia di euro. Sommali su un anno: superano ampiamente il costo di qualsiasi app verticale. A quel punto il gratis non è più gratis. È solo non fatturato.",
      },
      {
        type: "section",
        heading: "Come Decidere Senza Farti Vendere Niente",
        body: "Regola semplice. Se le chat e le note ti bastano e la sera non ricopi dati: resta sul gratis, davvero. Nessuna app ti serve solo perché ce l'hanno gli altri. Se invece riconosci i segnali del punto di rottura, fai un test misurabile. Non una demo guardata di fretta: un test, con la tua squadra e i tuoi numeri. Prendi un'app pensata per il cantiere — timbrature, rapportini, DDT e avanzamento collegati alla commessa — e usala su un cantiere vero, per un mese di prova gratuita. Il gestionale di cantiere giusto per te è quello che la squadra usa senza che tu debba rincorrerla. Se dopo due settimane i capisquadra timbrano e mandano rapportini da soli, il test è riuscito. Per il metodo completo di passaggio dalla carta al digitale, leggi la guida alla gestione digitale del cantiere sul blog. Un mese di test: o ti libera il sabato, o ti conferma che il gratis ti basta ancora.",
      },
      {
        type: "cta",
        heading: "Svuota la Chat: un'App di Cantiere Vera, 31 Giorni Gratis",
        body: "Prova l'app mobile di Edilizia in Cloud: timbrature GPS, rapportini con foto, DDT e avanzamento lavori collegati alla commessa. 31 giorni gratis. La squadra la impara in un giorno — e il DDT non lo cerchi più tra 118 messaggi.",
      },
    ],
  },
  {
    id: "t5",
    slug: "computo-metrico-gratis",
    title: "Computo Metrico Gratis: Strumenti Veri e Punti di Rottura",
    excerpt:
      "Computo metrico gratis con foglio di calcolo e prezzario regionale: come impostarlo bene e i tre punti esatti dove il gratis si rompe e ti costa margine.",
    category: "Digitalizzazione",
    tags: ["computo metrico gratis", "prezzari regionali", "template computo metrico", "computo metrico excel"],
    publishedAt: "2026-07-25",
    readTime: 7,
    author: { name: "Florin Andriciuc", role: "Founder", avatar: FLO_AVATAR },
    coverImage:
      "/blog/covers/computo-metrico-gratis.jpg",
    faqs: [
      { q: "Posso fare un computo metrico serio con Excel o Google Sheets?", a: "Sì, per lavori semplici. Imposti colonne per codice voce, descrizione, unità di misura, parti uguali, dimensioni, quantità, prezzo unitario e totale, con le somme per categoria. Per una ristrutturazione da 50-100 voci funziona. I guai iniziano con le revisioni: ogni modifica va propagata a mano, e una formula rotta falsa il totale senza avvisarti." },
      { q: "Dove trovo prezzari gratuiti per il computo metrico?", a: "Sul sito della tua Regione. Quasi tutte pubblicano gratuitamente il prezzario delle opere pubbliche, aggiornato di norma ogni anno, scaricabile in PDF o Excel. È la base di prezzo più difendibile davanti a committente e direttore lavori. Ma sono prezzi medi: vanno confrontati con i tuoi costi reali di manodopera e fornitura." },
      { q: "Che differenza c'è tra computo metrico e computo metrico estimativo?", a: "Il computo metrico elenca le lavorazioni con le sole quantità: mq, mc, ml, cadauno. L'estimativo aggiunge i prezzi unitari e i totali — quantità per prezzo, voce per voce — fino all'importo complessivo dei lavori. Nella pratica di impresa si usa quasi sempre l'estimativo: è la base del preventivo e del contratto." },
      { q: "I prezzi del prezzario regionale sono quelli a cui devo vendere?", a: "No: sono prezzi di riferimento, costruiti su medie regionali. Includono già spese generali e utile d'impresa in percentuali standard — tipicamente 15% e 10% — calcolati su un'impresa tipo che non è la tua. I tuoi costi veri di squadra, mezzi e fornitori possono scostarsi del 10-20%. Usa il prezzario come base e correggi con i tuoi numeri: vendere a listino senza verifica è il modo classico di lavorare in pari." },
      { q: "Quando gli strumenti gratuiti non bastano più per il computo?", a: "In tre situazioni: quando le revisioni diventano frequenti (ogni variante rifà somme e controlli a mano), quando dal computo devi generare il preventivo e poi confrontarlo con i costi reali a consuntivo, e quando i computi sono decine l'anno e ogni volta riparti da zero invece di riusare voci e prezzi già lavorati." },
    ],
    content: [
      {
        type: "intro",
        body: "Il progettista cambia i disegni. Il cliente cambia i sanitari. Tu riapri il foglio: terza revisione, e il totale in fondo è rimasto alla prima. Fare un computo metrico gratis si può: bastano un foglio di calcolo impostato bene, il prezzario regionale scaricabile senza costi e un metodo di misurazione ordinato. Qui trovi come strutturare il computo, dove scaricare i prezzi ufficiali e i tre punti esatti in cui gli strumenti gratuiti si rompono. Perché è in quei tre punti che il margine se ne va.",
      },
      {"type": "section", "heading": "Un esempio di computo con due aperture", "body": "Per una parete larga 6 metri e alta 2,80 parti da 16,80 m². Una porta da 0,90 per 2,10 e una finestra da 1,20 per 1,50 occupano 3,69 m². La superficie geometrica netta è 13,11 m². A 24 €/m² ottieni 314,64 €. Conserva le misure lorde e le detrazioni in colonne separate per poter applicare il criterio di misurazione previsto dal capitolato.\n\n[Organizzare le lavorazioni dopo il computo](/blog/come-organizzare-cantiere-edile/)"},
      {
        type: "section",
        heading: "I Tre Strumenti Gratuiti che Funzionano Davvero",
        body: "Tre pezzi, tutti a costo zero. Primo: un foglio di calcolo — Google Sheets è gratuito, Excel probabilmente lo hai già. Secondo: il prezzario della tua Regione, scaricabile gratis dal sito istituzionale in PDF o Excel, aggiornato di norma ogni anno. È la fonte di prezzo più difendibile che esista davanti a committenti e direttori lavori. Terzo: un template impostato bene, che costruisci una volta e riusi per sempre. Con questi tre strumenti fai computi corretti per ristrutturazioni e lavori medi senza spendere un euro. Il punto non è lo strumento: è il metodo. Ed è il metodo che separa un computo da una lista della spesa. E un lavoro in utile da uno in pari.",
      },
      {
        type: "list",
        heading: "Come Impostare il Foglio: le Colonne Giuste",
        items: [
          "N. voce e codice prezzario (es. 1C.01.050): il codice ti collega al prezzario e rende il computo verificabile",
          "Descrizione della lavorazione: completa, non abbreviata — è quella che finisce nel contratto",
          "Unità di misura: mq, mc, ml, cad, kg, a corpo — mai lasciarla implicita",
          "Parti uguali e dimensioni (lunghezza, larghezza, altezza): la quantità deve essere ricostruibile, non un numero secco",
          "Quantità totale, prezzo unitario, importo voce (quantità x prezzo, con formula)",
          "Subtotali per categoria (demolizioni, murature, impianti, finiture) e riepilogo finale con incidenza percentuale di ogni categoria",
        ],
      },
      {
        type: "section",
        heading: "Le Quattro Regole del Computo Corretto",
        body: "Prima regola: misura dal disegno o dal rilievo, mai a occhio. E scrivi le misure parziali: chiunque — incluso te fra sei mesi — deve poter ricostruire come è nata la quantità. Seconda: segui l'ordine cronologico del cantiere, dalle demolizioni alle finiture. Un computo in ordine di lavorazione si controlla in metà tempo. Terza: aggiungi sempre gli sfridi secondo la lavorazione — tipicamente 5-10% su pavimenti e rivestimenti, 10-15% su alcune lavorazioni di taglio — e le voci che tutti dimenticano: ponteggi, smaltimenti, pulizie finali, oneri della sicurezza. Quarta: chiudi con il riepilogo per categorie e guarda le incidenze. Se gli impianti pesano il 60% su una ristrutturazione ordinaria, c'è un errore. Meglio accorgertene tu adesso che il cliente dopo. A preventivo firmato, quell'errore ha il tuo nome sopra.",
      },
      {
        type: "section",
        heading: "Prezzario Gratuito Sì, ma con la Testa",
        body: "Il prezzario regionale è gratis e autorevole. Ma è una media, non la tua impresa. Dentro ogni prezzo ci sono già spese generali e utile in percentuali standard — di norma 15% e 10% — calcolati su un'impresa tipo. La tua paga oraria effettiva, i prezzi dei tuoi fornitori, la distanza del cantiere possono scostarsi del 10-20%, in entrambe le direzioni. Il metodo giusto: usa il prezzario come scheletro e verifica con i tuoi numeri veri le 10-15 voci che pesano di più sul totale. L'80% dell'importo di un computo sta tipicamente nel 20% delle voci. È lì che si decide se il lavoro rende, non sulle minuterie. Copiare il listino senza verificarlo è firmare margini che non conosci.",
      },
      {
        type: "section",
        heading: "I Tre Punti Esatti Dove il Gratis si Rompe",
        body: "Il foglio di calcolo regge finché il computo sta fermo. Poi si rompe, sempre negli stessi tre punti. Le revisioni: il cliente cambia idea, il progettista aggiorna i disegni, e ogni giro va propagato a mano su quantità, totali e riepiloghi. Alla terza revisione gli errori sono statisticamente certi. Le varianti in corso d'opera: andrebbero computate come voci nuove e trasformate in preventivo integrativo. Nel foglio finiscono come righe aggiunte in fondo, e a fine cantiere non distingui più cosa era contratto e cosa variante. Cioè non sai cosa farti pagare. Il consuntivo: il computo dice cosa dovevi fare, ma non si confronta da solo con ore e materiali reali. Il margine vero lo scopri, se va bene, mesi dopo la chiusura. Tre punti diversi, stesso prezzo: margine che se ne va senza che tu lo veda passare.",
      },
      {
        type: "section",
        heading: "Il Percorso Sensato",
        body: "Pochi computi l'anno, su lavori lineari? Foglio più prezzario regionale, fatti bene, bastano: questa guida e il template a colonne ti mettono in condizione di partire oggi. Computi a decine, con revisioni e varianti frequenti? Fatti la domanda giusta: quante ore passi a rifare somme e a ricostruire varianti, e quante voci riscrivi da zero ogni volta? Sopra le 3-4 ore a settimana, uno strumento con listino personale, voci riusabili e collegamento tra computo, preventivo e consuntivo costa meno del tempo che il foglio ti mangia. Per la parte di metodo, leggi anche la guida completa al computo metrico estimativo sul blog. Computo e preventivo edile sono due facce dello stesso documento: chi li tratta insieme lavora una volta sola. Chi li tratta separati paga il lavoro due volte.",
      },
      {
        type: "cta",
        heading: "Dal Computo al Preventivo in un Passaggio, Varianti Comprese",
        body: "Con Edilizia in Cloud il computo diventa preventivo con un clic: listino tuo, voci riusabili, varianti tracciate e confronto con i costi reali a consuntivo. Provalo gratis per 31 giorni: la prossima revisione non la rifai a mano.",
      },
    ],
  },
  {
    id: "t6",
    slug: "gestionale-edilizia-opinioni",
    title: "Gestionale Edilizia Opinioni: Cosa Raccontano i Titolari",
    excerpt:
      "Chi lo usa non fa più la bolletta di ore il venerdì. Chi lo molla cita avviamento e assistenza. Le opinioni vere delle imprese sui gestionali edilizia.",
    category: "Digitalizzazione",
    tags: ["gestionale edilizia opinioni", "recensioni gestionale edile", "scegliere gestionale edilizia", "software edilizia recensioni"],
    publishedAt: "2026-07-25",
    readTime: 8,
    author: { name: "Florin Andriciuc", role: "Founder", avatar: FLO_AVATAR },
    coverImage:
      "/blog/covers/gestionale-edilizia-opinioni.jpg",
    faqs: [
      { q: "Cosa apprezzano di più le imprese edili nei gestionali?", a: "Tre cose tornano in quasi tutte le opinioni positive: il tempo amministrativo recuperato (tipicamente 4-8 ore a settimana tra ore, documenti e fatturazione), i margini di commessa visibili mentre il cantiere è aperto e non a lavori finiti, e la fine dei dati sparsi tra chat, fogli e carta. Un titolare contento cita quasi sempre almeno una di queste tre." },
      { q: "Qual è la lamentela più frequente sui gestionali edilizia?", a: "La curva di apprendimento: le prime 2-4 settimane richiedono disciplina, la squadra cambia abitudini, i dati vanno caricati. La seconda è l'assistenza lenta o solo via ticket. La terza riguarda i gestionali generici adattati all'edilizia: mancano SAL, subappalti, Cassa Edile, e l'impresa paga per qualcosa che copre metà del lavoro." },
      { q: "Le recensioni online dei gestionali sono affidabili?", a: "In parte. Guarda tre cose: la data (una recensione di 3-4 anni fa descrive un software che non esiste più), chi scrive (l'opinione di uno studio di progettazione vale poco per un'impresa da 10 operai) e la specificità (una recensione utile cita funzioni e numeri, non giudizi a 5 o 1 stelle). Dieci recensioni recenti e specifiche valgono più di cento generiche." },
      { q: "Meglio un gestionale verticale per l'edilizia o uno generico più economico?", a: "Le opinioni delle imprese su questo sono nette: il generico costa meno all'inizio e delude dopo. Non parla la lingua del cantiere: niente SAL, commesse, subappalti, DURC. Il verticale costa qualcosa in più e copre il flusso vero: preventivo, cantiere, ore, costi, fattura. Il risparmio del generico si consuma in adattamenti e doppi inserimenti nel giro di pochi mesi." },
      { q: "Quanto dura davvero l'avviamento di un gestionale in un'impresa edile?", a: "Dalle esperienze ricorrenti: 1-2 settimane per configurare azienda, listini e cantieri attivi; 2-4 settimane perché la squadra prenda il ritmo su timbrature e rapportini; 2-3 mesi per avere dati storici sufficienti a leggere i margini con fiducia. Chi parte con un solo cantiere pilota e poi estende arriva a regime prima di chi migra tutto insieme." },
      { q: "Che domande devo fare in demo per non farmi incantare?", a: "Cinque: posso vedere il flusso completo preventivo-cantiere-SAL-fattura con dati miei? Quanto costa davvero a regime, utenti operai inclusi? L'assistenza risponde al telefono in italiano, e in quanto tempo? Se me ne vado, come riporto fuori i miei dati? Posso parlare con un cliente simile a me per dimensione e mestiere? Le risposte vaghe a queste cinque valgono più di qualsiasi recensione." },
    ],
    content: [
      {
        type: "intro",
        body: "Il venerdì sera facevi la bolletta delle ore: telefonate ai capisquadra, foglietti, memoria. Chi usa un gestionale racconta che il venerdì, adesso, torna a casa. Le opinioni delle imprese edili sui gestionali si somigliano tutte: chi li usa bene cita tempo amministrativo dimezzato e margini finalmente visibili; chi li abbandona cita avviamento faticoso, assistenza lenta o software generici travestiti da edilizia. Qui trovi i pro e i contro ricorrenti raccontati per situazioni, come leggere le recensioni e le domande da fare in demo.",
      },
      {
        type: "section",
        heading: "I Pro: le Scene che Raccontano i Titolari",
        body: "Mettendo in fila le esperienze di titolari di imprese da 3 a 50 persone, tornano sempre le stesse scene. Il venerdì senza bolletta di ore: 4-8 ore a settimana recuperate su raccolta ore, ricerca documenti e preparazione fatture. Quasi sempre ore serali o del sabato, cioè le più odiate. Poi il cantiere che si scopre in perdita mentre è ancora aperto: più di un titolare racconta di commesse che credeva in utile e non lo erano — e viceversa. Scoprirlo a cantiere aperto significa poter correggere. Scoprirlo dopo significa solo pagare. Terza scena: la fine della caccia al documento. Ore, DDT, foto, contratti e scadenze in un posto solo, invece di tre chat e due archivi. Chi vive queste tre scene, in genere, non torna indietro.",
      },
      {
        type: "section",
        heading: "I Contro: Quello che il Venditore Non Ti Dice",
        body: "Le opinioni negative sono altrettanto istruttive, e girano su tre temi. La salita iniziale: le prime 2-4 settimane chiedono disciplina — la squadra cambia abitudini, i listini vanno caricati. Se il titolare non ci crede per primo, il progetto muore lì: è la causa numero uno degli abbandoni. I costi che crescono: moduli extra, utenti aggiuntivi, formazione a pagamento. Il prezzo di partenza e il prezzo a regime possono essere molto diversi, e scoprirlo dopo la firma brucia. L'assistenza: quando il cantiere è fermo e il programma non risponde, un ticket evaso in 48 ore non è un disservizio. È un danno economico. Nessuno di questi tre contro riguarda il concetto di gestionale: riguardano quale scegli e come lo avvii. E si evitano prima della firma. Non dopo.",
      },
      {
        type: "list",
        heading: "Come Leggere le Recensioni Senza Farti Ingannare",
        items: [
          "Guarda la data: una recensione di oltre 2 anni descrive un prodotto che nel software cloud non esiste più, nel bene e nel male",
          "Guarda chi scrive: l'opinione di un geometra libero professionista non vale per un'impresa con 15 operai, e viceversa",
          "Cerca i numeri: quanto tempo risparmiato, quanti utenti, quanti cantieri — le recensioni specifiche sono le uniche utili",
          "Diffida degli estremi: i 5 stelle entusiasti senza dettagli e gli 1 stella furiosi per un episodio dicono poco; il succo sta nelle 3-4 stelle argomentate",
          "Pesa i contro ricorrenti: un difetto citato una volta è un episodio, citato da 10 recensioni è una caratteristica del prodotto",
        ],
      },
      {
        type: "section",
        heading: "Verticale o Generico: Dove le Opinioni Convergono",
        body: "Se c'è un punto su cui le esperienze delle imprese edili convergono, è questo: i gestionali generici adattati all'edilizia deludono. Un CRM nato per i servizi non sa cosa sia un SAL. Non conosce commesse, subappalti, ritenute, Cassa Edile. Risultato: pieghi il tuo lavoro allo strumento, con campi riadattati e fogli Excel di contorno che dovevano sparire. Il gestionale edile verticale costa in genere qualcosa in più, ma il flusso — preventivo, cantiere, ore, SAL e fatturazione elettronica — è quello vero del mestiere. La domanda da farsi non è quanto costa al mese. È quanto del mio flusso copre davvero. Un software che ne copre metà lo paghi due volte: in abbonamento e in lavoro manuale residuo.",
      },
      {
        type: "quote",
        quote:
          "Ho provato due gestionali generici prima di arrivare a uno fatto per l'edilizia. La differenza l'ho capita alla prima commessa: non ho dovuto spiegare io al software cosa è un SAL.",
        author: "Titolare di impresa edile, 12 dipendenti, provincia di Brescia",
      },
      {
        type: "section",
        heading: "Le Domande da Fare in Demo (e le Risposte da Pretendere)",
        body: "La demo è il momento in cui le opinioni degli altri lasciano il posto ai fatti tuoi. Cinque domande. Uno: fammi vedere il flusso completo — dal preventivo alla fattura, passando per ore e SAL — con un caso simile ai miei cantieri, non con la demo preconfezionata. Due: il prezzo a regime, tutto incluso — utenti, operai, moduli, assistenza, formazione — per iscritto. Tre: assistenza in italiano, al telefono, con che tempi di risposta. Quattro: se tra due anni me ne vado, come esporto i miei dati? Cinque: fammi parlare con un cliente come me per dimensione e mestiere. Un fornitore serio risponde a tutte e cinque senza girarci intorno. Le risposte evasive in demo diventano problemi tuoi dopo la firma. E prima di firmare, pretendi una prova gratuita con i tuoi dati veri: è l'unica recensione di cui puoi fidarti al 100%. Per il metodo completo di valutazione, leggi anche la guida alla scelta del gestionale per l'edilizia.",
      },
      {
        type: "cta",
        heading: "La Recensione che Conta È la Tua: 31 Giorni Gratis",
        body: "Le opinioni degli altri ti portano fino alla porta. Il giudizio vero lo dai tu, con i tuoi cantieri. Prova Edilizia in Cloud gratis per 31 giorni, con assistenza in italiano inclusa.",
      },
    ],
  },
  {
    "id": "t7",
    "slug": "incentivi-digitalizzazione-edilizia-2026",
    "title": "Incentivi Digitalizzazione Edilizia 2026: Cosa C'è Davvero",
    "excerpt": "Incentivi digitalizzazione edilizia, aggiornati al 2027: credito cloud fino al 30%, iperammortamento, Sabatini, voucher e distinzione dei costi ammissibili.",
    "category": "Normativa",
    "tags": [
      "incentivi digitalizzazione edilizia",
      "transizione 5.0 edilizia",
      "voucher digitalizzazione",
      "bandi imprese edili 2026",
      "credito d’imposta cloud 2027",
      "iperammortamento software"
    ],
    "publishedAt": "2026-07-25",
    "updatedAt": "2027-01-01",
    "readTime": 12,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/incentivi-digitalizzazione-edilizia-2026.jpg",
    "faqs": [
      {
        "q": "Quali incentivi può valutare un’impresa edile nel 2027 per la digitalizzazione?",
        "a": "Iperammortamento per beni qualificati, nuovo credito per specifici canoni cloud, Nuova Sabatini, eventuali bandi camerali e regionali e formazione. Sono strumenti distinti, con condizioni, calendari e modalità di accesso proprie. Il precedente credito Transizione 5.0 non è riaperto in via generale."
      },
      {
        "q": "Il credito d’imposta cloud 2027 copre tutti i gestionali?",
        "a": "No. L’articolo 1, commi 57–60 della legge n. 242/2026 stabilisce un credito non superiore al 30% per canoni relativi ai beni immateriali dell’Allegato F del TUIR, con plafond nazionale di 30 milioni per anno 2027–2029. Occorre attendere le modalità attuative e verificare la specifica soluzione; non è uno sconto automatico."
      },
      {
        "q": "Il software gestionale SaaS rientra nell’iperammortamento?",
        "a": "La circolare MIMIT del 23 dicembre 2026 chiarisce che il normale canone periodico di servizio SaaS non è ammortizzabile ai fini della maggiorazione. Licenze e contratti pluriennali correttamente capitalizzati richiedono anche la qualificazione del bene e gli altri requisiti; la sola funzione amministrativa non basta. Il nuovo credito cloud è una misura distinta."
      },
      {
        "q": "Come funziona il Nuovo Piano Transizione 5.0?",
        "a": "È una maggiorazione del costo di beni strumentali qualificati per la deduzione fiscale delle quote ammesse, non un credito da compensare. Il comma 61 della legge 242/2026 estende il termine dell’articolo 364 al 30 giugno 2029. Verifica le regole operative aggiornate e le comunicazioni GSE applicabili."
      },
      {
        "q": "Cosa sono i voucher digitali delle Camere di Commercio?",
        "a": "Sono opportunità che possono essere pubblicate in singoli bandi per la digitalizzazione delle micro e piccole imprese. Non esiste un voucher universalmente aperto: verifica sul bando della Camera competente le spese ammissibili, i requisiti e il calendario. I PID aiutano a orientarsi."
      },
      {
        "q": "Gli incentivi finanziano anche la formazione della squadra?",
        "a": "Dipende dalla misura e dai costi specificamente ammessi. Esistono iniziative per piani formativi e bandi locali, ma non si presume che il costo di ogni ora interna o l'affiancamento software sia rimborsabile. Verifica requisiti, destinatari, modalità e documentazione."
      },
      {
        "q": "Da dove comincio concretamente?",
        "a": "Prepara un progetto con costi di acquisizione, abbonamenti, servizi e ore interne separati; misura le esigenze di ufficio e cantiere; verifica fonte e data del bando con il consulente prima di impegnare la spesa. Valuta il progetto comunque al costo pieno, senza contributi non confermati."
      }
    ],
    "content": [
      {
        "type": "intro",
        "body": "Aggiornamento del 1 gennaio 2027. Testo generato con IA.\n\nLa legge di bilancio 2027 introduce una novità importante per chi paga abbonamenti cloud: un credito d'imposta fino al 30% per determinati servizi informatici. Non è però uno sconto su qualsiasi gestionale. Riguarda canoni collegati ai beni immateriali dell'Allegato F del TUIR, nei limiti e secondo le condizioni della nuova misura. È diversa dall'iperammortamento, che riguarda il costo di beni qualificati e opera sull'imponibile delle imposte sui redditi. Per un'impresa edile il punto di partenza è dunque distinguere ciò che si acquista da ciò che si utilizza come servizio e da ciò che si spende per avviare il progetto.\n\nQuesta mappa, pubblicata originariamente nel luglio 2026, è aggiornata alla legge n. 242/2026 in vigore dal 1 gennaio 2027. Le cinque famiglie trattate restano: misure nazionali, Nuova Sabatini, iniziative camerali, bandi regionali e formazione. L'obiettivo è preparare un progetto economicamente sensato, verificando separatamente l'ammissibilità delle sue singole spese. Le fonti sono istituzionali e gli importi degli esempi sono ipotetici. Non stiamo calcolando il beneficio di una specifica azienda o certificando un prodotto."
      },
      {
        "type": "section",
        "heading": "Il progetto regge anche senza contributo?",
        "body": "Per il piano 2027 separa spese iniziali, canoni e ore interne. Con 2.400 € di avvio, 180 € al mese e 30 ore di formazione valorizzate a 28 €, il primo anno costa 5.400 €. Calcola prima il rientro sull’intero importo. Inserisci un eventuale contributo in uno scenario distinto, usando solo condizioni e tempi confermati per la tua impresa.\n\n[Simulare il calendario delle uscite](/blog/gestione-liquidita-impresa-edile/)\n\nNell'esempio il canone annuo è precisamente 2.160 euro. Le ore di formazione rappresentano una valorizzazione economica del lavoro interno, non necessariamente una nuova uscita bancaria di 840 euro. Se valuti il capitale da tenere a disposizione, ricostruisci quindi le uscite effettive separatamente: avvio, fatture ricorrenti ed eventuali servizi esterni. Se valuti invece la convenienza, considera anche le ore che sottrai a ufficio e cantieri durante l'avviamento.\n\nPer rendere la decisione confrontabile, tieni tre colonne: costo intero secondo contratto, costo potenzialmente ammissibile nella specifica misura e beneficio effettivamente ottenuto. Le prime due non coincidono per forza. La terza rimane da compilare, o pari a zero nello scenario di base, fino a quando la spettanza è accertata. Non abbassare il budget del progetto soltanto perché hai letto una percentuale sulla legge."
      },
      {
        "type": "section",
        "heading": "Perché le percentuali non bastano per decidere",
        "body": "Due aziende possono acquistare lo stesso programma e ottenere risultati fiscali differenti. Una può acquisire una licenza che rappresenta un bene immateriale nel bilancio; l'altra può pagare un servizio ricorrente. Un'attività può essere collegata a un processo produttivo verificabile, un'altra può servire alla sola amministrazione. Inoltre un contributo assegnato oggi può essere fruibile o incassabile più tardi. Il nome commerciale della piattaforma non determina da solo nessuno di questi elementi.\n\nPer questo, prima di inserire una cifra nel preventivo, identifica il testo in vigore, l'ente che gestisce la misura, il beneficiario, il periodo di spesa e la modalità di fruizione. Un credito compensabile, una maggiorazione fiscale e un contributo a fondo perduto non sono la stessa voce di cassa. Anche quando il vantaggio teorico è identico, la data in cui produce un effetto finanziario cambia."
      },
      {
        "type": "section",
        "heading": "Famiglia 1: tre misure nazionali da non confondere",
        "body": "Le domande ordinarie del credito Transizione 5.0 del biennio 2024–2025 sono chiuse, come indica la [pagina MIMIT sul Piano Transizione 5.0](https://www.mimit.gov.it/it/incentivi/piano-transizione-5-0/). Gli avvisi di dicembre 2026 sul contributo destinato a imprese con specifiche pratiche precedenti tecnicamente regolari ma rimaste senza risorse sono un percorso distinto. Non rappresentano una riapertura generica per qualsiasi nuovo investimento nel 2027.\n\nIl [Nuovo Piano Transizione 5.0 – Iperammortamento](https://www.mimit.gov.it/it/incentivi/nuovo-piano-transizione-5-0-iperammortamento) reintroduce una maggiorazione del costo di acquisizione di beni strumentali ammissibili. Incide sulle quote fiscalmente deducibili di ammortamento o di locazione finanziaria, non è un credito da compensare in F24. La pagina del Ministero descrive l'avvio nel 2026 e il percorso di comunicazioni al GSE. Il comma 61 dell'articolo 1 della nuova legge sostituisce nell'articolo 364 del TUIR il termine del 30 settembre 2028 con il 30 giugno 2029. Questa estensione non equivale ad una riapertura del vecchio credito e non sostituisce le istruzioni sulle comunicazioni e sui termini operativi: verifica quelli effettivamente aggiornati per la tua pratica.\n\nLa terza misura è il nuovo incentivo per specifici canoni cloud. Nasce dall'articolo 1, commi 57–60 della legge n. 242/2026, e va trattato come uno strumento autonomo. La modalità di contabilizzazione e l'elenco dei beni rilevanti non vanno confusi con l'esclusione del normale SaaS dalla maggiorazione dell'ammortamento. Una soluzione può essere utile all'azienda anche se non rientra in nessuna di queste misure."
      },
      {
        "type": "section",
        "heading": "Credito d’imposta cloud 2027: cosa prevede effettivamente la legge",
        "body": "La [legge 30 dicembre 2026, n. 242, nella Gazzetta Ufficiale](https://www.gazzettaufficiale.it/atto/serie_generale/caricaDettaglioAtto/originario?atto.codiceRedazionale=26G00262&atto.dataPubblicazioneGazzetta=2026-12-30), efficace dal 1 gennaio, prevede al comma 57 un contributo destinato alle imprese residenti e alle stabili organizzazioni italiane di soggetti non residenti. Il [testo ufficiale dei commi 57–61](https://www.gazzettaufficiale.it/do/atto/serie_generale/caricaPdf?art.codiceRedazionale=26G00262&art.dataPubblicazioneGazzetta=2026-12-30&art.num=1&art.tiposerie=SG&cdimg=26G0026200000010110001&dgu=2026-12-30#page=17) stabilisce un'aliquota massima pari al 30% dei costi di competenza sostenuti nel 2027, 2028 e 2029, per gli abbonamenti a servizi e soluzioni cloud riferiti ai beni strumentali immateriali dell'Allegato F del decreto legislativo n. 117/2026. La dotazione complessiva nazionale è limitata a 30 milioni di euro per ciascuno dei tre anni. Non è un budget riservato ad ogni impresa.\n\nIl comma 59 prevede l'utilizzo esclusivamente in compensazione. Il comma 58 regola anche il rapporto con altre agevolazioni sugli stessi costi, che non possono determinare un beneficio complessivo superiore al costo secondo le condizioni previste. Il comma 60 demanda a un decreto del MIMIT, di concerto con il MEF, i criteri e le modalità, comprese le procedure di concessione per rispettare il limite di spesa. La legge prevede l'adozione del decreto entro sessanta giorni dall'entrata in vigore; al controllo del 1 gennaio non risulta verificata una procedura attuativa aperta per presentare la domanda relativa ai nuovi canoni.\n\nIl punto che interessa l'ufficio acquisti è capire quale funzione del software corrisponde al bene immateriale previsto dalla norma. Il canone di una soluzione utilizzata via browser non diventa interamente ammissibile solo perché è definito cloud nella fattura. Analogamente un modulo con intelligenza artificiale non è automaticamente qualificato perché descrive un'attività svolta dall'AI. Prima del calcolo chiedi documentazione tecnica e contrattuale, individua la funzione effettiva nella tua impresa e attendi le disposizioni di attuazione. Non conteggiare un credito certo sulla base del solo nome della piattaforma."
      },
      {
        "type": "section",
        "heading": "L’Allegato F: cosa controllare nel contratto software",
        "body": "Il [testo istituzionale dell'Allegato F del TUIR](https://def.giustiziatributaria.gov.it/DocTribFrontend/executePrintArticolo.do?articolo=Allegato+F&codiceOrdinamento=0060000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000&id=%7BD0F9C7A0-0000-C518-B9A1-B2800D24BB1A%7D#page=1) contiene categorie funzionali, tra cui modellazione e progettazione, sistemi produttivi, coordinamento produttivo e della logistica, soluzioni cloud a supporto di tali processi, strumenti di interoperabilità e determinate applicazioni AI. Il rinvio della nuova misura è a queste categorie, non a tutti i contratti di abbonamento. Il fatto che una licenza comprenda diverse funzioni non rende dimostrata l'ammissibilità di ognuna.\n\nUn caso utile per l'edilizia è il cantiere collegato digitalmente alla progettazione. Chiedi se i dati del modello alimentano un flusso di lavoro riscontrabile, se le informazioni delle lavorazioni sono effettivamente integrate e se si possono documentare sistemi, interfacce e scambi. Confrontalo con un ambiente usato soltanto per preparare un preventivo, ordinare i documenti o emettere fatture. Le attività amministrative possono essere essenziali all'impresa, ma non per questo coincidono con una categoria di bene qualificato nell'elenco. Il professionista deve poter leggere le caratteristiche effettive, non una descrizione promozionale.\n\nSe il servizio ha un canone unico, non inventare una quota di prezzo da attribuire a una funzionalità che pensi agevolabile. Invia al consulente la proposta commerciale, le condizioni, le eventuali distinzioni già documentate dal fornitore e il perimetro di utilizzo effettivo. Solo dopo si valuta se c'è una base di costo qualificabile secondo le regole applicabili. Non modificare artificiosamente un contratto o una registrazione contabile per rientrare nella misura."
      },
      {
        "type": "section",
        "heading": "Iperammortamento: il normale canone SaaS è una spesa diversa",
        "body": "La [circolare MIMIT del 23 dicembre 2026, paragrafo 1.2, pagina 34](https://www.mimit.gov.it/images/stories/normativa/Nuovo_Piano_Transizione_5.0_-_Chiarimenti_tecnici_e_procedurali-nf.pdf#page=34), riguarda la maggiorazione dell'ammortamento. Spiega la rilevanza della qualificazione contabile dei costi: licenze e contratti cloud pluriennali possono essere considerati se iscritti correttamente tra le immobilizzazioni immateriali e riferiti a beni qualificati. Il servizio SaaS fatturato come corrispettivo periodico, invece, non soddisfa il presupposto dell'ammortamento. È una distinzione propria di questa misura, non una risposta definitiva all'ammissibilità del nuovo credito per abbonamenti.\n\nLa circolare circoscrive inoltre le categorie software ed esclude in generale le funzioni gestionali d'impresa, come contabilità, amministrazione, fatturazione, CRM e attività commerciali, salvo gli specifici moduli effettivamente riconducibili alle funzioni produttive indicate. Nelle [pagine 101–102, esempio edilizia e cantieri](https://www.mimit.gov.it/images/stories/normativa/Nuovo_Piano_Transizione_5.0_-_Chiarimenti_tecnici_e_procedurali-nf.pdf#page=102), tratta licenze perpetue per modellazione BIM collegata alla produzione, coordinamento logistico e gemello digitale con scambio di dati documentato. Non qualifica qualsiasi elaborato grafico o qualunque software che abbia un archivio di commesse. Il caso è un esempio tecnico della circolare, non una certificazione di Edilizia in Cloud o di altri prodotti.\n\nIl confronto quindi non è fra il software più o meno moderno, ma fra natura della spesa, funzione del bene, documenti ed effettiva integrazione. Se stai valutando un gestionale cloud amministrativo, prima di stimare l'iperammortamento controlla la qualificazione tecnica e contabile. Per un servizio ricorrente verifica separatamente il nuovo credito quando saranno note le condizioni attuative oppure le eventuali iniziative locali che ammettono esplicitamente quella voce."
      },
      {
        "type": "section",
        "heading": "Esempio di calcolo: 30% di che cosa?",
        "body": "Riprendiamo l'impresa immaginaria del primo paragrafo: 180 euro al mese di canone, per un totale di 2.160 euro di competenza nell'anno 2027, oltre all'avvio e alla formazione. Se, per pura simulazione, tutti i 2.160 euro risultassero ammessi al nuovo credito e si applicasse l'aliquota massima del 30%, il tetto teorico sarebbe di 648 euro. Non sarebbe corretto moltiplicare il costo complessivo del progetto, 5.400 euro, per la stessa percentuale. Nell'esempio non sono stati qualificati come abbonamento l'avvio o le ore interne. Non ne deriva neppure che una spesa diversa sia sempre esclusa da ogni incentivo.\n\nSe l'analisi dei costi qualificati individuasse invece soltanto 1.200 euro di canoni pertinenti, al 30% il limite aritmetico sarebbe 360 euro. Con nessun costo accertato come ammissibile il valore da mettere nella previsione prudente è zero. Questi conti non presumono che il contributo venga concesso né quando sarebbe compensabile. Non trasformano la data di decorrenza della legge in una data di incasso. La programmazione delle fatture ricorrenti deve rimanere sostenibile anche se il supporto fiscale risulta inferiore o non disponibile."
      },
      {
        "type": "section",
        "heading": "Famiglie 2 e 3: Nuova Sabatini e iniziative camerali",
        "body": "La [Nuova Sabatini del MIMIT](https://www.mimit.gov.it/it/incentivi/agevolazioni-per-gli-investimenti-delle-pmi-in-beni-strumentali-nuova-sabatini) supporta programmi di investimento delle PMI attraverso finanziamenti o leasing e contributi correlati al costo convenzionale degli interessi. Le [FAQ ufficiali, quesiti 6.1 e 6.4](https://www.mimit.gov.it/it/assistenza/domande-frequenti/beni-strumentali-nuova-sabatini-domande-frequenti-faq), ricordano che i software applicativi possono rientrare nei beni immateriali qualificati alle condizioni indicate. Non assimilano automaticamente ogni canone ricorrente a un acquisto di bene strumentale. Prima di procedere verifica durata, classificazione, programma ammissibile, procedura, eventuali requisiti aggiornati e disponibilità. Un finanziamento non è uguale a un importo che non dovrai restituire.\n\nPer le iniziative camerali parti dai [Punti Impresa Digitale di Unioncamere](https://unioncamere.gov.it/digitalizzazione-e-impresa-50/punto-impresa-digitale) e dalla Camera di Commercio competente. Questi servizi aiutano a individuare opportunità e strumenti per la digitalizzazione. Il contenuto di un voucher, quando è disponibile, dipende dal bando concreto: tecnologie, consulenza e formazione possono avere voci e condizioni diverse. La presenza di un PID sul territorio non prova che oggi sia aperto un contributo, né che siano ammissibili tutti i programmi cloud. Verifica anche le condizioni territoriali, la procedura e l'ordine temporale fra domanda e spesa."
      },
      {
        "type": "section",
        "heading": "Famiglie 4 e 5: Regioni e formazione",
        "body": "Le Regioni possono pubblicare misure destinate alla trasformazione digitale delle piccole e medie imprese, anche nell'ambito dei programmi FESR. Occorre controllare il bando ufficiale competente per sede e attività, non soltanto un articolo che lo annuncia. Se una misura richiede un progetto con determinati risultati, non limitarti a elencare il costo del gestionale: descrivi quali attività dovranno cambiare e le competenze che servono per adottarlo. Leggi separatamente le condizioni di ammissibilità, le scadenze, le regole sulle spese pregresse e la rendicontazione. In assenza di un bando verificato non inserire una percentuale nel conto economico.\n\nAnche i fondi per la formazione del personale seguono percorsi propri, con adesione, piani, destinatari e costi da verificare. Può essere utile coinvolgere chi si occupa di amministrazione del personale per valutare l'eventuale possibilità di finanziare un piano di apprendimento coerente con le esigenze del cantiere. Non dare per scontato che l'affiancamento del fornitore del software o tutte le ore interne siano rimborsabili. La spesa per la formazione ha senso anche senza sostegno: un sistema mai usato non produce risultati, indipendentemente da quanto è costato."
      },
      {
        "type": "section",
        "heading": "Quali spese mettere in righe separate",
        "body": "In un progetto di digitalizzazione di un'impresa edile compaiono spesso licenze o abbonamenti, dispositivi di cantiere, servizi di migrazione, integrazioni, assistenza e formazione. Quando chiedi un'offerta, fai distinguere ogni prestazione con unità, durata, importo e momento di fatturazione. Questo consente di confrontare proposte economiche e di consegnare al consulente informazioni utilizzabili. Non si presume che un tablet per raccogliere un rapportino abbia gli stessi requisiti di un bene strumentale interconnesso del processo produttivo.\n\nPer un progetto cloud conserva il contratto, le fatture, il periodo di competenza e la descrizione delle funzioni realmente utilizzate. Se esistono licenze o moduli distinti, tieni traccia dei prezzi effettivamente documentati; se il fornitore fattura un importo unico, non trasformare una stima commerciale in un prezzo sicuro. Per un investimento in un bene immateriale discuti con il professionista anche la qualificazione di bilancio, la documentazione tecnica e le eventuali altre evidenze previste dalla misura. Le due procedure non si sostituiscono a vicenda."
      },
      {
        "type": "section",
        "heading": "Misurare il ritorno operativo, non soltanto il beneficio fiscale",
        "body": "Rimanendo all'esempio da 5.400 euro, scegli una sola attività oggi onerosa, per esempio la raccolta dei rapportini di più cantieri e la verifica delle ore effettuate rispetto alla commessa. Misura il tempo attuale della squadra e dell'ufficio prima di introdurre un nuovo processo, poi ripeti un controllo comparabile dopo l'avviamento. Evita di conteggiare due volte le stesse ore se un passaggio si sposta dal cantiere all'amministrazione. Verifica inoltre che la qualità dei dati e la capacità di correggere errori non peggiorino.\n\nIpotizziamo 48 settimane effettive all'anno e un costo interno di riferimento di 28 euro per ora. Un miglioramento misurato di tre ore a settimana equivale a 144 ore e a una valorizzazione teorica di 4.032 euro. Per coprire economicamente 5.400 euro al medesimo valore orario servirebbero circa 193 ore. Questo non significa che l'impresa possa tagliare automaticamente stipendi o incassare quella somma: le ore liberate possono essere reinvestite in preventivi, gestione della commessa o controllo degli incassi. Indica come intendete utilizzarle e verifica il risultato effettivo. Anche senza crediti d'imposta, questa misurazione orienta la scelta.\n\nUn [confronto della redditività oraria delle commesse](/blog/redditivita-oraria-commessa-edile-confrontare-cantieri/) aiuta a collegare il progetto ai lavori reali. Lo scopo della digitalizzazione non è comprare più strumenti possibile, ma ridurre gli errori o il lavoro ripetuto e migliorare le decisioni. Una percentuale d'incentivo non sostituisce questa prova."
      },
      {
        "type": "section",
        "heading": "Il metodo in quattro mosse prima di firmare",
        "body": "Prima, individua fonte, periodo, beneficiario e condizioni effettive. Tieni un registro dei bandi con collegamento ufficiale e una data di controllo. Se trovi una misura in vigore ma ancora priva di criteri applicativi, usa la dicitura da verificare, senza trasformarla in una procedura disponibile.\n\nSeconda, costruisci il progetto con costi distinti e obiettivi misurabili. Chiedi ai professionisti competenti quali dati e certificazioni vanno effettivamente raccolti per la specifica opportunità. Una scheda commerciale che descrive un software non è una perizia né una prova dell'interconnessione; serve la documentazione adeguata al singolo caso.\n\nTerza, verifica l'ammissibilità temporale e il calendario finanziario prima dell'ordine: alcuni bandi richiedono che l'iniziativa parta dopo una determinata domanda o comunicazione. Non dedurre la stessa sequenza per qualsiasi credito. Mantieni separati il momento dell'impegno di spesa, l'acquisizione o la competenza del canone, la rendicontazione e l'eventuale fruizione riconosciuta.\n\nQuarta, valuta il risultato con il costo pieno e una seconda ipotesi soltanto se il beneficio è confermabile. Se manca documentazione, termina prima la verifica con il consulente e il fornitore. Non firmare un'offerta che fa apparire già sottratto un incentivo solo ipotetico. Scegli e prova il percorso operativo che serve a ufficio e cantiere; solo dopo confronta eventuali opportunità di sostegno. Le norme non certificano la convenienza o l'ammissibilità di uno specifico abbonamento."
      },
      {
        "type": "cta",
        "heading": "Il Bando Arriva: Fatti Trovare con il Progetto Pronto",
        "body": "Prepara il progetto di digitalizzazione con dati veri: prova Edilizia in Cloud gratis per 31 giorni. Quando esce il voucher, tu hai già il preventivo del fornitore e la squadra formata. Il tuo concorrente non ti aspetta."
      }
    ]
  },
];
