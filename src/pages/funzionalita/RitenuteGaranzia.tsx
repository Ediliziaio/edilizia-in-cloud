import { marketingMessages } from "@/lib/marketing/messages";
import {
  AlertTriangle,
  Archive,
  Bell,
  BookCheck,
  Calendar,
  Database,
  Euro,
  FileText,
  Gavel,
  HardHat,
  PercentCircle,
  Receipt,
  ShieldCheck,
  Sparkles,
  Timer,
  Wallet,
} from "lucide-react";
import FunzionalitaPageTemplate from "./_template/FunzionalitaPageTemplate";
import type { FunzionalitaPageConfig } from "./_template/types";

const config: FunzionalitaPageConfig = {
  slug: "ritenute-garanzia",
  definizione:
    "Gestisci le ritenute di garanzia negli appalti pubblici: tieni traccia dello 0,50%, delle scadenze di svincolo e della documentazione DURC.",
  vertical: "Ritenute di Garanzia",
  productName: "Modulo Ritenute di Garanzia Edilizia in Cloud",
  audience:
    "Imprese edili, appaltatori e subappaltatori che gestiscono ritenute di garanzia, svincoli e documentazione DURC.",
  audienceShort: "imprese appalti pubblici e subappalti",

  seo: {
    title:
      "Software Ritenute di Garanzia Edilizia",
    description:
      "Ritenute di garanzia dello 0,50% negli appalti pubblici: monitora importi trattenuti, scadenze di svincolo e documentazione DURC.",
    keywords:
      "ritenute di garanzia edilizia, ritenuta 0,50% appalti pubblici, ritenute SAL, svincolo ritenute, documentazione DURC, subappalti pubblici",
    ogImage: "https://www.ediliziaincloud.com/og/og-default.png",
  },

  heroBadge: "Funzionalità · Ritenute di Garanzia",
  heroH1Lead: "Ritenute di garanzia gestite",
  heroH1Highlight: "senza svincoli persi",
  heroH1Tail: "e scadenze DURC sotto controllo",
  heroSubheadline:
    "Tieni traccia delle somme trattenute, delle scadenze di svincolo e della documentazione DURC. Negli appalti pubblici, l’art. 11, comma 6, del D.Lgs. 36/2023 distingue la ritenuta di garanzia dello 0,50% dall’intervento della stazione appaltante in caso di inadempienza contributiva.",
  heroPrimaryCta: "Prova gratis 31 giorni",
  heroSecondaryCta: "Tutte le funzionalità",
  heroSecondaryCtaTo: "/funzionalita",

  reassurancePoints: [
    "Avvio assistito con import storico ritenute",
    "Tracciamento delle ritenute sui SAL pubblici",
    "Notifiche scadenze svincolo automatiche",
  ],
  proofPoints: [
    "Ritenuta di garanzia negli appalti pubblici",
    "Documentazione DURC per commessa",
    "Archivio documentale 10 anni",
  ],

  objectiveRow: [
    ["Obiettivo", "Monitorare le ritenute da svincolare e le scadenze DURC"],
    ["Momento chiave", "Emissione SAL, scadenza svincolo, controllo DURC"],
    ["Risultato", "Importi trattenuti e stato dello svincolo visibili"],
  ],

  betaH2:
    "Oltre 150 aziende scelgono Edilizia in Cloud per collegare ufficio e cantiere.",
  betaBody:
    "Con l’avvio assistito puoi ricostruire lo storico dei SAL e delle ritenute, organizzare i riferimenti DURC e impostare le scadenze da monitorare.",

  speedH2:
    "Su 100 cantieri pubblici, l'impresa media non recupera 0,5-1,5% del valore appaltato per ritenute mai svincolate. Su un appalto da 500k€ sono 2.500-7.500€.",
  speedSubheadline:
    "Negli appalti pubblici la ritenuta dello 0,50% si calcola sull’importo netto progressivo delle prestazioni. Lo svincolo avviene solo in sede di liquidazione finale, dopo il collaudo o la verifica di conformità approvati dalla stazione appaltante e previo rilascio del DURC.",
  speedStats: [
    { value: 100, suffix: "%", label: "ritenute tracciate dal SAL allo svincolo" },
    { value: 1, prefix: "+", suffix: "%", label: "valore appaltato recuperato in svincoli" },
    { value: 0, suffix: "", label: "DURC scaduti su tuoi cantieri pubblici" },
  ],

  familyH2: "Le ritenute vivono dentro SAL, fatture, subappalti e tesoreria.",
  familySubheadline:
    "Una ritenuta non è un dato isolato: nasce da un SAL, riduce una fattura, blocca un pagamento, attende uno svincolo. Edilizia in Cloud collega ogni ritenuta al suo flusso senza data entry duplicato. L'amministrazione vede in un colpo d'occhio quanto è trattenuto, da chi, a che scadenza.",
  familyItems: [
    {
      icon: PercentCircle,
      title: "Ritenute di Garanzia",
      text: "Ritenuta dello 0,50% negli appalti pubblici e scadenze di svincolo.",
      to: "/funzionalita/ritenute-garanzia",
    },
    {
      icon: HardHat,
      title: "Gestione Subappalti",
      text: "Anagrafiche, contratti e documentazione dei subappaltatori.",
      to: "/funzionalita/gestione-subappalti",
    },
    {
      icon: Receipt,
      title: "Fatturazione Elettronica SDI",
      text: "Documenti dei SAL e tracciamento delle ritenute.",
      to: "/funzionalita/fatturazione-elettronica",
    },
    {
      icon: Wallet,
      title: "Tesoreria",
      text: "Posta a tesoreria ritenute attive e passive, previsione cassa svincoli.",
      to: "/funzionalita/tesoreria",
    },
    {
      icon: Calendar,
      title: "Scadenzario",
      text: "Scadenze svincolo, DURC, garanzie definitive, polizze fideiussorie.",
      to: "/funzionalita/scadenzario",
    },
    {
      icon: Archive,
      title: "Conservazione Digitale",
      text: "Archivio decennale fatture SAL, DURC, dichiarazioni svincolo a norma.",
      to: "/funzionalita/conserva-digitale",
    },
  ],
  familyBonusTitle: "Una piattaforma. Dal SAL alla ritenuta svincolata.",
  familyBonusText:
    "Per ciascun SAL, tieni a vista l’importo della ritenuta, la documentazione e lo stato dello svincolo, da verificare prima della liquidazione finale.",

  painKicker: "Il problema vero",
  painH2:
    "0,5% trattenuto su ogni SAL. Anni di SAL. Un faldone Excel mai aggiornato. Quanti svincoli stai perdendo?",
  painSubheadline:
    "Su un importo netto progressivo di 800.000 euro, lo 0,50% corrisponde a 4.000 euro di ritenute complessive prima dello svincolo. L’importo effettivo dipende dalle prestazioni contabilizzate.",
  painPoints: [
    {
      icon: AlertTriangle,
      title: "Ritenute 0,5% non svincolate = soldi persi",
      text: "Su appalto pubblico medio 800k€ in 3 anni: 4.000€ di ritenute trattenute. Se il committente non procede d'ufficio allo svincolo (e succede spesso) e tu non sollechi alla scadenza, perdi tutto. Su 10 appalti gestiti = 30-40k€ di liquidità mai recuperata.",
    },
    {
      icon: Gavel,
      title: "Ritenuta di garanzia e irregolarità contributiva sono distinte",
      text: "Quando il DURC attesta un’inadempienza contributiva, la stazione appaltante trattiene dal certificato di pagamento l’importo corrispondente e lo versa agli enti competenti. Non si applica un’aliquota INPS fissa per il solo fatto che manchi il DURC.",
    },
    {
      icon: FileText,
      title: "DURC scaduti scoperti dal committente",
      text: "Tieni visibili le scadenze e i documenti mancanti, così l’ufficio può verificare la regolarità contributiva prima di procedere con i passaggi successivi.",
    },
    {
      icon: Database,
      title: "Documentazione svincolo introvabile",
      text: "Per lo svincolo in liquidazione finale verifica il collaudo o la conformità approvati dalla stazione appaltante e il rilascio del DURC. Tenere uniti i documenti della commessa semplifica il controllo.",
    },
  ],

  baKicker: "Prima e dopo Edilizia in Cloud",
  baH2: "Stessi appalti, stessi committenti, stessi subappaltatori. Cambia il numero di svincoli recuperati e la conformità.",
  baSubheadline:
    "Edilizia in Cloud non sostituisce il commercialista né l’ufficio gare: aiuta a consultare le ritenute registrate, le scadenze previste e la documentazione della commessa.",
  baAreas: [
    {
      title: "Applicazione ritenuta su SAL pubblico",
      before:
        "Segreteria emette SAL, si dimentica di applicare 0,5%, fattura passa al cliente intera. Cliente trattiene comunque 0,5% al pagamento, contabilità non riconcilia, contenzioso interno con commercialista.",
      after:
        "Tieni a vista la ritenuta dello 0,50% applicabile e lo stato della documentazione sul SAL pubblico.",
    },
    {
      title: "Tracciamento ritenute attive",
      before:
        "Excel del titolare con ritenute trattenute dai committenti. Aggiornato saltuariamente, non collegato a SAL. A fine appalto si scopre che non tornano, si rinuncia alla rincorsa.",
      after:
        "Cassetto ritenute live: per ogni cantiere pubblico, ritenute trattenute SAL per SAL, scadenza svincolo, status (trattenuta/in svincolo/svincolata). Nessuna ritenuta sparisce dalla vista.",
    },
    {
      title: "Controllo DURC subappaltatori",
      before:
        "Subappaltatore manda DURC via email all'inizio del cantiere. Nessuno controlla scadenza mensile. DURC scade, SAL bloccato dal committente, cantiere fermo, scopri tutto in ritardo.",
      after:
        "L’ufficio segue lo stato dei documenti e le scadenze da verificare prima di procedere.",
    },
    {
      title: "Richiesta svincolo a fine appalto",
      before:
        "Ufficio gare deve preparare richiesta svincolo: cerca SAL, DURC valido, conformità contributiva, fatture. 1-2 giorni di lavoro per appalto. Spesso si rinuncia su appalti piccoli per costo amministrativo.",
      after:
        "Sistema notifica scadenza svincolo, predispone dossier completo con fatture SAL, DURC validi al momento, dichiarazione conformità. Richiesta inviata via PEC in 30 minuti.",
    },
  ],

  mechanismKicker: "Come funziona",
  mechanismH2: "Tre passaggi dal SAL pubblico alla ritenuta svincolata.",
  mechanismSubheadline:
    "Consulta i SAL e le ritenute registrate, le scadenze di svincolo e la documentazione DURC associata alla commessa.",
  mechanismSteps: [
    {
      icon: PercentCircle,
      title: "Registra la ritenuta di garanzia",
      text: "Negli appalti pubblici, la ritenuta dello 0,50% sull’importo netto progressivo è distinta dalla trattenuta per un’inadempienza contributiva risultante dal DURC.",
    },
    {
      icon: Bell,
      title: "Svincoli e documentazione DURC",
      text: "Tieni separati lo stato dello svincolo e le verifiche di regolarità contributiva, in modo da sapere cosa manca prima della liquidazione.",
    },
    {
      icon: BookCheck,
      title: "Richiesta svincolo + archivio decennale",
      text: "Alla scadenza svincolo: dossier predisposto con fatture SAL, DURC validi, dichiarazione conformità contributiva. Invio PEC al committente, archivio cloud conforme 10 anni per controlli successivi.",
    },
  ],
  mechanismCta: "Apri il cassetto ritenute",

  commercialKicker: "Perché conviene davvero",
  commercialH2: "Ritenute, svincoli e documentazione in un unico quadro.",
  commercialBody:
    marketingMessages.savingsDetail,
  commercialLevers: [
    {
      icon: Euro,
      title: "Liquidità recuperata su svincoli",
      text: "Segui gli importi trattenuti e le scadenze dal SAL alla liquidazione finale, senza perdere di vista le ritenute ancora da svincolare.",
    },
    {
      icon: ShieldCheck,
      title: "Riferimenti chiari per gli appalti pubblici",
      text: "L’art. 11, comma 6, del D.Lgs. 36/2023 distingue la ritenuta di garanzia dello 0,50% dalla trattenuta per l’importo dell’inadempienza contributiva accertata.",
    },
    {
      icon: Timer,
      title: "Scadenze DURC sotto controllo",
      text: "Tieni a vista i documenti e le scadenze, senza confondere un documento da aggiornare con un’inadempienza contributiva accertata.",
    },
    {
      icon: Sparkles,
      title: "Affidabilità su gare e subappalti",
      text: "Imprese committenti percepiscono la tua impresa come strutturata: documentazione sempre pronta, DURC validi, conformità contributiva. Più chiamate per gare invitate, ranking preferenziale su elenchi fornitori.",
    },
  ],

  resultsKicker: "Risultati con Edilizia in Cloud",
  resultsH2: "Ogni ritenuta vista, ogni scadenza tracciata, ogni svincolo recuperato.",
  resultsBody:
    "Quando le ritenute di garanzia smettono di essere un misterioso buco amministrativo e diventano un cassetto live, le imprese edili che operano in appalti pubblici recuperano liquidità che credevano persa. La conformità diventa un asset commerciale, non un costo.",
  integrationPillars: [
    {
      icon: PercentCircle,
      title: "Ritenuta di garanzia sugli appalti pubblici",
      text: "Lo 0,50% si calcola sull’importo netto progressivo delle prestazioni. La trattenuta per l’inadempienza contributiva segue una regola distinta.",
    },
    {
      icon: Calendar,
      title: "Scadenze svincolo automatiche",
      text: "Per ogni ritenuta trattenuta, scadenza svincolo pianificata in base a saldo finale appalto. Notifiche 90/60/30 giorni prima. Dossier predisposto al momento dello svincolo.",
    },
    {
      icon: ShieldCheck,
      title: "Documentazione DURC per commessa",
      text: "Organizza i DURC disponibili e controlla le scadenze rilevanti per la commessa.",
    },
    {
      icon: Archive,
      title: "Archivio documentale 10 anni",
      text: "Conservazione sostitutiva fatture SAL, DURC, dichiarazioni svincolo, contratti subappalto a norma DM 17/06/2014. Pronto per controllo Agenzia Entrate o committente pubblico.",
    },
  ],
  resultStats: [
    { value: 100, suffix: "%", label: "ritenute tracciate dal SAL allo svincolo" },
    { value: 1, prefix: "+", suffix: "%", label: "fatturato pubblico recuperato in svincoli" },
    { value: 100, suffix: "%", label: "scadenze da verificare per tempo" },
  ],
  resultsCta: "Apri il cassetto ritenute",

  roiKicker: "Calcola il tuo ROI",
  roiH2: "Quanto vale recuperare 0,5% di valore ogni cantiere pubblico chiuso?",
  roiSubheadline:
    "Indica il numero e il valore medio dei cantieri pubblici per stimare l’importo teorico delle ritenute di garanzia allo 0,50%.",
  roi: {
    input1Label: "Cantieri pubblici/anno aperti",
    input1Default: 8,
    input1Min: 1,
    input1Max: 50,
    input1Step: 1,
    input2Label: "Valore medio cantiere (€)",
    input2Default: 600000,
    input2Min: 50000,
    input2Max: 10000000,
    input2Step: 10000,
    input2Suffix: " €",
    outputLabel: "Ritenute di garanzia stimate / anno",
    computeOutput: (a, b) => Math.round(a * b * 0.005),
    computeSecondary: (a, b) => [
      { label: "Volume appalti pubblici/anno", value: `${(a * b).toLocaleString("it-IT")} €` },
      { label: "Ritenute trattenute totali/anno", value: `${Math.round(a * b * 0.005).toLocaleString("it-IT")} €` },
      { label: "Aliquota indicativa", value: "0,50%" },
    ],
    closingPitch:
      "Stima illustrativa basata sullo 0,50% dell’importo netto delle prestazioni ipotizzate. Non rappresenta uno svincolo già ottenuto.",
  },

  salesKicker: "Impatto operativo",
  salesH2: "Non un tool fiscale generico. Un sistema costruito per chi vive di appalti pubblici.",
  salesBody:
    "Tieni separati ritenute, scadenze di svincolo, regolarità contributiva e documentazione di commessa.",
  salesImpact: [
    {
      title: "Cassetto ritenute live, non Excel",
      text: "Vedi in dashboard quanto è trattenuto da chi, su quale cantiere, con quale scadenza svincolo. Stop alla rincorsa di ritenute mai svincolate perché 'non ce le ricordavamo'.",
    },
    {
      title: "Documenti dei subappalti ordinati",
      text: "Consulta anagrafiche e documentazione dei subappaltatori. Il trattamento IVA delle fatture è distinto dalla regolarità contributiva e dipende dall’operazione.",
    },
    {
      title: "Cantieri pubblici sempre aperti",
      text: "Tieni a vista la documentazione DURC tua e dei subappaltatori per gestire le verifiche prima delle scadenze.",
    },
    {
      title: "Documentazione audit-ready",
      text: "Quando arriva il commissario di gara o l'Agenzia Entrate, esporti dossier completo cantiere in 5 minuti. Conformità documentata, sanzioni evitate, gare future invitate.",
    },
  ],

  featureKicker: "Cosa ottieni davvero",
  featureH2: "Funzioni concrete per chi opera in appalti pubblici, non slogan fiscali generici.",
  featureRows: [
    {
      label: "Ritenuta dello 0,50% negli appalti pubblici",
      value:
        "La percentuale si applica all’importo netto progressivo delle prestazioni. Tieni a vista l’importo trattenuto e lo stato dello svincolo.",
    },
    {
      label: "Inadempienza contributiva negli appalti pubblici",
      value:
        "Se dal DURC risulta un’inadempienza contributiva, la stazione appaltante trattiene l’importo corrispondente e lo versa agli enti competenti. La trattenuta non è un’aliquota fissa.",
    },
    {
      label: "Documentazione DURC di impresa e subappaltatori",
      value:
        "Consulta i documenti e le relative scadenze per organizzare le verifiche di commessa.",
    },
    {
      label: "Cassetto ritenute live per cantiere",
      value:
        "Per ogni cantiere pubblico: ritenute trattenute SAL per SAL, scadenze svincolo, status (trattenuta/in svincolo/svincolata), ultimo DURC controllato, prossima scadenza svincolo.",
    },
    {
      label: "Dossier svincolo pronto in 30 minuti",
      value:
        "Riunisci i documenti del SAL e verifica la disponibilità di DURC e collaudo o verifica di conformità per la liquidazione finale.",
    },
    {
      label: "Regolarità contributiva negli appalti pubblici",
      value:
        "Verifica regolarità contributiva con scadenze legali, archivio decennale fatture SAL, contratti subappalto, autorizzazioni. Pronto per audit committente o gara successiva.",
    },
    {
      label: "Reportistica fiscale per commercialista",
      value:
        "Consulta le ritenute registrate e condividi il riepilogo con chi segue la contabilità.",
    },
  ],

  scenarioKicker: "Tre casi reali sul campo",
  scenarioH2: "Tre situazioni in cui il modulo Ritenute cambia la cassa.",
  scenarios: [
    {
      title: "Saldo finale appalto Comune da 720k€",
      text:
        "Cantiere chiuso 18 mesi fa, mai sollecitato lo svincolo. Sistema ricorda alla scadenza: 3.600€ di ritenute 0,5% mai svincolate. Dossier pronto, PEC al Comune, svincolo accreditato in 90 giorni. Liquidità recuperata.",
    },
    {
      title: "DURC subappaltatore scade venerdì",
      text:
        "L’ufficio vede che il DURC è in scadenza, chiede al subappaltatore di aggiornarlo e verifica lo stato prima di proseguire.",
    },
    {
      title: "Controllo sulla documentazione di subappalto",
      text:
        "Durante una verifica, l’ufficio può risalire ai documenti del subappalto e ricostruire separatamente ritenute e documentazione contributiva.",
    },
  ],

  testimonialQuote:
    "Ho 11 cantieri pubblici aperti tra Comune, Regione, ASL. Prima tenevo un Excel del titolare per le ritenute 0,5%, ma in 8 anni avevamo recuperato forse 1/3 di quello che ci spettava. Con Edilizia in Cloud nei primi 6 mesi abbiamo recuperato 47.000€ di svincoli mai chiesti. E i blocchi DURC su subappalti sono passati da 4 all'anno a zero.",
  testimonialAuthor: "Andrea L.",
  testimonialRole: "ICEM Costruzioni Srl, Torino",

  faqKicker: "Domande frequenti",
  faqH2: "Quello che un titolare di impresa che lavora su appalti pubblici vuole sapere prima di decidere.",
  faqs: [
    {
      q: "Come funziona la ritenuta dello 0,50% negli appalti pubblici?",
      a: "L’art. 11, comma 6, del D.Lgs. 36/2023 prevede una ritenuta dello 0,50% sull’importo netto progressivo delle prestazioni. Si svincola solo in sede di liquidazione finale, dopo l’approvazione del collaudo o della verifica di conformità da parte della stazione appaltante, previo rilascio del DURC.",
    },
    {
      q: "Cosa succede se dal DURC risulta un’inadempienza contributiva?",
      a: "Negli appalti pubblici, la stazione appaltante trattiene dal certificato di pagamento l’importo dell’inadempienza risultante dal DURC e lo versa agli enti competenti. È una misura distinta dalla ritenuta di garanzia dello 0,50%. Un DURC mancante non fa scattare una trattenuta INPS fissa.",
    },
    {
      q: "Come si segue la documentazione DURC?",
      a: "Tieni a vista la documentazione disponibile e le relative scadenze. Le verifiche ufficiali restano distinte dal monitoraggio documentale nel gestionale.",
    },
    {
      q: "Posso recuperare ritenute di cantieri chiusi anni fa?",
      a: "Sì, fino al limite di prescrizione decennale. Importiamo lo storico SAL degli ultimi 10 anni, ricostruiamo le ritenute mai svincolate per ogni cantiere chiuso, predisponiamo i dossier di richiesta svincolo. Molti clienti recuperano 30-80k€ nei primi 3 mesi.",
    },
    {
      q: "Si integra con il mio gestionale fiscale per registri IVA e 770?",
      a: "Consulta le ritenute registrate e condividi il riepilogo con il commercialista per i controlli contabili.",
    },
    {
      q: "Quanto costa il modulo? È compreso o è add-on?",
      a: "Il modulo Ritenute di Garanzia è incluso nei piani Professionista e Impresa AI. Cantieri pubblici illimitati, subappaltatori illimitati, controllo DURC mensile illimitato. Cancelli quando vuoi senza vincoli pluriennali. ROI tipicamente al primo svincolo recuperato.",
    },
  ],

  internalLinksKicker: "Esplora la piattaforma",
  internalLinksH2: "Le ritenute vivono collegate a tutta la piattaforma.",
  internalLinksBody:
    "Il modulo Ritenute è alimentato da Subappalti, Fatturazione, Tesoreria, Scadenzario e Conservazione Digitale. Ecco i moduli collegati.",
  internalLinks: [
    {
      to: "/funzionalita/gestione-subappalti",
      title: "Gestione Subappalti",
      text: "Anagrafiche, DURC e contratti dei subappaltatori.",
    },
    {
      to: "/funzionalita/fatturazione-elettronica",
      title: "Fatturazione Elettronica SDI",
      text: "Documenti dei SAL e tracciamento delle ritenute.",
    },
    {
      to: "/funzionalita/tesoreria",
      title: "Tesoreria",
      text: "Posta a tesoreria ritenute attive e passive, previsione cassa svincoli.",
    },
    {
      to: "/funzionalita/scadenzario",
      title: "Scadenzario",
      text: "Scadenze svincolo, DURC, garanzie definitive, polizze fideiussorie.",
    },
    {
      to: "/funzionalita/conserva-digitale",
      title: "Conservazione Digitale",
      text: "Archivio decennale fatture SAL, DURC, dichiarazioni svincolo a norma.",
    },
    {
      to: "/funzionalita/gestione-cantieri",
      title: "Gestione Cantieri",
      text: "SAL cantieri pubblici alimentano automaticamente ritenute 0,5%.",
    },
    {
      to: "/funzionalita/finanziamenti-cantieri",
      title: "Finanziamenti Cantieri",
      text: "Anticipo SAL banche con cessione ritenute future come garanzia.",
    },
    {
      to: "/per/imprese-edili",
      title: "Software per Imprese di Costruzione",
      text: "Tutta la piattaforma per imprese edili appalti pubblici e privati.",
    },
    {
      to: "/prezzi",
      title: "Prezzi e Piani",
      text: "Modulo Ritenute incluso nei piani Professionista e Impresa AI.",
    },
  ],

  finalCtaH2: "Smetti di lasciare denaro presso committenti pubblici. Inizia a recuperare ogni svincolo.",
  finalCtaBody:
    "31 giorni gratuiti per portare il modulo Ritenute di Garanzia dentro la tua impresa: avvio assistito, storico SAL, scadenze di svincolo e documentazione DURC.",
  finalCtaButton: "Prova gratis 31 giorni",
  finalCtaMicrocopy: "Avvio assistito · Import storico incluso · Cancelli quando vuoi",

  stickyCtaLabel: "Prova gratis Ritenute",
  stickyCtaMicrocopy: "Avvio assistito · Recupero svincoli storici",

  applicationSubCategory: "Construction Retention Management Software",

  relatedBlogSlugs: [
    "ritenuta-di-garanzia-appalti-come-funziona",
    "sal-cantiere-come-funziona",
    "split-payment-lavori-pubblici",
  ],
};

export default function RitenuteGaranzia() {
  return <FunzionalitaPageTemplate config={config} />;
}
