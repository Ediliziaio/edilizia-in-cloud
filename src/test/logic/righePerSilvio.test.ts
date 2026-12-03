import {expect,it} from 'vitest';
import {voceVuota} from '@/lib/computo/editorNativo';
import {rigaDaVoce, descrizioneRigaPerEditor} from '@/lib/computo/righePerSilvio';
import {computoChatDocument} from '@/lib/preventivi/wizardAiDraft';
it('Silvio conserva quantità zero esplicite e unità mancanti del documento',()=>{
 const zero={...voceVuota(),descrizione:'Punto luce',quantita:'0',prezzo:'35',unita:'cad'};
 const unknown={...voceVuota(),descrizione:'Cassetta derivazione',quantita:'8',prezzo:'20',unita:''};
 const d=computoChatDocument([zero,unknown].map((v,i)=>rigaDaVoce(v,i,'tenant','draft')),'Prova 2D');
 expect(d.lines[0]).toMatchObject({quantity:0,price:35,unit:'cad'});
 expect(d.lines[1]).toMatchObject({quantity:8,price:20,unit:''});
});

it.each([
 ['Posa pavimento bagno', 'Posa pavimento bagno.', 'Posa pavimento bagno'],
 ['Punto luce', '  PUNTO   LUCE. ', 'Punto luce'],
 ['Posa pavimento bagno', 'Posa pavimento bagno, compresi tagli e sfridi.', 'Posa pavimento bagno\nPosa pavimento bagno, compresi tagli e sfridi.'],
 ['Quadro 72 moduli', null, 'Quadro 72 moduli'],
])('conserva le specifiche e rimuove solo il titolo ripetuto: %s', (titolo, dettaglio, atteso) => {
 expect(descrizioneRigaPerEditor(titolo, dettaglio)).toBe(atteso);
});
