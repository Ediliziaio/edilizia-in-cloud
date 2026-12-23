import type { QuoteChatReference } from "../../../supabase/functions/_shared/quoteConversation";

/** Voci vere del Prezzario Campania 2026 (DGR 14/2026), copiate com'erano il 23/12/2026, unità «mc» di E17.060.020.A compresa. */
export const FONTE_CAMPANIA = "303f88f4-2e1e-5dab-8f7f-159a44944568";
const CONTRO = "Controsoffitto in lastre prefabbricate — ", FISSATE = " fissate mediante viti autofilettanti alla struttura portante costituita da profilati in acciaio zincato con interasse non superiore a 60 cm, compresi la finitura dei giunti, la sigillatura delle viti, il materiale di fissaggio.";
const PARETI = (mm: string) => `Pareti divisorie in lastre di cartongesso dello spessore di ${mm} mm fissate mediante viti autofilettanti alla struttura portante costituita da profilati in lamiera di acciaio zincato, con interasse non superiore a 60 cm, compresi la formazione di eventuali vani porta e vani finestra, gli spigoli vivi, il nastro a rete coprigiunti, la stuccatura dei giunti, la sigillatura, il materiale di fissaggio. `;
const PLACCAGGIO = (n: string, lastra = "cartongesso") => `Pareti divisorie in lastre di cartongesso — Placcaggio di pareti eseguite con ${n} lastra di ${lastra} dello spessore di 12,5 mm, fissata mediante viti autoperforanti a una struttura costituita da profilati in lamiera di acciaio zincato da 0,6 mm. , con montanti ad interasse di 600 mm. e guide al pavimento e soffitto fissate alle strutture. Compresa la formazione degli spigoli vivi, retinati o sporgenti, la rete per la stuccatura dei giunti e la sigillatura. L'attacco con il soffitto con nastro vinilico adesivo e la formazione di eventuali vani porta evani finestra, con i contorni dotati di profilati metallici per il fissaggio dei serramenti.`;
const PIOMBO = "Lastre schermanti RX in piombo — Fornitura e posa in opera di lastre di piombo da montare su parete , tra pareti di muratura o cartongesso, su pavimenti o soffitti. Sono compresi accessori, sfridi ed ogni onere e magistero necessari per dare il lavoro finito a perfetta regola d'arte. ";
const righe: Array<[string, string, number, string]> = [
  ["E10.040.070.A", "mq", 50.77, "Isolamento termico di pareti interne con sistema a cappotto - con lastre preaccoppiate - schiuma polysio — Isolamento termico di pareti interne con sistema a cappotto realizzato con lastre preaccoppiate larghezza 1200 mm costituite da isolante termico accoppiato con una lastra di cartongesso idrorepellente"],
  ["E17.010.020.A", "mq", 44.54, `${CONTRO}Controsoffitto in lastra singola prefabbricata di cartongesso,${FISSATE} Pannello in gesso protetto o cartongesso dello spessore 12 mm`],
  ["E17.010.020.E", "mq", 47.11, `${CONTRO}Controsoffitto in lastra singola prefabbricata di cartongesso con caratteristiche di idrorepellenza e basso grado di assorbimento d'acqua,${FISSATE} Pannello in gesso protetto o cartongesso dello spessore 12 mm`],
  ["E17.010.020.I", "m", 39.09, `${CONTRO}Veletta di raccordo tra controsoffitto e pareti verticali h.10-20 cm, compresa la finitura dei giunti, la sigillatura delle viti, il materiale di fissaggio. Pannello in gesso protetto o cartongesso dello spessore 12,5 mm`],
  ["E17.050.010.A", "mq", 54.56, "Controsoffitti per isolamento acustico — Controsoffitto acustico in pannelli di lana di roccia vulcanica, ad elevate caratteristiche di assorbimento acustico (adatto ad aule scolastiche, mense, auditorium, ecc), stabile al 100% in ambiente umido certificato secondo la norma UNI ISO 1182. L'orditura di sostegno costituita da una pendinatura con profili portanti ed intermedi in acciaio zincato preverniciato, dimensionati in modo da assicurare, assieme ai pannelli, una resistenza al fuoco certificata non inferiore a REI 120. Compresa la cornice perimetrale di finitura. Pannelli dimensione 600 x 600 mm, spessore 22 mm; lato a vista rivestito da velo vetro minerale, colore bianco, lato opposto rivestito da velo vetro naturale di protezione, Reazione al fuoco Euroclasse A1, assorbimento acustico aw = 0,90 : classe A, Resistenza termica R = 0,71 m² K/W; orditura a vista."],
  ["E17.060.020.A", "mc", 93.17, "Controsoffitto per la compartimentazione antincendio REI 120 — Controsoffitto per compartimentazione antincendio REI 120 composto da lastre in calcio silicato idrato rinforzato con fibre di cellulosa ed additivi inorganici esenti da amianto ed altre fibre inorganiche, omologate in classe 0 con bordi diritti spessore 12 mm, fissate ad orditura nascosta in profilati e pendini d'acciaio mediante viti, con sovrapposizione di un pannello in lana di roccia di densità non inferiore a 50 kg/m³ e spessore 50 mm, compresa tinteggiatura delle lastre e rasatura dei giunti REI 120 composto da lastre in calcio silicato idrato rinforzato con fibre di cellulosa"],
  ["E17.060.030.A", "mq", 97.72, "Controsoffitto per la compartimentazione antincendio REI 60 — Controsoffitto per compartimentazione antincendio REI 60 termoisolante e fonoassorbente composto da lastre in calcio silicato idrato rinforzato con fibre di cellulosa ed additivi inorganici esenti da amianto ed altre fibre inorganiche, omologate in classe 0, con lato a vista preassemblato con pannelli in lana di legno mineralizzata con magnesite ad alta temperatura con fibra sottile a grana acustica a norma UNI 9714 M-A-F omologati in classe 1, verniciati sulla faccia a vista con pittura lavabile, spessore totale 31 mm delle dimensioni di 600 x 1.200 mm con bordi ribassati, appoggiati su struttura seminascosta in profilati d'acciaio zincato preverniciato a ''T'' a scatto sospesa con pendinatura in filo d'acciaio diametro 2 mm e completa di profilo perimetrale ad ''L'' in acciaio zincato preverniciato"],
  ["E22.010.010.A", "mq", 38.3, `${PARETI("12")}Con una lastra di cartongesso su entrambi i lati della parete`],
  ["E22.010.010.B", "mq", 52.17, `${PARETI("12")}Con due lastre di cartongesso su entrambi i lati della parete`],
  ["E22.010.010.C", "mq", 12.27, `${PARETI("12")}Sovraprezzo per inserimento di pannello in lana di vetro dello spessore di 40 mm`],
  ["E22.010.010.E", "mq", 44.93, `${PARETI("12,5")}Con una lastra di cartongesso idrorepellente a basso grado di assorbimento d'acqua su entrambi i lati della parete`],
  ["E22.010.010.F", "mq", 65.56, `${PARETI("12,5")}Con due lastre di cartongesso a basso grado di assorbimento d'acqua su entrambi i lati della parete`],
  ["E22.010.010.G", "mq", 61.25, `${PARETI("12,5")}Con una lastra di cartongesso REI 120 su entrambi i lati della parete`],
  ["E22.010.010.H", "mq", 98.19, `${PARETI("12,5")}Con due lastre di cartongesso REI 120 su entrambi i lati della parete`],
  ["E22.010.010.I", "mq", 28.77, PLACCAGGIO("singola")],
  ["E22.010.010.J", "mq", 36.15, PLACCAGGIO("doppia")],
  ["E22.010.010.L", "mq", 104, "Pareti divisorie in lastre di cartongesso — Pareti divisorie in lastre di gesso speciale di alta qualità e fibre di cellulosa ad elevate caratteristiche di durezza e resistenza meccanica, dello spessore di 12 mm fissate mediante viti autofilettanti. Con doppia lastra di gesso fibra su entrambi i lati della parete"],
  ["E22.010.010.N", "mq", 61.98, PLACCAGGIO("doppia", "gesso fibra")],
  ["E22.010.010.P", "mq", 169.57, "Pareti divisorie in lastre di cartongesso — Pareti divisorie in lastre di cemento rinforzato, dello spessore di 12,5 mm fissate mediante viti speciali autofilettanti. Con doppia lastra di gesso fibra su entrambi i lati della parete."],
  ["H05.010.010.A", "mq", 51.33, `${PIOMBO}Spessore non inferiore a 1 mm.`],
  ["H05.010.010.B", "mq", 76.33, `${PIOMBO}Spessore S, 1 mm < S ≤ 2 mm.`],
  ["H05.010.010.C", "mq", 102, `${PIOMBO}Spessore S, 2 mm < S ≤ 3 mm.`],
  ["R02.020.040.A", "mq", 13.94, "Demolizione di tramezzatura in cartongesso, compresi l'onere per tagli, carico trasporto e accatastamento dei materiali riutilizzabili e/o di risulta fino ad una distanza di 50 m. Rimozione di tramezzature in cartongesso"],
];
export const CAMPANIA_2026: QuoteChatReference[] = righe.map(([codice, unit, price, description], i) => ({ id: `c0000000-0000-4000-a000-0000000000${String(i + 10)}`, sourceId: FONTE_CAMPANIA, code: `CAM26_${codice}`, description, unit, price, sourceName: "Prezzario Campania 2026", edition: "2026", acquiredAt: "2026-12-23T10:00:00.000Z" }));

/** I tipi delle quattro tavole, coi loro codici: [tipo, descrizione, codici]. */
const STD = "doppia lastra di cartongesso standard", A1 = "lastra di cartongesso standard accoppiata a lastra di cartongesso antincendio (classe di reazione al fuoco A1)", UM = "lastra di cartongesso standard accoppiata a lastra di cartongesso per ambienti umidi";
const pb = (mm: number, h: number) => ` e schermatura al piombo pari a ${mm} mm di spessore, altezza ${h} cm. Spessore complessivo 12,7 cm.`;
export const TIPI_TAVOLE: Array<[string, string, string[]]> = [
  ["PAR 01", `parete divisoria (E.I. 60) con ${STD} su ambo i lati; spessore complessivo 12,5 cm.`, ["ANP.ARC.001"]],
  ["PAR 02", `parete divisoria (E.I. 60) con ${STD} su un lato e ${UM} sull'altro (lato servizi igienici); spessore complessivo 15,0 cm.`, ["ANP.ARC.002"]],
  ["PAR 03", `parete divisoria (E.I. 60) con ${STD} su un lato e ${A1} sull'altro (lato vie di fuga); spessore complessivo 12,5 cm.`, ["ANP.ARC.003"]],
  ["PAR 04", `parete divisoria (E.I. 60) con ${UM} su ambi i lati; spessore complessivo 15,0 cm.`, ["ANP.ARC.004"]],
  ["PAR 05", `parete divisoria (E.I. 60) con ${A1} su ambo i lati; spessore complessivo 12,5 cm.`, ["ANP.ARC.005"]],
  ["PAR 06", `controparete con ${STD}, spessore complessivo 7,5 cm.`, ["ANP.ARC.006"]],
  ["PAR 06bis", "controparete con lastra di cartongesso standard accoppiata a lastra di cartongesso antincendio; spessore complessivo 7,5 cm.", ["ANP.ARC.006bis"]],
  ["PAR 07", `parete divisoria anti-rx con ${STD} su ambo i lati${pb(2, 220)}`, ["ANP.ARC.007", "CAM25_H05.010.010.B"]],
  ["PAR 10", `parete divisoria anti-rx con ${STD} su ambo i lati${pb(8, 250)}`, ["ANP.ARC.010", "CAM25_H05.010.010.B", "CAM25_H05.010.010.C"]],
  ["PAR 13", `parete divisoria anti-rx con ${STD} su un lato e ${A1} sull'altro (lato vie di fuga)${pb(4, 220)}`, ["ANP.ARC.013", "CAM25_H05.010.010.B"]],
  ["PAR 23", `controparete anti-rx con ${STD}${pb(9, 250)}`, ["ANP.ARC.023", "CAM25_H05.010.010.C"]],
  ["PAR 24", "parete in blocchi di calcestruzzo baritico, sp. 10 cm e finitura sui lati a vista. Schermatura di piombo equivalente 12 mm.", ["ANP.ARC.024"]],
  ["CON 01", "controsoffitto continuo standard in lastra prefabbricata di cartongesso e velette di raccordo; spessore lastra 12 mm.", ["CAM25_E17.010.020.A", "CAM25_E17.010.020.I"]],
  ["CON 02", "controsoffitto continuo A1 in lastra prefabbricata di cartongesso e velette di raccordo; spessore lastra 12 mm.", ["CAM25_E17.010.020.A", "CAM25_E17.010.020.I"]],
  ["CON 03", "controsoffitto continuo idrorepellente in lastra prefabbricata di cartongesso; spessore lastra 12 mm.", ["CAM25_E17.010.020.E"]],
  ["CON 04", "controsoffitto continuo REI 60 realizzato in lastre in calcio silicato idrato rinforzato con fibre di cellulosa ed aditivi; spessore lastra 12 mm.", ["CAM25_E17.060.020.A"]],
  ["CON 05", "controsoffitto modulare standard, idrorepellente e A1 in pannelli di lana di roccia; spessore lastra 12 mm e dimensione 600X600 mm.", ["CAM25_E17.050.010.A"]],
  ["CON 06", "controsoffitto modulare REI 60 realizzato in lastre in calcio silicato idrato rinforzato con fibre di cellulosa ed additivi; spessore lastra 12 mm e dimensione 600X600 mm.", ["CAM25_E17.060.030.A"]],
];
