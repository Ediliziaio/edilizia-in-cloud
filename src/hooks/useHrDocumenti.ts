import {leggiRegistroPersonale} from "@/lib/personale/registroApi";
import {verificaLeggibilitaPersonale} from "@/lib/documenti/leggibilitaPersonale";
import {personaleLocaleApi} from "@/lib/personale/localeApi";
import {unisciDocumenti} from "@/lib/personale/documentiRegistro";
import type {RigaRegistro,DocumentoLocale} from "@/lib/personale/registroEdile";
import { useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import type { HrDocumento } from "@/types/hrDocumenti";
import type { HrDocumentoStato } from "@/types/hrDocumenti";
import { statiDocumenti } from "@/lib/personale/statiDocumenti";
import { toast } from "sonner";
import { readAllPages } from "@/lib/personale/readAllPages";
import { preparaFilePersonale } from "@/lib/documenti/filePersonale";

const BUCKET = "hr-documenti";
const richiesteDocumenti=new Map<string,{at:number;cmd:Record<string,unknown>}>();

/** Documenti/scadenze di un singolo dipendente. */
export function useHrDocumenti(profiloId: string | null | undefined,includiArchiviati=false) {
  const companyId=useEffectiveCompanyId();
  return useQuery({
    queryKey: ["hr-documenti", profiloId,companyId,includiArchiviati],
    enabled: !!profiloId&&!!companyId,
    queryFn: async ({ signal }) => {
      const data = await readAllPages((from, to) => supabase
        .from("hr_documenti")
        .select("*")
        .eq("company_id", companyId!)
        .eq("hr_profilo_id", profiloId!)
        .order("data_scadenza", { ascending: true, nullsFirst: false }).order("id").range(from, to).abortSignal(signal));
      const registro=await leggiRegistroDocumenti(companyId!,profiloId!);
      return unisciDocumenti((data ?? []) as HrDocumento[],registro,includiArchiviati);
    },
    staleTime: 60 * 1000,
  });
}

interface QuadroDocumenti { conteggi: Map<string, { scaduti: number; inScadenza: number }>; tipi: Map<string, Set<string>> }
const soloConteggi = (q: QuadroDocumenti) => q.conteggi, soloTipi = (q: QuadroDocumenti) => q.tipi;
/** Conteggi scadenze (scaduti / in scadenza) per profilo, per tutta l'azienda → badge lista. */
export const useHrScadenzeCounts = () => useQuadroDocumenti(soloConteggi);
/** Che documenti ha ogni persona, dalla stessa lettura dei conteggi: serve a dire chi non ne ha uno obbligatorio. */
export const useHrTipiDocumento = () => useQuadroDocumenti(soloTipi);
function useQuadroDocumenti<T>(select: (q: QuadroDocumenti) => T) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["hr-scadenze-counts", companyId],
    enabled: !!companyId,
    select,
    queryFn: async ({ signal }): Promise<QuadroDocumenti> => {
      const data = await readAllPages((from, to) => supabase
        .from("hr_documenti")
        .select("id, hr_profilo_id, categoria, titolo, data_scadenza, alert_giorni_prima")
        .eq("company_id", companyId!).order("id").range(from, to).abortSignal(signal));
      const map = new Map<string, { scaduti: number; inScadenza: number }>();
      const merged=unisciDocumenti((data??[]) as unknown as HrDocumento[],await leggiRegistroDocumentiAzienda(companyId!));
      const stati = statiDocumenti(merged);
      const tipi = new Map<string, Set<string>>();
      for (const d of merged) {
        tipi.set(d.hr_profilo_id, (tipi.get(d.hr_profilo_id) ?? new Set<string>()).add(d.categoria));
        const stato = stati.get(d.id)!.stato;
        if (stato !== "scaduto" && stato !== "in_scadenza") continue;
        const cur = map.get(d.hr_profilo_id) ?? { scaduti: 0, inScadenza: 0 };
        if (stato === "scaduto") cur.scaduti++; else cur.inScadenza++;
        map.set(d.hr_profilo_id, cur);
      }
      return { conteggi: map, tipi };
    },
    staleTime: 2 * 60 * 1000,
  });
}

/**
 * Documenti di TUTTA l'azienda, con il nome della persona: anche quelli senza data, che prima non si vedevano.
 * Serve alla vista "Scadenze globali" di Personale → Documenti, che prima
 * leggeva `documenti_operai`: una tabella diversa da quella dei badge e della
 * scheda profilo, per giunta su un bucket storage mai creato.
 */
export interface ScadenzaAzienda {
  id: string;
  hr_profilo_id: string;
  persona: string;
  mansione: string | null;
  /** Falso per chi non lavora più qui: i suoi documenti non sono da rinnovare. */
  attivo?: boolean;
  categoria: string;
  titolo: string | null;
  data_scadenza: string | null;
  /** Nessuna data scritta e nessuno ha detto che non scade: va controllato. */
  senzaData: boolean;
  alert_giorni_prima: number;
  stato: HrDocumentoStato;
  /** Il rinnovo: con «sostituito» è certo, con «forse» lo conferma l'ufficio. */
  rinnovo?: { titolo: string | null; categoria: string; data_scadenza: string | null };
  file_path: string | null;
}

export function useHrScadenzeAzienda(enabled = true) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["hr-scadenze-azienda", companyId],
    enabled: !!companyId && enabled,
    queryFn: async ({ signal }) => {
      const data = await readAllPages((from, to) => supabase
        .from("hr_documenti")
        .select("id, hr_profilo_id, categoria, titolo, data_scadenza, alert_giorni_prima, file_path, hr_profili!inner(nome, cognome, mansione, attivo)")
        .eq("company_id", companyId!)
        .order("data_scadenza", { ascending: true, nullsFirst: false }).order("id").range(from, to).abortSignal(signal));
      type Row = {
        id: string; hr_profilo_id: string; categoria: string; titolo: string | null;
        data_scadenza: string; alert_giorni_prima: number; file_path: string | null;
        hr_profili: { nome: string | null; cognome: string | null; mansione: string | null; attivo?: boolean | null } | null;
      };
      const registro=await leggiRegistroDocumentiAzienda(companyId!);
      const nomi=new Map(((data??[])as unknown as Row[]).map(d=>[d.hr_profilo_id,d.hr_profili]));
      if(registro.length){const persone=await readAllPages((from,to)=>supabase.from('hr_profili').select('id,nome,cognome,mansione,attivo').eq('company_id',companyId!).order('id').range(from,to).abortSignal(signal));for(const p of persone)nomi.set(p.id,p);}
      const uniti=unisciDocumenti((data??[]) as unknown as HrDocumento[],registro);
      const stati=statiDocumenti(uniti);
      const statoDi=(id:string)=>{const s=stati.get(id)!,r=s.sostituitoDa??s.forseDa;return {stato:s.stato,...(r?{rinnovo:{titolo:r.titolo,categoria:r.categoria,data_scadenza:r.data_scadenza}}:{})};};
      return uniti.map((d):ScadenzaAzienda=>({id:d.id,hr_profilo_id:d.hr_profilo_id,persona:[nomi.get(d.hr_profilo_id)?.nome,nomi.get(d.hr_profilo_id)?.cognome].filter(Boolean).join(' ')||'—',mansione:nomi.get(d.hr_profilo_id)?.mansione??null,attivo:nomi.get(d.hr_profilo_id)?.attivo!==false,categoria:d.categoria,titolo:d.titolo,data_scadenza:d.data_scadenza,senzaData:!d.data_scadenza&&d.scadenza_tipo!=="non_prevista",alert_giorni_prima:d.alert_giorni_prima,...statoDi(d.id),file_path:d.file_path}));

    },
    staleTime: 60 * 1000,
  });
}

/** Upload file nel bucket privato hr-documenti → ritorna { path, name }. */
export async function uploadHrFile(companyId: string, profiloId: string, file: File, consentiOffice = false): Promise<{ path: string; name: string;leggibilita?:"leggibile"|"protetto"|"da_verificare" }> {
  file = preparaFilePersonale(file, consentiOffice);
  if((import.meta.env.DEV && import.meta.env.VITE_PERSONALE_LOCALE === "true"))return personaleLocaleApi(companyId,profiloId,"upload",undefined,file);
  const leggibilita=await verificaLeggibilitaPersonale(file);
  const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80);
  const path = `${companyId}/${profiloId}/${crypto.randomUUID()}-${safe}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { upsert: false });
  if (error) throw error;
  return { path, name: file.name,leggibilita };
}

/** Toglie un file che nessuna riga usa più (es. la foto sostituita). Gli originali dei documenti il database non li lascia cancellare. */
export async function deleteHrFile(path: string): Promise<void> {
  const { error } = await supabase.storage.from(BUCKET).remove([path]);
  if (error) throw error;
}

/** Link firmato temporaneo per scaricare/visualizzare un file. */
export async function getHrFileUrl(path: string): Promise<string | null> {
  if(path.startsWith("locale:")){const [company,profile,id]=path.slice(7).split("/");try{const blob=await personaleLocaleApi(company,profile,"file",undefined,undefined,id);const url=URL.createObjectURL(blob);setTimeout(()=>URL.revokeObjectURL(url),120000);return url;}catch{return null;}}
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600);
  if (error) return null;
  return data?.signedUrl ?? null;
}

export function useUpsertHrDocumento(profiloId: string,options?:{silenzioso?:boolean}) {
  const qc = useQueryClient();
  const companyId = useEffectiveCompanyId();
  return useMutation({
    networkMode: "always",
    mutationFn: async (doc: Partial<HrDocumento> & { id?: string }) => {
      if (!companyId || !profiloId) throw new Error("Azienda o persona non disponibile");
      await salvaDocumentoRegistro(companyId,profiloId,doc);

    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hr-documenti", profiloId] });
      qc.invalidateQueries({ queryKey: ["qualifiche-addetto", companyId] });
      qc.invalidateQueries({ queryKey: ["addetti-qualifiche-commessa", companyId] }); qc.invalidateQueries({ queryKey: ["pos-riesame-proprio", companyId] });
      qc.invalidateQueries({ queryKey: ["hr-scadenze-counts"] });
      qc.invalidateQueries({ queryKey: ["hr-scadenze-azienda"] });
      if(!options?.silenzioso)toast.success("Documento salvato");
    },
    onError: (e) => {if(!options?.silenzioso)toast.error(e instanceof Error ? e.message : "Errore salvataggio documento");},
  });
}

export function useDeleteHrDocumento(profiloId: string) {
  const qc = useQueryClient();
  const companyId = useEffectiveCompanyId();
  return useMutation({
    mutationFn: async (doc: HrDocumento) => {
      if (!companyId || doc.company_id !== companyId || doc.hr_profilo_id !== profiloId) throw new Error("Documento non valido per questa persona");
      await salvaDocumentoRegistro(companyId,profiloId,{...doc,archiviato:true});

    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hr-documenti", profiloId] });
      qc.invalidateQueries({ queryKey: ["qualifiche-addetto", companyId] });
      qc.invalidateQueries({ queryKey: ["addetti-qualifiche-commessa", companyId] }); qc.invalidateQueries({ queryKey: ["pos-riesame-proprio", companyId] });
      qc.invalidateQueries({ queryKey: ["hr-scadenze-counts"] });
      qc.invalidateQueries({ queryKey: ["hr-scadenze-azienda"] });
      toast.success("Documento archiviato: originale e versioni conservati");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Errore eliminazione"),
  });
}

async function leggiRegistroDocumenti(company:string,profile:string){return (await leggiRegistroPersonale(company,profile,true)).filter(r=>r.tipo==='documento') as RigaRegistro<DocumentoLocale>[];}
/** Dopo un caricamento fuori dalla scheda: elenchi, scadenze e qualifiche si rileggono come fa la scheda. */
export function rileggiDocumentiPersona(qc:QueryClient){for(const chiave of ["hr-documenti","hr-scadenze-counts","hr-scadenze-azienda","qualifiche-addetto","addetti-qualifiche-commessa","pos-riesame-proprio"])void qc.invalidateQueries({queryKey:[chiave]});}
/** La stessa scrittura della scheda, per chi carica documenti di una persona appena creata. */
export const salvaDocumentoPersona=(company:string,profile:string,doc:Partial<HrDocumento>)=>salvaDocumentoRegistro(company,profile,doc);
async function salvaDocumentoRegistro(company:string,profile:string,doc:Partial<HrDocumento>){
 const {registro_revisione,versioni,...fields}=doc;void versioni;
 const id=doc.id??crypto.randomUUID();const now=new Date().toISOString();
 const dati:Partial<HrDocumento>&{id:string;company_id:string;hr_profilo_id:string;updated_at:string}={categoria:'altro',alert_giorni_prima:30,created_at:now,created_by:null,...fields,id,company_id:company,hr_profilo_id:profile,updated_at:now};
 for(const field of ['data_rilascio','data_scadenza','titolo','ente','note','file_path','file_name'] as const)if(dati[field]==='')dati[field]=null;
 const key=JSON.stringify([company,profile,id,registro_revisione??0,fields]);
 for(const [k,v]of richiesteDocumenti)if(Date.now()-v.at>300000)richiesteDocumenti.delete(k);
 const cmd=richiesteDocumenti.get(key)?.cmd??{tipo:'documento',entita:id,attesa:registro_revisione??0,richiesta:crypto.randomUUID(),dati};
 richiesteDocumenti.set(key,{at:Date.now(),cmd});
 if(richiesteDocumenti.size>100)richiesteDocumenti.delete(richiesteDocumenti.keys().next().value!);
 if((import.meta.env.DEV && import.meta.env.VITE_PERSONALE_LOCALE === "true")){const result=await personaleLocaleApi(company,profile,'registro',cmd);richiesteDocumenti.delete(key);return result;}
 const rpc=supabase.rpc.bind(supabase) as unknown as (name:string,body:object)=>PromiseLike<{error:{message:string}|null}>;
 const {error}=await rpc('hr_scrivi_registro_personale',{p_company:company,p_profilo:profile,p_comando:cmd});if(error)throw new Error(error.message);richiesteDocumenti.delete(key);
}

async function leggiRegistroDocumentiAzienda(company:string){return await leggiRegistroPersonale(company,null,true) as RigaRegistro<DocumentoLocale>[];}
