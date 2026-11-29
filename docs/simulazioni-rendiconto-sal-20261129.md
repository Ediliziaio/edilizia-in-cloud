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
