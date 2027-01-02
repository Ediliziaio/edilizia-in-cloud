// GENERATO da scripts/blog-indice.mjs: non modificare a mano.
// Dati di scheda degli articoli del blog, senza testo né FAQ (vedi lo script).
import type { BlogPost } from "./blogPosts";
import { FLO_AVATAR } from "./blogAuthor";

export type BlogPostScheda = Omit<BlogPost, "content" | "faqs">;

export const blogIndice: BlogPostScheda[] = [
  {
    "id": "eic-2027-migrazione",
    "slug": "cambiare-gestionale-edilizia-migrazione-dati",
    "title": "Cambiare gestionale edilizia nel 2027: guida ai dati",
    "excerpt": "Cambia gestionale edilizia nel 2027 senza perdere il controllo: commesse aperte, saldi, documenti, importazione di prova e riconciliazione.",
    "category": "Digitalizzazione",
    "tags": [
      "cambiare gestionale edilizia",
      "migrazione dati gestionale",
      "gestionale edilizia 2027"
    ],
    "coverImage": "/blog/covers/migrazione-gestionale-edilizia-2027.jpg",
    "updatedAt": "2026-12-03",
    "readTime": 12,
    "publishedAt": "2026-12-01",
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    }
  },
  {
    "id": "eic-2027-budget",
    "slug": "budget-cantieri-2027-commesse-squadre-cassa",
    "title": "Budget cantieri 2027: commesse, squadre e cassa",
    "excerpt": "Prepara il budget cantieri 2027: lavori acquisiti, capacità delle squadre, acquisti e incassi. Esempio su dodici mesi e modello CSV.",
    "category": "Finanza",
    "tags": [
      "budget cantieri 2027",
      "pianificazione commesse",
      "budget impresa edile"
    ],
    "coverImage": "/blog/covers/budget-cantieri-2027.jpg",
    "updatedAt": "2026-12-03",
    "readTime": 12,
    "publishedAt": "2026-12-01",
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    }
  },
  {
    "id": "eic-20261230-rapportini-arretrati",
    "slug": "rapportini-arretrati-cantiere-controllo-mese-precedente",
    "title": "Rapportini arretrati di cantiere: come verificare che il gestionale non perda le ore del mese precedente",
    "excerpt": "Verifica i rapportini tardivi, le correzioni dopo l’approvazione e i costi per commessa con tre cantieri fittizi. Una prova prima di scegliere un gestionale edile.",
    "category": "Gestione Cantieri",
    "tags": [
      "guida generale",
      "rapportini arretrati di cantiere",
      "controllo rapportini mese precedente",
      "gestionale edile controllo ore di cantiere"
    ],
    "publishedAt": "2026-12-30",
    "readTime": 12,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/rapportini-arretrati-cantiere-controllo-mese-precedente.jpg"
  },
  {
    "id": "eic-20261228-redditivita-oraria-commesse",
    "slug": "redditivita-oraria-commessa-edile-confrontare-cantieri",
    "title": "Quanto rende un’ora di cantiere? Confrontare lavori piccoli e grandi senza farsi ingannare dal fatturato",
    "excerpt": "Confronta due commesse edili per ore-persona e margine residuo, non solo fatturato. Esempi ipotetici e verifiche da fare prima di scegliere un gestionale.",
    "category": "Finanza",
    "tags": [
      "guida generale",
      "redditività oraria commessa edile",
      "margine per ora lavorata",
      "costo orario cantiere",
      "controllo costi commessa"
    ],
    "publishedAt": "2026-12-28",
    "readTime": 13,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/redditivita-oraria-commessa-edile-confrontare-cantieri.jpg"
  },
  {
    "id": "eic-20261224-acconto-lavori-incassi-materiali",
    "slug": "acconto-lavori-edili-incassi-prima-ordine-materiali",
    "title": "Acconto nei lavori edili: come organizzare gli incassi prima di ordinare i materiali",
    "excerpt": "Prima di scegliere una percentuale di acconto, allinea pagamenti ai fornitori, incassi attesi e riserva di liquidità. Due calendari ipotetici per capire dove manca la cassa.",
    "category": "Finanza",
    "tags": [
      "guida generale",
      "acconto lavori edili",
      "gestione incassi cantiere",
      "ordini materiali",
      "piano di cassa"
    ],
    "publishedAt": "2026-12-24",
    "readTime": 12,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/acconto-lavori-edili-incassi-prima-ordine-materiali.jpg"
  },
  {
    "id": "eic-20261223-scadenzario-fornitori-parziale",
    "slug": "scadenzario-fornitori-pagamento-parziale-verifica-rata",
    "title": "Scadenzario fornitori nel gestionale: come verificare un pagamento parziale",
    "excerpt": "Valuta la registrazione di un pagamento parziale con due rate dello stesso importo: controlla l’attribuzione, il residuo e il piano di cassa senza operazioni reali.",
    "category": "Finanza",
    "tags": [
      "guida generale",
      "scadenzario fornitori",
      "pagamento parziale fattura",
      "gestionale edilizia"
    ],
    "publishedAt": "2026-12-23",
    "readTime": 13,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/scadenzario-fornitori-pagamento-parziale-verifica-rata.jpg"
  },
  {
    "id": "eic-20261223-preventivo-scaduto",
    "slug": "preventivo-edile-scaduto-verifica-costi-margine",
    "title": "Preventivo edile scaduto: cosa ricontrollare prima di riattivarlo",
    "excerpt": "Verifica lo stato della trattativa, aggiorna costi, squadre e incassi e confronta il margine prima di inviare una nuova offerta per un lavoro edile.",
    "category": "Commerciale",
    "tags": [
      "guida generale",
      "preventivo edile scaduto",
      "validità preventivo",
      "margine commessa"
    ],
    "publishedAt": "2026-12-23",
    "readTime": 12,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/preventivo-edile-scaduto-verifica-costi-margine.jpg"
  },
  {
    "id": "eic-20261222-ordine-fornitore-riduzione-conferma",
    "slug": "modificare-ordine-fornitore-quantita-conferma",
    "title": "Ordine al fornitore: cosa controllare prima di ridurre le quantità",
    "excerpt": "Il cantiere richiede 42 pezzi, ma ne risultano ancora 60 ordinati? Distingui la variante, la modifica inviata e le quantità confermate dal fornitore.",
    "category": "Gestione Cantieri",
    "tags": [
      "guida generale",
      "ordine fornitore edilizia",
      "modifica ordine fornitore",
      "conferma quantità"
    ],
    "publishedAt": "2026-12-22",
    "readTime": 12,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/modificare-ordine-fornitore-quantita-conferma.jpg"
  },
  {
    "id": "eic-20261221-scelte-cliente-finiture",
    "slug": "scadenze-scelte-cliente-finiture-ordine-cantiere",
    "title": "Scelte del cliente in cantiere: quando confermare le finiture",
    "excerpt": "Calcola a ritroso la data utile per approvare una finitura: dalla posa al controllo della consegna e all’ordine, con un esempio in giorni di lavoro.",
    "category": "Gestione Cantieri",
    "tags": [
      "guida generale",
      "scelte del cliente",
      "finiture cantiere",
      "pianificazione commessa"
    ],
    "publishedAt": "2026-12-22",
    "readTime": 11,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/scadenze-scelte-cliente-finiture-ordine-cantiere.jpg"
  },
  {
    "id": "eic-20261220-fatture-rate-xml",
    "slug": "fatture-rate-scadenze-importazione-xml-gestionale-edile",
    "publishedAt": "2026-12-20",
    "readTime": 12,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/fatture-rate-scadenze-importazione-xml-gestionale-edile.jpg",
    "title": "Fatture a rate nel gestionale edile: come verificare le scadenze dopo l’importazione XML",
    "excerpt": "Confronta le rate dell’XML con lo scadenzario, verifica l’incasso parziale e controlla che il residuo appaia nel mese giusto. Con un esempio riproducibile.",
    "category": "Finanza",
    "tags": [
      "guida al gestionale",
      "importazione fatture XML",
      "scadenzario",
      "fatture a rate"
    ]
  },
  {
    "id": "eic-20261220-capacita-commerciale-squadre",
    "slug": "capacita-squadre-nuove-commesse-budget-pubblicita",
    "title": "Quante nuove commesse puoi avviare prima di aumentare la pubblicità?",
    "excerpt": "Conta i giorni-squadra che puoi davvero usare, gli impegni già presi e lo spazio per sopralluoghi e preventivi. Un esempio per decidere se aumentare il budget.",
    "category": "Gestione Cantieri",
    "tags": [
      "guida generale",
      "capacità squadre edili",
      "nuove commesse",
      "budget pubblicitario"
    ],
    "publishedAt": "2026-12-20",
    "readTime": 11,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/capacita-squadre-nuove-commesse-budget-pubblicita.jpg"
  },
  {
    "id": "eic-20261219-listino-fornitori-unita-qa",
    "slug": "importare-listino-fornitori-gestionale-edile-unita-misura",
    "title": "Importare il listino fornitori nel gestionale edile: la prova sulle unità di misura",
    "excerpt": "Un prezzo per scatola non è un prezzo al metro quadrato. Prova con un listino fittizio come il gestionale conserva unità, costo e versione tra preventivo e ordine.",
    "category": "Digitalizzazione",
    "tags": [
      "importare listino fornitori",
      "gestionale edile",
      "unità di misura",
      "preventivi edilizia"
    ],
    "readTime": 11,
    "coverImage": "/blog/covers/importare-listino-fornitori-gestionale-edile-unita-misura.jpg",
    "publishedAt": "2026-12-19",
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    }
  },
  {
    "id": "eic-20261219-reso-materiale-fornitore-qa",
    "slug": "reso-materiale-fornitore-commessa-gestionale-edile",
    "title": "Reso parziale al fornitore: cosa controllare nel gestionale edile",
    "excerpt": "Sei pezzi partono dal cantiere, quattro sono accettati. Prova come il gestionale separa quantità, credito del fornitore e costo della commessa.",
    "category": "Digitalizzazione",
    "tags": [
      "reso materiale fornitore",
      "gestionale edile",
      "gestione commesse edili",
      "controllo costi di cantiere"
    ],
    "readTime": 11,
    "coverImage": "/blog/covers/reso-materiale-fornitore-commessa-gestionale-edile.jpg",
    "publishedAt": "2026-12-19",
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    }
  },
  {
    "id": "eic-20261218-rapportino-offline-qa",
    "slug": "rapportino-offline-gestionale-edile-test-sincronizzazione",
    "title": "Rapportino offline nel gestionale edile: come verificare la sincronizzazione",
    "excerpt": "Un rapportino compilato senza rete è davvero arrivato? Prova salvataggio, sincronizzazione e controllo delle ore con due utenti e una commessa fittizia.",
    "category": "Digitalizzazione",
    "tags": [
      "rapportino di cantiere offline",
      "gestionale edile",
      "sincronizzazione ore cantiere",
      "test software edile"
    ],
    "readTime": 11,
    "coverImage": "/blog/covers/rapportino-offline-gestionale-edile-test-sincronizzazione.jpg",
    "publishedAt": "2026-12-18",
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    }
  },
  {
    "id": "eic-20261218-chiusura-commessa",
    "slug": "chiudere-commessa-edile-costi-tardivi-gestionale",
    "title": "Come chiudere una commessa edile quando mancano ancora dei costi",
    "excerpt": "Lavori finiti, ma manca una fattura? Distingui costi confermati, stime e scadenze. Prova la chiusura di commessa con un caso da 48.000 euro.",
    "category": "Digitalizzazione",
    "tags": [
      "chiusura commessa edile",
      "consuntivo di commessa",
      "costi di cantiere",
      "gestionale edile"
    ],
    "readTime": 11,
    "coverImage": "/blog/covers/chiudere-commessa-edile-costi-tardivi-gestionale.jpg",
    "publishedAt": "2026-12-18",
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    }
  },
  {
    "id": "eic-20261215-cambio-costo-orario",
    "slug": "cambio-costo-orario-manodopera-gestionale-edile",
    "title": "Costo orario di cantiere: come provare il cambio di tariffa nel gestionale edile",
    "excerpt": "Prova un gestionale edile con due tariffe, un rapportino tardivo e due commesse. Controlla che ore, decorrenza e costi effettivi tornino.",
    "category": "Digitalizzazione",
    "tags": [
      "costo orario manodopera",
      "costo cantiere",
      "gestionale edile",
      "rapportini"
    ],
    "readTime": 10,
    "coverImage": "/blog/covers/cambio-costo-orario-manodopera-gestionale-edile.jpg",
    "publishedAt": "2026-12-17",
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    }
  },
  {
    "id": "eic-20261214-prova-permessi",
    "slug": "permessi-gestionale-edile-prova-ruoli-commesse",
    "title": "Permessi in un gestionale edile: la prova con tre ruoli e due commesse",
    "excerpt": "Prova i permessi di un gestionale edile con capocantiere, tecnico e amministrazione: due commesse fittizie, un rapportino e un cambio di squadra.",
    "category": "Digitalizzazione",
    "tags": [
      "permessi gestionale edile",
      "ruoli e commesse",
      "test software gestionale"
    ],
    "readTime": 10,
    "coverImage": "/blog/covers/permessi-gestionale-edile-prova-ruoli-commesse.jpg",
    "publishedAt": "2026-12-14",
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    }
  },
  {
    "id": "eic-20261213-esportare-dati",
    "slug": "esportare-dati-gestionale-edile-test-commessa",
    "title": "Esportare i dati da un gestionale edile: la prova su una commessa",
    "excerpt": "Verifica l’export di una commessa prima di scegliere un gestionale edile: ricostruisci fatture, incassi e allegati fuori dall’account.",
    "category": "Digitalizzazione",
    "tags": [
      "esportazione dati gestionale edile",
      "archivio commessa",
      "test software gestionale"
    ],
    "readTime": 10,
    "coverImage": "/blog/covers/esportare-dati-gestionale-edile-test-commessa.jpg",
    "publishedAt": "2026-12-13",
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    }
  },
  {
    "id": "eic-20261212-riconciliare-acquisti",
    "slug": "riconciliare-ordine-ddt-fattura-fornitore",
    "title": "Come testare un gestionale edile con due consegne parziali",
    "excerpt": "Collauda un gestionale edile con due DDT, due fatture e un pagamento. Verifica costi, quantità residue e quanto resta da pagare.",
    "category": "Gestione Cantieri",
    "tags": [
      "test gestionale edile",
      "consegne parziali",
      "costi commessa"
    ],
    "readTime": 11,
    "coverImage": "/blog/covers/riconciliare-ordine-ddt-fattura-fornitore.jpg",
    "publishedAt": "2026-12-12",
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    }
  },
  {
    "id": "seo-20261117-varianti",
    "slug": "registro-varianti-cantiere-versioni-costi",
    "title": "Registro varianti di cantiere: versioni, quantità e costi",
    "excerpt": "Organizza le varianti di cantiere: versione di partenza, quantità, prezzi, costi e documenti. Esempio illustrativo e scheda CSV compilabile.",
    "category": "Gestione Cantieri",
    "tags": [
      "registro varianti cantiere",
      "costi commessa",
      "versioni preventivo"
    ],
    "publishedAt": "2026-11-17",
    "readTime": 12,
    "coverImage": "/blog/covers/registro-varianti-cantiere-versioni-costi.jpg",
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    }
  },
  {
    "id": "seo-20261116-ore-paghe",
    "slug": "controllo-ore-cantiere-prima-paghe",
    "title": "Controllo ore di cantiere prima delle paghe: metodo e scheda",
    "excerpt": "Controlla ore di cantiere, presenze e riepilogo paghe: fonti, anomalie, esempio e scheda CSV per preparare il confronto con il consulente.",
    "category": "HR & Personale",
    "tags": [
      "controllo ore cantiere",
      "presenze",
      "paghe",
      "Cassa Edile"
    ],
    "publishedAt": "2026-11-16",
    "readTime": 12,
    "coverImage": "/blog/covers/controllo-ore-cantiere-prima-paghe.jpg",
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    }
  },
  {
    "id": "seo-20261116-richieste-preventivi",
    "slug": "gestione-richieste-preventivi-edilizia-2027",
    "title": "Gestione richieste e preventivi edilizi: il processo da preparare per il 2027",
    "excerpt": "Organizza richieste, sopralluoghi e preventivi per il 2027: scheda minima, responsabili, versioni delle offerte e passaggio alla commessa.",
    "category": "Commerciale",
    "tags": [
      "gestione richieste",
      "preventivi edilizi",
      "CRM",
      "2027"
    ],
    "publishedAt": "2026-11-16",
    "readTime": 12,
    "coverImage": "/blog/covers/gestione-richieste-preventivi-edilizia-2027.jpg",
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    }
  },
  {
    "id": "t1",
    "slug": "modello-preventivo-edile",
    "title": "Modello Preventivo Edile: il Fac Simile che Chiude i Lavori",
    "excerpt": "Il preventivo scritto bene chiude il lavoro. Quello scritto male lo chiude al concorrente. Fac simile di preventivo edile sezione per sezione, con esempi.",
    "category": "Commerciale",
    "tags": [
      "modello preventivo edile",
      "fac simile preventivo",
      "preventivi edilizia",
      "documenti impresa edile"
    ],
    "publishedAt": "2026-07-25",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/modello-preventivo-edile.jpg"
  },
  {
    "id": "t2",
    "slug": "contratto-subappalto-edile-fac-simile",
    "title": "Contratto Subappalto Edile: Fac Simile e Clausole Chiave",
    "excerpt": "Ogni clausola del contratto di subappalto sono soldi che non perdi in contenzioso: oggetto, DURC, penali, risoluzione. Fac simile commentato voce per voce.",
    "category": "Normativa",
    "tags": [
      "contratto subappalto edile",
      "fac simile subappalto",
      "subappalto edilizia",
      "clausole contratto appalto",
      "modello contratto subappalto",
      "contratto subappalto tra imprese edili",
      "reverse charge subappalto",
      "responsabilità solidale appalti"
    ],
    "publishedAt": "2026-07-25",
    "updatedAt": "2026-08-03",
    "readTime": 16,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/contratto-subappalto-edile-fac-simile.jpg"
  },
  {
    "id": "t3",
    "slug": "software-gestione-cantieri-gratis",
    "title": "Software Gestione Cantieri Gratis: Dove Regge, Dove Cede",
    "excerpt": "Il gratis va benissimo, finché regge. Cosa fai davvero con Excel, Trello e chat, dove si rompe con più cantieri e quanto ti costa in ore ogni settimana.",
    "category": "Digitalizzazione",
    "tags": [
      "software gestione cantieri gratis",
      "gestionale edilizia gratuito",
      "excel cantieri",
      "strumenti gratuiti edilizia"
    ],
    "publishedAt": "2026-07-25",
    "readTime": 7,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/software-gestione-cantieri-gratis.jpg"
  },
  {
    "id": "t4",
    "slug": "app-gestione-cantieri-gratis",
    "title": "App Gestione Cantieri Gratis: Dove Arrivano Davvero",
    "excerpt": "Le app gratuite registrano tutto e non collegano niente: ore, SAL e DDT restano in chat. Il confronto onesto con un'app di cantiere vera, numeri alla mano.",
    "category": "Digitalizzazione",
    "tags": [
      "app gestione cantieri gratis",
      "app cantiere",
      "app edilizia gratuita",
      "gestione cantiere da smartphone"
    ],
    "publishedAt": "2026-07-25",
    "readTime": 6,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/app-gestione-cantieri-gratis.jpg"
  },
  {
    "id": "t5",
    "slug": "computo-metrico-gratis",
    "title": "Computo Metrico Gratis: Strumenti Veri e Punti di Rottura",
    "excerpt": "Computo metrico gratis con foglio di calcolo e prezzario regionale: come impostarlo bene e i tre punti esatti dove il gratis si rompe e ti costa margine.",
    "category": "Digitalizzazione",
    "tags": [
      "computo metrico gratis",
      "prezzari regionali",
      "template computo metrico",
      "computo metrico excel"
    ],
    "publishedAt": "2026-07-25",
    "readTime": 7,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/computo-metrico-gratis.jpg"
  },
  {
    "id": "t6",
    "slug": "gestionale-edilizia-opinioni",
    "title": "Gestionale Edilizia Opinioni: Cosa Raccontano i Titolari",
    "excerpt": "Chi lo usa non fa più la bolletta di ore il venerdì. Chi lo molla cita avviamento e assistenza. Le opinioni vere delle imprese sui gestionali edilizia.",
    "category": "Digitalizzazione",
    "tags": [
      "gestionale edilizia opinioni",
      "recensioni gestionale edile",
      "scegliere gestionale edilizia",
      "software edilizia recensioni"
    ],
    "publishedAt": "2026-07-25",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/gestionale-edilizia-opinioni.jpg"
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
    "coverImage": "/blog/covers/incentivi-digitalizzazione-edilizia-2026.jpg"
  },
  {
    "id": "n1",
    "slug": "reverse-charge-edilizia",
    "title": "Reverse charge edilizia: quando si applica e come fatturare",
    "excerpt": "Fattura di subappalto con IVA esposta? Sanzioni da 250 € al 90% dell'imposta. Quando scatta il reverse charge, le diciture esatte, gli errori da evitare.",
    "category": "Finanza",
    "tags": [
      "reverse charge",
      "IVA edilizia",
      "subappalto",
      "fatturazione edilizia"
    ],
    "publishedAt": "2026-07-25",
    "readTime": 10,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/reverse-charge-edilizia.jpg"
  },
  {
    "id": "n2",
    "slug": "registro-presenze-cantiere-obbligatorio",
    "title": "Registro presenze cantiere obbligatorio: cosa dice la legge",
    "excerpt": "Badge, LUL e congruità: tre norme ti obbligano a registrare le presenze in cantiere. Cosa chiede l'ispettore, le sanzioni e come tenere tutto in digitale.",
    "category": "Normativa",
    "tags": [
      "presenze cantiere",
      "tessera di riconoscimento",
      "congruità manodopera",
      "D.Lgs 81/08"
    ],
    "publishedAt": "2026-07-25",
    "readTime": 7,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/registro-presenze-cantiere-obbligatorio.jpg"
  },
  {
    "id": "n3",
    "slug": "pos-piano-operativo-sicurezza-fac-simile",
    "video": {
      "youtubeId": "7ERyfY8sPKY",
      "duration": "PT5M3S",
      "uploadedAt": "2026-11-04T08:21:09+01:00"
    },
    "title": "POS piano operativo di sicurezza: guida e fac simile",
    "excerpt": "Il POS è il primo documento che l'ispettore chiede: chi deve redigerlo, i 10 capitoli dell'Allegato XV, le sanzioni e come evitare il piano fotocopia.",
    "category": "Normativa",
    "tags": [
      "POS",
      "sicurezza cantiere",
      "D.Lgs 81/08",
      "Allegato XV"
    ],
    "updatedAt": "2026-11-04",
    "publishedAt": "2026-07-25",
    "readTime": 9,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/pos-piano-operativo-sicurezza-fac-simile.jpg"
  },
  {
    "id": "n4",
    "slug": "prezzario-regionale-edilizia",
    "video": {
      "youtubeId": "QttCZYmALfk",
      "duration": "PT4M50S",
      "uploadedAt": "2026-11-04T08:21:09+01:00"
    },
    "title": "Prezzario regionale edilizia: cos'è e come si usa davvero",
    "excerpt": "Prezzario regionale edilizia: leggi voci e inclusioni, verifica l’edizione e confronta i prezzi di riferimento con i costi reali del cantiere.",
    "category": "Normativa",
    "tags": [
      "prezzario regionale",
      "computo metrico",
      "preventivi",
      "appalti pubblici"
    ],
    "updatedAt": "2026-11-04",
    "publishedAt": "2026-07-25",
    "readTime": 7,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/prezzario-regionale-edilizia.jpg"
  },
  {
    "id": "n5",
    "slug": "cartello-di-cantiere-obbligatorio",
    "updatedAt": "2026-11-04",
    "video": {
      "youtubeId": "tHdqM_ncn50",
      "duration": "PT3M32S",
      "uploadedAt": "2026-11-04T07:59:52+01:00"
    },
    "title": "Cartello di cantiere: cosa scrivere, quando serve, sanzioni",
    "excerpt": "Cartello di cantiere obbligatorio anche con CILA e SCIA? Cosa deve contenere, modello di testo pronto, dimensioni, chi risponde e sanzioni.",
    "category": "Normativa",
    "tags": [
      "cartello di cantiere",
      "DPR 380/2001",
      "permesso di costruire",
      "adempimenti cantiere"
    ],
    "publishedAt": "2026-07-25",
    "readTime": 6,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/cartello-di-cantiere-obbligatorio.jpg"
  },
  {
    "id": "n6",
    "slug": "notifica-preliminare-cantiere",
    "video": {
      "youtubeId": "MjlWZJTEZRA",
      "duration": "PT4M11S",
      "uploadedAt": "2026-11-04T08:21:09+01:00"
    },
    "title": "Notifica preliminare: quando serve e come inviarla",
    "excerpt": "Notifica preliminare: quando è dovuta, chi la trasmette, destinatari, ricevuta e aggiornamenti da verificare prima di iniziare il cantiere.",
    "category": "Normativa",
    "tags": [
      "notifica preliminare",
      "art. 99 D.Lgs 81/08",
      "apertura cantiere",
      "adempimenti cantiere"
    ],
    "publishedAt": "2026-07-25",
    "updatedAt": "2026-11-04",
    "readTime": 7,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/notifica-preliminare-cantiere.jpg"
  },
  {
    "id": "n7",
    "slug": "libretto-delle-misure",
    "title": "Libretto delle misure: cos'è e come si compila in cantiere",
    "excerpt": "Una misura non firmata è una quantità che non ti pagano: come si compila il libretto delle misure, chi lo firma, le riserve e il collegamento con i SAL.",
    "category": "Normativa",
    "tags": [
      "libretto delle misure",
      "contabilità lavori",
      "SAL",
      "direzione lavori"
    ],
    "publishedAt": "2026-07-25",
    "readTime": 6,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/libretto-delle-misure.jpg"
  },
  {
    "id": "n8",
    "slug": "split-payment-lavori-pubblici",
    "title": "Split payment lavori pubblici: guida per imprese edili",
    "excerpt": "Con lo split payment incassi solo l'imponibile: la PA versa l'IVA all'Erario. Quando si applica, quando prevale il reverse charge, come difendere la cassa.",
    "category": "Finanza",
    "tags": [
      "split payment",
      "IVA edilizia",
      "appalti pubblici",
      "liquidità"
    ],
    "publishedAt": "2026-07-25",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/split-payment-lavori-pubblici.jpg"
  },
  {
    "id": "c1",
    "slug": "migliori-software-gestionali-edilizia-confronto",
    "title": "Miglior gestionale edilizia 2027: confronto e prova pratica",
    "excerpt": "Scegli il gestionale edilizia per il 2027: confronto con fonti ufficiali, criteri, scheda scaricabile e prova dal preventivo al margine.",
    "category": "Digitalizzazione",
    "tags": [
      "gestionale imprese edili",
      "confronto gestionali edilizia",
      "software edilizia",
      "gestione commesse"
    ],
    "publishedAt": "2026-07-25",
    "updatedAt": "2026-12-01",
    "readTime": 18,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/migliori-software-gestionali-edilizia-confronto.jpg"
  },
  {
    "id": "d1",
    "slug": "edilizia-in-cloud-vs-teamsystem-construction",
    "title": "Passare da TeamSystem a Edilizia in Cloud: cosa verificare",
    "excerpt": "Guida al passaggio da TeamSystem: anagrafiche, commesse aperte, computi PriMus, fatture e costi. I controlli da fare prima di decidere la migrazione.",
    "category": "Digitalizzazione",
    "tags": [
      "teamsystem construction",
      "alternativa teamsystem edilizia",
      "migrazione gestionale edile",
      "software gestione commesse"
    ],
    "publishedAt": "2026-07-25",
    "updatedAt": "2026-10-30",
    "readTime": 7,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/edilizia-in-cloud-vs-teamsystem-construction.jpg"
  },
  {
    "id": "d2",
    "slug": "edilizia-in-cloud-vs-planradar",
    "title": "Edilizia in Cloud vs PlanRadar: differenze e fonti 2026",
    "excerpt": "PlanRadar documenta difetti, ispezioni e planimetrie; Edilizia in Cloud segue l’impresa dal preventivo alla fattura. Confronto con fonti ufficiali.",
    "category": "Digitalizzazione",
    "tags": [
      "planradar alternativa italiana",
      "software ispezioni cantiere",
      "gestionale edilizia",
      "confronto software edilizia"
    ],
    "publishedAt": "2026-07-25",
    "updatedAt": "2026-10-30",
    "readTime": 9,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/edilizia-in-cloud-vs-planradar.jpg"
  },
  {
    "id": "d3",
    "slug": "edilizia-in-cloud-vs-dylog-edilizia",
    "title": "Edilizia in Cloud vs Dylog Edilizia: cosa cambia davvero",
    "excerpt": "Dylog dichiara contabilità fino ai dichiarativi e conservazione sostitutiva; Edilizia in Cloud lavora su cantiere e commessa. Confronto con fonti.",
    "category": "Digitalizzazione",
    "tags": [
      "dylog edilizia alternativa",
      "gestionale edile cloud",
      "software gestione cantiere",
      "confronto gestionali edilizia"
    ],
    "publishedAt": "2026-07-25",
    "updatedAt": "2026-10-30",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/edilizia-in-cloud-vs-dylog-edilizia.jpg"
  },
  {
    "id": "d4",
    "slug": "edilizia-in-cloud-vs-pillar",
    "title": "Edilizia in Cloud vs Pillar: funzioni e differenze",
    "excerpt": "Pillar ed Edilizia in Cloud a confronto su WhatsApp, AI, preventivi, DDT, SAL, SDI, DURC e sicurezza. Punti di forza e fonti ufficiali, ottobre 2026.",
    "category": "Digitalizzazione",
    "tags": [
      "edilizia in cloud vs pillar",
      "alternativa a Pillar",
      "confronto gestionali edilizia",
      "gestione commesse"
    ],
    "publishedAt": "2026-07-25",
    "updatedAt": "2026-10-30",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/edilizia-in-cloud-vs-pillar.jpg"
  },
  {
    "id": "p1",
    "slug": "chi-gestisce-i-numeri-impresa-edile",
    "video": {
      "youtubeId": "M6qECgflApQ",
      "duration": "PT6M12S",
      "uploadedAt": "2026-11-03T20:20:00+01:00"
    },
    "title": "Chi controlla davvero i numeri della tua impresa edile?",
    "excerpt": "Il commercialista chiude i bilanci, non controlla i margini a cantieri aperti. I 4 numeri che ti servono ogni settimana e come tenerli da solo.",
    "category": "Finanza",
    "tags": [
      "controllo di gestione impresa edile",
      "chi gestisce i conti impresa edile",
      "margine commessa",
      "cassa impresa edile"
    ],
    "publishedAt": "2026-07-25",
    "readTime": 13,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/chi-gestisce-i-numeri-impresa-edile.jpg"
  },
  {
    "id": "p2",
    "slug": "excel-whatsapp-carta-gestione-impresa-edile",
    "title": "Excel, WhatsApp e carta: quanto costa all'impresa edile",
    "excerpt": "Excel e WhatsApp non sono il problema: il problema è che non si parlano. Il conto in ore e margine perso, con ipotesi dichiarate e prudenti.",
    "category": "Digitalizzazione",
    "tags": [
      "gestire impresa edile con Excel",
      "WhatsApp cantiere organizzazione",
      "excel cantieri",
      "organizzazione impresa edile"
    ],
    "publishedAt": "2026-07-25",
    "readTime": 12,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/excel-whatsapp-carta-gestione-impresa-edile.jpg"
  },
  {
    "id": "sept-2026-rapportino",
    "slug": "rapportino-di-cantiere-app-e-modello",
    "title": "Rapportino di Cantiere: App e Modello Gratis",
    "excerpt": "Cosa deve contenere, un modello da copiare, e come farlo in 2 minuti dal telefono con foto, ore e firma. Senza ricopiare niente la sera.",
    "category": "Gestione Cantieri",
    "tags": [
      "rapportino cantiere",
      "giornale lavori",
      "app cantiere",
      "gestione cantieri"
    ],
    "publishedAt": "2026-09-05",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/rapportino-di-cantiere-app-e-modello.jpg"
  },
  {
    "id": "sept-2026-pmi",
    "slug": "gestionale-cantiere-piccola-impresa-edile",
    "title": "Gestionale piccole imprese edili: guida 2027",
    "excerpt": "Scegli il gestionale per una piccola impresa edile nel 2027: ruoli, dati e prove pratiche con 3, 10 o 20 persone e più cantieri.",
    "category": "Digitalizzazione",
    "tags": [
      "gestionale piccole imprese edili",
      "gestionale edilizia 2027",
      "app cantiere"
    ],
    "publishedAt": "2026-09-05",
    "readTime": 12,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/gestionale-cantiere-piccola-impresa-edile.jpg",
    "updatedAt": "2026-12-01"
  },
  {
    "id": "sept-2026-ddt",
    "slug": "ddt-cantiere-digitale",
    "title": "DDT di Cantiere: Cos'è, Quando Serve e Come Farlo Digitale",
    "excerpt": "Cos'è il DDT in edilizia, quando è obbligatorio, cosa deve contenere e come gestirlo dal telefono: dal fornitore al cantiere fino al margine di commessa.",
    "category": "Gestione Cantieri",
    "tags": [
      "DDT cantiere",
      "documento di trasporto",
      "materiali cantiere",
      "magazzino cantiere",
      "margine di commessa"
    ],
    "publishedAt": "2026-09-07",
    "readTime": 9,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/ddt-cantiere-digitale.jpg"
  },
  {
    "id": "sept-2026-geometra",
    "slug": "gestionale-edilizia-per-geometra",
    "title": "Gestionale Edilizia per Geometra: Cosa Serve Davvero",
    "excerpt": "Cosa deve fare un gestionale edilizia per geometra: dal computo al preventivo, cantiere, SAL e fatture senza ricopiare. Quando basta lo studio e quando no.",
    "category": "Digitalizzazione",
    "tags": [
      "gestionale edilizia per geometra",
      "software geometra",
      "direzione lavori",
      "computo metrico",
      "gestionale impresa edile"
    ],
    "publishedAt": "2026-09-07",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/gestionale-edilizia-per-geometra.jpg"
  },
  {
    "id": "sept-2026-computo-software",
    "slug": "software-computo-metrico",
    "title": "Software Computo Metrico: Quale Scegliere nel 2026",
    "excerpt": "Software tecnico, Excel o gestionale con computo integrato? Cosa deve fare un software per computo metrico, quanto costa e quando diventa preventivo.",
    "category": "Digitalizzazione",
    "tags": [
      "software computo metrico",
      "computo metrico estimativo",
      "prezzario",
      "preventivo edile",
      "gestionale edilizia"
    ],
    "publishedAt": "2026-09-07",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/software-computo-metrico.jpg"
  },
  {
    "id": "oct-2026-squadre",
    "slug": "gestione-squadre-cantiere",
    "video": {
      "youtubeId": "WQ8tMo-TjHk",
      "duration": "PT3M33S",
      "uploadedAt": "2026-11-11T09:45:33+01:00",
      "title": "Alle 7:30 ti chiamano tutti: oggi dove andiamo?",
      "poster": "/images/marketing/guide/03-squadre-cantieri.webp"
    },
    "title": "Gestione Squadre di Cantiere: Chi Va Dove, Ogni Mattina",
    "excerpt": "Come pianificare le squadre di cantiere: chi va dove ogni mattina, il piano settimanale, subappaltatori sullo stesso piano, presenze e numeri da guardare.",
    "category": "Gestione Cantieri",
    "tags": [
      "gestione squadre cantiere",
      "pianificazione squadre",
      "capocantiere",
      "più cantieri",
      "presenze cantiere"
    ],
    "publishedAt": "2026-09-07",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/gestione-squadre-cantiere.jpg"
  },
  {
    "id": "1",
    "slug": "ridurre-costi-cantieri-edili",
    "title": "Come Ridurre i Costi nei Cantieri Edili del 20%",
    "excerpt": "Scopri 7 strategie pratiche per ridurre i costi operativi del tuo cantiere del 20-35% con la digitalizzazione: ore, materiali, sprechi e cash flow.",
    "category": "Gestione Cantieri",
    "tags": [
      "costi cantiere",
      "digitalizzazione edilizia",
      "risparmio",
      "gestione cantieri"
    ],
    "publishedAt": "2025-07-31",
    "updatedAt": "2026-07-10",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/ridurre-costi-cantieri-edili.jpg"
  },
  {
    "id": "2",
    "slug": "gestione-cantieri-digitale",
    "title": "Gestione Cantieri 2026: Dalla Carta al Cloud",
    "excerpt": "La guida per portare la gestione dei cantieri edili dalla carta al cloud: avanzamento lavori, commesse, costi e documenti sotto controllo nel 2026.",
    "category": "Gestione Cantieri",
    "tags": [
      "gestione cantieri",
      "cloud edilizia",
      "software cantiere",
      "avanzamento lavori"
    ],
    "publishedAt": "2025-08-10",
    "updatedAt": "2026-07-10",
    "readTime": 10,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/gestione-cantieri-digitale.jpg"
  },
  {
    "id": "5",
    "slug": "analisi-margini-imprese-edili",
    "title": "Margini di cantiere 2027: dal preventivo al consuntivo",
    "excerpt": "Controlla i margini di cantiere nel 2027 con budget, costi registrati e costo a finire. Esempio numerico e scheda di verifica.",
    "category": "Finanza",
    "tags": [
      "margini cantiere",
      "controllo commesse 2027",
      "costo a finire"
    ],
    "publishedAt": "2025-09-09",
    "updatedAt": "2026-12-01",
    "readTime": 12,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/analisi-margini-imprese-edili.jpg"
  },
  {
    "id": "6",
    "slug": "marketing-digitale-imprese-edili",
    "title": "Marketing Digitale per Imprese Edili",
    "excerpt": "Il 78% di chi cerca un'impresa edile parte da Google. Scopri le strategie di marketing digitale per l'edilizia: Google My Business, recensioni e campagne.",
    "category": "Marketing",
    "tags": [
      "marketing edilizia",
      "clienti edilizia",
      "google my business edilizia",
      "lead generation costruzioni"
    ],
    "publishedAt": "2025-09-19",
    "updatedAt": "2026-01-15",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/marketing-digitale-imprese-edili.jpg"
  },
  {
    "id": "8",
    "slug": "digitalizzare-impresa-edile",
    "title": "Come Digitalizzare la Tua Impresa Edile in 30 Giorni",
    "excerpt": "Roadmap testata per portare la tua impresa edile dal cartaceo al digitale in 30 giorni: cosa fare settimana per settimana, senza bloccare il lavoro.",
    "category": "Digitalizzazione",
    "tags": [
      "digitalizzazione impresa edile",
      "trasformazione digitale edilizia",
      "piano digitale",
      "software edilizia"
    ],
    "publishedAt": "2025-10-09",
    "updatedAt": "2026-01-28",
    "readTime": 9,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/digitalizzare-impresa-edile.jpg"
  },
  {
    "id": "9",
    "slug": "come-organizzare-cantiere-edile",
    "title": "Come preparare un cantiere edile in 5 fasi",
    "excerpt": "Il metodo in 5 fasi per organizzare un cantiere edile: budget, cronoprogramma, squadre, subappalti, materiali, varianti e chiusura. Con checklist.",
    "category": "Gestione Cantieri",
    "tags": [
      "organizzare cantiere edile",
      "gestione cantieri",
      "cronoprogramma cantiere",
      "apertura cantiere",
      "impresa edile",
      "margini cantiere"
    ],
    "publishedAt": "2025-10-19",
    "updatedAt": "2026-12-25",
    "readTime": 14,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/come-organizzare-cantiere-edile.jpg"
  },
  {
    "id": "10",
    "slug": "documentazione-obbligatoria-cantiere-2025",
    "title": "Documentazione Obbligatoria Cantiere 2026",
    "excerpt": "Tutti i documenti obbligatori in cantiere nel 2026: POS, DURC, notifica preliminare, DDT e certificazioni, con le sanzioni da evitare.",
    "category": "Normativa",
    "tags": [
      "documentazione cantiere 2026",
      "POS cantiere",
      "DURC",
      "normativa edilizia"
    ],
    "publishedAt": "2025-10-29",
    "updatedAt": "2026-07-10",
    "readTime": 11,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/documentazione-obbligatoria-cantiere-2025.jpg"
  },
  {
    "id": "11",
    "slug": "come-fare-preventivo-edilizia",
    "title": "Come Fare un Preventivo Edilizia Professionale",
    "excerpt": "Come fare un preventivo edilizia che vince i lavori e protegge i margini: metodo in 5 passi per imprese edili che vogliono smettere di perdere il 12-18%.",
    "category": "Commerciale",
    "tags": [
      "preventivo edilizia",
      "computo metrico",
      "margini edilizia",
      "come fare preventivo"
    ],
    "publishedAt": "2025-11-08",
    "updatedAt": "2026-07-10",
    "readTime": 11,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/come-fare-preventivo-edilizia.jpg"
  },
  {
    "id": "12",
    "slug": "alternativa-excel-cantieri",
    "title": "Alternativa a Excel per Cantieri",
    "excerpt": "Usi Excel per gestire i cantieri? Ti costa più di quanto pensi. Confronto Excel vs gestionale di cantiere nel 2026, con i numeri reali e i prezzi pubblici.",
    "category": "Gestione Cantieri",
    "tags": [
      "alternativa excel cantieri",
      "contabilità cantiere excel",
      "gestionale edilizia cloud",
      "software cantieri",
      "digitalizzazione edilizia"
    ],
    "publishedAt": "2025-11-18",
    "updatedAt": "2026-09-07",
    "readTime": 11,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/alternativa-excel-cantieri.jpg"
  },
  {
    "id": "13",
    "slug": "sal-cantiere-come-funziona",
    "title": "SAL Cantiere: Cos'è, Come si Fa e Come Automatizzarlo",
    "excerpt": "Guida allo Stato Avanzamento Lavori: come si calcola, cosa deve contenere, come si certifica e come automatizzarlo con un gestionale edile.",
    "category": "Gestione Cantieri",
    "tags": [
      "SAL cantiere",
      "stato avanzamento lavori",
      "gestione cantieri",
      "software edilizia"
    ],
    "publishedAt": "2025-11-28",
    "updatedAt": "2026-07-10",
    "readTime": 9,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/sal-cantiere-come-funziona.jpg"
  },
  {
    "id": "14",
    "slug": "durc-edilizia-guida-completa",
    "title": "DURC Edilizia 2026: Guida Completa per Imprese Edili",
    "excerpt": "DURC per imprese edili: cos'è, quando serve, come si richiede online, quanto dura, come controllare quello dei subappaltatori e cosa fare se è irregolare.",
    "category": "Gestione Cantieri",
    "tags": [
      "DURC edilizia",
      "DURC online",
      "DURC subappaltatori",
      "regolarità contributiva",
      "appalti edilizia",
      "gestione documenti"
    ],
    "publishedAt": "2025-12-08",
    "updatedAt": "2026-09-07",
    "readTime": 11,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/durc-edilizia-guida-completa.jpg"
  },
  {
    "id": "15",
    "slug": "giornale-dei-lavori-cantiere",
    "title": "Giornale dei Lavori: Esempio Compilato, Modello e Obblighi",
    "excerpt": "Quando il giornale dei lavori è obbligatorio, anche nei privati con strutture, chi lo compila, un esempio compilato e un modello da copiare.",
    "category": "Gestione Cantieri",
    "tags": [
      "giornale dei lavori",
      "documentazione cantiere",
      "appalti edilizia",
      "direttore lavori"
    ],
    "publishedAt": "2025-12-18",
    "updatedAt": "2026-10-18",
    "readTime": 9,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/giornale-dei-lavori-cantiere.jpg"
  },
  {
    "id": "16",
    "slug": "subappalto-edilizia-guida",
    "video": {
      "youtubeId": "ASAF7jA5q5c",
      "duration": "PT5M12S",
      "uploadedAt": "2026-11-04T07:59:52+01:00"
    },
    "title": "Subappalto in Edilizia",
    "excerpt": "Guida completa al subappalto in edilizia: limiti normativi dopo il nuovo Codice Appalti, obblighi documentali, pagamento diretto e responsabilità solidale.",
    "category": "Finanza",
    "tags": [
      "subappalto edilizia",
      "codice appalti",
      "gestione subappaltatori",
      "appalti pubblici"
    ],
    "publishedAt": "2025-12-28",
    "updatedAt": "2026-11-04",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/subappalto-edilizia-guida.jpg"
  },
  {
    "id": "17",
    "slug": "acquisire-clienti-impresa-edile",
    "title": "Come Acquisire Clienti per Impresa Edile",
    "excerpt": "Il 73% delle imprese edili trova clienti solo col passaparola. 7 strategie per acquisirne di nuovi: recensioni Google, preventivi, partnership.",
    "category": "Commerciale",
    "tags": [
      "acquisire clienti edilizia",
      "commerciale impresa edile",
      "preventivi edilizia",
      "marketing cantieri"
    ],
    "publishedAt": "2026-01-06",
    "updatedAt": "2026-04-08",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/acquisire-clienti-impresa-edile.jpg"
  },
  {
    "id": "18",
    "slug": "gestione-operai-cantiere-presenze-ore",
    "video": {
      "youtubeId": "WSyvIxBP8Vc",
      "duration": "PT3M43S",
      "uploadedAt": "2026-11-11T09:41:48+01:00",
      "title": "Quanto costa davvero un’ora del tuo operaio?",
      "poster": "/images/marketing/guide/01-costo-orario.webp"
    },
    "title": "Gestione Operai in Cantiere: Presenze, Ore e Paghe nel 2026",
    "excerpt": "Come gestire le presenze degli operai edili, tracciare le ore per cantiere, collegare le ore alle buste paga e rispettare il CCNL edilizia.",
    "category": "HR & Personale",
    "tags": [
      "gestione operai edilizia",
      "presenze cantiere",
      "CCNL edilizia",
      "ore lavoro cantiere",
      "timbratura GPS",
      "maggiorazioni CCNL",
      "rapportino cantiere",
      "costo manodopera"
    ],
    "publishedAt": "2026-01-09",
    "updatedAt": "2026-08-03",
    "readTime": 15,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/gestione-operai-cantiere-presenze-ore.jpg"
  },
  {
    "id": "19",
    "slug": "sito-web-impresa-edile-guida",
    "title": "Sito Web per Impresa Edile",
    "excerpt": "L'87% dei committenti cerca online l'impresa prima di chiamarla. Guida per creare un sito web edile efficace: cosa contenere, SEO e come generare contatti.",
    "category": "Marketing",
    "tags": [
      "sito web impresa edile",
      "marketing edilizia",
      "SEO impresa edile",
      "acquisire clienti online"
    ],
    "publishedAt": "2026-01-12",
    "updatedAt": "2026-04-08",
    "readTime": 9,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/sito-web-impresa-edile-guida.jpg"
  },
  {
    "id": "20",
    "slug": "digitalizzazione-impresa-edile-passo-passo",
    "title": "Digitalizzare l'Impresa Edile nel 2026",
    "excerpt": "Come digitalizzare un'impresa edile in modo ordinato e senza buttare soldi: da dove iniziare, quali strumenti scegliere e come formare il team.",
    "category": "Digitalizzazione",
    "tags": [
      "digitalizzazione edilizia",
      "trasformazione digitale impresa edile",
      "software edilizia",
      "innovazione cantieri"
    ],
    "publishedAt": "2026-01-15",
    "updatedAt": "2026-04-08",
    "readTime": 10,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/digitalizzazione-impresa-edile-passo-passo.jpg"
  },
  {
    "id": "21",
    "slug": "computo-metrico-estimativo-guida",
    "video": {
      "youtubeId": "gZdxOaz_YBc",
      "duration": "PT5M3S",
      "uploadedAt": "2026-11-04T07:59:52+01:00"
    },
    "title": "Computo Metrico Estimativo: Guida Completa 2026",
    "excerpt": "Computo metrico estimativo per imprese edili: struttura, prezzari regionali, esempi numerici, errori da evitare e come compilarlo velocemente.",
    "category": "Gestione Cantieri",
    "tags": [
      "computo metrico",
      "preventivo edile",
      "prezzario",
      "cme",
      "software edilizia",
      "prezzario regionale",
      "misurazioni edili"
    ],
    "updatedAt": "2026-11-04",
    "publishedAt": "2026-01-18",
    "readTime": 14,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Co-fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/computo-metrico-estimativo-guida.jpg"
  },
  {
    "id": "22",
    "slug": "bim-edilizia-guida-pratica",
    "title": "BIM in Edilizia: Cos'è, Obblighi e Come Iniziare nel 2026",
    "excerpt": "BIM per imprese edili: obblighi negli appalti pubblici, vantaggi concreti e come iniziare passo dopo passo senza stravolgere l'azienda.",
    "category": "Digitalizzazione",
    "tags": [
      "BIM",
      "building information modeling",
      "digitalizzazione edilizia",
      "DM 560",
      "software BIM"
    ],
    "updatedAt": "2026-07-10",
    "publishedAt": "2026-01-21",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Co-fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/bim-edilizia-guida-pratica.jpg"
  },
  {
    "id": "23",
    "slug": "cassa-edile-come-funziona",
    "video": {
      "youtubeId": "UMUwmQ2DiDc",
      "duration": "PT5M6S",
      "uploadedAt": "2026-11-04T07:59:52+01:00"
    },
    "title": "Cassa Edile: come funziona, quanto costa e cosa paga",
    "excerpt": "Come funziona la Cassa Edile: chi deve iscriversi, quanto costa all'impresa, cosa paga agli operai (ferie, gratifica, APE), legame con DURC e congruità.",
    "category": "HR & Personale",
    "tags": [
      "cassa edile",
      "CCNL edilizia",
      "contributi edili",
      "CNCE",
      "busta paga operai"
    ],
    "publishedAt": "2026-01-24",
    "readTime": 23,
    "updatedAt": "2026-12-11",
    "author": {
      "name": "Florin Andriciuc",
      "role": "Co-fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/cassa-edile-come-funziona.jpg"
  },
  {
    "id": "24",
    "slug": "appalti-pubblici-edilizia-guida",
    "title": "Come Partecipare agli Appalti Pubblici in Edilizia",
    "excerpt": "Come partecipare alle gare d'appalto pubbliche in edilizia: requisiti SOA, DURC, gare telematiche, ribasso d'asta e come organizzarsi.",
    "category": "Commerciale",
    "tags": [
      "appalti pubblici edilizia",
      "gare d'appalto",
      "SOA",
      "DURC",
      "codice appalti",
      "portale ANAC"
    ],
    "updatedAt": "2026-07-10",
    "publishedAt": "2026-01-27",
    "readTime": 10,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Co-fondatore di Edilizia in Cloud",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/appalti-pubblici-edilizia-guida.jpg"
  },
  {
    "id": "25",
    "slug": "sicurezza-cantieri-dlgs-81",
    "title": "Sicurezza Cantieri: il D.Lgs 81/2008 per le Imprese",
    "excerpt": "Guida pratica al D.Lgs 81/2008 per le imprese edili: obblighi del datore di lavoro, figure della sicurezza, DVR, PSC e POS, con le sanzioni da evitare.",
    "category": "Normativa",
    "tags": [
      "sicurezza cantieri",
      "D.Lgs 81/2008",
      "DVR",
      "POS cantiere",
      "PSC",
      "sicurezza lavoro edilizia"
    ],
    "publishedAt": "2026-01-30",
    "updatedAt": "2026-07-04",
    "readTime": 10,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/sicurezza-cantieri-dlgs-81.jpg"
  },
  {
    "id": "26",
    "slug": "ccnl-edilizia-guida",
    "title": "CCNL Edilizia Industria 2024-2026",
    "excerpt": "Tutto sul CCNL Edilizia Industria 2024-2026: livelli, scatti, aumenti, orari, ferie, Cassa Edile e quanto costa davvero un operaio edile per l'impresa.",
    "category": "HR & Personale",
    "tags": [
      "CCNL edilizia",
      "contratto collettivo edilizia",
      "costo operaio edile",
      "livelli CCNL",
      "retribuzione edilizia"
    ],
    "publishedAt": "2026-02-02",
    "updatedAt": "2026-07-10",
    "readTime": 11,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/ccnl-edilizia-guida.jpg"
  },
  {
    "id": "27",
    "slug": "attestazione-soa-imprese-edili",
    "title": "Attestazione SOA per Imprese Edili",
    "excerpt": "Attestazione SOA per appalti oltre 150.000€: categorie OG/OS, requisiti di fatturato e personale, costi e tempi per ottenerla.",
    "category": "Normativa",
    "tags": [
      "attestazione SOA",
      "SOA imprese edili",
      "appalti pubblici qualificazione",
      "categorie OG OS",
      "qualificazione SOA"
    ],
    "publishedAt": "2026-02-05",
    "updatedAt": "2026-08-03",
    "readTime": 17,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/attestazione-soa-imprese-edili.jpg"
  },
  {
    "id": "28",
    "slug": "superbonus-imprese-edili-2026",
    "title": "Superbonus 2025-2026: Cosa Resta per le Imprese Edili",
    "excerpt": "Guida aggiornata al Superbonus 2025-2026 per le imprese edili: aliquote residue, cessione del credito, SAL e documentazione obbligatoria.",
    "category": "Normativa",
    "tags": [
      "superbonus 2026",
      "superbonus imprese edili",
      "bonus edilizi",
      "cessione credito",
      "ecobonus",
      "bonus ristrutturazione"
    ],
    "publishedAt": "2026-02-08",
    "updatedAt": "2026-07-10",
    "readTime": 10,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/superbonus-imprese-edili-2026.jpg"
  },
  {
    "id": "29",
    "slug": "gestione-liquidita-impresa-edile",
    "title": "Gestione della Liquidità per Imprese Edili",
    "excerpt": "La crisi di liquidità è la prima causa di fallimento in edilizia. Il ciclo finanziario del cantiere e come prevedere i flussi a 30-60-90 giorni.",
    "category": "Finanza",
    "tags": [
      "liquidità impresa edile",
      "gestione cassa cantiere",
      "flusso di cassa edilizia",
      "previsione finanziaria cantiere",
      "crisi liquidità impresa edile"
    ],
    "publishedAt": "2026-02-11",
    "updatedAt": "2026-07-10",
    "readTime": 13,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/gestione-liquidita-impresa-edile.jpg"
  },
  {
    "id": "30",
    "slug": "pnrr-edilizia-imprese-2026",
    "title": "PNRR per Imprese Edili 2025-2026",
    "excerpt": "PNRR per imprese edili: quali bandi sono ancora aperti, requisiti per partecipare e come gestire la rendicontazione senza perdere i pagamenti.",
    "category": "Normativa",
    "tags": [
      "PNRR edilizia",
      "bandi PNRR imprese edili",
      "appalti PNRR 2026",
      "rendicontazione PNRR",
      "PNRR costruzioni",
      "fondi europei edilizia"
    ],
    "publishedAt": "2026-02-14",
    "updatedAt": "2026-07-10",
    "readTime": 12,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/pnrr-edilizia-imprese-2026.jpg"
  },
  {
    "id": "31",
    "slug": "come-scegliere-software-gestionale-edilizia",
    "title": "Come scegliere un gestionale per imprese edili",
    "excerpt": "Requisiti, prova su una commessa e domande da fare ai fornitori: una guida per scegliere il gestionale edile con ufficio e squadra.",
    "category": "Digitalizzazione",
    "tags": [
      "come scegliere software gestionale edilizia",
      "software edilizia confronto",
      "gestionale impresa edile criteri",
      "ERP edilizia valutazione",
      "migliore software cantieri",
      "costo gestionale edilizia",
      "software verticale edilizia",
      "prova gratuita gestionale"
    ],
    "publishedAt": "2026-02-17",
    "updatedAt": "2026-12-03",
    "readTime": 19,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/come-scegliere-software-gestionale-edilizia.jpg"
  },
  {
    "id": "32",
    "slug": "gestione-subappaltatori-impresa-edile",
    "title": "Gestione Subappaltatori",
    "excerpt": "Gestione subappaltatori in edilizia: scelta, contratto, documenti, DURC e congruità, sicurezza, SAL e pagamenti, responsabilità solidale. Con checklist.",
    "category": "Gestione Cantieri",
    "tags": [
      "gestione subappaltatori",
      "subappalto edilizia",
      "contratto subappalto",
      "DURC subappaltatori",
      "responsabilità solidale subappalto",
      "pagamenti subappaltatori",
      "qualifica fornitori cantiere"
    ],
    "publishedAt": "2026-02-20",
    "updatedAt": "2026-09-07",
    "readTime": 13,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/gestione-subappaltatori-impresa-edile.jpg"
  },
  {
    "id": "33",
    "slug": "cassa-impresa-edile-non-torna",
    "title": "Ho Fatturato ma Non Ho Soldi",
    "excerpt": "Cantieri aperti e fatture emesse, ma il conto resta in tensione? Perché ricavi e liquidità non coincidono e come riprendere il controllo della cassa.",
    "category": "Finanza",
    "tags": [
      "cassa impresa edile",
      "liquidità edilizia",
      "cash flow cantiere",
      "SAL cantiere",
      "margini cantiere"
    ],
    "publishedAt": "2026-02-23",
    "updatedAt": "2026-04-28",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/cassa-impresa-edile-non-torna.jpg"
  },
  {
    "id": "34",
    "slug": "trovare-operai-edili-qualificati",
    "title": "Come Trovare Operai Edili Qualificati e Affidabili",
    "excerpt": "La manodopera manca, ma il problema non è solo assumere: è misurare produttività, presenze, formazione, costi reali e affidabilità di ogni operaio.",
    "category": "HR & Personale",
    "tags": [
      "trovare operai edili",
      "gestione operai",
      "presenze cantiere",
      "produttività operai",
      "costo operaio edile"
    ],
    "publishedAt": "2026-02-26",
    "updatedAt": "2026-04-28",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/trovare-operai-edili-qualificati.jpg"
  },
  {
    "id": "35",
    "slug": "passaparola-impresa-edile-non-basta",
    "title": "Il Passaparola Non Basta Più",
    "excerpt": "Se i clienti arrivano solo da conoscenze, non hai un sistema commerciale. Come rendere prevedibili contatti, preventivi e cantieri.",
    "category": "Marketing",
    "tags": [
      "clienti impresa edile",
      "marketing edilizia",
      "passaparola impresa edile",
      "lead edilizia",
      "preventivi edilizia"
    ],
    "publishedAt": "2026-03-01",
    "updatedAt": "2026-04-28",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/passaparola-impresa-edile-non-basta.jpg"
  },
  {
    "id": "36",
    "slug": "gestire-piu-cantieri-contemporaneamente",
    "title": "Come Gestire Più Cantieri Contemporaneamente",
    "excerpt": "Tre cantieri aperti, materiali in ritardo, squadre da coordinare e clienti che chiamano: il caos nasce quando tutto vive nella testa del titolare.",
    "category": "Gestione Cantieri",
    "tags": [
      "gestire più cantieri",
      "organizzazione cantieri",
      "avanzamento lavori",
      "diario cantiere",
      "pianificazione cantiere"
    ],
    "publishedAt": "2026-03-04",
    "updatedAt": "2026-04-28",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/gestire-piu-cantieri-contemporaneamente.jpg"
  },
  {
    "id": "37",
    "slug": "burocrazia-impresa-edile-scadenze-documenti",
    "title": "Burocrazia Edile: Non Dimenticare DURC, POS e Scadenze",
    "excerpt": "La burocrazia non fa rumore finché blocca un cantiere. Scopri quali scadenze controllare e come trasformarle in un processo automatico.",
    "category": "Normativa",
    "tags": [
      "burocrazia edilizia",
      "documenti cantiere",
      "DURC scadenza",
      "POS cantiere",
      "scadenze impresa edile"
    ],
    "publishedAt": "2026-03-07",
    "updatedAt": "2026-04-28",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/burocrazia-impresa-edile-scadenze-documenti.jpg"
  },
  {
    "id": "38",
    "slug": "delegare-impresa-edile-senza-perdere-controllo",
    "title": "Come Delegare in un'Impresa Edile Senza Perdere il Controllo",
    "excerpt": "Se ogni decisione passa da te, non hai un'azienda: hai un lavoro molto pesante. La delega funziona solo con procedure, ruoli e numeri visibili.",
    "category": "Digitalizzazione",
    "tags": [
      "delegare impresa edile",
      "organizzare azienda edile",
      "procedure cantiere",
      "titolare impresa edile",
      "gestione team edile"
    ],
    "publishedAt": "2026-03-10",
    "updatedAt": "2026-04-28",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/delegare-impresa-edile-senza-perdere-controllo.jpg"
  },
  {
    "id": "39",
    "slug": "preventivi-edili-non-si-chiudono",
    "video": {
      "youtubeId": "M_Y1KmGh5w8",
      "duration": "PT3M30S",
      "uploadedAt": "2026-11-11T09:45:14+01:00",
      "title": "Ti chiede il 10% di sconto. Quanto margine regali?",
      "poster": "/images/marketing/guide/02-sconto-margine.webp"
    },
    "title": "Perché i Preventivi Edili Non Si Chiudono",
    "excerpt": "Fai sopralluoghi, calcoli, invii preventivi e poi il cliente sparisce? Il problema spesso non è il prezzo, ma processo, valore e follow-up.",
    "category": "Commerciale",
    "tags": [
      "preventivi edili",
      "chiudere preventivi",
      "preventivo impresa edile",
      "follow up preventivo",
      "vendita edilizia"
    ],
    "publishedAt": "2026-03-13",
    "updatedAt": "2026-04-28",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/preventivi-edili-non-si-chiudono.jpg"
  },
  {
    "id": "40",
    "slug": "segnali-crisi-impresa-edile",
    "title": "Segnali di Crisi in un'Impresa Edile",
    "excerpt": "La crisi non arriva all'improvviso: lascia segnali su margini, cassa, clienti, costi fissi e crediti scaduti. Il punto è vederli in tempo.",
    "category": "Finanza",
    "tags": [
      "crisi impresa edile",
      "segnali crisi aziendale",
      "margini edilizia",
      "crediti scaduti edilizia",
      "salute aziendale"
    ],
    "publishedAt": "2026-03-16",
    "updatedAt": "2026-04-28",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/segnali-crisi-impresa-edile.jpg"
  },
  {
    "id": "42",
    "slug": "aumentare-vendite-impresa-edile",
    "title": "Come Aumentare le Vendite di un'Impresa Edile",
    "excerpt": "Più vendite non significa fare più sconti. Scopri come aumentare il tasso di chiusura con preventivi migliori, follow-up e controllo del margine.",
    "category": "Commerciale",
    "tags": [
      "aumentare vendite impresa edile",
      "vendere lavori edili",
      "chiudere preventivi edilizia",
      "commerciale edilizia",
      "margine preventivi"
    ],
    "publishedAt": "2026-03-22",
    "updatedAt": "2026-04-28",
    "readTime": 10,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/aumentare-vendite-impresa-edile.jpg"
  },
  {
    "id": "44",
    "slug": "richieste-preventivo-ristrutturazione-online",
    "title": "Richieste di Preventivo Ristrutturazione",
    "excerpt": "Le richieste online per ristrutturazioni sono preziose solo se vengono qualificate, seguite e trasformate in sopralluoghi con un processo chiaro.",
    "category": "Marketing",
    "tags": [
      "richieste preventivo ristrutturazione",
      "lead ristrutturazioni",
      "clienti ristrutturazione",
      "preventivo ristrutturazione",
      "marketing ristrutturazioni"
    ],
    "publishedAt": "2026-03-28",
    "updatedAt": "2026-04-28",
    "readTime": 10,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/richieste-preventivo-ristrutturazione-online.jpg"
  },
  {
    "id": "45",
    "slug": "google-ads-impresa-edile-errori-budget",
    "title": "Da Google Ads alla commessa: fonte ed esiti nel CRM",
    "excerpt": "Dal contatto alla commessa: registra fonte, stato della richiesta e passaggi commerciali. Criteri per verificare il percorso nel CRM senza confondere clic e contratti.",
    "category": "Marketing",
    "tags": [
      "Google Ads impresa edile",
      "pubblicità edilizia",
      "campagne Google edilizia",
      "lead edilizia Google Ads",
      "budget marketing edilizia"
    ],
    "publishedAt": "2026-03-31",
    "updatedAt": "2026-11-18",
    "readTime": 10,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/google-ads-impresa-edile-errori-budget.jpg"
  },
  {
    "id": "46",
    "slug": "crm-edilizia-gestire-lead-preventivi-follow-up",
    "video": {
      "youtubeId": "78fLWl_57mI",
      "duration": "PT3M50S",
      "uploadedAt": "2026-11-11T09:45:33+01:00",
      "title": "Sopralluogo, preventivo… poi il cliente sparisce",
      "poster": "/images/marketing/guide/04-cliente-sparisce.webp"
    },
    "title": "CRM per Edilizia: Gestire Lead, Preventivi e Follow-up",
    "excerpt": "Un CRM per edilizia serve a non perdere contatti, sopralluoghi e preventivi. Ecco il flusso che ogni impresa edile dovrebbe avere.",
    "category": "Commerciale",
    "tags": [
      "CRM edilizia",
      "gestione lead edilizia",
      "follow up preventivi",
      "pipeline commerciale edilizia",
      "clienti impresa edile"
    ],
    "publishedAt": "2026-04-03",
    "updatedAt": "2026-04-28",
    "readTime": 10,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/crm-edilizia-gestire-lead-preventivi-follow-up.jpg"
  },
  {
    "id": "47",
    "slug": "come-trovare-clienti-serramentisti",
    "title": "Come Trovare Clienti per Serramentisti",
    "excerpt": "Una guida pratica per aziende di serramenti che vogliono più richieste qualificate, meno preventivi persi e una pipeline commerciale misurabile.",
    "category": "Marketing",
    "tags": [
      "come trovare clienti serramentisti",
      "marketing serramentisti",
      "clienti serramenti",
      "lead infissi",
      "vendere serramenti"
    ],
    "publishedAt": "2026-04-06",
    "updatedAt": "2026-04-28",
    "readTime": 10,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/come-trovare-clienti-serramentisti.jpg"
  },
  {
    "id": "48",
    "slug": "come-trovare-clienti-rifacimento-tetti",
    "title": "Come Trovare Clienti per il Rifacimento Tetti",
    "excerpt": "Strategia SEO e commerciale per imprese che fanno tetti, coperture, lattoneria, isolamento e impermeabilizzazioni.",
    "category": "Marketing",
    "tags": [
      "clienti rifacimento tetti",
      "marketing coperture",
      "lead tetti",
      "preventivo rifacimento tetto",
      "impresa tetti"
    ],
    "publishedAt": "2026-04-09",
    "updatedAt": "2026-04-28",
    "readTime": 10,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/come-trovare-clienti-rifacimento-tetti.jpg"
  },
  {
    "id": "49",
    "slug": "come-trovare-clienti-fotovoltaico",
    "title": "Come Trovare Clienti per Aziende Fotovoltaiche",
    "excerpt": "Per installatori fotovoltaici: come generare richieste qualificate, spiegare il ritorno economico e trasformare lead in contratti firmati.",
    "category": "Marketing",
    "tags": [
      "clienti fotovoltaico",
      "lead fotovoltaico",
      "marketing fotovoltaico",
      "vendere impianti fotovoltaici",
      "installatori fotovoltaico"
    ],
    "publishedAt": "2026-04-12",
    "updatedAt": "2026-04-28",
    "readTime": 10,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/come-trovare-clienti-fotovoltaico.jpg"
  },
  {
    "id": "50",
    "slug": "sistema-fatturazione-aziende-edili",
    "title": "Sistema di Fatturazione per Aziende Edili",
    "excerpt": "Come scegliere e organizzare un sistema di fatturazione per imprese edili, serramentisti, installatori e aziende di ristrutturazione.",
    "category": "Finanza",
    "tags": [
      "sistema fatturazione aziende edili",
      "fatturazione edilizia",
      "SAL fatture",
      "fattura elettronica edilizia",
      "gestionale fatture edilizia"
    ],
    "publishedAt": "2026-04-15",
    "updatedAt": "2026-04-28",
    "readTime": 10,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/sistema-fatturazione-aziende-edili.jpg"
  },
  {
    "id": "51",
    "slug": "fattura-corretta-serramentisti",
    "title": "Fattura Corretta per Serramentisti",
    "excerpt": "Guida pratica per serramentisti: come organizzare fatture, acconti, saldo, posa in opera, varianti e documentazione senza perdere margine.",
    "category": "Finanza",
    "tags": [
      "fattura corretta serramentisti",
      "fatturazione serramenti",
      "fattura infissi",
      "IVA serramenti",
      "acconto serramenti"
    ],
    "publishedAt": "2026-04-18",
    "updatedAt": "2026-04-28",
    "readTime": 10,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/fattura-corretta-serramentisti.jpg"
  },
  {
    "id": "52",
    "slug": "preventivo-rifacimento-tetto-come-farlo",
    "title": "Preventivo Rifacimento Tetto",
    "excerpt": "Cosa deve contenere un preventivo per rifacimento tetto: sopralluogo, materiali, sicurezza, ponteggi, varianti e SAL.",
    "category": "Commerciale",
    "tags": [
      "preventivo rifacimento tetto",
      "costo rifacimento tetto",
      "preventivo tetto",
      "azienda coperture",
      "margine tetti"
    ],
    "publishedAt": "2026-04-21",
    "updatedAt": "2026-04-28",
    "readTime": 10,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/preventivo-rifacimento-tetto-come-farlo.jpg"
  },
  {
    "id": "53",
    "slug": "seo-locale-impresa-edile",
    "title": "SEO Locale per Imprese Edili",
    "excerpt": "Guida SEO locale per imprese edili, serramentisti, tetti, impiantisti e ristrutturatori che lavorano su province e città specifiche.",
    "category": "Marketing",
    "tags": [
      "SEO locale impresa edile",
      "farsi trovare su Google edilizia",
      "marketing locale edilizia",
      "Google Business edilizia",
      "clienti edili zona"
    ],
    "publishedAt": "2026-04-24",
    "updatedAt": "2026-04-28",
    "readTime": 10,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/seo-locale-impresa-edile.jpg"
  },
  {
    "id": "54",
    "slug": "recupero-crediti-impresa-edile-fatture-scadute",
    "title": "Recupero Crediti per Imprese Edili",
    "excerpt": "Come prevenire e gestire fatture scadute in edilizia: scadenziario, solleciti, SAL, condizioni di pagamento e controllo cassa.",
    "category": "Finanza",
    "tags": [
      "recupero crediti impresa edile",
      "fatture scadute edilizia",
      "solleciti pagamento edilizia",
      "crediti clienti edilizia",
      "cassa impresa edile"
    ],
    "publishedAt": "2026-04-27",
    "updatedAt": "2026-04-28",
    "readTime": 10,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/recupero-crediti-impresa-edile-fatture-scadute.jpg"
  },
  {
    "id": "55",
    "slug": "intelligenza-artificiale-edilizia-2026",
    "title": "AI nel gestionale edile: guida pratica per il 2027",
    "excerpt": "AI nel gestionale edile nel 2027: rapportini, documenti e margini con esempi pratici, controlli umani e limiti da conoscere.",
    "category": "Digitalizzazione",
    "tags": [
      "AI gestionale edilizia",
      "intelligenza artificiale edilizia 2027",
      "rapportini AI"
    ],
    "publishedAt": "2026-05-22",
    "updatedAt": "2026-12-01",
    "readTime": 12,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/ai-gestionale-edile-2027.jpg"
  },
  {
    "id": "56",
    "slug": "ai-analisi-margini-cantiere",
    "title": "AI per Margini di Cantiere: Smetti di Perdere Soldi",
    "excerpt": "L'80% delle imprese edili scopre i margini reali a cantiere chiuso. L'AI li calcola in tempo reale. Caso studio: -18.400€ salvati in 8 settimane.",
    "category": "Digitalizzazione",
    "tags": [
      "margini-cantiere",
      "ai-edilizia",
      "controllo-gestione",
      "caso-studio"
    ],
    "publishedAt": "2026-05-22",
    "updatedAt": "2026-05-22",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/ai-analisi-margini-cantiere.jpg"
  },
  {
    "id": "59",
    "slug": "quanto-costa-gestionale-impresa-edile",
    "title": "Quanto costa un gestionale edilizia nel 2027?",
    "excerpt": "Calcola il costo del gestionale edilizia nel 2027: canone, avvio, utenti, formazione e migrazione. Esempio e scheda scaricabile.",
    "category": "Digitalizzazione",
    "tags": [
      "costo gestionale edilizia",
      "gestionale edilizia 2027",
      "costo totale software"
    ],
    "publishedAt": "2026-06-11",
    "updatedAt": "2026-12-01",
    "readTime": 12,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/costo-gestionale-edilizia-2027.jpg"
  },
  {
    "id": "60",
    "slug": "patente-a-crediti-edilizia-guida",
    "title": "Patente a Crediti in Edilizia: Come Funziona e Sanzioni",
    "excerpt": "Patente a crediti in edilizia: come si ottiene, come si perdono e recuperano i punti, chi è esonerato e cosa rischia chi lavora sotto soglia.",
    "category": "Normativa",
    "tags": [
      "patente a crediti",
      "sicurezza cantieri",
      "D.Lgs 81/2008",
      "normativa edilizia"
    ],
    "publishedAt": "2026-06-11",
    "updatedAt": "2026-08-03",
    "readTime": 16,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/patente-a-crediti-edilizia-guida.jpg"
  },
  {
    "id": "61",
    "slug": "durc-congruita-manodopera-soglie",
    "title": "DURC di Congruità: Soglie Manodopera e Come Rispettarle",
    "excerpt": "DURC di congruità: soglie di manodopera del DM 143/2021 per lavori pubblici e privati sopra 70.000€, verifica CNCE e come monitorarle in corso d'opera.",
    "category": "Normativa",
    "tags": [
      "congruità manodopera",
      "DURC",
      "CNCE Edilconnect",
      "cassa edile",
      "lavori pubblici",
      "DM 143/2021",
      "incidenza manodopera",
      "soglie congruità"
    ],
    "publishedAt": "2026-06-11",
    "updatedAt": "2026-08-03",
    "readTime": 15,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/durc-congruita-manodopera-soglie.jpg"
  },
  {
    "id": "62",
    "slug": "cila-scia-permesso-di-costruire-differenze",
    "title": "CILA, SCIA o Permesso di Costruire: le Differenze",
    "excerpt": "Quale titolo abilitativo serve per il tuo cantiere? Differenze tra CILA, SCIA e permesso di costruire: quando si usano, costi, tempi e sanzioni.",
    "category": "Normativa",
    "tags": [
      "CILA",
      "SCIA",
      "permesso di costruire",
      "titoli abilitativi",
      "normativa edilizia"
    ],
    "publishedAt": "2026-07-10",
    "readTime": 9,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/cila-scia-permesso-di-costruire-differenze.jpg"
  },
  {
    "id": "63",
    "slug": "contabilita-di-cantiere-guida",
    "video": {
      "youtubeId": "ENWw_3JKV8c",
      "duration": "PT5M59S",
      "uploadedAt": "2026-11-04T08:14:15+01:00"
    },
    "title": "Contabilità di Cantiere: la Guida Completa 2026",
    "excerpt": "Come funziona la contabilità di cantiere: libretto misure, SAL, contabilità industriale per commessa e strumenti per controllare i costi in tempo reale.",
    "category": "Finanza",
    "tags": [
      "contabilità di cantiere",
      "contabilità industriale",
      "SAL",
      "controllo costi",
      "commessa",
      "costo orario operaio",
      "costi indiretti",
      "lavori in corso",
      "margine di commessa"
    ],
    "publishedAt": "2026-07-10",
    "updatedAt": "2026-11-04",
    "readTime": 17,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/contabilita-di-cantiere-guida.jpg"
  },
  {
    "id": "64",
    "slug": "ritenuta-di-garanzia-appalti-come-funziona",
    "video": {
      "youtubeId": "K_3_WnrN5Uc",
      "duration": "PT4M14S",
      "uploadedAt": "2026-11-04T07:59:52+01:00"
    },
    "title": "Ritenuta a garanzia negli appalti: percentuale e svincolo",
    "excerpt": "Ritenuta di garanzia negli appalti pubblici e privati: percentuali, svincolo, clausola pronta da contratto, fideiussione sostitutiva e trattamento IVA.",
    "category": "Finanza",
    "tags": [
      "ritenuta di garanzia",
      "appalti",
      "SAL",
      "pagamenti",
      "collaudo",
      "fideiussione",
      "svincolo ritenute",
      "subappalto"
    ],
    "publishedAt": "2026-07-10",
    "updatedAt": "2026-11-04",
    "readTime": 14,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/ritenuta-di-garanzia-appalti-come-funziona.jpg"
  },
  {
    "id": "65",
    "slug": "report-avanzamento-cantiere-guida",
    "title": "Report Avanzamento Cantiere: Cosa Deve Contenere",
    "excerpt": "Come fare un report di avanzamento cantiere utile: i dati da includere, la frequenza giusta e come produrlo in automatico dai rapportini di campo.",
    "category": "Gestione Cantieri",
    "tags": [
      "report avanzamento cantiere",
      "avanzamento lavori",
      "rapportini",
      "controllo cantiere"
    ],
    "publishedAt": "2026-07-10",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/report-avanzamento-cantiere-guida.jpg"
  },
  {
    "id": "66",
    "slug": "nota-di-credito-edilizia-quando-come",
    "title": "Nota di Credito in Edilizia: Quando e Come Emetterla",
    "excerpt": "Nota di credito nei lavori edili: quando emetterla, come funziona con SAL, acconti e reverse charge, tempi per il recupero IVA ed errori da evitare.",
    "category": "Finanza",
    "tags": [
      "nota di credito",
      "fatturazione",
      "IVA",
      "SAL",
      "contabilità"
    ],
    "publishedAt": "2026-07-10",
    "readTime": 8,
    "author": {
      "name": "Florin Andriciuc",
      "role": "Founder",
      "avatar": FLO_AVATAR
    },
    "coverImage": "/blog/covers/nota-di-credito-edilizia-quando-come.jpg"
  }
];

export const categorieBlog = [...new Set(blogIndice.map((post) => post.category))] as string[];
