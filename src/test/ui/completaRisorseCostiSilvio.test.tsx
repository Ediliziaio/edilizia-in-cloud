import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import Editor from '@/components/computo/CompletaRisorseCostiSilvio';
import {analisiVuota,analizzaPreventivo,risorsaVuota,soldi,type VoceAnalisi} from '@/lib/preventivi/analisiCosti';
afterEach(cleanup);
const voce:VoceAnalisi={id:'voce',descrizione:'Punti luce',fase:'Sala',quantita:20,unita:'cad',prezzo:35,vendita:700,costoUnitario:null,inclusa:true};
it('completa materiali e ore, calcola i costi e salva soltanto alla conferma',async()=>{
 const risorse=[{...risorsaVuota('materiale'),nome:'Cavi',quantita:'',prezzo:''},{...risorsaVuota('manodopera'),nome:'Elettricista',quantita:'',prezzo:''}];
 const original=structuredClone(risorse),save=vi.fn().mockResolvedValue(undefined);
 render(<Editor voce={voce} risorse={risorse} onSave={save} onClose={vi.fn()}/>);
 fireEvent.change(screen.getByRole('textbox',{name:'Quantità risorsa 1'}),{target:{value:'30'}});
 fireEvent.change(screen.getByRole('textbox',{name:'Costo risorsa 1'}),{target:{value:'1,50'}});
 fireEvent.change(screen.getByRole('textbox',{name:'Quantità risorsa 2'}),{target:{value:'8'}});
 fireEvent.change(screen.getByRole('textbox',{name:'Costo risorsa 2'}),{target:{value:'25'}});
 expect(screen.getByText(/Costo risorse totale/)).toHaveTextContent('245,00');expect(save).not.toHaveBeenCalled();expect(risorse).toEqual(original);
 fireEvent.click(screen.getByRole('button',{name:'Salva costi'}));await waitFor(()=>expect(save).toHaveBeenCalledOnce());
 const a=analisiVuota();a.voci[voce.id]=save.mock.calls[0][0];const c=analizzaPreventivo(a,[voce],700);
 expect(soldi(c.costo)).toBe(245);expect(soldi(c.margine!)).toBe(455);expect(c.percentuale).toBe(65);
});
it('distingue costo totale da costo per unità, fattori e percentuali',()=>{
 const r={...risorsaVuota('manodopera'),nome:'Posatore',quantita:'0,5',prezzo:'30',fattore:'2',base:'unitaria' as const};
 render(<Editor voce={voce} risorse={[r]} onSave={vi.fn()} onClose={vi.fn()}/>);
 expect(screen.getByText(/Costo risorse totale/)).toHaveTextContent('600,00');
 fireEvent.click(screen.getByText(/Base di calcolo/));
 fireEvent.change(screen.getByRole('combobox',{name:'Base risorsa 1'}),{target:{value:'totale'}});
 expect(screen.getByText(/Costo risorse totale/)).toHaveTextContent('30,00');
});
it('un costo vuoto resta sconosciuto, lo zero esplicito è ammesso e un numero invalido blocca il salvataggio',()=>{
 render(<Editor voce={voce} risorse={[{...risorsaVuota(),nome:'Materiali',prezzo:''}]} onSave={vi.fn()} onClose={vi.fn()}/>);
 expect(screen.getByText(/Costo risorse parziale/)).toHaveTextContent('—');
 fireEvent.change(screen.getByRole('textbox',{name:'Costo risorsa 1'}),{target:{value:'0'}});
 expect(screen.getByText(/Costo risorse totale/)).toHaveTextContent('0,00');
 fireEvent.change(screen.getByRole('textbox',{name:'Costo risorsa 1'}),{target:{value:'-20'}});
 expect(screen.getByRole('button',{name:'Salva costi'})).toBeDisabled();expect(screen.getByRole('alert')).toHaveTextContent('numeri positivi o zero');
});
it('mantiene i dati inseriti dopo un errore e blocca una versione superata',async()=>{
 const props={voce,risorse:[{...risorsaVuota(),nome:'Materiali'}],onSave:vi.fn().mockRejectedValue(new Error('Errore di rete')),onClose:vi.fn()};
 const view=render(<Editor {...props}/>);fireEvent.change(screen.getByRole('textbox',{name:'Costo risorsa 1'}),{target:{value:'12'}});fireEvent.click(screen.getByRole('button',{name:'Salva costi'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('Errore di rete');expect(screen.getByRole('textbox',{name:'Costo risorsa 1'})).toHaveValue('12');
 view.rerender(<Editor {...props} superata/>);expect(screen.getByRole('button',{name:'Salva costi'})).toBeDisabled();
});
