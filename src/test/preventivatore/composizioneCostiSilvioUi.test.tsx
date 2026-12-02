import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import PropostaComposizioneSilvio from '@/components/quotes/PropostaComposizioneSilvio';
import { risorsaVuota, type VoceAnalisi } from '@/lib/preventivi/analisiCosti';
const voce = { id: 'a', descrizione: 'Posa pavimenti' } as VoceAnalisi;
describe('conferma composizione costi', () => {
  it('un mezzo proposto dall’AI richiede una selezione esplicita',async()=>{
    const r={...risorsaVuota('nolo'),nome:'Betoniera'},applica=vi.fn();
    render(<PropostaComposizioneSilvio voce={voce} genera={async()=>[r]} onApplica={applica}/>);
    fireEvent.click(screen.getByRole('button',{name:'Scomponi con Silvio'}));
    const box=await screen.findByRole('checkbox',{name:'Betoniera · Mezzi e noli'});
    expect(box).not.toBeChecked();expect(screen.getByRole('button',{name:'Usa questa struttura'})).toBeDisabled();
    fireEvent.click(box);fireEvent.click(screen.getByRole('button',{name:'Usa questa struttura'}));expect(applica).toHaveBeenCalledWith([r]);
  });
  it('conserva proposta e selezione quando il salvataggio fallisce',async()=>{
    const r={...risorsaVuota('manodopera'),nome:'Elettricista'};
    const salva=vi.fn().mockRejectedValueOnce(new Error('Salvataggio locale non riuscito')).mockResolvedValueOnce(undefined);
    render(<PropostaComposizioneSilvio voce={voce} genera={async()=>[r]} onApplica={salva}/>);
    fireEvent.click(screen.getByRole('button',{name:'Scomponi con Silvio'}));await screen.findByText('Elettricista');
    fireEvent.click(screen.getByRole('button',{name:'Usa questa struttura'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('Salvataggio locale non riuscito');
    expect(screen.getByRole('checkbox',{name:'Elettricista · Manodopera'})).toBeChecked();
    fireEvent.click(screen.getByRole('button',{name:'Usa questa struttura'}));await waitFor(()=>expect(screen.queryByText('Elettricista')).not.toBeInTheDocument());
    expect(salva).toHaveBeenCalledTimes(2);
  });
  it('non modifica nulla alla generazione e applica solo dopo conferma esplicita', async () => {
    const risorse = [{ ...risorsaVuota('materiale'), nome: 'Collante', quantita: '', prezzo: '' }];
    const genera = vi.fn(async () => risorse), applica = vi.fn();
    render(<PropostaComposizioneSilvio voce={voce} genera={genera} onApplica={applica} />);
    fireEvent.click(screen.getByRole('button', { name: 'Scomponi con Silvio' }));
    await screen.findByText('Collante');
    expect(applica).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Usa questa struttura' }));
    expect(applica).toHaveBeenCalledWith(risorse);
    expect(screen.queryByText('Collante')).not.toBeInTheDocument();
  });
  it('annulla la richiesta quando cambia la lavorazione e non mostra la risposta tardiva', async () => {
    let signal: AbortSignal | undefined;
    let resolve!: (value: ReturnType<typeof risorsaVuota>[]) => void;
    const genera = vi.fn((_voce: VoceAnalisi, s: AbortSignal) => { signal = s; return new Promise<ReturnType<typeof risorsaVuota>[]>(r => { resolve = r; }); });
    const applica = vi.fn();
    const view = render(<PropostaComposizioneSilvio voce={voce} genera={genera} onApplica={applica} />);
    fireEvent.click(screen.getByRole('button', { name: 'Scomponi con Silvio' }));
    view.rerender(<PropostaComposizioneSilvio voce={{ ...voce, id: 'b' }} genera={genera} onApplica={applica} />);
    expect(signal?.aborted).toBe(true);
    resolve([{ ...risorsaVuota('materiale'), nome: 'Risposta vecchia' }]);
    await waitFor(() => expect(screen.queryByText('Risposta vecchia')).not.toBeInTheDocument());
    expect(applica).not.toHaveBeenCalled();
  });
  it('blocca chiamata senza provider e durante conflitti del contesto', () => {
    const applica = vi.fn();
    const view = render(<PropostaComposizioneSilvio voce={voce} onApplica={applica} />);
    expect(screen.getByRole('button', { name: 'Scomponi con Silvio' })).toBeDisabled();
    view.rerender(<PropostaComposizioneSilvio voce={voce} onApplica={applica} genera={vi.fn()} busy />);
    expect(screen.getByRole('button', { name: 'Scomponi con Silvio' })).toBeDisabled();
  });
  it('applica soltanto le risorse selezionate e blocca la conferma senza selezione', async () => {
    const risorse = [
      { ...risorsaVuota('materiale'), nome: 'Collante', quantita: '', prezzo: '' },
      { ...risorsaVuota('manodopera'), nome: 'Posatore', quantita: '', prezzo: '' },
    ];
    const applica = vi.fn();
    render(<PropostaComposizioneSilvio voce={voce} genera={async () => risorse} onApplica={applica} />);
    fireEvent.click(screen.getByRole('button', { name: 'Scomponi con Silvio' }));
    const collante = await screen.findByRole('checkbox', { name: 'Collante · Materiali' });
    const posatore = screen.getByRole('checkbox', { name: 'Posatore · Manodopera' });
    expect(collante).toBeChecked(); expect(posatore).toBeChecked();
    fireEvent.click(collante); fireEvent.click(posatore);
    expect(screen.getByRole('button', { name: 'Usa questa struttura' })).toBeDisabled();
    expect(applica).not.toHaveBeenCalled();
    fireEvent.click(posatore);
    fireEvent.click(screen.getByRole('button', { name: 'Usa questa struttura' }));
    expect(applica).toHaveBeenCalledWith([risorse[1]]);
  });
});
