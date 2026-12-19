import {supabase} from '@/integrations/supabase/client';
import {personaleLocaleApi} from './localeApi';
import type {RigaRegistro} from './registroEdile';
export async function leggiRegistroPersonale(company:string,profile:string|null,documentiAzienda=false,signal?:AbortSignal):Promise<RigaRegistro[]>{
 if((import.meta.env.DEV && import.meta.env.VITE_PERSONALE_LOCALE === "true"))return personaleLocaleApi(company,profile,documentiAzienda?'documenti':'registro');
 const query=supabase.rpc('hr_leggi_registro_personale' as never,{p_company:company,p_profilo:profile,p_documenti_azienda:documentiAzienda} as never);
 const {data,error}=await (signal?query.abortSignal(signal):query);if(error)throw error;if(!Array.isArray(data))throw new Error('Registro personale non valido');return data as unknown as RigaRegistro[];
}
