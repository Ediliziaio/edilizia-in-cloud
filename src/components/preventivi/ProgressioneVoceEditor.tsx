import { UniformSelect } from "@/components/ui/uniform-select";
import { ClipboardList, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { lazy, Suspense, useContext, useRef, useState, type ComponentProps } from 'react';
import { ContestoProgressione, type VoceProgressivaUi } from '@/lib/preventivi/contestoProgressione';
import { useT } from '@/lib/campo/lingua/LinguaCampo';
import { formatCurrency } from '@/lib/formatters';
import { STATI_DATI, progressioneIniziale, puntiDaCompletare, voceProgressivaInclusa, type ProgressioneVoce, type StatoCampoProgressivo, type StatoCostoProgressivo, numeroProgressivo } from '@/lib/preventivi/progressioneVoce';
const ETICHETTE:Record<(typeof STATI_DATI)[number],string>={da_definire:'Da definire',attesa_fornitore:'In attesa del fornitore',attesa_misura:'In attesa di misura o sopralluogo',indicativo:'Indicativo',confermato:'Confermato',non_applicabile:'Non applicabile'};
const CAMPI={quantita:'Quantità',materiale:'Materiale o soluzione',vendita:'Prezzo di vendita',costo:'Costo aziendale'} as const;
const OffertaRicevutaPicker=lazy(()=>import("./OffertaRicevutaPicker"));
export function ProgressionePreventivoProvider(props:ComponentProps<typeof ContestoProgressione.Provider>){
 return <ContestoProgressione.Provider {...props}/>;
}
export function ProgressioneVoceEditor({value,onChange,quantita,vendita,costo,vediCosti:vediCostiProp,voci:vociProp,voceId,unita='',onCostoDaOfferta,onListino,onMisura}:{value?:ProgressioneVoce|null;onChange:(p:ProgressioneVoce)=>void;quantita:unknown;vendita:unknown;costo?:unknown;vediCosti?:boolean;voci?:VoceProgressivaUi[];voceId:string;unita?:string;onCostoDaOfferta?:(costo:number,stato:StatoCostoProgressivo)=>void;onListino?:()=>void;onMisura?:()=>void}){
 const t=useT(),contesto=useContext(ContestoProgressione),vediCosti=vediCostiProp??contesto.vediCosti,voci=vociProp??contesto.voci;
 const [offertaAperta,setOffertaAperta]=useState(false);
 const iniziale=()=>progressioneIniziale({quantita,vendita:vendita===0?null:vendita,...(vediCosti?{costo:costo===0?null:costo}: {})});
 const p=value;
 if(!p)return <button type="button" className="text-xs underline" onClick={()=>onChange(iniziale())}>{t('Gestisci dati da completare')}</button>;
 const cambiaCampo=(campo:keyof typeof CAMPI,patch:Partial<StatoCampoProgressivo>)=>onChange({...p,[campo]:{...(p[campo]??{stato:'da_definire'}),...patch}});
 return <fieldset aria-label={t('Stati dei dati della voce')} className="space-y-3 rounded border bg-muted/20 p-3 text-xs">
  <div className="flex flex-wrap gap-2">{(onListino||contesto.onListino)&&<button type="button" className="rounded border bg-background px-2 py-1" onClick={()=>onListino?onListino():contesto.onListino?.(voceId)}>{t('Scegli voce di listino')}</button>}{onMisura&&<button type="button" className="rounded border bg-background px-2 py-1" onClick={onMisura}>{t('Aggiungi misura')}</button>}{vediCosti&&onCostoDaOfferta&&<button type="button" className="rounded border bg-background px-2 py-1" onClick={()=>setOffertaAperta(true)}>{t('Collega offerta ricevuta')}</button>}</div>
  {offertaAperta&&vediCosti&&onCostoDaOfferta&&<Suspense fallback={<p>{t('Caricamento…')}</p>}><OffertaRicevutaPicker unita={unita} onScegli={(costo,stato)=>{onCostoDaOfferta(costo,stato);setOffertaAperta(false);}} onClose={()=>setOffertaAperta(false)}/></Suspense>}
  {vediCosti&&p.costo?.offertaId&&<a className="underline" href={'/azienda/richieste-offerta/'+p.costo.offertaId}>{t('Apri offerta collegata')}</a>}
  <div className="grid min-w-0 gap-3 sm:grid-cols-2">{(Object.keys(CAMPI) as (keyof typeof CAMPI)[]).filter(c=>c!=='costo'||vediCosti).map(campo=>{
   const stato=p[campo]??{stato:'da_definire' as const};
   return <div key={campo} data-progress-field={campo} className="min-w-0 space-y-1"><label className="grid gap-1">{t(CAMPI[campo])}<UniformSelect aria-label={t(CAMPI[campo])+' · '+t('Stato')} className="w-full min-w-0 rounded border bg-background p-2" value={stato.stato} onChange={e=>cambiaCampo(campo,{stato:e.target.value as StatoCampoProgressivo['stato']})}>{STATI_DATI.map(s=><option key={s} value={s}>{t(ETICHETTE[s])}</option>)}</UniformSelect></label>
    {stato.stato==='indicativo'&&(campo==='materiale'||numeroProgressivo(campo==='quantita'?quantita:campo==='vendita'?vendita:costo)!==null)&&<button type="button" className="underline" onClick={()=>cambiaCampo(campo,{stato:'confermato'})}>{t('Conferma valore indicativo')}</button>}
    {stato.stato!=='confermato'&&stato.stato!=='non_applicabile'&&<details><summary className="cursor-pointer">{t('Motivo e riferimenti')}</summary><div className="mt-1 grid gap-1">
      <label>{t('Motivo')}<textarea className="w-full rounded border p-1" value={stato.motivo??''} onChange={e=>cambiaCampo(campo,{motivo:e.target.value})}/></label>
      <label>{t('Responsabile facoltativo')}<input className="w-full rounded border p-1" value={stato.responsabileId??''} onChange={e=>cambiaCampo(campo,{responsabileId:e.target.value})}/></label>
      <label>{t('Riferimento fornitore')}<input className="w-full rounded border p-1" value={stato.fornitoreId??''} onChange={e=>cambiaCampo(campo,{fornitoreId:e.target.value})}/></label>
      <label>{t('Data prevista')}<input type="date" className="w-full rounded border p-1" value={stato.dataPrevista??''} onChange={e=>cambiaCampo(campo,{dataPrevista:e.target.value||undefined})}/></label>
    </div></details>}
   </div>;
  })}</div>
  <div className="grid gap-2 sm:grid-cols-2"><label className="grid gap-1">{t('Valutazione')}<UniformSelect className="rounded border p-2" value={p.basePrezzo} onChange={e=>onChange({...p,basePrezzo:e.target.value as 'misura'|'corpo'})}><option value="misura">{t('A misura')}</option><option value="corpo">{t('A corpo · importo complessivo')}</option></UniformSelect></label>
  <label className="grid gap-1">{t('Trattamento del prezzo')}<UniformSelect className="rounded border p-2" value={p.trattamento} onChange={e=>onChange({...p,trattamento:e.target.value as ProgressioneVoce['trattamento'],vendita:e.target.value==='normale'?p.vendita:{...p.vendita,stato:e.target.value==='omaggio'?'confermato':'non_applicabile'}})}><option value="normale">{t('Normale')}</option><option value="omaggio">{t('Omaggio')}</option><option value="compreso">{t('Compreso in un’altra lavorazione')}</option></UniformSelect></label>
  {p.trattamento==='compreso'&&<label className="grid gap-1">{t('Compreso in')}<UniformSelect className="rounded border p-2" value={p.compresoInId??''} onChange={e=>onChange({...p,compresoInId:e.target.value||undefined})}><option value="">{t('Scegli una voce')}</option>{voci.filter(v=>v.id!==voceId&&voceProgressivaInclusa(v.progressione)).map(v=><option key={v.id} value={v.id}>{v.nome}</option>)}</UniformSelect></label>}
  <label className="grid gap-1">{t('Partecipazione al totale')}<UniformSelect className="rounded border p-2" value={p.partecipazione} onChange={e=>onChange({...p,partecipazione:e.target.value as ProgressioneVoce['partecipazione']})}><option value="inclusa">{t('Inclusa')}</option><option value="esclusa">{t('Esclusa')}</option><option value="alternativa">{t('Alternativa')}</option></UniformSelect></label>
  {p.partecipazione==='alternativa'&&<><label>{t('Gruppo alternativa')}<input className="w-full rounded border p-2" value={p.gruppoAlternativa??''} onChange={e=>onChange({...p,gruppoAlternativa:e.target.value})}/></label><label className="flex gap-2"><input type="checkbox" checked={p.alternativaSelezionata} onChange={e=>onChange({...p,alternativaSelezionata:e.target.checked})}/>{t('Selezionata nello scenario')}</label></>}
  </div>
  {p.trattamento!=='normale'&&<p>{t('Il trattamento del prezzo non azzera i costi aziendali.')}</p>}
 </fieldset>;
}
export function DaCompletarePreventivo({voci,vediCosti=false,onApri,documento}:{voci:VoceProgressivaUi[];vediCosti?:boolean;documento?:string;onApri:(id:string,campo:'quantita'|'materiale'|'vendita'|'costo')=>void}){
 const t=useT(),[campo,setCampo]=useState('tutti'),[aperto,setAperto]=useState(false);
 const passaAllaVoce=useRef(false);
 const filtro=campo==='costo'&&!vediCosti?'tutti':campo;
 const punti=puntiDaCompletare(voci,vediCosti),visibili=punti.filter(p=>filtro==='tutti'||p.campo===filtro);
 if(!punti.length)return null;
 return <Popover open={aperto} onOpenChange={setAperto}>
  <PopoverTrigger asChild><Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 bg-background text-xs">
   <ClipboardList aria-hidden="true" className="h-3.5 w-3.5"/>{t('Da completare')}<span className="rounded bg-muted px-1.5 tabular-nums text-muted-foreground">{punti.length}</span>
  </Button></PopoverTrigger>
  <PopoverContent align="start" aria-label={t('Da completare')} className="w-[min(30rem,calc(100vw-2rem))] p-3 text-sm"
   onCloseAutoFocus={event=>{if(passaAllaVoce.current){event.preventDefault();passaAllaVoce.current=false;}}}>
   <div className="flex items-center justify-between gap-3"><h3 className="font-medium">{t('Da completare')}</h3>
    <PopoverClose asChild><Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label={t('Chiudi')}><X aria-hidden="true" className="h-4 w-4"/></Button></PopoverClose>
   </div>
   {documento&&<p className="mt-1 truncate text-xs text-muted-foreground" title={documento}>{documento}</p>}
   <label className="my-3 flex items-center gap-2 text-xs">{t('Campo')}<UniformSelect className="min-w-0 flex-1 rounded border bg-background p-1.5" value={filtro} onChange={e=>setCampo(e.target.value)}><option value="tutti">{t('Tutti')}</option>{Object.entries(CAMPI).filter(([key])=>key!=='costo'||vediCosti).map(([key,label])=><option key={key} value={key}>{t(label)}</option>)}</UniformSelect></label>
   <ul className="max-h-72 overflow-auto">{visibili.map(p=><li key={p.voceId+':'+p.campo} className="flex flex-wrap items-center justify-between gap-2 border-t py-2"><span className="min-w-0 flex-1">{voci.find(v=>v.id===p.voceId)?.nome} · {t(CAMPI[p.campo])} · {t(ETICHETTE[p.stato.stato])}{p.stato.motivo&&<> · {p.stato.motivo}</>}{p.stato.responsabileId&&<> · {p.stato.responsabileId}</>}{p.stato.fornitoreId&&<> · {p.stato.fornitoreId}</>}{p.stato.dataPrevista&&<> · {p.stato.dataPrevista}</>}</span><Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={()=>{passaAllaVoce.current=true;setAperto(false);onApri(p.voceId,p.campo);}}>{t('Completa il dato')}</Button></li>)}</ul>
  </PopoverContent>
 </Popover>;
}

export function RiepilogoProgressivo({riepilogo,vediCosti=false}:{riepilogo:import('@/lib/preventivi/progressioneVoce').ReturnRiepilogoProgressivo;vediCosti?:boolean}){
 const t=useT();if(riepilogo.totaleCompleto&&!riepilogo.errors.length&&(!vediCosti||!riepilogo.vociCostoAperto&&!riepilogo.costiIndicativi))return null;
 return <div role="status" className="rounded-lg border border-border bg-muted/20 p-3 text-sm text-muted-foreground"><p>{t('Subtotale valorizzato')}: {formatCurrency(riepilogo.subtotaleValorizzato)}</p><p>{riepilogo.vociEconomicheAperte} {t('lavorazioni con importo da definire')} · {riepilogo.indicativeIncluse} {t('importi indicativi inclusi')}</p>{!riepilogo.totaleCompleto&&<p>{t('L’importo non rappresenta il totale definitivo.')}</p>}{vediCosti&&<p>{t('Costi conosciuti')}: {formatCurrency(riepilogo.costiConosciuti)} · {riepilogo.vociCostoAperto} {t('costi da completare')} · {riepilogo.costiIndicativi} {t('costi indicativi inclusi')} · {t('Margine sulle sole voci complete')}: {riepilogo.margineParziale===null?'—':formatCurrency(riepilogo.margineParziale)}</p>}{riepilogo.errors.map(error=><p role="alert" key={error}>{t(error)}</p>)}</div>;
}
