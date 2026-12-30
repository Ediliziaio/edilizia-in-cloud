import { marketingMessages } from "@/lib/marketing/messages";
import {
  AlertTriangle,
  ArrowRightLeft,
  Boxes,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Database,
  HardHat,
  Inbox,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Truck,
} from "lucide-react";
import FunzionalitaPageTemplate from "./_template/FunzionalitaPageTemplate";
import type { FunzionalitaPageConfig } from "./_template/types";

const config: FunzionalitaPageConfig = {
  slug: "ordini-acquisto",
  definizione:
    "Ordini d'Acquisto di Edilizia in Cloud gestisce gli ordini ai fornitori: li prepari in ufficio, li mandi per email, registri conferma e arrivo della merce, li confronti con bolle e fatture e vedi il costo sul cantiere.",
  vertical: "Ordini Acquisto",
  productName: "Ordini Acquisto Cantiere Edilizia in Cloud",
  audience:
    "Imprese edili, ristrutturatori, general contractor che gestiscono decine di fornitori per cantiere e vogliono ordini scritti, bolle e fatture confrontate e prezzi sotto controllo",
  audienceShort: "imprese edili e general contractor",

  seo: {
    title:
      "Ordini Acquisto Edilizia",
    description:
      "Ordini fornitori di cantiere in PDF inviati per email, bolle lette da una foto, confronto con le fatture e costi sul cantiere.",
    keywords:
      "ordini acquisto edilizia, ordini digitali cantiere, gestione fornitori impresa edile, riconciliazione DDT fatture edilizia, listini fornitori edilizia, tracking arrivi cantiere, ordini fornitore cantiere, software acquisti edilizia",
    ogImage: "https://www.ediliziaincloud.com/og/og-default.png",
  },

  heroBadge: "Funzionalità · Ordini Acquisto",
  heroH1Lead: "Ordini fornitori digitali",
  heroH1Highlight: "scritti e tracciati",
  heroH1Tail: "fino alla fattura",
  heroSubheadline:
    "Prepari l'ordine al fornitore, lo mandi per email, registri conferma e arrivo della merce, confronti bolla e fattura con quello che avevi ordinato. Smetti di ordinare via WhatsApp e di scoprire prezzi gonfiati a fine mese.",
  heroPrimaryCta: "Prova gratis 31 giorni",
  heroSecondaryCta: "Tutte le funzionalità",
  heroSecondaryCtaTo: "/funzionalita",

  reassurancePoints: [
    "Avvio assistito",
    "Ordine in PDF inviato per email",
    "Bolle lette da una foto",
  ],
  proofPoints: [
    "Stato di ogni ordine",
    "Storico prezzi per articolo",
    "Costi sul cantiere",
  ],

  objectiveRow: [
    ["Obiettivo", "Eliminare ordini WhatsApp e prezzi senza controllo"],
    ["Momento chiave", "Ogni acquisto di materiale per il cantiere"],
    ["Risultato", "Sai cosa hai ordinato, cosa è arrivato e a che prezzo"],
  ],

  betaH2:
    "Oltre 150 aziende scelgono Edilizia in Cloud per collegare ufficio e cantiere.",
  betaBody:
    "Gli Ordini Acquisto li attiviamo insieme alla tua impresa: importiamo l'anagrafica fornitori e i listini, colleghiamo la ricezione delle fatture via SDI e ti accompagniamo in 4 sessioni 1-a-1 fino al primo ordine chiuso.",

  speedH2:
    "Ordini via WhatsApp + prezzi 'come l'altra volta' = 4-7% di costo extra che si paga senza accorgersene.",
  speedSubheadline:
    "Le imprese edili medie ordinano materiali e subforniture via WhatsApp/telefono senza listini di riferimento, senza ordini formali, senza sapere cosa è arrivato. I prezzi 'a memoria' si pagano senza accorgersene.",
  speedStats: [
    { value: 5, label: "stati dell'ordine: bozza, inviato, confermato, parziale, ricevuto" },
    { value: 12, suffix: " mesi", label: "di prezzi confrontati in Analisi acquisti" },
    { value: 1, label: "foto per far leggere la bolla arrivata" },
  ],

  familyH2: "Gli Ordini Acquisto al centro tra cantiere, fornitori e contabilità.",
  familySubheadline:
    "Un ordine d'acquisto vive integrato: nasce dai materiali della commessa o dal magazzino, va al fornitore per email, si confronta con bolle e fatture passive, aggiorna il magazzino e alimenta il margine del cantiere.",
  familyItems: [
    {
      icon: HardHat,
      title: "Gestione Cantieri",
      text: "Ordini d'acquisto preparati dai materiali della commessa, imputati al cantiere giusto.",
      to: "/funzionalita/gestione-cantieri",
    },
    {
      icon: Boxes,
      title: "Magazzino Cantiere",
      text: "La merce registrata all'arrivo aggiorna il magazzino.",
      to: "/funzionalita/magazzino-cantiere",
    },
    {
      icon: Inbox,
      title: "Cassetto Fiscale SDI",
      text: "Le fatture passive ricevute via SDI si collegano agli ordini e alle bolle.",
      to: "/funzionalita/cassetto-sdi",
    },
    {
      icon: Send,
      title: "Richieste d'offerta",
      text: "Chiedi il prezzo a più fornitori prima di ordinare.",
      to: "/funzionalita/gestione-subappalti",
    },
    {
      icon: TrendingUp,
      title: "Margini Cantiere",
      text: "Costi da ordini e fatture imputati per l'analisi del margine.",
      to: "/funzionalita/margini-cantiere",
    },
    {
      icon: Clock,
      title: "Scadenzario",
      text: "Le scadenze dei fornitori dai costi e dalle fatture passive.",
      to: "/funzionalita/scadenzario",
    },
  ],
  familyBonusTitle: "Un solo flusso ordini. Un solo posto per i prezzi. Un solo controllo costi.",
  familyBonusText:
    "L'ordine nasce dai materiali della commessa, parte per email in PDF e resta tracciato. Quando arrivano bolla e fattura le confronti con l'ordine e vedi dove quantità o prezzi non tornano.",

  painKicker: "Il problema vero",
  painH2:
    "Ordini via WhatsApp del capocantiere. Prezzi 'a memoria'. Fatture che arrivano gonfiate e nessuno le contesta.",
  painSubheadline:
    "Senza un sistema di ordini formale, l'acquisto cantiere è un caos: capocantiere ordina via WhatsApp, fornitore applica prezzo 'a memoria', DDT non corrisponde all'ordine, fattura passiva arriva 30 giorni dopo e nessuno controlla. Costo extra reale 4-7%, marginalità erosa silenziosamente.",
  painPoints: [
    {
      icon: AlertTriangle,
      title: "Prezzi 'a memoria' del fornitore",
      text: "Senza listini di riferimento, fornitore applica prezzo che ricorda dell'ordine precedente: spesso 4-7% sopra al miglior prezzo storico. Su 200k di acquisti annui sono 8-14k bruciati silenziosamente.",
    },
    {
      icon: Search,
      title: "Riconciliazione DDT/fattura impossibile",
      text: "Fattura arriva via SDI, ma corrisponde a quale DDT? Quale ordine? A che prezzo era stato concordato? Senza ordini formali, segretaria fa caccia al tesoro 10 minuti per fattura.",
    },
    {
      icon: ClipboardList,
      title: "Tracking arrivi cantiere zero",
      text: "Capocantiere chiede 'è arrivato il ferro?'. Risposta: 'mi sembra di sì'. Senza tracking PO/DDT, nessuno sa cosa è ordinato, cosa è arrivato, cosa è ancora in attesa. Ritardi cantiere causati dal nulla.",
    },
    {
      icon: TrendingDown,
      title: "Margine cantiere stimato a fine lavori",
      text: "Quanto è costato il cantiere X in materiali? 'A occhio 80k'. Senza imputare gli ordini al cantiere giusto, costo materiali certo solo a fine lavori, troppo tardi per agire su cantieri marginali.",
    },
  ],

  baKicker: "Prima e dopo Edilizia in Cloud",
  baH2: "Stessi fornitori, stessi materiali, stessi cantieri. Cambia il controllo costi e tempi.",
  baSubheadline:
    "Gli Ordini Acquisto digitali non rallentano il lavoro: lo mettono in ordine. L'ufficio prepara l'ordine e lo manda, il cantiere fotografa la bolla, la fattura si controlla contro quello che avevi ordinato.",
  baAreas: [
    {
      title: "Preparazione e invio ordine",
      before:
        "Si chiama o si scrive al fornitore: '30 sacchi di calce per cantiere Roma'. Niente ordine scritto, niente prezzo, niente conferma.",
      after:
        "Dall'ufficio scegli commessa, fornitore e articoli, controlli i prezzi e mandi l'ordine in PDF per email. Quando il fornitore conferma, lo registri sull'ordine.",
    },
    {
      title: "Bolla al ricevimento",
      before:
        "La bolla arriva, si firma a memoria 'sì è quello giusto', la segreteria archivia. Nessun controllo di quantità.",
      after:
        "In cantiere si fotografa la bolla dall'app. I dati vengono letti dalla foto e in ufficio la confronti con l'ordine prima di confermare l'arrivo.",
    },
    {
      title: "Controllo fattura passiva",
      before:
        "Fattura arriva via SDI 30 giorni dopo, segretaria cerca la bolla, cerca l'ordine, controlla a mano. 10-15 minuti per fattura, errori frequenti, contestazioni mancate.",
      after:
        "La fattura ricevuta via SDI si collega a ordine e bolle: il confronto mostra riga per riga dove quantità o prezzo non tornano.",
    },
    {
      title: "Controllo costi cantiere",
      before:
        "Costi cantiere certi solo a fine lavori, dopo che fatture passive sono arrivate e classificate manualmente. Cantieri in perdita scoperti troppo tardi.",
      after:
        "Gli ordini e le fatture imputati alla commessa entrano nei costi del cantiere: il margine si controlla mentre i lavori sono in corso.",
    },
  ],

  mechanismKicker: "Come funziona",
  mechanismH2: "Tre passaggi per portare disciplina e controllo nei tuoi acquisti cantiere.",
  mechanismSubheadline:
    "Tre passaggi, dall'ordine alla fattura, tutti collegati alla stessa commessa.",
  mechanismSteps: [
    {
      icon: ClipboardCheck,
      title: "Ordine dalla commessa",
      text: "Scegli gli articoli da ordinare e il fornitore: l'ordine resta collegato al cantiere. Prezzi e quantità li controlli prima di mandarlo.",
    },
    {
      icon: Send,
      title: "Invio al fornitore",
      text: "L'ordine parte in PDF per email. La conferma del fornitore si registra sull'ordine, con la data di consegna prevista.",
    },
    {
      icon: ArrowRightLeft,
      title: "Bolla e fattura a confronto",
      text: "La bolla fotografata all'arrivo e la fattura passiva del cassetto SDI si collegano all'ordine: le differenze di quantità e prezzo sono in evidenza.",
    },
  ],
  mechanismCta: "Apri la demo Ordini Acquisto",

  commercialKicker: "Perché conviene davvero",
  commercialH2: "Meno inserimenti manuali. Più controllo sul lavoro.",
  commercialBody:
    marketingMessages.savingsDetail,
  commercialLevers: [
    {
      icon: TrendingDown,
      title: "Prezzi sotto controllo",
      text: "Analisi acquisti mostra per articolo il prezzo migliore degli ultimi 12 mesi e quanto avresti risparmiato pagandolo.",
    },
    {
      icon: ShieldCheck,
      title: "Differenze in evidenza",
      text: "Nel confronto tra ordine, bolla e fattura vedi dove quantità o prezzo non tornano, prima di pagare.",
    },
    {
      icon: Target,
      title: "Margine cantiere durante i lavori",
      text: "Gli acquisti imputati alla commessa entrano nei costi: un cantiere che sfora si vede prima della fine.",
    },
    {
      icon: Sparkles,
      title: "Negoziazione basata su dati",
      text: "Storico acquisti per fornitore e articolo: quando rinegozi parti da quello che hai speso davvero.",
    },
  ],

  resultsKicker: "Risultati con Edilizia in Cloud",
  resultsH2: "Gli ordini smettono di essere il caos. Diventano la base del controllo costi.",
  resultsBody:
    "Quando ogni acquisto di cantiere ha un ordine scritto, collegato a bolla, fattura e commessa, l'impresa lavora su numeri e non a memoria.",
  integrationPillars: [
    {
      icon: Database,
      title: "Anagrafica fornitori",
      text: "Listini, sconto, condizioni di pagamento, giorni di consegna e ordine minimo per fornitore.",
    },
    {
      icon: Send,
      title: "Ordine in PDF per email",
      text: "Con il tuo modello e le tue condizioni d'acquisto, inviato al fornitore dal gestionale.",
    },
    {
      icon: Truck,
      title: "Stato e arrivi",
      text: "Ogni ordine è in bozza, inviato, confermato, parziale o ricevuto, con la data di consegna prevista.",
    },
    {
      icon: ArrowRightLeft,
      title: "Confronto bolle e fatture",
      text: "Le colleghi all'ordine e controlli quantità e prezzi riga per riga.",
    },
  ],
  resultStats: [
    { value: 5, label: "stati per seguire ogni ordine" },
    { value: 12, suffix: " mesi", label: "di storico usato per il prezzo migliore" },
    { value: 3, label: "documenti a confronto: ordine, bolla, fattura" },
  ],
  resultsCta: "Apri la demo Ordini Acquisto",

  roiKicker: "Calcola il tuo ROI",
  roiH2: "Quanto recuperi se i prezzi non sono più 'a memoria' del fornitore?",
  roiSubheadline:
    "Sposta i cursori sulla tua realtà: numero di ordini fornitore al mese e ticket medio per ordine. È una simulazione: ipotizza di recuperare il 4% controllando prezzi e fatture.",
  roi: {
    input1Label: "Ordini fornitore al mese",
    input1Default: 80,
    input1Min: 10,
    input1Max: 500,
    input1Step: 5,
    input2Label: "Ticket medio ordine (€)",
    input2Default: 1800,
    input2Min: 100,
    input2Max: 50000,
    input2Step: 50,
    input2Suffix: " €",
    outputLabel: "Recupero annuo ipotizzato",
    computeOutput: (a, b) => Math.round(a * 12 * b * 0.04),
    computeSecondary: (a, b) => [
      { label: "Volume acquisti annui", value: `€ ${(a * 12 * b).toLocaleString("it-IT")}` },
      { label: "Ordini all'anno", value: `${a * 12}` },
    ],
    closingPitch:
      "Simulazione illustrativa: il 4% è un'ipotesi, non un risultato garantito. Dipende da quanto oggi controlli prezzi, bolle e fatture.",
  },

  salesKicker: "Impatto operativo",
  salesH2: "Non burocrazia. Disciplina che rende l'impresa più redditizia.",
  salesBody:
    "Gli Ordini Acquisto Edilizia in Cloud non sono uno step burocratico in più: sono lo strumento che aiuta a passare da acquisti a memoria a costi controllati. Le imprese che li attivano vedono cambiare 4 dimensioni operative concrete.",
  salesImpact: [
    {
      title: "Cantiere e ufficio allineati",
      text: "Il cantiere fotografa la bolla dall'app, l'ufficio la ritrova accanto all'ordine.",
    },
    {
      title: "Prezzi concordati per iscritto",
      text: "L'ordine mandato al fornitore riporta quantità e prezzi: è il riferimento quando arriva la fattura.",
    },
    {
      title: "Segreteria liberata da caccia al tesoro",
      text: "Ordine, bolle e fatture collegati stanno nello stesso posto: non si cercano più carte.",
    },
    {
      title: "Decisioni cantiere informate",
      text: "Costo del cantiere aggiornato con ordini e fatture. Serve un lavoro extra? Ne parli col cliente con i dati in mano.",
    },
  ],

  featureKicker: "Cosa ottieni davvero",
  featureH2: "Non promesse generiche. Un elenco concreto di cosa attiviamo insieme alla tua impresa.",
  featureRows: [
    {
      label: "Ordini d'acquisto collegati alla commessa",
      value:
        "Li prepari dal gestionale, dai materiali della commessa o dal magazzino, con fornitore, quantità e prezzi.",
    },
    {
      label: "Invio per email",
      value:
        "Ordine in PDF mandato al fornitore. La conferma del fornitore si registra sull'ordine.",
    },
    {
      label: "Storico prezzi",
      value:
        "Prezzi pagati per articolo e fornitore, con il confronto sul prezzo migliore degli ultimi 12 mesi.",
    },
    {
      label: "Stato e arrivi",
      value:
        "Bozza, inviato, confermato, parziale, ricevuto, con consegne a più riprese.",
    },
    {
      label: "Bolle da foto",
      value:
        "La bolla fotografata dall'app viene letta e confrontata con l'ordine; controlli e confermi tu.",
    },
    {
      label: "Fatture passive",
      value:
        "Le fatture ricevute via SDI si collegano a ordine e bolle, con le differenze in evidenza.",
    },
    {
      label: "Costi sul cantiere",
      value:
        "Ogni ordine inviato e collegato a una commessa entra nell'analisi dei costi senza riscrivere i dati.",
    },
  ],

  scenarioKicker: "Tre casi reali sul campo",
  scenarioH2: "Tre situazioni in cui gli Ordini Acquisto cambiano la giornata.",
  scenarios: [
    {
      title: "Fattura passiva con prezzo gonfiato",
      text: "Fattura arriva via SDI con sacco di cemento a 4,80€ contro listino 4,20€. Il confronto con l'ordine mostra la differenza. Contesti il fornitore con il dato alla mano e chiedi la nota di credito.",
    },
    {
      title: "Cantiere con costo materiali fuori controllo",
      text: "Apri analisi margini: cantiere Via Roma ha già speso 95k in materiali contro 80k preventivato, e siamo al 60% di avanzamento. Capisci subito che servono lavori extra. Negozi con cliente con dati alla mano, salvi marginalità.",
    },
    {
      title: "Negoziazione annuale fornitore ferro",
      text: "Fornitore ferro chiama per rinnovare listino. Apri storico: 280k acquistati nell'anno, sconto medio 8%. Chiedi uno sconto migliore partendo da quanto hai speso davvero.",
    },
  ],

  testimonialQuote:
    "Ordinavo via WhatsApp e mio capocantiere comprava 'come al solito'. Ho attivato Ordini Acquisto: il primo mese ho scoperto che pagavamo il ferro 6% sopra il listino storico, sacchi di cemento 4% sopra. Discussione con i fornitori, sistemato. In un anno ho recuperato 18.000€ solo sui materiali, senza tagliare niente, solo eliminando l'inerzia dei prezzi.",
  testimonialAuthor: "Francesco V.",
  testimonialRole: "Vivaldi Costruzioni Srl, Verona",

  faqKicker: "Domande frequenti",
  faqH2: "Quello che un titolare di impresa edile vuole sapere prima di decidere.",
  faqs: [
    {
      q: "Il fornitore deve firmare l'ordine nel programma?",
      a: "No. L'ordine gli arriva per email in PDF; quando risponde registri la conferma sull'ordine. La firma elettronica del fornitore sugli ordini d'acquisto non c'è.",
    },
    {
      q: "Posso gestire fornitori con condizioni diverse (sconti, dilazioni)?",
      a: "Sì. Per ogni fornitore indichi sconto, termini di pagamento, giorni di consegna e ordine minimo.",
    },
    {
      q: "Come si controllano bolle e fatture?",
      a: "La bolla fotografata viene letta in automatico e confrontata con gli ordini; la fattura ricevuta via SDI si collega a ordine e bolle. Il programma mostra le differenze, la conferma resta a te.",
    },
    {
      q: "Funziona anche per i subappalti?",
      a: "Per i subappalti ci sono contratti e SAL dei subappaltatori, in un modulo a parte dagli ordini di materiali.",
    },
    {
      q: "Posso vedere lo storico prezzi di un articolo?",
      a: "Sì. In Analisi acquisti vedi i prezzi pagati per articolo e fornitore e il prezzo migliore degli ultimi 12 mesi.",
    },
    {
      q: "Quanto costa? Ci sono limiti su numero ordini?",
      a: "Ordini Acquisto è incluso nei piani Professionista e Impresa AI di Edilizia in Cloud.",
    },
  ],

  internalLinksKicker: "Esplora la piattaforma",
  internalLinksH2: "Gli Ordini Acquisto sono il fulcro tra cantiere, fornitori e contabilità.",
  internalLinksBody:
    "Gli ordini alimentano magazzino, scadenzario, margine cantiere e analisi dei costi. Un solo posto per gli acquisti.",
  internalLinks: [
    { to: "/funzionalita/gestione-cantieri", title: "Gestione Cantieri", text: "Ordini preparati dai materiali della commessa e imputati al cantiere giusto." },
    { to: "/funzionalita/magazzino-cantiere", title: "Magazzino Cantiere", text: "La merce registrata all'arrivo aggiorna il magazzino." },
    { to: "/funzionalita/cassetto-sdi", title: "Cassetto Fiscale SDI", text: "Fatture passive da collegare a ordini e bolle." },
    { to: "/funzionalita/firma-elettronica", title: "Firma Elettronica", text: "Firma di preventivi, contratti e verbali." },
    { to: "/funzionalita/margini-cantiere", title: "Margini Cantiere", text: "Costi da ordini e fatture per l'analisi del margine." },
    { to: "/funzionalita/scadenzario", title: "Scadenzario", text: "Scadenze di pagamento dei fornitori in un elenco solo." },
    { to: "/funzionalita/gestione-subappalti", title: "Gestione Subappalti", text: "Contratti e SAL dei subappaltatori." },
    { to: "/per/imprese-edili", title: "Software per Imprese di Costruzione", text: "Tutta la piattaforma orientata alle imprese edili italiane." },
    { to: "/prezzi", title: "Prezzi e Piani", text: "Ordini Acquisto inclusi nei piani Professionista e Impresa AI." },
  ],

  finalCtaH2: "Smetti di ordinare via WhatsApp. Inizia a controllare i prezzi e i tempi cantiere.",
  finalCtaBody:
    "31 giorni gratuiti per portare gli ordini ai fornitori dentro la tua impresa edile. Avvio assistito, anagrafica fornitori e listini. Onboarding 1-a-1, cancelli quando vuoi.",
  finalCtaButton: "Prova gratis 31 giorni",
  finalCtaMicrocopy: "Avvio assistito · Cancelli quando vuoi",

  stickyCtaLabel: "Prova gratis Ordini Acquisto",
  stickyCtaMicrocopy: "Avvio assistito · Ordini in PDF per email",

  applicationSubCategory: "Construction Purchase Order Software",

  relatedBlogSlugs: [
    "ddt-cantiere-digitale",
    "ridurre-costi-cantieri-edili",
    "prezzario-regionale-edilizia",
  ],
};

export default function OrdiniAcquisto() {
  return <FunzionalitaPageTemplate config={config} />;
}
