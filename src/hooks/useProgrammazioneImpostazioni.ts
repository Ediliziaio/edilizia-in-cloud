import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
export type CanalePromemoria = "in_app" | "push" | "email" | "whatsapp";
export type EventoProgrammazione = "pubblicazione" | "modifica" | "rimozione" | "incarichi";
export type CanaleEventoProgrammazione = Exclude<CanalePromemoria,"in_app">;
export interface EventiProgrammazione { modalita:"simulazione"|"automatico";canali:CanaleEventoProgrammazione[];email_connessione:string|null;whatsapp_numero:string|null;regole:Record<EventoProgrammazione,CanaleEventoProgrammazione[]> }
export const eventiProgrammazioneDefault=():EventiProgrammazione=>({modalita:"simulazione",canali:[],email_connessione:null,whatsapp_numero:null,regole:{pubblicazione:[],modifica:[],rimozione:[],incarichi:[]}});
export interface RuoloProgrammazione { id: string; nome: string; base: string; attivo: boolean }
export interface PromemoriaProgrammazione { modalita:"simulazione"|"automatico"; attivo: boolean; ora: string; giorni: number[]; canali: CanalePromemoria[]; tipo: "domani" | "rapportino_mancante"; email_connessione: string | null; whatsapp_numero: string | null }
export interface ConfigurazioneProgrammazione { eventi:EventiProgrammazione;eventi_disponibili:boolean;versione: number; ruoli: RuoloProgrammazione[]; promemoria: PromemoriaProgrammazione; preferenze: { canali: CanalePromemoria[] }; connettori: { id: CanalePromemoria; disponibile: boolean; ricezione_disponibile?:boolean; motivo: string | null; opzioni: { id: string; nome: string }[] }[]; modificabile: boolean }
type Api = { rpc(nome: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }> };
const api = supabase as unknown as Api;
function record(v:unknown):v is Record<string,unknown>{return !!v&&typeof v==="object"&&!Array.isArray(v);}
export function eventiProgrammazioneValidi(v:unknown):v is EventiProgrammazione {
 if(!record(v)||!["simulazione","automatico"].includes(String(v.modalita))||!Array.isArray(v.canali)||!record(v.regole)||(v.email_connessione!==null&&typeof v.email_connessione!=="string")||(v.whatsapp_numero!==null&&typeof v.whatsapp_numero!=="string"))return false;
 const canali=["push","email","whatsapp"];const regole=v.regole;
 return v.canali.every(c=>canali.includes(String(c)))&&["pubblicazione","modifica","rimozione","incarichi"].every(e=>{const r=regole[e];return Array.isArray(r)&&r.every((c:unknown)=>canali.includes(String(c)));});
}
type RispostaConfigurazioneProgrammazione=Omit<ConfigurazioneProgrammazione,"eventi"|"eventi_disponibili">&{eventi?:EventiProgrammazione};
export function configurazioneProgrammazioneValida(v:unknown):v is RispostaConfigurazioneProgrammazione {
 if(!record(v)||!Number.isInteger(v.versione)||typeof v.modificabile!=="boolean"||!Array.isArray(v.ruoli)||!Array.isArray(v.connettori)||!record(v.promemoria)||!record(v.preferenze))return false;
 const p=v.promemoria;
 return (v.eventi===undefined||eventiProgrammazioneValidi(v.eventi))&&v.ruoli.every(r=>record(r)&&["id","nome","base"].every(k=>typeof r[k]==="string")&&typeof r.attivo==="boolean")
 &&v.connettori.every(c=>record(c)&&["in_app","push","email","whatsapp"].includes(String(c.id))&&typeof c.disponibile==="boolean"&&Array.isArray(c.opzioni)&&c.opzioni.every(o=>record(o)&&typeof o.id==="string"&&typeof o.nome==="string"))
 &&["simulazione","automatico"].includes(String(p.modalita))&&typeof p.attivo==="boolean"&&typeof p.ora==="string"&&Array.isArray(p.giorni)&&p.giorni.every(g=>Number.isInteger(g)&&Number(g)>=1&&Number(g)<=7)
 &&Array.isArray(p.canali)&&p.canali.every(c=>["in_app","push","email","whatsapp"].includes(String(c)))&&["domani","rapportino_mancante"].includes(String(p.tipo))
 &&(p.email_connessione===null||typeof p.email_connessione==="string")&&(p.whatsapp_numero===null||typeof p.whatsapp_numero==="string")
 &&Array.isArray(v.preferenze.canali)&&v.preferenze.canali.every(c=>["in_app","push","email","whatsapp"].includes(String(c)));
}
async function call<T>(nome: string, args: Record<string, unknown>): Promise<T> { const r=await api.rpc(nome,args);if(r.error)throw new Error(r.error.message);if((nome==="programmazione_impostazioni"||nome==="programmazione_impostazioni_salva")&&!configurazioneProgrammazioneValida(r.data))throw new Error("Risposta impostazioni incompleta. Riprova o verifica il servizio.");if(nome==="programmazione_impostazioni"||nome==="programmazione_impostazioni_salva"){
 const raw=r.data as Record<string,unknown>;
 return {...raw,eventi:raw.eventi??eventiProgrammazioneDefault(),eventi_disponibili:raw.eventi!==undefined} as T;
 }return r.data as T; }
export function useProgrammazioneImpostazioni(abilitato = true) {
 const companyId = useEffectiveCompanyId(); const qc = useQueryClient(); const key = ["programmazione-impostazioni",companyId];
 const query = useQuery({ queryKey:key, enabled:!!companyId && abilitato, retry:false, queryFn:()=>call<ConfigurazioneProgrammazione>("programmazione_impostazioni",{p_company_id:companyId}), staleTime:60_000 });
 const salva = useMutation({ mutationFn:(config:{ruoli:RuoloProgrammazione[];promemoria:PromemoriaProgrammazione;eventi?:EventiProgrammazione;versione:number})=>{
  if(!companyId) throw new Error("Seleziona un’azienda.");
  if(config.eventi&&!query.data?.eventi_disponibili)throw new Error("Le regole evento non sono ancora disponibili nel servizio. Aggiorna il servizio prima di salvarle.");
  return call<ConfigurazioneProgrammazione>("programmazione_impostazioni_salva",{p_company_id:companyId,p_impostazioni:{ruoli:config.ruoli.filter(r=>r.id.startsWith("azienda:")),promemoria:config.promemoria,...(config.eventi?{eventi:config.eventi}:{})},p_versione:config.versione});
 }, onSuccess:async data=>{qc.setQueryData(key,data);await qc.invalidateQueries({queryKey:["programmazione-incarichi",companyId]});} });
 const preferenze = useMutation({ mutationFn:(canali:CanalePromemoria[])=>call<{canali:CanalePromemoria[]}>("programmazione_preferenze_salva",{p_company_id:companyId,p_canali:canali}),onSuccess:()=>qc.invalidateQueries({queryKey:key}) });
 const simula = useMutation({ mutationFn:()=>call<{dovuto:boolean;messaggi:unknown[]}>("programmazione_promemoria_simula",{p_company_id:companyId,p_adesso:new Date().toISOString()}) });
 const simulaEventi=useMutation({mutationFn:()=>call<{dry_run:boolean;accodati:number;messaggi:{id:string;evento:EventoProgrammazione;user_id:string;canali:CanaleEventoProgrammazione[]}[]}>("programmazione_eventi_simula",{p_company_id:companyId,p_adesso:new Date().toISOString()})});
 return {companyId,query,salva,preferenze,simula,simulaEventi};
}
