import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { categorieCosto, type RisorsaCosto, type VoceAnalisi } from '@/lib/preventivi/analisiCosti';
import type { GeneratoreComposizioneCosti } from '@/lib/preventivi/composizioneCostiSilvio';

type Props = {
  voce: VoceAnalisi; genera?: GeneratoreComposizioneCosti; onApplica: (risorse: RisorsaCosto[]) => void | Promise<void>; busy?: boolean;
};
export default function PropostaComposizioneSilvio(props: Props) {
  return <PropostaComposizione key={JSON.stringify(props.voce)} {...props} />;
}
function PropostaComposizione({ voce, genera, onApplica, busy = false }: Props) {
  const [risorse, setRisorse] = useState<RisorsaCosto[]>([]);
  const [attesa, setAttesa] = useState(false);
  const [errore, setErrore] = useState('');
  const [applicando,setApplicando]=useState(false);
  const [escluse, setEscluse] = useState<Set<string>>(() => new Set());
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function proponi() {
    if (!genera || busy || attesa) return;
    const ctrl = new AbortController(); controller.current?.abort(); controller.current = ctrl;
    setAttesa(true); setErrore(''); setRisorse([]); setEscluse(new Set());
    try { const next = await genera(voce, ctrl.signal); if (!ctrl.signal.aborted) {setRisorse(next);setEscluse(new Set(next.filter(r=>r.tipo==='nolo').map(r=>r.id)));} }
    catch (e) { if (!ctrl.signal.aborted) setErrore(e instanceof Error ? e.message : 'Proposta non disponibile.'); }
    finally { if (!ctrl.signal.aborted) setAttesa(false); }
  }
  const scelte = risorse.filter(r => !escluse.has(r.id));
  async function applica(){
    if(!scelte.length||busy||applicando)return;
    setApplicando(true);setErrore('');
    try{const operation=onApplica(scelte);if(operation)await operation;setRisorse([]);}
    catch(e){setErrore(e instanceof Error?e.message:'Struttura non salvata. Riprova.');}
    finally{setApplicando(false);}
  }
  return <div className="space-y-2 text-sm">
    <p className="line-clamp-2 text-xs font-medium text-slate-700" title={voce.descrizione}>{voce.descrizione.trim().split('\n')[0]}</p>
    {!risorse.length && <Button size="sm" variant="outline" disabled={!genera || busy || attesa} onClick={() => void proponi()}>{attesa ? 'Silvio prepara le risorse…' : 'Scomponi con Silvio'}</Button>}
    {errore && <p role="alert" className="text-destructive">{errore}</p>}
    {risorse.length > 0 && <div className="space-y-2 rounded-md border p-3">
      <p className="text-xs text-muted-foreground">Scegli le risorse pertinenti, escludendo eventuali doppioni. Quantità e costi da compilare.</p>
      {risorse.some(r=>r.tipo==='nolo')&&<p className="text-xs text-amber-800">Mezzi e noli da confermare: selezionali soltanto se necessari per questa lavorazione.</p>}
      <ul className="max-h-[28dvh] space-y-1 overflow-y-auto overscroll-contain">{risorse.map(r => <li key={r.id}><label className="flex items-start gap-2 py-1"><input type="checkbox" className="mt-1 shrink-0" checked={!escluse.has(r.id)} disabled={busy||applicando} onChange={event => {
        const checked = event.target.checked;
        setEscluse(previous => { const next = new Set(previous); if (checked) next.delete(r.id); else next.add(r.id); return next; });
      }} /><span>{r.nome} <span className="text-xs text-muted-foreground">· {categorieCosto[r.tipo]}</span></span></label></li>)}</ul>
      <Button size="sm" disabled={busy || applicando || scelte.length === 0} onClick={() => void applica()}>{applicando?'Salvataggio…':'Usa questa struttura'}</Button>
      <Button size="sm" variant="ghost" disabled={!genera || busy || attesa || applicando} onClick={() => void proponi()}>Rigenera</Button>
      <Button size="sm" variant="ghost" disabled={busy||applicando} onClick={() => setRisorse([])}>Annulla</Button>
    </div>}
  </div>;
}
