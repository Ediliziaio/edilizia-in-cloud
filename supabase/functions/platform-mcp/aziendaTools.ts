import { canonicalJson } from "./protocol.ts";
import { contrattoPreventivo } from "../_shared/destinazioneVocePreventivo.ts";
import { codificaPdf, leggiFirma, scaricaOriginale } from "./originaleFirmato.ts";
import { modelloSincronizzato, preparaComputoMcp, percorsoComputoNativo } from "./modelliVendita.mjs";
import { createFullFvTemplate } from "./modelloFv.mjs";
import { modelloFotovoltaico } from "../_shared/modelloFotovoltaico.ts";
import { assertCommercialServiceSurface } from "../_shared/commercialService.ts";
// Strumenti dell'assistente per il lavoro vero di un'azienda (25/11/2026).
//
// «Un'azienda potrebbe caricare una planimetria su Claude che finisce in
// Edilizia in Cloud e si sviluppa un preventivo.» Qui le strade che servono,
// sempre quelle che l'app usa già (mai una copia della logica):
// - voci dal listino: ai-genera-preventivo-v2 (chiamata interna, crediti AI dell'azienda);
// - preventivo: computo_preventivo_salva_progressivo (editor nativo);
// - PDF: generate-quote-pdf (chiamata interna); firma: send-quote-signature col
//   token dell'utente (solo collegamenti OAuth: valgono le sue regole sulle righe);
// - appuntamenti e sopralluoghi: gli esecutori di Silvio;
// - file: un caricamento firmato verso Edilizia in Cloud (pagina /carica-file),
//   poi silvio-extract-pdf per leggerlo o computo-ai-extract per il computo.
//
// I permessi dell'app di chi ha collegato li controlla permessiStrumenti.ts,
// prima di arrivare qui.

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { type KeyCtx, type ToolDef, ToolError, resolveCompany, PLATFORM_COMPANY_ID, UUID_RE, str, num, intLimit, pagina, cursoreSchema, dataReale } from "./lib.ts";
import { SILVIO_TOOLS as STRUMENTI_SILVIO } from "../_shared/silvioTools.ts";
import { planimetriaDaSopralluogo } from "../planimetria-genera/daSopralluogo.ts";
import { calcolaQuantita } from "../../../shared/planimetrie/quantita.ts";


const URL_BASE = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
// L'app sta sul sottodominio app.: il dominio del sito risponde 404 alle pagine interne.
export const URL_APP = (Deno.env.get("APP_URL") ?? "https://app.ediliziaincloud.com").replace(/\/$/, "");

/** Chiamata a un'altra nostra funzione come servizio, per conto dell'utente (per_utente). */
export async function funzioneInterna(nome: string, corpo: Record<string, unknown>): Promise<Record<string, unknown>> {
  const risposta = await fetch(`${URL_BASE}/functions/v1/${nome}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}` },
    body: JSON.stringify(corpo),
  });
  const dati = await risposta.json().catch(() => ({})) as Record<string, unknown>;
  if (!risposta.ok) throw new ToolError(String(dati.error ?? dati.message ?? dati.messaggio ?? `Errore ${risposta.status} da ${nome}`));
  return dati;
}

/** Chiamata col token dell'utente: la funzione applica le sue regole come se fosse nell'app. */
export async function funzioneComeUtente(ctx: KeyCtx, nome: string, corpo: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!ctx.tokenUtente) {
    throw new ToolError(messaggioTokenUtenteMancante(ctx));
  }
  const risposta = await fetch(`${URL_BASE}/functions/v1/${nome}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${ctx.tokenUtente}`,
      apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    },
    body: JSON.stringify(corpo),
  });
  const dati = await risposta.json().catch(() => ({})) as Record<string, unknown>;
  if (!risposta.ok) throw new ToolError(String(dati.error ?? dati.message ?? `Errore ${risposta.status} da ${nome}`));
  return dati;
}

type TipoFile = "planimetria" | "computo" | "foto_render" | "contratto_firmato";
function tipoFile(v: unknown): TipoFile {
  const t = str(v);
  return t === "computo" || t === "foto_render" || t === "contratto_firmato" ? t : "planimetria";
}

/** La scansione del contratto firmato sta nella cartella del SUO preventivo: serve sapere quale. */
async function preventivoDelContratto(admin: SupabaseClient, companyId: string, tipo: TipoFile, raw: unknown): Promise<string | null> {
  if (tipo !== "contratto_firmato") return null;
  if (!str(raw)) throw new ToolError("Per il contratto firmato indica il preventivo (numero o UUID) nel parametro «preventivo».");
  return (await preventivoDa(admin, companyId, raw)).id;
}

/** Dove va un file portato dalla chat e cosa farne dopo: da solo, sullo storage, non compare nell'app. */
function destinazioneFile(tipo: TipoFile, aziendaId: string, nome: string, estensione: string, preventivoId: string | null = null): { bucket: string; percorso: string; prossimo: string } {
  const ammesse = tipo === "computo" ? ["pdf", "xlsx", "xls", "xpwe", "dcf", "xml", "jpg", "jpeg", "png", "webp"]
    : tipo === "foto_render" ? ["jpg", "jpeg", "png", "webp"]
    : tipo === "contratto_firmato" ? ["pdf", "jpg", "jpeg", "png"]
    : ["pdf", "jpg", "jpeg", "png", "webp", "dwg", "dxf"];
  if (!ammesse.includes(estensione)) throw new ToolError(`Formato non ammesso per ${tipo}: ${ammesse.join(", ")}`);
  if (tipo === "computo") {
    return { bucket: "computi", percorso: `${aziendaId}/${Date.now()}-${nome}`,
      prossimo: "Usa importa_computo con questo percorso: da solo il file non compare nell'app." };
  }
  if (tipo === "contratto_firmato") {
    return { bucket: "quote-pdfs", percorso: `${aziendaId}/contratti-carta/${preventivoId}/${Date.now()}-${nome}`,
      prossimo: "Usa accetta_preventivo_firmato con scansione = questo percorso, la data della firma e il nome di chi ha firmato." };
  }
  if (tipo === "foto_render") {
    return { bucket: "stanza-originals", percorso: `${aziendaId}/${Date.now()}_original.${estensione === "jpeg" ? "jpg" : estensione}`,
      prossimo: "Usa genera_render con foto = questo percorso." };
  }
  return { bucket: "planimetrie", percorso: `${aziendaId}/assistente/${crypto.randomUUID()}-${nome}`,
    prossimo: "Usa disegna_planimetria con file = questo percorso: crea la pianta nel modulo Planimetrie e allega il file. Da solo il file non compare nell'app." };
}

/** Messaggio per chi non ha un token utente in questa chiamata: a livello "proponi" il token
 *  originale non si conserva fino all'esecuzione approvata (sarebbe un segreto in chiaro), quindi
 *  qui l'assenza non vuol dire "stai usando una chiave API" ma "questo strumento non è disponibile
 *  a livello proponi" — messaggio diverso, altrimenti confonde chi approva in "Da approvare". */
function messaggioTokenUtenteMancante(ctx: KeyCtx): string {
  if (ctx.livello === "proponi") {
    return "Questo strumento serve il token di chi ha collegato l'assistente, che non si conserva per l'esecuzione approvata in coda: non è disponibile a livello \"proponi\". Usa il livello \"operativo\", oppure esegui questa azione direttamente in chat.";
  }
  return "Disponibile solo collegando l'assistente con l'accesso (Claude.ai o ChatGPT), non con una chiave API.";
}

/** Il database visto dall'utente collegato (OAuth): valgono le sue regole sulle righe e
 *  auth.uid() è lui. Serve per le scritture che nell'app partono dal browser. */
export function clienteUtente(ctx: KeyCtx): SupabaseClient {
  if (!ctx.tokenUtente) {
    throw new ToolError(messaggioTokenUtenteMancante(ctx));
  }
  return createClient(URL_BASE, Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
    // «x-azienda-scheda»: l'azienda su cui lavora la chiamata. Senza, un super admin che
    // lavora su un'azienda cliente restava sulla propria e ogni regola sulle righe lo
    // respingeva. Il database accetta l'header solo se l'utente può davvero arrivarci
    // (get_effective_company_id): per chi lavora sulla sua azienda non cambia niente.
    global: { headers: { Authorization: `Bearer ${ctx.tokenUtente}`, ...(ctx.aziendaScheda ? { "x-azienda-scheda": ctx.aziendaScheda } : {}) } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function preventivoDa(admin: SupabaseClient, companyId: string, raw: unknown) {
  const testo = str(raw);
  if (!testo) throw new ToolError('Parametro "preventivo" obbligatorio (UUID o numero, es. OFF-2026-012)');
  const q = admin.from("quotes").select("id, quote_number, client_name, client_email, status, total").eq("company_id", companyId);
  const { data } = UUID_RE.test(testo) ? await q.eq("id", testo).limit(1) : await q.ilike("quote_number", testo).limit(2);
  if (!data || data.length === 0) throw new ToolError(`Preventivo «${testo}» non trovato in questa azienda`);
  if (data.length > 1) throw new ToolError(`Più preventivi corrispondono a «${testo}»: usa l'UUID.`);
  return data[0] as { id: string; quote_number: string; client_name: string | null; client_email: string | null; status: string; total: number | null };
}

async function eseguiSilvio(admin: SupabaseClient, ctx: KeyCtx, companyId: string, nome: string, args: Record<string, unknown>) {
  await assertCommercialServiceSurface(admin,companyId,ctx.created_by);
  const strumento = STRUMENTI_SILVIO[nome];
  if (!strumento) throw new ToolError(`Strumento ${nome} non disponibile`);
  const esito = await strumento.executor(args, {
    supabase: admin, companyId, userId: ctx.created_by, primaryRole: ctx.attore?.ruolo ?? "company_admin",
    staffPermissions: ctx.attore?.permessi ?? null,
  }) as Record<string, unknown>;
  if (esito && typeof esito === "object" && "error" in esito && esito.error) throw new ToolError(String(esito.error));
  return esito;
}

async function moduloFv(admin: SupabaseClient, ctx: KeyCtx, args: Record<string, unknown>) {
  const az = await resolveCompany(admin, ctx, args);
  const db = clienteUtente(ctx);
  const { data, error } = await db.rpc("resolve_company_feature", {
    p_company_id: az.id, p_feature_key: "modulo_fotovoltaico_attivo",
  }).maybeSingle();
  if (error || (data as {access_level?:string}|null)?.access_level !== "enabled") {
    throw new ToolError("Modulo Fotovoltaico non disponibile per questa azienda.");
  }
  return { db, az };
}

// Come il wizard: prima la personalizzazione sincronizzata, altrimenti il
// modello editoriale dell’intervento. Mai accettare il layout dalla chat.
async function modelloFvPerBozza(db: SupabaseClient, companyId: string, modelId: string) {
  const { data: copia, error } = await db.from("modelli_libreria_azienda").select("contenuto")
    .eq("company_id", companyId).eq("chiave", `eic:full-fv-module:v1:${companyId}:${modelId}`).maybeSingle();
  if (error) throw new ToolError("Impossibile leggere il modello fotovoltaico personalizzato.");
  let template;
  if(copia){
    try{template=modelloSincronizzato("fotovoltaico",companyId,modelId,copia.contenuto);}
    catch{throw new ToolError("Personalizzazione fotovoltaica non valida.");}
  }
  if (!copia) {
    const { data: base, error: erroreBase } = await db.from("fv_template_pdf").select("*").eq("company_id", companyId).maybeSingle();
    if (erroreBase) throw new ToolError("Modello di base fotovoltaico non disponibile.");
    template = createFullFvTemplate(base ?? {}, companyId, modelId);
  }
  const modello = modelloFotovoltaico({version:1,companyId,modelId,capturedAt:new Date().toISOString(),template},companyId);
  if (!modello || !Array.isArray(template.pdf_pages_order) || !template.pdf_pages_order.length ||
    (copia && (copia.contenuto?.companyId !== companyId || copia.contenuto?.moduleId !== modelId))) {
    throw new ToolError("Modello fotovoltaico non valido. Nessun preventivo creato.");
  }
  return modello;
}

const dimensioneMisura = {type:"number", minimum:0.000001, maximum:1e6};
const VOCE = {
  type: "object",
  properties: {
    famiglia_id: { type: "string", format: "uuid", description: "ID di lista_listino o carica_voce_listino. Ometti solo per voci libere." },
    nome: { type: "string" },
    descrizione: { type: "string" },
    quantita: { type: "number" },
    unita: { type: "string", description: "mq, ml, pz, a corpo…" },
    prezzo_unitario: { type: "number", description: "Euro, IVA esclusa" },
    tipo: { type: "string", enum: ["material", "labor", "subcontract", "service", "other"] },
    iva: { type: "number" },
  },
  required: ["nome", "quantita", "prezzo_unitario"],
  additionalProperties: false,
};

const FILTRI_DOCUMENTI = {
  type: "object", additionalProperties: false,
  properties: {
    company: { type: "string" }, numero: { type: "string" }, stato: { type: "string" },
    dal: { type: "string", format: "date" }, al: { type: "string", format: "date" },
    offset: { type: "integer", minimum: 0 },
  },
};

async function paginaImportata(admin: SupabaseClient, company: string, id: string, args: Record<string, unknown>) {
  const pag = pagina(args, intLimit(args.limite, 300, 300));
  const { data, error, count } = await admin.from("computo_voci_estratte")
    .select("id, ordine, codice_voce, descrizione_breve, unita_misura, quantita, prezzo_unitario_computo, importo_computo, prezzo_unitario_impresa, matched_name, capitolo_nome", {count:"exact"})
    .eq("computo_upload_id", id).eq("company_id", company).order("ordine").order("id").range(pag.inizio, pag.fine - 1);
  if (error || count == null || !data || (!data.length && count > pag.inizio)) {
    throw new ToolError(`Lettura voci non riuscita. Riprova voci_computo_importato con computo_id ${id}, senza reimportare il file.`);
  }
  const dopo = pag.inizio + data.length;
  return { computo_id:id, totale_voci:count, voci:data, prossimo_cursore:dopo < count ? dopo : null,
    nota:"Voci estratte da verificare. prezzo_unitario_impresa è il prezzo da listino quando trovato. Continua con voci_computo_importato fino a cursore nullo." };
}

export const AZIENDA_TOOLS: ToolDef[] = [
  {
    name: "ordini_acquisto",
    description: "Consulta gli ordini fornitori per numero, stato e data di emissione. Mostra le quantità ordinate e ricevute, senza costi.",
    scope: "orders:read",
    inputSchema: FILTRI_DOCUMENTI,
    handler: async (admin,ctx,args) => {
      const az = await resolveCompany(admin,ctx,args);
      let q = clienteUtente(ctx).from("purchase_orders")
        .select("id,oda_number,status,issue_date,expected_delivery_date,actual_delivery_date,purchase_order_items(quantity,quantity_received)")
        .eq("company_id",az.id);
      if (str(args.numero)) q=q.eq("oda_number",str(args.numero));
      if (str(args.stato)) q=q.eq("status",str(args.stato));
      if (args.dal) q=q.gte("issue_date",args.dal);
      if (args.al) q=q.lte("issue_date",args.al);
      const da=num(args.offset)??0;
      const {data,error}=await q.order("issue_date",{ascending:false}).order("id").range(da,da+50);
      if (error) throw new ToolError(error.message);
      return { ordini:(data??[]).slice(0,50).map(o=>({...o,apri:`${URL_APP}/azienda/ordini-acquisto/${o.id}`})),
        prossimo_offset:(data??[]).length>50 ? da+50:null };
    },
  },
  {
    name: "ddt_ricevuti",
    description: "DDT in entrata per numero, stato o data di ricezione, con anomalie e collegamenti agli ordini. Non registra movimenti.",
    scope: "orders:read",
    inputSchema: FILTRI_DOCUMENTI,
    handler: async (admin,ctx,args) => {
      const az = await resolveCompany(admin,ctx,args);
      let q = clienteUtente(ctx).from("ddt_ricezione")
        .select("id,numero_ddt,stato,data_ricezione,has_damages,purchase_order_id,ddt_righe(quantita,unita_misura)")
        .eq("company_id",az.id);
      if (str(args.numero)) q=q.eq("numero_ddt",str(args.numero));
      if (str(args.stato)) q=q.eq("stato",str(args.stato));
      if (args.dal) q=q.gte("data_ricezione",args.dal);
      if (args.al) q=q.lte("data_ricezione",args.al);
      const da=num(args.offset)??0;
      const {data,error}=await q.order("data_ricezione",{ascending:false}).order("id").range(da,da+50);
      if (error) throw new ToolError(error.message);
      const pagina = (data ?? []).slice(0,50);
      if (!pagina.length) return { ddt:[], prossimo_offset:null };
      // È una vista con UNION, non una relazione PostgREST incorporabile.
      const legami = await clienteUtente(ctx).from("ddt_ordini_collegati")
        .select("ddt_id,purchase_order_id").eq("company_id",az.id).in("ddt_id",pagina.map(d=>d.id));
      if (legami.error) throw new ToolError(legami.error.message);
      return { ddt:pagina.map(d=>({...d,ordini:legami.data.filter(l=>l.ddt_id===d.id).map(l=>l.purchase_order_id),apri:`${URL_APP}/azienda/ddt/${d.id}`})),
        prossimo_offset:(data??[]).length>50 ? da+50:null };
    },
  },
  {
    name: "gare_in_archivio",
    description: "Elenca le gare già salvate nell'area Gare e appalti, per titolo e termine. Riporta fonte, data e fuso orario originali.",
    scope: "orders:read",
    inputSchema: {type:"object",properties:{titolo:{type:"string"},entro:{type:"string",format:"date"},offset:{type:"integer",minimum:0}},additionalProperties:false},
    handler: async (_admin,ctx,args) => {
      if (!ctx.company_id || !ctx.attore?.gare) throw new ToolError("Gare e appalti non abilitato.");
      let q=clienteUtente(ctx).from("gare_tenders")
        .select("id,title,authority,official_id,official_url,territory,deadline_date,deadline_time,timezone")
        .eq("company_id",ctx.company_id);
      if (str(args.titolo)) q=q.ilike("title",`%${str(args.titolo)}%`);
      if (args.entro) q=q.lte("deadline_date",args.entro);
      const da=num(args.offset)??0;
      const {data,error}=await q.order("deadline_date").order("id").range(da,da+50);
      if (error) throw new ToolError(error.message);
      return { gare:(data??[]).slice(0,50),apri:URL_APP+"/azienda/gare",prossimo_offset:(data??[]).length>50?da+50:null };
    },
  },
  {
    name: "modelli_preventivo",
    description: "Modelli attivi di offerta classica. Per ogni intervento specializzato cerca prima in catalogo_modelli_vendita.",
    scope: "quotes:read",
    inputSchema: { type: "object", properties: { company: { type: "string" } }, additionalProperties: false },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const { data, error } = await admin.from("quote_templates").select("id,name,is_default")
        .eq("company_id", az.id).eq("kind", "offerta").eq("is_active", true).order("name");
      if (error) throw new ToolError(error.message);
      return { azienda: az.name, modelli: data };
    },
  },
  {
    name: "catalogo_fotovoltaico",
    scope: "products:read",
    description: "Componenti del modulo FV con prezzi di vendita. Cerca per codice o descrizione. Usa gli ID per il preventivo fotovoltaico.",
    inputSchema: { type: "object", properties: { company: { type: "string" }, cerca: { type: "string" }, categoria: { type: "string" }, offset: { type: "integer", minimum: 0 } }, additionalProperties: false },
    handler: async (admin, ctx, args) => {
      const { db, az } = await moduloFv(admin,ctx,args);
      let q = db.from("articoli_native").select("id,codice,descrizione,categoria_fv,prezzo_vendita,potenza_w,potenza_kw,capacita_kwh,marca_fv,modello_fv")
        .eq("company_id",az.id).eq("attivo",true).not("categoria_fv","is",null);
      if (str(args.categoria)) q = q.eq("categoria_fv",str(args.categoria));
      const cerca = str(args.cerca)?.replace(/[^\p{L}\p{N} -]/gu," ").trim();
      if (cerca) q = q.or(`descrizione.ilike.%${cerca}%,codice.ilike.%${cerca}%`);
      const da = num(args.offset) ?? 0;
      const {data,error} = await q.order("id").range(da,da+49);
      if (error) throw new ToolError(error.message);
      return {componenti:data, prossimo_offset:data?.length===50 ? da+50 : null,
        ...(!data?.length && da===0 ? {nota: cerca || str(args.categoria)
          ? "Nessun componente con questi filtri: riprova senza filtri."
          : "Il catalogo FV dell'azienda è vuoto. Chiedi all'utente marca, modello, potenza e prezzo dei componenti e salvali con crea_componente_fotovoltaico, poi crea il preventivo."} : {})};
    },
  },
  {
    name: "crea_componente_fotovoltaico",
    scope: "products:write",
    description: "Salva nel catalogo FV un prodotto mancante dopo aver verificato codice, modello e prezzi con l'utente. Prezzi unitari IVA esclusa.",
    inputSchema: {type:"object",properties:{
      company:{type:"string"}, codice:{type:"string"}, descrizione:{type:"string"}, marca:{type:"string"}, modello:{type:"string"},
      categoria:{type:"string",enum:["pannello","inverter","accumulo","wallbox","ottimizzatore","struttura","cavi","altro"]},
      prezzo_vendita:{type:"number",minimum:0.01},prezzo_acquisto:{type:"number",minimum:0},
      potenza_w:{type:"number",minimum:1},potenza_kw:{type:"number",minimum:0.01},capacita_kwh:{type:"number",minimum:0.01}
    }, required:["codice","descrizione","categoria","prezzo_vendita"],additionalProperties:false},
    handler: async (admin, ctx, args) => {
      const {db,az}=await moduloFv(admin,ctx,args);
      const codice=str(args.codice);
      if (!codice || !str(args.descrizione) || (args.categoria==="pannello" && !args.potenza_w) ||
        (args.categoria==="accumulo" && !args.capacita_kwh)) throw new ToolError("Verifica codice, descrizione, potenza del pannello o capacità della batteria.");
      const {data:esistenti,error:err}=await db.from("articoli_native").select("id").eq("company_id",az.id).eq("codice",codice).limit(1);
      if (err || esistenti?.length) throw new ToolError("Codice già presente o non verificabile. Controlla il catalogo prima di continuare.");
      const {data,error}=await db.from("articoli_native").insert({
        company_id:az.id,codice,descrizione:str(args.descrizione),categoria_fv:args.categoria,marca_fv:str(args.marca),
        modello_fv:str(args.modello),prezzo_acquisto:num(args.prezzo_acquisto),prezzo_vendita:args.prezzo_vendita,
        potenza_w:num(args.potenza_w),potenza_kw:num(args.potenza_kw),capacita_kwh:num(args.capacita_kwh),attivo:true,unita_misura:"pz",
      }).select("id,codice,prezzo_vendita").single();
      if(error) throw new ToolError(error.message);
      return data;
    },
  },
  {
    name: "crea_preventivo_fotovoltaico",
    description: "Crea nel modulo Fotovoltaico una bozza con il modello aziendale FV. Pannelli, inverter e accumuli si prendono da catalogo_fotovoltaico; cavi, struttura e accessori possono essere componenti liberi (descrizione e prezzo, senza articolo_id). Il prezzo di un articolo di catalogo si può cambiare per questo cliente con prezzo_libero=true; prezzo_finale fissa l'imponibile a corpo dell'intero impianto. Per manutenzione e sola fornitura di componenti consumi, costo dell'energia e ore di sole sono facoltativi; per gli altri modelli chiedili, non inventarli. Mostra prima le righe. Poi documento_fotovoltaico.",
    scope: "quotes:write",
    inputSchema: { type:"object",properties:{
      company:{type:"string"},cliente_nome:{type:"string"},indirizzo:{type:"string"},
      modello:{type:"string",enum:["nuovo","aziendale","aziendale-noleggio","accumulo","ampliamento","componenti","manutenzione"],description:"ID esatto da catalogo_modelli_vendita"},
      archetipo:{type:"string",enum:["privato_prima","privato_seconda","privato_isee","pmi","condominio","cer","industriale_grande"]},
      iva:{type:"number",minimum:0,maximum:100,description:"Percentuale, es. 10"},
      pannelli_finali:{type:"integer",minimum:1,maximum:100000,description:"Obbligatorio per interventi su impianti esistenti. Numero totale dopo i lavori."},
      potenza_finale_kwp:{type:"number",minimum:0.01,maximum:100000,description:"Obbligatorio per interventi su impianti esistenti. Potenza complessiva dopo i lavori."},
      ore_sole_annue:{type:"number",minimum:1,maximum:8760},consumo_annuo_kwh:{type:"number",minimum:1},costo_kwh:{type:"number",minimum:0.0001},
      prezzo_finale:{type:"number",minimum:0.01,description:"Facoltativo: prezzo a corpo dell'impianto, IVA esclusa, deciso dall'utente. Sostituisce la somma delle righe."},
      servizi:{type:"array",description:"Posa e altri servizi extra a preventivo, importi IVA esclusa",maxItems:100,
        items:{type:"object",properties:{descrizione:{type:"string",minLength:1},quantita:{type:"number",minimum:0.01},
          costo_unitario:{type:"number",minimum:0},prezzo_unitario:{type:"number",minimum:0}},
          required:["descrizione","quantita","prezzo_unitario"],additionalProperties:false}},
      componenti:{type:"array",minItems:0,maxItems:200,description:"Articoli del catalogo (con articolo_id) oppure componenti liberi (senza articolo_id, con descrizione). Per la sola manutenzione passa [] e specifica i servizi.",items:{type:"object",properties:{
        articolo_id:{type:"string",format:"uuid",description:"Dal catalogo FV. Obbligatorio per pannelli, inverter e accumuli"},
        quantita:{type:"number",minimum:0.01,description:"Pezzi interi per pannelli, inverter e accumuli; decimali ammessi per il resto (es. metri di cavo)"},
        prezzo_unitario:{type:"number",minimum:0,description:"IVA esclusa. Per un articolo di catalogo deve essere il suo prezzo, salvo prezzo_libero"},
        prezzo_libero:{type:"boolean",description:"true = prezzo deciso dall'utente per questo preventivo, diverso dal catalogo"},
        descrizione:{type:"string",description:"Solo componenti liberi"},
        categoria:{type:"string",enum:["wallbox","ottimizzatore","struttura","cavi","altro"],description:"Solo componenti liberi (default altro)"},
        unita:{type:"string",description:"Solo componenti liberi (default pz)"},
        costo_unitario:{type:"number",minimum:0,description:"Solo componenti liberi: costo d'acquisto, se noto"}
      },required:["quantita","prezzo_unitario"],additionalProperties:false}}
    },required:["modello","cliente_nome","indirizzo","archetipo","iva","componenti"],additionalProperties:false},
    handler:async(admin,ctx,args)=>{
      const {db,az}=await moduloFv(admin,ctx,args);
      if (!str(args.cliente_nome)||!str(args.indirizzo)) throw new ToolError("Indica cliente e indirizzo.");
      const modello_snapshot = await modelloFvPerBozza(db,az.id,String(args.modello));
      const {data,error}=await db.rpc("mcp_bozza_fotovoltaico",{p_company_id:az.id,p_dati:{...args,modello_snapshot}});
      if(error||!data?.progetto_id) throw new ToolError(error?.message??"Bozza non salvata");
      return {...data, modello:"Fotovoltaico", intervento:modello_snapshot.modelId,chiave:"fotovoltaico/"+modello_snapshot.modelId,apri:`${URL_APP}/azienda/marketing/fotovoltaico/${data.progetto_id}`,prossimo_passo:"documento_fotovoltaico"};
    },
  },
  {
    name:"cerca_progetto_fotovoltaico",
    scope:"quotes:read",
    description:"Ritrova preventivi FV attivi per numero, cliente o stato. Mostra il modello salvato, il totale e il link alla scheda. Prima di ricreare una bozza verifica qui.",
    inputSchema:{type:"object",additionalProperties:false,properties:{
      numero:{type:"string"},cliente:{type:"string",maxLength:100},stato:{type:"string"},offset:{type:"integer",minimum:0},
    }},
    handler:async(admin,ctx,args)=>{
      if(!ctx.company_id) throw new ToolError("Usa il collegamento aziendale.");
      const {db,az}=await moduloFv(admin,ctx,args);
      let q=db.from("fv_progetti").select("id,numero,cliente_nome,cliente_cognome,cliente_ragione_sociale,stato,potenza_kwp,prezzo_vendita_iva_inclusa,intervento:modello_snapshot->>modelId,pdf_vendita_url,updated_at")
        .eq("company_id",az.id).eq("annullato",false);
      if(str(args.numero)) q=q.eq("numero",str(args.numero));
      if(str(args.stato)) q=q.eq("stato",str(args.stato));
      const cliente=str(args.cliente);
      if(cliente){
        if(!/^[\p{L}\p{M}0-9 '&-]+$/u.test(cliente)) throw new ToolError("Cerca con una parte semplice del nome o per numero.");
        q=q.or(`cliente_nome.ilike.*${cliente}*,cliente_cognome.ilike.*${cliente}*,cliente_ragione_sociale.ilike.*${cliente}*`);
      }
      const da=num(args.offset)??0;
      const {data,error}=await q.order("updated_at",{ascending:false}).order("id").range(da,da+25);
      if(error) throw new ToolError("Ricerca fotovoltaico non disponibile.");
      return {progetti:data.slice(0,25).map(({pdf_vendita_url,...r})=>({...r,chiave:r.intervento?"fotovoltaico/"+r.intervento:null,documento_disponibile:!!pdf_vendita_url,
        apri:`${URL_APP}/azienda/marketing/fotovoltaico/${r.id}`})),prossimo_offset:data.length>25?da+25:null};
    },
  },
  {
    name:"documento_fotovoltaico",
    description:"Calcola la bozza FV e prepara il documento commerciale con il modello Fotovoltaico dell'azienda. Poi usa pdf_preventivo_chat con chiave e progetto_id. Nessun invio.",
    scope:"quotes:write",
    inputSchema:{type:"object",properties:{company:{type:"string"},progetto_id:{type:"string",format:"uuid"}},required:["progetto_id"],additionalProperties:false},
    handler:async(admin,ctx,args)=>{
      const {db,az}=await moduloFv(admin,ctx,args);
      const id=str(args.progetto_id);
      const {data:p,error}=await db.from("fv_progetti").select("id,numero,stato,pdf_vendita_url,prezzo_vendita_iva_inclusa")
        .eq("company_id",az.id).eq("id",id).eq("annullato",false).maybeSingle();
      if(error||!p) throw new ToolError("Progetto non disponibile.");
      const apri=`${URL_APP}/azienda/marketing/fotovoltaico/${p.id}`;
      const risultato={modello:"Fotovoltaico",numero:p.numero,apri,formato:"Documento stampabile in PDF dalla scheda"};
      if(p.pdf_vendita_url) return {...risultato,totale:p.prezzo_vendita_iva_inclusa};
      if(p.stato!=="bozza") throw new ToolError("Solo le bozze possono essere calcolate qui.");
      if(p.prezzo_vendita_iva_inclusa==null) await funzioneComeUtente(ctx,"fv-calcolo-finanziario",{progetto_id:p.id});
      const {data:calcolato}=await db.from("fv_progetti").select("prezzo_vendita_iva_inclusa,cliente_tipo,economia_azienda").eq("id",p.id).eq("company_id",az.id).eq("stato","bozza").single();
      if(!calcolato || !(calcolato.prezzo_vendita_iva_inclusa>0)) throw new ToolError("Calcolo incompleto. Verifica la bozza in "+apri);
      if (calcolato.cliente_tipo === "azienda" && !calcolato.economia_azienda) {
        return { numero:p.numero, modello:"Fotovoltaico aziendale", stato:"bozza", totale:calcolato.prezzo_vendita_iva_inclusa,
          apri:apri+"/modifica", prossimo_passo:"Conferma il prospetto economico aziendale nel wizard prima di generare il PDF. Non ricreare la bozza." };
      }
      const doc=await funzioneComeUtente(ctx,"fv-genera-pdf",{progetto_id:p.id,tipo:"vendita"});
      if(!doc.url) throw new ToolError("Documento non disponibile. Bozza salvata in "+apri);
      return {...risultato,totale:calcolato.prezzo_vendita_iva_inclusa,pagine:doc.pages_count};
    },
  },
  {
    name: "proponi_voci_preventivo",
    description: "Propone le voci di un preventivo prendendo prezzi e articoli dal LISTINO dell'azienda, da una descrizione del lavoro e dalle misure (anche quelle che leggi tu da una planimetria o da una foto). Non salva niente: mostra le voci all'utente, poi usa crea_preventivo. Consuma crediti AI dell'azienda.",
    scope: "quotes:write",
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" },
        descrizione: { type: "string", description: "Il lavoro: es. «rifacimento bagno 6 mq, piatto doccia, sanitari sospesi»" },
        tipo_lavoro: { type: "string" },
        misure: {
          type: "array",
          items: { type: "object", properties: { label: { type: "string" }, valore: { type: "number" }, unita: { type: "string" } }, required: ["label", "valore", "unita"] },
        },
      },
      required: ["descrizione"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const esito = await funzioneInterna("ai-genera-preventivo-v2", {
        company_id: az.id, per_utente: ctx.created_by, descrizione: str(args.descrizione),
        tipo_lavoro: str(args.tipo_lavoro) ?? undefined, misure: Array.isArray(args.misure) ? args.misure : undefined,
        input_mode: "testo",
      });
      return { azienda: az.name, sezioni: esito.sezioni ?? [], note: esito.note ?? null, avvertenze: esito.avvertenze ?? [] };
    },
  },
  {
    name: "crea_preventivo",
    description: "Crea una bozza Preventivo / computo metrico nell’editor aziendale. Mostra prima cliente, voci, sconto e IVA (predefinita 22%). Usa un solo ID esistente per collegare il cliente o il contatto. Senza ID salva solo il nominativo. Per modelli specialistici consulta catalogo_modelli_vendita. Per il PDF usa pdf_preventivo_computo.",
    scope: "quotes:write",
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        company: { type: "string" },
        cliente_nome: { type: "string" }, cliente_email: { type: "string" }, cliente_telefono: { type: "string" },
        cliente_id: { type: "string", format: "uuid" }, contatto_id: { type: "string", format: "uuid" },
        titolo: { type: "string" }, descrizione: { type: "string" },
        tipo_lavoro: { type: "string" }, indirizzo_lavori: { type: "string" },
        validita_giorni: { type: "integer", minimum: 1, maximum: 365 },
        iva_predefinita: { type: "number", minimum: 0, maximum: 100 },
        sconto_percentuale: { type: "number", minimum: 0, maximum: 100 },
        voci: { type: "array", minItems: 1, maxItems: 200, items: { ...VOCE, properties: {
          sicurezza: {type:"boolean",description:"Oneri di sicurezza esclusi dal ribasso"},
          detrazione: {type:"boolean",description:"Sottrai la voce intera. Indica sempre la quantità positiva."},
          misure: {type:"array",minItems:1,maxItems:50,description:"La somma delle misure al netto delle aperture deve coincidere con quantita.",
            items:{type:"object",additionalProperties:false,properties:{descrizione:{type:"string",maxLength:300},parti:dimensioneMisura,
              lunghezza:dimensioneMisura,larghezza:dimensioneMisura,altezza:dimensioneMisura,sottrai:{type:"boolean"}}}},
          ...VOCE.properties, capitolo: { type: "string" }, prezzo_unitario: { type: "number", minimum: 0 },
          iva: { type: "number", minimum: 0, maximum: 100 },
        } } },
      },
      required: ["cliente_nome", "voci"],
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const voci = (Array.isArray(args.voci) ? args.voci : []) as Record<string, unknown>[];
      // Il rimando al modulo Fotovoltaico vale solo per chi quel modulo lo ha:
      // un'azienda senza modulo deve poter fare il suo preventivo FV a voci libere.
      if (ctx.attore?.moduli?.has("modulo_fotovoltaico_attivo")
        && [args.tipo_lavoro,args.titolo].some(v=>/\b(?:fotovoltaic[oaie]|fv)\b/i.test(String(v)))) {
        throw new ToolError("Questa azienda ha il modulo Fotovoltaico: usa crea_preventivo_fotovoltaico (catalogo_fotovoltaico per i componenti).");
      }
      if (voci.some(v=>v.famiglia_id) && !ctx.attore?.admin && !ctx.attore?.permessi?.can_view_settings_pricing) {
        throw new ToolError("Non hai accesso al listino.");
      }
      const db = clienteUtente(ctx);
      if (args.cliente_id && args.contatto_id) throw new ToolError("Scegli un solo intestatario.");
      if (args.contatto_id && !ctx.attore?.moduli?.has("crm_modulo")) throw new ToolError("CRM non disponibile.");
      if (args.cliente_id || args.contatto_id) {
        const query = args.cliente_id
          ? db.from("profiles").select("id").eq("id", args.cliente_id).is("deleted_at", null)
          : db.from("marketing_contacts").select("id").eq("id", args.contatto_id);
        const { data, error } = await query.eq("company_id", az.id).maybeSingle();
        if (error || !data) throw new ToolError("Intestatario non disponibile in questa azienda.");
        if (args.cliente_id) {
          const ruolo = await db.from("user_roles").select("user_id").eq("user_id", data.id).eq("role", "customer").maybeSingle();
          if (ruolo.error || !ruolo.data) throw new ToolError("Scegli un cliente dell’anagrafica.");
        }
      }
      const ids = [...new Set(voci.map(v => str(v.famiglia_id)).filter((id): id is string => !!id))];
      const listino = ids.length ? await db.from("article_families")
        .select("id,nome,unit_of_measure,prezzo_base_vendita").eq("company_id", az.id).in("id", ids)
        : { data: [], error: null };
      if (listino.error || listino.data?.length !== ids.length) throw new ToolError("Verifica le voci del listino aziendale.");
      let bozza;
      try {
        bozza = preparaComputoMcp(args, listino.data);
      } catch {
        throw new ToolError("Verifica intestazione, testi, quantità nette delle misure, prezzi, IVA e sconto. Per le voci a corpo usa quantità 1.");
      }
      const { payload, ...importi } = bozza;
      const id = crypto.randomUUID();
      const apri = URL_APP + percorsoComputoNativo(id);
      // Anche dopo una risposta persa, verifica lo stesso ID senza ripetere la scrittura.
      const salvataggio = await Promise.resolve(db.rpc("computo_preventivo_salva_progressivo", {
        p_company_id: az.id, p_id: id, p_revision: 0, p_payload: payload, p_total: importi.totale, p_costi: null,
      })).catch(() => null);
      const conferma = salvataggio?.data;
      const lettura = await db.from("computo_preventivo_drafts").select("id,revision,total,payload,updated_at")
        .eq("company_id", az.id).eq("id", id).maybeSingle();
      const data = lettura.data;
      if (lettura.error || !data || data.id !== id || data.revision !== 1 || typeof data.updated_at !== "string"
        || (conferma && (conferma.id !== id || conferma.revision !== 1))
        || data.total == null || Number(data.total) !== importi.totale || canonicalJson(data.payload) !== canonicalJson(payload)) {
        throw new ToolError("Salvataggio non confermato. Controlla la bozza prima di riprovare " + apri);
      }
      return { azienda: az.name, tipo: "computo", bozza_id: id, revisione: data.revision, apri, ...importi,
        collegato: !!(args.cliente_id || args.contatto_id), prossimo: "Verifica con leggi_preventivo_computo e genera la copia con pdf_preventivo_computo." };
    },
  },
  {
    name: "pdf_preventivo",
    description: "Genera il PDF classico. Per il documento firmato usa solo_firmato=true con il collegamento aziendale. Usa incorpora solo per client MCP con supporto ai file binari. Per i modelli specializzati usa pdf_preventivo_chat.",
    scope: "quotes:read",
    inputSchema: {
      type: "object",
      properties: { solo_firmato:{type:"boolean"}, incorpora: {type:"boolean"}, company: { type: "string" }, preventivo: { type: "string", description: "UUID o numero" } },
      required: ["preventivo"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const p = await preventivoDa(admin, az.id, args.preventivo);
      if(ctx.kind==="oauth" && ctx.ambito==="azienda" && ctx.company_id===az.id){
        const db=clienteUtente(ctx);
        const q=await db.from("quotes").select("id,source,status").eq("company_id",az.id).eq("id",p.id).maybeSingle();
        if(q.error||!q.data)throw new ToolError("Preventivo non disponibile.");
        if(/^modulo:(sr|bagni|tetti|clm|rst|ele|idr|pav|pis|fv):/.test(q.data.source??""))throw new ToolError("Usa pdf_preventivo_chat con progetto e modello del modulo.");
        const firma=await leggiFirma(db,az.id,"quote",p.id);
        if(firma){
          const originale=await scaricaOriginale(admin,db,ctx,firma);
          return {preventivo:p.quote_number,firmato:true,sha256:originale.sha256,link_pdf:originale.link_pdf,
            valido_per:originale.valido_per,blob:args.incorpora===true?codificaPdf(originale.bytes):undefined};
        }
        if(["signed","accepted","firmato","firmata","accettato","accettata"].includes(q.data.status))throw new ToolError("Consulta l’originale archiviato. PDF non rigenerato.");
      }
      if(args.solo_firmato===true)throw new ToolError("Originale firmato non disponibile per questo collegamento.");
      const esito = await funzioneInterna("generate-quote-pdf", { quote_id: p.id, per_utente: ctx.created_by });
      if(!esito.signed_url) throw new ToolError("Link del preventivo non disponibile.");
      return { preventivo: p.quote_number, cliente: p.client_name, link_pdf: esito.signed_url ?? null, valido_per: "1 ora" };
    },
  },
  {
    name: "invia_preventivo_in_firma",
    description: "Manda al cliente il preventivo da firmare (email con link di firma elettronica). Invio REALE: mostra destinatario e messaggio e chiedi conferma.",
    scope: "email:send",
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" }, preventivo: { type: "string" },
        email: { type: "string", description: "Se vuota, quella del cliente nel preventivo" },
        nome: { type: "string" }, messaggio: { type: "string" },
        scadenza_giorni: { type: "integer", minimum: 1, maximum: 90 },
        solo_pdf: { type: "boolean", description: "true = manda solo il PDF, senza firma" },
      },
      required: ["preventivo"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const p = await preventivoDa(admin, az.id, args.preventivo);
      const esito = await funzioneComeUtente(ctx, "send-quote-signature", {
        quote_id: p.id, recipient_email: str(args.email) ?? p.client_email, recipient_name: str(args.nome) ?? p.client_name,
        custom_message: str(args.messaggio), expires_days: intLimit(args.scadenza_giorni, 30, 90),
        ...(args.solo_pdf === true ? { mode: "solo_pdf" } : {}),
      });
      return { preventivo: p.quote_number, inviato_a: str(args.email) ?? p.client_email, esito };
    },
  },
  {
    name: "fissa_appuntamento",
    description: "Fissa un appuntamento nel calendario aziendale (sopralluogo, riunione, consegna, visita cantiere). Date YYYY-MM-DD, ora HH:MM. Chiedi conferma prima.",
    scope: "appointments:write",
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" }, titolo: { type: "string" }, data: { type: "string" }, ora: { type: "string" },
        durata_minuti: { type: "number" }, tipo: { type: "string" }, descrizione: { type: "string" },
        indirizzo: { type: "string" }, commessa_codice: { type: "string" }, assegna_a: { type: "string" },
      },
      required: ["titolo", "data"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const { company: _c, ...resto } = args;
      return { azienda: az.name, ...(await eseguiSilvio(admin, ctx, az.id, "fissa_appuntamento", resto)) };
    },
  },
  {
    name: "crea_sopralluogo",
    description: "Crea un sopralluogo (rilievo) da fare: modello (es. bagno, infissi, tetto, fotovoltaico), cliente, tecnico, data, indirizzo.",
    scope: "appointments:write",
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" }, tipo_rilievo: { type: "string" }, cliente_nome: { type: "string" },
        tecnico: { type: "string" }, data_ora: { type: "string" }, indirizzo: { type: "string" }, citta: { type: "string" },
        cap: { type: "string" }, provincia: { type: "string" }, commessa_codice: { type: "string" }, note: { type: "string" },
      },
      required: ["tipo_rilievo"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const { company: _c, ...resto } = args;
      return { azienda: az.name, ...(await eseguiSilvio(admin, ctx, az.id, "crea_sopralluogo", resto)) };
    },
  },
  {
    name: "link_caricamento",
    description: "Porta in Edilizia in Cloud un file della chat (planimetria PDF/immagine/DWG/DXF, oppure computo PDF/Excel/XPWE). Restituisce: «caricamento_diretto», un indirizzo dove caricare il file con PUT — se hai l'esecuzione del codice e il file è nella tua cartella, caricalo tu con il comando curl indicato, senza chiedere niente all'utente; e «link», una pagina dove l'utente trascina il file se tu non puoi. Valgono 2 ore. Su ChatGPT usa invece carica_file_dalla_chat. Poi leggi_file_caricato o importa_computo con il percorso restituito.",
    scope: "quotes:write",
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" },
        tipo: { type: "string", enum: ["planimetria", "computo", "foto_render", "contratto_firmato"], description: "planimetria = pianta da portare nel modulo Planimetrie; computo = computo metrico; foto_render = foto di una stanza da trasformare con genera_render; contratto_firmato = scansione del preventivo firmato dal cliente (serve anche «preventivo»)" },
        preventivo: { type: "string", description: "Solo per contratto_firmato: numero o UUID del preventivo firmato" },
        nome_file: { type: "string", description: "Nome del file con estensione, es. pianta.pdf" },
      },
      required: ["tipo", "nome_file"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const tipo = tipoFile(args.tipo);
      const nome = (str(args.nome_file) ?? "file").replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80);
      const estensione = nome.split(".").pop()?.toLowerCase() ?? "";
      const { bucket, percorso, prossimo } = destinazioneFile(tipo, az.id, nome, estensione, await preventivoDelContratto(admin, az.id, tipo, args.preventivo));
      const { data, error } = await admin.storage.from(bucket).createSignedUploadUrl(percorso);
      if (error || !data?.token) throw new ToolError(`Link di caricamento non creato: ${error?.message ?? "nessun token"}`);
      const link = `${URL_APP}/carica-file?b=${bucket}&p=${encodeURIComponent(percorso)}&t=${encodeURIComponent(data.token)}&n=${encodeURIComponent(nome)}`;
      return {
        percorso, bucket, valido_per: "2 ore", dopo_il_caricamento: prossimo,
        // Claude.ai: il file allegato sta nella sandbox dell'esecuzione del codice; da lì si carica con curl
        // (il dominio di Supabase va tra i domini consentiti dell'esecuzione del codice).
        caricamento_diretto: {
          metodo: "PUT",
          url: data.signedUrl,
          esempio_curl: `curl -sS -X PUT -H "Content-Type: <tipo del file>" --data-binary @"<percorso locale del file>" "${data.signedUrl}"`,
        },
        link,
        istruzioni_utente: "Se l'assistente non può caricarlo da sé: apri il link, trascina il file e torna qui quando vedi «Caricato».",
      };
    },
  },
  {
    // ChatGPT: con «openai/fileParams» il file allegato in chat arriva come link temporaneo da scaricare.
    name: "carica_file_dalla_chat",
    description: "Porta in Edilizia in Cloud un file che l'utente ha allegato in questa chat (planimetria, computo o foto per un render). Passa il file nel parametro «file». Poi, col percorso restituito: disegna_planimetria (file=…) per la pianta, importa_computo per il computo, genera_render per la foto; leggi_file_caricato per leggere un PDF.",
    scope: "quotes:write",
    meta: { "openai/fileParams": ["file"] },
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" },
        tipo: { type: "string", enum: ["planimetria", "computo", "foto_render", "contratto_firmato"], description: "planimetria = pianta da portare nel modulo Planimetrie; computo = computo metrico; foto_render = foto di una stanza da trasformare con genera_render; contratto_firmato = scansione del preventivo firmato dal cliente (serve anche «preventivo»)" },
        preventivo: { type: "string", description: "Solo per contratto_firmato: numero o UUID del preventivo firmato" },
        file: {
          type: "object",
          description: "Il file allegato in chat",
          properties: {
            download_url: { type: "string" }, file_id: { type: "string" },
            file_name: { type: "string" }, mime_type: { type: "string" },
          },
          required: ["download_url"],
        },
      },
      required: ["tipo", "file"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const file = (args.file ?? {}) as Record<string, unknown>;
      const indirizzo = str(file.download_url);
      let url: URL;
      try { url = new URL(indirizzo ?? ""); } catch { throw new ToolError("Il file non è arrivato: riallegalo e riprova."); }
      // Solo i file serviti da OpenAI: il server non scarica da indirizzi qualsiasi.
      if (url.protocol !== "https:" || !/(^|\.)(oaiusercontent\.com|openai\.com|chatgpt\.com)$/i.test(url.hostname)) {
        throw new ToolError("Indirizzo del file non ammesso.");
      }
      const tipo = tipoFile(args.tipo);
      const nome = (str(file.file_name) ?? "file").replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80);
      const estensione = nome.split(".").pop()?.toLowerCase() ?? "";
      const { bucket, percorso, prossimo } = destinazioneFile(tipo, az.id, nome, estensione, await preventivoDelContratto(admin, az.id, tipo, args.preventivo));
      // Niente reindirizzamenti (il dominio controllato è quello vero), 60 secondi al massimo,
      // e la lettura si ferma a 50 MB anche se il server non dichiara la dimensione.
      const MASSIMO = 50 * 1024 * 1024;
      const risposta = await fetch(url.toString(), { redirect: "error", signal: AbortSignal.timeout(60_000) })
        .catch(() => { throw new ToolError("File non scaricabile: riallegalo e riprova."); });
      if (!risposta.ok || !risposta.body) throw new ToolError(`File non scaricabile (${risposta.status}): riallegalo e riprova.`);
      if (Number(risposta.headers.get("content-length") ?? 0) > MASSIMO) throw new ToolError("Il file supera 50 MB.");
      const pezzi: Uint8Array[] = [];
      let totale = 0;
      const lettore = risposta.body.getReader();
      for (;;) {
        const { done, value } = await lettore.read();
        if (done) break;
        totale += value.byteLength;
        if (totale > MASSIMO) { await lettore.cancel(); throw new ToolError("Il file supera 50 MB."); }
        pezzi.push(value);
      }
      const byte = new Uint8Array(totale);
      let posizione = 0;
      for (const pezzo of pezzi) { byte.set(pezzo, posizione); posizione += pezzo.byteLength; }
      const { error } = await admin.storage.from(bucket).upload(percorso, byte, {
        contentType: str(file.mime_type) ?? risposta.headers.get("content-type") ?? undefined,
      });
      if (error) throw new ToolError(`File non salvato: ${error.message}`);
      return { caricato: true, percorso, bucket, nome, dimensione_kb: Math.round(byte.byteLength / 1024), prossimo_passo: prossimo };
    },
  },
  {
    name: "leggi_file_caricato",
    description: "Legge il testo di un PDF caricato con link_caricamento (planimetrie con quote e legenda, capitolati, computi in PDF). Le pagine scansionate passano dall'OCR (crediti AI dell'azienda).",
    scope: "quotes:write",
    inputSchema: {
      type: "object",
      properties: { company: { type: "string" }, percorso: { type: "string" }, bucket: { type: "string", enum: ["planimetrie", "computi"] } },
      required: ["percorso", "bucket"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const percorso = str(args.percorso) ?? "";
      if (!percorso.startsWith(`${az.id}/`)) throw new ToolError("Il file non è di questa azienda");
      const esito = await funzioneInterna("silvio-extract-pdf", {
        company_id: az.id, per_utente: ctx.created_by, storage_path: percorso, bucket: str(args.bucket), max_chars: 60000,
      });
      return { testo: esito.text ?? "", pagine: esito.pages_count ?? null, troncato: esito.truncated === true };
    },
  },
  {
    name: "importa_computo",
    description: "Importa un computo metrico caricato con link_caricamento: lo legge (PriMus/XPWE senza AI, gli altri con l'AI) e abbina le voci al listino dell'azienda. Restituisce le voci da rivedere; poi crea_preventivo.",
    scope: "quotes:write",
    inputSchema: {
      type: "object",
      properties: { company: { type: "string" }, percorso: { type: "string" }, nome_file: { type: "string" } },
      required: ["percorso"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const percorso = str(args.percorso) ?? "";
      if (!percorso.startsWith(`${az.id}/`)) throw new ToolError("Il file non è di questa azienda");
      if (!ctx.tokenUtente) throw new ToolError("Disponibile solo collegando l'assistente con l'accesso (Claude.ai o ChatGPT).");
      const nome = str(args.nome_file) ?? percorso.split("/").pop() ?? "computo";
      const estensione = nome.split(".").pop()?.toLowerCase() ?? "";
      const tipi: Record<string, string> = { pdf: "pdf", xlsx: "xlsx", xls: "xls", xpwe: "xpwe", dcf: "xpwe", xml: "xpwe", jpg: "image", jpeg: "image", png: "image", webp: "image" };
      if (!tipi[estensione]) throw new ToolError("Formato non supportato: PDF, Excel, XPWE o immagini.");
      // file_size è obbligatorio: si legge dall'archivio (il file c'è già, caricato prima).
      const cartella = percorso.slice(0, percorso.lastIndexOf("/"));
      const nomeNelBucket = percorso.slice(percorso.lastIndexOf("/") + 1);
      const { data: elenco } = await admin.storage.from("computi").list(cartella, { search: nomeNelBucket, limit: 5 });
      const oggetto = (elenco ?? []).find((o) => o.name === nomeNelBucket);
      if (!oggetto) throw new ToolError("Il file non c'è ancora: caricalo con link_caricamento o carica_file_dalla_chat (tipo computo).");
      const dimensione = Number((oggetto.metadata as Record<string, unknown> | null)?.size ?? 0);
      const { data: upload, error } = await admin.from("computo_uploads").insert({
        company_id: az.id, uploaded_by: ctx.created_by, file_name: nome, file_type: tipi[estensione],
        file_size: dimensione, storage_path: percorso, extraction_status: "uploading",
      }).select("id").single();
      if (error) throw new ToolError(`Computo non registrato: ${error.message}`);
      await funzioneComeUtente(ctx, "computo-ai-extract", { computoUploadId: upload.id });
      return paginaImportata(admin, az.id, upload.id, {});
    },
  },
  {
    name: "voci_computo_importato",
    description: "Rileggi una pagina del tuo file già estratto con importa_computo senza consumare AI. Non è il computo contrattuale della commessa.",
    scope: "quotes:read",
    inputSchema: {
      type:"object", properties:{company:{type:"string"},computo_id:{type:"string",format:"uuid"},
        cursore:cursoreSchema,limite:{type:"integer",minimum:1,maximum:300}},
      required:["computo_id"],additionalProperties:false,
    },
    handler: async (admin,ctx,args) => {
      if (ctx.kind !== "oauth" || !ctx.company_id || !ctx.created_by || ctx.ambito !== "azienda") throw new ToolError("Serve il collegamento personale aziendale.");
      const az = await resolveCompany(admin,ctx,args);
      const id = str(args.computo_id);
      if (!id || !UUID_RE.test(id)) throw new ToolError("Indica il computo_id restituito all’importazione.");
      const {data,error} = await admin.from("computo_uploads").select("id, extraction_status")
        .eq("company_id",az.id).eq("uploaded_by",ctx.created_by).eq("id",id).maybeSingle();
      if (error || !data) throw new ToolError("Importazione non disponibile per questo collegamento.");
      return {stato:data.extraction_status,...await paginaImportata(admin,az.id,id,args)};
    },
  },
];

// ── Ponte verso gli strumenti di Silvio (25/11/2026) ─────────────────────────
// Fatture, rapportini, giornale, commessa: Silvio li fa già. Qui si espongono i
// suoi esecutori con la sua descrizione dei parametri. Chi può usarli lo dice
// permessiStrumenti.ts (quelli che Silvio riserva agli amministratori lì non ci
// sono: per i dipendenti restano chiusi).
interface Ponte { mcp: string; silvio: string; scope: string; conferma?: boolean; descrizione: string }
const PONTI: Ponte[] = [
  { mcp: "fatture_ricevute", silvio: "get_received_invoices", scope: "stats:read",
    descrizione: "Fatture passive dei fornitori, da pagare e pagate, con scadenze." },
  { mcp: "fatture_da_registrare", silvio: "fatture_da_registrare", scope: "stats:read",
    descrizione: "Fatture e DDT dei fornitori letti dalle email, in attesa di essere registrati." },
  { mcp: "rate_da_incassare", silvio: "lista_fatture_restanti", scope: "stats:read",
    descrizione: "Rate e importi residui delle commesse (una rata non è una fattura)." },
  { mcp: "quadro_commessa", silvio: "quadro_commessa", scope: "orders:read",
    descrizione: "Quadro operativo di una commessa: fasi, date, avanzamento, ritardi, chi lavora." },
  { mcp: "report_commessa", silvio: "report_commessa", scope: "orders:read",
    descrizione: "Report economico di una commessa (venduto, costi, margine) dal consuntivo ufficiale." },
  { mcp: "rate_commessa", silvio: "rate_commessa", scope: "orders:read",
    descrizione: "Piano rate di una commessa: incassato, residuo, scaduto, rate agganciate agli eventi." },
  { mcp: "registra_rapportino", silvio: "registra_rapportino", scope: "orders:write", conferma: true,
    descrizione: "Registra un rapportino su una commessa (ore e lavori). Chiedi conferma prima." },
  { mcp: "approva_rapportini", silvio: "approva_rapportini", scope: "orders:write", conferma: true,
    descrizione: "Approva o rifiuta i rapportini inviati dagli operai. Chiedi conferma prima." },
  { mcp: "genera_giornale_cantiere", silvio: "genera_giornale_cantiere", scope: "orders:write",
    descrizione: "Genera il giornale di cantiere di un giorno (rapportini, foto, DDT, presenze, meteo)." },
  { mcp: "aggiorna_stato_commessa", silvio: "aggiorna_stato_commessa", scope: "orders:write", conferma: true,
    descrizione: "Cambia lo stato di una commessa con la procedura dell'app. Chiedi conferma prima." },
  { mcp: "aggiungi_nota_commessa", silvio: "aggiungi_nota_commessa", scope: "orders:write",
    descrizione: "Aggiunge una nota interna al diario della commessa (mai inviata al cliente)." },
  { mcp: "registra_incasso_commessa", silvio: "registra_pagamento_commessa", scope: "orders:write", conferma: true,
    descrizione: "Registra un incasso su una commessa (rata pagata). Chiedi conferma con importo e data." },
  { mcp: "ore_assenze_dipendente", silvio: "calcola_ore_mese_dipendente", scope: "hr:read",
    descrizione: "Ore di ferie, malattia, permessi e 104 di un dipendente in un mese." },
  { mcp: "blocca_slot_calendario", silvio: "blocca_slot_calendario", scope: "appointments:write",
    descrizione: "Blocca uno slot in calendario (es. per un sopralluogo)." },
];

function schemaSilvio(nome: string): Record<string, unknown> {
  const parametri = (STRUMENTI_SILVIO[nome] as { schema?: { function?: { parameters?: Record<string, unknown> } } } | undefined)
    ?.schema?.function?.parameters ?? { type: "object", properties: {} };
  const proprieta = (parametri.properties as Record<string, unknown> | undefined) ?? {};
  return { ...parametri, type: "object", properties: { company: { type: "string" }, ...proprieta } };
}

export const PONTE_SILVIO_TOOLS: ToolDef[] = PONTI.map((p) => ({
  name: p.mcp,
  description: p.descrizione,
  scope: p.scope,
  conferma: p.conferma,
  get inputSchema() { return schemaSilvio(p.silvio); },
  handler: async (admin, ctx, args) => {
    const az = await resolveCompany(admin, ctx, args);
    const { company: _c, ...resto } = args;
    return { azienda: az.name, ...(await eseguiSilvio(admin, ctx, az.id, p.silvio, resto)) };
  },
}));

export const ALTRI_TOOLS: ToolDef[] = [
  {
    name: "fatture_emesse",
    description: "Fatture emesse (anche PA, proforma e note di credito): numero, data, cliente, totale, scadenza, pagato, stato SdI. Filtri per periodo, cliente, tipo.",
    scope: "stats:read",
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" },
        dal: { type: "string", description: "YYYY-MM-DD" }, al: { type: "string", description: "YYYY-MM-DD" },
        cliente: { type: "string", description: "Parte del nome del cliente" },
        tipo: { type: "string", enum: ["fattura", "fattura_pa", "proforma", "nota_credito"] },
        solo_non_pagate: { type: "boolean" },
        cursore: cursoreSchema,
        limite: { type: "integer", minimum: 1, maximum: 200 },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const dal = str(args.dal), al = str(args.al);
      if ((args.dal !== undefined && (!dal || !dataReale(dal))) ||
          (args.al !== undefined && (!al || !dataReale(al))) || (dal && al && dal > al)) throw new ToolError("Periodo non valido.");
      const limite = intLimit(args.limite,50,200);
      const cerca = str(args.cliente)?.toLowerCase();
      const fatture = [];
      // La UI compone il nominativo anche da nome + cognome. Scansiona a blocchi
      // senza interpolare testo utente in filtri PostgREST e limita solo i risultati.
      let posizione = pagina(args,limite).inizio;
      for (let blocco = 0; blocco < 10; blocco++) {
        const ampiezza = cerca ? 250 : limite;
        let q = admin.from("documenti_fiscali")
          .select("id, numero, tipo, data_emissione, data_scadenza, cliente_snapshot, totale_documento, totale_da_pagare, importo_pagato, pagato_at, stato, sdi_stato",{count:"exact"})
          .eq("company_id", az.id).is("deleted_at", null)
          .in("tipo", str(args.tipo) ? [str(args.tipo)!] : ["fattura", "fattura_pa", "proforma", "nota_credito"]);
        if (dal) q = q.gte("data_emissione",dal);
        if (al) q = q.lte("data_emissione",al);
        if (args.solo_non_pagate === true) q = q.is("pagato_at", null);
        const {data,error,count} = await q.order("data_emissione",{ascending:false}).order("id").range(posizione,posizione+ampiezza-1);
        if (error || !data || count == null || (!data.length && posizione < count)) throw new ToolError("Lettura fatture incompleta. Riprova con gli stessi filtri.");
        for (const d of data) {
          posizione++;
          const c = d.cliente_snapshot ?? {};
          const cliente = str(c.denominazione) ?? str(c.ragione_sociale) ?? [c.nome,c.cognome].filter(Boolean).join(" ");
          if (cerca && !cliente.toLowerCase().includes(cerca)) continue;
          fatture.push({ id:d.id, numero:d.numero,tipo:d.tipo,data:d.data_emissione,scadenza:d.data_scadenza,cliente,
            totale:d.totale_documento,da_pagare:d.totale_da_pagare,pagato:d.importo_pagato,pagata_il:d.pagato_at,stato:d.stato,sdi:d.sdi_stato });
          if (fatture.length === limite) break;
        }
        if (posizione >= count) return {azienda:az.name,fatture,prossimo_cursore:null};
        if (fatture.length === limite) break;
      }
      return {azienda:az.name,fatture,prossimo_cursore:posizione,nota:"Risultato parziale. Continua con gli stessi filtri anche se la pagina è vuota."};
    },
  },
  {
    name: "agenda",
    description: "Appuntamenti in calendario fra due date (sopralluoghi, riunioni, consegne, visite cantiere).",
    scope: "appointments:read",
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" },
        dal: { type: "string", description: "YYYY-MM-DD (default oggi)" },
        al: { type: "string", description: "YYYY-MM-DD (default fra 7 giorni)" },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const oggi = new Date().toISOString().slice(0, 10);
      const fra7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
      const giorno = (v: unknown, def: string) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : def);
      const { data, error } = await admin.from("appointments")
        .select("title, appointment_date, appointment_time, appointment_end_time, appointment_type, status, formatted_address, assigned_to")
        .eq("company_id", az.id).gte("appointment_date", giorno(args.dal, oggi)).lte("appointment_date", giorno(args.al, fra7))
        .order("appointment_date").order("appointment_time").limit(200);
      if (error) throw new ToolError(error.message);
      return { azienda: az.name, appuntamenti: data ?? [] };
    },
  },
];

// ── Quello che mancava (25/11/2026 sera) ─────────────────────────────────────
// Modificare preventivi, trasformarli in commessa, disegnare la pianta, fatture,
// fasi, contatti, email e WhatsApp. Quasi tutte queste strade nell'app partono dal
// browser con l'utente: qui passano da clienteUtente / funzioneComeUtente, così
// valgono le sue regole. Funzionano con i collegamenti OAuth (Claude.ai, ChatGPT).

const r2 = (n: number) => Math.round(n * 100) / 100;
const giornoValido = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

async function commessaDa(admin: SupabaseClient, companyId: string, raw: unknown) {
  const testo = str(raw);
  if (!testo) throw new ToolError('Parametro "commessa" obbligatorio (codice, es. GE-0012, o UUID)');
  // `orders` non ha `title`: chiederla faceva fallire la query, l'errore restava muto e
  // ogni commessa risultava «non trovata», anche per UUID (09/12/2026).
  const q = admin.from("orders").select("id, order_code, description").eq("company_id", companyId);
  const { data, error } = UUID_RE.test(testo) ? await q.eq("id", testo).limit(1) : await q.ilike("order_code", testo).limit(2);
  if (error) throw new ToolError(`Ricerca della commessa non riuscita: ${error.message}`);
  if (!data || data.length === 0) throw new ToolError(`Commessa «${testo}» non trovata`);
  if (data.length > 1) throw new ToolError(`Più commesse corrispondono a «${testo}»: usa il codice esatto.`);
  return data[0] as { id: string; order_code: string | null; description: string | null };
}

const VOCE_MODIFICA = {
  type: "object",
  properties: {
    id: { type: "string", description: "UUID della voce (da pdf/riepilogo) oppure usa nome" },
    nome: { type: "string" }, quantita: { type: "number" }, prezzo_unitario: { type: "number" },
    sconto: { type: "number" }, iva: { type: "number" }, descrizione: { type: "string" },
  },
  additionalProperties: false,
};

export const COMPLETI_TOOLS: ToolDef[] = [
  {
    name: "voci_preventivo",
    description: "Le voci di un preventivo (id, nome, quantità, prezzo, IVA, sconto): servono per modificarle.",
    scope: "quotes:read",
    inputSchema: { type: "object", properties: { company: { type: "string" }, preventivo: { type: "string" } }, required: ["preventivo"], additionalProperties: false },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const p = await preventivoDa(admin, az.id, args.preventivo);
      const { data, error } = await admin.from("quote_items")
        .select("id, name, description, quantity, unit_of_measure, unit_price, discount_percent, vat_rate, item_type, is_optional")
        .eq("quote_id", p.id).eq("company_id", az.id).order("sort_order");
      if (error) throw new ToolError(error.message);
      return { preventivo: p.quote_number, stato: p.status, totale: p.total, voci: data ?? [] };
    },
  },
  {
    name: "modifica_voci_preventivo",
    description: "Modifica le voci di un preventivo esistente: aggiunge, toglie, cambia quantità/prezzo/sconto/IVA. Le voci non toccate restano come sono (anche il legame col listino). Mostra le modifiche e chiedi conferma.",
    scope: "quotes:write",
    conferma: true,
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" }, preventivo: { type: "string" },
        aggiungi: { type: "array", items: VOCE },
        togli: { type: "array", items: { type: "string" }, description: "UUID o nome esatto delle voci da togliere" },
        cambia: { type: "array", items: VOCE_MODIFICA },
      },
      required: ["preventivo"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const p = await preventivoDa(admin, az.id, args.preventivo);
      const { data: righe, error } = await admin.from("quote_items").select("*").eq("quote_id", p.id).eq("company_id", az.id).order("sort_order");
      if (error) throw new ToolError(error.message);
      // L'IVA delle voci nuove è quella del preventivo, non un 22 fisso; e un
      // preventivo già firmato o diventato commessa è un contratto: non si ritocca da qui.
      const { data: testata } = await admin.from("quotes").select("status").eq("id", p.id).eq("company_id", az.id).maybeSingle();
      const statoPreventivo = String((testata as { status?: string } | null)?.status ?? "");
      if (["accettata", "convertita", "firmata"].includes(statoPreventivo)) {
        throw new ToolError(`Il preventivo è «${statoPreventivo}»: è già un contratto e le voci non si cambiano da qui. Per un lavoro in più aggiungi un lavoro extra dalla commessa, oppure duplica il preventivo dall'app.`);
      }
      // Il preventivo non ha un'aliquota di testata: vale quella più usata dalle sue voci.
      const conteggio = new Map<number, number>();
      for (const r of righe ?? []) { const a = num(r.vat_rate); if (a != null) conteggio.set(a, (conteggio.get(a) ?? 0) + 1); }
      const ivaPreventivo = [...conteggio.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? 22;
      const corrisponde = (r: Record<string, unknown>, chiave: string) => r.id === chiave || String(r.name ?? "").toLowerCase() === chiave.toLowerCase();
      const togli = ((args.togli ?? []) as string[]).map((t) => String(t));
      const cambia = (args.cambia ?? []) as Record<string, unknown>[];
      for (const c of cambia) {
        const chiave = str(c.id) ?? str(c.nome);
        if (!chiave || !(righe ?? []).some((r) => corrisponde(r, chiave))) throw new ToolError(`Voce da cambiare non trovata: ${chiave ?? "(senza id né nome)"}`);
      }
      for (const t of togli) if (!(righe ?? []).some((r) => corrisponde(r, t))) throw new ToolError(`Voce da togliere non trovata: ${t}`);
      // Togliere una voce toglie anche quelle che contiene (le figlie resterebbero senza madre).
      const tolte = new Set((righe ?? []).filter((r) => togli.some((t) => corrisponde(r, t))).map((r) => r.id as string));
      for (let cresciuto = true; cresciuto;) {
        cresciuto = false;
        for (const r of righe ?? []) if (!tolte.has(r.id) && r.parent_item_id && tolte.has(r.parent_item_id)) { tolte.add(r.id); cresciuto = true; }
      }
      const restanti = (righe ?? []).filter((r) => !tolte.has(r.id));
      // Le voci esistenti tornano com'erano (legami col listino, misure, gerarchia), con i soli campi cambiati.
      const items = restanti.map((r) => {
        const modifica = cambia.find((c) => corrisponde(r, str(c.id) ?? str(c.nome) ?? ""));
        return {
          client_temp_id: r.id, parent_temp_id: r.parent_item_id ?? null,
          item_type: r.item_type, name: str(modifica?.nome) ?? r.name, description: str(modifica?.descrizione) ?? r.description,
          quantity: num(modifica?.quantita) ?? r.quantity, unit_price: num(modifica?.prezzo_unitario) ?? r.unit_price,
          discount_percent: num(modifica?.sconto) ?? r.discount_percent ?? 0, vat_rate: num(modifica?.iva) ?? r.vat_rate ?? 22,
          unit_of_measure: r.unit_of_measure, article_template_id: r.article_template_id, item_category: r.item_category,
          tariffa_id: r.tariffa_id, prezzo_acquisto: r.prezzo_acquisto ?? 0, mostra_nel_pdf: r.mostra_nel_pdf ?? true,
          is_optional: r.is_optional ?? false, misura_x: r.misura_x, misura_y: r.misura_y, family_id: r.family_id,
          axis_selections: r.axis_selections, supplier_catalog_id: r.supplier_catalog_id,
          supplier_product_line_id: r.supplier_product_line_id, computo_voce_id: r.computo_voce_id, analisi_riga_id: r.analisi_riga_id,
        };
      });
      for (const v of (args.aggiungi ?? []) as Record<string, unknown>[]) {
        items.push({
          client_temp_id: crypto.randomUUID(), parent_temp_id: null, item_type: str(v.tipo) ?? "other", name: str(v.nome),
          description: str(v.descrizione), quantity: num(v.quantita), unit_price: num(v.prezzo_unitario), discount_percent: 0,
          vat_rate: num(v.iva) ?? ivaPreventivo, unit_of_measure: str(v.unita) ?? "pz", article_template_id: null, item_category: null,
          tariffa_id: null, prezzo_acquisto: 0, mostra_nel_pdf: true, is_optional: false, misura_x: null, misura_y: null,
          family_id: str(v.famiglia_id), axis_selections: null, supplier_catalog_id: null, supplier_product_line_id: null, computo_voce_id: null,
          analisi_riga_id: null,
        });
      }
      if (items.length === 0) throw new ToolError("Il preventivo resterebbe senza voci.");
      const { data, error: errSalva } = await clienteUtente(ctx).rpc("save_quote_items_atomic", { p_quote_id: p.id, p_company_id: az.id, p_items: items });
      if (errSalva) throw new ToolError(errSalva.message);
      const { data: dopo } = await admin.from("quotes").select("subtotal, vat_amount, total").eq("id", p.id).maybeSingle();
      return { preventivo: p.quote_number, voci: items.length, tolte: tolte.size, totali: dopo, esito: data };
    },
  },
  {
    name: "trasforma_preventivo_in_commessa",
    description: "Dopo conferma trasforma il preventivo classico accettato. Se risulta convertito, recupera il collegamento esistente. Indica la versione vista quando disponibile.",
    scope: "orders:write",
    conferma: true,
    inputSchema: { type: "object", properties: {
      company: { type: "string" }, preventivo: { type: "string", minLength: 1 },
      versione: { type: "integer", minimum: 0 },
    }, required: ["preventivo"], additionalProperties: false },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const db = clienteUtente(ctx);
      const numero = str(args.preventivo);
      if (!numero) throw new ToolError("Usa il numero esatto o l’UUID del preventivo.");
      const query = db.from("quotes").select("id,quote_number,version,status,source,subtotal,discount_amount,vat_amount,total")
        .eq("company_id", az.id).is("deleted_at", null);
      const { data, error } = await (UUID_RE.test(numero) ? query.eq("id",numero) : query.ilike("quote_number",numero.replace(/[\\%_]/g,"\\$&"))).limit(2);
      if (error || data?.length !== 1) throw new ToolError("Preventivo non univoco o non accessibile. Verifica l’UUID.");
      const p = data[0];
      if (p.source?.startsWith("modulo:")) throw new ToolError("Usa la conversione del modulo di origine.");
      if (!["accettata","convertita"].includes(p.status)) throw new ToolError("Serve un preventivo accettato.");
      if (!Number.isInteger(p.version) || (args.versione != null && args.versione !== p.version)) {
        throw new ToolError("Versione cambiata o assente. Ricontrolla il preventivo prima di procedere.");
      }
      const atteso = contrattoPreventivo(p);
      if (p.total == null || !Number.isFinite(atteso.imponibile) || !Number.isFinite(atteso.aliquotaMedia)) {
        throw new ToolError("Importi del contratto non verificabili.");
      }
      let esito: Record<string, unknown> | undefined;
      if (p.status === "accettata") {
        try {
          esito = await funzioneComeUtente(ctx, "converti-preventivo-cantiere", { quote_id: p.id, expected_version: p.version });
        } catch {
          // L'operazione può essere stata confermata prima della perdita della risposta.
        }
      }
      const ordine = await db.from("orders_visibili").select("id,order_code,total_amount,vat_rate")
        .eq("company_id",az.id).eq("quote_id",p.id).is("deleted_at",null).maybeSingle();
      const conferma = await db.from("quotes").select("status")
        .eq("company_id",az.id).eq("id",p.id).is("deleted_at",null).maybeSingle();
      const o = ordine.data;
      if (ordine.error || conferma.error || conferma.data?.status !== "convertita" || !o?.id ||
          (esito?.order_id != null && esito.order_id !== o.id) || o.total_amount == null || o.vat_rate == null ||
          Number(o.total_amount) !== atteso.imponibile || Number(o.vat_rate) !== atteso.aliquotaMedia) {
        throw new ToolError("Conversione non verificata. Controlla stato, importi e commessa collegata in EIC prima di riprovare.");
      }
      const recuperata = esito?.success !== true || esito?.order_id !== o.id;
      return {
        preventivo:p.quote_number, success:true, verificata:true, recuperata, order_id:o.id, codice:o.order_code,
        apri:`${URL_APP}/azienda/ordini/${o.id}`,
        avviso:recuperata ? "Commessa esistente recuperata. Controlla righe, rate e avvisi nel gestionale." : str(esito?.avviso),
      };
    },
  },
  {
    name: "disegna_planimetria",
    description: "Crea una planimetria nel modulo Planimetrie: dalle stanze con i mq (gratis), da una descrizione a parole (1 credito render) oppure da un FILE caricato dalla chat con link_caricamento o carica_file_dalla_chat (PDF o immagine fino a 15 MB, 1 credito render: la pianta viene ridisegnata e il file resta allegato come sorgente). Può collegarla a un preventivo o a una commessa. Prima di usare un credito dillo all'utente.",
    scope: "quotes:write",
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" }, titolo: { type: "string" },
        stanze: { type: "array", items: { type: "object", properties: { nome: { type: "string" }, mq: { type: "number" }, altezza: { type: "number" } }, required: ["nome", "mq"] } },
        descrizione: { type: "string", description: "In alternativa alle stanze: «trilocale 75 mq, bagno 2x2,5…»" },
        file: { type: "string", description: "In alternativa: il percorso restituito da link_caricamento o carica_file_dalla_chat (tipo planimetria)" },
        nota_file: { type: "string", description: "Indicazioni per leggere il file: scala, piano, cosa ignorare" },
        preventivo: { type: "string" }, commessa: { type: "string" },
      },
      required: ["titolo"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const stanze = Array.isArray(args.stanze) ? args.stanze as Record<string, unknown>[] : [];
      let documento: unknown;
      let origine: string;
      const file = str(args.file);
      let sorgente: { percorso: string; nome: string; formato: string; mime: string } | null = null;
      if (file) {
        // Il file caricato dalla chat restava sullo storage senza comparire da nessuna parte:
        // qui diventa una pianta del modulo Planimetrie, con il file allegato come sorgente.
        if (!file.startsWith(`${az.id}/`) || file.includes("..")) throw new ToolError("File non valido: usa il percorso restituito da link_caricamento.");
        const nome = file.split("/").pop() ?? "planimetria";
        const est = (nome.split(".").pop() ?? "").toLowerCase();
        const mime = ({ pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" } as Record<string, string>)[est];
        if (!mime) {
          throw new ToolError(est === "dwg" || est === "dxf"
            ? "I file DWG e DXF si importano dall'app: Planimetrie → Nuova → Importa DWG/DXF (il file è già caricato). Da qui si leggono PDF e immagini: se puoi, esporta la tavola in PDF."
            : "Da qui si leggono PDF e immagini (JPG, PNG, WEBP).");
        }
        const esito = await funzioneComeUtente(ctx, "planimetria-genera", {
          company_id: az.id, ingresso: "documento", file_path: file, mime, ...(str(args.nota_file) ? { nota: str(args.nota_file) } : {}),
        });
        if (esito.success === false || !esito.planimetria) throw new ToolError(String(esito.messaggio ?? "Pianta non letta dal file: prova con un PDF più nitido o descrivi le stanze."));
        documento = esito.planimetria;
        origine = mime === "application/pdf" ? "ai_pdf" : "ai_foto";
        sorgente = { percorso: file, nome, formato: est === "jpeg" ? "jpg" : est, mime };
      } else if (stanze.length) {
        try {
          documento = planimetriaDaSopralluogo(stanze.map((s) => ({ nome: str(s.nome) ?? "Locale", superficie_mq: num(s.mq), altezza_m: num(s.altezza) })), "assistente AI").planimetria;
        } catch (e) { throw new ToolError(e instanceof Error ? e.message : "Stanze non valide"); }
        origine = "sopralluogo";
      } else if (str(args.descrizione)) {
        const esito = await funzioneComeUtente(ctx, "planimetria-genera", { company_id: az.id, ingresso: "descrizione", testo: str(args.descrizione) });
        if (esito.success === false || !esito.planimetria) throw new ToolError(String(esito.messaggio ?? "Pianta non generata"));
        documento = esito.planimetria;
        origine = "ai_testo";
      } else {
        throw new ToolError("Servono le stanze con i mq, una descrizione oppure un file caricato.");
      }
      const preventivo = str(args.preventivo) ? await preventivoDa(admin, az.id, args.preventivo) : null;
      const commessa = str(args.commessa) ? await commessaDa(admin, az.id, args.commessa) : null;
      const { data, error } = await clienteUtente(ctx).rpc("planimetria_crea", {
        p_company_id: az.id, p_titolo: str(args.titolo), p_documento: documento,
        p_quantita: calcolaQuantita(documento as Parameters<typeof calcolaQuantita>[0]), p_origine: origine,
        p_nota: "Creata dall'assistente AI", p_quote_id: preventivo?.id ?? null, p_order_id: commessa?.id ?? null,
      });
      if (error) throw new ToolError(error.message);
      // Il file di partenza va sotto la cartella della pianta (lo chiede il vincolo
      // di planimetrie_file) e si registra come sorgente: così si ritrova nell'app.
      let allegato: string | null = null;
      if (sorgente && typeof data === "string") {
        const destinazione = `${az.id}/${data}/sorgente-${sorgente.nome}`.slice(0, 400);
        const { error: errCopia } = await admin.storage.from("planimetrie").copy(sorgente.percorso, destinazione);
        if (!errCopia) {
          const { error: errRiga } = await admin.from("planimetrie_file").insert({
            company_id: az.id, planimetria_id: data, ruolo: "sorgente", formato: sorgente.formato,
            file_name: sorgente.nome.slice(0, 200), mime_type: sorgente.mime, storage_path: destinazione, created_by: ctx.created_by,
          } as never);
          if (!errRiga) { allegato = "File originale allegato alla pianta."; await admin.storage.from("planimetrie").remove([sorgente.percorso]); }
        }
        allegato ??= "Pianta creata; il file originale non è stato allegato (resta caricato).";
      }
      return { planimetria_id: data, apri: `${URL_APP}/azienda/planimetrie/${data}`, origine, ...(allegato ? { file: allegato } : {}) };
    },
  },
  {
    name: "crea_bozza_fattura",
    description: "Crea una fattura in BOZZA (non emessa, non inviata): cliente dall'anagrafica, righe, IVA, scadenza; facoltativo il legame a una commessa. Mostra righe e totali e chiedi conferma.",
    scope: "orders:write",
    conferma: true,
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" },
        cliente: { type: "string", description: "Ragione sociale, P.IVA o UUID dell'anagrafica" },
        tipo: { type: "string", enum: ["fattura", "fattura_pa"] },
        commessa: { type: "string" },
        righe: {
          type: "array", minItems: 1, maxItems: 100,
          items: {
            type: "object",
            properties: {
              descrizione: { type: "string" }, quantita: { type: "number" }, unita: { type: "string" },
              prezzo_unitario: { type: "number" }, iva: { type: "number", enum: [22, 10, 5, 4, 0] },
              natura: { type: "string", description: "Obbligatoria con IVA 0 (es. N6.3 inversione contabile edilizia)" },
            },
            required: ["descrizione", "quantita", "prezzo_unitario", "iva"],
            additionalProperties: false,
          },
        },
        scadenza: { type: "string", description: "YYYY-MM-DD" },
        note: { type: "string" },
      },
      required: ["cliente", "righe"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const testo = str(args.cliente)!;
      const q = admin.from("anagrafiche_native").select("id, ragione_sociale, nome, cognome, partita_iva, codice_fiscale, codice_sdi, pec, indirizzo_via, indirizzo_cap, indirizzo_comune, indirizzo_provincia, indirizzo_nazione, codice_ipa")
        .eq("company_id", az.id);
      const { data: trovati } = UUID_RE.test(testo) ? await q.eq("id", testo).limit(1)
        : /^\d{11}$/.test(testo) ? await q.eq("partita_iva", testo).limit(2) : await q.ilike("ragione_sociale", `%${testo}%`).limit(3);
      if (!trovati?.length) throw new ToolError(`Cliente «${testo}» non trovato in anagrafica: crealo dall'app o usa la P.IVA.`);
      if (trovati.length > 1) throw new ToolError(`Più clienti: ${trovati.map((t) => t.ragione_sociale).join(", ")}. Usa la P.IVA.`);
      const c = trovati[0];
      const tipo = str(args.tipo) === "fattura_pa" ? "fattura_pa" : "fattura";
      const righe = (args.righe as Record<string, unknown>[]).map((r, i) => {
        const aliquota = num(r.iva) ?? 22;
        if (aliquota === 0 && !str(r.natura)) throw new ToolError(`Riga ${i + 1}: con IVA 0 serve la natura (es. N6.3).`);
        const imponibile = r2((num(r.quantita) ?? 0) * (num(r.prezzo_unitario) ?? 0));
        const imposta = r2(imponibile * aliquota / 100);
        return {
          id: crypto.randomUUID(), numero_linea: i + 1, descrizione: str(r.descrizione), quantita: num(r.quantita),
          unita_misura: str(r.unita) ?? "pz", prezzo_unitario: num(r.prezzo_unitario), imponibile,
          aliquota_iva: aliquota.toFixed(2), ...(str(r.natura) ? { natura_iva: str(r.natura) } : {}), imposta, totale_riga: r2(imponibile + imposta),
        };
      });
      const gruppi = new Map<string, { aliquota: string; natura?: string; imponibile: number; imposta: number }>();
      for (const r of righe) {
        const chiave = `${r.aliquota_iva}|${(r as { natura_iva?: string }).natura_iva ?? ""}`;
        const g = gruppi.get(chiave) ?? { aliquota: r.aliquota_iva, ...((r as { natura_iva?: string }).natura_iva ? { natura: (r as { natura_iva?: string }).natura_iva } : {}), imponibile: 0, imposta: 0 };
        g.imponibile = r2(g.imponibile + r.imponibile); g.imposta = r2(g.imposta + r.imposta); gruppi.set(chiave, g);
      }
      const riepilogo = [...gruppi.values()].map((g) => ({ ...g, esigibilita: "I" }));
      const imponibileTot = r2(righe.reduce((s, r) => s + r.imponibile, 0));
      const ivaTot = r2(righe.reduce((s, r) => s + r.imposta, 0));
      const totale = r2(imponibileTot + ivaTot);
      const scadenza = giornoValido(args.scadenza);
      const commessa = str(args.commessa) ? await commessaDa(admin, az.id, args.commessa) : null;
      const dati = {
        tipo, anagrafica_id: c.id, ordine_id: commessa?.id ?? null, note_documento: str(args.note),
        cliente_snapshot: {
          ragione_sociale: c.ragione_sociale ?? [c.nome, c.cognome].filter(Boolean).join(" "), nome: c.nome, cognome: c.cognome,
          partita_iva: c.partita_iva, codice_fiscale: c.codice_fiscale, codice_sdi: tipo === "fattura_pa" ? c.codice_ipa ?? c.codice_sdi : c.codice_sdi,
          pec: c.pec, indirizzo_via: c.indirizzo_via, indirizzo_cap: c.indirizzo_cap, indirizzo_comune: c.indirizzo_comune,
          indirizzo_provincia: c.indirizzo_provincia, indirizzo_nazione: c.indirizzo_nazione ?? "IT",
          tipo_cliente: tipo === "fattura_pa" ? "PA" : c.partita_iva ? "B2B" : "B2C",
        },
        righe, riepilogo_iva: riepilogo, subtotale: imponibileTot, imponibile_totale: imponibileTot, iva_totale: ivaTot,
        arrotondamento: 0, totale_documento: totale, totale_da_pagare: totale, metodo_pagamento_codice: "MP05",
        ...(scadenza ? { data_scadenza: scadenza, scadenze_pagamento: [{ numero_rata: 1, data_scadenza: scadenza, importo: totale, metodo_pagamento: "MP05", pagato: false }] } : {}),
      };
      const utente = clienteUtente(ctx);
      const { data, error } = await utente.rpc("documento_crea", { p_company_id: az.id, p_dati: dati });
      if (error) throw new ToolError(error.message);
      const doc = (data ?? {}) as Record<string, unknown>;
      let avvisoCommessa: string | null = null;
      if (commessa && typeof doc.id === "string") {
        const { error: errLegame } = await utente.from("fattura_ordine").insert({ company_id: az.id, fattura_id: doc.id, ordine_id: commessa.id, importo_associato: totale });
        if (errLegame) avvisoCommessa = `Bozza creata, ma non collegata alla commessa ${commessa.order_code ?? ""}: collegala dall'app (${errLegame.message}).`;
      }
      return { bozza: doc.numero, ...(avvisoCommessa ? { attenzione: avvisoCommessa } : {}), id: doc.id, cliente: dati.cliente_snapshot.ragione_sociale, imponibile: imponibileTot, iva: ivaTot, totale,
        apri: typeof doc.id === "string" ? `${URL_APP}/azienda/documenti/${doc.id}` : null,
        nota: "È una bozza: controllala nell'app; per emetterla e mandarla allo SdI usa emetti_fattura." };
    },
  },
  {
    name: "emetti_fattura",
    description: "Emette una fattura in bozza (numero vero, data di oggi) e, se richiesto, la manda allo SdI. Irreversibile: mostra numero, cliente e totale e chiedi conferma esplicita.",
    scope: "actions:sensitive",
    inputSchema: {
      type: "object",
      properties: { company: { type: "string" }, fattura_id: { type: "string" }, invia_sdi: { type: "boolean" } },
      required: ["fattura_id"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const id = str(args.fattura_id) ?? "";
      if (!UUID_RE.test(id)) throw new ToolError("fattura_id: serve l'UUID della bozza");
      const { data: doc } = await admin.from("documenti_fiscali").select("id, stato, righe, cliente_snapshot, totale_documento")
        .eq("id", id).eq("company_id", az.id).is("deleted_at", null).maybeSingle();
      if (!doc) throw new ToolError("Fattura non trovata in questa azienda");
      if (!Array.isArray(doc.righe) || doc.righe.length === 0) throw new ToolError("La fattura non ha righe.");
      if (!(doc.cliente_snapshot as Record<string, unknown> | null)?.ragione_sociale) throw new ToolError("Manca la ragione sociale del cliente.");
      const utente = clienteUtente(ctx);
      if (doc.stato === "bozza") {
        const { error } = await utente.rpc("documento_emetti_oggi", { p_documento_id: id });
        if (error) throw new ToolError(error.message);
      }
      const { data: emessa } = await admin.from("documenti_fiscali").select("numero, stato").eq("id", id).maybeSingle();
      let sdi: unknown = null;
      if (args.invia_sdi === true) sdi = await funzioneComeUtente(ctx, "invia-sdi", { documento_id: id });
      return { numero: emessa?.numero, stato: emessa?.stato, totale: doc.totale_documento, sdi };
    },
  },
  {
    name: "aggiorna_fase_commessa",
    description: "Aggiorna una fase di una commessa: stato (da_iniziare, in_corso, completata), percentuale, date di inizio e fine, note.",
    scope: "orders:write",
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" }, commessa: { type: "string" }, fase: { type: "string", description: "Nome della fase" },
        stato: { type: "string", enum: ["da_iniziare", "in_corso", "completata"] },
        percentuale: { type: "number", minimum: 0, maximum: 100 },
        data_inizio: { type: "string" }, data_fine: { type: "string" }, note: { type: "string" },
      },
      required: ["commessa", "fase"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const o = await commessaDa(admin, az.id, args.commessa);
      const nomeFase = str(args.fase)!.toLowerCase();
      const { data: fasi } = await admin.from("order_work_phases").select("id, name").eq("order_id", o.id);
      const trovate = (fasi ?? []).filter((f) => String(f.name).toLowerCase() === nomeFase);
      const simili = trovate.length ? trovate : (fasi ?? []).filter((f) => String(f.name).toLowerCase().includes(nomeFase));
      if (simili.length !== 1) throw new ToolError(simili.length ? `Più fasi: ${simili.map((f) => f.name).join(", ")}` : `Fase non trovata. Fasi: ${(fasi ?? []).map((f) => f.name).join(", ")}`);
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      const stato = str(args.stato);
      if (stato) {
        patch.status = stato;
        patch.completata_il = stato === "completata" ? new Date().toISOString() : null;
        patch.completata_da = stato === "completata" ? ctx.created_by : null;
      }
      if (num(args.percentuale) != null) patch.percentuale = num(args.percentuale);
      if (giornoValido(args.data_inizio)) patch.start_date = giornoValido(args.data_inizio);
      if (giornoValido(args.data_fine)) patch.end_date = giornoValido(args.data_fine);
      if (str(args.note)) patch.notes = str(args.note);
      const { data, error } = await clienteUtente(ctx).from("order_work_phases").update(patch).eq("id", simili[0].id).select("id");
      if (error) throw new ToolError(error.message);
      if (!data?.length) throw new ToolError("Non puoi modificare questa fase.");
      return { commessa: o.order_code, fase: simili[0].name, aggiornata: Object.keys(patch).filter((k) => k !== "updated_at") };
    },
  },
  {
    name: "modifica_contatto",
    description: "Modifica un contatto del CRM: nome, cognome, email, telefono, azienda, città, note.",
    scope: "contacts:write",
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" }, contatto_id: { type: "string" },
        nome: { type: "string" }, cognome: { type: "string" }, email: { type: "string" }, telefono: { type: "string" },
        azienda: { type: "string" }, citta: { type: "string" }, note: { type: "string" },
      },
      required: ["contatto_id"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const id = str(args.contatto_id) ?? "";
      if (!UUID_RE.test(id)) throw new ToolError("contatto_id: serve l'UUID (da cerca_contatti)");
      const mappa: Record<string, string> = { nome: "first_name", cognome: "last_name", email: "email", telefono: "phone", azienda: "company_name", citta: "city", note: "notes" };
      const patch: Record<string, unknown> = {};
      for (const [chiave, colonna] of Object.entries(mappa)) if (str(args[chiave]) !== null) patch[colonna] = str(args[chiave])!.slice(0, 1000);
      if (!Object.keys(patch).length) throw new ToolError("Niente da modificare.");
      patch.updated_at = new Date().toISOString();
      const { data, error } = await clienteUtente(ctx).from("marketing_contacts").update(patch).eq("id", id).eq("company_id", az.id).select("id");
      if (error) throw new ToolError(error.message);
      if (!data?.length) throw new ToolError("Contatto non trovato o non puoi modificarlo.");
      return { contatto_id: id, modificati: Object.keys(patch).filter((k) => k !== "updated_at") };
    },
  },
  {
    name: "email_conversazioni",
    description: "Le conversazioni email della TUA casella collegata (non quelle dei colleghi): mittente, oggetto, data, letta.",
    scope: "email:read",
    inputSchema: {
      type: "object",
      properties: { cerca: { type: "string" }, non_lette: { type: "boolean" }, limite: { type: "integer", minimum: 1, maximum: 100 } },
      additionalProperties: false,
    },
    handler: async (_admin, ctx, args) => {
      const { data, error } = await clienteUtente(ctx).rpc("mcp_email_conversazioni", {
        p_company_id: ctx.company_id ?? PLATFORM_COMPANY_ID, p_cerca: str(args.cerca),
        p_non_lette: args.non_lette === true, p_limite: intLimit(args.limite, 20, 100),
      });
      if (error) throw new ToolError(error.message);
      return { conversazioni: data ?? [] };
    },
  },
  {
    name: "leggi_email",
    description: "Legge una conversazione email della tua casella (thread_id da email_conversazioni).",
    scope: "email:read",
    inputSchema: { type: "object", properties: { thread_id: { type: "string" } }, required: ["thread_id"], additionalProperties: false },
    handler: async (_admin, ctx, args) => {
      const { data, error } = await clienteUtente(ctx).from("email_inbox")
        .select("id, from_name, from_email, to_email, subject, received_at, raw_text")
        .eq("company_id", ctx.company_id ?? PLATFORM_COMPANY_ID).eq("thread_id", str(args.thread_id)).eq("user_id", ctx.created_by).order("received_at").limit(30);
      if (error) throw new ToolError(error.message);
      return { messaggi: (data ?? []).map((m) => ({ ...m, raw_text: String(m.raw_text ?? "").slice(0, 6000) })) };
    },
  },
  {
    name: "rispondi_email",
    description: "Risponde a una conversazione email della tua casella, dal tuo indirizzo. Invio REALE: mostra testo e destinatario e chiedi conferma.",
    scope: "email:send",
    inputSchema: {
      type: "object",
      properties: { thread_id: { type: "string" }, testo: { type: "string" } },
      required: ["thread_id", "testo"],
      additionalProperties: false,
    },
    handler: async (_admin, ctx, args) => {
      const utente = clienteUtente(ctx);
      const { data: ultimi, error } = await utente.from("email_inbox")
        .select("id, company_id, from_email, subject, oauth_connection_id, thread_id")
        .eq("company_id", ctx.company_id ?? PLATFORM_COMPANY_ID).eq("thread_id", str(args.thread_id)).eq("user_id", ctx.created_by).order("received_at", { ascending: false }).limit(1);
      if (error) throw new ToolError(error.message);
      const ultimo = ultimi?.[0];
      if (!ultimo) throw new ToolError("Conversazione non trovata nella tua casella");
      if (!ultimo.oauth_connection_id) throw new ToolError("La casella di questa conversazione non è collegata per l'invio.");
      const testo = str(args.testo)!;
      const oggetto = /^re:/i.test(String(ultimo.subject ?? "")) ? ultimo.subject : `Re: ${ultimo.subject ?? ""}`;
      const html = `<div style="font-family:sans-serif;white-space:pre-wrap">${testo.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</div>`;
      const { data: uscita, error: errUscita } = await utente.from("email_outbox").insert({
        user_id: ctx.created_by, company_id: ultimo.company_id, oauth_connection_id: ultimo.oauth_connection_id,
        thread_id: ultimo.thread_id, in_reply_to_id: ultimo.id, to_emails: [ultimo.from_email], cc_emails: [], bcc_emails: [],
        subject: oggetto, body_text: testo, body_html: html, attachments: [], status: "queued",
      }).select("id").single();
      if (errUscita) throw new ToolError(errUscita.message);
      const esito = await funzioneComeUtente(ctx, "email-send", { outbox_id: uscita.id });
      return { inviata_a: ultimo.from_email, oggetto, esito };
    },
  },
  {
    name: "conversazioni_whatsapp",
    description: "Le conversazioni WhatsApp dell'azienda (ultimo messaggio, contatto o cliente, bot in pausa).",
    scope: "contacts:read",
    inputSchema: { type: "object", properties: { company: { type: "string" } }, additionalProperties: false },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const { data, error } = await clienteUtente(ctx).rpc("conversazioni_lista", { p_company_id: az.id });
      if (error) throw new ToolError(error.message);
      return { azienda: az.name, conversazioni: Array.isArray(data) ? data.slice(0, 60) : data };
    },
  },
  {
    name: "leggi_whatsapp",
    description: "I messaggi (WhatsApp, email, chiamate) con un contatto del CRM o un cliente.",
    scope: "contacts:read",
    inputSchema: {
      type: "object",
      properties: { tipo: { type: "string", enum: ["contatto", "cliente"] }, id: { type: "string" } },
      required: ["tipo", "id"],
      additionalProperties: false,
    },
    handler: async (_admin, ctx, args) => {
      const { data, error } = await clienteUtente(ctx).rpc("conversazione_timeline", { p_entita_tipo: str(args.tipo), p_entita_id: str(args.id) });
      if (error) throw new ToolError(error.message);
      return { messaggi: data };
    },
  },
  {
    name: "invia_whatsapp",
    description: "Manda un WhatsApp dal numero dell'azienda. Testo libero solo entro 24 ore dall'ultimo messaggio del cliente; oltre serve un modello approvato (template). Invio REALE: mostra numero e testo e chiedi conferma.",
    scope: "actions:sensitive",
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string" },
        telefono: { type: "string", description: "Con prefisso internazionale, es. 393331234567" },
        testo: { type: "string" },
        modello: { type: "object", properties: { nome: { type: "string" }, lingua: { type: "string" }, variabili: { type: "array", items: { type: "string" } } }, required: ["nome"] },
        contatto_id: { type: "string" },
      },
      required: ["telefono"],
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const az = await resolveCompany(admin, ctx, args);
      const telefono = (str(args.telefono) ?? "").replace(/[^\d]/g, "");
      if (telefono.length < 8) throw new ToolError("Numero non valido");
      const modello = args.modello as Record<string, unknown> | undefined;
      if (!str(args.testo) && !modello) throw new ToolError("Serve il testo o un modello");
      // Il contatto, se indicato, deve essere dell'azienda: whatsapp-send chiamato come servizio non lo controlla.
      let contatto: string | null = null;
      if (str(args.contatto_id)) {
        const id = str(args.contatto_id)!;
        if (!UUID_RE.test(id)) throw new ToolError("contatto_id non valido");
        const { data: c } = await admin.from("marketing_contacts").select("id").eq("id", id).eq("company_id", az.id).maybeSingle();
        if (!c) throw new ToolError("Contatto non trovato in questa azienda");
        contatto = id;
      }
      const esito = await funzioneInterna("whatsapp-send", {
        // Stessa richiesta ripetuta (stesso request_id) = stesso invio: whatsapp-send non lo rimanda.
        company_id: az.id, to: telefono, idempotency_key: `mcp:${ctx.id}:${ctx.requestId ?? crypto.randomUUID()}`,
        ...(contatto ? { contact_id: contatto } : {}),
        ...(modello
          ? { template: { name: str(modello.nome), language: str(modello.lingua) ?? "it", variables: Array.isArray(modello.variabili) ? modello.variabili : [] } }
          : { text: { body: str(args.testo) } }),
      });
      return { inviato_a: telefono, esito };
    },
  },
];
