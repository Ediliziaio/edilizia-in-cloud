import type {QuoteChatReference} from '../../../supabase/functions/_shared/quoteConversation';
import {useState} from 'react';
import {it,expect,vi,afterEach,beforeEach} from 'vitest';
import {render,screen,fireEvent,cleanup,act} from '@testing-library/react';
import {voceVuota} from '@/lib/computo/editorNativo';
import Abbina from '@/components/computo/AbbinaPrezziComputo';
vi.mock('@/lib/prezzario/queries',()=>({usePrezzarioFonti:()=>({data:[{id:'source',nome:'Basilicata 2026',regione:'Basilicata',anno:2026}],isError:false})}));
const catalogue=vi.hoisted(()=>({refs:[] as QuoteChatReference[]}));
vi.mock('@/lib/preventivi/quoteLocalCatalogue',()=>({readLocalQuoteCatalogue:async()=>({references:catalogue.refs})}));
beforeEach(()=>{Element.prototype.scrollIntoView=vi.fn();catalogue.refs=[{id:'r',sourceId:'source',sourceName:'Basilicata 2026',edition:'2026',code:'E.1',description:'Posa corrugato',unit:'m',price:5}];});
afterEach(cleanup);
it('barra compatta con azioni e nessun elenco duplicato prima della ricerca',async()=>{render(<Abbina companyId="tenant" voci={[]} onChange={vi.fn()} actions={<button>Cerca nei listini</button>}/>);await act(async()=>{await Promise.resolve();});expect(screen.getAllByRole('button',{name:'Cerca nei listini'})).toHaveLength(1);expect(screen.queryByRole('table')).toBeNull();expect(screen.queryByRole('dialog')).toBeNull();});
it('rivede una voce alla volta in finestra e applica soltanto il prezzo scelto',async()=>{
 const row={...voceVuota(),descrizione:'Posa corrugato',unita:'ml',quantita:'85',prezzo:'4.2'};const apply=vi.fn();render(<Abbina companyId="tenant" voci={[row]} onChange={apply}/>);
 fireEvent.click(screen.getByRole('combobox',{name:'Regione prezzi'}));fireEvent.click(await screen.findByRole('option',{name:'Basilicata'}));fireEvent.click(screen.getByRole('combobox',{name:'Edizione prezzi'}));fireEvent.click(await screen.findByRole('option',{name:'2026'}));
 fireEvent.click(screen.getByRole('button',{name:'Abbina prezzi'}));expect(await screen.findByRole('dialog')).toBeTruthy();expect(apply).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:/E.1 · Basilicata/}));fireEvent.click(screen.getByRole('button',{name:'Applica 1 prezzo scelto'}));
 expect(apply.mock.calls[0][0][0]).toMatchObject({quantita:'85',prezzo:'5'});expect(screen.queryByRole('dialog')).toBeNull();
});

it('mantiene fonte e regione quando si passa a Economia e si torna al computo',async()=>{
 function Editor(){
  const [fase,setFase]=useState(true),[scelta,onScelta]=useState({mode:'regional',region:'',source:''});
  return <><button onClick={()=>setFase(v=>!v)}>Cambia fase</button>{fase&&<Abbina companyId="tenant" voci={[]} onChange={vi.fn()} scelta={scelta} onScelta={onScelta}/>}</>;
 }
 render(<Editor/>);
 fireEvent.click(screen.getByRole('combobox',{name:'Regione prezzi'}));fireEvent.click(await screen.findByRole('option',{name:'Basilicata'}));
 fireEvent.click(screen.getByRole('combobox',{name:'Edizione prezzi'}));fireEvent.click(await screen.findByRole('option',{name:'2026'}));
 fireEvent.click(screen.getByRole('button',{name:'Cambia fase'}));fireEvent.click(screen.getByRole('button',{name:'Cambia fase'}));
 expect(screen.getByRole('combobox',{name:'Regione prezzi'})).toHaveTextContent('Basilicata');
 expect(screen.getByRole('combobox',{name:'Edizione prezzi'})).toHaveTextContent('2026');
 await act(async()=>{await Promise.resolve();});
});

it('non mostra caditoie tra i prezzi del comando tapparella anche se il lettore le restituisce',async()=>{
 catalogue.refs=[{id:'wrong',sourceId:'source',sourceName:'Basilicata 2026',edition:'2026',code:'B.15.057.01',description:'Caditoia in pietra',unit:'cad',price:193.69}];
 render(<Abbina companyId="tenant" voci={[{...voceVuota(),descrizione:'Punto x apertura tapparelle',unita:'cad',quantita:'10',prezzo:'35'}]} onChange={vi.fn()}/>);
 fireEvent.click(screen.getByRole('combobox',{name:'Regione prezzi'}));fireEvent.click(await screen.findByRole('option',{name:'Basilicata'}));
 fireEvent.click(screen.getByRole('combobox',{name:'Edizione prezzi'}));fireEvent.click(await screen.findByRole('option',{name:'2026'}));
 fireEvent.click(screen.getByRole('button',{name:'Abbina prezzi'}));expect(await screen.findByRole('dialog')).toBeTruthy();
 expect(screen.queryByText('Caditoia in pietra')).not.toBeInTheDocument();expect(screen.getByText('Quale intervento sulla tapparella?')).toBeInTheDocument();
});
it('filtra le voci da chiarire e non lascia un risultato nascosto attivo dopo la ricerca',async()=>{
 const rows=[{...voceVuota(),descrizione:'Posa corrugato',unita:'ml',quantita:'5',capitolo:'Sala'},{...voceVuota(),descrizione:'Cassetta derivazione',unita:'',quantita:'2',capitolo:'Cucina'}];
 const search=vi.fn();render(<Abbina companyId="tenant" voci={rows} onChange={vi.fn()} onSearchCatalogue={search} scelta={{mode:'regional',region:'Basilicata',source:'source'}}/>);
 await act(async()=>{await Promise.resolve();});fireEvent.click(screen.getByRole('button',{name:'Abbina prezzi'}));await screen.findByRole('dialog');
 fireEvent.click(screen.getByRole('button',{name:'Da chiarire 1'}));
 expect(screen.getByText('Conferma l’unità di misura')).toBeInTheDocument();
 fireEvent.change(screen.getByRole('textbox',{name:'Cerca lavorazione negli abbinamenti'}),{target:{value:'Camera inesistente'}});
 expect(screen.getByRole('status')).toHaveTextContent('Nessuna lavorazione con questi filtri');
 fireEvent.change(screen.getByRole('textbox',{name:'Cerca lavorazione negli abbinamenti'}),{target:{value:'Cucina'}});
 fireEvent.click(screen.getByRole('button',{name:'Cerca nel listino'}));expect(search).toHaveBeenCalledWith(rows[1]);
});
it('passa a Silvio la lavorazione ambigua senza applicare prezzi',async()=>{
 const row={...voceVuota(),descrizione:'Punto x apertura tapparelle',unita:'cad',quantita:'10',prezzo:'35'},ask=vi.fn(),apply=vi.fn();
 render(<Abbina companyId="tenant" voci={[row]} onChange={apply} onAskAI={ask}/>);
 fireEvent.click(screen.getByRole('combobox',{name:'Regione prezzi'}));fireEvent.click(await screen.findByRole('option',{name:'Basilicata'}));
 fireEvent.click(screen.getByRole('combobox',{name:'Edizione prezzi'}));fireEvent.click(await screen.findByRole('option',{name:'2026'}));
 fireEvent.click(screen.getByRole('button',{name:'Abbina prezzi'}));await screen.findByRole('dialog');
 fireEvent.click(screen.getByRole('button',{name:'Chiarisci con Silvio'}));expect(ask).toHaveBeenCalledWith(row,expect.any(Array));expect(apply).not.toHaveBeenCalled();
});
