import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VerificaVariazioniPos } from '../../../supabase/functions/_shared/posVariazioni';
const m=vi.hoisted(()=>({companyId:'az-1',legge:true,readonly:false,chiama:vi.fn()}));
vi.mock('@/hooks/useEffectiveCompanyId',()=>({useEffectiveCompanyId:()=>m.companyId}));
vi.mock('@/hooks/usePermissions',()=>({usePermissions:()=>({canViewSicurezzaCantiere:m.legge,isAdmin:false,solaLettura:m.readonly})}));
vi.mock('@/hooks/usePos',()=>({chiamaServerPos:m.chiama}));
import { VariazioniFontiPos, type VariazioniFontiPosProps } from '@/components/sicurezza/pos/VariazioniFontiPos';
const risposta=(stato:VerificaVariazioniPos['stato']='da_riesaminare'):VerificaVariazioniPos=>({stato,revisione_base:1,emesso_il:'2026-12-01',controllato_il:'2026-12-02',voci:stato==='da_riesaminare'?[{id:'organico',titolo:'Lavoratori e assegnazioni',sezioni:['Lavoratori','Formazione']}]:[]});
function monta(extra: Partial<VariazioniFontiPosProps>={}) {const client=new QueryClient({defaultOptions:{queries:{retry:false}}});const onRiesamina=vi.fn();const props={companyId:'az-1',posId:'pos-1',revisione:1,approvato:true,puoScrivere:true,occupato:false,onRiesamina,...extra};const view=render(<QueryClientProvider client={client}><VariazioniFontiPos {...props}/></QueryClientProvider>);return {client,onRiesamina,view,props};}
beforeEach(()=>{m.companyId='az-1';m.legge=true;m.readonly=false;m.chiama.mockReset().mockResolvedValue(risposta());});
afterEach(()=>cleanup());
describe('Avviso fonti POS e revisione esplicita',()=>{
 it('legge senza scrivere e propone soltanto l’apertura della revisione',async()=>{const l=monta();await screen.findByText('Dati del cantiere da riesaminare (1)');expect(l.onRiesamina).not.toHaveBeenCalled();fireEvent.click(screen.getByText('Prepara nuova revisione'));expect(l.onRiesamina).toHaveBeenCalledWith('Lavoratori e assegnazioni');expect(m.chiama).toHaveBeenCalledExactlyOnceWith({azione:'verifica_variazioni',company_id:'az-1',pos_id:'pos-1'});});
 it('nelle bozze porta al confronto; non aggiorna direttamente i campi',async()=>{const l=monta({approvato:false});fireEvent.click(await screen.findByText('Confronta con la bozza'));expect(l.onRiesamina).toHaveBeenCalledOnce();});
 it('in sola lettura mostra l’avviso ma non consente revisioni',async()=>{m.readonly=true;monta();await screen.findByText('Dati del cantiere da riesaminare (1)');expect(screen.queryByRole('button',{name:'Prepara nuova revisione'})).toBeNull();});
 it('non legge per un altro tenant o dopo revoca dei permessi',()=>{m.companyId='altra';const l=monta();expect(m.chiama).not.toHaveBeenCalled();l.view.unmount();m.companyId='az-1';m.legge=false;monta();expect(m.chiama).not.toHaveBeenCalled();});
 it('baseline assente e risposta malformata non diventano stato verde',async()=>{m.chiama.mockResolvedValue(risposta('non_verificabile'));const l=monta();await screen.findByText(/Variazioni non confrontabili/);expect(screen.queryByText(/Nessuna variazione/)).toBeNull();l.view.unmount();m.chiama.mockResolvedValue({lettura:null});monta();await screen.findByRole('alert');expect(screen.queryByText(/Nessuna variazione/)).toBeNull();});
 it('un errore di refresh sostituisce il precedente risultato verde e consente retry nei dettagli',async()=>{m.chiama.mockResolvedValue(risposta('nessuna_variazione'));const l=monta();await screen.findByText(/Nessuna variazione/);m.chiama.mockRejectedValue(new Error('offline'));await l.client.invalidateQueries({queryKey:['pos-variazioni-fonti']});const errore=await screen.findByRole('alert');expect(errore).toHaveTextContent('Controllo delle variazioni non disponibile.');expect(screen.queryByText(/Nessuna variazione/)).toBeNull();expect(errore.closest('details')).not.toHaveAttribute('open');expect(screen.getByText('Riprova')).not.toBeVisible();fireEvent.click(errore.closest('summary')!);expect(screen.getByRole('button',{name:'Riprova'})).toBeVisible();m.chiama.mockResolvedValue(risposta());fireEvent.click(screen.getByRole('button',{name:'Riprova'}));await screen.findByText('Dati del cantiere da riesaminare (1)');});
 it('il sommario nativo è raggiungibile da tastiera e apre il retry senza altre chiamate',async()=>{
  m.chiama.mockRejectedValue(new Error('offline'));monta();
  const errore=await screen.findByRole('alert');const sommario=errore.closest('summary')!;
  sommario.focus();expect(sommario).toHaveFocus();expect(errore).toBeVisible();
  // JSDOM does not synthesize the native Enter/Space default action; detail 0 is keyboard activation.
  fireEvent.click(sommario,{detail:0});
  expect(sommario.closest('details')).toHaveAttribute('open');
  expect(screen.getByRole('button',{name:'Riprova'})).toBeVisible();
  expect(m.chiama).toHaveBeenCalledOnce();
  fireEvent.click(sommario,{detail:0});expect(sommario.closest('details')).not.toHaveAttribute('open');
  expect(errore).toBeVisible();expect(screen.getByText('Riprova')).not.toBeVisible();
 });
 it('il caricamento resta uno stato discreto e non anticipa un esito positivo',()=>{
  m.chiama.mockReturnValue(new Promise(()=>{}));monta();
  const stato=screen.getByRole('status');expect(stato.tagName).toBe('SPAN');
  expect(stato).toHaveTextContent('Controllo delle fonti del POS…');
  expect(screen.queryByRole('alert')).toBeNull();expect(screen.queryByText(/Nessuna variazione/)).toBeNull();
 });
 it('cambio azienda nasconde immediatamente l’esito in cache',async()=>{const l=monta();await screen.findByText('Dati del cantiere da riesaminare (1)');m.companyId='altra';l.view.rerender(<QueryClientProvider client={l.client}><VariazioniFontiPos {...l.props}/></QueryClientProvider>);expect(screen.queryByText(/da riesaminare/)).toBeNull();await waitFor(()=>expect(m.chiama).toHaveBeenCalledOnce());});
});
