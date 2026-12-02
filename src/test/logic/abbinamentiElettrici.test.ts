import {expect,it} from 'vitest';
import {voceVuota} from '@/lib/computo/editorNativo';
import {propostaAbbinamento,problemiAbbinamento,applicaAbbinamentiPrezzi} from '@/lib/computo/abbinaPrezzi';
import {catalogueQueries,rankCatalogueReferences} from '../../../supabase/functions/_shared/quoteCatalogue';
const ref={id:'reference',sourceId:'basilicata',sourceName:'Basilicata 2026',edition:'2026',code:'B.15.057.01',description:'Caditoia, concava a tre deflussi, in pietra calcarea di Latronico, fornita e posta in opera. — dimensioni cm 60×30×8',unit:'cad',price:193.69};
it.each(['Punto x apertura tapparelle (cadauno)','Punti luce (cadauno)','Punti presa (cadauno)','Punto TERMOSTATO (cadauno)','Cassetta x Q.E. (40×70)(72 mod.)','Punto citofono'])('non propone né applica una caditoia a %s',descrizione=>{
 const v={...voceVuota(),descrizione,unita:'cad',quantita:'10',prezzo:'35'};
 expect(problemiAbbinamento(v,ref)).toContain('oggetto elettrico diverso dalla lavorazione richiesta');
 expect(rankCatalogueReferences([ref],[propostaAbbinamento(v)])).toEqual([]);
 expect(()=>applicaAbbinamentiPrezzi([v],[v],new Map([[v.id,ref]]))).toThrow('incompatibile');
});
it('termostato della caldaia e comando ambiente non sono lo stesso oggetto',()=>{
 const v={...voceVuota(),descrizione:'Punto termostato',unita:'cad'};
 expect(problemiAbbinamento(v,{...ref,description:'Fornitura e posa bollitore con termostato e termometro'})).toContain('oggetto elettrico diverso dalla lavorazione richiesta');
});
it('un termostato accessorio di deumidificatore non prezza un punto termostato',()=>{
 const v={...voceVuota(),descrizione:'Punto termostato',unita:'cad'};
 const r={...ref,code:'LOM261.MM.10.100.0020.d',price:86.65,description:'Deumidificatori fissi o mobili da ambiente per applicazioni industriali e commerciali, composti da compressore, quadro di comando e controllo; umidostato on/off a bordo; termostato di sbrinamento. - aumento di prezzo per sbrinamento a gas caldo'};
 expect(problemiAbbinamento(v,r)).toContain('oggetto elettrico diverso dalla lavorazione richiesta');
 expect(()=>applicaAbbinamentiPrezzi([v],[v],new Map([[v.id,r]]))).toThrow();
 expect(rankCatalogueReferences([r],[propostaAbbinamento(v)])).toEqual([]);
});
it('un termostato ambiente da solo non comprende il nuovo punto con collegamenti',()=>{
 const v={...voceVuota(),descrizione:'Punto termostato',unita:'cad'};
 expect(problemiAbbinamento(v,{...ref,description:'Termostato ambiente da parete, sola fornitura'})).toContain('il riferimento non documenta collegamenti e dotazioni del punto termostato completo');
});
it('una presa per lucernari resta una presa, non diventa un punto luce',()=>{
 const v={...voceVuota(),descrizione:'Punti presa lucernari',unita:'cad'};
 expect(problemiAbbinamento(v,{...ref,description:'Punto presa di corrente bipolare con terra',price:50})).toEqual([]);
 expect(problemiAbbinamento(v,{...ref,description:'Punto luce interrotto',price:50}).length).toBeGreaterThan(0);
});
it('cerca il comando tapparella e conserva soltanto i candidati pertinenti',()=>{
 const v={...voceVuota(),descrizione:'Punto x apertura tapparelle (cadauno)',unita:'cad'};
 const good={...ref,id:'good',code:'D3.07.test',description:'Punto di comando tapparelle con pulsante saliscendi',price:45};
 expect(catalogueQueries([propostaAbbinamento(v).title],[propostaAbbinamento(v)]).map(q=>q.text)).toContain('comando tapparelle');
 expect(rankCatalogueReferences([ref,good],[propostaAbbinamento(v)]).map(r=>r.id)).toEqual(['good']);
});
it('non riempie la revisione con risultati senza pertinenza',()=>{
 const v={...voceVuota(),descrizione:'Posa corrugato',unita:'ml'};
 expect(rankCatalogueReferences([{...ref,description:'Caditoia in pietra',unit:'ml'}],[propostaAbbinamento(v)])).toEqual([]);
});
