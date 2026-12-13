import { z } from 'zod';

export const STATI_DATI = ['da_definire','attesa_fornitore','attesa_misura','indicativo','confermato','non_applicabile'] as const;
export const statoCampoProgressivoSchema = z.object({
  stato:z.enum(STATI_DATI), motivo:z.string().max(2000).optional(),
  responsabileId:z.string().max(100).optional(), fornitoreId:z.string().max(100).optional(),
  dataPrevista:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
export const statoCostoProgressivoSchema=statoCampoProgressivoSchema.extend({offertaId:z.string().uuid().optional(),offertaRigaId:z.string().uuid().optional()}).refine(v=>!!v.offertaId===!!v.offertaRigaId,{message:'Collega una richiesta e una riga di offerta valide.'});
export type StatoCostoProgressivo=z.infer<typeof statoCostoProgressivoSchema>;
export const progressioneVoceSchema = z.object({
  version:z.literal(1),quantita:statoCampoProgressivoSchema,materiale:statoCampoProgressivoSchema,vendita:statoCampoProgressivoSchema,
  costo:statoCostoProgressivoSchema.optional(),
  trattamento:z.enum(['normale','omaggio','compreso']).default('normale'),compresoInId:z.string().min(1).max(100).optional(),
  partecipazione:z.enum(['inclusa','esclusa','alternativa']).default('inclusa'),
  gruppoAlternativa:z.string().max(100).optional(),alternativaSelezionata:z.boolean().default(false),
  basePrezzo:z.enum(['misura','corpo']).default('misura'),
});
export const progressionePubblicaSchema=progressioneVoceSchema.omit({costo:true});
export type StatoCampoProgressivo=z.infer<typeof statoCampoProgressivoSchema>;
export type ProgressioneVoce=z.infer<typeof progressioneVoceSchema>;
export type ProgressionePubblica=z.infer<typeof progressionePubblicaSchema>;
export const leggiProgressione=(value:unknown):ProgressioneVoce|undefined=>{const parsed=progressioneVoceSchema.safeParse(value);return parsed.success?parsed.data:undefined;};
/** Exact public allowlist. Cost state, its reasons and supplier are private. */
export function progressionePubblica(value:unknown):ProgressionePubblica|null {
  if(value==null)return null;
  const {costo:_private,...publicData}=progressioneVoceSchema.parse(value);
  return progressionePubblicaSchema.parse(publicData);
}
export function numeroProgressivo(value:unknown):number|null {
  if(value==null || (typeof value==='string'&&!value.trim()))return null;
  const n=typeof value==='string'?Number(value.replace(/\s/g,'').replace(',','.')):Number(value);
  return Number.isFinite(n)?n:null;
}
export const statoConValore=(stato?:StatoCampoProgressivo)=>!stato || stato.stato==='confermato'||stato.stato==='indicativo';
export function progressioneIniziale(input:{quantita:unknown;vendita:unknown;costo?:unknown;materiale?:string;basePrezzo?:'misura'|'corpo'}):ProgressioneVoce {
  const campo=(value:unknown):StatoCampoProgressivo=>({stato:numeroProgressivo(value)===null?'da_definire':'confermato'});
  return {version:1,quantita:campo(input.quantita),vendita:campo(input.vendita),materiale:{stato:input.materiale===undefined?'non_applicabile':input.materiale.trim()?'confermato':'da_definire'},
    ...(Object.hasOwn(input,'costo')?{costo:campo(input.costo)}:{}),trattamento:'normale',partecipazione:'inclusa',alternativaSelezionata:false,basePrezzo:input.basePrezzo??'misura'};
}
export const voceProgressivaInclusa=(p?:ProgressioneVoce|null)=>!p||p.partecipazione==='inclusa'||(p.partecipazione==='alternativa'&&p.alternativaSelezionata);
/** Il corpo è un importo fisso: conserva il segno di una detrazione,
 * senza usare la quantità dichiarata come moltiplicatore del prezzo. */
export function moltiplicatoreProgressivo(quantita: unknown, basePrezzo?: 'misura' | 'corpo', detrazione = false): number | null {
  const q = numeroProgressivo(quantita);
  if (basePrezzo === 'corpo') return detrazione || (q !== null && q < 0) ? -1 : 1;
  return detrazione && q !== null ? -Math.abs(q) : q;
}
export function importoProgressivo(input:{quantita:unknown;prezzo:unknown;scontoPct?:unknown;progressione?:ProgressioneVoce|null;detrazione?:boolean}):number|null {
  const p=input.progressione;
  if(p?.trattamento==='omaggio'||p?.trattamento==='compreso')return 0;
  const prezzo=numeroProgressivo(input.prezzo),q=moltiplicatoreProgressivo(input.quantita,p?.basePrezzo,input.detrazione);
  if(prezzo===null||q===null||!statoConValore(p?.vendita)||(p?.basePrezzo!=='corpo'&&!statoConValore(p?.quantita)))return null;
  const value=q*prezzo*(1-Math.min(100,Math.max(0,numeroProgressivo(input.scontoPct)??0))/100);
  return Number.isFinite(value)?Math.sign(value)*Math.round((Math.abs(value)+Number.EPSILON)*100)/100:null;
}
export const identitaVoceProgressiva=(v:{id?:string;analisi_riga_id?:string|null;client_temp_id?:string|null})=>v.analisi_riga_id||v.client_temp_id||v.id||'';
export function validaProgressioni(voci:readonly {id:string;progressione?:ProgressioneVoce|null}[]):string[] {
  const errors:string[]=[],byId=new Map(voci.map(v=>[v.id,v])),groups=new Set<string>();
  for(const voce of voci){const p=voce.progressione;if(!p)continue;
    if(p.trattamento==='compreso'){
      const visited=new Set([voce.id]);let target=p.compresoInId;
      if(!target)errors.push('Scegli la lavorazione che comprende questa voce.');
      while(target){if(visited.has(target)){errors.push('Il collegamento «compreso in» crea un ciclo.');break;}visited.add(target);const parent=byId.get(target);
        if(!parent){errors.push('La voce che contiene l’importo deve appartenere allo stesso preventivo.');break;}
        if(!voceProgressivaInclusa(parent.progressione)){errors.push('La voce che contiene l’importo deve essere inclusa.');break;}
        target=parent.progressione?.trattamento==='compreso'?parent.progressione.compresoInId:undefined;
      }
    }
    if(p.partecipazione==='alternativa'){
      if(!p.gruppoAlternativa?.trim())errors.push('Indica il gruppo dell’alternativa.');
      if(p.alternativaSelezionata&&p.gruppoAlternativa){if(groups.has(p.gruppoAlternativa))errors.push('Seleziona al massimo una voce per gruppo di alternative.');groups.add(p.gruppoAlternativa);}
    }
  }
  return [...new Set(errors)];
}
export type PuntoDaCompletare={voceId:string;campo:'quantita'|'materiale'|'vendita'|'costo';stato:StatoCampoProgressivo};
export function puntiDaCompletare(voci:readonly {id:string;progressione?:ProgressioneVoce|null}[],includiCosti=false):PuntoDaCompletare[]{
  return voci.flatMap(v=>!v.progressione?[]:(['quantita','materiale','vendita',...(includiCosti?['costo']:[])] as const).flatMap(campo=>{
    const stato=v.progressione?.[campo as keyof Pick<ProgressioneVoce,'quantita'|'materiale'|'vendita'|'costo'>] as StatoCampoProgressivo|undefined;
    return stato&&stato.stato!=='confermato'&&stato.stato!=='non_applicabile'?[{voceId:v.id,campo:campo as PuntoDaCompletare['campo'],stato}]:[];
  }));
}
export function riepilogoProgressivo(righe:readonly {id:string;quantita:unknown;prezzo:unknown;costoUnitario?:unknown;scontoPct?:unknown;progressione?:ProgressioneVoce|null;detrazione?:boolean}[],scontoGlobale=0){
  const errors=validaProgressioni(righe),factor=1-Math.min(100,Math.max(0,scontoGlobale))/100;
  let subtotaleValorizzato=0,vociEconomicheAperte=0,indicativeIncluse=0,costiConosciuti=0,vociCostoAperto=0,costiIndicativi=0,margineParziale=0,ricavoParziale=0,vociParziali=0;
  for(const r of righe){const p=r.progressione;if(!voceProgressivaInclusa(p))continue;
    const importo=importoProgressivo({quantita:r.quantita,prezzo:r.prezzo,scontoPct:r.scontoPct,progressione:p,detrazione:r.detrazione});
    const q=moltiplicatoreProgressivo(r.quantita,p?.basePrezzo,r.detrazione),cu=numeroProgressivo(r.costoUnitario);
    const costo=q===null||cu===null||!statoConValore(p?.costo)?null:q*cu;
    const venditaIndicativa=p?.vendita.stato==='indicativo'||(p?.basePrezzo!=='corpo'&&p?.quantita.stato==='indicativo');
    if(importo===null)vociEconomicheAperte++;else subtotaleValorizzato+=importo;
    if(venditaIndicativa)indicativeIncluse++;
    if(costo===null)vociCostoAperto++;else costiConosciuti+=costo;
    if(p?.costo?.stato==='indicativo')costiIndicativi++;
    if(importo!==null&&costo!==null&&!venditaIndicativa&&p?.costo?.stato!=='indicativo'){ricavoParziale+=importo*factor;margineParziale+=importo*factor-costo;vociParziali++;}
  }
  const round=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
  const totaleCompleto=!errors.length&&vociEconomicheAperte===0&&indicativeIncluse===0;
  return {errors,subtotaleValorizzato:round(subtotaleValorizzato),vociEconomicheAperte,indicativeIncluse,totaleCompleto,costiConosciuti:round(costiConosciuti),vociCostoAperto,
    costiIndicativi,margineCompleto:totaleCompleto&&vociCostoAperto===0&&costiIndicativi===0,margineParziale:vociParziali?round(margineParziale):null,ricavoParziale:round(ricavoParziale),vociParziali};
}

export type ReturnRiepilogoProgressivo=ReturnType<typeof riepilogoProgressivo>;
export function aggiornaProgressioneDaValore(p:ProgressioneVoce|null|undefined,campo:'quantita'|'vendita'|'costo',value:unknown):ProgressioneVoce|null|undefined {
  return p?{...p,[campo]:{...(p[campo]??{}),stato:numeroProgressivo(value)===null?'da_definire':'confermato'}}:p;
}
