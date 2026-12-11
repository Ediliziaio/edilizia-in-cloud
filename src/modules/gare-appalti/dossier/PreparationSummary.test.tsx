import { cleanup,fireEvent,render,screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach,expect,it,vi } from 'vitest';
import { PreparationSummary } from './PreparationSummary';

afterEach(cleanup);
function setup(props={}){
 const onProposals=vi.fn(),onDetails=vi.fn();
 render(<MemoryRouter><PreparationSummary sourceCount={7} proposalCount={4} draftCount={0} loading={false} base="/azienda/gare/partecipazioni/prova" onProposals={onProposals} onDetails={onDetails} {...props}/></MemoryRouter>);
 return {onProposals,onDetails};
}
it('propone una sola prossima azione e lascia fonti e dettagli disponibili su richiesta',()=>{
 const callbacks=setup();
 expect(screen.getByRole('heading',{name:'Rivedi 4 proposte per questa gara'})).toBeVisible();
 expect(screen.queryByRole('link',{name:'Compila i moduli'})).not.toBeInTheDocument();
 expect(screen.queryByText('7/7')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Rivedi proposte'}));
 expect(callbacks.onProposals).toHaveBeenCalledOnce();
 fireEvent.click(screen.getByRole('button',{name:'Fonti e dettagli dell’analisi'}));
 expect(callbacks.onDetails).toHaveBeenCalledOnce();
});
it('conduce ai moduli quando non restano proposte e alla revisione quando esistono bozze',()=>{
 setup({proposalCount:0});
 expect(screen.getByRole('link',{name:'Compila i moduli'})).toHaveAttribute('href','/azienda/gare/partecipazioni/prova?tab=panoramica&fase_lavoro=prepara&prepara_vista=moduli');
 cleanup();setup({proposalCount:0,draftCount:2});
 expect(screen.getByRole('link',{name:'Apri revisione'})).toHaveAttribute('href','/azienda/gare/partecipazioni/prova?tab=panoramica&fase_lavoro=revisiona');
});
it('attende le proposte prima di suggerire il passaggio successivo',()=>{
 setup({proposalCount:0,loading:true});
 expect(screen.getByRole('button',{name:'Rivedi proposte'})).toBeDisabled();
 expect(screen.queryByRole('link',{name:'Compila i moduli'})).not.toBeInTheDocument();
});
it('dopo la revisione non ripropone di accettare i suggerimenti esclusi e rimanda ai moduli incompleti',()=>{
 setup({reviewed:true,proposalCount:2,draftCount:4,incompleteDrafts:true});
 expect(screen.getByText('Analisi revisionata')).toBeVisible();
 expect(screen.queryByRole('button',{name:'Rivedi proposte'})).not.toBeInTheDocument();
 expect(screen.getByRole('link',{name:'Compila i moduli'})).toHaveAttribute('href','/azienda/gare/partecipazioni/prova?tab=panoramica&fase_lavoro=prepara&prepara_vista=moduli');
 expect(screen.queryByRole('link',{name:'Apri revisione'})).not.toBeInTheDocument();
});
