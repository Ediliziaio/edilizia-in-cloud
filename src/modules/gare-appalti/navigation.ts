import { Search,Building2,CalendarClock,Gavel,Columns3,Archive } from 'lucide-react';

export const gareRoot='/azienda/gare';
export function tenderFollowUpHref(participationId:string,communicationId?:string){
 const params=new URLSearchParams({tab:'panoramica',fase_lavoro:'esito'});
 if(communicationId)params.set('comunicazione',communicationId);
 return `${gareRoot}/partecipazioni/${encodeURIComponent(participationId)}?${params}`;
}
export type GareSection='ricerca'|'partecipazioni'|'concluse'|'scadenze'|'fascicolo';
export type GareDestination=GareSection|'pipeline'|'opportunita'|'disponibili'|'fonti';
export const gareSections=[
 {id:'ricerca',path:'cerca',title:'Cerca gare',breve:'Cerca',icon:Search},
 {id:'partecipazioni',path:'',title:'Le mie gare',breve:'Mie gare',icon:Columns3},
 {id:'concluse',path:'esiti',title:'Esiti e archivio',breve:'Esiti',icon:Archive},
 {id:'scadenze',path:'scadenze',title:'Scadenze',breve:'Scadenze',icon:CalendarClock},
 {id:'fascicolo',path:'fascicolo',title:'Fascicolo impresa',breve:'Fascicolo',icon:Building2},
] as const;
function canonicalSection(section:string|null):GareSection{
 if(['ricerca','opportunita','disponibili','fonti'].includes(section||''))return 'ricerca';
 return gareSections.find(s=>s.id===section)?.id||'partecipazioni';
}
export function sectionHref(section:GareDestination,filters:URLSearchParams|Record<string,string>={}){
 let canonical=canonicalSection(section);
 const params=new URLSearchParams(filters);params.delete('sezione');
 if(params.has('stato')){params.set('fase_opportunita',params.get('stato')!);params.delete('stato');}
 if(params.has('vista')){params.set('vista_opportunita',params.get('vista')!);params.delete('vista');}
 if(section==='fonti')params.set('vista_ricerca','fonti');
 if(section==='opportunita'||section==='disponibili')params.set('vista_ricerca','acquisite');
 if(canonical==='partecipazioni'){
  const phase=params.get('fase_opportunita');
  if(phase==='nuove'){canonical='ricerca';params.set('vista_ricerca','acquisite');}
  if(['concluse','esito','ritirata','non_partecipare'].includes(phase||'')){
   canonical='concluse';
   if(phase!=='concluse')params.set('esito_archivio',phase!);
  }
 }
 if(canonical!=='partecipazioni'){
  params.delete('vista_opportunita');params.delete('fase_opportunita');
 }
 if(canonical!=='ricerca')params.delete('vista_ricerca');
 if(canonical!=='concluse')params.delete('esito_archivio');
 const item=gareSections.find(s=>s.id===canonical)!;
 return `${gareRoot}${item.path?'/'+item.path:''}${params.size?'?'+params:''}`;
}
export function currentGareSection(pathname:string,search=''):GareSection{
 if(pathname===gareRoot||pathname===gareRoot+'/'){
  return canonicalSection(new URLSearchParams(search).get('sezione'));
 }
 const child=pathname.slice(gareRoot.length+1).split('/')[0];
 if(['procedure','nuova','opportunita','disponibili','fonti'].includes(child))return 'ricerca';
 return gareSections.find(s=>s.path===child)?.id||'partecipazioni';
}
export function isGarePage(pathname:string){return pathname===gareRoot||pathname===gareRoot+'/'||gareSections.some(s=>s.path&&pathname===`${gareRoot}/${s.path}`)||['opportunita','disponibili','fonti','lavorazione','partecipazioni'].some(path=>pathname===`${gareRoot}/${path}`);}
export const gareMacroArea={id:'area_pratiche',title:'Gare e appalti',icon:Gavel,items:gareSections.map(section=>({title:section.title,url:sectionHref(section.id),icon:section.icon,garePilotOnly:true}))};
