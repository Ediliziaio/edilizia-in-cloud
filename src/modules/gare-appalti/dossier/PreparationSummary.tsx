import { CheckCircle2,ArrowRight,FileSearch } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';

export function PreparationSummary({sourceCount,proposalCount,draftCount,loading,unavailable=false,reviewed=false,incompleteDrafts=false,incompleteDgue=false,dgueUrl,portalChecks=0,onProposals,onDetails,base}:{sourceCount:number;proposalCount:number;draftCount:number;loading:boolean;unavailable?:boolean;reviewed?:boolean;incompleteDrafts?:boolean;incompleteDgue?:boolean;dgueUrl?:string;portalChecks?:number;onProposals:()=>void;onDetails:()=>void;base:string}){
 const hasProposals=!reviewed&&proposalCount>0;
 const target=incompleteDrafts?'moduli':incompleteDgue?'dgue':draftCount?'revisiona':'moduli';
 const nextUrl=target==='revisiona'?`${base}?tab=panoramica&fase_lavoro=revisiona`:target==='dgue'&&dgueUrl?dgueUrl:`${base}?tab=panoramica&fase_lavoro=prepara&prepara_vista=${target}`;
 const title=unavailable?'Le proposte non sono disponibili':loading?'Recupero le proposte…':hasProposals?`Rivedi ${proposalCount} ${proposalCount===1?'proposta':'proposte'} per questa gara`:incompleteDrafts?'Completa i moduli':incompleteDgue?'Completa il DGUE':draftCount?'Le bozze sono pronte da leggere':'Prepara i documenti';
 return <div className="ga-preparation-summary">
  <div className="ga-preparation-finished"><CheckCircle2 size={17}/><span>{reviewed?'Analisi revisionata':'Analisi salvata'}</span><small>{sourceCount} originali acquisiti</small></div>
  <h3>{title}</h3>
  <p>{unavailable?'Ricarica le proposte per riprendere la revisione.':hasProposals?'Seleziona le proposte confermate dalle fonti. Puoi escludere le altre.':incompleteDrafts?'Riprendi i campi mancanti nelle bozze salvate.':incompleteDgue?'Riprendi il questionario dell’operatore e controlla le risposte mancanti.':draftCount?'Controlla i documenti e consegnali al revisore.':'Riusa i dati dell’impresa nei moduli e prepara un DGUE per ogni operatore.'}</p>
  {portalChecks>0&&<p className="ga-preparation-portal-note">{portalChecks===1?'Compatibilità del DGUE':'Compatibilità dei DGUE'} con il portale ancora da verificare in revisione.</p>}
  <div className="ga-preparation-summary-actions">{hasProposals||loading||unavailable?<Button disabled={loading||unavailable} onClick={onProposals}>Rivedi proposte<ArrowRight size={15}/></Button>:<Button asChild><Link to={nextUrl}>{target==='revisiona'?'Apri revisione':target==='dgue'?'Riprendi DGUE':'Compila i moduli'}<ArrowRight size={15}/></Link></Button>}<button type="button" className="ga-text-action" onClick={onDetails}><FileSearch size={14}/>Fonti e dettagli dell’analisi</button></div>
  <small className="ga-preparation-scope-note">Bozze da verificare. Firma e invio si gestiscono separatamente.</small>
 </div>;
}
