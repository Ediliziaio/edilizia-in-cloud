import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom/vitest";
import {cleanup,fireEvent,render,screen}from'@testing-library/react';
import type{ComponentType}from'react';
import type{usePrezzoDiZona}from'@/hooks/usePrezzoDiZona';
import{afterEach,beforeEach,describe,it,expect,vi}from'vitest';
import{progressioneIniziale}from'@/lib/preventivi/progressioneVoce';
const m=vi.hoisted(()=>({sourceUnit:'mq'}));
vi.mock('@/hooks/useCodiciPrezzarioListino',()=>({useCodiciPrezzarioListino:()=>({})}));
vi.mock('@/hooks/usePrezzoDiZona',()=>({usePrezzoDiZona:():ReturnType<typeof usePrezzoDiZona>=>({confronti:[],riepilogo:null,regione:null,fonteLabel:null,isLoading:false,indisponibile:'regione-mancante'})}));
vi.mock('@/components/prezzario/PrezzoDiZonaRiepilogo',()=>({PrezzoDiZonaRiepilogo:():null=>null}));
vi.mock('@/components/preventivatore/usePuoVedereImpresa',()=>({usePuoVedereImpresa:()=>false}));
vi.mock('@/lib/campo/lingua/LinguaCampo',()=>({useT:()=>(s:string)=>s}));
vi.mock('sonner',()=>({toast:{error:vi.fn()}}));
vi.mock('@/components/bagni/ComputoEditor/ComputoCapitoliBagni',async()=>{const{ProgressioneVoceEditor}=await import('@/components/preventivi/ProgressioneVoceEditor');return{default:({value:voci}:{value:Array<{id:string;analisi_riga_id:string;progressione_dati:ReturnType<typeof progressioneIniziale>}>})=><ProgressioneVoceEditor value={voci[0].progressione_dati} voceId={voci[0].analisi_riga_id} quantita={12} vendita={null} onChange={()=>{}}/>};});
vi.mock('@/components/bagni/ComputoEditor/AddVocePicker',()=>({default:({open,onPick,onOpenChange}:{open:boolean;onPick:(v:unknown[])=>void|false;onOpenChange:(v:boolean)=>void})=>open?<button onClick={()=>{if(onPick([{descrizione:'Synthetic source',unita_misura:'mq',sourceUnit:m.sourceUnit,prezzo_unitario:30,costo_materiali:999,costo_manodopera:999}])!==false)onOpenChange(false);}}>Choose synthetic</button>:null}));
vi.mock('@/components/tetti/ComputoEditor/ComputoCapitoliTetti',async()=>{const{ProgressioneVoceEditor}=await import('@/components/preventivi/ProgressioneVoceEditor');return{default:({value:voci}:{value:Array<{id:string;analisi_riga_id:string;progressione_dati:ReturnType<typeof progressioneIniziale>}>})=><ProgressioneVoceEditor value={voci[0].progressione_dati} voceId={voci[0].analisi_riga_id} quantita={12} vendita={null} onChange={()=>{}}/>};});
vi.mock('@/components/tetti/ComputoEditor/AddVocePicker',()=>({default:({open,onPick,onOpenChange}:{open:boolean;onPick:(v:unknown[])=>void|false;onOpenChange:(v:boolean)=>void})=>open?<button onClick={()=>{if(onPick([{descrizione:'Synthetic source',unita_misura:'mq',sourceUnit:m.sourceUnit,prezzo_unitario:30,costo_materiali:999,costo_manodopera:999}])!==false)onOpenChange(false);}}>Choose synthetic</button>:null}));
vi.mock('@/components/climatizzazione/ComputoEditor/ComputoCapitoliClimatizzazione',async()=>{const{ProgressioneVoceEditor}=await import('@/components/preventivi/ProgressioneVoceEditor');return{default:({value:voci}:{value:Array<{id:string;analisi_riga_id:string;progressione_dati:ReturnType<typeof progressioneIniziale>}>})=><ProgressioneVoceEditor value={voci[0].progressione_dati} voceId={voci[0].analisi_riga_id} quantita={12} vendita={null} onChange={()=>{}}/>};});
vi.mock('@/components/climatizzazione/ComputoEditor/AddVocePicker',()=>({default:({open,onPick,onOpenChange}:{open:boolean;onPick:(v:unknown[])=>void|false;onOpenChange:(v:boolean)=>void})=>open?<button onClick={()=>{if(onPick([{descrizione:'Synthetic source',unita_misura:'mq',sourceUnit:m.sourceUnit,prezzo_unitario:30,costo_materiali:999,costo_manodopera:999}])!==false)onOpenChange(false);}}>Choose synthetic</button>:null}));
vi.mock('@/components/elettrico/ComputoEditor/ComputoCapitoliElettrico',async()=>{const{ProgressioneVoceEditor}=await import('@/components/preventivi/ProgressioneVoceEditor');return{default:({value:voci}:{value:Array<{id:string;analisi_riga_id:string;progressione_dati:ReturnType<typeof progressioneIniziale>}>})=><ProgressioneVoceEditor value={voci[0].progressione_dati} voceId={voci[0].analisi_riga_id} quantita={12} vendita={null} onChange={()=>{}}/>};});
vi.mock('@/components/elettrico/ComputoEditor/AddVocePicker',()=>({default:({open,onPick,onOpenChange}:{open:boolean;onPick:(v:unknown[])=>void|false;onOpenChange:(v:boolean)=>void})=>open?<button onClick={()=>{if(onPick([{descrizione:'Synthetic source',unita_misura:'mq',sourceUnit:m.sourceUnit,prezzo_unitario:30,costo_materiali:999,costo_manodopera:999}])!==false)onOpenChange(false);}}>Choose synthetic</button>:null}));
vi.mock('@/components/termoidraulico/ComputoEditor/ComputoCapitoliTermoidraulico',async()=>{const{ProgressioneVoceEditor}=await import('@/components/preventivi/ProgressioneVoceEditor');return{default:({value:voci}:{value:Array<{id:string;analisi_riga_id:string;progressione_dati:ReturnType<typeof progressioneIniziale>}>})=><ProgressioneVoceEditor value={voci[0].progressione_dati} voceId={voci[0].analisi_riga_id} quantita={12} vendita={null} onChange={()=>{}}/>};});
vi.mock('@/components/termoidraulico/ComputoEditor/AddVocePicker',()=>({default:({open,onPick,onOpenChange}:{open:boolean;onPick:(v:unknown[])=>void|false;onOpenChange:(v:boolean)=>void})=>open?<button onClick={()=>{if(onPick([{descrizione:'Synthetic source',unita_misura:'mq',sourceUnit:m.sourceUnit,prezzo_unitario:30,costo_materiali:999,costo_manodopera:999}])!==false)onOpenChange(false);}}>Choose synthetic</button>:null}));
vi.mock('@/components/pavimenti/ComputoEditor/ComputoCapitoliPavimenti',async()=>{const{ProgressioneVoceEditor}=await import('@/components/preventivi/ProgressioneVoceEditor');return{default:({value:voci}:{value:Array<{id:string;analisi_riga_id:string;progressione_dati:ReturnType<typeof progressioneIniziale>}>})=><ProgressioneVoceEditor value={voci[0].progressione_dati} voceId={voci[0].analisi_riga_id} quantita={12} vendita={null} onChange={()=>{}}/>};});
vi.mock('@/components/pavimenti/ComputoEditor/AddVocePicker',()=>({default:({open,onPick,onOpenChange}:{open:boolean;onPick:(v:unknown[])=>void|false;onOpenChange:(v:boolean)=>void})=>open?<button onClick={()=>{if(onPick([{descrizione:'Synthetic source',unita_misura:'mq',sourceUnit:m.sourceUnit,prezzo_unitario:30,costo_materiali:999,costo_manodopera:999}])!==false)onOpenChange(false);}}>Choose synthetic</button>:null}));
vi.mock('@/components/piscine/ComputoEditor/ComputoCapitoliPiscine',async()=>{const{ProgressioneVoceEditor}=await import('@/components/preventivi/ProgressioneVoceEditor');return{default:({value:voci}:{value:Array<{id:string;analisi_riga_id:string;progressione_dati:ReturnType<typeof progressioneIniziale>}>})=><ProgressioneVoceEditor value={voci[0].progressione_dati} voceId={voci[0].analisi_riga_id} quantita={12} vendita={null} onChange={()=>{}}/>};});
vi.mock('@/components/piscine/ComputoEditor/AddVocePicker',()=>({default:({open,onPick,onOpenChange}:{open:boolean;onPick:(v:unknown[])=>void|false;onOpenChange:(v:boolean)=>void})=>open?<button onClick={()=>{if(onPick([{descrizione:'Synthetic source',unita_misura:'mq',sourceUnit:m.sourceUnit,prezzo_unitario:30,costo_materiali:999,costo_manodopera:999}])!==false)onOpenChange(false);}}>Choose synthetic</button>:null}));
vi.mock('@/components/ristrutturazione/ComputoEditor/CapitoloSection',async()=>{const{ProgressioneVoceEditor}=await import('@/components/preventivi/ProgressioneVoceEditor');return{default:({voci}:{voci:Array<{id:string;analisi_riga_id:string;progressione_dati:ReturnType<typeof progressioneIniziale>}>})=><ProgressioneVoceEditor value={voci[0].progressione_dati} voceId={voci[0].analisi_riga_id} quantita={12} vendita={null} onChange={()=>{}}/>};});
vi.mock('@/components/ristrutturazione/ComputoEditor/AddVocePicker',()=>({default:({open,onPick,onOpenChange}:{open:boolean;onPick:(v:unknown[])=>void|false;onOpenChange:(v:boolean)=>void})=>open?<button onClick={()=>{if(onPick([{descrizione:'Synthetic source',unita_misura:'mq',sourceUnit:m.sourceUnit,prezzo_unitario:30,costo_materiali:999,costo_manodopera:999}])!==false)onOpenChange(false);}}>Choose synthetic</button>:null}));
afterEach(()=>{cleanup();});beforeEach(()=>{m.sourceUnit='mq';});
const row={id:'row',analisi_riga_id:'stable',progetto_id:'p',company_id:'c',capitolo_nome:'Opere',descrizione:'Original description',unita_misura:'mq',quantita:12,prezzo_unitario:null as number|null,costo_materiali:null as number|null,costo_manodopera:null as number|null,sconto_pct:0,ordine:0,importo:0,margine_eur:0,margine_pct:0,progressione_dati:progressioneIniziale({quantita:12,vendita:null})};
type Editor=ComponentType<{value:unknown[];onChange:(v:unknown[])=>void;progettoId:string;companyId:string}>;
const modules=[
 ['bagni',()=>import('@/components/bagni/ComputoEditor/ComputoEditor')],
 ['tetti',()=>import('@/components/tetti/ComputoEditor/ComputoEditor')],
 ['climatizzazione',()=>import('@/components/climatizzazione/ComputoEditor/ComputoEditor')],
 ['elettrico',()=>import('@/components/elettrico/ComputoEditor/ComputoEditor')],
 ['termoidraulico',()=>import('@/components/termoidraulico/ComputoEditor/ComputoEditor')],
 ['pavimenti',()=>import('@/components/pavimenti/ComputoEditor/ComputoEditor')],
 ['piscine',()=>import('@/components/piscine/ComputoEditor/ComputoEditor')],
 ['ristrutturazione',()=>import('@/components/ristrutturazione/ComputoEditor/ComputoEditor')],
 ]as const;
// Load and transform editor modules during collection, outside each interaction test's budget.
// Tests are synchronous afterwards, so no timed-out import can render into the following test.
const editors:ReadonlyArray<readonly[string,Editor]>=await Promise.all(modules.map(async([name,load])=>[name,(await load()).default as Editor]as const));
describe.each(editors)('listino da completare %s',(_name,Editor)=>{
 it('il provider apre il picker per quella voce e sostituisce senza appendere',()=>{
  const onChange=vi.fn();render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><Editor value={[row]} onChange={onChange} progettoId="p" companyId="c"/></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button',{name:'Scegli voce di listino'}));fireEvent.click(screen.getByRole('button',{name:'Choose synthetic'}));
  expect(onChange).toHaveBeenCalledTimes(1);const next=onChange.mock.calls[0][0];expect(next).toHaveLength(1);
  expect(next[0]).toMatchObject({id:'row',analisi_riga_id:'stable',quantita:12,descrizione:'Original description',prezzo_unitario:30,costo_materiali:null,costo_manodopera:null});
  expect(screen.queryByRole('button',{name:'Choose synthetic'})).not.toBeInTheDocument();
 });
});
it('unità originale incompatibile lascia il picker aperto e non cambia il computo',()=>{
 const Editor=editors[0][1];const onChange=vi.fn();m.sourceUnit='kg';render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><Editor value={[row]} onChange={onChange} progettoId="p" companyId="c"/></QueryClientProvider>);
 fireEvent.click(screen.getByRole('button',{name:'Scegli voce di listino'}));fireEvent.click(screen.getByRole('button',{name:'Choose synthetic'}));expect(onChange).not.toHaveBeenCalled();expect(screen.getByRole('button',{name:'Choose synthetic'})).toBeInTheDocument();
});
