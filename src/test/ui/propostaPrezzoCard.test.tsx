import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import Card from '@/components/computo/PropostaPrezzoCard';
afterEach(cleanup);
const reference={id:'ref',sourceId:'source',sourceName:'Basilicata 2026',code:'D3.04.003.03',description:'Quadro elettrico IP 30 a incasso. Fornitura e posa di armadio completo di accessori. — 600 x 600 mm (72 mod. DIN)',unit:'cad',price:534.01};
it('mostra caratteristiche compatte e il testo completo una volta sola su richiesta',()=>{
 render(<Card reference={reference} issues={['Unità delle dimensioni da confermare']} chosen={false} stale={false} onSelect={vi.fn()}/>);
 expect(screen.getByText('72 moduli')).toBeInTheDocument();expect(screen.getByText('600 × 600 mm')).toBeInTheDocument();
 expect(screen.queryByText(reference.description)).not.toBeInTheDocument();expect(screen.queryByRole('button',{name:/Scegli D3/})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Descrizione e differenze'}));expect(screen.getAllByText(reference.description)).toHaveLength(1);expect(screen.getByText('Unità delle dimensioni da confermare')).toBeInTheDocument();
});
it('una proposta compatibile resta selezionabile e una revisione superata resta protetta',()=>{
 const select=vi.fn(),view=render(<Card reference={reference} issues={[]} chosen={false} stale={false} onSelect={select}/>);
 fireEvent.click(screen.getByRole('button',{name:/Scegli D3/}));expect(select).toHaveBeenCalledOnce();
 view.rerender(<Card reference={reference} issues={[]} chosen={false} stale onSelect={select}/>);expect(screen.getByRole('button',{name:/Scegli D3/})).toBeDisabled();
});
