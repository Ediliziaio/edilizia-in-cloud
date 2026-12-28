import { pagineArchivio } from "./pagineArchivio";
import { stageCommercialUpload } from "@/lib/commercial/storage";
import { progressionePubblica, statoCostoProgressivoSchema } from "@/lib/preventivi/progressioneVoce";
import type { SupabaseClient } from "@supabase/supabase-js";
import { replaceEqualDeep } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ritiraOffertaSeCambia, stessaOfferta } from "@/lib/moduli/modificaDopoInvio";
import type { Database, Json } from "@/integrations/supabase/types";
import { leggiBozzaComputo, type BozzaComputo } from "./editorNativo";
import { totaleElencoComputo } from "./economiaComputo";
import { leggiAllegatoLocale, salvaAllegatiRipristinati } from "./allegatiLocali";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";

type Row = { id: string; company_id: string; created_by: string; revision: number; payload: Json; title: string | null; client_name: string | null; items_count: number; total: number | null; updated_at: string };
type CloudDatabase = Omit<Database, "public"> & { public: Omit<Database["public"], "Tables"> & { Tables: Database["public"]["Tables"] & {
  computo_preventivo_drafts: { Row: Row; Insert: { id: string; company_id: string; payload: Json; revision?: number; total?: number | null }; Update: { payload?: Json; revision?: number; total?: number | null }; Relationships: [] };
  computo_preventivo_costi: { Row: { company_id: string; draft_id: string; costi: Json; updated_at: string }; Insert: { company_id: string; draft_id: string; costi: Json; updated_at?: string }; Update: { costi?: Json; updated_at?: string }; Relationships: [] };
} } };
const db = supabase as unknown as SupabaseClient<CloudDatabase>;
const BUCKET = "quote-materials";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Dal 29/10/2026 il preventivo con computo si salva nel gestionale per ogni azienda (prima solo Demo Azienda 2). */
export const computoCloudAttivo = (companyId: string | undefined) => !!companyId && uuid.test(companyId);

/** Il percorso dalla pianta rispetta anche i collegamenti nati nel passo Progetto di una bozza. */
export async function ultimoComputoCollegato(companyId: string, piantaOrigine: { id: string; livelloId: string; propostaId: string | null }) {
  const { data, error } = await db.from("computo_preventivo_drafts").select("id")
    .eq("company_id", companyId).contains("payload", { piantaOrigine })
    .order("updated_at", { ascending: false }).order("id").limit(1).maybeSingle();
  if (error) throw new Error("I computi di questa planimetria non sono disponibili. Riprova.");
  return data?.id ?? null;
}
export class ConflittoComputoCloud extends Error {
  constructor() { super("Il computo è stato modificato da un altro dispositivo. Le tue modifiche sono al sicuro su questo computer: scarica la tua copia e riapri la versione salvata."); }
}
export type ComputoCloud = { id: string; revision: number; bozza: BozzaComputo; updatedAt: string };
export type AggiornamentoProgettoComputo = {
  documento: Planimetria;
  versioneAttesa: number;
  prima: BozzaComputo;
  dopo: BozzaComputo;
};
export type RiepilogoComputoCloud = { id: string; titolo: string; committente: string; numeroVoci: number; updatedAt: string; totale: number | null; numero?: string | null };

function verifica(companyId: string, id?: string) {
  // L'azienda la controllano le policy del database; qui si rifiutano solo identificativi che non sono UUID (niente «../» nei percorsi).
  if (!uuid.test(companyId) || (id != null && !uuid.test(id))) throw new Error("Azienda o computo non riconosciuti: ricarica la pagina.");
}
export function percorsoAllegatoComputo(companyId: string, draftId: string, fileId: string) {
  verifica(companyId, draftId);
  if (!uuid.test(fileId)) throw new Error("Identificativo allegato non valido.");
  return `${companyId}/computo-preventivi/${draftId.toLowerCase()}/${fileId.toLowerCase()}`;
}
export async function improntaComputo(bozza: BozzaComputo) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(leggiBozzaComputo(JSON.stringify(bozza)))));
  return [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2, "0")).join("");
}
/**
 * I costi stimati delle voci stanno in `computo_preventivo_costi` (29/10/2026), che legge solo chi ha il
 * permesso dei costi: nella bozza, che legge chiunque veda i preventivi, la voce ha il costo vuoto.
 * Qui si ricorda quali bozze avevano una riga di costi, per poterla svuotare quando si tolgono tutti.
 */
const costiPresenti = new Set<string>();
export async function leggiComputoCloud(companyId: string, id: string, { includiCosti = true } = {}): Promise<ComputoCloud | null> {
  verifica(companyId, id);
  const { data, error } = await db.from("computo_preventivo_drafts").select("id, revision, payload, updated_at").eq("company_id", companyId).eq("id", id).maybeSingle();
  if (error) throw new Error("Il gestionale non risponde. La copia su questo computer non è stata toccata.");
  if (!data) return null;
  let bozza: ReturnType<typeof leggiBozzaComputo>;
  try { bozza = leggiBozzaComputo(JSON.stringify(data.payload)); }
  catch (e) { console.error("Bozza computo non leggibile", id, e); throw new Error("Questo preventivo ha dati che non si riescono a leggere. Non è stato modificato: riprova o contatta l’assistenza.", { cause: e }); }
  if (!includiCosti) {costiPresenti.delete(id);return { id: data.id, revision: data.revision, updatedAt: data.updated_at, bozza };}
  // Chi non ha il permesso riceve zero righe: la bozza resta senza costi, come deve.
  const { data: riga, error: erroreCosti } = await db.from("computo_preventivo_costi").select("costi").eq("company_id", companyId).eq("draft_id", id).maybeSingle();
  // Una lettura fallita non è «senza costi»: il primo salvataggio scriverebbe la bozza così, e i costi si perderebbero (28/12/2026).
  if (erroreCosti) throw new Error("I costi di questo computo non si leggono. Non è stato modificato niente: riprova fra poco.");
  const costi = riga?.costi && typeof riga.costi === "object" && !Array.isArray(riga.costi) ? riga.costi as Record<string, unknown> : null;
  if (costi) costiPresenti.add(id);else costiPresenti.delete(id);
  return { id: data.id, revision: data.revision, updatedAt: data.updated_at,
    bozza: costi ? { ...bozza, voci: bozza.voci.map(v => {
      const saved=costi[v.id];if(typeof saved==="string")return {...v,costo:saved};
      if(saved&&typeof saved==="object"&&!Array.isArray(saved)){const record=saved as Record<string,unknown>,stato=statoCostoProgressivoSchema.safeParse(record.stato);
        return {...v,costo:typeof record.valore==="string"?record.valore:v.costo,...(stato.success&&v.progressione_dati?{progressione_dati:{...v.progressione_dati,costo:stato.data}}:{})};}
      return v;
    }) } : bozza };
}

/** Restituisce il primo riferimento già salvato, nell'ordine indicato dal chiamante. */
export async function primoComputoCloudEsistente(companyId: string, ids: string[]): Promise<string | null> {
  for (let i=0;i<ids.length;i+=40) {
    const candidati=ids.slice(i,i+40);
    verifica(companyId);
    if (candidati.some(id=>!uuid.test(id))) throw new Error("Riferimento al computo non valido.");
    const {data,error}=await db.from("computo_preventivo_drafts").select("id").eq("company_id",companyId).in("id",candidati);
    if (error) throw new Error("Le revisioni del computo non sono disponibili.");
    const presenti=new Set(data?.map(r=>r.id));
    const esistente=candidati.find(id=>presenti.has(id));
    if (esistente) return esistente;
  }
  return null;
}
type RigaElencoComputo = { id: string; title: string | null; client_name: string | null; items_count: number; total: number | null; updated_at: string; numero: string | null };
export async function elencaComputiCloud(companyId: string): Promise<RiepilogoComputoCloud[]> {
  verifica(companyId);
  const data = await pagineArchivio((da,a)=>db.from("computo_preventivo_drafts").select("id,title,client_name,items_count,total,updated_at,numero:payload->>numero" as string).eq("company_id", companyId).order("updated_at", { ascending: false }).order("id").range(da,a)) as unknown as RigaElencoComputo[] | null;
  const totali = new Map((data ?? []).map(r => [r.id, r.total == null ? null : Number(r.total)]));
  // Il totale si scrive a ogni salvataggio dal 30/10/2026: per i computi salvati prima, e mai
  // più toccati, lo si calcola qui leggendoli interi (pochi, e sempre meno).
  const senzaTotale = (data ?? []).filter(r => r.total == null && r.items_count > 0).map(r => r.id).slice(0, 50);
  if (senzaTotale.length) {
    const { data: vecchi } = await db.from("computo_preventivo_drafts").select("id, payload").eq("company_id", companyId).in("id", senzaTotale);
    for (const r of vecchi ?? []) {
      try { totali.set(r.id, totaleElencoComputo(leggiBozzaComputo(JSON.stringify(r.payload)))); } catch { /* una bozza illeggibile resta senza totale */ }
    }
  }
  return (data ?? []).map(r => ({ id: r.id, titolo: r.title ?? "", committente: r.client_name ?? "", numeroVoci: r.items_count, updatedAt: r.updated_at, totale: totali.get(r.id) ?? null, numero: (r.numero ?? "").trim() || null }));
}
/**
 * Allegati già caricati in questa sessione, per bozza. Gli allegati sono
 * immutabili (un id per file): da quando il computo si salva da solo, a ogni
 * pausa di scrittura, ricaricarli tutti ogni volta voleva dire rispedire fino
 * a 50 MB per una virgola cambiata nella descrizione.
 */
const allegatiCaricati = new Map<string, Set<string>>();

/** Numero, collegamenti interni e storia delle revisioni cambiano senza che cambi l'offerta. */
const offertaDelComputo = (payload: unknown) => {
  const { numero: _n, revisioni: _r, clienteId: _c, clienteAnagraficaId: _a, opportunitaId: _o, commessaOrigine: _co, ...resto } = leggiBozzaComputo(JSON.stringify(payload));
  return resto;
};
/** Se il cliente ha già in mano questo computo e l'offerta cambia, il vecchio link di firma si spegne. */
const ritiraComputoSeCambia = (companyId: string, id: string, payload: unknown) =>
  ritiraOffertaSeCambia(companyId, "computo", id, async () => {
    const { data, error } = await db.from("computo_preventivo_drafts").select("payload").eq("company_id", companyId).eq("id", id).maybeSingle();
    if (error) throw new Error("Non riesco a confrontare le modifiche con il preventivo inviato: riprova.");
    return !!data && !stessaOfferta(offertaDelComputo(data.payload), offertaDelComputo(payload));
  }, "Questo preventivo è già vinto e resta com'era: per cambiarlo crea una nuova versione");

export async function salvaComputoCloud(companyId: string, id: string, scope: string, bozza: BozzaComputo, revision: number): Promise<ComputoCloud> {
  verifica(companyId, id);
  if (!Number.isSafeInteger(revision) || revision < 0) throw new Error("Versione del computo non valida.");
  const valida = leggiBozzaComputo(JSON.stringify(bozza));
  if (new Blob([JSON.stringify(valida)]).size > 6 * 1024 * 1024) throw new Error("Il computo supera il limite di 6 MB di dati. Gli allegati sono salvati separatamente.");
  let totale = 0;
  const caricati = allegatiCaricati.get(id) ?? new Set<string>();
  // I file sono immutabili e vengono caricati prima della conferma della revisione.
  for (const meta of valida.allegati) {
    if (caricati.has(meta.id)) { totale += meta.dimensione; continue; }
    const blob = await leggiAllegatoLocale(scope, meta.id);
    if (!blob || blob.size !== meta.dimensione || blob.type !== meta.mime) throw new Error(`File locale mancante o non coerente: ${meta.nome}.`);
    if ((totale += blob.size) > 50 * 1024 * 1024) throw new Error("Gli allegati superano il limite complessivo di 50 MB.");
    const path = percorsoAllegatoComputo(companyId, id, meta.id);
    await stageCommercialUpload({companyId,bucket:BUCKET,path,sourceType:revision===0?"personal_upload":"computo_preventivo_drafts",sourceId:revision===0?undefined:id});
    const { error } = await db.storage.from(BUCKET).upload(path, blob, { contentType: meta.mime, upsert: false });
    if (error && String(error.statusCode) !== "409") throw new Error(`Non riesco a caricare l'allegato ${meta.nome}. La versione salvata non è stata sostituita.`);
    caricati.add(meta.id);
  }
  allegatiCaricati.set(id, caricati);
  // I costi vanno nella loro tabella riservata, non nella bozza che leggono tutti.
  const costi = Object.fromEntries(valida.voci.filter(v => (v.costo ?? "").trim() || v.progressione_dati?.costo).map(v => [v.id, v.progressione_dati?.costo ? {valore:v.costo.trim(),stato:v.progressione_dati.costo} : v.costo.trim()]));
  const payload = { ...valida, voci: valida.voci.map(v => ({...v,costo:"",...(v.progressione_dati!==undefined?{progressione_dati:progressionePubblica(v.progressione_dati)}:{})})) } as unknown as Json;
  const total = totaleElencoComputo(valida);
  if (revision > 0) await ritiraComputoSeCambia(companyId, id, payload);
  const {data,error,status}=await supabase.rpc("computo_preventivo_salva_progressivo" as never,{
    p_company_id:companyId,p_id:id,p_revision:revision,p_payload:payload,p_total:total,
    p_costi:Object.keys(costi).length||costiPresenti.has(id)?costi:null,
  } as never);
  if(error){
    // A lost response can follow a committed transaction: verify the same public
    // revision instead of writing again with an obsolete expected revision.
    if(status===0||status===408||status>=500){
      const salvata=await leggiComputoCloud(companyId,id).catch(():null=>null);
      if(salvata?.revision===revision+1&&await improntaComputo(salvata.bozza)===await improntaComputo(valida))return salvata;
    }
    if(error.code==="23505"||error.code==="40001"||error.code==="PT409")throw new ConflittoComputoCloud();
    throw new Error("Bozza e costi non salvati. I dati restano su questo computer: riprova.");
  }
  const result=data as unknown as {id?:string;revision?:number;updated_at?:string}|null;
  if(result?.id!==id||result.revision!==revision+1||typeof result.updated_at!=="string")throw new Error("Conferma di salvataggio non verificabile. Riapri la stessa bozza prima di riprovare.");
  if(Object.keys(costi).length)costiPresenti.add(id);
  return {id,revision:result.revision,bozza:valida,updatedAt:result.updated_at};
}

/** La bozza di partenza è già salvata, con i suoi allegati e costi. */
export async function confermaProgettoComputo(
  companyId: string, id: string, revision: number,
  { documento, versioneAttesa, dopo }: AggiornamentoProgettoComputo,
): Promise<ComputoCloud> {
  verifica(companyId, id);
  const bozza = leggiBozzaComputo(JSON.stringify(dopo));
  const origine = bozza.piantaOrigine;
  if (!origine || origine.versione !== versioneAttesa + 1) throw new Error("La versione del progetto è cambiata. Rivedi le misure.");
  const [{ documentoValido, caricaVersione }, { calcolaQuantita }] = await Promise.all([
    import("@/lib/planimetrie/archivio"), import("../../../shared/planimetrie/quantita.ts"),
  ]);
  const valida = documentoValido(documento);
  const payload = { ...bozza, voci: bozza.voci.map(v => ({...v,costo:"",...(v.progressione_dati!==undefined?{progressione_dati:progressionePubblica(v.progressione_dati)}:{})})) };
  if (new Blob([JSON.stringify(payload)]).size > 6 * 1024 * 1024) throw new Error("Il computo supera il limite di 6 MB di dati.");
  await ritiraComputoSeCambia(companyId, id, payload);
  const { data, error, status } = await supabase.rpc("planimetria_computo_conferma" as never, {
    p_company_id: companyId, p_planimetria_id: origine.id, p_versione_attesa: versioneAttesa,
    p_documento: valida, p_quantita: calcolaQuantita(valida), p_bozza_id: id,
    p_revisione_attesa: revision, p_payload: payload, p_totale: totaleElencoComputo(bozza),
  } as never);
  // Una risposta persa può seguire il commit. Verifica entrambe le copie senza ripetere la scrittura.
  if (error && (status === 0 || status === 408 || status >= 500 || error.code === "PT409" || error.code === "40001")) {
    const [salvata, disegno] = await Promise.all([
      leggiComputoCloud(companyId, id, { includiCosti: false }),
      caricaVersione(origine.id, origine.versione),
    ]).catch((): [null, null] => [null, null]);
    if (salvata?.revision === revision + 1 && disegno &&
        replaceEqualDeep(salvata.bozza, payload) === salvata.bozza &&
        replaceEqualDeep(disegno.documento, valida) === disegno.documento) {
      return { ...salvata, bozza };
    }
    if (status === 0 || status === 408 || status >= 500) {
      throw new Error("Conferma non verificata. Riapri la stessa bozza per controllare disegno e misure.");
    }
  }
  if (error?.code === "PT409" || error?.code === "40001") throw new Error("La pianta o il computo è cambiato in un’altra scheda. Riapri la bozza e rivedi la proposta.");
  const riga = (data as unknown as { versione: number; revisione: number; aggiornato_il: string }[] | null)?.[0];
  if (error || !riga) throw new Error("Salvataggio di progetto e computo non riuscito. Controlla la connessione e riprova.");
  return { id, revision: riga.revisione, updatedAt: riga.aggiornato_il, bozza };
}
export async function preparaAllegatiCloud(companyId: string, id: string, scope: string, bozza: BozzaComputo) {
  verifica(companyId, id);
  const nuovi: { id: string; blob: Blob }[] = [];
  let totale = 0;
  for (const meta of bozza.allegati) {
    if ((totale += meta.dimensione) > 50 * 1024 * 1024) throw new Error("Gli allegati del computo superano 50 MB.");
    const locale = await leggiAllegatoLocale(scope, meta.id);
    if (locale?.size === meta.dimensione && locale.type === meta.mime) continue;
    const { data, error } = await db.storage.from(BUCKET).download(percorsoAllegatoComputo(companyId, id, meta.id));
    if (error || !data || data.size !== meta.dimensione || data.type !== meta.mime) throw new Error(`Recupero allegato non riuscito: ${meta.nome}. Nessun dato locale è stato sostituito.`);
    nuovi.push({ id: meta.id, blob: data });
  }
  if (nuovi.length) await salvaAllegatiRipristinati(scope, nuovi);
}
