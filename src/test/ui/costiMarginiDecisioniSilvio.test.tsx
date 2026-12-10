import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import AnalisiCostiSilvio from '@/components/computo/AnalisiCostiSilvio';
import CostoDirettoSilvio from '@/components/computo/CostoDirettoSilvio';
import {analisiVuota,risorsaVuota,type AnalisiCosti,type VoceAnalisi} from '@/lib/preventivi/analisiCosti';
import {bozzaVuota,voceVuota} from '@/lib/computo/editorNativo';
import {obiettivoMargine} from '@/lib/preventivi/budgetMargineNetto';
const mock=vi.hoisted(()=>({analisi:null as unknown as AnalisiCosti,versione:0,salva:vi.fn(),aggiorna:vi.fn()}));
vi.mock('@/hooks/useAnalisiCostiPreventivo',()=>({risorseDaTariffaAnalisi:vi.fn(),useAnalisiCostiPreventivo:()=>({...mock,attesa:false})}));
vi.mock('@/components/quotes/ConfrontoConsuntivoCosti',()=>({ConfrontoConsuntivoCosti:():null=>null}));
beforeEach(()=>{mock.analisi=analisiVuota();mock.versione=0;mock.salva.mockReset().mockImplementation(async a=>{mock.analisi=a;mock.versione++;});});afterEach(cleanup);
const voce:VoceAnalisi={id:'row',descrizione:'Posa pavimento bagno',fase:'Bagno',quantita:6,unita:'mq',prezzo:80,vendita:480,costoUnitario:null,inclusa:true};
const bozza={...bozzaVuota(),voci:[{...voceVuota(),id:'row',capitolo:'Bagno',descrizione:voce.descrizione,unita:'mq',quantita:'6',prezzo:'80'}]};
const props={companyId:'demo',draftId:'draft',bozza,puoModificare:true};
it('inserisce il costo unitario e aggiorna costo totale, margine e percentuale senza cambiare vendite',async()=>{
 render(<AnalisiCostiSilvio {...props}/>);
 fireEvent.click(screen.getByRole('button',{name:'Inserisci costo voce 1'}));
 fireEvent.change(screen.getByRole('textbox',{name:'Costo interno della lavorazione'}),{target:{value:'30'}});
 expect(screen.getByRole('region',{name:'Inserisci costo interno'})).toHaveTextContent('180,00');
 fireEvent.click(screen.getByRole('button',{name:'Salva costo'}));
 await waitFor(()=>expect(mock.salva).toHaveBeenCalledOnce());
 expect(mock.salva.mock.calls[0][0].voci.row[0]).toMatchObject({base:'unitaria',quantita:'1',prezzo:'30'});
 expect(screen.getByRole('table',{name:'Costi delle lavorazioni'})).toHaveTextContent('300,00');
 expect(screen.getByRole('table',{name:'Costi delle lavorazioni'})).toHaveTextContent('62,5%');
 expect(bozza.voci[0].prezzo).toBe('80');
});
it('costo totale zero esplicito è noto; il campo vuoto non viene salvato',async()=>{
 render(<CostoDirettoSilvio voce={voce} superata={false} onSave={mock.salva} onClose={vi.fn()}/>);
 expect(screen.getByRole('button',{name:'Salva costo'})).toBeDisabled();
 fireEvent.change(screen.getByRole('combobox',{name:'Base del costo interno'}),{target:{value:'totale'}});
 fireEvent.change(screen.getByRole('textbox',{name:'Costo interno della lavorazione'}),{target:{value:'0'}});
 fireEvent.click(screen.getByRole('button',{name:'Salva costo'}));
 await waitFor(()=>expect(mock.salva).toHaveBeenCalledOnce());expect(mock.salva.mock.calls[0][0][0]).toMatchObject({prezzo:'0',base:'totale'});
});
it('un costo percentuale preesistente viene riproposto come totale, senza moltiplicarlo cento volte',()=>{
 render(<CostoDirettoSilvio voce={{...voce,quantita:1250,unita:'%',costoUnitario:.03}} superata={false} onSave={mock.salva} onClose={vi.fn()}/>);
 expect(screen.getByRole('combobox',{name:'Base del costo interno'})).toHaveValue('totale');
 expect(screen.getByRole('textbox',{name:'Costo interno della lavorazione'})).toHaveValue('37.5');
 expect(screen.getByRole('region',{name:'Inserisci costo interno'})).toHaveTextContent('37,50');
});
it('non salva un costo aperto prima del cambio di azienda o versione',()=>{
 const view=render(<AnalisiCostiSilvio {...props}/>);fireEvent.click(screen.getByRole('button',{name:'Inserisci costo voce 1'}));
 fireEvent.change(screen.getByRole('textbox',{name:'Costo interno della lavorazione'}),{target:{value:'30'}});
 view.rerender(<AnalisiCostiSilvio {...props} companyId="other"/>);
 expect(screen.getByRole('button',{name:'Salva costo'})).toBeDisabled();expect(mock.salva).not.toHaveBeenCalled();
});
it('il limite dell’obiettivo include i costi comuni e distingue margine dal ricarico',()=>{
 mock.analisi={...analisiVuota(),voci:{row:[{...risorsaVuota(),nome:'Costo test',quantita:'1',prezzo:'180',base:'totale'}]},generali:[{...risorsaVuota(),nome:'Costi comuni test',quantita:'1',prezzo:'30',base:'totale'}]};
 render(<AnalisiCostiSilvio {...props}/>);fireEvent.click(screen.getByRole('button',{name:'Obiettivo margine'}));
 fireEvent.change(screen.getByRole('textbox',{name:'Obiettivo margine percentuale'}),{target:{value:'30'}});
 expect(screen.getByText('336,00 €')).toBeInTheDocument();expect(screen.getByText(/Costi entro il limite/)).toHaveTextContent('126,00');
 expect(screen.getByRole('table',{name:'Costi delle lavorazioni'})).toHaveTextContent('56,25%');
});
it('un costo superiore al ricavo mostra un margine negativo',()=>{
 mock.analisi={...analisiVuota(),voci:{row:[{...risorsaVuota(),nome:'Costo test',quantita:'1',prezzo:'600',base:'totale'}]}};
 render(<AnalisiCostiSilvio {...props}/>);const table=screen.getByRole('table',{name:'Costi delle lavorazioni'});
 expect(table).toHaveTextContent('-120,00');expect(table).toHaveTextContent('-25%');
});
it('l’aiuto di Silvio prepara una domanda sulla lavorazione senza esportare costi interni',()=>{
 const preparaDomanda=vi.fn();mock.analisi={...analisiVuota(),voci:{row:[{...risorsaVuota(),nome:'Costo privato',quantita:'1',prezzo:'183.27',base:'totale'}]}};
 render(<AnalisiCostiSilvio {...props} preparaDomanda={preparaDomanda}/>);
 fireEvent.click(screen.getByRole('button',{name:'Chiedi a Silvio'}));
 expect(preparaDomanda).toHaveBeenCalledOnce();const text=preparaDomanda.mock.calls[0][0];
 expect(text).toContain(voce.descrizione);expect(text).not.toContain('183.27');expect(text).not.toContain('Costo privato');expect(mock.salva).not.toHaveBeenCalled();
});
it.each([[480,30,336],[50.01,30,35],[0,30,null],[100,100,null],[100,-1,null],[null,30,null],[100,null,null]] as const)('budget di costo per ricavo %s e margine %s', (revenue,target,expected)=>{
 expect(obiettivoMargine(revenue,target)?.costoMassimo??null).toBe(expected);
});
