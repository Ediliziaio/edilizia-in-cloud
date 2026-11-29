# Tre modi di lavorare, provati in Demo 2 (29/11/2026)

Tre simulazioni chieste dal titolare, per vedere il gestionale come lo vede un'impresa che lavora
davvero: a chiamata, a computo per un committente, a opera intera per un privato. Qui si scrive
cosa è stato costruito, cosa ha funzionato e cosa si è rotto — con le correzioni.

## 1. L'azienda che lavora a chiamata

**Costruito in Demo 2**: committente «SIM CH — Studio Rossi Immobiliare», contratto
«SIM CH — Accordo a chiamata 2026» (pagamento 30 giorni, **ritenuta a garanzia 5%**, straordinario
+30%, festivo +50%, fatturazione mensile cumulativa), listino di nove voci (operaio comune 29 €/ora,
specializzato 34, capo squadra 39, autocarro con gru 42 €/ora, miniescavatore 48 €/ora, trasporto a
discarica 95 €/viaggio, malta 8,50 cad, guaina 12 €/mq, consumabili 6 cad), commessa
«SIM-CH-01 — Interventi a chiamata, settimana 23-27 novembre».

**La settimana**: cinque rapportini scritti con `ufficio_crea_rapportini` (la porta vera
dell'ufficio), con 2-3 operai al giorno, miniescavatore e autocarro, guaina, malta e consumabili.
Approvati: costo manodopera registrato 2.560 €.

**Cosa si è rotto, e come**

1. **«Crea dai rapportini» non creava niente.** Per ogni giorno rispondeva
   `record "v_sal" is not assigned yet`. Dal 28/11 `rendiconto_giornaliero_salva` cerca il
   rendiconto del periodo solo quando il giorno è già confermato, ma in fondo legge sempre
   `v_sal.id`: in PL/pgSQL un record senza SELECT INTO non è vuoto, è **non assegnato**, e leggerlo
   solleva un errore. Così **ogni rendiconto nuovo** falliva — cioè il caso normale.
   Migrazione `20290703200000`: il record diventa tre variabili scalari.
2. **Le ore dei mezzi diventavano 1.** Il miniescavatore aveva lavorato 4 ore e l'autocarro 3; nel
   rendiconto uscivano «1 h × 20 €» e «1 h × 35 €». `private.quantita_per_unita` riconosceva solo
   la parola «ora», e quel listino scrive «h». Danno silenzioso e sempre nello stesso verso: al
   committente si chiede un'ora invece di otto. Migrazione `20290703300000`: le unità si
   riconoscono per quello che vogliono dire (`ora`, `ore`, `h`, `hh`, `n. ore`; `giornata`,
   `giorno`, `gg`, `uomo/giorno`), con un collaudo dentro la migrazione.
3. **Le ore degli operai nascono a zero** finché qualcuno non sceglie la voce, anche quando il
   listino del committente ha tre voci di manodopera. E la scelta «per tutte le ore di questa
   commessa» (`commessa_voce_manodopera_imposta`) accetta solo voci del **listino generale**: con un
   listino del committente non collegato al generale si prezza riga per riga, ogni giorno.
   *Resta da fare*: far valere la scelta anche su una voce del committente, e proporre la voce
   quando il listino del contratto ne ha una sola di manodopera.
4. **Il prezzo dei mezzi arrivava dal listino generale** (20 e 35 €/ora) invece che dal committente
   (48 e 42), perché le voci del contratto non erano collegate a quelle generali. Collegandole
   (`appalto_tariffe.tariffa_id`, il campo «Voce del listino generale» nella pagina del contratto)
   il prezzo del committente è arrivato da sé. *Resta da fare*: dirlo nella pagina del contratto,
   invece di lasciarlo capire dal risultato.

**Com'è finita**: cinque rendiconti giornalieri, 22 righe, nessuna senza prezzo, **3.322,00 €**;
confermati; rendiconto del periodo n. 1 (1-30 novembre) composto in un clic:
**3.322,00 − 166,10 € di ritenuta = 3.155,90 €**, con la nota per il committente, pronto da
stampare e da mandare. Margine della commessa −240 €, perché il costo orario interno (32 €) supera
il prezzo dell'operaio comune (29 €): il gestionale lo dice prima della fattura, ed è il punto.

## 2. Il committente con le fasi dal computo, tre mesi, tre SAL

**Costruito in Demo 2**: committente «SIM CP — Immobiliare Castelli S.p.A.», contratto
«SIM CP — Appalto manutenzione straordinaria 2026» (pagamento 60 giorni, **ritenuta 0,5%**),
commessa «SIM-CP-01» a **computo**, dal 7 settembre al 4 dicembre, con le **13 fasi del computo
vero di Vulcano** e i loro importi: 269.701,27 € in tutto.

**I tre SAL**, ognuno con lo stato delle fasi a quella data:

| SAL | Stato dei lavori | Cumulativo | Nuovo in questo SAL |
|---|---|---|---|
| n. 1 (fine settembre) | propedeutiche 100%, demolizioni 55%, murarie 10%, impianti 10% | 39.200,00 € | 39.200,00 € |
| n. 2 (fine ottobre) | demolizioni e impermeabilizzazioni 100%, murarie 60%, cartongessi 25% | 104.550,00 € | 65.350,00 € |
| n. 3 (fine novembre) | murarie 85%, cartongessi 60%, serramenti 40%, pavimenti 25% | 163.200,00 € | 58.650,00 € |

La bozza del SAL prende le percentuali **dalle fasi** («Dalle fasi»), mostra accanto la colonna del
SAL precedente, avvisa quando una voce non è cambiata («4 voci sono uguali al SAL n. 1») e calcola
da sé il «già riconosciuto». Dopo il terzo: avanzamento 60,5%, resta da eseguire 106.501,27 €.

**Cosa si è rotto, e come**

5. **Il certificato di pagamento ignorava la ritenuta del contratto.** Il contratto dice 0,5%, il
   certificato nasceva a zero: la percentuale la cercava solo in `orders.ritenuta_garanzia`, che si
   riempie dal preventivo e su un lavoro per un committente resta vuoto. Ora, se lì non c'è, si
   prende quella del contratto col committente.
6. **La percentuale non faceva il conto.** Scrivendo «0,5%» la riga «Ritenuta (totale a oggi)»
   restava 0,00 € e il netto non cambiava: il certificato diceva una cosa e ne faceva un'altra.
   Ora la trattenuta segue la percentuale, sempre cumulativa sul lavoro a tutto oggi (163.200 ×
   0,5% = 816 €, netto 57.834 €), e un importo scritto a mano resta quello.

**Quello che invece funziona già**: dopo il certificato, la scheda avvisa che «la ritenuta di
questo SAL non è nel registro delle ritenute: senza, nessuno ricorda di farsela restituire», con il
pulsante «Registra la ritenuta» che la mette in *Ritenute a garanzia, da svincolare*.

## 3. Il cliente privato, l'opera intera

**Costruito in Demo 2**: cliente privato Giulia Ferrari, commessa «SIM-PR-01 — Ristrutturazione
completa appartamento via Marghera 8», 96.000 € + IVA 10%, dal 14 settembre al 18 dicembre, otto
fasi (allestimento e demolizioni, elettrico, idraulico, massetti, pavimenti, serramenti interni,
tinteggiature, sanitari), e un piano di pagamento con **acconto alla firma del 20% già incassato**
(21.120 € IVA inclusa) e tre rate legate agli eventi: 1° SAL a impianti finiti, 2° SAL a pavimenti
posati, saldo alla consegna.

**Il percorso, dall'inizio alla fattura**, tutto dall'interfaccia:

1. Stato dei lavori: tre fasi finite, massetti al 70%, pavimenti al 45% → **59.310,00 €** maturati
   su 96.000 (61,8%).
2. Verbale SAL n. 1 dalla bozza «Dalle fasi»: nuovi lavori 59.310,00 €, **recupero dell'acconto in
   proporzione −11.862,00 €** (19.200 netti × 59.310/96.000), da pagare 47.448,00 €, con IVA 10%
   52.192,80 €.
3. All'emissione il **certificato di pagamento** nasce da sé: lavori + varianti 59.310, ritenuta 0%,
   recupero anticipazione 11.862, netto certificato 47.448,00 €.
4. **Verbale PDF**: tre formati (Completo con il confronto col precedente, Solo periodo, Sintetico),
   con committente, commessa, importo dei lavori, lavori a tutto il SAL, SAL precedenti, «netto da
   pagare con questo SAL — IVA esclusa, dopo ritenuta e acconto» e la tabella delle otto voci con
   l'avanzamento di ognuna.
5. **Fattura dal SAL**: origine «Verbale SAL n. 1», riga «Certificato di pagamento n. 1 — SAL n. 1»,
   47.448,00 € + IVA 10% = **52.192,80 €**, con l'anteprima del PDF accanto. L'app avvisa che
   l'anagrafica fiscale del privato non è completa, invece di emettere una fattura storta.

Qui non si è rotto niente: la catena fasi → SAL → certificato → verbale → fattura regge, acconto
compreso. L'unica cosa da sapere è che per un privato la ritenuta parte da 0% (giusto: non c'è un
contratto che la preveda) e va scritta a mano se concordata.
