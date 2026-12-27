import { BLOG_BODIES } from "./_blog-bodies.js";
import { BLOG_POST_META, BLOG_POST_CATEGORY } from "./_blog-meta.js";

/**
 * Cloudflare Pages Middleware — Bot Detection & Static Pre-render
 *
 * For known search engine and AI bots, returns a lightweight static HTML
 * page with all critical SEO signals (title, meta, canonical, og, JSON-LD,
 * visible text, internal links) so they don't need to execute JavaScript.
 *
 * For regular users, passes through to the SPA as usual.
 */

const BOT_PATTERNS = [
  /googlebot/i,
  /google-inspectiontool/i,
  /bingbot/i,
  /slurp/i,           // Yahoo
  /duckduckbot/i,
  /baiduspider/i,
  /yandexbot/i,
  /facebookexternalhit/i,
  /twitterbot/i,
  /linkedinbot/i,
  /whatsapp/i,
  /telegrambot/i,
  /slackbot/i,
  /discordbot/i,
  /pinterestbot/i,
  /redditbot/i,
  /embedly/i,
  /skypeuripreview/i,
  /microsoftpreview/i,
  /teams/i,
  /vkshare/i,
  /tumblr/i,
  /applebot/i,
  /gptbot/i,          // OpenAI
  /chatgpt-user/i,
  /claudebot/i,       // Anthropic
  /claude-web/i,
  /perplexitybot/i,
  /perplexity/i,
  /cohere-ai/i,
  /meta-externalagent/i,
  /amazonbot/i,
  /semrushbot/i,
  /ahrefsbot/i,
  /mj12bot/i,
  /dotbot/i,
  /petalbot/i,
  /sogou/i,
  /exabot/i,
  /ia_archiver/i,
];

function isBot(userAgent) {
  if (!userAgent) return false;
  return BOT_PATTERNS.some((re) => re.test(userAgent));
}

// ─── Route meta definitions ──────────────────────────────────────────────────

const BASE = "https://www.ediliziaincloud.com";

function canonicalUrl(pathname = "/") {
  const path = pathname || "/";
  if (path === "/") return `${BASE}/`;
  if (/\.[a-z0-9]{2,8}$/i.test(path)) return `${BASE}${path}`;
  return `${BASE}${path.replace(/\/$/, "")}/`;
}

// ─── Alias legacy / SEO short-URL → canonical FINALE (un solo 301) ────────────
// Causa-radice GSC "Pagina con reindirizzamento": prima questi alias stavano
// solo in public/_redirects (sorgente SENZA trailing slash). Ma il middleware
// normalizza lo slash PRIMA che _redirects scatti, quindi:
//   /gestionale-cantieri → 301 /gestionale-cantieri/ → (non matcha più la
//   regola _redirects) → 200 SPA shell  ❌ soft-404 / contenuto duplicato
//   /per/imprese-costruzione → 301 …/  → 301 /per/imprese-edili/  ❌ catena 2 hop
// Risolvendoli QUI, nel blocco di canonicalizzazione, ogni alias fa UN SOLO 301
// verso la destinazione canonica (già con slash), host/protocol inclusi.
// La chiave è SEMPRE senza trailing slash; il valore è la canonical 200 finale.
const LEGACY_REDIRECTS = {
  "/home": "/",
  "/register": "/demo/",
  // Com'è stato scritto nel messaggio del 19/09/2026: l'indirizzo vero è minuscolo.
  "/Offerta-2-mesi-gratis": "/offerta-2-mesi-gratis/",
  "/gestionale-edilizia": "/software-gestionale-edilizia/",
  "/software-edilizia": "/software-gestionale-edilizia/",
  "/software-imprese-edili": "/software-gestionale-edilizia/",
  "/software-gestione-cantieri": "/funzionalita/gestione-cantieri/",
  "/gestionale-cantieri": "/funzionalita/gestione-cantieri/",
  "/gestione-cantieri-software": "/funzionalita/gestione-cantieri/",
  "/app-gestione-cantiere": "/funzionalita/app-cantiere-mobile/",
  "/app-cantiere": "/funzionalita/app-cantiere-mobile/",
  "/rapportini-cantiere": "/funzionalita/app-cantiere-mobile/",
  "/software-preventivi-edilizia": "/funzionalita/preventivi-edilizia/",
  "/gestione-magazzino-edilizia": "/funzionalita/magazzino-cantiere/",
  "/software-magazzino-edilizia": "/funzionalita/magazzino-cantiere/",
  "/ddt-cantiere": "/funzionalita/ddt-digitali/",
  "/giornale-lavori-cantiere": "/funzionalita/giornale-lavori/",
  "/cronoprogramma-lavori": "/funzionalita/calendario-lavori/",
  "/contabilita-cantiere": "/funzionalita/contabilita-fiscale/",
  "/crm-edilizia": "/funzionalita/crm-edilizia/",
  "/sal-cantiere": "/blog/sal-cantiere-come-funziona/",
  "/computo-metrico": "/blog/computo-metrico-estimativo-guida/",
  "/computo-metrico-estimativo": "/blog/computo-metrico-estimativo-guida/",
  "/software-serramentisti": "/per/serramentisti/",
  "/gestionale-serramentisti": "/per/serramentisti/",
  "/software-impiantisti": "/per/impiantisti/",
  "/gestionale-impiantisti": "/per/impiantisti/",
  "/software-ristrutturazioni": "/per/ristrutturatori/",
  "/software-ristrutturazioni-edilizie": "/per/ristrutturatori/",
  "/migrazione-gestionale-edilizia": "/pianifica-migrazione/",
  "/migrare-da-primus": "/pianifica-migrazione/",
  "/passare-da-primus": "/pianifica-migrazione/",
  "/migrare-da-teamsystem": "/pianifica-migrazione/",
  "/import-dati-gestionale-edilizia": "/pianifica-migrazione/",
  "/onboarding-gestionale-edilizia": "/pianifica-migrazione/",
  // route rinominata: imprese-costruzione (vecchio) → imprese-edili (canonical)
  "/per/imprese-costruzione": "/per/imprese-edili/",
  "/per": "/per/imprese-edili/",
  // alias legali legacy
  "/privacy": "/privacy-policy/",
  "/termini": "/termini-e-condizioni/",
  "/cookie": "/cookie-policy/",
  "/blog/categoria": "/blog/",
  // Articoli uniti al più forte del loro tema (18/10/2026): rispondevano alla
  // stessa ricerca di un'altra pagina e Google ne scartava una, a volte la
  // migliore. Search Console: «scansionata ma non indicizzata».
  "/blog/software-gestionale-vs-excel": "/confronto/vs-excel/",
  "/blog/come-scegliere-gestionale-ai-impresa-edile": "/blog/come-scegliere-software-gestionale-edilizia/",
  "/blog/miglior-gestionale-edilizia-guida-scelta": "/blog/migliori-software-gestionali-edilizia-confronto/",
  "/blog/lead-serramenti-come-generare-richieste-qualificate": "/blog/come-trovare-clienti-serramentisti/",
  "/blog/hr-edilizia-presenze-buste-paga": "/blog/gestione-operai-cantiere-presenze-ore/",
  "/blog/preventivi-edilizia-guida": "/blog/come-fare-preventivo-edilizia/",
  "/blog/come-trovare-clienti-impresa-edile-marketing": "/blog/acquisire-clienti-impresa-edile/",
  // File interni della home, mai pagine da visitare. Google li trova come
  // stringhe nello script in linea della shell (preload dell'immagine hero:
  // location.pathname === "/index.html" || "/_home/index.html") e li segnala
  // in Search Console come «Non trovata (404)». Il prerender della home si
  // legge con env.ASSETS.fetch, che non passa da questo middleware: il 301
  // vale solo per chi li chiede da fuori.
  "/index.html": "/",
  "/_home/index.html": "/",
};

// ─── Blog: metadati post a scope modulo ──────────────────────────────────────
// Fix GSC 2026-06: l'indice /blog linkava solo 3 articoli su 54 → il resto
// erano pagine orfane senza link interni ("Scansionata ma non indicizzata").
// Ora l'indice linka TUTTI i post e le pagine categoria linkano i propri.
//
// 2026-09-07: BLOG_POST_META e BLOG_POST_CATEGORY non si scrivono più a mano
// qui dentro. Erano fermi a 66 post su 90: i 24 dei file batch (Normativa,
// TemplateGratis, ConfrontoDiretti, ...) esistevano come pagine ma nessuna
// pagina vista da Googlebot li linkava. Ora arrivano da ./_blog-meta.js,
// generato da scripts/generate-blog-bodies.mjs a partire da
// src/data/blogPosts.ts: un post nuovo entra da solo in archivio, categoria
// e correlati.

// Tutti i post ordinati per data di pubblicazione (desc), come link interni.
const BLOG_ALL_POST_LINKS = Object.keys(BLOG_POST_META)
  .sort((a, b) => (BLOG_POST_META[b].publishedAt || "").localeCompare(BLOG_POST_META[a].publishedAt || ""))
  .map((slug) => ({
    href: `/blog/${slug}`,
    label: (BLOG_POST_META[slug].title || slug).split("|")[0].trim(),
  }));

function blogCategoryPostLinks(catSlug) {
  return BLOG_ALL_POST_LINKS.filter(
    (l) => BLOG_POST_CATEGORY[l.href.slice("/blog/".length)] === catSlug,
  );
}


const ROUTES = {
  "/": {
    title: "Gestionale Edilizia Cloud per Imprese Edili",
    description:
      "Edilizia in Cloud è il gestionale cloud per imprese edili: cantieri, preventivi, fatturazione elettronica SDI e HR. Usato da 150+ imprese. Prova gratis 31 giorni.",
    h1: "Edilizia in Cloud: il software gestionale per imprese edili italiane",
    intro:
      "Edilizia in Cloud è il software gestionale cloud progettato specificamente per le imprese edili italiane. Permette di gestire cantieri, preventivi professionali, fatturazione elettronica SDI (B2B e PA), subappalti, DDT, ordini fornitori, HR con presenze geolocalizzate e prima nota — tutto in un'unica piattaforma accessibile da smartphone anche in cantiere. Utilizzato da oltre 150 aziende in Italia, Edilizia in Cloud riduce il tempo amministrativo del 70% e i costi operativi del 20%. Piani a partire con avvio assistito, prova gratuita 31 giorni con supporto italiano dedicato.",
    extra: `
    <p><strong>Edilizia in Cloud è il gestionale cloud AI-native per imprese edili italiane che unifica cantieri, preventivi, fatturazione elettronica SDI, subappalti e HR in un'unica piattaforma mobile, accessibile anche dal cantiere e offline.</strong> A differenza dei gestionali nati per lo studio tecnico o la contabilità, è costruito attorno al flusso reale dell'impresa edile: dal primo sopralluogo al saldo finale, ogni dato è inserito una sola volta e segue automaticamente il cantiere fino in fattura.</p>

    <h2>Perché Edilizia in Cloud è diverso dagli altri gestionali edilizia</h2>
    <p>Edilizia in Cloud è un gestionale italiano <strong>AI-native</strong> pensato per chi sta in cantiere, non per il commercialista. Mentre i gestionali tradizionali (Primus, TeamSystem, STR Vision) sono nati per la progettazione e la contabilità di studio, Edilizia in Cloud è ottimizzato per il flusso operativo dell'impresa edile italiana: ordini, presenze, DDT, fatturazione e controllo margini accessibili da smartphone direttamente in cantiere, anche offline.</p>
    <p>La differenza pratica è tutta nella semplicità d'uso. Un capocantiere registra una presenza con timbratura GPS, fotografa l'avanzamento e firma un DDT senza saper usare un software complesso. Il titolare, dal telefono, vede in tempo reale il margine di ogni commessa e la cassa consolidata a 90 giorni. L'assistente AI <strong>Silvio</strong> redige bozze di preventivo da una descrizione testuale, classifica le fatture passive e suggerisce i solleciti, lasciando sempre la conferma finale all'utente sulle operazioni che contano.</p>

    <h2>Per chi è pensato Edilizia in Cloud</h2>
    <ul>
      <li><strong>Imprese edili generaliste</strong> con 1-50 dipendenti che gestiscono cantieri residenziali, commerciali, industriali</li>
      <li><strong>Imprese di ristrutturazione</strong> con cantieri di breve-media durata e molti subappalti</li>
      <li><strong>Serramentisti, impiantisti, ditte di tetti e lattonieri</strong> che vogliono uscire da Excel e WhatsApp</li>
      <li><strong>General contractor</strong> con commesse complesse e multi-sito</li>
      <li><strong>Geometri titolari di impresa</strong> e <strong>capocantiere con impresa propria</strong></li>
      <li><strong>Pavimentisti, piscinisti, posatori e showroom</strong> che vendono progetti, non solo prezzi</li>
    </ul>

    <h2>Cosa fa Edilizia in Cloud in concreto</h2>
    <p>Centralizza in un'unica piattaforma tutti i processi dell'impresa edile: dal primo preventivo al saldo finale. Sostituisce 4-5 strumenti separati (Excel, fatturazione in cloud, gestionale presenze, WhatsApp aziendale, calendario condiviso) eliminando errori di trascrizione, dati persi, perdite di margine e contestazioni del cliente.</p>
    <h3>I moduli principali</h3>
    <ul>
      <li><strong>Gestione cantieri</strong> — avanzamento lavori, SAL, lavori extra, giornale dei lavori digitale e gantt multi-cantiere.</li>
      <li><strong>Preventivi e capitolati</strong> — voci da prezzari regionali (DEI, Lombardia, Veneto, Sicilia), computo metrico, firma elettronica del cliente.</li>
      <li><strong>Fatturazione elettronica SDI</strong> — fatture B2B e FatturaPA, split payment, reverse charge edilizia, note di credito, conservazione a norma decennale.</li>
      <li><strong>Controllo margini</strong> — confronto preventivo vs consuntivo in tempo reale con alert sotto soglia.</li>
      <li><strong>Subappalti e DURC</strong> — verifica automatica scadenze DURC, POS e polizze, gestione ritenuta d'acconto e responsabilità solidale.</li>
      <li><strong>HR e Cassa Edile</strong> — presenze GPS, CCNL Edilizia Industria e Artigianato, calcolo TFR e MUT mensile pronto all'invio.</li>
      <li><strong>DDT, ordini fornitori e prima nota</strong> — documenti di trasporto, magazzino di cantiere, riconciliazione bancaria PSD2 e scadenzario.</li>
      <li><strong>App mobile cantiere</strong> — funziona offline e sincronizza appena torna la connettività.</li>
    </ul>

    <h2>Come Edilizia in Cloud aiuta a fatturare di più e perdere meno margine</h2>
    <p>La perdita di margine in edilizia nasce quasi sempre fuori dall'ufficio: ore non segnate, lavori extra non fatturati, materiali ordinati due volte, subappalti pagati prima di verificare il DURC. Edilizia in Cloud chiude queste falle collegando ogni costo direttamente al cantiere che lo ha generato. Quando il margine di una commessa scende sotto la soglia impostata, il titolare riceve un alert prima che il cantiere chiuda in perdita, non a consuntivo. I lavori extra firmati dal cliente sul portale diventano automaticamente nuove voci di SAL, così niente resta fuori fattura.</p>

    <h2>Risultati misurabili per le imprese edili italiane</h2>
    <p>Meno inserimenti manuali e più controllo su costi e commesse. Il risparmio si misura sui dati della singola impresa: nessun ROI fisso garantito.</p>

    <h2>Conformità normativa italiana inclusa</h2>
    <p>Edilizia in Cloud è progettato sulla normativa italiana del settore costruzioni: fatturazione elettronica SDI secondo le regole dell'Agenzia delle Entrate, reverse charge edilizia e split payment, raccolta dei dati del personale per il consulente del lavoro, CCNL Edilizia Industria e Artigianato per il calcolo di paghe e contributi, gestione DURC e responsabilità solidale del committente sui subappalti, conservazione digitale a norma CAD (D.Lgs 82/2005) e trattamento dati conforme al GDPR. Tutta la documentazione fiscale e di cantiere resta esibibile su richiesta degli organi di controllo.</p>

    <h2>Domande frequenti su Edilizia in Cloud</h2>
    <h3>Che cos'è Edilizia in Cloud?</h3>
    <p>Edilizia in Cloud è un software gestionale cloud per imprese edili italiane che unifica cantieri, preventivi, fatturazione elettronica SDI, subappalti, DDT e HR in un'unica piattaforma accessibile da computer e smartphone. È usato da oltre 150 aziende con avvio assistito.</p>
    <h3>Quanto costa Edilizia in Cloud?</h3>
    <p>Le funzioni si scelgono in base alle esigenze della tua impresa. Configurazione e migrazione sono assistite; tempi concordati dopo la verifica dei dati.</p>
    <h3>Edilizia in Cloud funziona in cantiere senza connessione?</h3>
    <p>Sì. L'app mobile per iOS e Android funziona anche offline: il capocantiere può timbrare le presenze, scattare foto, registrare DDT e consultare i documenti tecnici. I dati si sincronizzano automaticamente appena torna la connessione.</p>
    <h3>Edilizia in Cloud gestisce la fatturazione elettronica SDI?</h3>
    <p>Sì. Emette fatture B2B e FatturaPA verso la pubblica amministrazione direttamente dal gestionale, con split payment, reverse charge edilizia, note di credito e conservazione fiscale a norma decennale. Ogni fattura è collegata al cantiere e aggiorna i margini in automatico.</p>
    <h3>Per quali imprese è adatto?</h3>
    <p>È adatto a imprese edili generaliste, di ristrutturazione, general contractor, serramentisti, impiantisti, lattonieri, pavimentisti e posatori con team da 1 a 50 dipendenti che vogliono sostituire Excel, WhatsApp e fogli sparsi con un'unica piattaforma.</p>
    <h3>Quanto tempo serve per iniziare a usarlo?</h3>
    <p>L'avvio è assistito. Ambito e tempi della configurazione e della migrazione si concordano dopo la verifica di anagrafiche, cantieri e documenti da importare.</p>
    `,
    links: [
      // Candidati sitelinks per la query brand "edilizia in cloud": Google li
      // sceglie dai link più prominenti della home — tenerli allineati con
      // l'ItemList SiteNavigationElement più sotto.
      { href: "/funzionalita", label: "Scopri le Funzionalità" },
      { href: "/prezzi", label: "Scopri i piani" },
      { href: "/demo", label: "Richiedi una Demo" },
      { href: "/blog", label: "Blog Edilizia" },
      { href: "/confronto", label: "Confronta con Altri Software" },
      { href: "/funzionalita/gestione-cantieri", label: "Gestione Cantieri" },
      { href: "/per/imprese-edili", label: "Gestionale per Imprese Edili" },
      { href: "/chi-siamo", label: "Chi Siamo" },
    ],
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        name: "Edilizia in Cloud",
        applicationCategory: "BusinessApplication",
        applicationSubCategory: "Construction Management Software",
        operatingSystem: "Web, iOS, Android",
        description:
          "Software gestionale cloud per imprese edili italiane: gestione cantieri, preventivi, fatturazione elettronica SDI, subappalti, DDT e HR.",
        url: "https://www.ediliziaincloud.com/",
        inLanguage: "it",

        featureList: "Gestione cantieri, Preventivi professionali, Fatturazione elettronica SDI, Gestione subappalti, DDT, Ordini fornitori, HR e presenze, Prima nota, App mobile cantiere",
        screenshot: "https://www.ediliziaincloud.com/og/eic-default.png",
      },
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        name: "Edilizia in Cloud",
        alternateName: "EdiliziaInCloud",
        legalName: "Andriciuc Florin Ovidiu",
        url: "https://www.ediliziaincloud.com/",
        // /logo.png non esiste (404): usare l'icona PWA 512px che è servita davvero.
        logo: "https://www.ediliziaincloud.com/icons/icon-512.png",
        sameAs: [
          "https://www.linkedin.com/company/ediliziaincloud",
          "https://www.youtube.com/@ediliziaincloud",
        ],
        address: {
          "@type": "PostalAddress",
          streetAddress: "Via 1° Maggio 7F",
          addressLocality: "San Donato Milanese",
          postalCode: "20097",
          addressCountry: "IT",
        },
        founder: {
          "@type": "Person",
          name: "Florin Andriciuc",
        },
      },
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: "Edilizia in Cloud",
        url: "https://www.ediliziaincloud.com/",
        inLanguage: "it",
        publisher: {
          "@type": "Organization",
          name: "Andriciuc Florin Ovidiu",
        },
        // SearchAction RIMOSSO (fix GSC 2026-06): Google scansionava l'URL
        // template letterale /blog?q={search_term_string} e lo segnalava per
        // sempre come "Pagina alternativa con tag canonical" facendo fallire
        // la convalida. Il rich result Sitelinks Searchbox è stato dismesso
        // da Google a ottobre 2024: lo schema non porta più alcun beneficio.
      },
      {
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: "Sezioni principali di Edilizia in Cloud",
        itemListElement: [
          { "@type": "SiteNavigationElement", position: 1, name: "Funzionalità", url: "https://www.ediliziaincloud.com/funzionalita/" },
          { "@type": "SiteNavigationElement", position: 2, name: "Prezzi", url: "https://www.ediliziaincloud.com/prezzi/" },
          { "@type": "SiteNavigationElement", position: 3, name: "Gestione Cantieri", url: "https://www.ediliziaincloud.com/funzionalita/gestione-cantieri/" },
          { "@type": "SiteNavigationElement", position: 4, name: "Confronto", url: "https://www.ediliziaincloud.com/confronto/" },
          { "@type": "SiteNavigationElement", position: 5, name: "Gestionale per Imprese Edili", url: "https://www.ediliziaincloud.com/per/imprese-edili/" },
          { "@type": "SiteNavigationElement", position: 6, name: "Demo", url: "https://www.ediliziaincloud.com/demo/" },
          { "@type": "SiteNavigationElement", position: 7, name: "Chi siamo", url: "https://www.ediliziaincloud.com/chi-siamo/" },
          { "@type": "SiteNavigationElement", position: 8, name: "Blog", url: "https://www.ediliziaincloud.com/blog/" },
        ],
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: [
          {
            "@type": "Question",
            name: "Che cos'è Edilizia in Cloud?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Edilizia in Cloud è un software gestionale cloud per imprese edili italiane che unifica cantieri, preventivi, fatturazione elettronica SDI, subappalti, DDT e HR in un'unica piattaforma accessibile da computer e smartphone. È usato da oltre 150 aziende con avvio assistito.",
            },
          },
          {
            "@type": "Question",
            name: "Quanto costa Edilizia in Cloud?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Le funzioni si scelgono in base alle esigenze della tua impresa. Configurazione e migrazione sono assistite; tempi concordati dopo la verifica dei dati.",
            },
          },
          {
            "@type": "Question",
            name: "Edilizia in Cloud funziona in cantiere senza connessione?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Sì. L'app mobile per iOS e Android funziona anche offline: il capocantiere può timbrare presenze con GPS, scattare foto, registrare DDT e consultare i documenti tecnici. I dati si sincronizzano automaticamente appena torna la connessione.",
            },
          },
          {
            "@type": "Question",
            name: "Edilizia in Cloud gestisce la fatturazione elettronica SDI?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Sì. Emette fatture B2B e FatturaPA direttamente dal gestionale, con split payment, reverse charge edilizia, note di credito e conservazione fiscale a norma decennale. Ogni fattura è collegata al cantiere e aggiorna i margini in automatico.",
            },
          },
          {
            "@type": "Question",
            name: "Per quali imprese è adatto Edilizia in Cloud?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "È adatto a imprese edili generaliste, di ristrutturazione, general contractor, serramentisti, impiantisti, lattonieri, pavimentisti e posatori con team da 1 a 50 dipendenti che vogliono sostituire Excel, WhatsApp e fogli sparsi con un'unica piattaforma.",
            },
          },
          {
            "@type": "Question",
            name: "Quanto tempo serve per iniziare a usare Edilizia in Cloud?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "L'attivazione è immediata perché non c'è installazione locale. La maggior parte delle imprese è operativa in pochi giorni grazie al supporto italiano dedicato e all'onboarding guidato, importando anagrafiche, cantieri e fatture esistenti.",
            },
          },
        ],
      },
    ],
  },

  "/funzionalita": {
    title: "Funzionalità Gestionale Edilizia | Edilizia in Cloud",
    description:
      "Tutte le funzionalità di Edilizia in Cloud: cantieri, preventivi, fatturazione elettronica SDI, subappalti, HR, margini, app di cantiere e agenti AI.",
    h1: "Funzionalità di Edilizia in Cloud: tutto quello che serve alla tua impresa edile",
    intro:
      "Edilizia in Cloud offre 8 moduli integrati per gestire ogni aspetto dell'impresa edile italiana: gestione cantieri in tempo reale con app mobile, preventivi professionali con prezziari regionali, fatturazione elettronica SDI (B2B e FatturaPA), controllo margini per commessa, gestione subappalti con tracciamento DURC, DDT e bolle di consegna, HR con presenze geolocalizzate in cantiere e prima nota contabile. Ogni modulo è progettato per il settore edile italiano e funziona anche offline da smartphone.",
    extra: `
    <h2>I moduli del gestionale edilizia cloud</h2>
    <h3>1. Gestione cantieri</h3>
    <p>Pianificazione, avanzamento lavori, fotografie geolocalizzate, giornale dei lavori digitale, gantt multi-cantiere, gestione lavori extra e SAL. Tutto accessibile dal capocantiere via app mobile, anche offline.</p>
    <h3>2. Preventivi e capitolati</h3>
    <p>Costruzione di preventivi professionali con voci da prezzari regionali (DEI, Lombardia, Veneto, Sicilia), capitolati personalizzati, listini fornitori, conversione automatica preventivo → cantiere → fattura. Firma elettronica del cliente direttamente sul preventivo PDF.</p>
    <h3>3. Fatturazione elettronica SDI</h3>
    <p>Emissione fatture B2B e FatturaPA conformi alle regole AdE, gestione SAL, acconti, note di credito, split payment, reverse charge edilizia, conservazione fiscale a norma decennale. Invio diretto al SDI via Aruba o SDICoop.</p>
    <h3>4. Controllo margini per commessa</h3>
    <p>Confronto in tempo reale preventivo vs consuntivo per ogni cantiere, analisi di manodopera, materiali, subappalti e oneri di sicurezza. Alert automatici quando il margine scende sotto soglia configurabile.</p>
    <h3>5. Subappalti e DURC</h3>
    <p>Anagrafica subappaltatori con verifica automatica scadenza DURC, POS, polizze assicurative e tracciamento ritenuta d'acconto. Conformità al D.Lgs 50/2016 e successive modifiche (Codice degli Appalti).</p>
    <h3>6. HR, presenze e CCNL Edilizia</h3>
    <p>Timbratura GPS in cantiere, calcolo automatico ore ordinarie/straordinarie, gestione CCNL Edilizia Industria e Artigianato, calcolo TFR e Cassa Edile, export per consulente del lavoro, MUT mensile pronto all'invio.</p>
    <h3>7. DDT e ordini fornitori</h3>
    <p>Gestione documenti di trasporto in entrata/uscita, ordini materiali con conferma fornitore, lettura barcode/QR su packaging, integrazione con magazzino di cantiere e centrale.</p>
    <h3>8. Prima nota e tesoreria</h3>
    <p>Prima nota di cassa, banca e carte di credito aziendali, riconciliazione automatica via PSD2 con le principali banche italiane, scadenzario fatture clienti/fornitori, previsione flussi di cassa a 90 giorni.</p>
    <h2>Funzionalità AI e automazioni</h2>
    <p>Edilizia in Cloud è il primo gestionale italiano AI-native per l'edilizia: l'assistente Silvio risponde via chat, redige preventivi da specifiche testuali, classifica fatture in arrivo, suggerisce solleciti per fatture scadute, monitora il margine di cantiere e propone correzioni in tempo reale. Tutte le azioni passano per un sistema di conferma esplicita dell'utente sulle operazioni invasive.</p>
    <h2>App mobile cantiere</h2>
    <p>App iOS e Android pensata per il capocantiere: timbratura GPS, foto cantiere, DDT digitale, lettura barcode materiali, giornale dei lavori vocale, accesso offline ai documenti tecnici (CSA, POS, PSC, schede tecniche). Sincronizzazione automatica al ritorno della connettività.</p>

    <h2>Come i moduli lavorano insieme: un unico flusso dal preventivo al saldo</h2>
    <p>La forza di Edilizia in Cloud non sta nei singoli moduli, ma nel fatto che condividono gli stessi dati. Un preventivo accettato diventa con un clic un cantiere già popolato di voci, materiali e manodopera previste. Le presenze GPS e i DDT registrati in cantiere alimentano automaticamente il consuntivo, che il modulo margini confronta in tempo reale con il preventivo iniziale. Quando il cantiere raggiunge un SAL, la fatturazione elettronica genera il documento già collegato alla commessa, e l'incasso aggiorna lo scadenzario e la previsione di cassa. Nessun dato viene inserito due volte e nessuna informazione si perde nel passaggio tra ufficio e cantiere.</p>

    <h3>Esempio pratico di flusso operativo</h3>
    <ol>
      <li>Il commerciale crea un <strong>preventivo</strong> con voci da prezzario regionale e lo invia al cliente, che lo firma online.</li>
      <li>Il preventivo accettato si trasforma in <strong>cantiere</strong> con budget di manodopera, materiali e subappalti.</li>
      <li>Il capocantiere registra <strong>presenze GPS</strong>, foto e <strong>DDT</strong> dall'app, anche offline.</li>
      <li>Il modulo <strong>margini</strong> confronta in tempo reale costi reali e preventivo, con alert se si scende sotto soglia.</li>
      <li>Al raggiungimento del <strong>SAL</strong>, la <strong>fatturazione SDI</strong> emette la fattura collegata alla commessa.</li>
      <li>L'incasso aggiorna <strong>scadenzario, prima nota e previsione di cassa</strong> a 90 giorni.</li>
    </ol>

    <h2>Per chi sono pensate queste funzionalità</h2>
    <p>Ogni modulo è tarato sul lavoro reale dell'impresa edile italiana, non su quello dello studio tecnico. La gestione subappalti serve a chi affida lavorazioni a terzi e deve tutelarsi dalla responsabilità solidale; il modulo HR con Cassa Edile serve a chi ha operai inquadrati con il CCNL Edilizia; il controllo margini serve al titolare che vuole sapere quale cantiere guadagna davvero. Serramentisti, idraulici, posatori e lattonieri trovano inoltre i moduli Render AI per mostrare al cliente un prima/dopo realistico e chiudere più preventivi.</p>

    <h2>Domande frequenti sulle funzionalità</h2>
    <h3>Quali funzionalità offre Edilizia in Cloud?</h3>
    <p>Edilizia in Cloud offre 8 moduli integrati: gestione cantieri, preventivi professionali, fatturazione elettronica SDI, controllo margini per commessa, gestione subappalti e DURC, DDT e ordini fornitori, HR con presenze geolocalizzate e prima nota contabile. A questi si aggiungono assistente AI, portale clienti, firma elettronica e moduli Render AI.</p>
    <h3>Edilizia in Cloud funziona da smartphone in cantiere?</h3>
    <p>Sì. L'app mobile è ottimizzata per il cantiere e funziona anche offline: si possono timbrare presenze con geolocalizzazione, consultare documenti, aggiornare lo stato dei lavori e registrare DDT direttamente dal telefono. La sincronizzazione avviene appena torna la connessione.</p>
    <h3>Come funziona il controllo dei margini di cantiere?</h3>
    <p>Il modulo margini confronta in tempo reale il preventivo con il consuntivo per ogni cantiere, analizzando costi di manodopera, materiali, subappalti e oneri di sicurezza. Quando il margine scende sotto la soglia configurata, il titolare riceve un alert immediato, prima che il cantiere chiuda in perdita.</p>
    <h3>Edilizia in Cloud invia il MUT alla Cassa Edile?</h3>
    <p>Sì. Il modulo HR calcola ore ordinarie e straordinarie secondo il CCNL Edilizia, gestisce TFR e contributi e genera la denuncia mensile MUT pronta per l'invio alla Cassa Edile, oltre all'export per il consulente del lavoro.</p>
    <h3>Posso gestire i subappaltatori e il DURC?</h3>
    <p>Sì. Il modulo subappalti tiene l'anagrafica dei subappaltatori con verifica automatica delle scadenze di DURC, POS e polizze, traccia la ritenuta d'acconto e aiuta a gestire la responsabilità solidale del committente secondo il Codice degli Appalti.</p>
    <h3>L'assistente AI Silvio cosa può fare?</h3>
    <p>Silvio redige bozze di preventivo da una descrizione testuale, classifica le fatture passive in arrivo, suggerisce solleciti per le fatture scadute e monitora il margine di cantiere proponendo correzioni. Ogni operazione sensibile richiede sempre la conferma esplicita dell'utente.</p>
    `,
    links: [
      { href: "/funzionalita/gestione-cantieri", label: "Gestione Cantieri" },
      { href: "/funzionalita/preventivi-edilizia", label: "Preventivi Professionali" },
      { href: "/funzionalita/fatturazione-elettronica", label: "Fatturazione Elettronica" },
      { href: "/funzionalita/margini-cantiere", label: "Controllo Margini" },
      { href: "/funzionalita/hr-personale", label: "HR e Personale" },
      { href: "/funzionalita/gestione-subappalti", label: "Gestione Subappalti" },
      { href: "/prezzi", label: "Piani e Prezzi" },
    ],
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: "Quali funzionalità offre Edilizia in Cloud?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Edilizia in Cloud offre 8 moduli integrati: gestione cantieri, preventivi professionali, fatturazione elettronica SDI, controllo margini per commessa, gestione subappalti e DURC, DDT, HR con presenze geolocalizzate e prima nota contabile.",
          },
        },
        {
          "@type": "Question",
          name: "Edilizia in Cloud funziona da smartphone in cantiere?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Sì, Edilizia in Cloud ha un'app mobile ottimizzata per il cantiere che funziona anche offline. Puoi timbrare presenze con geolocalizzazione, consultare documenti, aggiornare lo stato dei lavori e registrare DDT direttamente dal telefono.",
          },
        },
        {
          "@type": "Question",
          name: "Edilizia in Cloud gestisce la fatturazione elettronica SDI?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Sì, Edilizia in Cloud integra la fatturazione elettronica SDI completa: fatture B2B, FatturaPA per la pubblica amministrazione, split payment, reverse charge edilizia, note di credito e archiviazione fiscale a norma.",
          },
        },
        {
          "@type": "Question",
          name: "Come funziona il controllo margini di Edilizia in Cloud?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Il modulo margini confronta in tempo reale il preventivo con il consuntivo per ogni cantiere. Analizza costi di manodopera, materiali e subappalti, segnalando immediatamente quando un cantiere sta perdendo margine.",
          },
        },
        {
          "@type": "Question",
          name: "Edilizia in Cloud invia il MUT alla Cassa Edile?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Sì. Il modulo HR calcola ore ordinarie e straordinarie secondo il CCNL Edilizia, gestisce TFR e contributi e genera la denuncia mensile MUT pronta per l'invio alla Cassa Edile, oltre all'export per il consulente del lavoro.",
          },
        },
        {
          "@type": "Question",
          name: "Posso gestire i subappaltatori e il DURC con Edilizia in Cloud?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Sì. Il modulo subappalti tiene l'anagrafica dei subappaltatori con verifica automatica delle scadenze di DURC, POS e polizze, traccia la ritenuta d'acconto e aiuta a gestire la responsabilità solidale del committente secondo il Codice degli Appalti.",
          },
        },
        {
          "@type": "Question",
          name: "Cosa può fare l'assistente AI Silvio di Edilizia in Cloud?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Silvio redige bozze di preventivo da una descrizione testuale, classifica le fatture passive in arrivo, suggerisce solleciti per le fatture scadute e monitora il margine di cantiere proponendo correzioni. Ogni operazione sensibile richiede la conferma esplicita dell'utente.",
          },
        },
      ],
    },
  },

  "/funzionalita/gestione-cantieri": {
    title: "Gestione Cantieri Digitale | App e Cloud Edilizia",
    description:
      "Edilizia in Cloud gestisce i tuoi cantieri in tempo reale: avanzamento lavori, squadre, materiali, SAL e costi. App mobile con funzionamento offline.",
    h1: "Gestione cantieri digitale con Edilizia in Cloud",
    intro:
      "Edilizia in Cloud trasforma la gestione cantieri: monitora avanzamento lavori, presenze squadre con geolocalizzazione, consumo materiali e scostamento dal budget in tempo reale. L'app mobile funziona anche offline, sincronizzando i dati appena torna la connessione. Le imprese edili che usano Edilizia in Cloud riducono i tempi di reportistica cantiere dell'80%.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/preventivi-edilizia", label: "Preventivi" },
      { href: "/demo", label: "Richiedi Demo" },
    ],
  },

  "/funzionalita/fatturazione-elettronica": {
    title: "Fatturazione Elettronica Edilizia SDI",
    description:
      "Edilizia in Cloud integra la fatturazione elettronica SDI: fatture B2B e PA, split payment, reverse charge edilizia, note di credito e archiviazione a norma.",
    h1: "Fatturazione elettronica per imprese edili con Edilizia in Cloud",
    intro:
      "Edilizia in Cloud integra la fatturazione elettronica SDI completa per imprese edili: emetti fatture B2B e FatturaPA direttamente dal gestionale, con split payment, reverse charge edilizia, note di credito e archiviazione fiscale a norma. Zero doppio inserimento: ogni fattura è collegata al cantiere e aggiorna automaticamente i margini. Riduce gli errori di fatturazione del 95% e il tempo di emissione da 15 minuti a 2 minuti per fattura.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/integrazioni", label: "Integrazioni" },
      { href: "/demo", label: "Richiedi Demo" },
    ],
  },

  "/funzionalita/preventivi-edilizia": {
    title: "Preventivi Edilizia con Prezziari e Firma Digitale",
    description:
      "Edilizia in Cloud crea preventivi edili professionali in minuti: computi metrici, prezziari regionali, calcolo ricarichi, firma digitale e accettazione online.",
    h1: "Preventivi edilizia professionali con Edilizia in Cloud",
    intro:
      "Edilizia in Cloud genera preventivi edili professionali in minuti: prezziari regionali aggiornati, calcolo automatico dei ricarichi, computo metrico integrato, firma digitale e portale di accettazione online per il cliente. Le imprese edili che usano Edilizia in Cloud per i preventivi aumentano il tasso di accettazione del 35% grazie alla presentazione professionale.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/gestione-cantieri", label: "Gestione Cantieri" },
      { href: "/demo", label: "Richiedi Demo" },
    ],
  },

  "/funzionalita/margini-cantiere": {
    title: "Controllo Margini Cantiere | Preventivo vs Consuntivo",
    description:
      "Edilizia in Cloud analizza la redditività di ogni cantiere in tempo reale. Confronta preventivo vs consuntivo: manodopera, materiali e subappalti.",
    h1: "Controllo margini per cantiere con Edilizia in Cloud",
    intro:
      "Edilizia in Cloud confronta preventivo vs consuntivo in tempo reale per ogni cantiere. Analizza costi di manodopera, materiali e subappalti con alert automatici quando un cantiere supera il budget previsto. Il 68% delle imprese edili non conosce i margini reali per commessa: con Edilizia in Cloud hai il controllo completo e scopri dove perdi margine prima che sia troppo tardi.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/fatturazione-elettronica", label: "Fatturazione" },
      { href: "/demo", label: "Richiedi Demo" },
    ],
  },

  "/funzionalita/hr-personale": {
    title: "Gestione HR e Personale Edile | Edilizia in Cloud",
    description:
      "Gestisci presenze cantiere, buste paga, ferie e documentazione del personale edile. Tutto integrato nel gestionale.",
    h1: "Gestione HR e Personale per Imprese Edili",
    intro:
      "Gestisci presenze in cantiere con geolocalizzazione, calcola ore lavorate per commessa, gestisci ferie, permessi e malattie. Tutto collegato alla contabilità cantiere.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/gestione-cantieri", label: "Gestione Cantieri" },
      { href: "/demo", label: "Richiedi Demo" },
    ],
  },

  "/funzionalita/gestione-subappalti": {
    title: "Gestione Subappalti Edilizia | Edilizia in Cloud",
    description:
      "Gestisci contratti, DURC, pagamenti e scadenze dei subappaltatori. Tutto tracciato e sotto controllo nel gestionale.",
    h1: "Gestione Subappalti per Imprese Edili",
    intro:
      "Tieni sotto controllo ogni subappaltatore: contratti, DURC, scadenze assicurative, SAL e pagamenti. Responsabilità solidale gestita senza rischi.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/gestione-cantieri", label: "Gestione Cantieri" },
      { href: "/blog/subappalto-edilizia-guida", label: "Guida Subappalto" },
      { href: "/demo", label: "Richiedi Demo" },
    ],
  },

  "/funzionalita/render-infissi": {
    title: "Render Infissi AI per Serramentisti",
    description:
      "Render Infissi AI: mostra al cliente come cambieranno i suoi serramenti sulla foto reale della sua casa. Differenziati dal prezzo e chiudi più preventivi.",
    h1: "Render Infissi AI per Serramentisti",
    intro:
      "Trasforma la foto del cliente in un prima/dopo credibile: nuovi serramenti, colori, vetri, cassonetti, tapparelle e persiane sulla stessa facciata. Il preventivo non è più solo una cifra, ma una scelta che il cliente riesce finalmente a vedere.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/per/serramentisti", label: "Software per Serramentisti" },
      { href: "/demo", label: "Prova GRATIS il Render AI" },
    ],
  },

  "/funzionalita/render-bagni": {
    title: "Render Bagni AI per Idraulici e Showroom",
    description:
      "Render Bagni AI: trasforma la foto del bagno del cliente in un prima/dopo realistico con nuovi sanitari, doccia, mobile e rivestimenti. Chiudi più preventivi.",
    h1: "Render Bagni AI per Idraulici e Showroom",
    intro:
      "Trasforma la foto reale del bagno del cliente in un prima/dopo credibile: nuovi sanitari, doccia, mobile lavabo, rivestimenti, pavimento e illuminazione applicati allo stesso ambiente. Il preventivo bagno non è più una cifra astratta, ma una proposta che il cliente riesce finalmente a immaginare.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/render-pavimenti", label: "Render Pavimenti" },
      { href: "/demo", label: "Prova GRATIS Render Bagni" },
    ],
  },

  "/funzionalita/render-tetti": {
    title: "Render Tetti AI per Imprese di Copertura",
    description:
      "Render Tetti AI: mostra al cliente come cambierà il suo tetto sulla foto reale della casa. Coperture, lattoneria, fotovoltaico e lucernari pronti per la trattativa.",
    h1: "Render Tetti AI per Imprese di Copertura e Lattonieri",
    intro:
      "Trasforma la foto reale della casa del cliente in un prima/dopo credibile: nuovo manto di copertura, lattoneria, lucernari, fotovoltaico e finiture applicati alla stessa abitazione. Il preventivo tetto non è più una cifra opaca, ma una proposta che il cliente riesce finalmente a vedere.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/render-ristrutturazioni", label: "Render Ristrutturazioni" },
      { href: "/demo", label: "Prova GRATIS Render Tetti" },
    ],
  },

  "/funzionalita/render-pavimenti": {
    title: "Render Pavimenti AI per Posatori",
    description:
      "Render Pavimenti AI: trasforma la foto della stanza del cliente in un prima/dopo realistico con nuovo gres, parquet, resine e finiture. Chiudi più preventivi.",
    h1: "Render Pavimenti AI per Posatori e Showroom",
    intro:
      "Trasforma la foto reale della stanza del cliente in un prima/dopo credibile: nuovo pavimento in gres, parquet, resina o piastrelle applicato allo stesso ambiente. Il preventivo pavimenti non è più una scheda tecnica, ma una proposta che il cliente riesce finalmente a immaginare.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/render-bagni", label: "Render Bagni" },
      { href: "/demo", label: "Prova GRATIS Render Pavimenti" },
    ],
  },

  "/funzionalita/render-ristrutturazioni": {
    title: "Render Ristrutturazioni AI per Imprese Edili",
    description:
      "Render Ristrutturazioni AI: mostra al cliente come cambierà la sua casa dopo la ristrutturazione, sulla foto reale. Cucina, bagno, living e finiture in trattativa.",
    h1: "Render Ristrutturazioni AI per Imprese Edili e General Contractor",
    intro:
      "Trasforma la foto reale della casa del cliente in un prima/dopo credibile dell'intera ristrutturazione: cucina, bagno, soggiorno, camera, pavimenti, pareti e finiture applicate agli stessi ambienti. Il preventivo ristrutturazione non è più una stima astratta, ma un progetto che il cliente riesce finalmente a vedere.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/per/ristrutturatori", label: "Software per Ristrutturatori" },
      { href: "/demo", label: "Prova GRATIS Render Ristrutturazioni" },
    ],
  },

  "/funzionalita/render-stanza": {
    title: "Render Stanza AI per Arredatori",
    description:
      "Render Stanza AI: trasforma la foto della stanza del cliente in un prima/dopo realistico con nuovi mobili, divani, illuminazione e tessuti. Chiudi più ordini arredo.",
    h1: "Render Stanza AI per Arredatori, Mobilieri e Interior Designer",
    intro:
      "Trasforma la foto reale del soggiorno, della cucina o della camera del cliente in un prima/dopo credibile: nuovi mobili, divani, cucine, illuminazione e tessili applicati allo stesso ambiente. Il preventivo arredo non è più una lista di codici, ma una proposta che il cliente riesce finalmente a immaginare.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/render-ristrutturazioni", label: "Render Ristrutturazioni" },
      { href: "/demo", label: "Prova GRATIS Render Stanza" },
    ],
  },

  "/funzionalita/render-piscine": {
    title: "Render Piscine AI per Piscinisti",
    description:
      "Render Piscine AI: trasforma la foto del giardino del cliente in un prima/dopo realistico con nuova piscina, bordo, pavimentazione, pergola e verde. Chiudi più contratti.",
    h1: "Render Piscine AI per Piscinisti e Installatori Outdoor",
    intro:
      "Trasforma la foto reale del giardino del cliente in un prima/dopo credibile: nuova piscina, bordo, pavimentazione esterna, pergola, illuminazione e verde applicati allo stesso spazio. Il preventivo piscina non è più una cifra alta e astratta, ma una proposta che il cliente riesce finalmente a immaginare.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/render-ristrutturazioni", label: "Render Ristrutturazioni" },
      { href: "/demo", label: "Prova GRATIS Render Piscine" },
    ],
  },

  // ── Funzionalità — TIER 1 (high-impact SEO landing pages) ─────────
  "/funzionalita/cassa-cantiere": {
    title: "Cassa Cantiere e Cash Flow PSD2 Edilizia",
    description:
      "Gestione cassa multi-banca PSD2 con previsionale 30/60/90 giorni per imprese edili. Niente più sorprese di liquidità: alert sconfinamento e proiezione dei pagamenti automatica.",
    h1: "Cassa Cantiere e Previsionale Cash Flow PSD2",
    intro:
      "Edilizia in Cloud collega tutti i tuoi conti banca via PSD2 e calcola in tempo reale la cassa consolidata, il previsionale a 30/60/90 giorni e l'impatto di ogni SAL e fattura sui flussi futuri. Le imprese che usano la Cassa Cantiere riducono lo scoperto medio del 60% e azzerano le sorprese di fine mese.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/tesoreria", label: "Tesoreria" },
      { href: "/funzionalita/scadenzario", label: "Scadenzario" },
    ],
  },

  "/funzionalita/agenti-ai": {
    title: "Agenti AI per Imprese Edili — GDPR-First | Edilizia in Cloud",
    description:
      "Agenti AI verticali per impresa edile: rispondono ai clienti, qualificano lead, redigono preventivi base e gestiscono back-office. Privacy GDPR-first, dati italiani.",
    h1: "Agenti AI per Imprese Edili: privacy GDPR-first",
    intro:
      "Edilizia in Cloud integra agenti AI custom per impresa edile: rispondono a clienti via WhatsApp/email, qualificano lead, redigono preventivi base, gestiscono back-office. Architettura privacy GDPR-first, niente training su contenuti del cliente. Risparmio da misurare sui processi della singola impresa.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/automazioni", label: "Automazioni" },
      { href: "/funzionalita/quote-builder-ai", label: "Quote Builder AI" },
    ],
  },

  "/funzionalita/portale-clienti": {
    title: "Portale Clienti Edilizia con SAL Online",
    description:
      "Area cliente brandizzata con avanzamento cantiere live, foto, documenti, SAL firmabili online. Riduce del 60% le telefonate di update e migliora la percezione della tua impresa.",
    h1: "Portale Clienti per Imprese Edili e Ristrutturatori",
    intro:
      "Edilizia in Cloud offre un portale cliente brandizzato dove ogni cliente accede da web e mobile per vedere avanzamento lavori in tempo reale, foto del giorno, documenti tecnici, SAL firmabili online e fatture. Trasparenza che riduce del 60% le telefonate di update e fa crescere del 35% le recensioni Google a 5 stelle.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/firma-elettronica", label: "Firma Elettronica" },
      { href: "/funzionalita/foto-cantiere", label: "Foto Cantiere" },
    ],
  },

  "/funzionalita/firma-elettronica": {
    title: "Firma Elettronica Edilizia per SAL e Contratti",
    description:
      "Firma elettronica avanzata eIDAS per imprese edili: preventivi, SAL, lavori extra, contratti firmati in 30 secondi dal telefono del cliente. Marca temporale e archivio cloud immutabile.",
    h1: "Firma Elettronica eIDAS per Imprese Edili",
    intro:
      "Edilizia in Cloud integra la firma elettronica avanzata conforme eIDAS in ogni documento: preventivi, SAL, lavori extra, contratti, DURC. Il cliente firma dal telefono in 30 secondi, marca temporale qualificata, archivio cloud immutabile decennale conforme CAD. Cassa accelerata di 7-12 giorni per ogni SAL.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/portale-clienti", label: "Portale Clienti" },
      { href: "/funzionalita/conserva-digitale", label: "Conservazione Digitale" },
    ],
  },

  "/funzionalita/whatsapp-marketing": {
    title: "WhatsApp Marketing per Imprese Edili",
    description:
      "WhatsApp Business API integrato per imprese edili: notifiche cantiere automatiche, broadcast, template approvati Meta, consensi GDPR. Conversione 8x rispetto all'email.",
    h1: "WhatsApp Marketing per Imprese Edili",
    intro:
      "Edilizia in Cloud integra WhatsApp Business API per inviare notifiche cantiere automatiche, broadcast a clienti edili, follow-up post-consegna. Template approvati Meta, gestione consensi GDPR, tasso di apertura 95%+ e conversione 8x rispetto all'email tradizionale.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/email-marketing", label: "Email Marketing" },
      { href: "/funzionalita/sms-marketing", label: "SMS Marketing" },
    ],
  },

  "/funzionalita/email-marketing": {
    title: "Email Marketing per Imprese Edili",
    description:
      "Email marketing verticale per imprese edili: segmentazione clienti attivi/dormienti/lead, template settoriali, automazioni post-cantiere, GDPR. Riattiva i clienti dormienti.",
    h1: "Email Marketing per Imprese Edili",
    intro:
      "Edilizia in Cloud offre email marketing verticale per il settore edile: segmentazione automatica (clienti attivi, dormienti, lead caldi), template settoriali, automazioni post-cantiere ('come va dopo 6 mesi?'), gestione consensi GDPR. Riattiva i clienti dormienti e genera passaparola caldo.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/whatsapp-marketing", label: "WhatsApp Marketing" },
      { href: "/funzionalita/automazioni", label: "Automazioni" },
    ],
  },

  "/funzionalita/automazioni": {
    title: "Automazioni Workflow per Edilizia | Edilizia in Cloud",
    description:
      "Automazioni no-code per imprese edili: trigger su SAL, fatture, scadenze, cantieri. Azioni email, WhatsApp, task, notifiche. Libreria template settoriali pronti all'uso.",
    h1: "Automazioni Workflow per Imprese Edili",
    intro:
      "Edilizia in Cloud automatizza i flussi operativi tipici dell'edilizia: trigger su eventi cantiere, SAL, fatture, scadenze; azioni email, WhatsApp, task interni, notifiche team. Libreria di template settoriali pronti (sollecito DURC, follow-up post-cantiere, alert ritenute). Risparmia 1,5 ore a settimana per ogni automazione attiva.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/agenti-ai", label: "Agenti AI" },
      { href: "/funzionalita/email-marketing", label: "Email Marketing" },
    ],
  },

  "/funzionalita/crm-edilizia": {
    title: "CRM Edilizia per Lead, Preventivi e Follow-up",
    description:
      "CRM verticale per imprese edili: pipeline preventivi, lead da Google/Facebook/passaparola, tagging cantieri (residenziale/commerciale), follow-up automatici, conversion rate per fonte.",
    h1: "CRM Verticale per Imprese Edili",
    intro:
      "Edilizia in Cloud è il CRM verticale per imprese edili e ristrutturatori: pipeline preventivi visuale, gestione lead da tutti i canali (Google, Facebook, passaparola, sito), tagging cantieri (residenziale, commerciale, fotovoltaico), follow-up automatici e conversion rate per fonte. Aumenta la conversione lead-cliente del 5-8%.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/pipeline-vendite", label: "Pipeline Vendite" },
      { href: "/funzionalita/lead-form-facebook", label: "Lead Form Facebook" },
    ],
  },

  "/funzionalita/cruscotto-aziendale": {
    title: "Cruscotto Aziendale Edilizia con KPI Real-Time",
    description:
      "Dashboard executive per titolari edili: margine cantieri live, cassa 90 giorni, fatturato, pipeline. Drill-down per cantiere/cliente, mobile-first. Decisioni informate.",
    h1: "Cruscotto Aziendale per Imprese Edili",
    intro:
      "Edilizia in Cloud offre un cruscotto aziendale real-time per titolari edili: KPI di margine cantieri, cassa consolidata 90 giorni, fatturato per periodo, pipeline preventivi. Drill-down completo per cantiere/cliente, mobile-first per il titolare in cantiere. Recupera il 3% di margine grazie a decisioni più rapide e informate.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/margini-cantiere", label: "Margini Cantiere" },
      { href: "/funzionalita/report-fatturazione", label: "Report Fatturazione" },
    ],
  },

  "/funzionalita/giornale-lavori": {
    title: "Giornale Lavori Digitale per Cantieri",
    description:
      "Giornale lavori digitale conforme Allegato II.14 D.Lgs 36/2023. Registrazione giornaliera maestranze, mezzi, forniture, eventi. Firma DL e RUP, esportazione PDF/A.",
    h1: "Giornale Lavori Digitale per Imprese Edili",
    intro:
      "Edilizia in Cloud digitalizza il giornale lavori conforme Allegato II.14 D.Lgs 36/2023: registrazione giornaliera di maestranze, mezzi, forniture, eventi atmosferici, sospensioni. Firma elettronica del Direttore Lavori e del RUP, esportazione PDF/A per archivio decennale, riduzione 40% del tempo segreteria.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/gestione-cantieri", label: "Gestione Cantieri" },
      { href: "/funzionalita/foto-cantiere", label: "Foto Cantiere" },
    ],
  },

  "/funzionalita/sicurezza-cantiere": {
    title: "Sicurezza Cantiere e POS Digitali",
    description:
      "Gestione sicurezza cantiere conforme D.Lgs 81/2008: POS digitali, DUVRI, formazione tracciata, DPI, sopralluoghi, near-miss. Integrazione coordinatore sicurezza, scadenze visite mediche.",
    h1: "Sicurezza Cantiere per Imprese Edili",
    intro:
      "Edilizia in Cloud digitalizza la sicurezza cantiere conforme D.Lgs 81/2008: POS digitali per ogni cantiere, DUVRI, formazione operai tracciata, DPI tracciati con scadenze, sopralluoghi sicurezza, gestione near-miss. Integrazione con il coordinatore sicurezza, scadenze visite mediche operai monitorate, conformità ispezioni ASL pronte in tempo reale.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/hr-personale", label: "HR e Personale" },
      { href: "/funzionalita/giornale-lavori", label: "Giornale Lavori" },
    ],
  },

  "/funzionalita/foto-cantiere": {
    title: "Foto Cantiere Geolocalizzate — App Mobile | Edilizia in Cloud",
    description:
      "App mobile per capocantieri: foto geolocalizzate con timestamp, organizzate per cantiere/giorno, condivise sul portale cliente. Archivio cloud, prova legale di stato cantiere.",
    h1: "Foto Cantiere per Imprese Edili",
    intro:
      "Edilizia in Cloud offre un'app mobile dedicata al capocantiere per scattare foto geolocalizzate con timestamp, organizzate automaticamente per cantiere e giorno, condivise sul portale cliente in tempo reale. Archivio cloud illimitato, prova legale di stato cantiere in caso di contestazione, integrazione con giornale lavori.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/portale-clienti", label: "Portale Clienti" },
      { href: "/funzionalita/app-cantiere-mobile", label: "App Cantiere Mobile" },
    ],
  },

  // ── Funzionalità — TIER 2 (financial / fiscal / operational) ──────
  "/funzionalita/cassetto-sdi": {
    title: "Cassetto Fiscale SDI per Edilizia",
    description:
      "Cassetto fiscale Agenzia Entrate integrato: sincronizzazione automatica fatture B2B/B2C ricevute via SDI, riconciliazione contabile, ricerca semantica, export commercialista.",
    h1: "Cassetto Fiscale SDI per Imprese Edili",
    intro:
      "Edilizia in Cloud sincronizza automaticamente con il tuo cassetto fiscale Agenzia Entrate: tutte le fatture B2B e B2C ricevute via SDI vengono importate, riconciliate con i tuoi registri contabili e indicizzate per ricerca semantica. Niente più download manuali, export pronto per il commercialista in 1 click.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/fatturazione-elettronica", label: "Fatturazione Elettronica SDI" },
      { href: "/funzionalita/conserva-digitale", label: "Conservazione Digitale" },
    ],
  },

  "/funzionalita/conserva-digitale": {
    title: "Conservazione Digitale CAD per Edilizia",
    description:
      "Conservazione decennale conforme CAD (D.Lgs 82/2005) per fatture, contratti, DDT, libri contabili. Marca temporale qualificata AgID, esibizione su richiesta GdF in 30 secondi.",
    h1: "Conservazione Digitale per Imprese Edili",
    intro:
      "Edilizia in Cloud offre conservazione digitale decennale conforme CAD (D.Lgs 82/2005) per tutti i documenti dell'impresa edile: fatture, contratti, DDT, libri contabili, registri IVA. Marca temporale qualificata AgID, hash SHA-256 per integrità, esibizione su richiesta Guardia di Finanza in 30 secondi con dossier completo.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/cassetto-sdi", label: "Cassetto Fiscale SDI" },
      { href: "/funzionalita/registro-iva", label: "Registro IVA" },
    ],
  },

  "/funzionalita/scadenzario": {
    title: "Scadenzario Clienti e Fornitori Edilizia | Edilizia in Cloud",
    description:
      "Scadenzario clienti e fornitori: alert pre-scadenza, solleciti automatici multi-step (email/WhatsApp), aging report, recupero credito strutturato. Riduce le sofferenze del 4%.",
    h1: "Scadenzario per Imprese Edili",
    intro:
      "Edilizia in Cloud gestisce lo scadenzario clienti e fornitori con alert pre-scadenza, solleciti automatici multi-step (email/WhatsApp/SMS), aging report dettagliato, integrazione con il modulo cassa. Recupera in media il 4% delle sofferenze con un sistema di sollecito strutturato e tracciato.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/tesoreria", label: "Tesoreria" },
      { href: "/funzionalita/cassa-cantiere", label: "Cassa Cantiere" },
    ],
  },

  "/funzionalita/prima-nota": {
    title: "Prima Nota Cassa/Banca Digitale Edilizia | Edilizia in Cloud",
    description:
      "Prima nota cassa/banca digitale con riconciliazione automatica estratti conto, categorizzazione AI, dashboard cassa giornaliera, export commercialista in formato XBRL.",
    h1: "Prima Nota Digitale per Imprese Edili",
    intro:
      "Edilizia in Cloud digitalizza la prima nota cassa e banca con riconciliazione automatica degli estratti conto via PSD2, categorizzazione AI dei movimenti (cantieri, fornitori, F24, stipendi), dashboard cassa giornaliera. Export per il commercialista in formato XBRL Banca d'Italia, risparmio 3 minuti per movimento.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/contabilita-fiscale", label: "Contabilità Fiscale" },
      { href: "/funzionalita/cassa-cantiere", label: "Cassa Cantiere" },
    ],
  },

  "/funzionalita/tesoreria": {
    title: "Tesoreria Multi-Banca PSD2 Edilizia | Edilizia in Cloud",
    description:
      "Gestione tesoreria multi-banca PSD2 per imprese edili: posizione cassa consolidata, previsionale 30/60/90 gg, alert sconfinamento, conciliazione automatica. Riduce gli interessi del 60%.",
    h1: "Tesoreria Multi-Banca per Imprese Edili",
    intro:
      "Edilizia in Cloud collega via PSD2 tutti i tuoi conti banca italiani per una posizione cassa consolidata real-time, previsionale 30/60/90 giorni, alert sconfinamento automatici, conciliazione automatica con prima nota. Riduce gli interessi passivi del 60% e azzera le sorprese di fine mese.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/cassa-cantiere", label: "Cassa Cantiere" },
      { href: "/funzionalita/prima-nota", label: "Prima Nota" },
    ],
  },

  "/funzionalita/timbrature-gps": {
    title: "Timbrature GPS Cantiere per Operai",
    description:
      "App mobile timbrature operai con GPS geofence cantiere, antifrode foto-timbratura, integrazione cedolini paga CCNL Edilizia, ore extra/notturne calcolate automaticamente.",
    h1: "Timbrature GPS per Imprese Edili",
    intro:
      "Edilizia in Cloud offre un'app mobile dedicata alle timbrature operai con GPS geofence per cantiere, antifrode foto-timbratura opzionale, integrazione diretta con cedolini paga CCNL Edilizia industria/artigianato, calcolo automatico ore extra, notturne, festive. Recupero medio 1-3 ore al mese per operaio.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/cedolini-paga", label: "Cedolini Paga" },
      { href: "/funzionalita/hr-personale", label: "HR e Personale" },
    ],
  },

  "/funzionalita/ordini-acquisto": {
    title: "Ordini Acquisto Fornitori Edilizia | Edilizia in Cloud",
    description:
      "Gestione ordini fornitori con PO digitali, conferma firma elettronica, riconciliazione DDT/fatture, listini fornitori aggiornati, tracking arrivi cantiere. Recupero 4% sui prezzi.",
    h1: "Ordini Acquisto per Imprese Edili",
    intro:
      "Edilizia in Cloud gestisce gli ordini fornitori con PO digitali, conferma firma elettronica del fornitore, riconciliazione automatica DDT/fatture/ordine, listini fornitori aggiornati, tracking arrivi in cantiere via app. Recupero medio del 4% sui prezzi grazie a controllo prezzi storici e gare automatiche.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/magazzino-cantiere", label: "Magazzino Cantiere" },
      { href: "/funzionalita/ddt-digitali", label: "DDT Digitali" },
    ],
  },

  "/funzionalita/magazzino-cantiere": {
    title: "Magazzino cantiere, DDT e fatture fornitori",
    description: "Collega materiali, ordini, bolle e fatture alle commesse. Segui consegne, prezzi da completare e costi attribuiti, con verifica dell’ufficio.",
    h1: "Sai cosa è arrivato. E quanto costa al cantiere.",
    intro: "Edilizia in Cloud collega materiali, ordini, bolle e fatture alle commesse. Un ordine, una consegna e una fattura documentano passaggi diversi: prezzi mancanti e ripartizioni richiedono la verifica dell’ufficio. Oltre 150 aziende. Avvio assistito con tempi concordati dopo la verifica dei dati.",
    extra: `<h2>Tre provenienze del materiale</h2><p>Consegna del fornitore al cantiere, acquisto dell’operaio al banco oppure prelievo dal magazzino dell’impresa. Un prelievo interno non è un nuovo acquisto.</p><h2>Dalla bolla alla fattura</h2><p>Registra fornitore, numero, data, materiali, quantità, unità e commessa. Il prezzo mancante resta da completare. L’ufficio verifica i documenti e l’attribuzione dei costi.</p><h2>Un esempio illustrativo</h2><p>100 sacchi per Roma a 12 euro valgono 1.200 euro. Le altre righe per Milano valgono 2.400 euro: insieme compongono una fattura netta da 3.600 euro. La stessa fornitura non diventa tre costi distinti perché ha ordine, DDT e fattura. Questi sono dati ipotetici, non una schermata operativa.</p><h2>Le eccezioni da verificare</h2><p>Consegne parziali, fatture su più cantieri, rimborsi e prezzi mancanti richiedono controlli distinti. Per i resi va verificato il flusso in demo: non simuliamo uno storno automatico.</p>`,
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/ordini-acquisto", label: "Ordini Acquisto" },
      { href: "/funzionalita/ddt-digitali", label: "Bolle e DDT" },
      { href: "/funzionalita/margini-cantiere", label: "Margini di cantiere" },
    ],
  },

  "/funzionalita/sms-marketing": {
    title: "SMS Marketing Edilizia per Clienti e Cantieri",
    description:
      "SMS transazionali e marketing per imprese edili: notifiche cantiere automatiche, promemoria sopralluogo, alert SAL/fattura. Deliverability 99% Italia, integrazione CRM.",
    h1: "SMS Marketing per Imprese Edili",
    intro:
      "Edilizia in Cloud integra SMS transazionali e marketing per imprese edili: notifiche cantiere automatiche, promemoria sopralluoghi, alert SAL pronti, scadenze fatture. Deliverability 99% sui circuiti italiani, integrazione CRM per personalizzazione, conformità GDPR per consensi e disiscrizione.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/whatsapp-marketing", label: "WhatsApp Marketing" },
      { href: "/funzionalita/email-marketing", label: "Email Marketing" },
    ],
  },

  "/funzionalita/pipeline-vendite": {
    title: "Pipeline Vendite Edilizia e Preventivi",
    description:
      "Pipeline preventivi visuale per imprese edili: drag&drop fasi (lead/sopralluogo/preventivo/trattativa/firmato), forecast cassa, conversion rate per fonte, target vs actual.",
    h1: "Pipeline Vendite per Imprese Edili",
    intro:
      "Edilizia in Cloud offre una pipeline preventivi visuale stile Trello per imprese edili: drag&drop tra fasi (lead, sopralluogo, preventivo inviato, trattativa, firmato), forecast cassa basato su probabilità chiusura, conversion rate per fonte (Google, Facebook, passaparola), target vs actual mensile.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/crm-edilizia", label: "CRM Edilizia" },
      { href: "/funzionalita/preventivi-edilizia", label: "Preventivi Edilizia" },
    ],
  },

  // ── Funzionalità — TIER 3 (vertical / niche / advanced) ───────────
  "/funzionalita/fotovoltaico": {
    title: "Software Gestione Cantieri Fotovoltaico",
    description:
      "Gestione progetti fotovoltaico residenziale e industriale: pratiche GSE, Superbonus 110%/Conto Termico, pratiche Enel, schede tecniche pannelli, monitoraggio post-installazione.",
    h1: "Software Fotovoltaico per Installatori e Costruttori",
    intro:
      "Edilizia in Cloud digitalizza la gestione completa dei cantieri fotovoltaici residenziali e industriali: pratiche GSE Scambio sul Posto e Ritiro Dedicato, Superbonus 110% e Conto Termico, pratiche Enel/distributore, schede tecniche pannelli e inverter, monitoraggio post-installazione, garanzia 25 anni gestita.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/per/fotovoltaico", label: "Per Installatori Fotovoltaico" },
      { href: "/funzionalita/finanziamenti-cantieri", label: "Finanziamenti Cantieri" },
    ],
  },

  "/funzionalita/manutenzione-impianti": {
    title: "Manutenzione Impianti e Libretti Digitali",
    description:
      "Manutenzione programmata e correttiva impianti idraulici, elettrici, climatizzazione, fotovoltaici. Libretti d'impianto, scadenze normative DPR 74/2013, FGAS, app tecnico mobile.",
    h1: "Manutenzione Impianti per Manutentori Edili",
    intro:
      "Edilizia in Cloud gestisce la manutenzione programmata e correttiva di impianti termici, idraulici, elettrici, climatizzazione e fotovoltaici. Libretti d'impianto digitali, scadenze normative DPR 74/2013 e FGAS controllate, contratti di manutenzione tracciati, app mobile per tecnico in trasferta.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/ticket-assistenza", label: "Ticket Assistenza" },
      { href: "/funzionalita/calendario-lavori", label: "Calendario Lavori" },
    ],
  },

  "/funzionalita/ddt-digitali": {
    title: "DDT Digitali Edilizia con Firma Mobile",
    description:
      "Documenti di trasporto digitali con integrazione fatturazione SDI, firma autista in mobilità, archivio CAD decennale, riconciliazione automatica con ordini e fatture.",
    h1: "DDT Digitali per Imprese Edili",
    intro:
      "Edilizia in Cloud digitalizza i documenti di trasporto: emissione DDT in 30 secondi, firma elettronica autista in mobilità, integrazione fatturazione SDI per emissione differita, archivio decennale conforme CAD, riconciliazione automatica con ordini di acquisto e fatture fornitori.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/ordini-acquisto", label: "Ordini Acquisto" },
      { href: "/funzionalita/magazzino-cantiere", label: "Magazzino Cantiere" },
    ],
  },

  "/funzionalita/ritenute-garanzia": {
    title: "Ritenute di Garanzia e Subappalto Edilizia",
    description:
      "Gestione ritenute 0,5% L. 296/2006 e 4% INPS subappalto art. 17 ter D.P.R. 633/72. Scadenze svincolo controllate, DURC verificati, archivio documentale a norma.",
    h1: "Ritenute di Garanzia per Imprese Edili",
    intro:
      "Edilizia in Cloud gestisce le ritenute di garanzia 0,5% L. 296/2006 sui cantieri pubblici e la ritenuta 4% INPS sul subappalto art. 17 ter D.P.R. 633/72: scadenze svincolo controllate, DURC verificati prima dello svincolo, archivio documentale conforme CAD. Recupero medio 0,5% di valore cantiere mai svincolato per dimenticanza.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/gestione-subappalti", label: "Gestione Subappalti" },
      { href: "/funzionalita/scadenzario", label: "Scadenzario" },
    ],
  },

  "/funzionalita/finanziamenti-cantieri": {
    title: "Finanziamenti Cantieri e Cessione Credito",
    description:
      "Gestione cessione credito Superbonus/Sismabonus/Ecobonus, factoring fatture cantiere, anticipo SAL banche, dossier finanziabilità. Banche concorrenti per ridurre lo sconto.",
    h1: "Finanziamenti Cantieri per Imprese Edili",
    intro:
      "Edilizia in Cloud gestisce la cessione del credito Superbonus 110%, Sismabonus, Ecobonus, il factoring delle fatture cantiere, l'anticipo SAL bancario. Dossier finanziabilità preparato automaticamente, banche concorrenti messe in competizione per ridurre il costo dello sconto. Recupero medio 2% sul valore del credito ceduto.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/fotovoltaico", label: "Fotovoltaico" },
      { href: "/funzionalita/cassa-cantiere", label: "Cassa Cantiere" },
    ],
  },

  "/funzionalita/lead-form-facebook": {
    title: "Lead Form Facebook per Imprese Edili",
    description:
      "Integrazione Lead Ads Facebook/Instagram: sync automatico CRM, qualificazione AI, distribuzione commerciali. Conversione lead-cliente edilizia 8-12% medio.",
    h1: "Lead Form Facebook per Imprese Edili",
    intro:
      "Edilizia in Cloud integra direttamente i Lead Ads Facebook e Instagram: sync automatico nel CRM, qualificazione AI dei lead in base a budget/zona/intento, distribuzione automatica ai commerciali, follow-up multi-canale. Conversione lead-cliente edilizia media 8-12% con qualificazione AI.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/crm-edilizia", label: "CRM Edilizia" },
      { href: "/funzionalita/pipeline-vendite", label: "Pipeline Vendite" },
    ],
  },

  "/funzionalita/quote-builder-ai": {
    title: "Quote Builder AI per Preventivi Edilizia",
    description:
      "Generatore preventivi AI per imprese edili: riconoscimento foto cantiere, suggerimento computo metrico, prezzari regionali integrati, draft in 5 minuti invece di 4 ore.",
    h1: "Quote Builder AI per Imprese Edili",
    intro:
      "Edilizia in Cloud usa l'AI per generare preventivi edili in 5 minuti invece di 4 ore: il sistema analizza le foto del cantiere, suggerisce le voci di computo metrico, applica i prezzari regionali aggiornati (DEI Lombardia, Lazio, Sicilia), genera la pre-bozza pronta per essere rifinita. Tempi da misurare sui propri preventivi.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/preventivi-edilizia", label: "Preventivi Edilizia" },
      { href: "/funzionalita/agenti-ai", label: "Agenti AI" },
    ],
  },

  "/funzionalita/app-cantiere-mobile": {
    title: "App Cantiere Mobile iOS e Android",
    description:
      "App mobile dedicata capocantiere/operai (iOS/Android): timbrature, foto, ordini, SAL, giornale lavori, comunicazione team. Offline-first per cantieri senza copertura.",
    h1: "App Cantiere Mobile per Imprese Edili",
    intro:
      "Edilizia in Cloud offre un'app mobile dedicata a capocantieri e operai (iOS e Android): timbrature GPS, foto geolocalizzate, ordini materiali, registrazione SAL, giornale lavori, comunicazione team. Architettura offline-first che funziona anche in cantieri senza copertura, sincronizzazione appena torna la connessione.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/foto-cantiere", label: "Foto Cantiere" },
      { href: "/funzionalita/timbrature-gps", label: "Timbrature GPS" },
    ],
  },

  // ── Funzionalità — TIER 4 (HR / accounting / supporting) ──────────
  "/funzionalita/cedolini-paga": {
    title: "Cedolini Paga Edilizia e CCNL",
    description:
      "Bozza di cedolino dalle timbrature: ore, straordinari 25/50/100%, INPS, Cassa Edile e IRPEF. Il consulente controlla, gli operai li vedono in app.",
    h1: "Cedolini Paga per Imprese Edili",
    intro:
      "Edilizia in Cloud prepara la bozza del cedolino di ogni operaio dalle timbrature di cantiere: ore ordinarie, straordinari al 25, 50 e 100%, lordo dallo stipendio in anagrafica, contributi INPS e Cassa Edile e IRPEF con le aliquote standard dell'Edilizia Industria, con i giorni di timbratura incompleta segnalati. Ogni bozza va controllata dal consulente del lavoro, che applica il contratto e fa gli adempimenti: il gestionale prepara i dati, non lo sostituisce. I cedolini restano nell'archivio di ogni dipendente, visibili dall'app di cantiere; i saldi di ferie, permessi e ROL scendono quando approvi una richiesta; le righe F24 di IVA e ritenute IRPEF (codice 1001) sono precompilate, il versamento lo fai tu.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/hr-personale", label: "HR e Personale" },
      { href: "/funzionalita/timbrature-gps", label: "Timbrature GPS" },
    ],
  },

  "/funzionalita/ferie-permessi": {
    title: "Ferie e Permessi Edilizia per Operai",
    description:
      "Gestione ferie, ROL, permessi, malattie integrata con CCNL Edilizia. App self-service operaio, approvazione capocantiere, conteggio automatico residui, calendario condiviso.",
    h1: "Ferie e Permessi per Imprese Edili",
    intro:
      "Edilizia in Cloud gestisce ferie, ROL, permessi e malattie integrati con CCNL Edilizia: app self-service per l'operaio (richiesta dal telefono), approvazione capocantiere con un click, conteggio automatico residui, calendario condiviso per evitare sovrapposizioni cantieri. Meno inserimenti manuali, con risparmio da misurare.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/cedolini-paga", label: "Cedolini Paga" },
      { href: "/funzionalita/hr-personale", label: "HR e Personale" },
    ],
  },

  "/funzionalita/ticket-assistenza": {
    title: "Ticket Assistenza Edilizia e Garanzie",
    description:
      "Ticketing post-cantiere e garanzia 10 anni edilizia (art. 1669 c.c.): SLA, escalation, integrazione portale cliente, knowledge base, app tecnico mobile per interventi.",
    h1: "Ticket Assistenza per Imprese Edili",
    intro:
      "Edilizia in Cloud gestisce il post-cantiere e la garanzia decennale art. 1669 c.c. con un sistema di ticketing dedicato: SLA configurabili, escalation automatica, integrazione portale cliente per apertura ticket self-service, knowledge base, app tecnico mobile per intervento sul posto. Riduce 1,5 ore per ticket.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/manutenzione-impianti", label: "Manutenzione Impianti" },
      { href: "/funzionalita/portale-clienti", label: "Portale Clienti" },
    ],
  },

  "/funzionalita/chat-interna": {
    title: "Chat Aziendale Edilizia per Cantieri",
    description:
      "Chat aziendale per impresa edile: capocantiere, operai, ufficio. Canali per cantiere, condivisione foto/file/audio, conformità GDPR (no WhatsApp privato), notifiche urgenti.",
    h1: "Chat Aziendale per Imprese Edili",
    intro:
      "Edilizia in Cloud offre una chat aziendale dedicata all'impresa edile: canali per ogni cantiere, condivisione foto/file/audio, conformità GDPR (i messaggi restano dell'azienda quando l'operaio se ne va, a differenza di WhatsApp privato), notifiche urgenti, integrazione con i moduli operativi.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/app-cantiere-mobile", label: "App Cantiere Mobile" },
      { href: "/funzionalita/giornale-lavori", label: "Giornale Lavori" },
    ],
  },

  "/funzionalita/registro-iva": {
    title: "Registri IVA Edilizia e LIPE Automatica",
    description:
      "Registri IVA acquisti/vendite/corrispettivi automatici da SDI, liquidazione periodica IVA (LIPE), conservazione decennale CAD, esibizione GdF in 30 secondi.",
    h1: "Registri IVA per Imprese Edili",
    intro:
      "Edilizia in Cloud genera automaticamente registri IVA acquisti, vendite e corrispettivi a partire dalle fatture SDI, calcola la liquidazione periodica IVA (LIPE) trimestrale o mensile, gestisce reverse charge edilizia (art. 17 c. 6 D.P.R. 633/72) e split payment PA. Conservazione decennale CAD inclusa.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/contabilita-fiscale", label: "Contabilità Fiscale" },
      { href: "/funzionalita/cassetto-sdi", label: "Cassetto Fiscale SDI" },
    ],
  },

  "/funzionalita/contabilita-fiscale": {
    title: "Contabilità Fiscale Edilizia e XBRL",
    description:
      "Contabilità ordinaria/semplificata edilizia: piano dei conti settoriale, ammortamenti automatici, bilancio CEE, esportazione XBRL Banca d'Italia, integrazione fatture SDI.",
    h1: "Contabilità Fiscale per Imprese Edili",
    intro:
      "Edilizia in Cloud offre contabilità ordinaria e semplificata dedicata all'edilizia: piano dei conti settoriale, ammortamenti automatici secondo DM 31/12/1988, bilancio CEE conforme art. 2424-2425 c.c., esportazione XBRL Banca d'Italia per il commercialista, integrazione automatica con fatture SDI e prima nota.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/registro-iva", label: "Registri IVA" },
      { href: "/funzionalita/prima-nota", label: "Prima Nota" },
    ],
  },

  "/funzionalita/calendario-lavori": {
    title: "Calendario Lavori Edilizia e Gantt Cantieri",
    description:
      "Calendario condiviso per pianificazione cantieri: gantt visuale multi-cantiere, allocazione squadre, conflict detection, integrazione meteo, sync Google/Outlook.",
    h1: "Calendario Lavori per Imprese Edili",
    intro:
      "Edilizia in Cloud offre un calendario condiviso per la pianificazione cantieri: gantt visuale multi-cantiere, allocazione squadre con conflict detection automatica, integrazione previsioni meteo per riprogrammazione, sincronizzazione Google Calendar e Outlook, app mobile per il capocantiere.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/gestione-cantieri", label: "Gestione Cantieri" },
      { href: "/funzionalita/hr-personale", label: "HR e Personale" },
    ],
  },

  "/funzionalita/report-fatturazione": {
    title: "Report Fatturazione Edilizia Mensile",
    description:
      "Reportistica fatturazione (per cliente, cantiere, periodo, agente), dashboard mensile fatturato/incassato/scaduto, export PDF/Excel, KPI commerciali, target vs actual.",
    h1: "Report Fatturazione per Imprese Edili",
    intro:
      "Edilizia in Cloud genera reportistica completa sulla fatturazione: vista per cliente, cantiere, periodo, agente. Dashboard mensile con fatturato, incassato e scaduto, export PDF/Excel per il commercialista, KPI commerciali per la rete vendita, target vs actual mensile per ogni filiale o agente.",
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/cruscotto-aziendale", label: "Cruscotto Aziendale" },
      { href: "/funzionalita/scadenzario", label: "Scadenzario" },
    ],
  },

  "/prezzi": {
    title: "Prezzi Edilizia in Cloud | Piani e Prova Gratis",
    description:
      "I piani di Edilizia in Cloud: Gestionale, Professionista e Impresa AI. Utenti illimitati, zero costi di attivazione, zero vincoli. Prova gratis 31 giorni.",
    h1: "Il gestionale per la tua impresa: un flusso di lavoro collegato",
    intro:
      "Edilizia in Cloud propone Scopri, Gestionale, Professionista e Impresa AI: la scelta dipende dalle esigenze operative. Le funzionalità disponibili sono indicate per ciascun piano. Avvio assistito e tempi concordati dopo la verifica dei dati.",
    extra: `
    <p>Scopri, Gestionale, Professionista e Impresa AI coprono esigenze diverse. Confronta le funzionalità del piano con i processi della tua impresa e valuta il flusso in demo.</p>

    <h2>I piani di Edilizia in Cloud</h2>
    <h3>Piano Gestionale</h3>
    <p>Pensato per imprese edili fino a 500K € di fatturato che vogliono uscire da Excel e WhatsApp. Include commesse illimitate con SAL e marginalità per commessa, fatturazione elettronica SDI con DDT, note di credito e proforma, previsionale di cassa a 60 giorni, app operai con GPS e rapportino, utenti illimitati e 10 GB di storage con SLA 99,5%. È il punto di partenza ideale per chi digitalizza per la prima volta l'impresa.</p>
    <h3>Piano Professionista</h3>
    <p>Per imprese da 500K a 2M € di fatturato. Aggiunge giornale lavori, ordini di acquisto e adempimenti D.Lgs 81, gestione subappalti con Gantt e ritenute, scadenzario con tesoreria e liquidazione IVA, collegamento bancario PSD2, previsionale di cassa a 90 giorni, CRM con pipeline opportunità, 5.000 email marketing al mese, computo metrico AI, portale clienti e HR con cedolini strutturati. È il piano più popolare tra le imprese edili strutturate.</p>
    <h3>Piano Impresa AI</h3>
    <p>Per imprese oltre 2M € di fatturato o multi-cantiere. Include tutto il Professionista più gestione multi-sede, 3 conti bancari PSD2, previsionale di cassa a 365 giorni, export XBRL con archiviazione decennale, 20.000 email marketing al mese, portale clienti white-label, agenti AI inclusi (render AI, verifica ordini AI, agente vocale con 200 minuti, bot WhatsApp), API REST con webhook, 100 GB di storage, SLA 99,9% e supporto dedicato con risposta in 1 ora.</p>

    <h2>Cosa è incluso in tutti i piani</h2>
    <ul>
      <li><strong>Fatturazione elettronica SDI</strong> — fatture B2B e FatturaPA, split payment, reverse charge edilizia, conservazione a norma decennale</li>
      <li><strong>Gestione cantieri e preventivi</strong> con prezzari regionali (DEI, Lombardia, Veneto, Sicilia)</li>
      <li><strong>App mobile iOS e Android</strong> con funzionamento offline</li>
      <li><strong>Aggiornamenti continui</strong> inclusi, senza costi extra</li>
      <li><strong>Supporto italiano dedicato</strong> via chat, email e telefono</li>
      <li><strong>Conformità GDPR e cifratura</strong>, backup giornalieri</li>
    </ul>

    <h2>Quanto costa davvero un gestionale edilizia?</h2>
    <p>Edilizia in Cloud collega ufficio e cantiere: meno dati ricopiati, costi previsti e reali sulla commessa. Il risparmio va misurato sui processi della singola impresa; nessun ROI fisso garantito.</p>

    <h2>Senza vincoli e con prova gratuita</h2>
    <p>Ogni piano parte con 31 giorni di prova gratuita completa e con il supporto del team per importare anagrafiche, cantieri e fatture esistenti. Non ci sono costi di attivazione, non c'è un contratto minimo: l'abbonamento è mensile e si può cambiare piano o disdire in qualsiasi momento. I dati restano sempre tuoi e sono esportabili in formato strutturato.</p>

    <h2>Quale piano scegliere per la tua impresa edile</h2>
    <p>La scelta dipende dal fatturato e dalle esigenze gestionali, non dal numero di utenti: gli utenti sono illimitati in tutti i piani. Se la tua impresa fattura fino a 500K € e vuoi soprattutto commesse, fatturazione SDI e marginalità ordinate, il <strong>Gestionale</strong> è il punto di partenza naturale. Se fatturi tra 500K e 2M €, gestisci più cantieri contemporaneamente, affidi lavorazioni in subappalto e vuoi anche CRM e controllo di tesoreria, il <strong>Professionista</strong> ti dà giornale lavori, subappalti con ritenute, banca PSD2 e HR con cedolini. Se superi i 2M € o lavori multi-sede e vuoi delegare lavoro agli agenti AI e integrare altri sistemi via API, <strong>Impresa AI</strong> è la scelta giusta. In ogni caso puoi iniziare da un piano e fare l'upgrade quando l'impresa cresce, senza perdere alcun dato.</p>

    <h2>Il ritorno sull'investimento</h2>
    <p>Per molte imprese edili l'abbonamento si ripaga già nel primo mese. Recuperare anche solo poche ore a settimana di lavoro amministrativo, evitare un errore di fatturazione o intercettare in tempo un cantiere che sta perdendo margine vale spesso più del canone annuale. Considera che gli ERP tradizionali aggiungono al canone costi di setup, formazione e consulenza che con Edilizia in Cloud non esistono: l'onboarding guidato e il supporto italiano sono inclusi. Il prezzo che vedi è il prezzo che paghi.</p>

    <h2>Domande frequenti sui prezzi</h2>
    <h3>Quanto costa Edilizia in Cloud?</h3>
    <p>Edilizia in Cloud parte con avvio assistito per il piano Gestionale (imprese fino a 500K € di fatturato), 247€/mese per il Professionista (da 500K a 2M €) e 547€/mese per Impresa AI (oltre 2M € o multi-cantiere). Gli utenti sono illimitati in tutti i piani, i prezzi sono per impresa e non prevedono costi di attivazione.</p>
    <h3>Ci sono costi di attivazione o vincoli contrattuali?</h3>
    <p>No. Non ci sono costi di attivazione né vincoli di durata. L'abbonamento è mensile, puoi cambiare piano o disdire quando vuoi e gli aggiornamenti sono sempre inclusi nel canone.</p>
    <h3>È prevista una prova gratuita?</h3>
    <p>Sì, tutti i piani includono 31 giorni di prova gratuita con accesso completo alle funzionalità e supporto italiano dedicato per la configurazione iniziale e l'importazione dei dati.</p>
    <h3>Il prezzo si paga per cantiere o per impresa?</h3>
    <p>Il prezzo è per impresa, in base al numero di utenti del piano. Puoi gestire un numero illimitato di cantieri e clienti senza costi aggiuntivi.</p>
    <h3>Cosa succede ai miei dati se disdico?</h3>
    <p>I dati restano sempre tuoi. In caso di disdetta puoi esportarli in formato strutturato (JSON/CSV) e vengono poi cancellati dai sistemi nei tempi previsti, salvo gli obblighi di conservazione fiscale di legge.</p>
    <h3>Il supporto è incluso nel prezzo?</h3>
    <p>Sì. Il supporto italiano via chat, email e telefono è incluso in tutti i piani. Il piano Impresa AI aggiunge SLA 99,9%, supporto dedicato con risposta in 1 ora e 2 call con un consulente al mese.</p>
    <h2>Tabella prezzi Edilizia in Cloud (2026)</h2>
    <table>
      <thead>
        <tr><th>Piano</th><th>Prezzo</th><th>Per chi è</th><th>Differenze chiave</th></tr>
      </thead>
      <tbody>
        <tr><td>Gestionale</td><td>Consulenza dedicata</td><td>Imprese fino a 500K € di fatturato</td><td>Commesse illimitate con SAL e marginalità, fatturazione SDI + DDT, previsionale cassa 60 gg, app operai GPS, utenti illimitati</td></tr>
        <tr><td>Professionista</td><td>Consulenza dedicata</td><td>Imprese da 500K a 2M € di fatturato</td><td>Tutto Gestionale + giornale lavori e ODA, subappalti con Gantt e ritenute, tesoreria e banca PSD2, CRM, computo metrico AI, HR con cedolini</td></tr>
        <tr><td>Impresa AI</td><td>Consulenza dedicata</td><td>Imprese oltre 2M € o multi-cantiere</td><td>Tutto Professionista + multi-sede, agenti AI (render, vocale, WhatsApp), portale white-label, API REST, SLA 99,9%</td></tr>
      </tbody>
    </table>
    <p>Tutti i piani: prova gratuita di 31 giorni, nessun costo di attivazione, nessun vincolo contrattuale, cantieri e clienti illimitati.</p>
    `,
    links: [
      { href: "/demo", label: "Richiedi Demo Gratuita" },
      { href: "/funzionalita", label: "Funzionalità Incluse" },
      { href: "/confronto", label: "Confronta con Altri Software" },
    ],
    // FAQPage JSON-LD gestito dal componente React Prezzi.tsx
    // Non duplicare qui per evitare "Campo duplicato FAQPage" in GSC
  },

  "/confronto": {
  "title": "Confronto gestionali per imprese edili: quale scegliere",
  "description": "Confronta i gestionali per imprese edili: Edilizia in Cloud, Pillar, TeamSystem Construction, PriMus e altri. Fonti ufficiali, aggiornato a ottobre 2026.",
  "h1": "Confronto gestionali per imprese edili: quale scegliere?",
  "intro": "Stai valutando Pillar? Confronta il flusso di Edilizia in Cloud dalla trattativa al preventivo, fino a fasi, squadre e costi della commessa. Qui trovi anche TeamSystem Construction, PriMus e altre alternative.",
  "links": [
    {
      "href": "/blog/edilizia-in-cloud-vs-pillar/",
      "label": "Edilizia in Cloud vs Pillar"
    },
    {
      "href": "/confronto/vs-teamsystem/",
      "label": "Edilizia in Cloud vs TeamSystem Construction"
    },
    {
      "href": "/confronto/vs-primus/",
      "label": "Edilizia in Cloud vs PriMus ACCA"
    },
    {
      "href": "/blog/edilizia-in-cloud-vs-planradar/",
      "label": "Edilizia in Cloud vs PlanRadar"
    },
    {
      "href": "/blog/edilizia-in-cloud-vs-dylog-edilizia/",
      "label": "Edilizia in Cloud vs Dylog Edilizia"
    },
    {
      "href": "/confronto/vs-excel/",
      "label": "Edilizia in Cloud vs Excel"
    },
    {
      "href": "/confronto/vs-edilnet/",
      "label": "Edilizia in Cloud vs Edilnet"
    },
    {
      "href": "/confronto/vs-buildertrend/",
      "label": "Edilizia in Cloud vs Buildertrend"
    },
    {
      "href": "/blog/migliori-software-gestionali-edilizia-confronto/",
      "label": "Guida ai gestionali per imprese edili"
    },
    {
      "href": "/blog/come-scegliere-software-gestionale-edilizia/",
      "label": "Come scegliere il gestionale"
    }
  ],
  "extra": "<!-- punti fermi: src/lib/marketing/eicPuntiFermi.ts --><h2>Anche Edilizia in Cloud lavora su WhatsApp</h2><p>Con WhatsApp Business attivo (servizio aggiuntivo), titolare, ufficio e squadra scrivono al numero dell'azienda come scriverebbero a un collega. Un vocale diventa il rapportino della giornata. La foto della bolla carica il magazzino. Lo scontrino della merce presa in negozio finisce sulla commessa giusta. Chiedi un preventivo e lo ricevi in PDF nella chat. Prima di registrare, il sistema chiede conferma con Sì o No. Ai nuovi contatti risponde un agente che fissa l'appuntamento sul tuo calendario.</p><p>La differenza è cosa c'è dietro la chat: non un archivio di messaggi, ma tutto il gestionale. Il rapportino aggiorna ore e costi della commessa, la bolla aggiorna le giacenze, il preventivo finisce tra quelli del cliente. Chi preferisce l'app usa l'app, chi preferisce WhatsApp scrive: i dati arrivano nello stesso posto.</p><h2>Il gestionale si adatta alla tua azienda, non il contrario</h2><p>Ogni impresa lavora a modo suo, e Edilizia in Cloud parte da come lavori oggi. Scegli tu se il rapportino lo fa ogni operaio o il capo squadra per tutti, chi lo approva, quali fasi ha una commessa, quali modelli di preventivo usare, cosa vede ogni ruolo e quali moduli accendere. Le regole si cambiano dalle impostazioni, senza stravolgere il lavoro della squadra.</p><p>Un programma rigido ti obbliga a cambiare abitudini per stare dentro le sue caselle. Qui succede il contrario: si configura sul tuo flusso e cresce con te quando aggiungi un mestiere, una squadra o un ufficio.</p><section id=\"confronto-pillar\"><h2>Edilizia in Cloud vs Pillar</h2><p>Pillar documenta anche SDI e SAL. Metti alla prova il percorso commerciale e operativo di Edilizia in Cloud: pipeline, preventivi, fasi, squadre e costi.</p><p><a href=\"/blog/edilizia-in-cloud-vs-pillar/\">Confronto aggiornato con Pillar</a></p></section><h2>Prima il problema, poi il software</h2><p>TeamSystem Construction dichiara BIM, PSC, gare e un ERP con contabilità, divisi in più prodotti. PriMus fa computo e contabilità lavori: Edilizia in Cloud importa i computi PriMus senza ricopiarli e li porta in preventivo, commessa, SAL e fatture. Una funzione non descritta non va considerata assente.</p><h2>La prova pratica</h2><p>Usa lo stesso preventivo con tutti i fornitori: trasformalo in commessa, registra ore e materiali e verifica costi previsti e reali. Fai provare il flusso a ufficio e squadra.</p>",
  "jsonLd": {
    "@context": "https://schema.org",
    "@type": "ItemList",
    "name": "Confronti con Edilizia in Cloud",
    "numberOfItems": 8,
    "itemListElement": [
      {
        "@type": "ListItem",
        "position": 1,
        "name": "Edilizia in Cloud vs Pillar",
        "url": "https://www.ediliziaincloud.com/blog/edilizia-in-cloud-vs-pillar/"
      },
      {
        "@type": "ListItem",
        "position": 2,
        "name": "Edilizia in Cloud vs TeamSystem Construction",
        "url": "https://www.ediliziaincloud.com/confronto/vs-teamsystem/"
      },
      {
        "@type": "ListItem",
        "position": 3,
        "name": "Edilizia in Cloud vs PriMus ACCA",
        "url": "https://www.ediliziaincloud.com/confronto/vs-primus/"
      },
      {
        "@type": "ListItem",
        "position": 4,
        "name": "Edilizia in Cloud vs PlanRadar",
        "url": "https://www.ediliziaincloud.com/blog/edilizia-in-cloud-vs-planradar/"
      },
      {
        "@type": "ListItem",
        "position": 5,
        "name": "Edilizia in Cloud vs Dylog Edilizia",
        "url": "https://www.ediliziaincloud.com/blog/edilizia-in-cloud-vs-dylog-edilizia/"
      },
      {
        "@type": "ListItem",
        "position": 6,
        "name": "Edilizia in Cloud vs Excel",
        "url": "https://www.ediliziaincloud.com/confronto/vs-excel/"
      },
      {
        "@type": "ListItem",
        "position": 7,
        "name": "Edilizia in Cloud vs Edilnet",
        "url": "https://www.ediliziaincloud.com/confronto/vs-edilnet/"
      },
      {
        "@type": "ListItem",
        "position": 8,
        "name": "Edilizia in Cloud vs Buildertrend",
        "url": "https://www.ediliziaincloud.com/confronto/vs-buildertrend/"
      }
    ]
  }
},

  "/confronto/vs-teamsystem": {
  "title": "Edilizia in Cloud vs TeamSystem Construction: il confronto",
  "description": "TeamSystem Construction è una famiglia di prodotti; Edilizia in Cloud una sola piattaforma dal contatto all'incasso per la PMI edile. Fonti ufficiali.",
  "h1": "Edilizia in Cloud vs TeamSystem Construction: il confronto",
  "intro": "TeamSystem Construction è una famiglia di prodotti: CPM AI per la commessa, TSE Costruzioni AI per l'amministrazione, TS Cantieri per le piccole imprese, TS Sicurezza Cantieri, software BIM e altri. Edilizia in Cloud è una sola piattaforma per la PMI edile: il cliente entra come contatto, firma il preventivo dal telefono, la commessa nasce da sola, la squadra timbra e scrive il rapportino, il SAL diventa una rata e la fattura parte allo SDI. Qui trovi cosa dichiara TeamSystem sul suo sito e cosa fa oggi Edilizia in Cloud.",
  "links": [
    {
      "href": "/confronto/",
      "label": "Tutti i confronti"
    },
    {
      "href": "/blog/migliori-software-gestionali-edilizia-confronto/",
      "label": "Confronto generale dei gestionali"
    },
    {
      "href": "/demo/",
      "label": "Prova una tua commessa"
    }
  ],
  "extra": "<!-- punti fermi: src/lib/marketing/eicPuntiFermi.ts --><h2>Anche Edilizia in Cloud lavora su WhatsApp</h2><p>Con WhatsApp Business attivo (servizio aggiuntivo), titolare, ufficio e squadra scrivono al numero dell'azienda come scriverebbero a un collega. Un vocale diventa il rapportino della giornata. La foto della bolla carica il magazzino. Lo scontrino della merce presa in negozio finisce sulla commessa giusta. Chiedi un preventivo e lo ricevi in PDF nella chat. Prima di registrare, il sistema chiede conferma con Sì o No. Ai nuovi contatti risponde un agente che fissa l'appuntamento sul tuo calendario.</p><p>La differenza è cosa c'è dietro la chat: non un archivio di messaggi, ma tutto il gestionale. Il rapportino aggiorna ore e costi della commessa, la bolla aggiorna le giacenze, il preventivo finisce tra quelli del cliente. Chi preferisce l'app usa l'app, chi preferisce WhatsApp scrive: i dati arrivano nello stesso posto.</p><h2>Il gestionale si adatta alla tua azienda, non il contrario</h2><p>Ogni impresa lavora a modo suo, e Edilizia in Cloud parte da come lavori oggi. Scegli tu se il rapportino lo fa ogni operaio o il capo squadra per tutti, chi lo approva, quali fasi ha una commessa, quali modelli di preventivo usare, cosa vede ogni ruolo e quali moduli accendere. Le regole si cambiano dalle impostazioni, senza stravolgere il lavoro della squadra.</p><p>Un programma rigido ti obbliga a cambiare abitudini per stare dentro le sue caselle. Qui succede il contrario: si configura sul tuo flusso e cresce con te quando aggiungi un mestiere, una squadra o un ufficio.</p><h2>Quando valutare Edilizia in Cloud</h2><p>Valuta Edilizia in Cloud se sei una PMI che vende al privato o lavora in subappalto e vuoi un solo posto per tutto: trattative, preventivi di mestiere, firma con codice OTP, commessa con economia per fase, app per gli operai, SAL e rate, fatture e controllo di gestione. Ufficio e cantiere lavorano sullo stesso dato, senza passaggi da un programma all'altro.</p><h2>Quando valutare TeamSystem Construction</h2><p>Valuta TeamSystem Construction se ti servono strumenti che vanno oltre la commessa della PMI: progettazione e BIM, PSC, gestione delle gare con l'AI, un ERP con contabilità e adempimenti fiscali, prezzari DEI, o se il tuo commercialista e la tua amministrazione lavorano già con altri prodotti TeamSystem.</p><h2>Dove TeamSystem Construction è più forte</h2><ul><li>BIM: software BIM, BIM Audit, ambiente di condivisione (CDE) e BIM 4D/5D dentro CPM AI.</li><li>Sicurezza: oltre al POS, il PSC con la gestione delle interferenze (TS Sicurezza Cantieri).</li><li>Gare: un agente AI che legge i bandi in PDF, estrae i KPI e controlla la coerenza dei documenti.</li><li>Amministrazione: contabilità dell'impresa edile e adempimenti contabili e fiscali in TSE Costruzioni AI.</li><li>Badge di cantiere digitale secondo il DL 159/2025, dichiarato in TS Cantieri.</li></ul><h2>Novità di ottobre 2026</h2><h3>Preventivo con computo per ogni azienda</h3><p>Dal 29 ottobre ogni impresa può fare il preventivo a computo: capitoli, voci con misure, ore e marca, voci opzionali. Si firma online e diventa la commessa.</p><h3>Timbratura a un tocco</h3><p>L'operaio apre l'app e timbra: una giornata sola, e se cambia cantiere tocca il nuovo luogo. Ogni azienda decide le sue regole su rapportini e presenze.</p><h3>SAL uguale a rata</h3><p>Il SAL nasce dalle fasi, il cliente lo firma dal link e la rata matura in quel momento. L'ufficio sa cosa fatturare senza rifare i conti.</p><h3>Controllo di gestione rivisto</h3><p>Conto economico riclassificato, cash flow, posizione finanziaria, indici e un pacchetto per la banca che dice «bozza» se i dati non quadrano.</p><h3>Costi senza fattura</h3><p>Il gasolio, il ferramenta sotto casa, lo scontrino: si fotografa la ricevuta, si sceglie la fase e il costo entra nella commessa una volta sola.</p><h2>Come cambia il lavoro quotidiano</h2><h3>Com'è fatta l'offerta</h3><p>Edilizia in Cloud: Una sola piattaforma: contatto, preventivo, firma, commessa, cantiere, SAL, fattura, incasso e controllo di gestione. I moduli si accendono in base al piano e ogni persona vede solo quello che le serve.</p><p>TeamSystem Construction: Dichiarato sul sito ufficiale: una famiglia di prodotti per tutto il ciclo dell'opera, tra cui CPM AI, Cantieri App, TSE Costruzioni AI, TS Cantieri, software BIM, TS Sicurezza Cantieri, CRM, Prezzari DEI e Oracle Primavera.</p><p>Nel lavoro quotidiano: Con una piattaforma unica il dato scritto una volta passa dalla trattativa alla fattura. Con una famiglia di prodotti chiedi quali ti servono davvero e come si passano i dati.</p><h3>Clienti e trattative</h3><p>Edilizia in Cloud: Contatti e opportunità a fasi, motivo di perdita obbligatorio, calendario con km dalla sede e prenotazione online. I lead arrivano dai moduli Facebook e Instagram che l'azienda attiva; con WhatsApp Business un agente risponde e fissa l'appuntamento sul calendario vero.</p><p>TeamSystem Construction: Dichiarato sul sito ufficiale: un prodotto CRM è elencato nella famiglia Construction.</p><p>Nel lavoro quotidiano: Il commerciale apre il telefono e vede chi richiamare oggi. Il preventivo parte dalla trattativa, senza ricopiare nome, indirizzo e lavoro.</p><h3>Preventivo e computo</h3><p>Edilizia in Cloud: Preventivatori di mestiere (serramenti con disegno automatico degli infissi nel PDF, fotovoltaico con piano di posa e simulazione di produzione, bagni, tetti, clima, ristrutturazioni e altri) e preventivo a computo per ogni azienda, con import dei computi PriMus e 19 prezzari regionali.</p><p>TeamSystem Construction: Dichiarato sul sito ufficiale: TS Cantieri gestisce preventivi e computi; in CPM AI il computo è collegato al Gantt e un agente AI trasforma un computo in PDF in dati modificabili, esportabili in XLS o CSV.</p><p>Nel lavoro quotidiano: Il serramentista e l'impiantista fanno il preventivo con le voci del loro mestiere; chi lavora a computo riparte dal file che ha già, senza ribattere le voci.</p><h3>Firma del cliente</h3><p>Edilizia in Cloud: Firma elettronica con codice OTP via SMS o email su una copia del PDF bloccata, doppia firma delle clausole (art. 1341), cointestatario, verifica pubblica del documento firmato. Lavori extra e SAL si firmano dallo stesso tipo di link.</p><p>TeamSystem Construction: La firma del cliente sul preventivo non è indicata nelle pagine ufficiali lette.</p><p>Nel lavoro quotidiano: Il cliente firma dal divano, l'ufficio vede subito il contratto firmato e la commessa può partire. Nessuna carta da scansionare.</p><h3>Commessa ed economia per fase</h3><p>Edilizia in Cloud: Fasi e sottofasi con date, squadre e cronoprogramma che prende le date reali dai rapportini. Per ogni lavorazione: venduto, costo previsto (da preventivo e listino manodopera), costo reale e margine. Allarme se i costi corrono più dell'avanzamento.</p><p>TeamSystem Construction: Dichiarato sul sito ufficiale: CPM AI segue tutto il ciclo della commessa dalla gara agli acquisti, con costi preventivati ed effettivi, scostamenti, confronto dei margini fra commesse, Gantt, subappalti, SAL e giornale dei lavori.</p><p>Nel lavoro quotidiano: A metà lavoro sai quale fase sta mangiando il margine, non a fine anno quando il commercialista chiude i conti.</p><h3>Cantiere dal telefono</h3><p>Edilizia in Cloud: App per gli operai: timbratura a un tocco con GPS e cambio di luogo, rapportino diverso per operaio e caposquadra (anche a voce), foto, merce presa in negozio con la foto dello scontrino, mezzi e attrezzi con etichetta QR, documenti e buste paga.</p><p>TeamSystem Construction: Dichiarato sul sito ufficiale: Cantieri App per smartphone e tablet, collegata a CPM, per i rapportini; TS Cantieri dichiara timbratura da app con geolocalizzazione, turni, presenze e badge di cantiere digitale (DL 159/2025).</p><p>Nel lavoro quotidiano: La sera l'ufficio ha ore, foto e spese della giornata senza telefonate. Chi sta in cantiere usa due tasti, non un gestionale.</p><h3>Acquisti, bolle e magazzino</h3><p>Edilizia in Cloud: Ordini ai fornitori e richieste d'offerta; la bolla fotografata viene letta con l'AI, abbinata all'ordine e, alla conferma, carica il magazzino. Prelievo dal cantiere libero o con conferma dell'ufficio.</p><p>TeamSystem Construction: Dichiarato sul sito ufficiale: in CPM AI un agente importa DDT, richieste d'acquisto, rapportini, fatture e offerte da PDF o foto, da validare prima dell'import; TSE Costruzioni AI dichiara magazzino e logistica.</p><p>Nel lavoro quotidiano: La bolla non resta nel furgone: il costo finisce sulla commessa giusta e la giacenza è vera.</p><h3>Sicurezza in cantiere</h3><p>Edilizia in Cloud: POS sul modello ufficiale (DI 9/9/2014) con controllo dell'Allegato XV, DUVRI, verifica di idoneità tecnico-professionale con requisiti e scadenze, avvisi sulle scadenze del DURC.</p><p>TeamSystem Construction: Dichiarato sul sito ufficiale: TS Sicurezza Cantieri redige il POS da un archivio precompilato e personalizzabile, il PSC con la gestione delle interferenze e usa l'AI per suggerire misure e controllare la completezza.</p><p>Nel lavoro quotidiano: Se fai solo il POS della tua impresa, lo prepari dove stanno già operai e mezzi. Se redigi anche il PSC da coordinatore, TeamSystem dichiara uno strumento dedicato.</p><h3>SAL, fatture e incassi</h3><p>Edilizia in Cloud: Il SAL nasce dalle fasi e coincide con la rata del piano di pagamento; il cliente lo firma dal link e la rata matura. Fattura elettronica allo SDI, fatture dei fornitori ricevute in automatico, scadenzario e incassi.</p><p>TeamSystem Construction: Dichiarato sul sito ufficiale: CPM AI, TS Cantieri e TSE Costruzioni AI gestiscono i SAL; TS Cantieri dichiara fatture elettroniche attive e passive sull'esperienza di Fatture in Cloud; TSE Costruzioni AI copre contabilità e adempimenti fiscali.</p><p>Nel lavoro quotidiano: Dal SAL firmato alla fattura passano minuti, non giorni. La contabilità generale e il bilancio restano al commercialista, che in Edilizia in Cloud ha il suo accesso.</p><h3>Controllo di gestione</h3><p>Edilizia in Cloud: Margini per commessa, conto economico riclassificato, budget, cash flow, posizione finanziaria netta, indici e rating, previsionale di cassa con scenari e pacchetto per la banca.</p><p>TeamSystem Construction: Dichiarato sul sito ufficiale: nella pagina di CPM AI sono citati agenti contabili che suggeriscono registrazioni e codici IVA, riconciliano la banca e avvisano sulle scadenze fiscali.</p><p>Nel lavoro quotidiano: Prima di chiedere un fido sai cosa vedrà la banca, e lo vedi con i numeri dei cantieri, non con quelli dell'anno scorso.</p><h3>BIM e progettazione</h3><p>Edilizia in Cloud: Niente BIM e niente file IFC. Si lavora su computo, fasi e disegni DXF, da cui l'app conta blocchi e lunghezze per i materiali.</p><p>TeamSystem Construction: Dichiarato sul sito ufficiale: software BIM, BIM Audit, ambiente di condivisione TS CDE, TS Engineering AI e BIM 4D/5D in CPM AI.</p><p>Nel lavoro quotidiano: Se progetti o consegni in BIM, TeamSystem copre un lavoro che Edilizia in Cloud non fa. Se il tuo disegno è una pianta in DXF, ti basta per contare i materiali.</p><h3>Clienti, subappaltatori e commercialista</h3><p>Edilizia in Cloud: Portale del cliente (avanzamento, documenti, firme, rate, assistenza), app del subappaltatore con i suoi documenti, accesso del commercialista a più aziende. Assistenza post-vendita con ticket a 9 stati e interventi a squadre.</p><p>TeamSystem Construction: Dichiarato sul sito ufficiale: CPM AI offre collaborazione in cloud con i subappaltatori; la famiglia comprende TS Asset Management per la gestione degli immobili.</p><p>Nel lavoro quotidiano: Il cliente non telefona per sapere a che punto sei, il subappaltatore carica da solo il DURC, il commercialista prende i documenti senza email.</p><h2>Domande frequenti</h2><h3>TeamSystem Construction è un solo programma?</h3><p>No. Sul sito ufficiale è una famiglia di prodotti: CPM AI per la commessa, Cantieri App per i rapportini, TSE Costruzioni AI per l'amministrazione, TS Cantieri per le piccole imprese, TS Sicurezza Cantieri, software BIM e altri. Prima di confrontare, chiedi quali prodotti ti vengono proposti.</p><h3>Qual è la differenza principale con Edilizia in Cloud?</h3><p>Edilizia in Cloud è una piattaforma unica pensata per la PMI edile, dal contatto all'incasso: CRM, preventivi di mestiere, firma con codice OTP, commessa con economia per fase, app per gli operai, SAL come rata, fatture allo SDI e controllo di gestione. TeamSystem copre un perimetro più ampio con più prodotti, compresi BIM, PSC e un ERP con contabilità.</p><h3>Edilizia in Cloud fa anche BIM e contabilità generale?</h3><p>No. Non lavora su modelli BIM o IFC: legge i disegni DXF per contare i materiali. Non tiene la contabilità ordinaria né il bilancio: gestisce fatture, registro IVA, scadenzario, tesoreria e controllo di gestione, e dà un accesso al commercialista. Se ti servono BIM o un ERP contabile, TeamSystem li dichiara.</p><h3>Quale scegliere per una piccola impresa edile?</h3><p>Parti dai processi di tutti i giorni: trattative, preventivo, ore, bolle, SAL e margine. Fai fare lo stesso caso reale a entrambi i fornitori e fai provare il telefono a un tuo operaio. La dimensione dell'impresa, da sola, non decide quale software sia adatto.</p><h3>Posso portare i dati da TeamSystem?</h3><p>Il trasferimento parte da un campione dei dati esportati: anagrafiche, commesse aperte e documenti. Con l'avvio assistito decidi cosa portare e da dove ripartire con importi e avanzamento. Se usi Fatture in Cloud, Edilizia in Cloud ne importa fatture e clienti.</p><p>Siamo Edilizia in Cloud e siamo parte interessata: le informazioni sul concorrente vengono dalle sue pagine ufficiali.</p><h2>Fonti consultate il 30 ottobre 2026</h2><p><a href=\"https://www.teamsystem.com/construction/\">TeamSystem Construction: la famiglia di prodotti</a></p><p><a href=\"https://www.teamsystem.com/construction/project-management/\">TeamSystem CPM AI: commessa, costi, Gantt, BIM e SAL</a></p><p><a href=\"https://www.teamsystem.com/construction/project-management/funzionalita/agenti-ai/\">TeamSystem CPM AI: agenti AI per gare, computi e documenti</a></p><p><a href=\"https://www.teamsystem.com/construction/project-management/funzionalita/mobile/\">TeamSystem Cantieri App: rapportini da smartphone e tablet</a></p><p><a href=\"https://www.teamsystem.com/construction/gestione-imprese/\">TeamSystem TSE Costruzioni AI: contabilità, SAL e magazzino</a></p><p><a href=\"https://www.teamsystem.com/construction/teamsystem-cantieri/\">TeamSystem TS Cantieri: piccole imprese edili e artigiane</a></p><p><a href=\"https://www.teamsystem.com/construction/sicurezza-cantieri/\">TeamSystem TS Sicurezza Cantieri: POS e PSC</a></p>",
  "jsonLd": {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "name": "Edilizia in Cloud vs TeamSystem Construction: il confronto",
    "url": "https://www.ediliziaincloud.com/confronto/vs-teamsystem/",
    "dateModified": "2026-10-30",
    "citation": [
      "https://www.teamsystem.com/construction/",
      "https://www.teamsystem.com/construction/project-management/",
      "https://www.teamsystem.com/construction/project-management/funzionalita/agenti-ai/",
      "https://www.teamsystem.com/construction/project-management/funzionalita/mobile/",
      "https://www.teamsystem.com/construction/gestione-imprese/",
      "https://www.teamsystem.com/construction/teamsystem-cantieri/",
      "https://www.teamsystem.com/construction/sicurezza-cantieri/"
    ]
  }
},

  // FAQPage JSON-LD resta nel componente React: qui solo il testo
  "/confronto/vs-excel": {
  "title": "Gestione Cantieri con Excel: Limiti e Alternativa",
  "description": "Cosa Excel non fa da solo in un'impresa edile: timbrature GPS, rapportini, DDT letti con AI, SAL firmati dal cliente, SDI. E quando Excel basta.",
  "h1": "Edilizia in Cloud vs Excel: cosa il foglio non fa da solo in un'impresa edile",
  "intro": "Excel fa i conti. Non timbra, non fotografa la bolla, non manda la fattura allo SDI. In un'impresa edile i dati nascono in cantiere: qui vedi cosa cambia quando arrivano da soli in ufficio. E quando Excel ti basta davvero.",
  "links": [
    {
      "href": "/confronto/",
      "label": "Tutti i confronti"
    },
    {
      "href": "/blog/migliori-software-gestionali-edilizia-confronto/",
      "label": "Confronto generale dei gestionali"
    },
    {
      "href": "/demo/",
      "label": "Richiedi una demo"
    }
  ],
  "extra": "<!-- punti fermi: src/lib/marketing/eicPuntiFermi.ts --><h2>Anche Edilizia in Cloud lavora su WhatsApp</h2><p>Con WhatsApp Business attivo (servizio aggiuntivo), titolare, ufficio e squadra scrivono al numero dell'azienda come scriverebbero a un collega. Un vocale diventa il rapportino della giornata. La foto della bolla carica il magazzino. Lo scontrino della merce presa in negozio finisce sulla commessa giusta. Chiedi un preventivo e lo ricevi in PDF nella chat. Prima di registrare, il sistema chiede conferma con Sì o No. Ai nuovi contatti risponde un agente che fissa l'appuntamento sul tuo calendario.</p><p>La differenza è cosa c'è dietro la chat: non un archivio di messaggi, ma tutto il gestionale. Il rapportino aggiorna ore e costi della commessa, la bolla aggiorna le giacenze, il preventivo finisce tra quelli del cliente. Chi preferisce l'app usa l'app, chi preferisce WhatsApp scrive: i dati arrivano nello stesso posto.</p><h2>Il gestionale si adatta alla tua azienda, non il contrario</h2><p>Ogni impresa lavora a modo suo, e Edilizia in Cloud parte da come lavori oggi. Scegli tu se il rapportino lo fa ogni operaio o il capo squadra per tutti, chi lo approva, quali fasi ha una commessa, quali modelli di preventivo usare, cosa vede ogni ruolo e quali moduli accendere. Le regole si cambiano dalle impostazioni, senza stravolgere il lavoro della squadra.</p><p>Un programma rigido ti obbliga a cambiare abitudini per stare dentro le sue caselle. Qui succede il contrario: si configura sul tuo flusso e cresce con te quando aggiungi un mestiere, una squadra o un ufficio.</p><h2>Domande frequenti</h2><h3>Quali sono i limiti di gestire i cantieri con Excel?</h3><p>Excel fa bene i conti, ma i dati ce li deve mettere qualcuno. In un'impresa edile i dati nascono in cantiere: ore, rapportini, bolle, scontrini, DDT. Con Excel qualcuno li ricopia a mano, spesso la sera o a fine settimana. Così il margine di una commessa lo scopri tardi, e un errore di formula può restare nascosto per mesi.</p><h3>Quando Excel basta per un'impresa edile?</h3><p>Quando lavori su un cantiere alla volta, fai quasi tutto tu e la fattura elettronica la prepara il commercialista o un altro programma. Excel resta comodo anche per calcoli una tantum e analisi al volo. Quando le squadre sono più di una e i cantieri aperti si sovrappongono, ricopiare dati diventa un lavoro a sé: lì serve un gestionale.</p><h3>Copilot in Excel non risolve il problema?</h3><p>Copilot in Excel, secondo Microsoft, crea formule, grafici, tabelle pivot e dashboard e risponde a domande sui dati del file. È un aiuto vero per chi lavora sui fogli. Però lavora sui dati che qualcuno ha già inserito: non fa timbrare l'operaio, non riceve la foto della bolla, non manda la fattura allo SDI e non fa firmare il SAL al cliente.</p><h3>Posso portare i miei dati da Excel in Edilizia in Cloud?</h3><p>Sì. I clienti si importano da file Excel o CSV. Per cantieri, fornitori e storico ti affianchiamo noi: i tempi si concordano dopo aver visto i tuoi file.</p><h3>Posso continuare a usare Excel insieme a Edilizia in Cloud?</h3><p>Sì. Le timbrature si esportano in Excel o CSV e i dati dell'azienda si scaricano quando vuoi. Molti tengono Excel per le analisi al volo e lasciano al gestionale il lavoro di tutti i giorni.</p><h3>Edilizia in Cloud è difficile per chi è abituato a Excel?</h3><p>L'operaio vede solo quello che gli serve: oggi, timbratura, rapportino, foto, merce. Il caposquadra parte dalla sua squadra. L'ufficio approva. Ognuno usa poche schermate, pensate per il telefono. All'avvio ti affianchiamo noi, in italiano.</p><p>Siamo Edilizia in Cloud e siamo parte interessata. Aggiornato a ottobre 2026.</p>"
},

  // FAQPage JSON-LD resta nel componente React: qui solo il testo
  "/confronto/vs-buildertrend": {
  "title": "Buildertrend in Italiano? L'Alternativa Italiana",
  "description": "Buildertrend è nato per il mercato USA. Confronto per imprese italiane: SDI, POS e DUVRI, scadenze DURC, SAL e rate, prezzari regionali. Ottobre 2026.",
  "h1": "Edilizia in Cloud vs Buildertrend: cosa serve a un'impresa edile italiana",
  "intro": "Buildertrend è una piattaforma solida, costruita per i costruttori americani. In Italia però la fattura passa dallo SDI, il cantiere chiede il POS e il subappaltatore ha un DURC che scade. Qui vedi cosa dichiara Buildertrend e cosa copre Edilizia in Cloud.",
  "links": [
    {
      "href": "/confronto/",
      "label": "Tutti i confronti"
    },
    {
      "href": "/blog/migliori-software-gestionali-edilizia-confronto/",
      "label": "Confronto generale dei gestionali"
    },
    {
      "href": "/demo/",
      "label": "Richiedi una demo"
    }
  ],
  "extra": "<!-- punti fermi: src/lib/marketing/eicPuntiFermi.ts --><h2>Anche Edilizia in Cloud lavora su WhatsApp</h2><p>Con WhatsApp Business attivo (servizio aggiuntivo), titolare, ufficio e squadra scrivono al numero dell'azienda come scriverebbero a un collega. Un vocale diventa il rapportino della giornata. La foto della bolla carica il magazzino. Lo scontrino della merce presa in negozio finisce sulla commessa giusta. Chiedi un preventivo e lo ricevi in PDF nella chat. Prima di registrare, il sistema chiede conferma con Sì o No. Ai nuovi contatti risponde un agente che fissa l'appuntamento sul tuo calendario.</p><p>La differenza è cosa c'è dietro la chat: non un archivio di messaggi, ma tutto il gestionale. Il rapportino aggiorna ore e costi della commessa, la bolla aggiorna le giacenze, il preventivo finisce tra quelli del cliente. Chi preferisce l'app usa l'app, chi preferisce WhatsApp scrive: i dati arrivano nello stesso posto.</p><h2>Il gestionale si adatta alla tua azienda, non il contrario</h2><p>Ogni impresa lavora a modo suo, e Edilizia in Cloud parte da come lavori oggi. Scegli tu se il rapportino lo fa ogni operaio o il capo squadra per tutti, chi lo approva, quali fasi ha una commessa, quali modelli di preventivo usare, cosa vede ogni ruolo e quali moduli accendere. Le regole si cambiano dalle impostazioni, senza stravolgere il lavoro della squadra.</p><p>Un programma rigido ti obbliga a cambiare abitudini per stare dentro le sue caselle. Qui succede il contrario: si configura sul tuo flusso e cresce con te quando aggiungi un mestiere, una squadra o un ufficio.</p><h2>Domande frequenti</h2><h3>Buildertrend funziona per le imprese edili italiane?</h3><p>Buildertrend sul sito ufficiale si rivolge al mercato americano. Non indica fattura elettronica SDI, POS, DURC né prezzari regionali italiani, e per la contabilità dichiara il collegamento a QuickBooks, Xero e Sage Intacct. Un'impresa italiana dovrebbe gestire questi obblighi con altri strumenti. Edilizia in Cloud li tiene nello stesso posto della commessa.</p><h3>Buildertrend è disponibile in italiano?</h3><p>Sul sito ufficiale la lingua italiana non è indicata e il mercato dichiarato è quello USA, con sede a Omaha, in Nebraska. Edilizia in Cloud è in italiano in ogni schermata, anche nell'app degli operai, con assistenza in italiano.</p><h3>Software edilizia americano o italiano: cosa cambia davvero?</h3><p>Cambiano i documenti di tutti i giorni. In Italia la fattura passa dallo SDI, il cantiere chiede POS e DUVRI, i subappaltatori hanno un DURC con una scadenza e il SAL spesso è la rata che il cliente deve pagare. Un software americano lavora con altri standard: Buildertrend, per esempio, dichiara la fatturazione a stato avanzamento secondo lo standard AIA.</p><h3>Cosa ha annunciato Buildertrend nel 2026?</h3><p>Dai comunicati ufficiali: a febbraio Bill Pay, per pagare subappaltatori e fornitori con lettura AI delle fatture; a luglio l'acquisizione di BizJet AI, per sviluppare agenti AI; a settembre AI Submittals, AI Bill Capture, AI Client Updates, AI Plans, integrazioni con Sage Intacct e Bluebeam e una nuova app mobile.</p><h3>Posso passare da Buildertrend a Edilizia in Cloud?</h3><p>Sì. I clienti si importano da file Excel o CSV. Per cantieri, fornitori e documenti ti affianchiamo noi: i tempi si concordano dopo aver visto i dati esportati. Formazione e assistenza sono in italiano.</p><p>Siamo Edilizia in Cloud e siamo parte interessata. Aggiornato a ottobre 2026.</p>"
},

  "/confronto/vs-primus": {
  "title": "PriMus ACCA o Edilizia in Cloud? Computo e commessa",
  "description": "PriMus fa computo e contabilità lavori. Edilizia in Cloud importa i computi PriMus e li porta in preventivo, commessa, SAL e cantiere. Fonti ufficiali.",
  "h1": "PriMus ACCA o Edilizia in Cloud? Computo e commessa",
  "intro": "PriMus di ACCA è il programma di computo metrico e contabilità lavori che usano tecnici, imprese e PA. Edilizia in Cloud è il gestionale dell'impresa: da ottobre 2026 ogni azienda fa il preventivo a computo, importa i computi PriMus in XPWE o PDF senza ricopiarli, li ristampa con la stessa impaginazione e, sui lavori pubblici, tiene libretto, registro, SAL e certificato di pagamento dentro la commessa. Poi lo stesso computo diventa fasi, squadre, ore, materiali, rate e fatture. PriMus resta più forte sugli elaborati tecnici: qui sotto vedi dove.",
  "links": [
    {
      "href": "/confronto/",
      "label": "Tutti i confronti"
    },
    {
      "href": "/blog/migliori-software-gestionali-edilizia-confronto/",
      "label": "Confronto generale dei gestionali"
    },
    {
      "href": "/demo/",
      "label": "Prova una tua commessa"
    }
  ],
  "extra": "<!-- punti fermi: src/lib/marketing/eicPuntiFermi.ts --><h2>Anche Edilizia in Cloud lavora su WhatsApp</h2><p>Con WhatsApp Business attivo (servizio aggiuntivo), titolare, ufficio e squadra scrivono al numero dell'azienda come scriverebbero a un collega. Un vocale diventa il rapportino della giornata. La foto della bolla carica il magazzino. Lo scontrino della merce presa in negozio finisce sulla commessa giusta. Chiedi un preventivo e lo ricevi in PDF nella chat. Prima di registrare, il sistema chiede conferma con Sì o No. Ai nuovi contatti risponde un agente che fissa l'appuntamento sul tuo calendario.</p><p>La differenza è cosa c'è dietro la chat: non un archivio di messaggi, ma tutto il gestionale. Il rapportino aggiorna ore e costi della commessa, la bolla aggiorna le giacenze, il preventivo finisce tra quelli del cliente. Chi preferisce l'app usa l'app, chi preferisce WhatsApp scrive: i dati arrivano nello stesso posto.</p><h2>Il gestionale si adatta alla tua azienda, non il contrario</h2><p>Ogni impresa lavora a modo suo, e Edilizia in Cloud parte da come lavori oggi. Scegli tu se il rapportino lo fa ogni operaio o il capo squadra per tutti, chi lo approva, quali fasi ha una commessa, quali modelli di preventivo usare, cosa vede ogni ruolo e quali moduli accendere. Le regole si cambiano dalle impostazioni, senza stravolgere il lavoro della squadra.</p><p>Un programma rigido ti obbliga a cambiare abitudini per stare dentro le sue caselle. Qui succede il contrario: si configura sul tuo flusso e cresce con te quando aggiungi un mestiere, una squadra o un ufficio.</p><h2>Quando valutare Edilizia in Cloud</h2><p>Valuta Edilizia in Cloud se il computo per te è l'inizio del lavoro e non la fine: devi farlo firmare al cliente, trasformarlo in commessa, mandare le squadre, comprare i materiali, fatturare i SAL e capire a fine lavoro quanto hai guadagnato. Il tecnico può continuare con PriMus: tu riprendi il suo file.</p><h2>Quando valutare PriMus ACCA</h2><p>Valuta PriMus se il tuo lavoro è produrre elaborati tecnici: computi, analisi prezzi, contabilità dei lavori pubblici per la direzione lavori o la stazione appaltante, revisione prezzi, computo da CAD o da modello BIM. ACCA dichiara la conformità al Codice Appalti (D.Lgs. 36/2023) e ai CAM.</p><h2>Dove PriMus ACCA è più forte</h2><ul><li>Elaborati di contabilità più completi: anche sommario, liste in economia e libretto dei ferri.</li><li>Revisione prezzi con le 20 TOL e gli indici ISTAT, calcolata nel SAL; ACCA cita il decreto MIT n. 743 del 30/03/2026.</li><li>Conformità dichiarata al Codice Appalti (D.Lgs. 36/2023) e ai CAM (DM 256/2022).</li><li>Moduli collegati: analisi prezzi (PriMus-A), cronoprogramma (PriMus-K), computo da DWG/DXF (PriMus-CAD), BIM 5D (PriMus-IFC), capitolati (PriMus-C).</li><li>Ecosistema usBIM con PriMus online e il giornale dei lavori usBIM.gdl.</li></ul><h2>Novità di ottobre 2026</h2><h3>Computo nel preventivo per tutte le aziende</h3><p>Dal 29 ottobre il preventivo a computo è aperto a ogni impresa: capitoli, voci con misure, ore e marca, voci opzionali, documento per il cliente, firma online e commessa che nasce da sola.</p><h3>Import e stampa PriMus</h3><p>Carichi il file XPWE o il PDF di PriMus e le voci entrano con misure e prezzi. Puoi ristamparlo con la stessa grammatica: Tariffa, Designazione, righe di misura, SOMMANO, riporto a ogni pagina.</p><h3>Contabilità dei lavori pubblici sulla commessa</h3><p>Con l'interruttore «Lavoro pubblico»: elenco prezzi, libretto delle misure, registro di contabilità, SAL, certificato di pagamento, varianti e stampe in PDF.</p><h3>Quadro economico e perizie di variante</h3><p>Quadro economico con lavori e somme a disposizione, contrattuale bloccato che si sblocca solo con un motivo scritto, perizie di variante tracciate.</p><h3>Misure dai disegni DXF</h3><p>Carichi una pianta in DXF e l'app conta blocchi e lunghezze: infissi, punti luce, metri di battiscopa. Il DWG va salvato prima in DXF.</p><h2>Come cambia il lavoro quotidiano</h2><h3>A chi serve</h3><p>Edilizia in Cloud: All'impresa che vende, esegue e incassa: dal contatto alla fattura, con ufficio e cantiere sullo stesso dato.</p><p>PriMus ACCA: Dichiarato sul sito ufficiale: software di computo e contabilità lavori per tecnici, imprese e PA, per lavori pubblici e privati, anche nelle edizioni PriMus-P e PriMus-DCF.</p><p>Nel lavoro quotidiano: PriMus parla al tecnico che firma gli elaborati; Edilizia in Cloud parla al titolare che deve far quadrare cantiere e conti.</p><h3>Computo metrico</h3><p>Edilizia in Cloud: Preventivo a computo per ogni azienda: capitoli, voci con misure, ore, marca e modello, voci opzionali. Diventa il documento per il cliente, si firma online e fa nascere la commessa con le sue fasi.</p><p>PriMus ACCA: Dichiarato sul sito ufficiale: elenco prezzi, computo metrico, stima lavori, quadro economico, stima della manodopera e della sicurezza.</p><p>Nel lavoro quotidiano: In PriMus il computo è l'elaborato finito. In Edilizia in Cloud è il primo passo: dalle stesse voci partono squadre, acquisti e SAL.</p><h3>Computi già fatti in PriMus</h3><p>Edilizia in Cloud: Import dei file XPWE e dei PDF di PriMus senza ricopiare le voci; ristampa con la stessa impaginazione (Tariffa, Designazione, misure, SOMMANO, riporto) e i colori della tua azienda.</p><p>PriMus ACCA: Il formato XPWE è quello di PriMus: il computo nasce e si salva lì.</p><p>Nel lavoro quotidiano: Il geometra continua a lavorare in PriMus. L'impresa riprende lo stesso computo, lo manda al cliente e lo trasforma in commessa senza ribattere una riga.</p><h3>Prezzari e prezzi</h3><p>Edilizia in Cloud: Prezzari regionali di 19 regioni e province da adottare nel listino aziendale, accanto ai tuoi prezzi di acquisto e alla manodopera con costo orario.</p><p>PriMus ACCA: Dichiarato sul sito ufficiale: elenco prezzi e analisi prezzi con PriMus-A. Sul magazine di ACCA è annunciato SIBILLA, l'assistente AI che in PriMus suggerisce la voce di prezzario più adatta.</p><p>Nel lavoro quotidiano: Il prezzario serve per il computo ufficiale; il tuo listino serve per sapere quanto ti costa davvero quella voce.</p><h3>Contabilità dei lavori pubblici</h3><p>Edilizia in Cloud: Interruttore «Lavoro pubblico» sulla commessa: elenco prezzi, libretto delle misure, registro di contabilità, SAL, certificato di pagamento, varianti e stampe in PDF.</p><p>PriMus ACCA: Dichiarato sul sito ufficiale: libretto delle misure, registro di contabilità, sommario, SAL, certificato di pagamento, liste in economia e libretto dei ferri, con conformità al D.Lgs. 36/2023 e ai CAM.</p><p>Nel lavoro quotidiano: L'impresa tiene la sua contabilità dell'appalto dove ha già costi e squadre. Per gli elaborati della direzione lavori, PriMus dichiara un perimetro più ampio.</p><h3>Revisione prezzi</h3><p>Edilizia in Cloud: Non c'è un calcolo della revisione prezzi con le TOL e gli indici ISTAT.</p><p>PriMus ACCA: Dichiarato sul sito ufficiale: tabella delle 20 TOL, indici ISTAT, indice sintetico e calcolo nel SAL, in modalità manuale senza costi aggiuntivi; l'abbinamento automatico voce-TOL con l'AI fa parte del servizio POWER PACK.</p><p>Nel lavoro quotidiano: Se lavori su appalti pubblici con revisione prezzi, questo calcolo oggi va fatto con PriMus o con uno strumento dedicato.</p><h3>Quadro economico e varianti</h3><p>Edilizia in Cloud: Quadro economico con lavori e somme a disposizione, importo contrattuale bloccato che si sblocca solo con un motivo, perizie di variante. Sui lavori privati il lavoro extra parte in PDF e il cliente lo firma dal link.</p><p>PriMus ACCA: Dichiarato sul sito ufficiale: quadro economico e stima lavori fanno parte del computo.</p><p>Nel lavoro quotidiano: Il lavoro extra non resta una telefonata: è scritto, firmato e cambia subito l'importo della commessa e delle rate.</p><h3>Disegni e BIM</h3><p>Edilizia in Cloud: Lettura dei disegni DXF con conteggio di blocchi e lunghezze per i materiali. Niente DWG nativo (va salvato in DXF), niente BIM e niente file IFC.</p><p>PriMus ACCA: Dichiarato sul sito ufficiale: PriMus-CAD fa il computo da DWG e DXF, PriMus-IFC il BIM 5D.</p><p>Nel lavoro quotidiano: Per contare infissi e metri da una pianta basta il DXF. Per computare da un modello BIM serve PriMus-IFC.</p><h3>Dopo il computo: squadre, ore e materiali</h3><p>Edilizia in Cloud: Fasi e sottofasi con squadre e date, timbratura e rapportini dal telefono, materiali per fase validati dal tecnico, bolle lette con l'AI che caricano il magazzino, economia per lavorazione: venduto, previsto, reale e margine.</p><p>PriMus ACCA: Dichiarato sul sito ufficiale: cronoprogramma con PriMus-K e giornale dei lavori con usBIM.gdl; il servizio POWER PACK collega l'app mobile.</p><p>Nel lavoro quotidiano: Il computo dice quanto vale il lavoro. La commessa dice quanto ti sta costando, fase per fase, mentre il cantiere è aperto.</p><h3>Cliente privato: firma e pagamenti</h3><p>Edilizia in Cloud: Firma con codice OTP su una copia bloccata del PDF, piano di pagamento con acconto, SAL e rate, SAL firmato dal cliente che fa maturare la rata, portale cliente con avanzamento e documenti.</p><p>PriMus ACCA: Firma del cliente e incassi non sono indicati nelle pagine PriMus lette.</p><p>Nel lavoro quotidiano: Con il privato il problema non è il computo: è farlo firmare e farsi pagare alle scadenze giuste.</p><h3>Fatture e controllo di gestione</h3><p>Edilizia in Cloud: Fattura elettronica allo SDI, fatture dei fornitori ricevute in automatico, scadenzario, tesoreria, margini per commessa e controllo di gestione con pacchetto per la banca.</p><p>PriMus ACCA: Fatturazione SDI, incassi, CRM e magazzino non sono indicati nelle pagine PriMus lette.</p><p>Nel lavoro quotidiano: Se oggi passi il totale del SAL da PriMus a un altro programma per fatturare, qui il SAL e la fattura stanno nello stesso posto.</p><h3>Dove si usa e AI</h3><p>Edilizia in Cloud: Da browser in ufficio e dal telefono in cantiere, con permessi per ruolo: il tecnico vede il computo, l'operaio solo il suo lavoro.</p><p>PriMus ACCA: Dichiarato sul sito ufficiale: desktop come prodotto principale, PriMus online e PriMus Classic nel browser su usBIM; PriMus-AI è un chatbot per redigere a voce computi, libretti e SAL.</p><p>Nel lavoro quotidiano: PriMus resta lo strumento del tecnico alla scrivania. Edilizia in Cloud mette lo stesso computo in mano a ufficio, squadre e cliente.</p><h2>Domande frequenti</h2><h3>Edilizia in Cloud sostituisce PriMus?</h3><p>Dipende da chi sei. Se usi PriMus solo per fare il computo del preventivo, Edilizia in Cloud lo fa dentro il preventivo e lo porta in commessa. Se sei direttore lavori, lavori per la stazione appaltante, ti serve la revisione prezzi con le TOL o computi da modelli BIM, PriMus resta lo strumento di riferimento.</p><h3>Posso importare i computi fatti in PriMus?</h3><p>Sì. Edilizia in Cloud legge i file XPWE e i PDF di PriMus e carica voci, misure e prezzi senza ricopiarli. Puoi anche ristampare il computo con la stessa impaginazione di PriMus. In demo prova con un tuo file vero.</p><h3>Edilizia in Cloud fa la contabilità dei lavori pubblici?</h3><p>Sì, sulla commessa con l'interruttore «Lavoro pubblico»: elenco prezzi, libretto delle misure, registro di contabilità, SAL, certificato di pagamento e varianti, con stampe in PDF. Non calcola la revisione prezzi con le TOL; PriMus dichiara anche sommario, liste in economia e libretto dei ferri. Verifica i modelli richiesti dalla tua stazione appaltante.</p><h3>Posso usare PriMus ed Edilizia in Cloud insieme?</h3><p>Sì, ed è il caso più comune: il tecnico fa il computo in PriMus, l'impresa lo importa, lo manda in firma e lo trasforma in commessa con squadre, acquisti, SAL e fatture. Così nessuno ricopia le stesse voci in due programmi.</p><h3>Quali prezzari regionali ci sono?</h3><p>Edilizia in Cloud offre i prezzari di 19 regioni e province da adottare nel listino aziendale, accanto ai tuoi prezzi di acquisto e al costo orario della manodopera.</p><h3>PriMus funziona online?</h3><p>Sì. Il sito ufficiale ACCA presenta PriMus come software desktop e anche come PriMus online nel browser, sulla piattaforma usBIM. Le funzioni dipendono dalla versione e dai servizi scelti.</p><p>Siamo Edilizia in Cloud e siamo parte interessata: le informazioni sul concorrente vengono dalle sue pagine ufficiali.</p><h2>Fonti consultate il 30 ottobre 2026</h2><p><a href=\"https://www.acca.it/software-contabilita-lavori\">ACCA PriMus: computo e contabilità lavori</a></p><p><a href=\"https://www.acca.it/come-fare-la-revisione-prezzi-con-primus\">ACCA PriMus: revisione prezzi con le TOL</a></p><p><a href=\"https://www.acca.it/computo-metrico-online\">ACCA PriMus online: computo nel browser</a></p><p><a href=\"https://biblus.acca.it/notizie/arriva-sibilla-lai-esperta-delle-costruzioni/\">BibLus, il magazine di ACCA: l'assistente AI SIBILLA</a></p>",
  "jsonLd": {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "name": "PriMus ACCA o Edilizia in Cloud? Computo e commessa",
    "url": "https://www.ediliziaincloud.com/confronto/vs-primus/",
    "dateModified": "2026-10-30",
    "citation": [
      "https://www.acca.it/software-contabilita-lavori",
      "https://www.acca.it/come-fare-la-revisione-prezzi-con-primus",
      "https://www.acca.it/computo-metrico-online",
      "https://biblus.acca.it/notizie/arriva-sibilla-lai-esperta-delle-costruzioni/"
    ]
  }
},

  // FAQPage JSON-LD resta nel componente React: qui solo il testo
  "/confronto/vs-edilnet": {
  "title": "Edilnet o gestionale? Dalla richiesta alla commessa",
  "description": "Edilnet porta richieste di preventivo dai privati, non è un gestionale. Come trasformarle in sopralluogo, preventivo, firma OTP e commessa. Ottobre 2026.",
  "h1": "Edilizia in Cloud vs Edilnet: dalla richiesta di preventivo alla commessa",
  "intro": "Edilnet ti porta la richiesta di un privato. Poi tocca a te: richiamarlo, fare il sopralluogo, il preventivo, farlo firmare, aprire il cantiere. Questa pagina spiega cosa fa l'uno, cosa fa l'altro e come lavorano insieme.",
  "links": [
    {
      "href": "/confronto/",
      "label": "Tutti i confronti"
    },
    {
      "href": "/blog/migliori-software-gestionali-edilizia-confronto/",
      "label": "Confronto generale dei gestionali"
    },
    {
      "href": "/demo/",
      "label": "Richiedi una demo"
    }
  ],
  "extra": "<!-- punti fermi: src/lib/marketing/eicPuntiFermi.ts --><h2>Anche Edilizia in Cloud lavora su WhatsApp</h2><p>Con WhatsApp Business attivo (servizio aggiuntivo), titolare, ufficio e squadra scrivono al numero dell'azienda come scriverebbero a un collega. Un vocale diventa il rapportino della giornata. La foto della bolla carica il magazzino. Lo scontrino della merce presa in negozio finisce sulla commessa giusta. Chiedi un preventivo e lo ricevi in PDF nella chat. Prima di registrare, il sistema chiede conferma con Sì o No. Ai nuovi contatti risponde un agente che fissa l'appuntamento sul tuo calendario.</p><p>La differenza è cosa c'è dietro la chat: non un archivio di messaggi, ma tutto il gestionale. Il rapportino aggiorna ore e costi della commessa, la bolla aggiorna le giacenze, il preventivo finisce tra quelli del cliente. Chi preferisce l'app usa l'app, chi preferisce WhatsApp scrive: i dati arrivano nello stesso posto.</p><h2>Il gestionale si adatta alla tua azienda, non il contrario</h2><p>Ogni impresa lavora a modo suo, e Edilizia in Cloud parte da come lavori oggi. Scegli tu se il rapportino lo fa ogni operaio o il capo squadra per tutti, chi lo approva, quali fasi ha una commessa, quali modelli di preventivo usare, cosa vede ogni ruolo e quali moduli accendere. Le regole si cambiano dalle impostazioni, senza stravolgere il lavoro della squadra.</p><p>Un programma rigido ti obbliga a cambiare abitudini per stare dentro le sue caselle. Qui succede il contrario: si configura sul tuo flusso e cresce con te quando aggiungi un mestiere, una squadra o un ufficio.</p><h2>Domande frequenti</h2><h3>Edilnet è un gestionale per imprese edili?</h3><p>No. Il sito ufficiale edilnet.it presenta Edilnet come un portale che mette in contatto privati e imprese: il privato descrive il lavoro e riceve fino a 4 preventivi da ditte della sua zona. Strumenti per gestire cantieri, fatture, SAL o DDT non sono indicati sul sito ufficiale.</p><h3>Posso usare Edilnet e Edilizia in Cloud insieme?</h3><p>Sì, ed è il modo giusto di vederli. Edilnet ti porta la richiesta di preventivo. Edilizia in Cloud la segue: contatto, sopralluogo, preventivo, firma, commessa, SAL e fattura.</p><h3>Cosa succede in Edilizia in Cloud dopo una richiesta arrivata da Edilnet?</h3><p>La registri come contatto e opportunità. Fissi il sopralluogo in calendario e lo fai con il modello del tuo mestiere. Prepari il preventivo, anche con disegno degli infissi o render. Il cliente firma con un codice OTP via SMS o email. Da lì nasce la commessa, con fasi, squadre e margine per fase.</p><h3>Le richieste di Edilnet entrano da sole in Edilizia in Cloud?</h3><p>No: non c'è un collegamento diretto con Edilnet. La richiesta si registra come contatto, anche dal telefono. Entrano invece da soli i contatti dai moduli Meta che attivi, dai form sul tuo sito e dalle prenotazioni online del tuo calendario.</p><h3>Edilizia in Cloud ha un profilo pubblico con recensioni, come un portale?</h3><p>No, non è un portale e non ha una vetrina sua. Gestisce le recensioni del tuo profilo Google Business: le leggi e rispondi dall'app. Edilnet invece, sul sito ufficiale, dichiara un profilo dell'impresa con recensioni verificate.</p><h3>Qual è l'alternativa a Edilnet per gestire l'impresa?</h3><p>Se non cerchi un canale per trovare clienti ma uno strumento per gestirli, ti serve un gestionale edile. Edilizia in Cloud tiene insieme contatti, sopralluoghi, preventivi, firma, commesse, SAL, fatture SDI e l'app per gli operai.</p><p>Siamo Edilizia in Cloud e siamo parte interessata. Aggiornato a ottobre 2026.</p>"
},

  "/blog": {
    title: "Blog Edilizia | Guide per Imprese Edili",
    description:
      "Guide pratiche per imprese edili: gestione cantieri, preventivi, fatturazione elettronica, subappalti e digitalizzazione. Scritte da imprenditori edili.",
    h1: "Blog Edilizia in Cloud: guide pratiche per imprese edili italiane",
    intro:
      "Il blog di Edilizia in Cloud pubblica guide pratiche scritte da imprenditori edili per imprenditori edili. Articoli su gestione cantieri, preventivi professionali, fatturazione elettronica SDI, HR edile, subappalti, DURC, normativa e digitalizzazione. Ogni guida è pensata per essere applicata subito nella tua impresa.",
    // Fix GSC 2026-06: l'archivio DEVE linkare tutti i post — prima ne linkava
    // 3 su 61 e Google trattava il resto come pagine orfane non indicizzabili.
    links: [
      { href: "/blog/categoria/gestione-cantieri", label: "Gestione Cantieri" },
      { href: "/blog/categoria/finanza-edilizia", label: "Finanza Edilizia" },
      { href: "/blog/categoria/hr-personale", label: "HR & Personale" },
      { href: "/blog/categoria/marketing-edilizia", label: "Marketing Edilizia" },
      { href: "/blog/categoria/commerciale-edilizia", label: "Commerciale Edilizia" },
      { href: "/blog/categoria/digitalizzazione-edilizia", label: "Digitalizzazione Edilizia" },
      { href: "/blog/categoria/normativa-edilizia", label: "Normativa Edilizia" },
      ...BLOG_ALL_POST_LINKS,
    ],
  },

  "/glossario-edilizia": {
    title: "Glossario Edilizia: 40+ Termini Spiegati | Edilizia in Cloud",
    description:
      "Dizionario completo dei termini edili: computo metrico, SAL, DL, subappalto, reverse charge e molto altro. Con definizioni chiare per imprenditori edili.",
    h1: "Glossario dell'edilizia italiana",
    intro:
      "Oltre 40 termini del settore edile spiegati in modo chiaro: dalla contabilità di cantiere alla normativa fiscale, dall'HR alla sicurezza sul lavoro.",
    links: [
      { href: "/blog", label: "Blog Edilizia" },
      { href: "/funzionalita", label: "Funzionalità" },
    ],
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "DefinedTermSet",
      name: "Glossario Edilizia",
      description: "Dizionario dei principali termini del settore edile italiano",
      url: "https://www.ediliziaincloud.com/glossario-edilizia/",
      inLanguage: "it",
    },
  },

  // Stessi contenuti di src/pages/Integrazioni.tsx: solo collegamenti che
  // funzionano oggi (verificati nel codice e nel database il 19/09/2026).
  // Prima qui c'erano PSD2 con nomi di banche, Stripe, SEPA, invio MUT alla
  // Cassa Edile, UniEmens, sync HR Zucchetti, PEC, FEQ, HubSpot e un'API
  // OpenAPI con sandbox: niente di tutto questo esiste.
  "/integrazioni": {
    title: "Integrazioni Software Edilizia | Edilizia in Cloud",
    description:
      "Edilizia in Cloud si collega a Fatture in Cloud, Aruba e Fattura24, invia le fatture allo SDI e lavora con WhatsApp, Gmail e Google Calendar.",
    h1: "Integrazioni del gestionale per l'edilizia",
    intro:
      "Edilizia in Cloud si collega ai programmi che un'impresa edile usa già: invio delle fatture elettroniche allo SDI, import delle fatture da Fatture in Cloud e dagli altri programmi di fatturazione, prezzari regionali, computi da Primus, moduli di Facebook e Instagram, WhatsApp Business, posta e calendari. Qui sotto c'è cosa funziona oggi.",
    extra: `
    <h2>Collegamenti attivi</h2>
    <h3>Fatturazione elettronica</h3>
    <ul>
      <li><strong>SDI Agenzia delle Entrate</strong> — invio delle fatture elettroniche verso aziende e privati tramite un intermediario accreditato, con lo stato di ogni invio nel cassetto SDI</li>
      <li><strong>Fatture in Cloud</strong> — le fatture emesse su Fatture in Cloud e quelle dei fornitori arrivano in Edilizia in Cloud due volte al giorno, abbinate a clienti e commesse. Il collegamento va in una direzione: le fatture fatte in Edilizia in Cloud non finiscono su Fatture in Cloud</li>
      <li><strong>Aruba, Fattura24, Invoicetronic</strong> — import delle fatture emesse</li>
      <li><strong>File XML FatturaPA</strong> — caricamento di file XML o ZIP di fatture emesse e ricevute da qualsiasi programma</li>
    </ul>
    <h3>Commercialista</h3>
    <ul>
      <li><strong>Area commercialista</strong> — accesso dedicato per seguire tutte le aziende clienti; prima nota, registro IVA e documenti esportabili in CSV</li>
    </ul>
    <h3>Prezzari e computi</h3>
    <ul>
      <li><strong>Prezzari regionali</strong> — voci dei prezzari ufficiali di 19 regioni e province autonome, da inserire nei computi metrici</li>
      <li><strong>ACCA Primus</strong> — import dei computi metrici in formato XPWE</li>
    </ul>
    <h3>Clienti, posta e calendari</h3>
    <ul>
      <li><strong>Moduli Facebook e Instagram</strong> — i contatti delle inserzioni entrano nel CRM in tempo reale</li>
      <li><strong>WhatsApp Business</strong> — numero dell'azienda collegato con l'API ufficiale di Meta: messaggi, modelli approvati, invii dalle automazioni</li>
      <li><strong>Gmail e posta IMAP</strong> — la posta dell'azienda nel gestionale, con le email di ogni cliente nella sua scheda</li>
      <li><strong>Google Calendar e calendario Apple</strong> — appuntamenti sul calendario e orari occupati rispettati</li>
    </ul>
    <h3>Automazioni</h3>
    <ul>
      <li><strong>Zapier, Make, n8n</strong> — un'automazione chiama un indirizzo web quando nasce una fattura, arriva un pagamento o un preventivo viene accettato</li>
      <li><strong>Assistenti AI (MCP)</strong> — chiavi API dell'azienda, revocabili, per collegare assistenti AI ai dati del gestionale</li>
    </ul>
    <h2>API</h2>
    <p>Un'API pubblica per leggere e scrivere i dati dall'esterno non c'è ancora. Per collegare un programma che non è in elenco si usano le automazioni con la chiamata a un indirizzo web, oppure si chiede al nostro team se il collegamento si può fare.</p>
    <h2>In arrivo</h2>
    <p>PagoPA, export per Wolters Kluwer CGN, Mailchimp, Dropbox Business, disegni DXF/DWG e modelli BIM IFC.</p>
    `,
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/funzionalita/fatturazione-elettronica", label: "Fatturazione SDI" },
      { href: "/demo", label: "Richiedi Demo" },
      { href: "/prezzi", label: "Piani e Prezzi" },
    ],
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: [
        { "@type": "Question", name: "Edilizia in Cloud si integra con Fatture in Cloud?", acceptedAnswer: { "@type": "Answer", text: "Sì, in una direzione. Colleghi il tuo account Fatture in Cloud e le fatture che emetti lì, insieme a quelle dei fornitori, arrivano in Edilizia in Cloud due volte al giorno, abbinate a clienti e commesse. Le fatture fatte in Edilizia in Cloud non finiscono su Fatture in Cloud." } },
        { "@type": "Question", name: "Edilizia in Cloud invia le fatture allo SDI?", acceptedAnswer: { "@type": "Answer", text: "Sì, le fatture elettroniche verso aziende e privati partono dal gestionale verso lo SDI tramite un intermediario accreditato, e lo stato di ogni invio si vede nel cassetto SDI." } },
        { "@type": "Question", name: "Posso collegare Edilizia in Cloud al mio commercialista?", acceptedAnswer: { "@type": "Answer", text: "Sì. Il commercialista può avere un accesso suo e seguire da lì tutte le aziende clienti. Prima nota, registro IVA e documenti si esportano in CSV." } },
        { "@type": "Question", name: "Esiste un'API per integrazioni custom?", acceptedAnswer: { "@type": "Answer", text: "Non ancora un'API pubblica per leggere e scrivere i dati. Oggi un altro programma si collega con le automazioni, che chiamano un indirizzo web ricevibile da Zapier, Make o n8n, e con le chiavi API per gli assistenti AI tramite MCP." } },
      ],
    },
  },

  // Pagina di cancellazione dati: Meta la apre col suo crawler
  // (facebookexternalhit, un bot) prima di pubblicare l'app. Senza questa voce
  // riceveva 404 e bloccava il passaggio in modalità Live (14/09/2026).
  "/data-deletion": {
    title: "Cancellazione dei dati — Edilizia in Cloud",
    description:
      "Istruzioni per richiedere la cancellazione dei dati personali raccolti da Edilizia in Cloud tramite Facebook Login, Instagram e WhatsApp: diritto all'oblio GDPR art. 17.",
    h1: "Cancellazione dei dati personali",
    intro:
      "Come chiedere la cancellazione dei dati personali raccolti da Edilizia in Cloud (Andriciuc Florin Ovidiu) tramite Facebook Login, account Instagram e WhatsApp Business, ai sensi dell'art. 17 del Regolamento UE 2016/679 (GDPR).",
    extra: `
    <h2>1. Quali dati raccogliamo tramite Meta</h2>
    <p>Edilizia in Cloud raccoglie dati tramite Facebook Login, gli account Instagram professionali collegati e WhatsApp Business solo per il servizio SaaS fornito alle aziende clienti, che restano titolari autonomi dei dati dei propri utenti finali: nome, email e ID dell'account Facebook usato per collegarsi; ID e nome delle Pagine Facebook e degli account Instagram collegati, con le relative statistiche; messaggi ricevuti e inviati tramite le Pagine, Instagram e il numero WhatsApp Business collegati; token di accesso, conservati cifrati.</p>
    <h2>2. Come richiedere la cancellazione</h2>
    <h3>A) Richiesta via email</h3>
    <p>Scrivi a <a href="mailto:privacy@ediliziaincloud.com">privacy@ediliziaincloud.com</a> indicando l'email dell'account e, se vuoi, il motivo. Rispondiamo entro 72 ore e completiamo la cancellazione entro 30 giorni, come previsto dal GDPR.</p>
    <h3>B) Revoca da Facebook</h3>
    <p>Su Facebook apri Impostazioni → App e siti web, trova "Edilizia in Cloud" e premi Rimuovi. Meta invia la richiesta al nostro endpoint di cancellazione: i dati raccolti tramite Meta vengono rimossi entro 30 giorni e su Facebook vedi il codice di conferma.</p>
    <h3>C) Cancellazione dell'account Edilizia in Cloud</h3>
    <p>Se hai un account nella piattaforma puoi chiedere la cancellazione completa da Impostazioni → Mio profilo → Elimina account, oppure scrivendo a privacy@ediliziaincloud.com.</p>
    <h2>3. Tempi</h2>
    <p>Conferma di ricezione entro 72 ore; verifica dell'identità tramite l'email registrata o un documento; cancellazione effettiva entro 30 giorni.</p>
    <h2>4. Dati conservati per obblighi di legge</h2>
    <p>Restano solo i dati che la legge impone di conservare: documenti fiscali e contabili per 10 anni (DPR 633/72 art. 22, Codice Civile art. 2220), log di sicurezza e accessi per 12 mesi, comunicazioni con la Pubblica Amministrazione per 5 anni. Tutto il resto viene cancellato definitivamente.</p>
    <h2>5. Contatti</h2>
    <p>Titolare del trattamento: Andriciuc Florin Ovidiu, Via 1&deg; Maggio 7F, 20097 San Donato Milanese (MI). Email: <a href="mailto:privacy@ediliziaincloud.com">privacy@ediliziaincloud.com</a>. Per i reclami puoi rivolgerti al Garante per la Protezione dei Dati Personali.</p>
    <h2>6. Endpoint tecnico per Meta</h2>
    <p>Endpoint di callback per la cancellazione dei dati, conforme alle Data Deletion Callback Specifications di Meta: https://rsbrguhkodgnqfomrevo.supabase.co/functions/v1/meta-data-deletion-callback</p>
    `,
    links: [
      { href: "/privacy-policy", label: "Privacy Policy" },
      { href: "/termini-e-condizioni", label: "Termini e Condizioni" },
      { href: "/cookie-policy", label: "Cookie Policy" },
    ],
  },

  "/privacy-policy": {
    title: "Privacy Policy — Edilizia in Cloud",
    description:
      "Privacy Policy di Edilizia in Cloud: trattamento dei dati personali, basi giuridiche, diritti degli interessati e contatti privacy.",
    h1: "Privacy Policy",
    intro:
      "Informativa privacy di Edilizia in Cloud per utenti, clienti, visitatori e interessati. Il documento descrive finalità, basi giuridiche, conservazione dei dati, diritti esercitabili e contatti del titolare.",
    links: [
      { href: "/termini-e-condizioni", label: "Termini e Condizioni" },
      { href: "/cookie-policy", label: "Cookie Policy" },
      { href: "/dpa", label: "DPA" },
    ],
  },

  "/termini-e-condizioni": {
    title: "Termini e Condizioni — Edilizia in Cloud",
    description:
      "Termini e Condizioni di Edilizia in Cloud: regole di utilizzo della piattaforma, abbonamenti, responsabilità e condizioni contrattuali.",
    h1: "Termini e Condizioni",
    intro:
      "Condizioni contrattuali e termini di servizio applicabili all'utilizzo di Edilizia in Cloud, con regole su account, piani, pagamenti, responsabilità, sospensione e recesso.",
    links: [
      { href: "/privacy-policy", label: "Privacy Policy" },
      { href: "/condizioni-utilizzo", label: "Condizioni di Utilizzo" },
      { href: "/avviso-legale", label: "Avviso Legale" },
    ],
  },

  "/avviso-legale": {
    title: "Avviso Legale — Edilizia in Cloud",
    description:
      "Avviso legale di Edilizia in Cloud: dati del titolare Andriciuc Florin Ovidiu, P.IVA, sede dell'attività, responsabilità sui contenuti pubblicati, proprietà intellettuale del software.",
    h1: "Avviso Legale di Edilizia in Cloud",
    intro:
      "Documento che identifica il titolare del sito www.ediliziaincloud.com e del servizio Edilizia in Cloud: Andriciuc Florin Ovidiu, con sede dell'attività a San Donato Milanese. Definisce limiti di responsabilità sui contenuti pubblicati, proprietà intellettuale del software e dei marchi, modalità di comunicazione ufficiale e foro competente.",
    extra: `
    <h2>Dati identificativi del titolare</h2>
    <p>Il sito www.ediliziaincloud.com e il servizio software Edilizia in Cloud sono erogati da Andriciuc Florin Ovidiu, titolare dell'omonima impresa individuale, con sede dell'attività in Via 1&deg; Maggio 7F, 20097 San Donato Milanese (MI). P.IVA 02010390439 &mdash; C.F. NDRFRN97D10Z129M &mdash; email info@ediliziaincloud.com.</p>
    <h2>Contenuti pubblicati e responsabilità</h2>
    <p>I contenuti del sito (articoli del blog, guide, schede funzionalità, comparazioni) hanno finalità informativa generale. Le informazioni normative, fiscali e tecniche presentate non sostituiscono la consulenza di professionisti qualificati (commercialisti, consulenti del lavoro, ingegneri, avvocati). Andriciuc Florin Ovidiu non è responsabile di decisioni assunte dagli utenti esclusivamente sulla base di tali contenuti.</p>
    <h2>Proprietà intellettuale</h2>
    <p>Il software Edilizia in Cloud, il codice sorgente, l'interfaccia utente, i marchi "Edilizia in Cloud" e i loghi correlati sono di proprietà esclusiva di Andriciuc Florin Ovidiu e protetti dalle leggi italiane ed europee sul diritto d'autore. Riproduzione, distribuzione, decompilazione o reverse engineering sono vietati senza autorizzazione scritta.</p>
    <h2>Foro competente e legge applicabile</h2>
    <p>Per ogni controversia relativa al sito o ai contenuti pubblicati è competente il Foro di Milano, salvo diversa norma inderogabile. La legge applicabile è quella italiana, in conformità alle norme europee in materia di consumatori e prestazione di servizi digitali.</p>
    `,
    links: [
      { href: "/privacy-policy", label: "Privacy Policy" },
      { href: "/termini-e-condizioni", label: "Termini e Condizioni" },
      { href: "/cookie-policy", label: "Cookie Policy" },
    ],
  },

  "/condizioni-utilizzo": {
    title: "Condizioni di Utilizzo del Sito — Edilizia in Cloud",
    description:
      "Condizioni di utilizzo del sito Edilizia in Cloud: accesso, contenuti, link, responsabilità e corretto uso delle informazioni pubblicate.",
    h1: "Condizioni di Utilizzo del Sito",
    intro:
      "Regole di utilizzo del sito pubblico Edilizia in Cloud, inclusi accesso, contenuti informativi, link esterni, disponibilità del servizio e responsabilità dell'utente.",
    links: [
      { href: "/privacy-policy", label: "Privacy Policy" },
      { href: "/termini-e-condizioni", label: "Termini e Condizioni" },
      { href: "/avviso-legale", label: "Avviso Legale" },
    ],
  },

  "/cookie-policy": {
    title: "Cookie Policy — Edilizia in Cloud",
    description:
      "Cookie Policy di Edilizia in Cloud: categorie di cookie, finalità, durata, preferenze e gestione del consenso.",
    h1: "Cookie Policy",
    intro:
      "Informativa cookie del sito Edilizia in Cloud: cookie tecnici, preferenze, analytics, marketing, durata dei cookie e modalità per gestire o revocare il consenso.",
    links: [
      { href: "/privacy-policy", label: "Privacy Policy" },
      { href: "/termini-e-condizioni", label: "Termini e Condizioni" },
      { href: "/dpa", label: "DPA" },
    ],
  },

  "/dpa": {
    title: "Data Processing Agreement (DPA) — Edilizia in Cloud",
    description:
      "Accordo sul trattamento dei dati GDPR Art. 28 tra Edilizia in Cloud (responsabile) e il cliente impresa edile (titolare): ruoli, misure di sicurezza, sub-responsabili.",
    h1: "Data Processing Agreement (DPA) GDPR Art. 28",
    intro:
      "Documento contrattuale che regola, ai sensi dell'art. 28 GDPR, il trattamento dei dati personali effettuato da Andriciuc Florin Ovidiu (in qualità di responsabile del trattamento) per conto del cliente impresa edile titolare. Disciplina ruoli, finalità, durata, misure tecniche e organizzative di sicurezza, sub-responsabili autorizzati, gestione delle violazioni e supporto al titolare nell'esercizio dei diritti degli interessati.",
    extra: `
    <h2>Ruoli ai sensi del GDPR</h2>
    <p>Quando un'impresa edile utilizza Edilizia in Cloud per gestire dati di clienti, fornitori, dipendenti o subappaltatori, l'impresa è il <strong>titolare del trattamento</strong>. Andriciuc Florin Ovidiu agisce in qualità di <strong>responsabile del trattamento</strong> ai sensi dell'art. 28 GDPR, eseguendo le operazioni di trattamento esclusivamente su istruzione documentata del titolare.</p>
    <h2>Categorie di dati trattati</h2>
    <ul>
      <li><strong>Dati identificativi</strong> di clienti e fornitori dell'impresa edile (ragione sociale, P.IVA, indirizzi, contatti)</li>
      <li><strong>Dati dei dipendenti e collaboratori</strong> dell'impresa (anagrafica, CCNL, presenze, mansionario, retribuzione lorda)</li>
      <li><strong>Dati di cantiere</strong> (foto, note, geolocalizzazione presenze)</li>
      <li><strong>Documenti fiscali</strong> (fatture elettroniche, DDT, prima nota)</li>
    </ul>
    <h2>Misure tecniche e organizzative di sicurezza</h2>
    <p>Edilizia in Cloud applica le seguenti misure: cifratura in transito (TLS 1.3) e a riposo (AES-256), autenticazione multi-fattore opzionale per gli amministratori, segregazione dei dati per tenant (row-level security PostgreSQL), backup giornalieri con retention 30 giorni, log degli accessi conservati 12 mesi, datacenter conformi a ISO 27001.</p>
    <h2>Sub-responsabili autorizzati</h2>
    <p>Andriciuc Florin Ovidiu utilizza sub-responsabili selezionati per servizi infrastrutturali: cloud provider (datacenter UE), provider di posta transazionale, provider di firma elettronica, provider di fatturazione elettronica SDI. L'elenco completo è disponibile su richiesta scritta al DPO. Il titolare ha diritto di opporsi a nuovi sub-responsabili entro 14 giorni dalla notifica.</p>
    <h2>Notifica violazioni e supporto al titolare</h2>
    <p>In caso di violazione di dati personali (data breach) Edilizia in Cloud notifica al titolare entro 24 ore dalla scoperta, fornendo le informazioni necessarie per l'eventuale notifica al Garante Privacy ex art. 33 GDPR. Edilizia in Cloud supporta inoltre il titolare nella gestione delle richieste degli interessati (accesso, rettifica, cancellazione, portabilità).</p>
    <h2>Conservazione e cancellazione dei dati</h2>
    <p>Alla cessazione del contratto, su scelta del cliente, i dati vengono restituiti in formato strutturato (export JSON/CSV) e successivamente cancellati definitivamente dai sistemi di produzione entro 30 giorni e dai backup entro 90 giorni, salvo obblighi di legge che impongano una conservazione prolungata (es. fatture elettroniche, libro unico del lavoro).</p>
    `,
    links: [
      { href: "/privacy-policy", label: "Privacy Policy" },
      { href: "/termini-e-condizioni", label: "Termini e Condizioni" },
      { href: "/cookie-policy", label: "Cookie Policy" },
    ],
  },

  "/autore/florin-andriciuc": {
    title: "Florin Andriciuc, fondatore di Edilizia in Cloud",
    description: "Chi scrive le guide di Edilizia in Cloud: Florin Andriciuc, imprenditore edile e fondatore della piattaforma. Tutti gli articoli, dal margine di commessa alla fatturazione.",
    h1: "Florin Andriciuc",
    intro: "Imprenditore edile, fondatore di Edilizia in Cloud. Scrive guide pratiche per titolari di imprese edili italiane su margini di commessa, preventivi, cantiere, fatturazione e normativa: casi reali tradotti in procedure applicabili domani mattina.",
    links: [
      { href: "/blog", label: "Tutte le guide" },
      { href: "/chi-siamo", label: "Chi siamo" },
      ...BLOG_ALL_POST_LINKS.slice(0, 12),
    ],
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "ProfilePage",
      url: "https://www.ediliziaincloud.com/autore/florin-andriciuc/",
      mainEntity: {
        "@type": "Person",
        "@id": "https://www.ediliziaincloud.com/#author-flo",
        name: "Florin Andriciuc",
        jobTitle: "Fondatore",
        url: "https://www.ediliziaincloud.com/autore/florin-andriciuc/",
        sameAs: ["https://www.linkedin.com/in/florinandriciuc/"],
      },
    },
  },

  "/chi-siamo": {
  "title": "Chi siamo: l’azienda dietro Edilizia in Cloud",
  "description": "Conosci Edilizia in Cloud: sviluppiamo software e affianchiamo le imprese edili nell’organizzazione di ufficio, cantieri e controllo dei costi.",
  "h1": "Al fianco delle imprese che costruiscono.",
  "intro": "Crediamo che un’impresa debba poter dedicare più attenzione al lavoro e meno tempo a rincorrere informazioni. Per questo sviluppiamo Edilizia in Cloud e accompagniamo le aziende nel collegare ufficio, cantieri e controllo dei costi.",
  "extra": "<h2>La nostra azienda: Edilizia in Cloud</h2><p>Un progetto di Andriciuc Florin Ovidiu, con sede a San Donato Milanese. Dall’esperienza nell’edilizia a una piattaforma che riunisce gestione commerciale, operatività del cantiere e controllo economico.</p><h2>Come lavoriamo con la tua impresa</h2><p>Ascoltiamo come lavori, prepariamo l’avvio insieme e facciamo evolvere il prodotto.</p><img src=\"/images/about/ufficio-cantiere-960.webp\" width=\"960\" height=\"640\" alt=\"Illustrazione di ufficio e cantiere collegati\" /><h2>La nostra missione</h2><p>Dare più chiarezza a chi gestisce un’impresa edile. Colleghiamo le persone e le attività attorno alla commessa e affianchiamo le imprese nel passaggio a un’organizzazione più condivisa.</p><h2>Ufficio e cantiere collegati</h2><p>Preventivi, lavorazioni, fasi e sottofasi, date, squadre, note e materiali. Venduto, costo previsto e costo reale restano distinti.</p><h2>Avvio assistito</h2><p>Configurazione e migrazione assistite. Ambito e tempi si concordano dopo la verifica dei dati da importare.</p><p>Oltre 150 aziende.</p><h2>Riferimenti e documenti</h2><p>Andriciuc Florin Ovidiu — Via 1&deg; Maggio 7F, 20097 San Donato Milanese (MI) — P.IVA 02010390439 — info@ediliziaincloud.com</p>",
  "links": [
    {
      "href": "/demo/",
      "label": "Incontraci in demo"
    },
    {
      "href": "/funzionalita/gestione-commesse/",
      "label": "Gestione delle commesse"
    },
    {
      "href": "/privacy-policy/",
      "label": "Privacy"
    },
    {
      "href": "/termini-e-condizioni/",
      "label": "Termini di servizio"
    },
    {
      "href": "/dpa/",
      "label": "DPA"
    }
  ],
  "jsonLd": {
    "@context": "https://schema.org",
    "@type": "AboutPage",
    "name": "Chi siamo: Edilizia in Cloud",
    "url": "https://www.ediliziaincloud.com/chi-siamo/",
    "about": {
      "@id": "https://www.ediliziaincloud.com/#organization"
    }
  }
},

  "/offerta-2-mesi-gratis": {
    title: "Offerta 31 giorni gratis — Gestionale Edilizia in Cloud",
    description:
      "Aziende edili, serramentisti e fotovoltaico: aumenta margini e guadagni di +50.000 € e dì addio a software sparsi ed Excel. 31 giorni gratis per 8 aziende.",
    h1: "Aumenta i tuoi margini e i tuoi guadagni di +50.000 €. Liberati dalla gestione. Delega con efficienza. Controlla i margini in tempo reale.",
    intro:
      "Per aziende edili, serramentisti, fotovoltaico, impiantisti e ristrutturazioni. Dì addio a software sparsi, fogli Excel e carte da rincorrere: Edilizia in Cloud mette cantieri, preventivi, fatture e squadra in un posto solo, con il margine di ogni commessa sotto gli occhi.",
    extra: `
    <h2>La promo: 31 giorni gratis, solo per 8 aziende</h2>
    <p>I primi 31 giorni di Edilizia in Cloud non li paghi. I posti sono otto perché l'avvio lo seguiamo noi, azienda per azienda: carichiamo cantieri, anagrafiche e listini e formiamo la squadra. Quando i posti sono presi, la promo si chiude.</p>

    <h2>Le garanzie</h2>
    <ul>
      <li><strong>Operativo in 30 giorni, o il canone non parte</strong> — cantieri aperti con il margine visibile, fatture a SDI, squadra formata.</li>
      <li><strong>I tuoi dati escono quando vuoi</strong> — in Excel e PDF, anche per novanta giorni dopo la disdetta.</li>
      <li><strong>Il margine in due minuti</strong> — al sessantesimo giorno lo leggi dal telefono, o ti restituiamo l'avvio.</li>
    </ul>

    <h2>Come si parte</h2>
    <p>Prenoti la demo di trenta minuti, carichiamo noi cantieri, anagrafiche e listini con l'Avvio Guidato, e in trenta giorni sei operativo.</p>`,
  },
  "/demo": {
  "title": "Demo Gratuita Gestionale Edilizia",
  "description": "Scopri come collegare preventivi, fasi, squadre e costi in una demo personalizzata di circa 30 minuti. Senza impegno, con avvio assistito.",
  "h1": "Dal preventivo al cantiere. Guarda come funziona.",
  "intro": "Una demo di circa 30 minuti per seguire lavori, persone e costi nella stessa piattaforma. Partiamo dalle esigenze della tua impresa.",
  "extra": "<h2>La demo, passo dopo passo</h2><h3>Lascia i tuoi riferimenti</h3><p>Indica come contattarti e, se vuoi, quale attività vorresti semplificare.</p><h3>Scegli quando incontrarci</h3><p>Dopo l’invio trovi il calendario con i giorni e gli orari disponibili.</p><h3>Guarda il tuo flusso di lavoro</h3><p>In circa 30 minuti vediamo il prodotto, rispondiamo alle domande e valutiamo i prossimi passi.</p><h2>Cosa vediamo insieme</h2><h3>Partiamo da come lavori</h3><p>Cantieri aperti, strumenti che usi e attività che oggi richiedono più tempo.</p><h3>Lavorazioni, fasi e squadre</h3><p>Descrizioni, quantità e materiali distinti dalle lavorazioni; date e persone assegnate alle fasi.</p><h3>Ore, materiali e costi</h3><p>Una giornata di lavoro e i suoi costi: cosa è previsto, cosa è registrato e quali informazioni mancano.</p><h3>Un avvio adatto alla tua situazione</h3><p>Dati da recuperare, persone da coinvolgere e attività con cui partire.</p><h2>Domande frequenti sulla demo</h2><h3>Quanto dura la demo?</h3><p>Circa 30 minuti, online con una persona del team. Dopo la richiesta puoi scegliere giorno e ora nel calendario, tra le disponibilità proposte.</p><h3>Devo preparare qualcosa prima?</h3><p>Basta raccontarci che lavori segui e come li gestisci oggi. Se vuoi, tieni a portata di mano un esempio di preventivo: ci aiuta a concentrarci sulle attività che ti interessano.</p><h3>La demo è gratuita?</h3><p>Sì, la presentazione è gratuita e senza obbligo di acquisto. Al termine decidi se approfondire l’utilizzo nella tua impresa.</p><h3>Che cosa vediamo insieme?</h3><p>Partiamo dalle tue esigenze e seguiamo il flusso dal preventivo alla commessa: lavorazioni e materiali, fasi e squadre, ore e distinzione tra costi previsti e reali. Dedichiamo spazio alle tue domande.</p><h3>Posso partecipare con un collega?</h3><p>Sì. Puoi coinvolgere chi segue l’ufficio, le squadre o il controllo dei costi, così valutate insieme il flusso di lavoro.</p><h3>Come funziona l’avvio?</h3><p>L’avvio è assistito. Definiamo configurazione, formazione e dati da importare in base alla situazione di partenza; ambito e tempi vengono concordati prima di procedere.</p><p>Oltre 150 aziende · Avvio assistito</p>",
  "links": [
    {
      "href": "/demo/#richiesta-demo",
      "label": "Richiedi la demo"
    },
    {
      "href": "/funzionalita/gestione-commesse/",
      "label": "Esplora le commesse"
    }
  ],
  "jsonLd": {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "mainEntity": [
      {
        "@type": "Question",
        "name": "Quanto dura la demo?",
        "acceptedAnswer": {
          "@type": "Answer",
          "text": "Circa 30 minuti, online con una persona del team. Dopo la richiesta puoi scegliere giorno e ora nel calendario, tra le disponibilità proposte."
        }
      },
      {
        "@type": "Question",
        "name": "Devo preparare qualcosa prima?",
        "acceptedAnswer": {
          "@type": "Answer",
          "text": "Basta raccontarci che lavori segui e come li gestisci oggi. Se vuoi, tieni a portata di mano un esempio di preventivo: ci aiuta a concentrarci sulle attività che ti interessano."
        }
      },
      {
        "@type": "Question",
        "name": "La demo è gratuita?",
        "acceptedAnswer": {
          "@type": "Answer",
          "text": "Sì, la presentazione è gratuita e senza obbligo di acquisto. Al termine decidi se approfondire l’utilizzo nella tua impresa."
        }
      },
      {
        "@type": "Question",
        "name": "Che cosa vediamo insieme?",
        "acceptedAnswer": {
          "@type": "Answer",
          "text": "Partiamo dalle tue esigenze e seguiamo il flusso dal preventivo alla commessa: lavorazioni e materiali, fasi e squadre, ore e distinzione tra costi previsti e reali. Dedichiamo spazio alle tue domande."
        }
      },
      {
        "@type": "Question",
        "name": "Posso partecipare con un collega?",
        "acceptedAnswer": {
          "@type": "Answer",
          "text": "Sì. Puoi coinvolgere chi segue l’ufficio, le squadre o il controllo dei costi, così valutate insieme il flusso di lavoro."
        }
      },
      {
        "@type": "Question",
        "name": "Come funziona l’avvio?",
        "acceptedAnswer": {
          "@type": "Answer",
          "text": "L’avvio è assistito. Definiamo configurazione, formazione e dati da importare in base alla situazione di partenza; ambito e tempi vengono concordati prima di procedere."
        }
      }
    ]
  }
},

  "/casi-studio": {
    title: "Casi Studio: Imprese Edili che hanno scelto Edilizia in Cloud",
    description:
      "Scopri come altre imprese edili italiane hanno digitalizzato la gestione cantieri, aumentato i margini e risparmiato tempo con Edilizia in Cloud.",
    h1: "Storie di successo di imprese edili",
    intro:
      "Leggi come titolari di imprese edili in tutta Italia hanno trasformato il loro modo di lavorare con Edilizia in Cloud: meno burocrazia, più controllo, margini più alti.",
    links: [
      { href: "/demo", label: "Richiedi Demo" },
      { href: "/prezzi", label: "Piani e Prezzi" },
    ],
  },

  // Canonical = /per/imprese-edili (route rinominata): il prerender SEO deve
  // stare sulla destinazione, non sul vecchio /per/imprese-costruzione che ora
  // fa 301 (vedi LEGACY_REDIRECTS). Prima il prerender era sull'URL sbagliato.
  "/per/imprese-edili": {
    title: "Gestionale per imprese edili: commesse, costi e margini",
    description: "Collega preventivi, commesse, squadre, ore e materiali. Guarda il gestionale per imprese edili con dati demo e richiedi una prova sul tuo lavoro.",
    h1: "Il gestionale per imprese edili. Dal preventivo ai costi del cantiere.",
    intro: "Commesse, fasi, squadre, ore, materiali e fatture nello stesso flusso. Segui un lavoro dalla proposta al controllo dei costi: chi registra i dati, chi li conferma e cosa manca prima di leggere il margine. La pagina mostra schermate reali del portale con dati dell’azienda dimostrativa. Porta in demo un preventivo, una giornata della squadra e un acquisto di materiali per verificare i passaggi utili alla tua impresa.",
    links: [
      { href: "/funzionalita/gestione-commesse/", label: "Gestione commesse" },
      { href: "/funzionalita/rapportini-cantiere/", label: "Rapportini di cantiere" },
      { href: "/blog/migliori-software-gestionali-edilizia-confronto/", label: "Confronto gestionali per imprese edili" },
      { href: "/demo/", label: "Richiedi Demo" },
    ],
  },

  "/per/impiantisti": {
    title: "Gestionale per Impiantisti | Più Margini, Più Controllo, Zero Caos",
    description:
      "Il gestionale con AI per impiantisti: margine per intervento, fattura in giornata, magazzino furgone sempre giusto e tecnici coordinati senza telefonate.",
    h1: "Aumenta i margini e controlla interventi, tecnici e magazzino",
    intro:
      "Edilizia in Cloud governa tutta l'impresa impiantistica: margine reale per intervento con ore di trasferta e collaudo sempre fatturate, fatturazione automatica post-intervento, magazzino ricambi per furgone e contratti di manutenzione ricorrente.",
    links: [
      { href: "/per/imprese-edili", label: "Per Imprese di Costruzione" },
      { href: "/per/serramentisti", label: "Per Serramentisti" },
      { href: "/demo", label: "Richiedi Demo" },
    ],
  },

  "/per/ristrutturatori": {
    title: "Software Gestionale per Ristrutturatori Edili",
    description:
      "Gestionale cloud per imprese di ristrutturazione: preventivi dettagliati, gestione SAL, pratiche bonus edilizi e fatturazione elettronica.",
    h1: "Gestionale per ristrutturatori edili",
    intro:
      "Gestisci le tue ristrutturazioni dalla A alla Z: preventivi con computo dettagliato, SAL mensili, pratiche per bonus 110% e Superbonus, fatturazione elettronica integrata.",
    links: [
      { href: "/per/imprese-edili", label: "Per Imprese di Costruzione" },
      { href: "/per/fotovoltaico", label: "Per Fotovoltaico" },
      { href: "/demo", label: "Richiedi Demo" },
    ],
  },

  "/per/fotovoltaico": {
    title: "Software Gestionale per Installatori Fotovoltaico",
    description:
      "Gestionale per installatori di impianti fotovoltaici: preventivi tecnici, pratiche GSE, fatturazione e gestione cantieri. Cresce con te.",
    h1: "Gestionale per installatori fotovoltaico",
    intro:
      "Gestisci i tuoi impianti fotovoltaici con Edilizia in Cloud: preventivi tecnici automatizzati, pratiche per incentivi GSE, SAL, fatturazione elettronica e reportistica cantiere.",
    links: [
      { href: "/per/impiantisti", label: "Per Impiantisti" },
      { href: "/per/ristrutturatori", label: "Per Ristrutturatori" },
      { href: "/demo", label: "Richiedi Demo" },
    ],
  },

  "/per/serramentisti": {
    title: "Software per Serramentisti | Più Margini, Più Controllo, Zero Caos",
    description:
      "Il gestionale per serramentisti e installatori di infissi: margine per commessa, cassa a 90 giorni, pose senza errori e preventivi in 60 secondi.",
    h1: "Aumenta i margini e controlla la tua azienda di serramenti",
    intro:
      "Edilizia in Cloud è il gestionale completo per serramentisti — non solo un preventivatore: margine reale per commessa e per linea di prodotto (PVC, alluminio, portoni), scadenzario incassi e pagamenti con cassa a 90 giorni, ordini fornitori generati dal preventivo, planning installazioni, verbale di consegna firmato e configuratore preventivi con listini fornitore che genera un preventivo in 60 secondi.",
    links: [
      { href: "/per/impiantisti", label: "Per Impiantisti" },
      { href: "/per/piccole-imprese", label: "Per Piccole Imprese" },
      { href: "/funzionalita/preventivi-edilizia", label: "Preventivi AI" },
      { href: "/funzionalita/margini-cantiere", label: "Margini di Cantiere" },
      { href: "/demo", label: "Richiedi Demo" },
    ],
  },

  "/per/piccole-imprese": {
    title: "Gestionale per Piccole Imprese Edili | Edilizia in Cloud",
    description:
      "Il gestionale adatto anche alle piccole imprese edili: semplice, immediato, accessibile. Inizia gratis, senza vincoli.",
    h1: "Gestionale per piccole imprese edili",
    intro:
      "Anche le piccole imprese edili meritano un gestionale professionale. Con Edilizia in Cloud parti subito, senza formazione lunga e senza costi nascosti. Piano Starter con avvio assistito.",
    links: [
      { href: "/prezzi", label: "Scopri i piani" },
      { href: "/per/imprese-edili", label: "Per Imprese di Costruzione" },
      { href: "/demo", label: "Richiedi Demo" },
    ],
  },

  "/per/medie-imprese": {
    title: "Software Gestionale per Medie Imprese Edili",
    description:
      "Gestionale multi-cantiere per medie imprese edili 10-50 dipendenti: margini real-time, cassa centralizzata, cruscotto CFO.",
    h1: "Software per medie imprese edili",
    intro:
      "Gestisci 5-15 cantieri attivi e 10-50 dipendenti come un'unica realtà: margini real-time, controllo subappalti, dashboard CFO con KPI consolidati. Migrazione da Primus, Excel o ERP legacy in 30 giorni.",
    links: [
      { href: "/funzionalita/margini-cantiere", label: "Margini Cantiere Real-Time" },
      { href: "/funzionalita/cruscotto-aziendale", label: "Cruscotto Aziendale" },
      { href: "/per/grandi-imprese", label: "Sei oltre i 50 dipendenti?" },
      { href: "/demo", label: "Demo Medie Imprese" },
    ],
  },

  "/per/grandi-imprese": {
    title: "Software per Grandi Imprese Edili e General Contractor",
    description:
      "Gestionale per grandi imprese edili e general contractor: multi-società, dashboard direzionale, subappalti con DURC e dati verso il gestionale contabile.",
    h1: "Software per grandi imprese edili e general contractor",
    intro:
      "50+ dipendenti, 10-50 cantieri attivi, holding multi-società: una sola fonte di verità per CFO e direzione. Si affianca al gestionale contabile con formati standard (fatture XML FatturaPA, prima nota e registro IVA in CSV) e automazioni via webhook: connettori diretti per ERP come SAP non ci sono.",
    links: [
      { href: "/integrazioni", label: "Integrazioni" },
      { href: "/funzionalita/cruscotto-aziendale", label: "Dashboard Direzionale" },
      { href: "/per/medie-imprese", label: "Per Medie Imprese" },
      { href: "/demo", label: "Demo Enterprise" },
    ],
  },

  "/per/commercialista-edilizia": {
    title: "Software per Commercialisti Edilizia e Cassa Edile",
    description:
      "Gestionale white-label per commercialisti che seguono imprese edili: cassetto SDI multi-cliente, F24 cassa edile, DURC tracking, bilancio CEE+XBRL.",
    h1: "Software gestionale per commercialisti dell'edilizia",
    intro:
      "Gestisci 30+ clienti edili da un'unica piattaforma multi-azienda: sync cassetto fiscale SDI, F24 cassa edile pre-compilato, DURC tracking automatico, bilancio CEE+XBRL. Programma white-label per studi.",
    links: [
      { href: "/funzionalita/cassetto-sdi", label: "Cassetto SDI Multi-Cliente" },
      { href: "/funzionalita/cedolini-paga", label: "Cedolini & Cassa Edile" },
      { href: "/funzionalita/contabilita-fiscale", label: "Contabilità Fiscale CEE" },
      { href: "/diventa-partner", label: "Programma Partner" },
    ],
  },

  "/diventa-partner": {
    title: "Diventa Partner | Edilizia in Cloud",
    description:
      "Diventa partner di Edilizia in Cloud: programma rivenditori, consulenti e studi tecnici. Guadagna ricorrente portando clienti.",
    h1: "Diventa Partner di Edilizia in Cloud",
    intro:
      "Sei un consulente, uno studio tecnico o un rivenditore software? Entra nel programma partner di Edilizia in Cloud: commissioni ricorrenti, formazione gratuita e supporto dedicato.",
    links: [
      { href: "/prezzi", label: "Prezzi" },
      { href: "/demo", label: "Richiedi Demo" },
      { href: "/chi-siamo", label: "Chi Siamo" },
    ],
  },

  "/novita": {
    title: "Novità del Prodotto | Edilizia in Cloud",
    description:
      "Le novità di Edilizia in Cloud mese per mese: AI, commesse, dashboard, mobile e preventivi. Aggiornamenti settimanali sempre inclusi nel canone, per tutti i piani.",
    h1: "Le novità di Edilizia in Cloud",
    intro:
      "Edilizia in Cloud rilascia miglioramenti ogni settimana, inclusi nel canone per tutti i piani e senza moduli a pagamento. Negli ultimi mesi sono arrivati: creazione di automazioni descrivendole in linguaggio naturale, incassi SAL semplificati con alert sulla prossima azione, dashboard con drill-down e cashflow reale, knowledge graph 3D della memoria AI, Render AI v6 con slider prima/dopo e firma digitale dei preventivi con QR e WhatsApp.",
    extra: `
    <h2>Ultimi rilasci principali</h2>
    <ul>
      <li><strong>Giugno 2026</strong> — Automazioni create dall'AI a partire da una descrizione testuale; incassi SAL con "Registra incasso" e avanzamento visibile; grafici della dashboard con drill-down per mese; navigazione mobile ridisegnata con accesso diretto a Silvio AI.</li>
      <li><strong>Maggio 2026</strong> — Cervello AI con knowledge graph 3D esplorabile; sei nuovi sistemi AI operativi: chatbot pubblico, pricing dinamico, gestione visite, video di sicurezza, ottimizzazione percorsi e gestione reclami.</li>
      <li><strong>Aprile 2026</strong> — Dashboard "War Room" con semafori di salute aziendale e cashflow reale; HR con contributi CCNL Edilizia, alert DURC e stato cedolini; Render AI v6 con slider prima/dopo; app da cantiere più veloce con installazione PWA.</li>
      <li><strong>Marzo 2026</strong> — Firma digitale dei preventivi con QR code e condivisione WhatsApp; conversione del preventivo accettato in cantiere con un click; storico versioni e reminder automatici di scadenza.</li>
    </ul>
    <p>Tutti gli aggiornamenti di Edilizia in Cloud sono inclusi nel canone di ogni piano — Gestionale, Professionista e Impresa AI — senza costi aggiuntivi né interventi di installazione: essendo una piattaforma cloud, le novità arrivano automaticamente a tutte le imprese.</p>
    `,
    links: [
      { href: "/funzionalita", label: "Tutte le Funzionalità" },
      { href: "/prezzi", label: "Prezzi" },
      { href: "/demo", label: "Richiedi Demo" },
    ],
  },

  "/pianifica-migrazione": {
    title: "Migrazione Gestionale Edilizia Assistita | Edilizia in Cloud",
    description:
      "Migra da Primus, EdilNet, TeamSystem, STR Vision, Buildertrend o Excel a Edilizia in Cloud: import assistito di cantieri, fatture, anagrafiche e archivio storico.",
    h1: "Migrazione gestionale edilizia assistita con tempi concordati",
    intro:
      "Passa dal vecchio gestionale a Edilizia in Cloud senza fermare l'attività. Il team di Edilizia in Cloud importa cantieri, fatture elettroniche, anagrafiche clienti e fornitori, preventivi, DDT, prima nota, foto e documenti in ambiente di test, poi va live solo dopo la tua validazione finale.",
    extra: `
    <h2>Come funziona la migrazione del gestionale edilizia</h2>
    <p>La migrazione assistita di Edilizia in Cloud è strutturata in 4 fasi precise per garantire continuità operativa: audit dei dati esistenti, mappatura dei campi, import in ambiente di test (sandbox), validazione finale e go-live. Ambito e tempi si concordano dopo la verifica dei dati da importare.</p>
    <h2>Da quali gestionali edilizia possiamo migrare i tuoi dati</h2>
    <ul>
      <li><strong>Primus / Primus DCF / Primus Revolution</strong> (ACCA Software) — preventivi, capitolati, voci di prezzario</li>
      <li><strong>TeamSystem Construction / TeamSystem Cantieri</strong> — cantieri, fatturazione SDI, contabilità</li>
      <li><strong>STR Vision CPM</strong> — gestione commesse, computi, contabilità di cantiere</li>
      <li><strong>EdilNet</strong> — anagrafiche, preventivi, fatture</li>
      <li><strong>Buildertrend</strong> — progetti, comunicazioni cliente, time tracking</li>
      <li><strong>Excel, Google Sheets, fogli di calcolo</strong> — anagrafiche e cantieri, anche se non strutturati</li>
      <li><strong>Fatture in Cloud, Aruba Fatturazione, Danea</strong> — fatture elettroniche storiche e anagrafiche</li>
    </ul>
    <h2>Cosa importiamo dal tuo vecchio gestionale</h2>
    <p>Vengono trasferiti: anagrafiche clienti e fornitori (con P.IVA, codice destinatario SDI, riferimenti), preventivi e capitolati con voci dettagliate, cantieri aperti con stato avanzamento, fatture elettroniche emesse e ricevute (archivio fiscale a norma), DDT e bolle di consegna, ordini fornitori, registro presenze operai, prima nota di cassa, foto e documenti di cantiere, archivio storico DURC e POS. Nessuno dato dell'impresa viene perso nel passaggio.</p>
    <h2>Tempi e costi della migrazione</h2>
    <p>Ambito, condizioni e tempi della migrazione si concordano dopo la verifica dei dati.</p>
    <h2>Continuità del lavoro durante la migrazione</h2>
    <p>Durante la migrazione l'impresa continua a operare normalmente sul vecchio gestionale. Il go-live avviene in un fine settimana scelto da te, con team di Edilizia in Cloud in supporto live per le prime 8 ore lavorative del lunedì successivo. Se qualcosa non funziona, si torna indietro al vecchio sistema in meno di 1 ora.</p>
    `,
    links: [
      { href: "/demo", label: "Pianifica Audit Gratuito" },
      { href: "/confronto/vs-primus", label: "Migrare da Primus" },
      { href: "/confronto/vs-teamsystem", label: "Migrare da TeamSystem" },
      { href: "/confronto/vs-excel", label: "Migrare da Excel" },
      { href: "/funzionalita/gestione-cantieri", label: "Gestione Cantieri" },
      { href: "/funzionalita/fatturazione-elettronica", label: "Fatturazione SDI" },
    ],
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "Service",
      name: "Migrazione dati gestionale edilizia",
      serviceType: "Data migration and onboarding for construction management software",
      provider: {
        "@type": "Organization",
        name: "Edilizia in Cloud",
        url: "https://www.ediliziaincloud.com/",
      },
      areaServed: "IT",
      availableChannel: {
        "@type": "ServiceChannel",
        serviceUrl: "https://www.ediliziaincloud.com/pianifica-migrazione/",
      },
      description:
        "Servizio di migrazione assistita per imprese edili da Primus, EdilNet, TeamSystem, STR Vision, Buildertrend, Excel e archivi CSV verso Edilizia in Cloud.",
    },
  },

  // /privacy-policy, /termini-e-condizioni, /avviso-legale, /condizioni-utilizzo, /cookie-policy, /dpa
  // Pagine legali indicizzabili (trasparenza GDPR) — gestite dalla SPA con LegalLayout

  "/formazione": {
    title: "Formazione e Tutorial | Edilizia in Cloud",
    description:
      "Video tutorial, webinar e guide pratiche per imparare a usare Edilizia in Cloud al massimo. Accademia gratuita per tutti i clienti.",
    h1: "Accademia Edilizia in Cloud",
    intro:
      "Video tutorial, webinar mensili e guide PDF per padroneggiare Edilizia in Cloud. L'accademia è gratuita per tutti i clienti attivi.",
    links: [
      { href: "/demo", label: "Richiedi Demo" },
      { href: "/funzionalita", label: "Funzionalità" },
    ],
  },
};

// ── Hub /funzionalita: directory COMPLETA di funzionalità e mestieri ───────
// GSC (05/08/26): la sitemap dichiara 58 pagine funzionalità e 15 /per/*, ma
// l'hub sintetico servito ai bot ne linkava SEI. Le altre erano orfane
// nell'architettura — Google le scopriva solo dalla sitemap, le scansionava e
// le lasciava fuori indice ("Scansionata, ma attualmente non indicizzata":
// ordini-acquisto, ritenute-garanzia, render-tetti, finanziamenti-cantieri,
// medie/grandi-imprese...). Una pagina che nessuna pagina linka, per Google,
// non conta. L'elenco sotto è la fonte: l'hub linka TUTTO, con anchor
// parlanti. Aggiungi qui la riga quando nasce una funzionalità nuova.
const FUNZIONALITA_DIRECTORY = [
  ["agenti-ai", "Agenti AI per l'impresa edile"],
  ["app-cantiere-mobile", "App cantiere mobile"],
  ["automazioni", "Automazioni di lavoro"],
  ["calendario-lavori", "Calendario lavori e cronoprogramma"],
  ["cassa-cantiere", "Cassa di cantiere"],
  ["cassetto-sdi", "Cassetto SDI"],
  ["cedolini-paga", "Cedolini paga"],
  ["chat-interna", "Chat interna di squadra"],
  ["computo-metrico", "Computo metrico"],
  ["conserva-digitale", "Conservazione digitale a norma"],
  ["contabilita-fiscale", "Contabilità fiscale"],
  ["contabilita-lavori", "Contabilità lavori"],
  ["crm-edilizia", "CRM per l'edilizia"],
  ["cruscotto-aziendale", "Cruscotto aziendale"],
  ["ddt-digitali", "DDT digitali"],
  ["direzione-lavori", "Direzione lavori"],
  ["email-marketing", "Email marketing"],
  ["fatturazione-elettronica", "Fatturazione elettronica SDI"],
  ["ferie-permessi", "Ferie e permessi"],
  ["finanziamenti-cantieri", "Finanziamenti per cantieri"],
  ["firma-elettronica", "Firma elettronica"],
  ["foto-cantiere", "Foto di cantiere geolocalizzate"],
  ["fotovoltaico", "Impianti fotovoltaici"],
  ["gestione-cantieri", "Gestione cantieri"],
  ["gestione-commesse", "Gestione commesse"],
  ["gestione-subappalti", "Gestione subappalti e DURC"],
  ["giornale-lavori", "Giornale dei lavori"],
  ["hr-personale", "HR e personale"],
  ["lead-form-facebook", "Lead form Facebook"],
  ["magazzino-cantiere", "Magazzino di cantiere"],
  ["manutenzione-impianti", "Manutenzione impianti"],
  ["margini-cantiere", "Controllo margini di cantiere"],
  ["mezzi-attrezzature", "Mezzi e attrezzature"],
  ["ordini-acquisto", "Ordini d'acquisto fornitori"],
  ["pipeline-vendite", "Pipeline vendite"],
  ["portale-clienti", "Portale clienti"],
  ["preventivi-edilizia", "Preventivi per l'edilizia"],
  ["prima-nota", "Prima nota"],
  ["quote-builder-ai", "Preventivi con AI (Quote Builder)"],
  ["rapportini-cantiere", "Rapportini di cantiere"],
  ["registro-iva", "Registro IVA"],
  ["render-bagni", "Render AI bagni"],
  ["render-infissi", "Render AI infissi"],
  ["render-pavimenti", "Render AI pavimenti"],
  ["render-piscine", "Render AI piscine"],
  ["render-ristrutturazioni", "Render AI ristrutturazioni"],
  ["render-stanza", "Render AI stanze"],
  ["render-tetti", "Render AI tetti"],
  ["report-fatturazione", "Report di fatturazione"],
  ["ritenute-garanzia", "Ritenute di garanzia"],
  ["scadenzario", "Scadenzario"],
  ["sicurezza-cantiere", "Sicurezza cantiere"],
  ["sms-marketing", "SMS marketing"],
  ["tesoreria", "Tesoreria"],
  ["ticket-assistenza", "Ticket di assistenza"],
  ["timbrature-gps", "Timbrature GPS"],
  ["whatsapp-marketing", "WhatsApp marketing"],
];

const PER_DIRECTORY = [
  ["imprese-edili", "Imprese edili"],
  ["ristrutturatori", "Imprese di ristrutturazione"],
  ["impiantisti", "Impiantisti"],
  ["installatori", "Installatori"],
  ["fotovoltaico", "Installatori fotovoltaico"],
  ["serramentisti", "Serramentisti"],
  ["muratori", "Muratori"],
  ["cartongessisti", "Cartongessisti"],
  ["carpenteria-metallica", "Carpenteria metallica"],
  ["movimento-terra", "Movimento terra"],
  ["geometri", "Geometri"],
  ["commercialista-edilizia", "Commercialisti dell'edilizia"],
  ["piccole-imprese", "Piccole imprese"],
  ["medie-imprese", "Medie imprese"],
  ["grandi-imprese", "Grandi imprese"],
];

ROUTES["/funzionalita"].extra += `
    <h2>Tutte le funzionalità del gestionale, una per una</h2>
    <p>Ogni funzionalità ha la sua pagina di approfondimento, con casi d'uso reali e domande frequenti:</p>
    <ul>
${FUNZIONALITA_DIRECTORY.map(([slug, label]) => `      <li><a href="/funzionalita/${slug}/">${label}</a></li>`).join("\n")}
    </ul>
    <h2>Il gestionale per ogni mestiere dell'edilizia</h2>
    <p>Percorsi dedicati al lavoro reale di ogni tipo di impresa:</p>
    <ul>
${PER_DIRECTORY.map(([slug, label]) => `      <li><a href="/per/${slug}/">${label}</a></li>`).join("\n")}
    </ul>`;

// City-specific routes (dynamic)
const CITY_CONFIGS = {
  milano: {
    city: "Milano",
    region: "Lombardia",
    description: "Software gestionale per imprese edili a Milano. Gestisci cantieri nella ZTL, preventivi e fatturazione elettronica.",
  },
  roma: {
    city: "Roma",
    region: "Lazio",
    description: "Software gestionale per imprese edili a Roma. Lavori con vincoli storici e soprintendenza? Edilizia in Cloud ti semplifica la vita.",
  },
  torino: {
    city: "Torino",
    region: "Piemonte",
    description: "Software gestionale per imprese edili a Torino. Gestisci la stagionalità dei cantieri e il personale con Edilizia in Cloud.",
  },
  napoli: {
    city: "Napoli",
    region: "Campania",
    description: "Software gestionale per imprese edili a Napoli. Preventivi, cantieri e fatturazione in un'unica piattaforma cloud.",
  },
  bologna: {
    city: "Bologna",
    region: "Emilia-Romagna",
    description: "Software gestionale per imprese edili a Bologna. Digitalizza la gestione cantieri e la fatturazione con Edilizia in Cloud.",
  },
  firenze: {
    city: "Firenze",
    region: "Toscana",
    description: "Software gestionale per imprese edili a Firenze. Lavori in centri storici? Gestisci documenti e SAL con Edilizia in Cloud.",
  },
  genova: {
    city: "Genova",
    region: "Liguria",
    description: "Software gestionale per imprese edili a Genova. Gestisci cantieri e preventivi con Edilizia in Cloud.",
  },
  palermo: {
    city: "Palermo",
    region: "Sicilia",
    description: "Software gestionale per imprese edili a Palermo. Preventivi, fatturazione e gestione squadre con Edilizia in Cloud.",
  },
  bari: {
    city: "Bari",
    region: "Puglia",
    description: "Software gestionale per imprese edili a Bari. Gestisci cantieri, appalti pubblici e fatturazione elettronica con Edilizia in Cloud.",
  },
  verona: {
    city: "Verona",
    region: "Veneto",
    description: "Software gestionale per imprese edili a Verona. Controllo margini, preventivi e gestione squadre per il mercato veneto.",
  },
  brescia: {
    city: "Brescia",
    region: "Lombardia",
    description: "Software gestionale per imprese edili a Brescia. Digitalizza cantieri, preventivi e fatturazione con Edilizia in Cloud.",
  },
  catania: {
    city: "Catania",
    region: "Sicilia",
    description: "Software gestionale per imprese edili a Catania. Gestisci cantieri nel polo tech siciliano, appalti PNRR e restauro con Edilizia in Cloud.",
  },
  venezia: {
    city: "Venezia",
    region: "Veneto",
    description: "Software gestionale per imprese edili a Venezia. Controlla costi lagunari, SAL e documentazione vincoli soprintendenza con Edilizia in Cloud.",
  },
  padova: {
    city: "Padova",
    region: "Veneto",
    description: "Software gestionale per imprese edili a Padova. Preventivi professionali, gestione cantieri e fatturazione per il mercato veneto.",
  },
  bergamo: {
    city: "Bergamo",
    region: "Lombardia",
    description: "Software gestionale per imprese edili a Bergamo. Controllo cantieri, margini e fatturazione per il polo produttivo bergamasco.",
  },
  modena: {
    city: "Modena",
    region: "Emilia-Romagna",
    description: "Software gestionale per imprese edili a Modena. Preventivi veloci, gestione cantieri e fatturazione per il distretto automotive emiliano.",
  },
  "reggio-emilia": {
    city: "Reggio Emilia",
    region: "Emilia-Romagna",
    description: "Software gestionale per imprese edili a Reggio Emilia. Cantieri, preventivi e fatturazione nel cuore della cooperazione emiliana.",
  },
  parma: {
    city: "Parma",
    region: "Emilia-Romagna",
    description: "Software gestionale per imprese edili a Parma. Gestione cantieri, SAL e fatturazione elettronica nella Food Valley italiana.",
  },
  salerno: {
    city: "Salerno",
    region: "Campania",
    description: "Software gestionale per imprese edili a Salerno. Rendicontazione PNRR, SAL e gestione cantieri nella Campania meridionale.",
  },
  trieste: {
    city: "Trieste",
    region: "Friuli-Venezia Giulia",
    description: "Software gestionale per imprese edili a Trieste. Gestione cantieri portuali, restauro e fatturazione nel crocevia adriatico.",
  },
  cagliari: {
    city: "Cagliari",
    region: "Sardegna",
    description: "Software gestionale per imprese edili a Cagliari. Cantieri turistici, SAL e fatturazione per le imprese edili sarde.",
  },
  perugia: {
    city: "Perugia",
    region: "Umbria",
    description: "Software gestionale per imprese edili a Perugia. Ricostruzione post-sisma, centri storici e cantieri umbri con Edilizia in Cloud.",
  },
  ancona: {
    city: "Ancona",
    region: "Marche",
    description: "Software gestionale per imprese edili ad Ancona. Ricostruzione post-sisma, porto e turismo adriatico: gestisci tutto con Edilizia in Cloud.",
  },
  udine: {
    city: "Udine",
    region: "Friuli-Venezia Giulia",
    description: "Software gestionale per imprese edili a Udine. Cantieri alpini, costruttivo industriale friulano e gestione subappalti con Edilizia in Cloud.",
  },
  messina: {
    city: "Messina",
    region: "Sicilia",
    description: "Software gestionale per imprese edili a Messina. Cantieri infrastrutturali, interventi antisismici e SAL puntuali per le imprese dello Stretto.",
  },
  livorno: {
    city: "Livorno",
    region: "Toscana",
    description: "Software gestionale per imprese edili a Livorno. Cantieri portuali, ristrutturazioni e lavori costieri: tutto gestito con Edilizia in Cloud.",
  },
  prato: {
    city: "Prato",
    region: "Toscana",
    description: "Software gestionale per imprese edili a Prato. Capannoni industriali, logistica tessile e ristrutturazioni nel distretto più dinamico della Toscana.",
  },
  vicenza: {
    city: "Vicenza",
    region: "Veneto",
    description: "Software gestionale per imprese edili a Vicenza. Edilizia industriale, restauro palladiano e cantieri residenziali nel cuore del Nord-Est produttivo.",
  },
  "reggio-calabria": { city: "Reggio Calabria", region: "Calabria", description: "Software gestionale per imprese edili a Reggio Calabria. Appalti PNRR, porto di Gioia Tauro e cantieri sulla costa tirrenica con Edilizia in Cloud." },
  foggia: { city: "Foggia", region: "Puglia", description: "Software gestionale per imprese edili a Foggia. Edilizia rurale, appalti pubblici nella Capitanata e cantieri estivi con Edilizia in Cloud." },
  pescara: { city: "Pescara", region: "Abruzzo", description: "Software gestionale per imprese edili a Pescara. Cantieri costieri, ricostruzione post-sisma e residenziale nell'area metropolitana con Edilizia in Cloud." },
  taranto: { city: "Taranto", region: "Puglia", description: "Software gestionale per imprese edili a Taranto. Riqualificazione urbana, porto militare e grandi appalti pubblici con Edilizia in Cloud." },
  cosenza: { city: "Cosenza", region: "Calabria", description: "Software gestionale per imprese edili a Cosenza. Cantieri montani nella Sila, fondi PNRR e costa tirrenica con Edilizia in Cloud." },
  trento: { city: "Trento", region: "Trentino-Alto Adige", description: "Software gestionale per imprese edili a Trento. Cantieri alpini, standard CasaClima e bioedilizia in legno con Edilizia in Cloud." },
  bolzano: { city: "Bolzano", region: "Alto Adige", description: "Software gestionale per imprese edili a Bolzano. Standard KlimaHaus, cantieri alpini e mercato bilingue con Edilizia in Cloud." },
  ferrara: { city: "Ferrara", region: "Emilia-Romagna", description: "Software gestionale per imprese edili a Ferrara. Restauro patrimonio UNESCO, zona alluvionale e riqualificazione delta con Edilizia in Cloud." },
  // ── Aggiunte 2026-05-22 dal commit 990d1f1ca (allineate a CityLanding.tsx) ──
  // BUG FIX: queste città erano nel sitemap + componente React ma NON nel
  // middleware → bot Google riceveva 404. Ora coerente.
  como: { city: "Como", region: "Lombardia", description: "Software gestionale per imprese edili a Como. Ville di lusso sul lago, restauro storico in centro UNESCO e cantieri lariani con Edilizia in Cloud." },
  lecco: { city: "Lecco", region: "Lombardia", description: "Gestionale per imprese edili a Lecco: cantieri in pendenza in Valsassina, ristrutturazioni nei nuclei antichi e logistica lago, con Edilizia in Cloud." },
  monza: { city: "Monza", region: "Lombardia", description: "Software gestionale per imprese edili a Monza e Brianza: capannoni con tempi rigidi, residenziale di pregio e SAL settimanali, con Edilizia in Cloud." },
  varese: { city: "Varese", region: "Lombardia", description: "Software gestionale per imprese edili a Varese. Clienti italo-svizzeri esigenti, cantieri prealpini stagionali e gestione frontalieri con Edilizia in Cloud." },
  treviso: { city: "Treviso", region: "Veneto", description: "Software gestionale per imprese edili a Treviso: capannoni nei distretti del vino, rustici sotto vincolo e burocrazia veneta, con Edilizia in Cloud." },
  latina: { city: "Latina", region: "Lazio", description: "Gestionale per imprese edili a Latina: cantieri stagionali sulla costa, capannoni dell'Agro Pontino e case popolari, con Edilizia in Cloud." },
  pisa: { city: "Pisa", region: "Toscana", description: "Gestionale per imprese edili a Pisa: restauro vincolato nel centro UNESCO, edilizia universitaria e manutenzioni in Versilia, con Edilizia in Cloud." },
};

// Blog category meta
const BLOG_CATEGORIES = {
  "gestione-cantieri": {
    label: "Gestione Cantieri",
    description: "Guide e articoli sulla gestione dei cantieri edili: organizzazione, sicurezza, documentazione e software.",
  },
  "finanza-edilizia": {
    label: "Finanza Edilizia",
    description: "Articoli su fatturazione, margini, SAL e gestione finanziaria per imprese edili.",
  },
  "hr-personale": {
    label: "HR & Personale",
    description: "Guide sulla gestione del personale edile: presenze, buste paga, CCNL edilizia e formazione.",
  },
  "marketing-edilizia": {
    label: "Marketing Edilizia",
    description: "Strategie di marketing per imprese edili: preventivi vincenti, recensioni e presenza online.",
  },
  "commerciale-edilizia": {
    label: "Commerciale Edilizia",
    description: "Articoli su vendita, preventivi e acquisizione clienti per imprese edili.",
  },
  "digitalizzazione-edilizia": {
    label: "Digitalizzazione Edilizia",
    description: "Come digitalizzare l'impresa edile: software, processi e strumenti per il 2026.",
  },
  "normativa-edilizia": {
    label: "Normativa Edilizia",
    description: "Guide sulla normativa per imprese edili: DURC, CCNL, sicurezza D.Lgs 81, SOA, Codice Appalti, patente a crediti e bonus.",
  },
};

// ─── HTML builder ────────────────────────────────────────────────────────────

// Anteprime social per sezione (stessa mappa di src/hooks/useSEO.ts, che
// serve i browser e il prerender; qui servono i bot). File in public/og/.
const OG_IMAGES = {
  default: "https://www.ediliziaincloud.com/og/eic-default.png",
  funzionalita: "https://www.ediliziaincloud.com/og/eic-funzionalita.png",
  render: "https://www.ediliziaincloud.com/og/eic-render.png",
  prezzi: "https://www.ediliziaincloud.com/og/eic-prezzi.png",
  perTipo: "https://www.ediliziaincloud.com/og/eic-per-tipo.png",
  confronto: "https://www.ediliziaincloud.com/og/eic-confronto.png",
  citta: "https://www.ediliziaincloud.com/og/eic-citta.png",
  blog: "https://www.ediliziaincloud.com/og/eic-blog.png",
  demo: "https://www.ediliziaincloud.com/og/eic-demo.png",
  ai: "https://www.ediliziaincloud.com/og/landing-ai-imprenditore-edile.png",
};
function ogImageFor(pathname) {
  const p = (pathname || "/").replace(/\/+$/, "") || "/";
  if (p.startsWith("/funzionalita/render-")) return OG_IMAGES.render;
  if (p === "/funzionalita" || p.startsWith("/funzionalita/")) return OG_IMAGES.funzionalita;
  if (p === "/prezzi") return OG_IMAGES.prezzi;
  if (p.startsWith("/per/")) return OG_IMAGES.perTipo;
  const confronto = /^\/confronto(?:\/vs-(teamsystem|primus|excel|edilnet|buildertrend))?$/.exec(p);
  if (confronto) return `https://www.ediliziaincloud.com/og/confronto-${confronto[1] ?? "hub"}.jpg`;
  if (p === "/confronto" || p.startsWith("/confronto/")) return OG_IMAGES.confronto;
  if (/^\/software-gestionale-edilizia(-[a-z-]+)?$/.test(p)) return OG_IMAGES.citta;
  if (p === "/blog" || p.startsWith("/blog/")) return OG_IMAGES.blog;
  if (p === "/demo" || p === "/pianifica-migrazione" || p === "/offerta-2-mesi-gratis") return OG_IMAGES.demo;
  if (p === "/ai-edilizia" || p.startsWith("/landing/ai-")) return OG_IMAGES.ai;
  return OG_IMAGES.default;
}

function buildHtml({ title, description, canonical, h1, intro, links = [], jsonLd = null, extra = "", ogType = "website", ogImage = null }) {
  let ogPath = "/";
  try { ogPath = new URL(canonical).pathname; } catch { /* canonical sempre assoluto; per sicurezza resta "/" */ }
  const ogImageUrl = ogImage || ogImageFor(ogPath);
  const jsonLdScript = jsonLd
    ? Array.isArray(jsonLd)
      ? jsonLd.map(j => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, "\\u003c")}</script>`).join("\n  ")
      : `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>`
    : "";

  // Normalize internal href: add trailing slash for SPA routes (skip files,
  // skip root, skip already-slashed). Senza questo Googlebot segue link verso
  // URL non canonici che generano un 301 extra (e prima del fix middleware
  // canonicale ricevevano 200 con stesso contenuto → duplicato indicizzato).
  const normalizeInternalHref = (href) => {
    if (!href || !href.startsWith("/")) return href;
    if (href.endsWith("/")) return href;
    if (/\.[a-z0-9]{2,8}$/i.test(href)) return href;
    return `${href}/`;
  };

  const navLinks = links
    .map((l) => `<li><a href="${normalizeInternalHref(l.href)}">${escHtml(l.label)}</a></li>`)
    .join("\n        ");

  const breadcrumb = canonical
    .replace("https://www.ediliziaincloud.com", "")
    .split("/")
    .filter(Boolean)
    .map((s) => ETICHETTE_BRICIOLE[s] ?? s.replace(/-/g, " "))
    .join(" › ");

  return `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>${escHtml(title)}</title>
  <meta name="description" content="${escAttr(description)}"/>
  <link rel="canonical" href="${escAttr(canonical)}"/>
  <link rel="alternate" hreflang="it-IT" href="${escAttr(canonical)}"/>
  <link rel="alternate" hreflang="x-default" href="${escAttr(canonical)}"/>
  <meta property="og:title" content="${escAttr(title)}"/>
  <meta property="og:description" content="${escAttr(description)}"/>
  <meta property="og:url" content="${escAttr(canonical)}"/>
  <meta property="og:type" content="${escAttr(ogType)}"/>
  <meta property="og:site_name" content="Edilizia in Cloud"/>
  <meta property="og:image" content="${escAttr(ogImageUrl)}"/>
  <meta property="og:image:width" content="1200"/>
  <meta property="og:image:height" content="630"/>
  <meta name="twitter:card" content="summary_large_image"/>
  <meta name="twitter:title" content="${escAttr(title)}"/>
  <meta name="twitter:description" content="${escAttr(description)}"/>
  <meta name="twitter:image" content="${escAttr(ogImageUrl)}"/>
  ${jsonLdScript}
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Home","item":"https://www.ediliziaincloud.com/"}${breadcrumb ? `,${ buildBreadcrumbItems(canonical) }` : ""}]}</script>
  <link rel="alternate" type="text/plain" title="LLMs.txt" href="/llms.txt"/>
  <link rel="alternate" type="text/plain" title="LLMs Full" href="/llms-full.txt"/>
  <link rel="sitemap" type="application/xml" title="Sitemap" href="/sitemap.xml"/>
</head>
<body>
  <header>
    <nav aria-label="Navigazione principale">
      <a href="/">Edilizia in Cloud</a> |
      <a href="/funzionalita/">Funzionalità</a> |
      <a href="/prezzi/">Prezzi</a> |
      <a href="/confronto/">Confronto</a> |
      <a href="/blog/">Blog</a> |
      <a href="/demo/">Demo</a>
    </nav>
  </header>
  <main>
    ${breadcrumb ? `<nav aria-label="Breadcrumb"><span>Home › ${escHtml(breadcrumb)}</span></nav>` : ""}
    <h1>${escHtml(h1)}</h1>
    <p>${escHtml(intro)}</p>
    ${extra}
    <nav aria-label="Link correlati">
      <ul>
        ${navLinks}
      </ul>
    </nav>
  </main>
  <footer>
    <p>© 2026 Andriciuc Florin Ovidiu — P.IVA 02010390439 — Via 1&deg; Maggio 7F, 20097 San Donato Milanese (MI)</p>
    <nav>
      <a href="/privacy-policy/">Privacy Policy</a> |
      <a href="/termini-e-condizioni/">Termini e Condizioni</a> |
      <a href="/avviso-legale/">Avviso Legale</a> |
      <a href="/condizioni-utilizzo/">Condizioni di Utilizzo</a> |
      <a href="/cookie-policy/">Cookie Policy</a> |
      <a href="/dpa/">DPA</a> |
      <a href="/sitemap.xml">Sitemap</a> |
      <a href="/llms.txt">LLMs.txt</a>
    </nav>
  </footer>
</body>
</html>`;
}

/**
 * Le briciole di pane nascono dall'indirizzo («offerta-2-mesi-gratis» →
 * «Offerta 2 Mesi Gratis»). Quando l'indirizzo è rimasto indietro rispetto al
 * contenuto l'etichetta si scrive qui: la promo è di 31 giorni dal 24/09/2026,
 * l'indirizzo no, perché i link già in giro devono continuare a valere.
 */
const ETICHETTE_BRICIOLE = {
  "offerta-2-mesi-gratis": "Offerta 31 giorni gratis",
};

function buildBreadcrumbItems(canonical) {
  const parts = canonical.replace("https://www.ediliziaincloud.com", "").split("/").filter(Boolean);
  return parts
    .map((part, i) => {
      const pos = i + 2;
      const href = canonicalUrl("/" + parts.slice(0, i + 1).join("/"));
      const name = ETICHETTE_BRICIOLE[part] ?? part.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
      return `{"@type":"ListItem","position":${pos},"name":"${name}","item":"${href}"}`;
    })
    .join(",");
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escAttr(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;");
}

function seoDescription(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (text.length <= 165) return text;
  const clipped = text.slice(0, 162);
  const boundary = Math.max(clipped.lastIndexOf("."), clipped.lastIndexOf(";"), clipped.lastIndexOf(","));
  if (boundary >= 120) return clipped.slice(0, boundary).trim();
  return `${clipped.replace(/\s+\S*$/, "").trim()}…`;
}

function buildNoindexHtml(pathname) {
  const canonical = `${BASE}${pathname}`;
  return `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <meta name="robots" content="noindex,nofollow,noarchive"/>
  <title>Area riservata | Edilizia in Cloud</title>
  <meta name="description" content="Questa pagina appartiene a un'area riservata o transazionale di Edilizia in Cloud e non deve essere indicizzata."/>
  <link rel="canonical" href="${escAttr(canonical)}"/>
</head>
<body>
  <main>
    <h1>Area riservata</h1>
    <p>Questa pagina non è destinata ai risultati di ricerca.</p>
    <a href="/">Torna a Edilizia in Cloud</a>
  </main>
</body>
</html>`;
}

function buildNotFoundHtml(pathname) {
  return `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <meta name="robots" content="noindex,nofollow,noarchive"/>
  <title>Pagina non trovata | Edilizia in Cloud</title>
  <meta name="description" content="La pagina richiesta non esiste su Edilizia in Cloud."/>
</head>
<body>
  <main>
    <h1>Pagina non trovata</h1>
    <p>La pagina ${escHtml(pathname)} non esiste o è stata spostata.</p>
    <a href="/">Torna alla home</a>
  </main>
</body>
</html>`;
}

// ─── Route resolver ──────────────────────────────────────────────────────────

function resolveRoute(pathname) {
  // Exact match
  if (ROUTES[pathname]) {
    const r = ROUTES[pathname];
    return {
      title: r.title,
      description: seoDescription(r.description),
      canonical: canonicalUrl(pathname),
      h1: r.h1,
      intro: r.intro,
      links: r.links || [],
      jsonLd: r.jsonLd || null,
      // 2026-06-01 BUG FIX CRITICO: `extra` veniva SCARTATO qui.
      // Tutto il contenuto SEO ricco (sezioni h2/h3, FAQ, confronti) era
      // definito nelle config ROUTES ma resolveRoute non lo passava a
      // buildHtml → Google riceveva solo h1+intro (~166 parole) invece del
      // contenuto completo (~1000+ parole). Questa singola riga mancante è
      // la causa per cui gli arricchimenti SEO passati "non funzionavano mai":
      // il contenuto c'era nel codice ma non veniva MAI servito ai bot.
      extra: r.extra || "",
      ogType: r.ogType,
      ogImage: r.ogImage,
    };
  }

  // City hub: /software-gestionale-edilizia (senza città specifica)
  if (pathname === "/software-gestionale-edilizia") {
    return {
      title: "Software Gestionale Edilizia Cloud: Guida e Confronto 2026",
      description: seoDescription("Cos'è un software gestionale edilizia cloud, cosa deve fare per un'impresa edile, quanto costa rispetto a uno installato e come sceglierlo. Guida 2026."),
      canonical: canonicalUrl("/software-gestionale-edilizia"),
      h1: "Software gestionale edilizia cloud per imprese edili italiane",
      intro: "Edilizia in Cloud unisce cantieri, preventivi, fatturazione, magazzino, personale, CRM e controllo margini in una piattaforma cloud mobile-first. La pagina include anche la copertura nelle principali città italiane per supporto e onboarding locale.",
      links: [
        { href: "/funzionalita/gestione-cantieri", label: "Gestione Cantieri" },
        { href: "/funzionalita/preventivi-edilizia", label: "Preventivi Edilizia" },
        { href: "/funzionalita/fatturazione-elettronica", label: "Fatturazione SDI" },
        { href: "/funzionalita/app-cantiere-mobile", label: "App Cantiere Mobile" },
        { href: "/funzionalita/magazzino-cantiere", label: "Magazzino Cantiere" },
        { href: "/funzionalita/margini-cantiere", label: "Margini Cantiere" },
        { href: "/software-gestionale-edilizia-milano", label: "Milano" },
        { href: "/software-gestionale-edilizia-roma", label: "Roma" },
        { href: "/software-gestionale-edilizia-napoli", label: "Napoli" },
        { href: "/software-gestionale-edilizia-torino", label: "Torino" },
        { href: "/software-gestionale-edilizia-bologna", label: "Bologna" },
        { href: "/software-gestionale-edilizia-firenze", label: "Firenze" },
        { href: "/blog/migliori-software-gestionali-edilizia-confronto", label: "I migliori software gestionali per l'edilizia: confronto" },
        { href: "/confronto/vs-primus", label: "Confronto con PriMus" },
        { href: "/demo", label: "Richiedi Demo" },
      ],
      jsonLd: null,
    };
  }

  // City landing: /software-gestionale-edilizia-{city}
  const cityMatch = pathname.match(/^\/software-gestionale-edilizia-(.+)$/);
  if (cityMatch) {
    const cityKey = cityMatch[1].toLowerCase();
    const cfg = CITY_CONFIGS[cityKey];
    if (!cfg) return null;

    const cityName = cfg.city;
    const region = cfg.region;
    // v8.6.118 — fix GSC "Pagina duplicata / scansionata non indicizzata".
    // Le city pages condividevano il template (h1+intro+links uguali),
    // Google le foldava come duplicati o le ignorava per thin content.
    // Aggiungiamo:
    //  - Unique intro che incorpora cfg.description (varia per città)
    //  - extra body con sezioni differenziate (mercato locale, normativa,
    //    casi d'uso edili specifici della regione)
    //  - FAQ schema con domande locali
    const cityBody = `
    <h2>Edilizia in Cloud per le imprese edili di ${escHtml(cityName)}</h2>
    <p>${escHtml(cfg.description)}</p>
    <p>Le imprese edili che operano a ${escHtml(cityName)} e in tutta la regione ${escHtml(region)} affrontano sfide specifiche: gestione cantieri distribuiti, coordinamento di subappaltatori locali, conformità alle normative regionali ${escHtml(region)} e rapporti con Cassa Edile territoriale. Edilizia in Cloud centralizza ordini, DDT, presenze, fatturazione SDI e contabilità di cantiere in un'unica piattaforma cloud accessibile da smartphone direttamente in cantiere.</p>
    <h2>Cosa puoi gestire con Edilizia in Cloud a ${escHtml(cityName)}</h2>
    <ul>
      <li><strong>Cantieri multipli</strong> in ${escHtml(cityName)}, ${escHtml(region)} e tutto il territorio nazionale</li>
      <li><strong>Preventivi professionali</strong> con prezzari regionali aggiornati e voci di capitolato per ${escHtml(region)}</li>
      <li><strong>Fatturazione elettronica SDI</strong> B2B e FatturaPA conforme alle regole AdE</li>
      <li><strong>Presenze geolocalizzate</strong> degli operai in cantiere a ${escHtml(cityName)}, con timbratura GPS e gestione CCNL Edilizia</li>
      <li><strong>Subappalti e DURC</strong>: verifica scadenza automatica, alert su POS e polizze</li>
      <li><strong>Controllo margini</strong> per commessa, confronto preventivo vs consuntivo in tempo reale</li>
    </ul>
    <h2>Mercato edile a ${escHtml(cityName)} e tipologia di cantieri</h2>
    <p>Le imprese edili attive nell'area di ${escHtml(cityName)} servono prevalentemente clientela privata (ristrutturazioni, nuove costruzioni residenziali), appalti pubblici (PNRR, opere infrastrutturali, riqualificazione urbana) e progetti specialistici tipici del territorio ${escHtml(region)}. Edilizia in Cloud è progettato per coprire l'intero ciclo dell'impresa edile italiana, dal primo sopralluogo fino alla fatturazione finale e archivio fiscale a norma.</p>
    <h2>Onboarding rapido per imprese di ${escHtml(cityName)}</h2>
    <p>Configurazione e migrazione sono assistite. Il team concorda ambito e tempi dopo la verifica dei dati da importare.</p>
    `;
    return {
      title: `Software Gestionale Edilizia a ${cityName}`,
      description: seoDescription(cfg.description),
      canonical: canonicalUrl(pathname),
      h1: `Software gestionale per imprese edili a ${cityName}`,
      intro: `${cfg.description} Edilizia in Cloud serve imprese di ${cityName} e dell'intera regione ${region} con cantieri, preventivi, fatturazione SDI e HR in un'unica piattaforma cloud mobile-first.`,
      extra: cityBody,
      links: [
        { href: "/funzionalita", label: "Funzionalità" },
        { href: "/prezzi", label: "Prezzi" },
        { href: "/demo", label: `Demo Imprese ${cityName}` },
        { href: "/funzionalita/gestione-cantieri", label: "Gestione Cantieri" },
        { href: "/funzionalita/fatturazione-elettronica", label: "Fatturazione SDI" },
        { href: "/per/imprese-edili", label: "Per Imprese di Costruzione" },
        { href: "/software-gestionale-edilizia", label: "Tutte le città" },
      ],
      jsonLd: [
        {
          "@context": "https://schema.org",
          "@type": "LocalBusiness",
          name: "Edilizia in Cloud",
          description: `Software gestionale per imprese edili a ${cityName}, ${region}`,
          url: canonicalUrl(pathname),
          areaServed: [{ "@type": "City", name: cityName }, { "@type": "AdministrativeArea", name: region }],
          provider: { "@type": "Organization", name: "Andriciuc Florin Ovidiu", url: "https://www.ediliziaincloud.com/" },
        },
        {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: [
            {
              "@type": "Question",
              name: `Edilizia in Cloud funziona per imprese edili di ${cityName}?`,
              acceptedAnswer: { "@type": "Answer", text: `Sì, Edilizia in Cloud è utilizzato da imprese edili di ${cityName} e in tutta la regione ${region}. Il software gestisce cantieri, preventivi, fatturazione SDI, presenze operai e subappalti con prezzari regionali aggiornati per ${region}.` },
            },
            {
              "@type": "Question",
              name: `Quanto costa Edilizia in Cloud per un'impresa edile di ${cityName}?`,
              acceptedAnswer: { "@type": "Answer", text: `Edilizia in Cloud parte con avvio assistito con prova gratuita di 31 giorni. I piani crescono in base al numero di cantieri, utenti e moduli (HR, subappalti, controllo margini).` },
            },
            {
              "@type": "Question",
              name: `Come migro i dati del vecchio gestionale a Edilizia in Cloud da ${cityName}?`,
              acceptedAnswer: { "@type": "Answer", text: `Il team di Edilizia in Cloud concorda i tempi della migrazione assistita dopo la verifica dei dati: import da Excel, Primus, TeamSystem, STR Vision o EdilNet. Cantieri, anagrafiche clienti/fornitori, fatture e archivio storico vengono trasferiti in ambiente di test prima del go-live.` },
            },
          ],
        },
      ],
    };
  }

  // Blog category: /blog/categoria/{slug}
  const catMatch = pathname.match(/^\/blog\/categoria\/(.+)$/);
  if (catMatch) {
    const slug = catMatch[1];
    const cat = BLOG_CATEGORIES[slug];
    if (!cat) return null;

    const label = cat.label;
    // Fix GSC 2026-06: la pagina categoria DEVE linkare i propri articoli —
    // prima linkava solo altre categorie, lasciando i post senza link interni.
    const otherCategories = Object.keys(BLOG_CATEGORIES)
      .filter((c) => c !== slug)
      .map((c) => ({ href: `/blog/categoria/${c}`, label: BLOG_CATEGORIES[c].label }));
    return {
      title: `${label}: Articoli e Guide | Edilizia in Cloud Blog`,
      description: seoDescription(cat.description),
      canonical: canonicalUrl(pathname),
      h1: `Blog: ${label}`,
      intro: cat.description,
      links: [
        { href: "/blog", label: "Tutti gli Articoli" },
        ...blogCategoryPostLinks(slug),
        ...otherCategories,
        { href: "/funzionalita", label: "Funzionalità" },
      ],
      jsonLd: {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        name: `Blog Edilizia: ${label}`,
        description: seoDescription(cat.description),
        url: canonicalUrl(pathname),
        inLanguage: "it",
      },
    };
  }

  // Blog post: /blog/{slug}
  const blogMatch = pathname.match(/^\/blog\/([^/]+)$/);
  if (blogMatch) {
    const slug = blogMatch[1];
    const meta = BLOG_POST_META[slug];
    if (!meta) return null;

    const articleH1 = meta.h1 || meta.title.split("|")[0].trim();
    const articleIntro = meta.description;
    // v8.6.115 — Inietta preview HTML del body articolo (prime 3-4 sezioni)
    // da BLOG_BODIES (generato via script da src/data/blogPosts.ts).
    // Risolve 'thin content' SEO: prima Google vedeva solo intro 1 paragrafo,
    // ora vede 600-2000 char di contenuto reale + heading semantici H2.
    const articleContent = BLOG_BODIES[slug] || ""; // fallback: client renderizza
    const articleJsonLd = meta.title ? {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: articleH1,
      ...(meta.video ? { video: {
        "@type": "VideoObject",
        name: meta.video.title || articleH1,
        description: meta.description || "",
        thumbnailUrl: meta.video.poster ? `https://www.ediliziaincloud.com${meta.video.poster}` : `https://i.ytimg.com/vi/${meta.video.youtubeId}/hqdefault.jpg`,
        uploadDate: meta.video.uploadedAt,
        duration: meta.video.duration,
        embedUrl: `https://www.youtube-nocookie.com/embed/${meta.video.youtubeId}`,
        url: `https://www.youtube.com/watch?v=${meta.video.youtubeId}`,
        inLanguage: "it",
      } } : {}),
      description: meta.description || "",
      url: canonicalUrl(pathname),
      datePublished: meta.publishedAt || "",
      dateModified: meta.updatedAt || meta.publishedAt || "",
      author: { "@type": "Person", "@id": "https://www.ediliziaincloud.com/#author-flo", name: "Florin Andriciuc", url: "https://www.ediliziaincloud.com/autore/florin-andriciuc/", sameAs: ["https://www.linkedin.com/in/florinandriciuc/"] },
      publisher: { "@type": "Organization", name: "Edilizia in Cloud", url: "https://www.ediliziaincloud.com/" },
      image: meta.coverImage || OG_IMAGES.blog,
      keywords: meta.tags ? meta.tags.join(", ") : "",
      inLanguage: "it",
    } : null;
    // Link correlati: post della stessa categoria (max 4, escluso il corrente).
    // Rafforza l'interlinking articolo→articolo per la distribuzione del
    // PageRank interno (fix GSC "Scansionata ma non indicizzata").
    const postCategory = BLOG_POST_CATEGORY[slug];
    const relatedLinks = BLOG_ALL_POST_LINKS
      .filter((l) => l.href !== `/blog/${slug}` && BLOG_POST_CATEGORY[l.href.slice("/blog/".length)] === postCategory)
      .slice(0, 4);
    return {
      title: meta.title || "Blog Edilizia | Edilizia in Cloud",
      description: seoDescription(meta.description || "Articoli e guide pratiche per imprese edili italiane."),
      canonical: canonicalUrl(pathname),
      h1: articleH1,
      intro: articleIntro,
      extra: articleContent,
      links: [
        { href: "/blog", label: "Tutti gli Articoli" },
        ...relatedLinks,
        ...(postCategory ? [{ href: `/blog/categoria/${postCategory}`, label: BLOG_CATEGORIES[postCategory]?.label || "Categoria" }] : []),
        { href: "/funzionalita", label: "Funzionalità" },
        { href: "/demo", label: "Richiedi Demo" },
      ],
      jsonLd: articleJsonLd,
      ogType: "article",
      ogImage: meta.coverImage || OG_IMAGES.blog,
    };
  }

  return null;
}

// ─── Main handler ────────────────────────────────────────────────────────────

// ─── Private subdomains — block all bots/crawlers ───────────────────────────
// Subdomain privati dell'app: ricevono X-Robots-Tag noindex + 403 ai bot.
// Aggiornato 2026-05-25: aggiunti commercialista + referral (portali dedicati
// introdotti dal commit 359972c97 senza aggiornamento del middleware).
const PRIVATE_SUBDOMAINS = ["app", "lavori", "clienti", "admin", "commercialista", "referral"];
const ASSET_EXT_RE = /\.(js|css|png|jpg|jpeg|webp|avif|gif|svg|ico|woff2?|ttf|eot|map|json|xml|txt|csv|pdf|webmanifest)$/i;
const PUBLIC_NOINDEX_PATTERNS = [
  /^\/(admin|azienda|cliente|dipendente|venditore|partner|tecnico|campo|portale|portale-cliente|app)(\/|$)/,
  /^\/(login|admin-login|clienti-login|lavori-login|cambia-password|reset-password)(\/|$)/,
  /^\/(prenota|offerta|firma|firma-odv|firma-fea|preventivo|ref|feedback\/nps|widget|qr|stima|verifica-pos|documenti-cantiere|tesserino)(\/|$)/,
];

// Ogni sottodominio della piattaforma che non sia www è un'area dell'app: quelle
// dell'elenco sopra, e i sottodomini white label delle aziende
// (innovasol.ediliziaincloud.com, 24/09/2026). Prima un sottodominio fuori
// elenco era trattato da sito pubblico: sulla radice si vedeva per un attimo la
// home di EdiliziaInCloud, e ai motori andava il nostro sito sotto il loro nome.
const PLATFORM_ROOTS = ["ediliziaincloud.com", "ediliziaincloud.it"];

function isPrivateSubdomain(hostname) {
  const host = hostname.toLowerCase();
  const sub = host.split(".")[0];
  if (PRIVATE_SUBDOMAINS.includes(sub)) return true;
  if (PLATFORM_ROOTS.some((root) => host === root || host.endsWith(`.${root}`))) {
    return sub !== "www" && !PLATFORM_ROOTS.includes(host);
  }
  // Fuori dai nostri nomi c'è solo il dominio proprio di un'azienda
  // (gestionale.azienda.it): è l'app, mai il nostro sito pubblico. Restano com'erano
  // le anteprime su *.pages.dev e la macchina locale.
  return !/(^|\.)pages\.dev$|^localhost$|^[\d.]+$|^\[/.test(host);
}

function isPublicNoindexPath(pathname) {
  return PUBLIC_NOINDEX_PATTERNS.some((pattern) => pattern.test(pathname));
}

// La home prerenderizzata (dist/_home/index.html): la stessa per utenti e bot.
// Torna il corpo solo se è un vero prerender (meta x-prerendered), mai la
// shell SPA; qualunque errore → null, e chi chiama ripiega su ciò che aveva.
async function homePrerender(env, url) {
  try {
    const homeUrl = new URL("/_home/index.html", url).toString();
    const home = await env.ASSETS.fetch(new Request(homeUrl, { headers: { accept: "text/html" } }));
    if (!home || !home.ok) return null;
    const corpo = await home.text();
    return corpo.includes('name="x-prerendered"') ? corpo : null;
  } catch (e) {
    console.warn("[middleware] home prerender non servita:", e && e.message);
    return null;
  }
}

export async function onRequest({ request, next, env, waitUntil }) {
  const ua = request.headers.get("user-agent") || "";
  const url = new URL(request.url);
  // API POSTs stay on their exact path and keep their body.
  if (url.pathname.startsWith("/api/gare/")) return next();


  // ── Canonical URL normalization (root cause GSC "Pagina duplicata") ──────
  // Le regole `_redirects` di Cloudflare Pages NON scattano per Googlebot
  // perché il middleware risponde 200 direttamente con HTML statico per le
  // varianti non canoniche (`/blog` vs `/blog/`, apex vs www, ecc.).
  // Risultato: Google indicizza entrambe le versioni come pagine valide e
  // sceglie un canonical arbitrario, ignorando il <link rel="canonical">.
  // Forziamo qui un singolo 301 per host/protocol/trailing-slash PRIMA
  // di ogni altra logica, così bot e utenti vedono la stessa canonical.
  if (!isPrivateSubdomain(url.hostname)) {
    const host = url.hostname.toLowerCase();
    const isMain = host === "ediliziaincloud.com" || host === "www.ediliziaincloud.com";
    const path = url.pathname;
    const isFile = ASSET_EXT_RE.test(path) || /\.[a-z0-9]{2,8}$/i.test(path);

    // Calcola in un solo passaggio il path normalizzato (trailing slash + /home)
    // così le redirect host/protocol non producono catene a due hop (es.
    // http://ediliziaincloud.com/blog → https://www.ediliziaincloud.com/blog
    // → https://www.ediliziaincloud.com/blog/). Google penalizza i redirect
    // chain e GSC li segnala come "Pagina con reindirizzamento".
    let normalizedPath = path;
    if (isMain) {
      // 1) Alias legacy / SEO short-URL → canonical finale in UN SOLO hop.
      //    La chiave si cerca SEMPRE senza trailing slash, così sia /ddt-cantiere
      //    sia /ddt-cantiere/ risolvono alla stessa destinazione senza catena.
      const aliasKey = normalizedPath !== "/" ? normalizedPath.replace(/\/$/, "") : "/";
      if (LEGACY_REDIRECTS[aliasKey]) {
        normalizedPath = LEGACY_REDIRECTS[aliasKey];
      } else if (!isFile && normalizedPath !== "/" && !normalizedPath.endsWith("/")) {
        // 2) Trailing slash normalization (skip root e file con estensione).
        //    Le SPA route HTML devono terminare con "/" per matchare la canonical
        //    dichiarata in <link rel="canonical"> e nel sitemap.xml.
        normalizedPath = `${normalizedPath}/`;
      }
    }

    const needsHostFix = isMain && (url.protocol !== "https:" || host !== "www.ediliziaincloud.com");
    const needsPathFix = isMain && normalizedPath !== path;

    if (needsHostFix || needsPathFix) {
      // Il 301 di canonicalizzazione va in Cache API + Cache-Control.
      // ATTENZIONE alla meccanica (verificato live 2026-08-17): l'output delle
      // Functions NON entra da solo nella cache edge (cf-cache-status DYNAMIC
      // anche con s-maxage), e la Cache API qui dentro NON riduce le
      // invocazioni (la Function gira comunque, e' lei a leggere la cache):
      // taglia solo latenza/CPU. Cio' che riduce DAVVERO le invocazioni e'
      // una Cache Rule di zona (dashboard: apex host + path senza slash e
      // senza estensione → Eligible for cache): a quel punto il s-maxage=86400
      // qui sotto governa il TTL della zona e i ripassi dei crawler muoiono
      // PRIMA di arrivare a Pages (burst USA 2026-08-17: ~85k invocazioni in
      // 3 ore, ~tutte redirect). Solo GET/HEAD finiscono in cache.
      const isCacheable = request.method === "GET" || request.method === "HEAD";
      const cache = caches.default;
      const cacheKey = new Request(url.toString(), { method: "GET" });
      if (isCacheable) {
        const hit = await cache.match(cacheKey);
        if (hit) return hit;
      }
      const redirect = new Response(null, {
        status: 301,
        headers: {
          Location: `https://www.ediliziaincloud.com${normalizedPath}${url.search}`,
          "Cache-Control": "public, max-age=3600, s-maxage=86400",
        },
      });
      if (isCacheable && typeof waitUntil === "function") {
        waitUntil(cache.put(cacheKey, redirect.clone()));
      }
      return redirect;
    }
  }

  const pathname = url.pathname.replace(/\/$/, "") || "/";

  // Skip asset requests — MA con guard anti cache-poisoning.
  // Se la SPA-fallback di Cloudflare Pages serve index.html (HTML, 200) per un
  // URL di asset (es. /assets-cbN/Foo-hash.js) perché il file manca durante una
  // race di deploy, l'edge lo cacha come quell'asset → ogni richiesta successiva
  // di quel chunk torna HTML → ChunkLoadError in loop, NON risolvibile lato
  // browser (l'avvelenamento è all'edge). Convertiamo l'HTML-per-asset in un 404
  // no-store: l'edge non lo memorizza e, appena il deploy completa, il file vero
  // (200 con il giusto content-type) viene servito e cachato correttamente.
  if (ASSET_EXT_RE.test(pathname)) {
    const assetRes = await next();
    const ct = assetRes.headers.get("content-type") || "";
    if (assetRes.status === 200 && ct.includes("text/html")) {
      return new Response("Asset not found", {
        status: 404,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }
    return assetRes;
  }

  // ── Private subdomains: block all bots, serve noindex ──────────────────
  if (isPrivateSubdomain(url.hostname)) {
    // Serve robots.txt that blocks everything on private subdomains
    if (url.pathname === "/robots.txt") {
      return new Response(
        "User-agent: *\nDisallow: /\n",
        {
          status: 200,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "public, max-age=86400",
          },
        }
      );
    }

    // For bots: return 403 with noindex — don't reveal any content
    if (isBot(ua)) {
      return new Response("", {
        status: 403,
        headers: {
          "X-Robots-Tag": "noindex, nofollow, noarchive, nosnippet",
          "Content-Type": "text/html; charset=utf-8",
        },
      });
    }

    // Regular users on private subdomains: pass through to SPA, add noindex header
    const response = await next();
    const newResponse = new Response(response.body, response);
    newResponse.headers.set("X-Robots-Tag", "noindex, nofollow");
    return newResponse;
  }

  // Public host but private/auth/transactional path: always noindex.
  // Non-bot users can still use the SPA; crawlers receive a lightweight noindex page.
  if (isPublicNoindexPath(pathname)) {
    if (isBot(ua)) {
      return new Response(buildNoindexHtml(pathname), {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow, noarchive, nosnippet",
          Vary: "User-Agent",
        },
      });
    }

    const response = await next();
    const newResponse = new Response(response.body, response);
    newResponse.headers.set("X-Robots-Tag", "noindex, nofollow");
    return newResponse;
  }

  // URL pubblico rimosso: anche il browser deve ricevere 404. Il fallback
  // SPA mostrava "Pagina non trovata" con HTTP 200, mentre i bot avevano 404.
  // La regola esatta lascia inalterati app, login e tutte le route esistenti.
  if (pathname === "/supporto") {
    return new Response(buildNotFoundHtml(pathname), {
      status: 404,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "public, max-age=300, s-maxage=300",
        "X-Robots-Tag": "noindex, follow",
      },
    });
  }

  // ── Public site (www / root): serve SEO content to bots ────────────────
  // Real users always get the normal SPA shell (dist/index.html) served by
  // Cloudflare's static file match → JS loads immediately → React hydrates
  // → menu, animations, chat, all interactivity works as expected.
  // Bots get the lightweight SEO HTML below.
  if (!isBot(ua)) {
    // La home prerenderizzata (dist/_home/index.html) esisteva da mesi e non
    // è mai stata servita a nessun visitatore: "/" riceveva lo shell SPA da
    // 28 KB, senza un solo titolo, e la prima riga di testo compariva solo a
    // fine hydration — Lighthouse mobile 49/100, LCP 5,5 s. Ora il browser
    // riceve l'HTML completo e React (hydrateRoot in src/main.tsx) monta
    // sopra ai nodi già dipinti. Guard: si usa SOLO un vero prerender
    // (meta x-prerendered), mai una risposta di fallback.
    if (url.pathname === "/") {
      const corpo = await homePrerender(env, url);
      if (corpo) {
        return new Response(corpo, {
          status: 200,
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "public, max-age=0, must-revalidate",
            "x-eic-home": "prerender",
          },
        });
      }
      // Qualunque problema → shell come prima. Mai una home bianca.
    }
    return next();
  }

  // ── Audit GEO 2026-06 + estensione 2026-07-04: PRERENDER COMPLETO ai bot ─
  // Nato per i soli /blog/<slug>: il sintetico aveva ~426 parole vs ~1.800+
  // del prerender Playwright. L'audit GEO di luglio ha misurato lo stesso
  // divario sulle pagine COMMERCIALI servite ai bot: /confronto/vs-primus
  // 102 parole (prerender: 1.316 + tabella comparativa), /funzionalita/
  // gestione-cantieri 129 (prerender: 4.128 + FAQPage), /per/serramentisti
  // 147 (prerender: 3.683 + FAQPage). I motori AI citano i passaggi: il
  // sintetico thin rendeva incitabili proprio le pagine delle query
  // commerciali ("alternativa a Primus", "software per serramentisti").
  // → Il prerender-first vale per TUTTE le route pubbliche TRANNE
  //   "/funzionalita" (hub esatto): il sintetico ha 1.600 parole, 57 link alle
  //   sotto-pagine e una FAQPage da 7 domande che la pagina React non ha.
  //
  // 2026-09-07 — home e città passano anch'esse al prerender. Fino a oggi
  // Googlebot riceveva per "/" uno stub da 1.190 parole con 9 link in uscita
  // (il browser: 3.178 parole, 36 città + 16 funzionalità + per-tipo +
  // confronti) e per le 43 città uno stub da 400 parole senza link al pillar,
  // giustificato da un commento "NON esiste prerender" ormai falso
  // (scripts/prerender.mjs le genera tutte). La pagina più forte del dominio
  // non passava autorità a nessuno, e Google vedeva un sito diverso da quello
  // degli utenti. Ora bot e browser ricevono lo stesso HTML; lo stub resta
  // solo come rete di sicurezza se il prerender manca.
  if (pathname === "/") {
    const corpo = await homePrerender(env, url);
    if (corpo) {
      return new Response(corpo, {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=3600, s-maxage=86400",
          "X-Robots-Tag": "index, follow",
          "x-eic-home": "prerender",
          Vary: "User-Agent",
        },
      });
    }
  }
  // Guard anti-shell: si usa la risposta SOLO se è un vero prerender — il
  // marcatore x-prerendered scritto da prerender.mjs, oppure canonical + H2
  // per gli HTML statici più vecchi — mai la shell SPA.
  const keepSynthetic = pathname === "/" || pathname === "/funzionalita";
  if (!keepSynthetic) {
    try {
      const leggiPrerender = async (percorso) => {
        const assetResp = await env.ASSETS.fetch(
          new Request(new URL(percorso, url.origin), { headers: { accept: "text/html" } }),
        );
        if (!assetResp || !assetResp.ok) return null;
        const body = await assetResp.text();
        const isRealPrerender =
          body.includes('name="x-prerendered"') ||
          (body.includes('rel="canonical"') && body.includes("<h2"));
        return isRealPrerender ? body : null;
      };
      // /blog/index.html e /confronto/index.html cadono nelle regole
      // «/blog/:slug → /blog/:slug/» di _redirects (lo slug è "index.html"):
      // il redirect finisce nel fallback SPA e torna la shell, con 200. Fino
      // al 23/09/2026 Googlebot riceveva così la pagina sintetica da 15 KB
      // invece di quella vera. La cartella con la barra finale è ciò che
      // riceve il browser.
      const body =
        (await leggiPrerender(`${pathname}/index.html`)) ?? (await leggiPrerender(`${pathname}/`));
      if (body) {
        return new Response(body, {
          status: 200,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "public, max-age=3600, s-maxage=86400",
            "X-Robots-Tag": "index, follow",
            Vary: "User-Agent",
          },
        });
      }
    } catch {
      // Asset binding non disponibile o errore: fallback al sintetico sotto.
    }
  }

  const route = resolveRoute(pathname);
  if (!route) {
    return new Response(buildNotFoundHtml(pathname), {
      status: 404,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "public, max-age=300, s-maxage=300",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
        Vary: "User-Agent",
      },
    });
  }

  const html = buildHtml(route);

  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
      "X-Robots-Tag": "index, follow",
      Vary: "User-Agent",
    },
  });
}
