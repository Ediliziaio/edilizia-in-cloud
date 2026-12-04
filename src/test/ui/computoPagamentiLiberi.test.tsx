import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import ComputoEconomia from '@/components/computo/ComputoEconomia';
import { bozzaVuota, voceVuota, type BozzaComputo } from '@/lib/computo/editorNativo';
import { pianiPredefiniti } from '@/lib/computo/economiaComputo';
afterEach(cleanup);
it('edita importi in euro e condizioni visibili senza richiedere acconti alla firma',()=>{
 function Scenario(){
  const [b,setB]=useState<BozzaComputo>(()=>({...bozzaVuota(),ivaModalita:'applicata',ivaAliquota:'22',voci:[{...voceVuota(),descrizione:'Bagno',unita:'corpo',quantita:'1',prezzo:'4000'}],pianoPagamenti:{ritenuta:{percentuale:'',su:'sal',svincolo:'collaudo',mesi:12},rate:pianiPredefiniti(20)[0].rate().slice(0,2).map((r,i)=>({...r,base:'importo',importo:i?'2880':'2000',evento:'accordo',condizione:'Dopo i lavori'}))}}));
  return <ComputoEconomia bozza={b} totale={4000} onChange={patch=>setB(x=>({...x,...patch}))}/>;
 }
 render(<Scenario/>);
 expect(screen.getByLabelText('Condizioni di pagamento concordate')).toBeVisible();
 const first=screen.getByRole('textbox',{name:'Importo concordato della rata 1'});
 fireEvent.change(first,{target:{value:'1000'}});
 expect(screen.getByRole('alert')).toHaveTextContent('Gli importi del piano');
 fireEvent.change(screen.getByRole('textbox',{name:'Importo concordato della rata 2'}),{target:{value:'3880'}});
 expect(screen.queryByRole('alert')).toBeNull();
 fireEvent.change(screen.getByLabelText('Condizioni di pagamento concordate'),{target:{value:'Nessun anticipo alla firma'}});
 expect(screen.getByLabelText('Condizioni di pagamento concordate')).toHaveValue('Nessun anticipo alla firma');
});
