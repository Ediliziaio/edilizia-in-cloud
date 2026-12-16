import { UniformSelect } from "@/components/ui/uniform-select";
import type{DgueAnswer,DgueQuestion}from'./dgue-model';
import{answerText}from'./dgue-model';
export function DgueAnswerInput({question:q,value,onChange,disabled=false,lots=[]}:{question:DgueQuestion;value?:DgueAnswer;onChange:(v:DgueAnswer)=>void;disabled?:boolean;lots?:string[]}){
 const obj=typeof value==='object'?value:{value:value||''};
 const field=(key:string,label:string,type='text',placeholder='')=><label key={key} className="block text-[11px] font-medium">{label}<input aria-label={`${q.label} · ${label}`} className="mt-1 block h-9 w-full rounded border bg-white px-2 text-xs disabled:bg-slate-50" disabled={disabled} type={type} placeholder={placeholder} maxLength={key==='url'?1500:500} value={obj[key as keyof typeof obj]||''} onChange={e=>onChange({...obj,[key]:e.target.value})}/></label>;
 if(q.type==='INDICATOR')return <label className="block text-[11px]">Risposta dell’operatore<UniformSelect aria-label={`${q.label} · Risposta`} className="mt-1 block h-9 w-full rounded border bg-white px-2 text-xs" disabled={disabled} value={answerText(value)} onChange={e=>onChange(e.target.value)}><option value="">Da rispondere</option><option value="true">Sì</option><option value="false">No</option></UniformSelect></label>;
 if(q.type==='PERIOD')return <div className="grid gap-2 sm:grid-cols-2">{field('start','Data iniziale','date')}{field('end','Data finale','date')}</div>;
 if(q.type==='EVIDENCE_IDENTIFIER')return <div className="grid gap-2 sm:grid-cols-2">{field('url','URL della prova','url')}{field('issuer','Autorità o organismo')}{field('reference','Riferimento preciso')}</div>;
 if(q.type==='LOT_IDENTIFIER'){
   const chosen = (obj.values || obj.value || '').split(',').filter(Boolean);
   return <fieldset disabled={disabled} aria-label={`${q.label} · Lotti`} className="min-w-0 text-xs">
     <legend>Lotti della risposta</legend>
     <div className="my-1 max-h-48 overflow-y-auto rounded-lg border bg-background p-1">
       {lots.map(l => <label key={l} className="flex items-center gap-2 rounded-md p-2 hover:bg-muted">
         <input type="checkbox" className="accent-primary" checked={chosen.includes(l)} onChange={e => onChange({values:(e.target.checked ? [...chosen,l] : chosen.filter(id => id !== l)).join(',')})} />{l}
       </label>)}
       {!lots.length && <p className="p-2 text-muted-foreground">Nessun lotto disponibile</p>}
     </div>
     <small>Seleziona soltanto i lotti per cui stai rispondendo.</small>
   </fieldset>;
 }
 if(q.type==='DESCRIPTION'||!q.supported)return <label className="block text-[11px]">{q.supported?'Risposta testuale':'Appunti per il percorso manuale'}<textarea aria-label={`${q.label} · Risposta testuale`} className="mt-1 block w-full rounded border bg-white p-2 text-xs" rows={3} maxLength={5000} disabled={disabled} value={answerText(value)} onChange={e=>onChange(e.target.value)}/></label>;
 return <div className="grid gap-2 sm:grid-cols-2">{field('value',q.type==='PERCENTAGE'?'Percentuale da 0 a 100':q.type==='AMOUNT'?'Importo senza separatori delle migliaia':q.type==='CODE_COUNTRY'?'Codice paese richiesto dalla procedura':'Valore',q.type==='DATE'?'date':q.type==='URL'?'url':'text')}{q.type==='AMOUNT'&&field('currency','Valuta a tre lettere','text','EUR')}{['QUANTITY_INTEGER','QUANTITY_YEAR'].includes(q.type)&&field('unit','Unità richiesta dalla procedura','text',q.type==='QUANTITY_YEAR'?'YEAR':'')}{['IDENTIFIER','ECONOMIC_OPERATOR_IDENTIFIER'].includes(q.type)&&field('scheme_id','Schema identificativo')}{q.type==='CODE'&&<>{field('list_id','Elenco dei codici')}{field('list_agency','Ente dell’elenco')}{field('list_version','Versione dell’elenco')}</>}</div>;
}
