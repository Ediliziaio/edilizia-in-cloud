import { calcolaIvaContratto, importoSaldoFinale } from "../_shared/calcoloCommessa.mjs";
import { fatturatoPeriodo, normalizzaRegistroVendite } from "./registroVendite.mjs";
import { moduloAttivo } from "../_shared/moduloAttivo.ts";
import { assertCommercialServiceSurface } from "../_shared/commercialService.ts";
// 17/11/2026: ripubblicata per shared/piano-cantiere (rese di partenza e rese dell'azienda per lavorazione).
// 22/12/2026: ripubblicata per planimetria-genera/costruisci (porte vicine a uno spigolo sporgente).
// 22/12/2026: ripubblicata per shared/planimetrie (stanze, percorsi degli impianti e quantità come nell'editor).
// ═══════════════════════════════════════════════════════════════════════════
// platform-mcp — Server MCP nativo di Edilizia in Cloud
//
// Espone la piattaforma come server MCP (Model Context Protocol, transport
// Streamable HTTP stateless) così Claude Code / Claude Desktop / qualsiasi
// client MCP può operare direttamente: creare contatti, opportunità, attività,
// inviare email, leggere commesse e statistiche. Niente token esterni: le
// chiavi sono emesse e revocate dalla piattaforma (/admin/impostazioni/api-mcp)
// e vivono nella tabella api_keys (hash SHA-256, mai in chiaro).
//
// Autenticazione : header `x-api-key: eic_live_…` (o Authorization: Bearer).
// Ambito         : chiave con company_id → opera SOLO su quell'azienda;
//                  chiave piattaforma (company_id NULL, super admin) → tutte,
//                  passando `company` (nome o UUID) ai tool che lo richiedono.
// Rate limit     : per-minuto e per-giorno dalla riga della chiave.
// Audit          : ogni tools/call → api_usage_log (endpoint = mcp:<tool>).
//
// Config deploy  : verify_jwt = false (l'auth è la API key, non il JWT utente).
//
// Collegamento da Claude Code:
//   claude mcp add edilizia --transport http \
//     https://<ref>.supabase.co/functions/v1/platform-mcp \
//     --header "x-api-key: eic_live_..."
// ═══════════════════════════════════════════════════════════════════════════

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/headers.ts";
import { sendEmailUnified } from "../_shared/sendEmailUnified.ts";
import {
  type KeyCtx, type ToolDef, ToolError, erroreLeggibile, authorizePrincipal, assertToolSucceeded,
  sha256Hex, hasScope, isSensitiveScope, richiedeConferma, scopesPerLivello, str, num, intLimit, resolveCompany, UUID_RE, pagina, cursoreSchema, dataReale,
} from "./lib.ts";
import { SILVIO_TOOLS } from "./silvioTools.ts";
import { PLATFORM_TOOLS, ISTRUZIONI_PIATTAFORMA } from "./platformTools.ts";
import { controlliPasso, riferimentiPasso, statoLavoro } from "./lavori.ts";
import { rispostaPdf, incorporaClassico } from "./pdfChat.ts";
import { COMPUTO_NATIVO_TOOLS } from "./computoNativo.ts";
import { COMPUTI_MCP, MODELLI_VENDITA_TOOLS, interventoNegato } from "./modelliTools.ts";
import { OPERAZIONI_TOOLS } from "./operazioniTools.ts";
import { clienteUtente, URL_APP, AZIENDA_TOOLS, PONTE_SILVIO_TOOLS, ALTRI_TOOLS, COMPLETI_TOOLS } from "./aziendaTools.ts";
import { ASSISTENZA_PIATTAFORMA_TOOLS, ASSISTENZA_AZIENDA_TOOLS } from "./assistenzaTools.ts";
import { AUTOMAZIONI_TOOLS } from "./automazioniTools.ts";
import { CRM_AVANZATO_TOOLS } from "./crmAvanzatoTools.ts";
import { RENDER_TOOLS } from "./renderTools.ts";
import { avvisaPropostaInAttesa } from "./avvisoProposta.ts";
import { PREVENTIVO_TOOLS } from "./preventivoTools.ts";
import { CLIENTI_TOOLS, CAMPI_CLIENTE_COMMESSA, risolviCliente, pulisci, intestatarioPreventivo } from "./clientiTools.ts";
import { MARKETING_VENDITA_TOOLS } from "./marketingVenditaTools.ts";
import { type Attore, motivoNegato, destinazioneNegata, moduloStrumento, richiedeSessionePersonale } from "./permessiStrumenti.ts";
import { ruoloPrincipaleSilvio } from "../_shared/ruoloSilvio.ts";
import { avvisaSuperAdmin } from "../_shared/avvisaSuperAdmin.ts";
import { argumentError, canonicalJson, isRecord, validOAuthClaims, validRpcMessage } from "./protocol.ts";

const SUPPORTED_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const LATEST_PROTOCOL = "2025-06-18";
const SERVER_INFO = { name: "edilizia-in-cloud", version: "1.1.0" };

const SERVER_INSTRUCTIONS = `Sei collegato a Edilizia in Cloud, gestionale per imprese edili italiane.
Convenzioni: i tool che operano su dati aziendali accettano il parametro "company" (nome o UUID dell'azienda);
con un collegamento aziendale opera solo nell’impresa autorizzata. Se la destinazione è diversa fermati e richiedi il cambio di collegamento.
Valori: gli importi sono in euro (numero), le date in formato YYYY-MM-DD.
Stati opportunità: open | won | lost. Stati attività: da_fare | in_corso | completata.
Per lavori a più passaggi con OAuth genera un lavoro_id UUID, riusalo nelle scritture e comunicalo. Per riprendere consulta stato_lavoro e verifica i dati prima del prossimo passo.
Per ogni scrittura genera un request_id UUID e riusa LO STESSO UUID e gli stessi argomenti nei retry.
Non ripetere con un nuovo UUID un invio con esito incerto. Prima degli invii mostra destinatario e testo
all'utente e richiedi conferma esplicita: confirmed=true. Email accodata non significa consegnata;
usa stato_invio. Usa WhatsApp solo se disponibile tra gli strumenti autorizzati.
Per un nuovo preventivo usa crea_preventivo. Salva una bozza Preventivo / computo metrico come nell’app. Per interventi specialistici consulta catalogo_modelli_vendita.
Chiedi chiarimenti se il modello è ambiguo. Non sostituire mai quello richiesto.
Per ogni intervento usa chiave e strumento indicati, chiedi le misure e i prezzi mancanti, mostra il riepilogo prima di creare.
Per più date usa addetti_programmazione, disponibilita_squadra e anteprima_piano_squadra. Solo dopo conferma usa salva_piano_squadra. Verifica le consegne separatamente. Per il margine usa conto_economico_commessa includendo nella simulazione solo extra ancora da sostenere. Per preparare turni scegli addetti_programmazione e anteprima_turno_cantiere. Salva solo dopo conferma. La pubblicazione è separata e può aprire accessi e avvisare tutta la squadra. Richiedi autorizzazione esplicita dopo anteprima_pubblicazione_cantieri.
Per il calendario cantieri usa la vista personale, oppure quella di squadra solo se richiesta e consentita. Distingui le bozze dalle giornate pubblicate. Per il reso al fornitore scegli l’ingresso con verifica_righe_ddt e usa anteprima_reso_fornitore. Per trovare le linee della fattura usa righe_fattura_fornitore.
Se il DDT arriva dopo il carico usa ddt_per_ricezioni_oda e collega_ddt_ricezione. Per rettificare una quota leggi ricezioni_per_fattura e, se presente una nota, note_credito_per_ricezione. Richiedi quantità e motivo.
Se arriva merce con matricole e DDT verifica la riga con verifica_righe_ddt e anteprima_ricevi_matricole_ddt. Per il lotto controlla lotti_magazzino e matricole_lotto. Associare non sposta scorte. Non inventare matricole o scadenze.
Per i rientri usa materiali_restituibili_commessa. Verifica le matricole reali con cerca_matricola. Per arrivi senza DDT usa anteprima_matricole_oda. Per riconciliare una fattura usa ricezioni_per_fattura e conferma con l’utente che si tratta dello stesso articolo prima del collegamento. Non caricare due volte la merce.
Per rettificare un rapportino o una sua voce mostra le differenze e il motivo prima della conferma. Non cambiare ore derivate dalle presenze.
Per superfici in metri quadrati usa simula_superficie_computo. Chiedi quali aperture sottrarre, mostra misure e differenza di prezzo. La simulazione non salva varianti.
Per i computi metrici di commessa usa computi_commessa e voci_computo_commessa. Crea una variante solo su richiesta, in bozza da un contrattuale, dopo anteprima e conferma.
Per gli acquisti usa fabbisogno_acquisti_commessa e crea_bozza_ordine_materiali dopo conferma. Un preavviso non dimostra l’arrivo. Prima del carico usa verifica_righe_ddt, anteprima_ingresso_ddt e solo dopo conferma fisica conferma_ingresso_ddt. Ricontrolla i movimenti e il residuo.
Per i modelli delle lavorazioni consulta modelli_computo e voci_modello_computo. Chiedi le dimensioni effettive e conferma i prezzi, anche quando sono presenti nella versione salvata.
Cerca i prodotti in lista_listino e conserva famiglia_id. Se l'utente vuole aggiungere un prodotto mancante usa carica_voce_listino solo con permesso e prezzo confermato.
Per le bozze specialistiche esistenti usa cerca_preventivi_intervento. Rileggi le voci con dettaglio_preventivo_intervento dopo eventuali calcoli. Genera il PDF con pdf_preventivo_chat (chiave, progetto_id e revisione), mostra direttamente il link temporaneo e specifica che è una copia. Non sostituire il PDF con la scheda.
Per il modello Fotovoltaico usa catalogo_fotovoltaico → crea_componente_fotovoltaico se richiesto →
crea_preventivo_fotovoltaico → documento_fotovoltaico → pdf_preventivo_chat. Per riprendere una bozza usa cerca_progetto_fotovoltaico. Con il modulo attivo non ripiegare sul generico. Chiedi i dati mancanti.
Per un obiettivo di margine usa simula_margine_preventivo con costi netti confermati e ricavi al netto di IVA e sconti. Per i computi specifica bozza_id e revisione. Simula le ore extra solo con costo orario confermato. Chiedi i costi mancanti. Non modificare i prezzi senza conferma.
Per collegare una bozza specializzata a una trattativa rileggi dettaglio_preventivo_intervento e lista_opportunita, conferma con l’utente il possibile aggiornamento del valore CRM e usa collega_preventivo_opportunita. Rileggi entrambe dopo il collegamento.
Per salvare una bozza email di un preventivo specializzato verifica caselle_email_personali e dettaglio_preventivo_intervento, mostra mittente, destinatario, testo e versione e chiedi conferma per bozza_email_preventivo. La bozza resta nella posta senza invio.
Per una nuova commessa diretta con righe, rate e fasi usa anteprima_commessa_diretta, mostra imponibile, IVA, scadenze e dati mancanti. Solo dopo conferma usa salva_commessa_completa con identica revisione. Non sostituire la conversione di un preventivo.
Per trasformare un intervento firmato in commessa usa anteprima_commessa_intervento. Mostra tutte le pagine e le esclusioni, poi dopo conferma usa converti_commessa_intervento con identiche opzioni e revisione. Non usare crea_commessa per aggirare un blocco.
Per un PDF firmato imposta solo_firmato=true. Non rigenerare un PDF in sostituzione di un originale.
Conserva famiglia_id per ogni voce del listino. Modelli classici solo per consultazione dello storico.
Prima di creare una commessa cerca se esiste già. Se manca il cliente chiedilo, usa cerca_clienti, disambigua eventuali omonimi e usa cliente_id. Se il cliente è nuovo, chiedi anche il permesso di creare l’anagrafica. Mostra azienda, cliente, descrizione, importo, IVA, indirizzo, date e dati mancanti. Chiedi «Confermi la creazione della commessa?» e attendi una risposta esplicita prima di inviare confirmed=true. Se cambia un dato ripeti il riepilogo. Non usare il comando rapido per saltare righe, rate o fasi. Per i preventivi basta cliente_nome (meglio con email o telefono): il collegamento a cliente o contatto è automatico.
Voci libere: in crea_preventivo e crea_preventivo_intervento una voce senza famiglia_id è una voce libera con descrizione e prezzo scelti dall'utente. Se il listino non ha la voce, non bloccarti: proponi la voce libera e chiedi il prezzo.
File della chat: una planimetria caricata va trasformata in pianta con disegna_planimetria (file=percorso), un computo con importa_computo; caricato e basta, il file non compare nell'app. Render: foto caricata con tipo foto_render, poi genera_render dopo conferma del credito, poi stato_render.
Per il computo accettato usa anteprima_commessa_preventivo_computo, mostra le condizioni e chiedi conferma per converti_preventivo_computo. Se richiede_app apri il modulo precompilato.
Solo per preventivi classici esistenti usa modifica_preventivo, pdf_preventivo, bozza_email_preventivo_classico, invia_preventivo_in_firma, accetta_preventivo_firmato e trasforma_preventivo_in_commessa. Senza documento firmato il preventivo non si accetta.
Senza modulo Fotovoltaico proponi un computo a voci libere solo con conferma esplicita.
Mostra cliente, voci, sconto e IVA prima di crea_preventivo. Restituisci sempre il link apri. Per una bozza nativa usa cerca_preventivi_computo, leggi_preventivo_computo e pdf_preventivo_computo con la versione riletta. Mostra il link temporaneo della copia. Per la firma apri l’editor.
Per cambiare prezzi, quantità, IVA o sconto mostra anteprima_revisione_preventivo_computo e chiedi conferma prima di salva_revisione_preventivo_computo. Se la versione cambia, ripeti l’anteprima. Non usare bozza_id come quote_id o progetto_id.
Per portare in Edilizia in Cloud una planimetria o un computo allegati in chat:
su ChatGPT carica_file_dalla_chat; altrimenti link_caricamento e, se puoi eseguire codice, carica tu il file con il
comando di «caricamento_diretto» (se no, dai all'utente il «link»). Poi leggi_file_caricato / importa_computo.
Lavori con i permessi dell'utente che ti ha collegato: se uno strumento è negato, dillo e non cercare strade alternative.
Se questo collegamento è a livello "proponi", una scrittura
non esegue subito: finisce in coda per l'approvazione di un amministratore e lo strumento te lo dice nella risposta —
verifica con stato_proposta senza ripetere la chiamata. Prima di uno spostamento o un'iscrizione di
massa (automazioni, tag, liste, pipeline) usa prima dry_run=true, mostra l'esito previsto e solo dopo conferma esplicita
ripeti senza dry_run. Assistenza clienti: assistenza_leggi/assistenza_rispondi/assistenza_chiudi (piattaforma),
lista_ticket_assistenza/ticket_assistenza (azienda). Automazioni: crea_automazione nasce sempre in bozza, non attiva;
attiva_automazione e iscrivi_contatto sono azioni sensibili (confirmed=true, contano nel tetto giornaliero). CRM: oltre
a crea/modifica_contatto e le opportunità, hai lista_pipeline, sposta_opportunita, segna_vinta/segna_persa,
cronologia_contatto per la linea del tempo completa di un contatto. Marketing e vendita: prossime_azioni è il punto di
partenza per "cosa devo fare oggi" (lead da richiamare, follow-up scaduti, preventivi in scadenza, in un solo elenco
ordinato con motivo). Prima di registra_preavviso_ddt leggi dettaglio_ordine_acquisto e verifica i DDT già attesi.
Per le gare consulta fascicolo_gara prima di apri_pratica_gara. La pratica è solo interna.
Per i social usa anteprima_post_social prima di ogni modifica e chiedi conferma della versione corrente.
Una programmazione attiva la pubblicazione futura. Non presentarla come contenuto già pubblicato.
Per le differenze tra DDT e consegne usa verifica_righe_ddt.`;

// Tipi e helper (KeyCtx, ToolDef, ToolError, resolveCompany, str/num/…) sono in
// ./lib.ts, condivisi con silvioTools.ts.

// ── Registry dei tool ────────────────────────────────────────────────────────

const TOOLS_MANUALI: ToolDef[] = [
  statoLavoro(nome=>TOOLS.find(t=>t.name===nome),visibile),
  {
    name:"le_mie_proposte",
    description:"Elenca le tue proposte di questo collegamento. Continua fino a cursore nullo anche se la pagina è vuota. Solo eseguita indica successo. Per approvare serve un altro amministratore nell’app.",
    scope:"tasks:read",
    inputSchema:{type:"object",properties:{cursore:cursoreSchema},additionalProperties:false},
    handler:async(admin,ctx,args)=>{
      const pag=pagina(args,20);
      const {data,error}=await admin.rpc("mcp_proposte_personali",{
        p_grant:ctx.id,p_actor:ctx.created_by,p_company:ctx.company_id,p_ambito:ctx.ambito,p_posizione:pag.inizio,
      });
      if(error || !Array.isArray(data)) throw new ToolError("Elenco proposte non disponibile. Se conosci l’ID verifica stato_proposta.");
      const proposte=data.slice(0,20).flatMap(r=>{
        const origine=TOOLS.find(t=>t.name===r?.strumento);
        if(!origine?.scope || origine.scope.endsWith(":read") || !visibile(ctx,origine)
          || !isRecord(r.destinazione) || destinazioneNegata(ctx.attore,origine.name,r.destinazione)) return [];
        return [{proposta_id:r.id,strumento:origine.name,stato:r.stato,scadenza:r.scadenza,
          decisa_il:r.decisa_il,completata_il:r.completata_il,eseguita:r.stato==="eseguita"}];
      });
      return {proposte,prossimo_cursore:data.length>20?pag.fine:null};
    },
  },
  {
    name:"stato_proposta",
    description:"Verifica una proposta del tuo collegamento per ID. Solo lo stato eseguita indica il completamento. Non ripetere la scrittura.",
    scope:"tasks:read",
    inputSchema:{type:"object",properties:{proposta_id:{type:"string",format:"uuid"}},required:["proposta_id"],additionalProperties:false},
    handler:async(admin,ctx,args)=>{
      const {data,error}=await admin.rpc("mcp_stato_proposta",{
        p_id:args.proposta_id,p_grant:ctx.id,p_actor:ctx.created_by,p_company:ctx.company_id,p_ambito:ctx.ambito,
      });
      const origine=TOOLS.find(t=>t.name===data?.strumento);
      if(error || !origine?.scope || origine.scope.endsWith(":read") || !visibile(ctx,origine)
        || !isRecord(data.destinazione) || destinazioneNegata(ctx.attore,origine.name,data.destinazione)){
        throw new ToolError("Proposta non disponibile per questo collegamento.");
      }
      return {proposta_id:args.proposta_id,strumento:origine.name,stato:data.stato,scadenza:data.scadenza,
        decisa_il:data.decisa_il,completata_il:data.completata_il,eseguita:data.stato==="eseguita"};
    },
  },
  {
    name: "guida_piattaforma",
    description: "Verifica ruolo, ambito e capacità effettive di questo collegamento. Usa cerca per trovare azioni per argomento, con parametri obbligatori e modalità di esecuzione.",
    scope: null,
    inputSchema: { type: "object", properties: {cursore:cursoreSchema,cerca:{type:"string",minLength:1,maxLength:100}}, additionalProperties: false },
    handler: async (_admin, ctx,args) => {
      const parole=str(args.cerca)?.toLowerCase().split(/\s+/).filter(Boolean);
      const pag = pagina(args, 20);
      const strumenti=TOOLS.filter(t=>visibile(ctx,t));
      const risultati=parole?.length ? strumenti.filter(t=>parole.every(p=>
        (t.name+" "+t.description).toLowerCase().includes(p))) : [];
      return {
        piattaforma: "Edilizia in Cloud — gestionale per imprese edili italiane",
        chiave: { nome: ctx.name, ambito: ctx.company_id ? "azienda singola" : "piattaforma (area superadmin, tutte le aziende)", scopes: ctx.scopes },
        convenzioni: istruzioniPer(ctx),
        livello: ctx.livello,
        azienda_id:ctx.company_id,
        ruolo:ctx.ambito==="piattaforma"?"super_admin":ctx.attore?.ruolo,
        tool_disponibili: strumenti.map(t=>t.name),
        // Perché uno strumento manca: prima l'assistente non lo trovava e non sapeva dirlo.
        ...(parole?.length?{non_disponibili:TOOLS.filter(t=>!visibile(ctx,t) && !t.scope?.startsWith("platform:")
          && parole.every(p=>(t.name+" "+t.description).toLowerCase().includes(p))).slice(0,10)
          .map(t=>({nome:t.name,motivo:!hasScope(ctx,t.scope)?"Non compreso nel livello di accesso di questo collegamento.":(negatoAllAttore(ctx,t)??"Non disponibile.")}))}:{}),
        ...(parole?.length?{totale:risultati.length,prossimo_cursore:pag.fine < risultati.length ? pag.fine : null,azioni:risultati.slice(pag.inizio,pag.fine).map(t=>({
          nome:t.name,descrizione:t.description,obbligatori:toolToMcp(t).inputSchema.required??[],
          modalita:!t.scope||t.scope.endsWith(":read")?"lettura":ctx.livello==="proponi"?"proposta":"scrittura",
        }))}:{}),
      };
    },
  },
  {
    name: "lista_aziende",
    description: "Elenca le aziende della piattaforma (solo chiavi piattaforma). Filtro opzionale sul nome.",
    scope: "companies:read",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "Filtro sul nome (contiene)" } },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      if (ctx.company_id) throw new ToolError("Questa chiave è limitata a una sola azienda: lista_aziende non è disponibile.");
      let q = admin.from("companies").select("id, name, created_at").order("name").limit(50);
      const query = str(args.query);
      if (query) q = q.ilike("name", `%${query}%`);
      const { data, error } = await q;
      if (error) throw error;
      return { aziende: data ?? [], nota: "Passa il nome o l'UUID come parametro 'company' agli altri tool." };
    },
  },
  {
    name: "statistiche_azienda",
    description: "KPI rapidi di un'azienda: contatti, opportunità aperte, commesse, fatturato (imponibile) anno corrente.",
    scope: "stats:read",
    inputSchema: {
      type: "object",
      properties: { company: { type: "string", description: "Nome o UUID azienda (obbligatorio per chiavi piattaforma)" } },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const oggi = new Intl.DateTimeFormat("sv-SE", {timeZone:"Europe/Rome"}).format(new Date());
      const year = Number(oggi.slice(0,4));
      const domani = new Date(Date.parse(oggi+"T00:00:00Z")+86400000).toISOString().slice(0,10);
      const [contacts, oppOpen, orders] = await Promise.all([
        admin.from("marketing_contacts").select("id", { count: "exact", head: true }).eq("company_id", company.id),
        admin.from("marketing_opportunities").select("id", { count: "exact", head: true }).eq("company_id", company.id).eq("status", "open").is("deleted_at", null),
        admin.from("orders").select("id", { count: "exact", head: true }).eq("company_id", company.id).neq("order_type", "interna"),
      ]);
      for (const query of [contacts, oppOpen, orders]) {
        if (query.error) throw new ToolError(query.error.message);
      }
      // Stessa RPC autenticata e stessi calcoli di useDashboardBillingKPI.
      // Evita somme parziali anche se il controllo collisioni blocca lo snapshot.
      let imponibile: number | null = null;
      if (ctx.kind === "oauth" && ctx.tokenUtente && ctx.company_id === company.id) {
        const { data, error } = await clienteUtente(ctx).rpc("fattura_registro_vendite_snapshot",{p_company:company.id});
        if (!error) {
          const righe = normalizzaRegistroVendite(data);
          imponibile = fatturatoPeriodo(righe,year+"-01-01",domani).imponibile;
        }
      }
      return {
        azienda: company.name,
        contatti: contacts.count ?? 0,
        opportunita_aperte: oppOpen.count ?? 0,
        commesse: orders.count ?? 0,
        fatturato_imponibile_anno: imponibile,
        fonte_fatturato: "Registro vendite EIC, documenti nativi e importati, imponibile al netto delle note di credito",
        dal: year+"-01-01", al: oggi,
        ...(imponibile === null ? {nota:ctx.kind !== "oauth" || !ctx.company_id
          ? "Il fatturato richiede un collegamento personale aziendale."
          : "Fatturato non verificabile. Verifica accesso e completezza del registro vendite in EIC."} : {}),
        anno: year,
      };
    },
  },
  {
    name: "cerca_contatti",
    description: "Cerca contatti CRM per nome, email o telefono. Ritorna id, anagrafica, fonte e città.",
    scope: "contacts:read",
    inputSchema: {
      type: "object",
      properties: {
        cursore: cursoreSchema,
        query: { type: "string", description: "Testo da cercare in nome/cognome/email/telefono" },
        limit: { type: "number", description: "Max risultati (default 20, max 50)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const pag = pagina(args, intLimit(args.limit, 20, 50));
      let q = admin.from("marketing_contacts")
        .select("id, first_name, last_name, email, phone, city, province, source, created_at")
        .eq("company_id", company.id)
        .order("created_at", { ascending: false })
        .order("id").range(pag.inizio, pag.fine);
      const query = str(args.query);
      if (query) {
        const like = `%${query.replace(/[,()%_]/g, " ").trim()}%`;
        q = q.or(`first_name.ilike.${like},last_name.ilike.${like},email.ilike.${like},phone.ilike.${like}`);
      }
      const { data: righe, error } = await q;
      const { righe: data, prossimo_cursore } = pag.estrai(righe ?? []);
      if (error) throw error;
      return { azienda: company.name, prossimo_cursore, contatti: data ?? [] };
    },
  },
  {
    name: "crea_contatto",
    description: "Crea un contatto CRM. Provincia/regione vengono arricchite in automatico dalla città.",
    scope: "contacts:write",
    inputSchema: {
      type: "object",
      properties: {
        first_name: { type: "string", description: "Nome (obbligatorio)" },
        last_name: { type: "string" },
        email: { type: "string" },
        phone: { type: "string" },
        city: { type: "string" },
        source: { type: "string", description: "Fonte del lead (default: api)" },
        notes: { type: "string" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      required: ["first_name"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const first_name = str(args.first_name);
      if (!first_name) throw new ToolError("first_name obbligatorio");
      const { data, error } = await admin.from("marketing_contacts").insert({
        company_id: company.id,
        first_name,
        last_name: str(args.last_name),
        email: str(args.email),
        phone: str(args.phone),
        city: str(args.city),
        source: str(args.source) ?? "api",
        notes: str(args.notes),
      }).select("id, first_name, last_name, email, city, province, region").single();
      if (error) throw error;
      return { creato: true, azienda: company.name, contatto: data };
    },
  },
  {
    name: "lista_opportunita",
    description: "Elenca opportunità di vendita (nome, valore €, stato open/won/lost, contatto).",
    scope: "opportunities:read",
    inputSchema: {
      type: "object",
      properties: {
        cursore: cursoreSchema,
        status: { type: "string", enum: ["open", "won", "lost"], description: "Filtro stato" },
        query: { type: "string", description: "Filtro sul nome opportunità" },
        limit: { type: "number", description: "Max risultati (default 20, max 50)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const pag = pagina(args, intLimit(args.limit, 20, 50));
      let q = admin.from("marketing_opportunities")
        // Le note non stanno più sull'opportunità: dal 23/09/2026 il campo
        // viene svuotato e il testo finisce nel registro (marketing_contact_notes),
        // da cui si prende l'ultima (ordine e tetto valgono sull'annidata).
        .select("id, name, value, status, source, expected_close_date, created_at, updated_at, contact:marketing_contacts(id, first_name, last_name, email), note:marketing_contact_notes(content, created_at)")
        .eq("company_id", company.id)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .order("created_at", { referencedTable: "note", ascending: false })
        .limit(1, { referencedTable: "note" })
        .order("id").range(pag.inizio, pag.fine);
      const status = str(args.status);
      if (status) q = q.eq("status", status);
      const query = str(args.query);
      if (query) q = q.ilike("name", `%${query}%`);
      const { data: righe, error } = await q;
      const { righe: data, prossimo_cursore } = pag.estrai(righe ?? []);
      if (error) throw error;
      // L'annidata torna comunque come elenco: qui è una nota sola.
      const opportunita = (data ?? []).map((riga: Record<string, unknown>) => {
        const { note, ...resto } = riga;
        if (!ctx.attore?.admin && ctx.attore?.permessi?.can_view_order_amounts === false) delete resto.value;
        if (!ctx.attore?.admin && ctx.attore?.permessi?.can_view_marketing_contacts !== true) {
          delete resto.contact;
          return resto;
        }
        const ultima = Array.isArray(note) ? note[0] : null;
        return { ...resto, ultima_nota: ultima?.content ?? null, ultima_nota_del: ultima?.created_at ?? null };
      });
      return { azienda: company.name, prossimo_cursore, opportunita };
    },
  },
  {
    name: "crea_opportunita",
    description: "Crea un'opportunità di vendita nella pipeline predefinita. Se passi contact_email e il contatto non esiste, viene creato.",
    scope: "opportunities:write",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Titolo opportunità (obbligatorio)" },
        value: { type: "number", description: "Valore stimato in euro" },
        contact_id: { type: "string", description: "UUID contatto esistente" },
        contact_email: { type: "string", description: "In alternativa: email del contatto (creato se non esiste)" },
        contact_name: { type: "string", description: "Nome e cognome del contatto: basta questo, se non c'è viene creato" },
        source: { type: "string", description: "Fonte (default: api)" },
        notes: { type: "string" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      required: ["name"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const name = str(args.name);
      if (!name) throw new ToolError("name obbligatorio");

      // Pipeline + primo stage predefiniti dell'azienda
      const { data: pipeline } = await admin.from("marketing_pipelines")
        .select("id").eq("company_id", company.id).order("created_at").limit(1).maybeSingle();
      if (!pipeline) throw new ToolError(`L'azienda ${company.name} non ha ancora una pipeline: creala dall'app (Marketing → Opportunità).`);
      const { data: stage } = await admin.from("marketing_pipeline_stages")
        .select("id").eq("pipeline_id", pipeline.id).order("position").limit(1).maybeSingle();
      if (!stage) throw new ToolError("La pipeline non ha fasi configurate.");

      // Contatto: id esplicito, oppure lookup/creazione per email
      let contactId = str(args.contact_id);
      if (contactId) {
        if (!UUID_RE.test(contactId)) throw new ToolError("contact_id: UUID non valido");
        const { data, error } = await admin.from("marketing_contacts").select("id")
          .eq("company_id", company.id).eq("id", contactId).maybeSingle();
        if (error || !data) throw new ToolError("Contatto non trovato nell'azienda");
      }
      const contactEmail = str(args.contact_email);
      if (!contactId && contactEmail) {
        const { data: existing } = await admin.from("marketing_contacts")
          .select("id").eq("company_id", company.id).ilike("email", contactEmail).limit(1).maybeSingle();
        if (existing) {
          contactId = existing.id;
        } else {
          const fullName = str(args.contact_name) ?? contactEmail.split("@")[0];
          const [first, ...rest] = fullName.split(/\s+/);
          const { data: created, error: cErr } = await admin.from("marketing_contacts").insert({
            company_id: company.id, first_name: first, last_name: rest.join(" ") || null,
            email: contactEmail, source: str(args.source) ?? "api",
          }).select("id").single();
          if (cErr) throw cErr;
          contactId = created.id;
        }
      }
      // Solo il nome, senza email: si cerca il contatto per nome e, se manca, lo si crea.
      if (!contactId && str(args.contact_name)) {
        contactId = (await intestatarioPreventivo(admin, company.id, { nome: str(args.contact_name)!, soloContatto: true })).contact_id;
      }
      if (!contactId) throw new ToolError("Per collegare l'opportunità a un contatto serve almeno il nome (contact_name), oppure contact_email o contact_id.");

      const { data, error } = await admin.from("marketing_opportunities").insert({
        company_id: company.id,
        pipeline_id: pipeline.id,
        stage_id: stage.id,
        contact_id: contactId,
        name,
        value: num(args.value),
        source: str(args.source) ?? "api",
        notes: str(args.notes),
      }).select("id, name, value, status").single();
      if (error) throw error;
      return { creata: true, azienda: company.name, opportunita: data };
    },
  },
  {
    name: "aggiorna_opportunita",
    description: "Aggiorna un'opportunità: stato (open/won/lost), valore o note. won_at/lost_at sono gestiti in automatico.",
    scope: "opportunities:write",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "UUID opportunità (obbligatorio)" },
        status: { type: "string", enum: ["open", "won", "lost"] },
        value: { type: "number" },
        notes: { type: "string" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      required: ["id"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const id = str(args.id);
      if (!id || !UUID_RE.test(id)) throw new ToolError("id opportunità (UUID) obbligatorio");
      const patch: Record<string, unknown> = {};
      const status = str(args.status);
      if (status) {
        if (!["open", "won", "lost"].includes(status)) throw new ToolError("status deve essere open|won|lost");
        patch.status = status;
      }
      if (num(args.value) !== null) patch.value = num(args.value);
      // Il testo scritto qui diventa una nota datata del registro: lo sposta il
      // trigger nota_scheda_nel_registro, il campo resta vuoto (23/09/2026).
      if (str(args.notes)) patch.notes = str(args.notes);
      if (Object.keys(patch).length === 0) throw new ToolError("Nessun campo da aggiornare (status/value/notes)");
      const { data, error } = await admin.from("marketing_opportunities")
        .update(patch).eq("id", id).eq("company_id", company.id)
        .select("id, name, value, status").maybeSingle();
      if (error) throw error;
      if (!data) throw new ToolError("Opportunità non trovata per questa azienda");
      const nascondi = !ctx.attore?.admin && ctx.attore?.permessi?.can_view_order_amounts === false;
      return { aggiornata: true, opportunita: nascondi ? { ...data, value: undefined } : data };
    },
  },
  {
    name: "lista_attivita",
    description: "Elenca attività/task (titolo, stato da_fare/in_corso/completata, priorità, scadenza).",
    scope: "tasks:read",
    inputSchema: {
      type: "object",
      properties: {
        cursore: cursoreSchema,
        status: { type: "string", enum: ["da_fare", "in_corso", "completata"] },
        limit: { type: "number", description: "Max risultati (default 20, max 50)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const pag = pagina(args, intLimit(args.limit, 20, 50));
      let q = admin.from("tasks")
        .select("id, title, notes, status, priority, due_date, category, created_at")
        .eq("company_id", company.id)
        .order("created_at", { ascending: false })
        .order("id").range(pag.inizio, pag.fine);
      const status = str(args.status);
      if (status) q = q.eq("status", status);
      const { data: righe, error } = await q;
      const { righe: data, prossimo_cursore } = pag.estrai(righe ?? []);
      if (error) throw error;
      return { azienda: company.name, prossimo_cursore, attivita: data ?? [] };
    },
  },
  {
    name: "crea_attivita",
    description: "Crea un'attività/promemoria (stato iniziale: da_fare).",
    scope: "tasks:write",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Titolo (obbligatorio)" },
        notes: { type: "string" },
        due_date: { type: "string", description: "Scadenza YYYY-MM-DD" },
        priority: { type: "string", enum: ["bassa", "normale", "alta"], description: "Default: normale" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      required: ["title"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const title = str(args.title);
      if (!title) throw new ToolError("title obbligatorio");
      const due = str(args.due_date);
      if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new ToolError("due_date deve essere YYYY-MM-DD");
      const { data, error } = await admin.from("tasks").insert({
        company_id: company.id,
        title,
        notes: str(args.notes),
        due_date: due,
        priority: str(args.priority) ?? "normale",
        created_by: ctx.created_by,
      }).select("id, title, status, priority, due_date").single();
      if (error) throw error;
      return { creata: true, azienda: company.name, attivita: data };
    },
  },
  {
    name: "cerca_commesse",
    description: "Cerca commesse visibili per codice, descrizione e stato. Per lo staff con sole assegnazioni restituisce soltanto le commesse affidate direttamente all’utente. Continua con prossimo_cursore.",
    scope: "orders:read",
    inputSchema: {
      type: "object",
      properties: {
        cursore: cursoreSchema,
        query: { type: "string", description: "Testo in codice o descrizione" },
        status: { type: "string", description: "Filtro stato commessa" },
        limit: { type: "number", description: "Max risultati (default 20, max 50)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const limite = intLimit(args.limit, 20, 50);
      const pag = pagina(args, limite);
      if (!ctx.attore?.admin) {
        if (ctx.kind !== "oauth" || !ctx.company_id || !ctx.tokenUtente) throw new ToolError("Serve un collegamento personale aziendale.");
        const {data,error} = await clienteUtente(ctx).rpc("mcp_commesse_visibili",{
          p_company:company.id, p_query:str(args.query), p_status:str(args.status),
          p_posizione:pag.inizio, p_limite:limite,
        });
        if (error || !Array.isArray(data)) throw new ToolError("Impossibile verificare le commesse autorizzate. Controlla il collegamento e i permessi in EIC.");
        const {righe,prossimo_cursore}=pag.estrai(data);
        const importi=ctx.attore?.permessi?.can_view_order_amounts===true;
        return {azienda:company.name,prossimo_cursore,
          perimetro:ctx.attore?.permessi?.only_assigned?"assegnate direttamente":"visibili in EIC",
          commesse:righe.map(r=>importi?r:{...r,total_amount:undefined})};
      }
      let q = admin.from("orders")
        .select("id, order_code, description, status, total_amount, percentuale_avanzamento, work_start_date, work_end_date")
        .eq("company_id", company.id).is("deleted_at", null)
        .order("created_at", { ascending: false })
        .order("id").range(pag.inizio, pag.fine);
      const query = str(args.query);
      if (query) {
        const like = `%${query.replace(/[,()%_]/g, " ").trim()}%`;
        q = q.or(`order_code.ilike.${like},description.ilike.${like}`);
      }
      const status = str(args.status);
      if (status) q = q.eq("status", status);
      const { data: righe, error } = await q;
      const { righe: data, prossimo_cursore } = pag.estrai(righe ?? []);
      if (error) throw error;
      return { azienda: company.name, prossimo_cursore, commesse: data };
    },
  },
  {
    name: "crea_commessa",
    conferma: true,
    description: "Crea una commessa semplice senza righe, rate o fasi. Richiede descrizione e cliente_id o cliente. Chiedi i dati mancanti, mostra il riepilogo con importo netto (default 0), IVA (default 22%), indirizzo e date. Attendi conferma esplicita prima di creare. Per righe, rate e fasi usa anteprima_commessa_diretta e salva_commessa_completa.",
    scope: "orders:write",
    inputSchema: {
      type: "object",
      properties: {
        descrizione: { type: "string", description: "Descrizione della commessa (obbligatoria)" },
        numero: { type: "string", description: "Codice commessa (opzionale; se vuoto si usa il prossimo numero dell'azienda)" },
        importo: { type: "number", minimum: 0, description: "Imponibile del contratto in euro (opzionale)" },
        iva: { type: "number", minimum: 0, maximum: 100, description: "Aliquota IVA % (default 22)" },
        ...CAMPI_CLIENTE_COMMESSA,
        indirizzo_cantiere: { type: "string", description: "Dove si lavora (via, numero, città)" },
        data_inizio: { type: "string", description: "Inizio lavori YYYY-MM-DD (facoltativa)" },
        data_fine: { type: "string", description: "Fine lavori YYYY-MM-DD (facoltativa)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      required: ["descrizione"],
      additionalProperties: false,
    },
    // Stessa strada dell'app (src/lib/moduli/convertiInCommessa.ts): un inserimento
    // diretto in `orders` lasciava la commessa senza codice e senza stato
    // configurabile, quindi fuori dalle viste per stato.
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const descrizione = str(args.descrizione);
      if (!descrizione) throw new ToolError("descrizione obbligatoria");
      const importo = args.importo === undefined ? 0 : num(args.importo);
      const iva = args.iva === undefined ? 22 : num(args.iva);
      if (importo == null || importo < 0 || !Number.isSafeInteger(Math.round(importo * 100))) throw new ToolError("Importo non valido");
      if (iva == null || iva < 0 || iva > 100) throw new ToolError("IVA non valida, indica una percentuale da 0 a 100");
      const totale = Math.round(importo * 100) / 100;
      if (Math.abs(totale-importo)>1e-9 || Math.abs(iva-Math.round(iva*100)/100)>1e-9) {
        throw new ToolError("Importo e IVA richiedono al massimo due decimali.");
      }
      const fiscale = calcolaIvaContratto(totale, iva);
      const saldo = importoSaldoFinale([], fiscale.gross);
      if (!Number.isSafeInteger(Math.round(saldo*100))) throw new ToolError("Importo IVA inclusa non valido.");
      const dal = str(args.data_inizio), al = str(args.data_fine);
      if ((args.data_inizio !== undefined && (!dal || !dataReale(dal))) ||
          (args.data_fine !== undefined && (!al || !dataReale(al)))) throw new ToolError("Indica date reali in formato YYYY-MM-DD.");
      if (dal && al && al < dal) throw new ToolError("La fine lavori non può venire prima dell'inizio.");

      let codice = str(args.numero);
      if (!codice) {
        const { data: prossimo, error: errNumero } = await admin.rpc("prossimo_numero_commessa", { p_company_id: company.id });
        if (errNumero) throw new ToolError(`Numero commessa non disponibile: ${errNumero.message}`);
        codice = (prossimo as string | null) ?? null;
      }
      const { data: stato } = await admin.from("order_statuses")
        .select("id").eq("company_id", company.id)
        .order("is_default", { ascending: false }).order("position", { ascending: true })
        .limit(1).maybeSingle();
      if (!stato?.id) throw new ToolError("L'azienda non ha ancora gli stati commessa: impostali nell'app in Commesse → Stati e riprova.");

      const cantiere = pulisci(args.indirizzo_cantiere, 300);

      // Il cliente si risolve PRIMA di creare la commessa: se è ambiguo ci si
      // ferma qui, senza lasciare una commessa a metà.
      const esitoCliente = await risolviCliente(admin, company.id, {
        id: str(args.cliente_id), nome: str(args.cliente) ?? "",
        azienda: typeof args.cliente_azienda === "boolean" ? args.cliente_azienda : null,
        email: str(args.cliente_email), telefono: str(args.cliente_telefono), indirizzo: str(args.cliente_indirizzo),
        partita_iva: str(args.cliente_partita_iva), codice_fiscale: str(args.cliente_codice_fiscale),
      }, args.crea_cliente_se_manca === true, args.cliente_nuovo === true);

      if (str(args.cliente_id) && str(args.cliente) &&
          str(args.cliente)!.toLocaleLowerCase("it") !== esitoCliente.cliente.nome.trim().toLocaleLowerCase("it")) {
        throw new ToolError("Nome e cliente_id non coincidono. Verifica il cliente e chiedi conferma prima di riprovare con il solo cliente_id.");
      }
      const { data: esito, error } = await admin.rpc("create_order_atomic", {
        p_order_data: {
          company_id: company.id,
          order_code: codice,
          description: descrizione,
          total_amount: totale,
          deposit_amount: 0,
          balance_amount: saldo,
          payment_type: "standard",
          current_status_id: stato.id,
          vat_rate: iva,
          internal_notes: "Creata dall'assistente AI (connettore)",
          customer_id: esitoCliente.cliente.id,
          ...(cantiere ? { work_address: cantiere } : {}),
          ...(dal ? { work_start_date: dal } : {}),
          ...(al ? { work_end_date: al } : {}),
        },
        p_items: [],
        p_salesperson: null,
        p_user_id: ctx.created_by,
        p_installments: [],
      });
      const clienteParziale = esitoCliente?.creato ? ` Cliente già creato (${esitoCliente.cliente.id}). Riutilizzalo.` : "";
      const id = (esito as { id?: string } | null)?.id;
      if (error || !id) throw new ToolError(`Creazione non verificata. Controlla la commessa ${codice} prima di riprovare.${clienteParziale}`);
      const incerto = () => new ToolError(`Commessa ${id} registrata, verifica incompleta. Non ricrearla.${clienteParziale}`);
      if (ctx.created_by) {
        const autore = await admin.from("orders").update({ created_by: ctx.created_by })
          .eq("company_id", company.id).eq("id", id).is("created_by", null);
        if (autore.error) throw incerto();
      }
      const { data: commessa, error: lettura } = await admin.from("orders")
        .select("id, order_code, description, total_amount, vat_rate, balance_amount, status, work_address, work_start_date, work_end_date, created_by, customer_id")
        .eq("company_id", company.id).eq("id", id).maybeSingle();
      if (lettura || !commessa || commessa.total_amount == null || commessa.vat_rate == null ||
          Number(commessa.total_amount) !== totale || Number(commessa.vat_rate) !== iva ||
          commessa.balance_amount == null || Number(commessa.balance_amount) !== saldo ||
          commessa.order_code !== codice || commessa.description !== descrizione ||
          (ctx.created_by && commessa.created_by !== ctx.created_by) ||
          commessa.customer_id !== esitoCliente.cliente.id ||
          (cantiere && commessa.work_address !== cantiere) || (dal && commessa.work_start_date !== dal) ||
          (al && commessa.work_end_date !== al)) throw incerto();
      return {
        creata: true, azienda: company.name,
        commessa: !ctx.attore?.admin && ctx.attore?.permessi?.can_view_order_amounts === false
          ? { ...commessa, total_amount: undefined, vat_rate: undefined, balance_amount: undefined }
          : commessa,
        cliente: esitoCliente.cliente, cliente_creato: esitoCliente.creato,
        da_completare: [...(!commessa.work_address ? ["indirizzo"] : []),
          ...(!commessa.work_start_date || !commessa.work_end_date ? ["date"] : []),
          "fasi", "squadra"],
        apri: `${URL_APP}/azienda/ordini/${id}`,
      };
    },
  },
  {
    name: "lista_listino",
    description: "Elenca le voci del listino/prezzario dell'azienda (nome, categoria, unità, prezzo di vendita).",
    scope: "products:read",
    inputSchema: {
      type: "object",
      properties: {
        cursore: cursoreSchema,
        query: { type: "string", description: "Testo nel nome della voce" },
        categoria: { type: "string", description: "Filtro per categoria (es. serramenti, edile, elettrico…)" },
        limit: { type: "number", description: "Max risultati (default 30, max 100)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const pag = pagina(args, intLimit(args.limit, 30, 100));
      let q = admin.from("article_families")
        .select("id, nome, vertical, unit_of_measure, prezzo_base_vendita, vat_rate")
        .eq("company_id", company.id)
        .order("created_at", { ascending: false })
        .order("id").range(pag.inizio, pag.fine);
      const query = str(args.query);
      if (query) q = q.ilike("nome", `%${query.replace(/[,()%_]/g, " ").trim()}%`);
      const categoria = str(args.categoria);
      if (categoria) q = q.eq("vertical", categoria);
      const { data: righe, error } = await q;
      const { righe: data, prossimo_cursore } = pag.estrai(righe ?? []);
      if (error) throw error;
      return { azienda: company.name, prossimo_cursore, voci: data ?? [] };
    },
  },
  {
    name: "carica_voce_listino",
    description: "Aggiunge una voce al listino dell'azienda: nome (obbligatorio), categoria, unità di misura e prezzo di vendita.",
    scope: "products:write",
    inputSchema: {
      type: "object",
      properties: {
        nome: { type: "string", description: "Nome della voce (obbligatorio)" },
        categoria: { type: "string", description: "Categoria/verticale (es. edile, serramenti, elettrico…); default: generico" },
        unita: { type: "string", description: "Unità di misura (pz, mq, ml, h…); default: pz" },
        prezzo_vendita: { type: "number", description: "Prezzo di vendita in euro" },
        prezzo_acquisto: { type: "number", description: "Prezzo di acquisto/costo in euro (opzionale)" },
        iva: { type: "number", description: "Aliquota IVA % (default 22)" },
        company: { type: "string", description: "Nome o UUID azienda (chiavi piattaforma)" },
      },
      required: ["nome"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const company = await resolveCompany(admin, ctx, args);
      const nome = str(args.nome);
      if (!nome) throw new ToolError("nome obbligatorio");
      const vendita = num(args.prezzo_vendita);
      const acquisto = num(args.prezzo_acquisto);
      const iva = num(args.iva);
      const { data, error } = await admin.from("article_families").insert({
        company_id: company.id,
        vertical: str(args.categoria) ?? "generico",
        nome,
        unit_of_measure: str(args.unita) ?? "pz",
        prezzo_base_vendita: vendita != null && vendita >= 0 ? vendita : null,
        prezzo_base_acquisto: acquisto != null && acquisto >= 0 ? acquisto : null,
        vat_rate: iva != null && iva >= 0 ? iva : 22,
      }).select("id, nome, vertical, unit_of_measure, prezzo_base_vendita, vat_rate").single();
      if (error) throw error;
      return { creata: true, azienda: company.name, voce: data };
    },
  },
  {
    name: "invia_email",
    description: "Invia un'email transazionale dalla piattaforma (mittente e deliverability gestiti da Edilizia in Cloud). Usa con criterio: l'invio è reale.",
    scope: "email:send",
    inputSchema: {
      type: "object",
      properties: {
        to: { type: "string", description: "Destinatario (email singola)" },
        subject: { type: "string" },
        html: { type: "string", description: "Corpo HTML (in alternativa usa text)" },
        text: { type: "string", description: "Corpo testo semplice" },
        reply_to: { type: "string" },
        company: { type: "string", description: "Nome o UUID azienda per branding/log (chiavi piattaforma: opzionale)" },
      },
      required: ["to", "subject"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const to = str(args.to);
      const subject = str(args.subject);
      if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new ToolError("Destinatario 'to' non valido");
      if (!subject) throw new ToolError("subject obbligatorio");
      const text = str(args.text);
      const html = str(args.html) ?? (text ? `<div style="font-family:sans-serif;white-space:pre-wrap">${
        text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      }</div>` : null);
      if (!html) throw new ToolError("Serve html oppure text come corpo");

      // Azienda per branding/log: obbligatoria per chiavi scoped, opzionale per piattaforma
      let companyId: string | null = ctx.company_id;
      if (!companyId && str(args.company)) {
        companyId = (await resolveCompany(admin, ctx, args)).id;
      }
      const result = await sendEmailUnified({
        companyId,
        stream: "transactional",
        to,
        subject,
        html,
        text: text ?? undefined,
        replyTo: str(args.reply_to) ?? undefined,
        templateName: "platform-mcp",
        adminClient: admin,
        metadata: { via: "platform-mcp", api_key: ctx.name },
      });
      if (!result.ok) throw new ToolError(`Invio fallito: ${JSON.stringify(result.body)}`);
      return { inviata: true, to, subject };
    },
  },
];

// Tool scritti a mano + ponte verso il catalogo silvio_tool_* (silvioTools.ts)
// + area superadmin (platformTools.ts, solo per i collegamenti di piattaforma).
export const TOOLS: ToolDef[] = [...TOOLS_MANUALI, ...SILVIO_TOOLS, ...AZIENDA_TOOLS, ...OPERAZIONI_TOOLS, ...MODELLI_VENDITA_TOOLS, ...COMPUTI_MCP, ...COMPUTO_NATIVO_TOOLS, ...PONTE_SILVIO_TOOLS, ...ALTRI_TOOLS, ...COMPLETI_TOOLS, ...PLATFORM_TOOLS, ...ASSISTENZA_PIATTAFORMA_TOOLS, ...ASSISTENZA_AZIENDA_TOOLS, ...AUTOMAZIONI_TOOLS, ...CRM_AVANZATO_TOOLS, ...CLIENTI_TOOLS, ...RENDER_TOOLS, ...PREVENTIVO_TOOLS, ...MARKETING_VENDITA_TOOLS, {
  name: "stato_invio",
  description: "Verifica un'email accodata tramite outbound_id. queued = in attesa, failed = errore, sent = accettata dal provider (non prova di lettura o consegna).",
  scope: "email:read",
  inputSchema: { type: "object", properties: {
    outbound_id: { type: "string", format: "uuid" }, company: { type: "string" },
  }, required: ["outbound_id"], additionalProperties: false },
  handler: async (admin, ctx, args) => {
    const company = await resolveCompany(admin, ctx, args);
    const { data, error } = await admin.from("silvio_outbound_messages")
      .select("id, status, canale, created_at, sent_at, error, attempts")
      .eq("company_id", company.id).eq("id", args.outbound_id).maybeSingle();
    if (error) throw new ToolError(error.message);
    if (!data) throw new ToolError("Invio non trovato nell'azienda");
    return { azienda: company.name, invio: data };
  },
}];

// Quotas, including in-flight sensitive calls, are reserved atomically in mcp_reserve_tool_call.

/** Gli strumenti platform:* esistono solo per i collegamenti di piattaforma:
 *  una chiave d'azienda con «*» non li vede (e il gestore li rifiuterebbe). */
export function visibile(ctx: KeyCtx, t: ToolDef): boolean {
  if (t.scope?.startsWith("platform:") && (ctx.ambito !== "piattaforma" || ctx.company_id)) return false;
  if (t.name === "lista_aziende" && ctx.company_id) return false;
  return hasScope(ctx, t.scope) && !negatoAllAttore(ctx, t);
}

/** Permessi dell'app di chi ha collegato (vedi permessiStrumenti.ts). */
function negatoAllAttore(ctx: KeyCtx, t: ToolDef): string | null {
  // Avviare un flusso può produrre invii. Servono entrambi i permessi.
  if (["attiva_automazione", "iscrivi_contatto"].includes(t.name) && !hasScope(ctx, "contacts:write")) {
    return "Serve anche il permesso di scrittura sui contatti.";
  }
  if (t.name==="cerca_progetto_fotovoltaico" && !ctx.company_id) return "Serve un collegamento aziendale.";
  if (["stato_proposta","stato_lavoro","le_mie_proposte"].includes(t.name) && ctx.kind!=="oauth") return "Serve un collegamento personale.";
  if ((t.name === "crea_preventivo" || t.name === "voci_computo_importato" || OPERAZIONI_TOOLS.includes(t) || MODELLI_VENDITA_TOOLS.includes(t) || COMPUTI_MCP.includes(t) || COMPUTO_NATIVO_TOOLS.includes(t)) && (ctx.kind !== "oauth" || ctx.ambito !== "azienda" || !ctx.company_id)) {
    return "Serve un collegamento personale aziendale.";
  }
  if (richiedeSessionePersonale(t.name) && (ctx.livello !== "operativo" && ctx.kind === "oauth")) {
    return "Questa azione richiede una sessione OAuth operativa personale.";
  }
  if (ctx.kind === "api_key" && (t.name.endsWith("_fotovoltaico") || ["modifica_azienda","ordini_acquisto","ddt_ricevuti"].includes(t.name))) {
    return "Questo strumento richiede una sessione OAuth personale.";
  }
  if (t.scope?.startsWith("platform:")) return null; // li controlla assicuraSuperadmin
  return motivoNegato(ctx.attore, t.name, !!t.scope && !t.scope.endsWith(":read"));
}

/** Chi ha collegato: amministratore (tutto) o dipendente (ruolo + riga staff_permissions).
 *  Riletto a ogni richiesta: un permesso tolto nell'app vale subito. */
async function caricaAttore(admin: SupabaseClient, ctx: KeyCtx): Promise<Attore> {
  // Area superadmin e chiavi API: le crea solo un amministratore (mcp_authorize_principal).
  if (ctx.ambito === "piattaforma" || ctx.kind === "api_key") return { admin: true, ruolo: "company_admin", permessi: null };
  if (!ctx.company_id) throw new ToolError("Azienda non verificabile");
  let moduli: Set<string> | undefined;
  let gare = false;
  if (ctx.tokenUtente) {
    const { data, error } = await clienteUtente(ctx).rpc("resolve_company_features", { p_company_id: ctx.company_id });
    if (error || !Array.isArray(data)) throw new ToolError("Piano aziendale non verificabile");
    // Parità con useGarePilot: solo azienda primaria del pilota e ruolo attivo.
    if (ctx.company_id === "d2000000-0000-4000-a000-000000000002") {
      const utente = clienteUtente(ctx);
      const {data: profilo} = await utente.from("profiles").select("company_id").eq("id",ctx.created_by).maybeSingle();
      if (profilo?.company_id === ctx.company_id) {
        const ruolo = await utente.rpc("gare_pilot_role",{cid:ctx.company_id});
        gare = !ruolo.error && (ruolo.data === "admin" || ruolo.data === "editor");
      }
    }
    moduli = new Set(data.filter(r => r.is_enabled === true).map(r => r.feature_key));
  }
  const { data: eAdmin, error: erroreAdmin } = await admin.rpc("mcp_e_admin_azienda", { p_user: ctx.created_by, p_company: ctx.company_id });
  if (erroreAdmin) throw new ToolError("Ruolo non verificabile");
  if (eAdmin === true) return { moduli, gare, admin: true, ruolo: "company_admin", permessi: null };
  const [{ data: ruoli, error: erroreRuoli }, { data: permessi, error: errorePermessi }] = await Promise.all([
    admin.from("user_roles").select("role").eq("user_id", ctx.created_by),
    admin.from("staff_permissions").select("*").eq("user_id", ctx.created_by).eq("company_id", ctx.company_id).maybeSingle(),
  ]);
  // Tra authorizePrincipal e questa lettura il ruolo può essere stato revocato.
  // Evita il fallback a company_staff usato dalla chat interna per un elenco vuoto.
  if (erroreRuoli || errorePermessi || !ruoli?.length ||
      ruoli.some(r => !r.role || r.role === "customer" || r.role === "worker")) {
    throw new ToolError("Ruolo o permessi non verificabili.");
  }
  return {
    admin: false, moduli, gare,
    ruolo: ruoloPrincipaleSilvio(ruoli.map((r) => r.role)),
    permessi: (permessi as Record<string, unknown> | null) ?? null,
  };
}

function istruzioniPer(ctx: KeyCtx | null): string {
  if (!ctx) return "Collega Edilizia in Cloud e consulta guida_piattaforma prima di operare.";
  if (ctx.ambito !== "piattaforma") return SERVER_INSTRUCTIONS;
  const elenco = TOOLS.find(t => ["aziende_piattaforma", "lista_aziende"].includes(t.name) && visibile(ctx,t) &&
    (t.name !== "lista_aziende" || !hasScope(ctx,"platform:read")));
  return [SERVER_INSTRUCTIONS, ISTRUZIONI_PIATTAFORMA,
    elenco ? `Per scegliere l’impresa usa ${elenco.name}.` : "",
    "Le operazioni personali richiedono un collegamento aziendale dedicato. Il parametro company non trasferisce il consenso."
  ].join("\n");
}

// ── JSON-RPC / MCP plumbing ─────────────────────────────────────────────────

type Json = Record<string, unknown>;

function rpcResult(id: unknown, result: unknown): Json {
  return { jsonrpc: "2.0", id, result };
}
function rpcError(id: unknown, code: number, message: string): Json {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

/** Annotazioni MCP. I client le usano per decidere quando chiedere conferma:
 *  ChatGPT tratta come scrittura (e fa confermare) ogni strumento senza
 *  readOnlyHint, anche le semplici letture. */
function annotazioni(t: ToolDef) {
  if (!t.scope || t.scope.endsWith(":read")) return { readOnlyHint: true, openWorldHint: false };
  return {
    readOnlyHint: false,
    // «aggiorna_*» sovrascrive dati esistenti; gli altri strumenti aggiungono soltanto.
    destructiveHint: t.name.startsWith("aggiorna_") || t.conferma === true,
    idempotentHint: false,
    // Invii reali: il messaggio esce dal gestionale verso persone esterne.
    openWorldHint: isSensitiveScope(t.scope),
  };
}

export function toolToMcp(t: ToolDef, personale = true) {
  const write = !!t.scope && !t.scope.endsWith(":read");
  const sensitive = richiedeConferma(t);
  const inputSchema = {
    ...t.inputSchema,
    properties: {
      ...(t.inputSchema.properties as Record<string, unknown> ?? {}),
      ...(write && personale ? { lavoro_id: { type:"string",format:"uuid",description:"Per più passaggi usa lo stesso UUID di lavoro e un request_id distinto per passaggio." } } : {}),
      ...(write ? { request_id: { type: "string", format: "uuid", description: "UUID univoco dell'operazione. Riusa lo stesso UUID con gli stessi dati nei retry." } } : {}),
      ...(sensitive ? { confirmed: { type: "boolean", enum: [true], description: "Solo dopo conferma esplicita dell'utente su cosa verrà fatto (destinatario e contenuto, o azienda e modifica)." } } : {}),
    },
    required: [...(t.inputSchema.required as string[] ?? []), ...(write ? ["request_id"] : []), ...(sensitive ? ["confirmed"] : [])],
  };
  // Application scopes are granted in the consent page, not Supabase's OIDC scope field.
  const securitySchemes = [{ type: "oauth2", scopes: [] }];
  return { name: t.name, description: t.description, inputSchema, annotations: annotazioni(t),
    securitySchemes, _meta: { securitySchemes, ...(t.meta ?? {}) } };
}

// ── Tetto per destinatario: stesso elenco di campi che legge la pagina «Da
// approvare» (ApprovazioniAgente.tsx) per mostrare "a chi" — qui serve solo
// per contare, non per mostrare. Generico perché gli strumenti non condividono
// uno schema comune per il destinatario (to/email/telefono/numero…).
const CAMPI_DESTINATARIO = ["to", "destinatario", "telefono", "numero", "email"];
function destinatarioDaArgs(args: Record<string, unknown>): string | null {
  for (const campo of CAMPI_DESTINATARIO) {
    const v = args[campo];
    if (typeof v === "string" && v.trim()) return v.trim().toLowerCase().slice(0, 300);
  }
  return null;
}

// ── Livello "proponi": esecuzione di un'azione approvata ───────────────────
// Confronto a tempo costante, come in _shared/cronAuth.ts: niente oracolo
// temporale a chi provasse a indovinare il segreto byte per byte.
function confrontoCostante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function segretoAgenteInternoValido(req: Request): boolean {
  const atteso = Deno.env.get("MCP_AGENTE_INTERNAL_SECRET");
  if (!atteso) return false;
  const inviato = req.headers.get("x-mcp-agente-secret");
  if (!inviato) return false;
  return confrontoCostante(inviato, atteso);
}

/**
 * Reclama atomicamente l'azione approvata (`agente_azione_reclama`: una sola
 * esecuzione anche se la sveglia arriva due volte), ricostruisce un KeyCtx
 * FRESCO dal grant — rilegge revoca/scope al momento dell'esecuzione, non
 * quello salvato quando l'azione è stata accodata — e chiama lo stesso
 * `tool.handler` usato dalla chiamata diretta: nessuna logica duplicata.
 *
 * ctx.tokenUtente resta assente (il token OAuth originale non si conserva):
 * uno strumento che lo richiede (vedi aziendaTools.ts) fallisce con un
 * ToolError chiaro, registrato come esito "fallita" — non un'esecuzione a
 * metà né un fallimento silenzioso.
 */
async function eseguiAzioneInAttesa(
  admin: SupabaseClient, azioneId: string, rpcId: unknown, jsonHeaders: HeadersInit,
): Promise<Response> {
  const fallita = async (motivo: string) => {
    await admin.rpc("agente_azione_completa", { p_id: azioneId, p_ok: false, p_esito: { error: motivo } });
    return new Response(JSON.stringify(rpcResult(rpcId, { ok: false, error: motivo })), { headers: jsonHeaders });
  };

  const { data: reclamo, error: errReclamo } = await admin.rpc("agente_azione_reclama", { p_id: azioneId });
  if (errReclamo) return new Response(JSON.stringify(rpcResult(rpcId, { ok: false, error: "reclamo non disponibile" })), { headers: jsonHeaders });
  if (!reclamo) return new Response(JSON.stringify(rpcResult(rpcId, { ok: true, skipped: true })), { headers: jsonHeaders });
  const r = reclamo as {
    id: string; kind: string; principal_id: string; ambito: string; company_id: string | null;
    actor_id: string; tool_name: string; args: Record<string, unknown>; scope: string | null;
  };

  const tool = TOOLS.find((t) => t.name === r.tool_name);
  if (!tool) return fallita(`Strumento "${r.tool_name}" non esiste più`);

  const { data: grant } = await admin.from("mcp_oauth_grants")
    .select("id, company_id, ambito, client_name, livello, invii, rate_limit_per_minute, rate_limit_per_day, sensitive_actions_per_day, user_id, revoked_at")
    .eq("id", r.principal_id).maybeSingle();
  if (!grant || grant.revoked_at) return fallita("Collegamento revocato");

  const ctx: KeyCtx = {
    kind: "oauth",
    id: grant.id,
    company_id: grant.company_id,
    ambito: grant.ambito === "piattaforma" ? "piattaforma" : "azienda",
    name: grant.client_name ?? "Assistente AI (OAuth)",
    scopes: scopesPerLivello(grant.livello as string, grant.invii as boolean, grant.ambito as string),
    livello: grant.livello as string,
    rate_limit_per_minute: grant.rate_limit_per_minute ?? 60,
    rate_limit_per_day: grant.rate_limit_per_day ?? 5000,
    sensitive_actions_per_day: grant.sensitive_actions_per_day ?? 100,
    created_by: grant.user_id,
  };
  if (ctx.company_id !== r.company_id || ctx.ambito !== r.ambito || ctx.created_by !== r.actor_id) {
    return fallita("Ambito o titolare del collegamento cambiati dopo l'accodamento");
  }
  try { await authorizePrincipal(admin, ctx); } catch { return fallita("Collegamento non più autorizzato"); }
  try { ctx.attore = await caricaAttore(admin, ctx); } catch { return fallita("Permessi non verificabili"); }

  if (ctx.company_id) {
    try {
      await assertCommercialServiceSurface(admin, ctx.company_id, ctx.created_by);
      const modulo = moduloStrumento(tool.name);
      if (modulo && !await moduloAttivo(admin,ctx.company_id,modulo)) return fallita("Modulo non più disponibile");
    }
    catch { return fallita("Permessi sulle risorse aziendali cambiati"); }
  }
  const negata = destinazioneNegata(ctx.attore, tool.name, r.args);
  if (negata) return fallita(negata);
  if (!visibile(ctx, tool)) return fallita(negatoAllAttore(ctx, tool) ?? `Scope '${tool.scope}' non più autorizzato`);

  try {
    if (ctx.company_id && r.args.company !== undefined) await resolveCompany(admin, ctx, r.args);
    const result = await tool.handler(admin, ctx, r.args);
    assertToolSucceeded(result);
    await admin.rpc("agente_azione_completa", { p_id: azioneId, p_ok: true, p_esito: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] } });
    return new Response(JSON.stringify(rpcResult(rpcId, { ok: true })), { headers: jsonHeaders });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return fallita(message);
  }
}

// ── OAuth 2.1 (Supabase) — discovery e validazione token ────────────────────
// Il connettore accetta due modi di autenticarsi: una chiave API (x-api-key) o
// un token OAuth emesso da Supabase (Authorization: Bearer eyJ…). Il token
// identifica utente + client; il livello/azienda stanno nel grant
// (mcp_oauth_grants), non nel token — OAuth non ha scope personalizzati.
const SB_URL = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
const MCP_RESOURCE = `${SB_URL}/functions/v1/platform-mcp`;
const OAUTH_PRM_URL = `${MCP_RESOURCE}/.well-known/oauth-protected-resource`;

/** Metadati della risorsa protetta (RFC 9728): dice ai client dov'è il server OAuth. */
function protectedResourceMetadata() {
  return {
    resource: MCP_RESOURCE,
    authorization_servers: [`${SB_URL}/auth/v1`],
    bearer_methods_supported: ["header"],
  };
}

/** Legge i claim di un JWT senza verificarne la firma (la verifica la fa getUser). */
function decodeJwtClaims(token: string): Record<string, unknown> | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))));
  } catch {
    return null;
  }
}

/** Risposta 401 che avvia il flusso OAuth nei client che lo supportano. */
function sfidaOAuth(messaggio: string, cors: HeadersInit, id: unknown = null) {
  const challenge = `Bearer resource_metadata="${OAUTH_PRM_URL}", error="invalid_token"`;
  return new Response(JSON.stringify(id === null ? rpcError(null, -32001, messaggio) : rpcResult(id, {
    isError: true, content: [{ type: "text", text: messaggio }],
    _meta: { "mcp/www_authenticate": [challenge] },
  })), {
    status: 401,
    headers: {
      ...cors,
      "Content-Type": "application/json",
      "WWW-Authenticate": challenge,
    },
  });
}

/** Costruisce il KeyCtx da un token OAuth: valida, trova il grant, ricava gli scope. */
async function ctxDaOAuth(admin: SupabaseClient, token: string): Promise<KeyCtx | null> {
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) return null;
  const userId = data.user.id;
  const claims = decodeJwtClaims(token) ?? {};
  const clientId = typeof claims.client_id === "string" ? claims.client_id : null;

  // SOLO veri token OAuth: un token OAuth emesso da Supabase porta SEMPRE il
  // claim client_id; un token di sessione dell'app NON ce l'ha. Richiederlo
  // chiude la porta a chi provasse a usare il token dell'app come credenziale
  // MCP, e rende la revoca per-client stretta (un grant è per quel client).
  // Strict resource audience requires a Supabase access-token hook; see the runbook.
  const audience = Deno.env.get("MCP_OAUTH_AUDIENCE") ?? "authenticated";
  if (!clientId || !validOAuthClaims(claims, userId, `${SB_URL}/auth/v1`, audience)) return null;
  const { data: grant } = await admin.from("mcp_oauth_grants")
    .select("id, company_id, ambito, client_name, livello, invii, rate_limit_per_minute, rate_limit_per_day, sensitive_actions_per_day")
    .eq("user_id", userId).eq("client_id", clientId).is("revoked_at", null)
    .order("updated_at", { ascending: false }).limit(2);
  // A token without tenant binding cannot choose between multiple companies.
  if (!Array.isArray(grant) || grant.length !== 1) return null;
  const selected = grant[0];

  return {
    kind: "oauth",
    id: selected.id,
    company_id: selected.company_id,
    ambito: selected.ambito === "piattaforma" ? "piattaforma" : "azienda",
    name: selected.client_name ?? "Assistente AI (OAuth)",
    scopes: scopesPerLivello(selected.livello as string, selected.invii as boolean, selected.ambito as string),
    livello: selected.livello as string,
    tokenUtente: token,
    rate_limit_per_minute: selected.rate_limit_per_minute ?? 60,
    rate_limit_per_day: selected.rate_limit_per_day ?? 5000,
    sensitive_actions_per_day: selected.sensitive_actions_per_day ?? 100,
    created_by: userId,
  };
}

// ── Server ───────────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  const cors = getCorsHeaders(req);
  const jsonHeaders = { ...cors, "Content-Type": "application/json" };

  if (req.method === "OPTIONS") return new Response(null, { headers: cors });

  const url = new URL(req.url);

  // Discovery OAuth (RFC 9728): senza auth, così i client scoprono il server OAuth.
  if (req.method === "GET" && url.pathname.endsWith("/.well-known/oauth-protected-resource")) {
    return new Response(JSON.stringify(protectedResourceMetadata()), { headers: jsonHeaders });
  }
  // Health check senza auth (smoke test/monitoraggio)
  if (req.method === "GET" && url.searchParams.get("health") === "1") {
    return new Response(JSON.stringify({ ok: true, server: SERVER_INFO.name, tools: TOOLS.length }), { headers: jsonHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed. Il transport MCP usa POST." }), { status: 405, headers: jsonHeaders });
  }

  let msg: unknown;
  try { msg = await req.json(); } catch {
    return new Response(JSON.stringify(rpcError(null, -32700, "JSON non valido")), { status: 400, headers: jsonHeaders });
  }
  if (!validRpcMessage(msg)) {
    return new Response(JSON.stringify(rpcError(null, -32600, "Richiesta JSON-RPC 2.0 non valida (batch non supportati)")), { status: 400, headers: jsonHeaders });
  }
  const method = msg.method as string;
  const id = Object.hasOwn(msg, "id") ? msg.id : undefined;
  const params = (msg.params ?? {}) as Json;

  // Senza credenziali: l'elenco degli strumenti resta consultabile (ChatGPT lo legge per
  // registrarli), ma l'avvio della sessione chiede l'accesso. Il 401 con WWW-Authenticate porta
  // l'indirizzo dei metadati OAuth di QUESTA funzione: è la strada che usano Claude e gli altri
  // client. Fino al 25/11/2026 initialize rispondeva 200, Claude concludeva «nessun accesso»,
  // cercava i metadati alla radice del dominio Supabase (che rifiuta senza apikey) e la
  // registrazione del client falliva («Registrazione presso il servizio di accesso non riuscita»).
  if (!req.headers.get("authorization") && !req.headers.get("x-api-key")) {
    if (method === "initialize") return sfidaOAuth("Collega l'assistente: serve l'accesso a Edilizia in Cloud.", cors, null);
    if (method === "ping") return new Response(JSON.stringify(rpcResult(id, {})), { headers: jsonHeaders });
    if (method.startsWith("notifications/") && id === undefined) return new Response(null, { status: 202, headers: cors });
    // Gli strumenti dell'area superadmin si vedono solo dopo il collegamento.
    if (method === "tools/list") return new Response(JSON.stringify(rpcResult(id, { tools: TOOLS.filter((t) => !t.scope?.startsWith("platform:")).map(t=>toolToMcp(t)) })), { headers: jsonHeaders });
    if (method === "tools/call") return sfidaOAuth("Collega l'assistente prima di usare gli strumenti.", cors, id);
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // ── Esecuzione interna di un'azione approvata (livello "proponi") ──────────
  // Metodo NON esposto in tools/list, sconosciuto a qualunque client MCP: lo
  // invoca solo private.agente_azione_sveglia (trigger dopo l'approvazione, o
  // il cron di manutenzione) con un segreto dal Vault, mai con le credenziali
  // del connettore AI. Nessuna delle autenticazioni normali sotto si applica.
  if (method === "interno/agente_esegui") {
    if (!segretoAgenteInternoValido(req)) {
      return new Response(JSON.stringify(rpcError(id ?? null, -32001, "Non autorizzato")), { status: 401, headers: jsonHeaders });
    }
    const azioneId = typeof params.id === "string" ? params.id : null;
    if (!azioneId) return new Response(JSON.stringify(rpcError(id ?? null, -32602, "id mancante")), { headers: jsonHeaders });
    return await eseguiAzioneInAttesa(admin, azioneId, id, jsonHeaders);
  }

  // ── Autenticazione: chiave API oppure token OAuth ─────────────────────────
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const xApiKey = req.headers.get("x-api-key");
  // x-api-key: qualunque prefisso (si autentica per hash). Authorization: Bearer:
  // chiavi piattaforma eic_…, chiavi azienda sk_… (apiKeyUtils); un JWT (eyJ…) è OAuth.
  const apiKey = xApiKey ?? (/^(eic_|sk_)/.test(bearer) ? bearer : null);
  let ctx: KeyCtx | null = null;

  if (apiKey) {
    const keyHash = await sha256Hex(apiKey);
    const { data: keyRow } = await admin.from("api_keys")
      .select("id, company_id, name, scopes, is_active, expires_at, rate_limit_per_minute, rate_limit_per_day, sensitive_actions_per_day, created_by")
      .eq("key_hash", keyHash)
      .maybeSingle();
    if (!keyRow) {
      return new Response(JSON.stringify(rpcError(null, -32001, "API key non valida")), { status: 401, headers: jsonHeaders });
    }
    if (!keyRow.is_active) {
      return new Response(JSON.stringify(rpcError(null, -32001, "API key revocata")), { status: 403, headers: jsonHeaders });
    }
    if (keyRow.expires_at && new Date(keyRow.expires_at) < new Date()) {
      return new Response(JSON.stringify(rpcError(null, -32001, "API key scaduta")), { status: 403, headers: jsonHeaders });
    }
    ctx = {
      kind: "api_key",
      id: keyRow.id,
      company_id: keyRow.company_id,
      ambito: keyRow.company_id ? "azienda" : "piattaforma",
      name: keyRow.name,
      scopes: (keyRow.scopes as string[]) ?? [],
      rate_limit_per_minute: keyRow.rate_limit_per_minute ?? 60,
      rate_limit_per_day: keyRow.rate_limit_per_day ?? 5000,
      sensitive_actions_per_day: keyRow.sensitive_actions_per_day ?? 100,
      created_by: keyRow.created_by,
    };
  } else if (bearer.startsWith("eyJ")) {
    // Token OAuth di Supabase.
    ctx = await ctxDaOAuth(admin, bearer);
    if (!ctx) {
      return sfidaOAuth("Token non valido, consenso assente o più aziende collegate allo stesso client. Verifica i consensi e ricollega l'assistente.", cors, id);
    }
  } else {
    // Nessuna credenziale: avvia il flusso OAuth (o suggerisci la chiave API).
    return sfidaOAuth("Autenticazione richiesta: token OAuth (Authorization: Bearer) o header x-api-key.", cors, id);
  }

  try { await authorizePrincipal(admin, ctx); } catch {
    return sfidaOAuth("Permessi del collegamento revocati o scaduti. Ricollega con un amministratore autorizzato.", cors, id);
  }
  try { ctx.attore = await caricaAttore(admin, ctx); } catch {
    return new Response(JSON.stringify(rpcError(id ?? null, -32603, "Non riesco a verificare i permessi dell'utente. Riprova.")), { status: 503, headers: jsonHeaders });
  }

  // Notifiche (nessuna risposta attesa) → 202
  if (method?.startsWith("notifications/") && id === undefined) {
    return new Response(null, { status: 202, headers: cors });
  }

  switch (method) {
    case "initialize": {
      const requested = params.protocolVersion as string | undefined;
      const protocolVersion = requested && SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : LATEST_PROTOCOL;
      return new Response(JSON.stringify(rpcResult(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: istruzioniPer(ctx),
      })), { headers: jsonHeaders });
    }
    case "ping":
      return new Response(JSON.stringify(rpcResult(id, {})), { headers: jsonHeaders });
    case "tools/list": {
      const visible = TOOLS.filter((t) => visibile(ctx, t));
      return new Response(JSON.stringify(rpcResult(id, { tools: visible.map(t=>toolToMcp(t,ctx.kind==="oauth")) })), { headers: jsonHeaders });
    }
    case "tools/call": {
      const started = Date.now();
      const toolName = params.name as string | undefined;
      const tool = TOOLS.find((t) => t.name === toolName);
      if (!tool) {
        return new Response(JSON.stringify(rpcError(id, -32602, `Tool sconosciuto: ${toolName}`)), { headers: jsonHeaders });
      }
      const rawArgs = params.arguments ?? {};
      const args = isRecord(rawArgs) ? { ...rawArgs } : {};

      // Chi chiama: chiave API (api_key_id) o consenso OAuth (grant_id). Log e
      // limiti puntano alla colonna giusta, così i due mondi non si mescolano.
      const principalCol = ctx.kind === "oauth" ? "grant_id" : "api_key_id";

      const log = async (status: number, companyId: string | null) => {
        await admin.from("api_usage_log").insert({
          [principalCol]: ctx.id,
          company_id: companyId ?? ctx.company_id,
          endpoint: `mcp:${tool.name}`,
          method: "POST",
          status_code: status,
          response_time_ms: Date.now() - started,
          ip_address: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
        });
      };

      // Scope e permessi dell'utente che ha collegato
      const negata = destinazioneNegata(ctx.attore, tool.name, args) ?? interventoNegato(ctx,tool.name,args.chiave);
      if (!visibile(ctx, tool) || negata) {
        await log(403, null);
        const motivo = negata ?? negatoAllAttore(ctx, tool);
        return new Response(JSON.stringify(rpcResult(id, {
          content: [{ type: "text", text: motivo ?? `Scope '${tool.scope}' non autorizzato per questo collegamento.` }],
          isError: true,
        })), { headers: jsonHeaders });
      }

      let receipt: string | null = null;
      const complete = async (response: Json) => {
        if (!receipt) return;
        const readOnly = !tool.scope || tool.scope.endsWith(":read");
        const { data, error } = await admin.rpc("mcp_complete_tool_call", {
          p_receipt: receipt, p_response: readOnly ? { isError: response.isError === true } : response,
        });
        if (error || data !== true) throw new ToolError("Operazione eseguita ma esito non registrato: verifica i dati, non ripetere con un nuovo request_id.");
      };
      try {
        // Anche le proposte devono avere un destinatario prima di entrare in coda.
        if (tool.name === "crea_commessa") {
          if (!str(args.cliente_id) && !str(args.cliente)) throw new ToolError("A quale cliente va collegata la commessa? Chiedi il nome o seleziona cliente_id con cerca_clienti.");
          if (args.cliente_nuovo === true && (str(args.cliente_id) || args.crea_cliente_se_manca === false)) {
            throw new ToolError("Scegli un cliente esistente oppure conferma la creazione di una nuova anagrafica.");
          }
        }
        if (tool.name === "crea_commessa" && args.confirmed !== true) {
          throw new ToolError("Mostra il riepilogo della commessa con azienda, cliente, importi e dati mancanti. Chiedi conferma esplicita e attendi la risposta prima di creare.");
        }
        const invalid = argumentError(rawArgs, toolToMcp(tool,ctx.kind==="oauth").inputSchema);
        if (invalid) throw new ToolError(invalid);
        if (ctx.company_id && args.company !== undefined) await resolveCompany(admin, ctx, args);
        // Covers hand-written tools as well as Silvio adapters, BEFORE any
        // cached response can be returned under changed resource permissions.
        if(ctx.company_id) await assertCommercialServiceSurface(admin,ctx.company_id,ctx.created_by);
        const requestId = typeof args.request_id === "string" ? args.request_id : crypto.randomUUID();
        const fingerprint = await sha256Hex(canonicalJson({ tool: tool.name, args, ...(tool.name === "crea_preventivo" ? { editor: "computo" } : {}) }));
        const lavoro = ctx.kind === "oauth" && tool.scope && !tool.scope.endsWith(":read") && typeof args.lavoro_id==="string" ? args.lavoro_id : null;
        const { data: reservation, error: reserveError } = await admin.rpc(lavoro ? "mcp_prenota_passo" : "mcp_reserve_tool_call", {
          ...(lavoro ? {p_lavoro:lavoro,p_ambito:ctx.ambito,p_controlli:controlliPasso(tool.name,args)} : {}),
          p_kind: ctx.kind, p_id: ctx.id, p_request_id: requestId, p_fingerprint: fingerprint,
          p_sensitive: richiedeConferma(tool), p_scope: tool.scope,
          p_company_id: ctx.company_id, p_actor_id: ctx.created_by,
          p_tool_name: tool.name, p_destinatario: destinatarioDaArgs(args),
        });
        if (reserveError) throw new ToolError("Controllo di sicurezza non disponibile: nessuna azione eseguita. Verifica che la migrazione MCP sia installata.");
        assertToolSucceeded(reservation);
        if (!isRecord(reservation) || reservation.ok !== true) throw new ToolError("Prenotazione della richiesta non valida");
        if (reservation.cached === true) return new Response(JSON.stringify(rpcResult(id, reservation.response)), { headers: jsonHeaders });
        if (typeof reservation.receipt !== "string") throw new ToolError("Ricevuta della richiesta mancante");
        receipt = reservation.receipt;
        if(lavoro) delete args.lavoro_id;
        delete args.request_id;
        delete args.confirmed;
        ctx.requestId = requestId;

        // Livello "proponi": l'azione di scrittura non esegue, finisce in coda per
        // l'approvazione di un amministratore (private.agente_azioni_in_attesa).
        // La prenotazione/dedup/rate-limit sopra (mcp_reserve_tool_call) è già
        // avvenuta: la stessa richiesta, ripetuta con lo stesso request_id, torna
        // sempre questa stessa risposta "in coda" (mcp_tool_requests la cache).
        const write = !!tool.scope && !tool.scope.endsWith(":read");
        if (ctx.livello === "proponi" && write) {
          const { data: coda, error: codaError } = await admin.rpc("agente_azione_coda", {
            p_kind: ctx.kind, p_id: ctx.id, p_tool: tool.name, p_args: args,
            p_request_id: requestId, p_fingerprint: fingerprint, p_scope: tool.scope,
            p_company_id: ctx.company_id, p_actor_id: ctx.created_by, p_ambito: ctx.ambito,
          });
          if (codaError) throw new ToolError("Impossibile accodare l'azione per l'approvazione: non è stata eseguita.");
          assertToolSucceeded(coda);
          if (!isRecord(coda) || coda.ok !== true) {
            throw new ToolError(isRecord(coda) && typeof coda.error === "string" ? coda.error : "Accodamento non riuscito");
          }
          // Solo alla prima messa in coda: una richiesta ripetuta non rimanda l'avviso.
          if (coda.cached !== true) {
            const avviso = avvisaPropostaInAttesa(admin, {
              ambito: ctx.ambito, companyId: ctx.company_id, attoreId: ctx.created_by,
              strumento: tool.name, propostaId: String(coda.id), collegamento: ctx.name,
            });
            const runtime = (globalThis as { EdgeRuntime?: { waitUntil: (p: Promise<unknown>) => void } }).EdgeRuntime;
            if (runtime) runtime.waitUntil(avviso); else await avviso;
          }
          const response: Json = { content: [{ type: "text", text:
            `Azione "${tool.name}" in attesa di approvazione di un amministratore (id: ${coda.id}). Un altro amministratore autorizzato la trova in Impostazioni → Da approvare. Verifica con stato_proposta usando questo ID, senza ripetere la chiamata. L’approvazione avvia l’esecuzione, che può anche fallire.` }] };
          if(lavoro) response._meta = {lavoro_id:lavoro,request_id:requestId,proposta_id:coda.id};
          await complete(response);
          await log(202, ctx.company_id);
          return new Response(JSON.stringify(rpcResult(id, response)), { headers: jsonHeaders });
        }

        const result = await tool.handler(admin, ctx, args);
        assertToolSucceeded(result);
        const response: Json = (tool.name === "pdf_preventivo_computo" || tool.name === "pdf_preventivo_chat" || tool.name === "pdf_preventivo") && (result as Json)?.link_pdf
          ? rispostaPdf(tool.name==="pdf_preventivo" && args.incorpora===true && !(result as Json).firmato ? await incorporaClassico(result as Json) : result as Json)
          : { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
        if(lavoro) response._meta = {lavoro_id:lavoro,request_id:requestId,eic_riferimenti:riferimentiPasso(result)};
        await complete(response);
        await log(200, typeof (result as Json)?.company_id === "string" ? (result as Json).company_id as string : null);
        const { data: primoUso } = await admin.from(ctx.kind === "oauth" ? "mcp_oauth_grants" : "api_keys")
          .update({ last_used_at: new Date().toISOString() }).eq("id", ctx.id).is("last_used_at", null).select("id");
        if (!primoUso?.length) {
          await admin.from(ctx.kind === "oauth" ? "mcp_oauth_grants" : "api_keys")
            .update({ last_used_at: new Date().toISOString() }).eq("id", ctx.id);
        } else if (ctx.ambito === "piattaforma") {
          // Primo uso di un collegamento all'area superadmin: il titolare lo deve sapere (campanella, push, email).
          const avviso = avvisaSuperAdmin(admin, {
            tipo: "sicurezza_assistente_ai", tag: `mcp-${ctx.id}`, entityType: "mcp", entityId: ctx.id,
            titolo: `Assistente AI collegato all'area superadmin: ${ctx.name}`,
            testo: `${ctx.name} ha appena usato per la prima volta l'area superadmin (${tool.name}). Se non sei stato tu, revocalo subito da Integrazioni.`,
            url: "/admin/impostazioni/integrazioni",
          }).catch(() => undefined);
          const runtime = (globalThis as { EdgeRuntime?: { waitUntil: (p: Promise<unknown>) => void } }).EdgeRuntime;
          if (runtime) runtime.waitUntil(avviso); else await avviso;
        }
        return new Response(JSON.stringify(rpcResult(id, response)), { headers: jsonHeaders });
      } catch (e) {
        const friendly = e instanceof ToolError;
        await log(friendly ? 422 : 500, null);
        const message = e instanceof Error
          ? e.message
          : (typeof e === "object" && e !== null && "message" in e
              ? String((e as { message: unknown }).message)
              : JSON.stringify(e));
        console.error(`[platform-mcp] ${tool.name} failed:`, message);
        const response: Json = {
          content: [{ type: "text", text: friendly ? erroreLeggibile(message) : "Errore interno. Verifica l'esito nell'app prima di ritentare una scrittura." }], isError: true,
        };
        try { await complete(response); } catch { /* pending receipt: reconcile, never repeat */ }
        return new Response(JSON.stringify(rpcResult(id, response)), { headers: jsonHeaders });
      }
    }
    default:
      return new Response(JSON.stringify(rpcError(id, -32601, `Metodo non supportato: ${method}`)), { headers: jsonHeaders });
  }
});

// 19/10/2026: ripubblicata con approva_rapportini allineato all'approvazione in commessa (_shared/silvioTools.ts).
// 07/11/2026: ripubblicata perché le email di servizio partono col solo nome dell'azienda, senza «via EdiliziaInCloud» (_shared/resolveSender.ts).

// 08/11/2026: ripubblicata per i problemi aperti del giornale nel quadro della commessa (_shared/silvioQuadroCommessa.ts).
