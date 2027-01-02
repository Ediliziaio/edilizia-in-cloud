import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
function testi(nome) {
  const righe=readFileSync(new URL(nome,import.meta.url),"utf8").trim().split(/\r?\n/);
  const dati=new Map(righe.map(r=>[r.slice(0,r.indexOf(" ")),r.slice(r.indexOf(" ")+1)]));
  if (dati.size!==righe.length) throw Error("ID ripetuto in "+nome);
  return dati;
}
export const risposteBrevi = testi("./risposteBrevi.txt");
const passi=JSON.parse(readFileSync(new URL("./passiFormazione.json",import.meta.url),"utf8"));
const avvisiVideo=JSON.parse(readFileSync(new URL("./avvisiVideo573.json",import.meta.url),"utf8"));
// Sospensione solo sulla scheda incongruente. Lo stesso file può essere corretto altrove.
const incongruenti = new Map([
  ["26","guide/1431-sedi-annullare-tipo-nitido.mp4"],
  ["241","guide/96-qr-interno-nitido.mp4"],
  ["472","guide/174-storico-eccezioni-nitido.mp4"]
]);
const esempi=testi("./esempiFormazione.txt");
const requisiti=testi("./requisitiFormazione.txt");
const brevi=new Map(Object.entries(JSON.parse(readFileSync(new URL("./titoliFormazione.json",import.meta.url),"utf8"))));
// Testi del solo catalogo di prova. Conserviamo le domande originali per la ricerca.
const titoli = new Map([
  ['806','Come distinguo prodotti e manodopera quando importo il listino PDF con l’AI?'],
  ['862','Dove leggo lo stato del bollo automatico da 2 € senza modificare le impostazioni?'],
  ['1205','Come confronto scontrini e chiusure dalla pagina Fatturazione?'],
  ['fatt-due-commesse','Come ripartisco una fattura cliente tra due cantieri?'],
  ['cli-azienda-referente-note','Dove indico chi segue preventivi e consegne per la stessa azienda?'],
  ['fatt-bonifico-parlante','Come registro un bonifico parlante per bonus casa se arriva un importo più basso?'],
  ['VEN-1839','Come aggiungo o correggo un appunto per il sopralluogo?'],
  ['VEN-1835','Come preparo un preventivo parziale conservando la stima iniziale?'],
  ['VEN-1844','Come correggo cliente, quantità o IVA in un preventivo in bozza?']
]);
const risposte = new Map([
  ['579','Se manca il collegamento diretto, apri «Agenti AI → Telefonia» e scegli «Chiamate nel Centralino». Per sapere se puoi chiamare, controlla «Linee e collaudi».'],
  ['617','Controlla prima quali accessi e chiavi torneranno attivi. In «Da approvare» disattiva «Pausa di tutti i collegamenti AI». La dicitura «Spento» si riferisce alla pausa.'],
  ['1183','In «Registra Incasso» scegli la fattura per numero e cliente. Confronta la data e la cifra proposta con il pagamento ricevuto, soprattutto se il cliente ha versato solo un acconto.'],
  ['1222','In «Altri filtri» scegli «Bonifico» come modalità di pagamento. Per sapere quanto devi ancora versare, leggi «Residuo» sulla riga della fattura.'],
  ['1235','Verifica il numero dell’ordine nel confronto con la fattura e apri «Conferma fornitore». Qui puoi controllare se è allegato il documento del fornitore.'],
  ['1241','In «Tipi dei fornitori» guarda la colonna «Il costo va» mentre cambi il tipo. Puoi così verificare la destinazione prima di salvare.'],
  ['1242','Il conteggio delle proposte sicure comprende anche fornitori senza spunta. Leggi il numero sul pulsante di salvataggio per sapere quante righe hai selezionato.'],
  ['1243','Un tipo visibile può essere ancora una proposta. Cerca il fornitore in «Da classificare» per capire se la scelta è in attesa di conferma.'],
  ['1252','Scegli «Per settimana» nella tabella. Se la settimana attraversa due mesi, confronta gli incassi con le barre verdi di entrambi i mesi.'],
  ['1256','In «Nuova Scadenza» scegli prima il tipo. Con «Incasso cliente» puoi collegare un ordine. Con «Pagamento fornitore» compare il campo «Fornitore».'],
  ['1261','Cerca la fattura nello scadenzario e verifica data e residuo della rata. Nel riepilogo leggi «Commessa» oppure «Dove va» se il costo è ripartito.'],
  ['1695','Consulta «Knowledge Base» per le fonti e lo storico del Centralino per le chiamate. Per confrontare attività e spesa usa lo stesso periodo in «Statistiche» e «Crediti & Utilizzo».'],
  ['1701','In «Statistiche» isola le trascrizioni e controlla le date. Sottrai il conteggio precedente da quello attuale. Se oggi è parziale, il risultato può ancora cambiare.'],
  ['1731','«Spese» mostra gli importi senza IVA per scadenza. «Da pagare» tiene conto degli acconti già versati e include l’IVA dove prevista.'],
  ['1732','La voce «Struttura» comprende già il personale d’ufficio. Prima di sommare le stime del mese, separa questa quota e controlla le ore extra.'],
  ['1733','In «Spese fisse» mantieni lo stesso periodo e passa da «Previsti» a «Sostenuti». Per verificare un pagamento leggi la data nella colonna «Stato».'],
  ['542','Nell’avviso Stripe scegli «Completa», poi «Completa configurazione». Al rientro verifica se gli incassi sono attivi prima di accettare pagamenti.'],
  ['722','«Non collegati» indica chi è assente in quel momento. Per verificare un blocco usa «Accesso bloccato» e controlla anche «Bloccati per password sbagliate».'],
  ['812','Usa «Annulla ultimo intervento» per tornare indietro di una modifica. «Ripeti modifica» la applica di nuovo. Controlla la copertina nel PDF.'],
  ['902','In «Mittente e aspetto» confronta i due riepiloghi in alto. Il dominio selezionato per le campagne è contrassegnato da una spunta nel menu.'],
  ['992','Il ricarico si calcola sul costo, il margine sul prezzo di vendita. Se spendi 100 € e vendi a 130 €, la differenza di 30 € equivale al 30% del costo e al 23,08% del prezzo.'],
  ['1082','Scegli Excel per separare riepilogo e dettaglio delle ore oppure per suddividerle per reparto, ruolo o dipendente. Scegli CSV se ti serve una sola tabella.'],
  ['1172','Apri «Altre azioni» e scegli «Visualizza». «Apri PDF» mostra la fattura, «Salva PDF» la scarica. Verifica la destinazione prima di scegliere tra e-mail e SDI.'],
  ['1352','Nella commessa apri «Cantiere» e poi «Rilievi e sopralluoghi». Seleziona il codice della pratica per vedere il rilievo, le note e la firma.'],
  ['1622','Attendi la conferma di salvataggio e cerca il numero in «Cerca preventivi». Apri la riga in stato «Bozza» e confronta cliente e totale.'],
  ['1712','In «Storico» seleziona l’agente, scegli «Senza risposta» e premi «Solo oggi». Controlla anche le righe con linea occupata.']
]);
export function rivediFormazione({indice:g,dettaglio:d}) {
  for (const [id,i,firma,testo] of passi) {
    if (g.id!==id || d.passi[i]===testo) continue;
    if (createHash("sha256").update(d.passi[i]).digest("hex").slice(0,16)!==firma) {
      throw Error("Passaggio da riesaminare "+id+" · "+(i+1));
    }
    const prima=d.passi[i];
    d.passi[i]=testo;
    if (g.testo?.includes(prima)) g.testo=g.testo.replace(prima,testo);
    else if (!d.risposta) g.testo=[g.titolo,...d.passi].join(" ").slice(0,500);
  }
  if (d.video && incongruenti.get(g.id)===d.video) {
    delete d.video;
    delete d.schermate;
    delete g.video;
  }
  if (g.id==="241") d.attenzione="Controlla il nome del codice prima di disattivarlo. Evita di condividere il QR o il collegamento riservato.";
  if (d.video && avvisiVideo[g.id]?.file===d.video) d.notaVideo=avvisiVideo[g.id].nota;
  if (brevi.has(g.id)) g.titoloBreve=brevi.get(g.id);
  if (requisiti.has(g.id) && (!d.requisiti?.trim() || d.requisiti.trim()==="Serve il permesso per vedere questa pagina.")) {
    d.requisiti=requisiti.get(g.id);
  }
  if (!d.esempio && esempi.has(g.id)) d.esempio=esempi.get(g.id);
  if (titoli.has(g.id)) {
    g.domande = [...new Set([...g.domande,g.titolo])];
    g.titolo = titoli.get(g.id);
  }
  if (risposte.has(g.id) && !d.risposta) {
    d.risposta = risposte.get(g.id);
    g.testo = [d.risposta,...d.passi].join(' ').slice(0,500);
  }
  if (g.id==='cli-doppio-con-fatture') {
    g.testo=d.risposta='Se entrambe le schede hanno fatture, conservale entrambe. Scegli quale usare per i nuovi lavori. Cambiare il cliente di una commessa lascia le fatture già emesse sulla scheda di origine.';
    d.passi=[
      'Apri le due schede e confronta partita IVA, codice fiscale e denominazione. Se i dati indicano clienti diversi, fermati.',
      'In «Documenti / Fatture» controlla quali fatture sono collegate a ciascuna scheda. Annota anche le commesse associate.',
      'Scegli la scheda da usare per i prossimi lavori e indicala nelle «Note interne» dell’altra scheda. Usa un riferimento che i colleghi possano riconoscere.',
      'Se devi correggere una commessa e hai il permesso, apri «Panoramica» e scegli «Modifica» accanto a «Cliente». Verifica i dati della scheda di destinazione prima di salvare.',
      'Riapri la commessa e controlla il cliente. Verifica separatamente le fatture nelle due schede originali.'
    ];
    d.attenzione='Anche una scheda senza commesse può contenere fatture. Evita di eliminarla per risolvere il duplicato.';
    d.verifica='I colleghi sanno quale scheda usare per i nuovi lavori e puoi ancora consultare le fatture di entrambe.';
  }
  if (g.id==='cant-telefono-bozze-invii') {
    g.testo=d.risposta='Apri «Invii» sul telefono usato per scrivere il rapportino. Controlla se è in bozza, in coda o già inviato. Prima di rifarlo su un altro telefono, chiedi all’ufficio di verificare che cosa è arrivato.';
    d.passi=[
      'Sul telefono originale apri «Invii» e cerca il giorno e il cantiere del lavoro.',
      'Se lo trovi in «Bozze», usa «Riprendi la bozza» e completa i dati mancanti.',
      'Se è in «In coda», attendi il ritorno della rete. Se resta fermo, controlla con l’ufficio prima di usare «Riprova invio».',
      'Se è in «Da controllare», leggi il motivo e correggi i dati indicati prima di riprovare.',
      'Se compare in «Inviati da questo telefono», evita di compilarlo di nuovo. Chiedi all’ufficio di confrontare giorno, cantiere e ore.'
    ];
    d.attenzione='Conserva il vecchio telefono con i dati del browser intatti finché l’ufficio conferma di aver ricevuto il rapportino e le foto.';
    d.verifica='L’ufficio trova un solo rapportino per il lavoro in questione, con le ore e le foto previste. Se ne trova due, segnalalo prima di inviare altre copie.';
  }
}
