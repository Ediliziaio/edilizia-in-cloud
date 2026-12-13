import type { Riga, Settore, Modello } from "./modelliLavoro";
// Le descrizioni sono chiavi esplicite: riordinare i listini non cambia le ricette.
const schemi: [Settore, string, [string, Riga["regola"], number][]][] = [
  [
    "rst",
    "Appartamento · rinnovo superfici",
    [
      ["Rimozione di pavimento esistente e relativo massetto", "piano", 1],
      ["Trasporto e smaltimento macerie a discarica autorizzata", "piano", 1],
      ["Massetto autolivellante per posa pavimentazioni", "piano", 1],
      ["Fornitura e posa gres porcellanato 60x60 per pavimento", "piano", 1],
      ["Posa di battiscopa in gres o legno", "perimetro", 1],
      [
        "Stuccatura e carteggiatura preliminare delle superfici",
        "superfici",
        1,
      ],
      ["Applicazione di fondo fissativo isolante", "superfici", 1],
      [
        "Tinteggiatura di pareti e soffitti con idropittura traspirante",
        "superfici",
        1,
      ],
      ["Pulizia finale del cantiere e smontaggio ponteggi", "manuale", 1],
    ],
  ],
  [
    "rst",
    "Appartamento · finiture e impianti",
    [
      ["Massetto autolivellante per posa pavimentazioni", "piano", 1],
      ["Fornitura e posa gres porcellanato 60x60 per pavimento", "piano", 1],
      ["Posa di battiscopa in gres o legno", "perimetro", 1],
      ["Punto luce/comando completo di cavo, scatola e frutto", "manuale", 8],
      ["Punto presa 10/16 A completo di linea e frutto", "manuale", 16],
      ["Fornitura e posa quadro elettrico con differenziali", "manuale", 1],
      ["Certificazione di conformità impianto (DM 37/08)", "manuale", 1],
      ["Punto di adduzione e scarico acqua per sanitario", "manuale", 5],
      ["Fornitura e posa di radiatori in alluminio per elemento", "manuale", 4],
      ["Fornitura e posa porta interna tamburata in laminato", "manuale", 5],
      [
        "Rasatura a gesso di pareti e soffitti, finitura liscia",
        "superfici",
        1,
      ],
      ["Applicazione di fondo fissativo isolante", "superfici", 1],
      [
        "Tinteggiatura di pareti e soffitti con idropittura traspirante",
        "superfici",
        1,
      ],
      ["Pulizia finale del cantiere e smontaggio ponteggi", "manuale", 1],
    ],
  ],
  [
    "rst",
    "Villa · finiture di un piano",
    [
      ["Sottofondo alleggerito per passaggio impianti", "piano", 1],
      ["Massetto autolivellante per posa pavimentazioni", "piano", 1],
      ["Fornitura e posa parquet prefinito rovere", "piano", 1],
      ["Posa di battiscopa in gres o legno", "perimetro", 1],
      ["Punto luce/comando completo di cavo, scatola e frutto", "manuale", 10],
      ["Punto presa 10/16 A completo di linea e frutto", "manuale", 24],
      ["Fornitura e posa quadro elettrico con differenziali", "manuale", 1],
      ["Certificazione di conformità impianto (DM 37/08)", "manuale", 1],
      ["Fornitura e posa di radiatori in alluminio per elemento", "manuale", 6],
      ["Termostato ambiente cronotermostato wireless", "manuale", 1],
      ["Fornitura e posa porta interna tamburata in laminato", "manuale", 6],
      [
        "Rasatura a gesso di pareti e soffitti, finitura liscia",
        "superfici",
        1,
      ],
      ["Applicazione di fondo fissativo isolante", "superfici", 1],
      [
        "Tinteggiatura di pareti e soffitti con idropittura traspirante",
        "superfici",
        1,
      ],
      ["Pulizia finale del cantiere e smontaggio ponteggi", "manuale", 1],
    ],
  ],
  [
    "rst",
    "Camera · parquet e tinteggiatura",
    [
      ["Massetto autolivellante per posa pavimentazioni", "piano", 1],
      ["Fornitura e posa parquet prefinito rovere", "piano", 1],
      ["Posa di battiscopa in gres o legno", "perimetro", 1],
      [
        "Stuccatura e carteggiatura preliminare delle superfici",
        "superfici",
        1,
      ],
      ["Applicazione di fondo fissativo isolante", "superfici", 1],
      [
        "Tinteggiatura di pareti e soffitti con idropittura traspirante",
        "superfici",
        1,
      ],
    ],
  ],
  [
    "rst",
    "Disimpegno · porte e finiture",
    [
      ["Fornitura e posa porta interna tamburata in laminato", "manuale", 3],
      ["Sostituzione di soglie e davanzali interni", "manuale", 3],
      ["Stuccatura e carteggiatura preliminare delle superfici", "pareti", 1],
      ["Applicazione di fondo fissativo isolante", "pareti", 1],
      [
        "Tinteggiatura di pareti e soffitti con idropittura traspirante",
        "pareti",
        1,
      ],
    ],
  ],
  [
    "rst",
    "Parete divisoria",
    [
      ["Tramezzo in laterizio forato sp. 8 cm, posto in opera", "pareti", 1],
      ["Intonaco civile premiscelato per interni a base calce", "pareti", 1],
      ["Rasatura a gesso di pareti e soffitti, finitura liscia", "pareti", 1],
      ["Applicazione di fondo fissativo isolante", "pareti", 1],
      [
        "Tinteggiatura di pareti e soffitti con idropittura traspirante",
        "pareti",
        1,
      ],
    ],
  ],
  [
    "rst",
    "Ripristino intonaco interno",
    [
      ["Ripristino di intonaci ammalorati con rete portaintonaco", "pareti", 1],
      ["Rasatura a gesso di pareti e soffitti, finitura liscia", "pareti", 1],
      ["Applicazione di fondo fissativo isolante", "pareti", 1],
      [
        "Tinteggiatura di pareti e soffitti con idropittura traspirante",
        "pareti",
        1,
      ],
    ],
  ],
  [
    "rst",
    "Tinteggiatura pareti e soffitto",
    [
      [
        "Stuccatura e carteggiatura preliminare delle superfici",
        "superfici",
        1,
      ],
      ["Applicazione di fondo fissativo isolante", "superfici", 1],
      [
        "Tinteggiatura di pareti e soffitti con idropittura traspirante",
        "superfici",
        1,
      ],
    ],
  ],
  [
    "rst",
    "Facciata · ripristino e pittura",
    [
      ["Ripristino di intonaci ammalorati con rete portaintonaco", "pareti", 1],
      ["Tinteggiatura di facciata con pittura ai silicati", "pareti", 1],
    ],
  ],
  [
    "rst",
    "Terrazzo · massetto e guaina",
    [
      ["Sottofondo alleggerito per passaggio impianti", "piano", 1],
      ["Massetto autolivellante per posa pavimentazioni", "piano", 1],
      ["Impermeabilizzazione di balcone con guaina e ripristino", "piano", 1],
    ],
  ],
  [
    "rst",
    "Tracce e ripristini",
    [
      ["Formazione di tracce per impianti su muratura", "manuale", 10],
      ["Chiusura tracce e ripristino murario con malta", "manuale", 10],
      [
        "Ripristino di intonaci ammalorati con rete portaintonaco",
        "manuale",
        2,
      ],
    ],
  ],
  [
    "bgn",
    "Zona doccia a filo pavimento",
    [
      ["Punto di adduzione acqua calda/fredda per sanitario", "manuale", 1],
      [
        "Punto di scarico per sanitario (wc, bidet, lavabo, doccia)",
        "manuale",
        1,
      ],
      [
        "Impermeabilizzazione con guaina liquida e fasce di rinforzo",
        "piano",
        1,
      ],
      [
        "Fornitura e posa piatto doccia filo pavimento in resina/pietra",
        "manuale",
        1,
      ],
      ["Fornitura e posa box doccia in cristallo temperato 8 mm", "manuale", 1],
      [
        "Fornitura e posa colonna doccia termostatica con soffione",
        "manuale",
        1,
      ],
      [
        "Sigillature, silicone sanitario e pulizia finale del cantiere",
        "manuale",
        1,
      ],
    ],
  ],
  [
    "bgn",
    "Zona vasca",
    [
      ["Punto di adduzione acqua calda/fredda per sanitario", "manuale", 1],
      [
        "Punto di scarico per sanitario (wc, bidet, lavabo, doccia)",
        "manuale",
        1,
      ],
      [
        "Impermeabilizzazione con guaina liquida e fasce di rinforzo",
        "piano",
        1,
      ],
      ["Fornitura e posa vasca da bagno con telaio e pannello", "manuale", 1],
      ["Fornitura e posa gruppo doccia/vasca incasso", "manuale", 1],
      [
        "Sigillature, silicone sanitario e pulizia finale del cantiere",
        "manuale",
        1,
      ],
    ],
  ],
  [
    "bgn",
    "Sanitari sospesi e rubinetteria",
    [
      [
        "Rimozione di sanitari, rubinetteria e accessori esistenti",
        "manuale",
        1,
      ],
      [
        "Fornitura e posa cassetta di scarico a incasso per wc sospeso",
        "manuale",
        1,
      ],
      ["Fornitura e posa wc sospeso con sedile rallentato", "manuale", 1],
      ["Fornitura e posa bidet sospeso", "manuale", 1],
      ["Fornitura e posa miscelatore bidet", "manuale", 1],
      [
        "Sigillature, silicone sanitario e pulizia finale del cantiere",
        "manuale",
        1,
      ],
    ],
  ],
  [
    "bgn",
    "Mobile lavabo e specchio",
    [
      ["Punto di adduzione acqua calda/fredda per sanitario", "manuale", 1],
      [
        "Punto di scarico per sanitario (wc, bidet, lavabo, doccia)",
        "manuale",
        1,
      ],
      ["Punto luce/comando completo di cavo, scatola e frutto", "manuale", 1],
      ["Fornitura e posa specchio retroilluminato con presa", "manuale", 1],
      ["Fornitura e posa lavabo con mobile sospeso e specchio", "manuale", 1],
      ["Fornitura e posa miscelatore lavabo", "manuale", 1],
    ],
  ],
  [
    "bgn",
    "Rifacimento rivestimenti",
    [
      [
        "Demolizione di rivestimenti e pavimenti del bagno, compreso massetto",
        "rivestimento",
        1,
      ],
      ["Trasporto e smaltimento macerie a discarica autorizzata", "manuale", 1],
      [
        "Fornitura e posa rivestimento a parete fino a h 2,20 m",
        "rivestimento",
        1,
      ],
      [
        "Fornitura e posa profili, battiscopa e finiture angolari",
        "perimetro",
        1,
      ],
      [
        "Sigillature, silicone sanitario e pulizia finale del cantiere",
        "manuale",
        1,
      ],
      [
        "Tinteggiatura del soffitto e pareti non rivestite con idropittura",
        "piano",
        1,
      ],
    ],
  ],
  [
    "bgn",
    "Bagno di servizio",
    [
      ["Punto di adduzione acqua calda/fredda per sanitario", "manuale", 2],
      [
        "Punto di scarico per sanitario (wc, bidet, lavabo, doccia)",
        "manuale",
        2,
      ],
      [
        "Fornitura e posa cassetta di scarico a incasso per wc sospeso",
        "manuale",
        1,
      ],
      ["Punto luce/comando completo di cavo, scatola e frutto", "manuale", 1],
      ["Punto presa 10/16 A completo di linea e frutto", "manuale", 1],
      [
        "Massetto autolivellante con pendenze per piatto doccia a filo",
        "piano",
        1,
      ],
      ["Fornitura e posa pavimento in gres porcellanato 60x60", "piano", 1],
      ["Fornitura e posa wc sospeso con sedile rallentato", "manuale", 1],
      ["Fornitura e posa lavabo con mobile sospeso e specchio", "manuale", 1],
      ["Fornitura e posa miscelatore lavabo", "manuale", 1],
      [
        "Sigillature, silicone sanitario e pulizia finale del cantiere",
        "manuale",
        1,
      ],
      [
        "Tinteggiatura del soffitto e pareti non rivestite con idropittura",
        "piano",
        1,
      ],
    ],
  ],
  [
    "pav",
    "Pavimento in gres",
    [
      ["Rimozione pavimento esistente, compreso massetto", "piano", 1],
      ["Trasporto e smaltimento macerie a discarica autorizzata", "manuale", 1],
      ["Massetto autolivellante cementizio sp. 3-5 cm", "piano", 1],
      ["Fornitura e posa gres porcellanato 60x60", "piano", 1],
      ["Fornitura e posa battiscopa in gres", "perimetro", 1],
      ["Pulizia finale e protezione del pavimento posato", "manuale", 1],
    ],
  ],
  [
    "pav",
    "Gres grande formato",
    [
      ["Primer / promotore di adesione", "piano", 1],
      ["Rasatura di livellamento per posa", "piano", 1],
      ["Fornitura e posa grande formato (120x120 e oltre)", "piano", 1],
      ["Fornitura e posa profili e giunti di dilatazione", "perimetro", 1],
      ["Pulizia finale e protezione del pavimento posato", "manuale", 1],
    ],
  ],
  [
    "pav",
    "Parquet prefinito",
    [
      ["Rasatura di livellamento per posa", "piano", 1],
      ["Fornitura e posa parquet prefinito incollato", "piano", 1],
      ["Fornitura e posa battiscopa in legno", "perimetro", 1],
      ["Pulizia finale e protezione del pavimento posato", "manuale", 1],
    ],
  ],
  [
    "pav",
    "Parquet massello",
    [
      ["Massetto tradizionale sabbia-cemento", "piano", 1],
      ["Fornitura e posa parquet massello", "piano", 1],
      ["Fornitura e posa battiscopa in legno", "perimetro", 1],
      ["Pulizia finale e protezione del pavimento posato", "manuale", 1],
    ],
  ],
  [
    "pav",
    "Laminato flottante",
    [
      ["Rasatura di livellamento per posa", "piano", 1],
      ["Fornitura e posa laminato flottante con materassino", "piano", 1],
      ["Fornitura e posa battiscopa in legno", "perimetro", 1],
      ["Fornitura e posa soglie e raccordi", "manuale", 1],
      ["Pulizia finale e protezione del pavimento posato", "manuale", 1],
    ],
  ],
  [
    "pav",
    "Pavimentazione industriale in resina",
    [
      ["Sopralluogo, rilievo e verifica del sottofondo", "manuale", 1],
      ["Primer / promotore di adesione", "piano", 1],
      ["Resina epossidica/poliuretanica multistrato", "piano", 1],
      ["Finitura protettiva trasparente anti-usura", "piano", 1],
      ["Fornitura e posa profili e giunti di dilatazione", "perimetro", 1],
      ["Pulizia finale e protezione del pavimento posato", "manuale", 1],
    ],
  ],
  [
    "pav",
    "Microcemento a parete",
    [
      ["Primer / promotore di adesione", "pareti", 1],
      ["Microcemento a parete/pavimento (cicli completi)", "pareti", 1],
      ["Finitura protettiva trasparente anti-usura", "pareti", 1],
    ],
  ],
  [
    "pav",
    "Pavimento in marmo",
    [
      ["Massetto tradizionale sabbia-cemento", "piano", 1],
      ["Fornitura e posa marmo / granito lucidato", "piano", 1],
      ["Fornitura e posa soglie e raccordi", "manuale", 1],
      ["Pulizia finale e protezione del pavimento posato", "manuale", 1],
    ],
  ],
  [
    "pav",
    "Pavimento in pietra",
    [
      ["Massetto tradizionale sabbia-cemento", "piano", 1],
      ["Fornitura e posa pietra naturale", "piano", 1],
      ["Fornitura e posa soglie e raccordi", "manuale", 1],
      ["Pulizia finale e protezione del pavimento posato", "manuale", 1],
    ],
  ],
  [
    "pav",
    "Recupero pavimento lapideo",
    [
      ["Sopralluogo, rilievo e verifica del sottofondo", "manuale", 1],
      ["Levigatura e lucidatura in opera", "piano", 1],
      ["Pulizia finale e protezione del pavimento posato", "manuale", 1],
    ],
  ],
  [
    "pav",
    "Balcone impermeabilizzato",
    [
      ["Massetto tradizionale sabbia-cemento", "piano", 1],
      ["Impermeabilizzazione con guaina liquida", "piano", 1],
      ["Fasce di rinforzo su giunti e angoli", "perimetro", 1],
      ["Fornitura e posa gres porcellanato 60x60", "piano", 1],
      ["Fornitura e posa profili e giunti di dilatazione", "perimetro", 1],
      ["Pulizia finale e protezione del pavimento posato", "manuale", 1],
    ],
  ],
  [
    "tet",
    "Tetto in coppi · superficie di falda",
    [
      [
        "Allestimento cantiere, recinzioni e segnaletica di sicurezza",
        "manuale",
        1,
      ],
      ["Linea vita provvisoria e sistemi anticaduta di cantiere", "manuale", 1],
      [
        "Rimozione manto di copertura esistente (coppi/tegole/lastre)",
        "piano",
        1,
      ],
      ["Trasporto e smaltimento materiali a discarica autorizzata", "piano", 1],
      ["Membrana traspirante di sottotegola", "piano", 1],
      ["Fornitura e posa coppi/tegole portoghesi o marsigliesi", "piano", 1],
      ["Colmi, displuvi e pezzi speciali", "manuale", 10],
      ["Pulizia finale della copertura e del cantiere", "manuale", 1],
    ],
  ],
  [
    "tet",
    "Tetto in lamiera · superficie di falda",
    [
      [
        "Allestimento cantiere, recinzioni e segnaletica di sicurezza",
        "manuale",
        1,
      ],
      ["Linea vita provvisoria e sistemi anticaduta di cantiere", "manuale", 1],
      [
        "Rimozione manto di copertura esistente (coppi/tegole/lastre)",
        "piano",
        1,
      ],
      ["Trasporto e smaltimento materiali a discarica autorizzata", "piano", 1],
      ["Membrana traspirante di sottotegola", "piano", 1],
      ["Fornitura e posa lastre metalliche aggraffate", "piano", 1],
      ["Scossaline, converse e faldali a camini/pareti", "manuale", 10],
      ["Pulizia finale della copertura e del cantiere", "manuale", 1],
    ],
  ],
  [
    "tet",
    "Isolamento della falda",
    [
      [
        "Allestimento cantiere, recinzioni e segnaletica di sicurezza",
        "manuale",
        1,
      ],
      ["Linea vita provvisoria e sistemi anticaduta di cantiere", "manuale", 1],
      ["Freno/barriera al vapore", "piano", 1],
      [
        "Pannelli isolanti in fibra di legno/lana di roccia sp. 10 cm",
        "piano",
        1,
      ],
      ["Membrana traspirante di sottotegola", "piano", 1],
    ],
  ],
  [
    "tet",
    "Copertura piana bituminosa",
    [
      [
        "Allestimento cantiere, recinzioni e segnaletica di sicurezza",
        "manuale",
        1,
      ],
      ["Linea vita provvisoria e sistemi anticaduta di cantiere", "manuale", 1],
      ["Rimozione vecchia guaina/isolante e listellatura", "piano", 1],
      ["Trasporto e smaltimento materiali a discarica autorizzata", "piano", 1],
      ["Guaina bituminosa ardesiata a doppio strato", "piano", 1],
      ["Sigillature, raccordi e risvolti a parete", "perimetro", 1],
    ],
  ],
  [
    "tet",
    "Copertura piana sintetica",
    [
      [
        "Allestimento cantiere, recinzioni e segnaletica di sicurezza",
        "manuale",
        1,
      ],
      ["Linea vita provvisoria e sistemi anticaduta di cantiere", "manuale", 1],
      ["Rimozione vecchia guaina/isolante e listellatura", "piano", 1],
      ["Trasporto e smaltimento materiali a discarica autorizzata", "piano", 1],
      ["Membrana sintetica TPO/PVC per coperture piane", "piano", 1],
      ["Sigillature, raccordi e risvolti a parete", "perimetro", 1],
    ],
  ],
  [
    "tet",
    "Grondaie e pluviali",
    [
      [
        "Allestimento cantiere, recinzioni e segnaletica di sicurezza",
        "manuale",
        1,
      ],
      ["Linea vita provvisoria e sistemi anticaduta di cantiere", "manuale", 1],
      [
        "Rimozione lattoneria esistente (gronde, pluviali, scossaline)",
        "manuale",
        12,
      ],
      ["Fornitura e posa canali di gronda in alluminio/rame", "manuale", 9],
      ["Fornitura e posa pluviali e discendenti", "manuale", 3],
    ],
  ],
  [
    "tet",
    "Lucernario e raccordi",
    [
      [
        "Allestimento cantiere, recinzioni e segnaletica di sicurezza",
        "manuale",
        1,
      ],
      ["Linea vita provvisoria e sistemi anticaduta di cantiere", "manuale", 1],
      ["Fornitura e posa lucernario / finestra da tetto", "manuale", 1],
      ["Scossaline, converse e faldali a camini/pareti", "manuale", 4],
      ["Sigillature, raccordi e risvolti a parete", "manuale", 4],
    ],
  ],
  [
    "pis",
    "Piscina · scavo e platea",
    [
      ["Sopralluogo, rilievo e picchettamento", "manuale", 1],
      ["Progetto piscina e pratiche edilizie/SCIA", "manuale", 1],
      ["Tracciamento e livellamento dell'area", "manuale", 1],
      ["Scavo di sbancamento con mezzo meccanico", "volume", 1],
      ["Carico, trasporto e smaltimento terra di risulta", "volume", 1],
      ["Formazione di platea in cls armato di fondazione", "piano", 1],
    ],
  ],
  [
    "pis",
    "Piscina · locale tecnico e filtrazione",
    [
      ["Fornitura e posa skimmer e bocchette di immissione", "manuale", 2],
      ["Fornitura e posa presa di fondo e troppopieno", "manuale", 1],
      ["Tubazioni idrauliche e collegamenti al locale tecnico", "manuale", 15],
      ["Realizzazione locale tecnico / pozzetto", "manuale", 1],
      ["Fornitura e posa gruppo pompa + filtro a sabbia", "manuale", 1],
    ],
  ],
  [
    "pis",
    "Piscina · trattamento acqua",
    [
      ["Fornitura e posa gruppo pompa + filtro a sabbia", "manuale", 1],
      ["Fornitura e posa elettrolisi al sale / clorazione", "manuale", 1],
      ["Regolazione automatica pH e cloro", "manuale", 1],
    ],
  ],
  [
    "pis",
    "Piscina · bordo e accessori",
    [
      ["Fornitura e posa scala romana / in acciaio inox", "manuale", 1],
      ["Fornitura e posa doccia esterna", "manuale", 1],
      ["Coronamento e finiture del bordo vasca", "perimetro", 1],
      ["Fornitura e posa copertura isotermica a bolle", "piano", 1],
    ],
  ],
  [
    "ele",
    "Quadro elettrico e protezioni",
    [
      ["Sopralluogo tecnico e rilievo dell'impianto esistente", "manuale", 1],
      [
        "Fornitura e posa quadro elettrico centralizzato (centralino)",
        "manuale",
        1,
      ],
      [
        "Fornitura e posa interruttore magnetotermico differenziale",
        "manuale",
        3,
      ],
      ["Fornitura e posa interruttore magnetotermico modulare", "manuale", 1],
      ["Fornitura e posa scaricatore di sovratensione (SPD)", "manuale", 1],
      ["Dichiarazione di conformità impianto (DM 37/08)", "manuale", 1],
    ],
  ],
  [
    "ele",
    "Cucina · punti elettrici",
    [
      [
        "Punto luce completo di cavo, scatola, tubazione e frutto",
        "manuale",
        2,
      ],
      ["Punto presa schuko / universale completo", "manuale", 4],
      [
        "Punto presa dedicata su linea autonoma (lavatrice, forno)",
        "manuale",
        2,
      ],
      ["Punto cucina/forno con linea dedicata", "manuale", 1],
      ["Dichiarazione di conformità impianto (DM 37/08)", "manuale", 1],
    ],
  ],
  [
    "ele",
    "Soggiorno · illuminazione",
    [
      [
        "Punto luce completo di cavo, scatola, tubazione e frutto",
        "manuale",
        2,
      ],
      ["Punto comando deviato / invertito", "manuale", 2],
      ["Fornitura e posa faretto LED da incasso", "manuale", 6],
      ["Fornitura e posa plafoniera/applique LED", "manuale", 1],
      ["Dichiarazione di conformità impianto (DM 37/08)", "manuale", 1],
    ],
  ],
  [
    "ele",
    "Rete dati e TV",
    [
      ["Tubazione corrugata in traccia / cavidotto", "manuale", 15],
      ["Punto rete LAN cat. 6 completo di cavo e presa", "manuale", 3],
      ["Punto presa TV / SAT completo", "manuale", 1],
      ["Fornitura e posa access point Wi-Fi", "manuale", 1],
    ],
  ],
  [
    "ele",
    "Domotica e controllo accessi",
    [
      ["Fornitura e posa centralina/gateway domotico", "manuale", 1],
      ["Fornitura e posa termostato/cronotermostato smart", "manuale", 1],
      ["Fornitura e posa videocitofono", "manuale", 1],
      ["Fornitura e posa kit antifurto (centrale + sensori)", "manuale", 1],
    ],
  ],
  [
    "idr",
    "Caldaia a condensazione",
    [
      ["Sopralluogo, rilievo e dimensionamento dell'impianto", "manuale", 1],
      ["Fornitura e posa caldaia a condensazione murale", "manuale", 1],
      ["Fornitura e posa filtro defangatore magnetico", "manuale", 1],
      ["Fornitura e posa scarico fumi coassiale / sdoppiato", "manuale", 1],
      ["Riempimento, sfiati e lavaggio circuito", "manuale", 1],
      ["Avviamento, taratura e collaudo impianto", "manuale", 1],
      [
        "Libretto impianto e dichiarazione di conformità (DM 37/08)",
        "manuale",
        1,
      ],
    ],
  ],
  [
    "idr",
    "Termoregolazione a radiatori",
    [
      ["Fornitura e posa radiatore/termoarredo con valvole", "manuale", 5],
      ["Fornitura e posa cronotermostato / termostato ambiente", "manuale", 1],
      ["Fornitura e posa valvola termostatica su radiatore", "manuale", 5],
      ["Riempimento, sfiati e lavaggio circuito", "manuale", 1],
      ["Avviamento, taratura e collaudo impianto", "manuale", 1],
    ],
  ],
  [
    "idr",
    "Riscaldamento radiante",
    [
      [
        "Fornitura e posa collettore di distribuzione con cassetta",
        "manuale",
        1,
      ],
      ["Fornitura e posa pannello radiante a pavimento", "piano", 1],
      ["Fornitura e posa cronotermostato / termostato ambiente", "manuale", 1],
      ["Riempimento, sfiati e lavaggio circuito", "manuale", 1],
      ["Avviamento, taratura e collaudo impianto", "manuale", 1],
    ],
  ],
  [
    "idr",
    "Pompa di calore",
    [
      ["Sopralluogo, rilievo e dimensionamento dell'impianto", "manuale", 1],
      ["Progetto impianto e relazione tecnica", "manuale", 1],
      ["Fornitura e posa pompa di calore aria-acqua", "manuale", 1],
      [
        "Fornitura e posa vaso di espansione e valvola di sicurezza",
        "manuale",
        1,
      ],
      ["Fornitura e posa filtro defangatore magnetico", "manuale", 1],
      ["Riempimento, sfiati e lavaggio circuito", "manuale", 1],
      ["Avviamento, taratura e collaudo impianto", "manuale", 1],
      [
        "Libretto impianto e dichiarazione di conformità (DM 37/08)",
        "manuale",
        1,
      ],
    ],
  ],
  [
    "idr",
    "Impianto ibrido",
    [
      ["Sopralluogo, rilievo e dimensionamento dell'impianto", "manuale", 1],
      ["Progetto impianto e relazione tecnica", "manuale", 1],
      ["Fornitura e posa sistema ibrido (caldaia + PdC)", "manuale", 1],
      ["Fornitura e posa filtro defangatore magnetico", "manuale", 1],
      ["Fornitura e posa scarico fumi coassiale / sdoppiato", "manuale", 1],
      ["Riempimento, sfiati e lavaggio circuito", "manuale", 1],
      ["Avviamento, taratura e collaudo impianto", "manuale", 1],
      [
        "Libretto impianto e dichiarazione di conformità (DM 37/08)",
        "manuale",
        1,
      ],
    ],
  ],
  [
    "clm",
    "Climatizzazione monosplit",
    [
      [
        "Sopralluogo tecnico, rilievo e calcolo del carico termico",
        "manuale",
        1,
      ],
      ["Fornitura e posa unità interna a parete 9.000 BTU/h", "manuale", 1],
      ["Fornitura e posa unità esterna monosplit (inverter)", "manuale", 1],
      [
        "Fornitura e posa staffe antivibranti e mensole unità esterna",
        "manuale",
        1,
      ],
      [
        "Fornitura e posa linea frigorifera in rame coibentato (coppia tubi)",
        "manuale",
        3,
      ],
      ["Cavo di collegamento elettrico unità interna/esterna", "manuale", 3],
      ["Realizzazione linea scarico condensa a gravità", "manuale", 3],
      [
        "Vuoto impianto, carica gas refrigerante e prove di tenuta",
        "manuale",
        1,
      ],
      ["Avviamento, verifica funzionale e consegna al cliente", "manuale", 1],
      ["Dichiarazione di conformità impianto (DM 37/08)", "manuale", 1],
    ],
  ],
  [
    "clm",
    "Climatizzazione dual split",
    [
      [
        "Sopralluogo tecnico, rilievo e calcolo del carico termico",
        "manuale",
        1,
      ],
      ["Fornitura e posa unità interna a parete 9.000 BTU/h", "manuale", 1],
      ["Fornitura e posa unità interna a parete 12.000 BTU/h", "manuale", 1],
      [
        "Fornitura e posa unità esterna multisplit (2-5 attacchi)",
        "manuale",
        1,
      ],
      [
        "Fornitura e posa staffe antivibranti e mensole unità esterna",
        "manuale",
        1,
      ],
      [
        "Fornitura e posa linea frigorifera in rame coibentato (coppia tubi)",
        "manuale",
        8,
      ],
      ["Cavo di collegamento elettrico unità interna/esterna", "manuale", 8],
      ["Realizzazione linea scarico condensa a gravità", "manuale", 8],
      [
        "Vuoto impianto, carica gas refrigerante e prove di tenuta",
        "manuale",
        1,
      ],
      ["Avviamento, verifica funzionale e consegna al cliente", "manuale", 1],
      ["Dichiarazione di conformità impianto (DM 37/08)", "manuale", 1],
    ],
  ],
  [
    "clm",
    "Manutenzione climatizzatore",
    [
      ["Pulizia e sanificazione unità interna (a unità)", "manuale", 1],
      ["Controllo carica gas, tenuta circuito e pressioni", "manuale", 1],
    ],
  ],
];
export function interventiStandard(raccolte: Modello[]): Modello[] {
  const voci = new Map(
    raccolte.flatMap((c) => c.righe).map((r) => [r.settore + "/" + r.nome, r]),
  );
  return schemi.flatMap(([settore, nome, righe]) => {
    const elenco = righe.flatMap(([voce, regola, q]) => {
      const r = voci.get(settore + "/" + voce);
      return r ? [{ ...r, regola, q, inclusa: true }] : [];
    });
    return elenco.length === righe.length ? [{ nome, righe: elenco }] : [];
  });
}
