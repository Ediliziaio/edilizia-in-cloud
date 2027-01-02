// Promemoria di prodotto per le domande operative. Solo testo costante:
// né dati aziendali né parti della domanda diventano istruzioni di sistema.
const percorsi: [RegExp[], string, string?][] = [
  [[/client|anagraf|committent/, /doppion|(?:client\w*|anagraf\w*|schede|committent\w*) (?:dopp|duplic|due volte)|(?:due|2|doppi\w*|duplic\w*) (?:anagraf|schede)|(?:unir|accorp)\w* (?:i |le )?(?:client|anagraf|schede)/, /fattur|fatutr/],
    "Conserva entrambe le schede se hanno fatture emesse. Indica nelle note quale usare in futuro. Confronta Documenti / Fatture su ciascuna. Non proporre eliminazioni, fusioni o trasferimenti automatici di fatture.", "cli-doppio-con-fatture"],
  [[/riconcili|prova bancaria|abbinamento/, /sbagliat|scolleg|annull|togli|tolgo/, /fattur|bonif|bancari/],
    "In Tesoreria controlla movimento, beneficiario, fattura e causale prima di confermare. Scollega prova bancaria rimuove il legame con la banca. Annulla abbinamento può stornare l’incasso. Se la destinazione è incerta, fermati e chiedi assistenza."],
  [[/bolla|\bddt\b/, /dopp|duplic|due (?:volte|votle)|raddoppi/],
    "Per una bolla sospetta confronta fornitore e numero. Cerca Possibile duplicato fra i documenti letti dal programma. Controlla i movimenti prima di modificare la giacenza."],
  [[/dirett\w* (?:al |in )?canti(?:er|re)/, /bolla|ddt|camion|merce|material/],
    "Se la merce è consegnata alla commessa senza passare dal deposito, nella bolla scegli Direttamente in cantiere. Non registrare anche un carico in deposito."],
  [[/commess|cantier/, /(?:manca|resta|rimane) (?:ancora )?da spendere|costo previsto.*impegnato.*residuo/],
    "Nella commessa apri Previsione a fine lavori. A finire è la spesa ancora prevista. Il budget residuo si calcola sottraendo Ad oggi da Budget."],
  [[/budget|budegt|previsione a fine lavori/, /commess|cantier|inizial|originari|rincar|spes/],
    "Da computer, commessa → Economia, Pagamenti e SAL → Margini e costi → Previsione a fine lavori → Excel. Esporta prima e dopo, aggiungi data e versione al nome. Verifica simulazioni e stime mancanti. Una cella vuota non vale zero.", "guida-137"],
  [[/residuo|rimasti|meta |parzial|resto dell/, /ordine|fornitur|fornitor|distinta/, /codic|codci|cambi\w* (?:l[ ’'])?articol|alternativ|sostitu|equival/],
    "Confronta in distinta e ordine il codice e le quantità Ordinato, Ricevuto e Da ricevere nella stessa unità. Conserva i DDT e verifica solo il residuo. Non promettere modifiche automatiche.", "guida-169"],
  [[/material|acquist|ordinare|fornitore|\boda\b/, /delega|autorizz|approv|via libera|dare (?:l[ ’'])?ok/],
    "La validazione tecnica e il permesso Acquisti non dimostrano una delega di spesa. Non dedurre chi può autorizzare dal ruolo o dal titolo. Non inventare soglie. Chiedere conferma interna prima dell’invio.", "guida-175"],
  [[/garan|ricambio|sostitu/, /matric|matirc|serial|numero di serie/],
    "Magazzino → dettaglio articolo → Matricole e Movimenti. Annotare nella pratica entrambe le matricole, data e documento. Verificare rientro e uscita separatamente. Non sovrascrivere il vecchio codice.", "guida-226"],
  [[/rap+ort(?:in|ni)|rapprotin/, /bozz|senza (?:rete|connessione|internet)|offline|(?:cambio|vecchio) telefono|in coda|senza campo/],
    "Sul telefono originale tocca «Invii» per aprire «Invii e bozze». In «Bozze» scegli «Riprendi la bozza». Se è «In coda», tieni aperta l’app quando torna la rete. Prima di ritentare chiedere all’ufficio di verificare giorno, cantiere, ore e foto. Una bozza non si invia da sola e non si trasferisce cambiando telefono. Non cancellare i dati del browser.", "cant-telefono-bozze-invii"],
  [[/\b(?:guid[ae]|tutorial)\b/, /preferit|prefert|salva guid|(?:guid[ae]|tutorial) (?:che (?:ho|avevo) )?(?:salvat|mess.*da parte)|salvat\w* (?:una |la |le |il )?(?:guid[ae]|tutorial)/],
    "Guide e video → Guide salvate. Torna all’elenco per svuotare la ricerca. La sezione appare solo se c’è almeno una guida salvata accessibile. Usa lo stesso browser, lo stesso account e la stessa azienda. «Salva guida» aggiunge il titolo. «Salvata su questo dispositivo» lo rimuove. «Fatta» indica solo il completamento.", "guida-533"],
  [[/schermo|desktop|controllo remoto/, /condiv|assistenz|tecnico|supporto/, /chiud|finir|finit|ferm|interromp|smett|revoc|termin|disattiv|blocca|tolgo|togli|stacc|stop|ancora|non .*ved/],
    "Chiudere la chat può lasciare attiva la condivisione. Interromperla nello strumento della chiamata, controllare che l’indicatore si spenga e revocare eventuale controllo remoto. Non chiedere di concedere accesso.", "guida-557"],
  [[/\b(gara|gare|bando)\b/, /ribas|sconto|com(?:pu|up)to|offerta economica|aggiudic/],
    "In Le mie gare → gestione gara → Offerta → Economica si trova Prova il ribasso, se abilitato. Solo se compare Computo e offerta economica si può usare Importa computo o elenco prezzi. Se manca, verificare configurazione e permessi. Evitare i preventivi cliente. Per una gara vinta controllare Apri la commessa e le voci già presenti."],
  [[/app di cantiere|portale personale/, /operaio|dipendente|accesso/],
    "Nella scheda della persona controllare lo stato dell’app. Per il primo accesso cercare Dagli l’app, se disponibile. Verificare il recapito prima di condividere il link."],
  [[/pagina|schermata/, /mi trovo|sono (?:ora|adesso)|pagina sono|riferimento|vedi|(?:pagina|schermata) (?:attuale|aperta)|(?:silvio|assistente).*questa pagina/],
    "Se manca il contesto, chiedere il titolo della schermata. Solo se nella chat appare Riferimento disattivato, suggerire Usa pagina. Non dichiarare di vedere lo schermo."],
];

function pertinenti(domanda: string) {
  const testo = domanda.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return percorsi.filter(([regole]) => regole.every(r => r.test(testo)));
}

// Il comando guida_a restituisce la scheda precisa prima delle regole generiche
// della RPC. La pagina Guide continua a filtrare il catalogo secondo i permessi.
export function schedaOperativaSilvio(operazione: unknown) {
  if (typeof operazione !== "string") return;
  const schede = pertinenti(operazione).filter(([, , id]) => id);
  if (!schede.length) return;
  return {
    ok: true, operazione, precompila: false,
    spiegazione: schede.map(([, frase]) => frase).join("\n"),
    route_path: "/azienda/guide",
    query_params: schede.length === 1 ? { guida: schede[0][2] } : {},
  };
}

export function guidaOperativaSilvio(domanda: string) {
  const istruzioni = pertinenti(domanda).map(([, frase]) => frase);
  return istruzioni.length ? [
    "\n\n# Guide operative di prodotto",
    "Usa solo le istruzioni pertinenti alla richiesta, nel rispetto dei permessi e delle sezioni attive. Sono indicazioni generali, non attestano dati, azioni eseguite o funzioni abilitate per questa azienda.",
    ...istruzioni,
  ].join("\n") : "";
}
