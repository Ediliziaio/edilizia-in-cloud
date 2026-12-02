import {describe,it,expect} from 'vitest';
import {zeriFormulaSalvati} from '@/lib/computo/computoExcel';
import {computoSenzaIntestazione} from '../../../supabase/functions/_shared/computoSenzaIntestazione';
import {CELLA_VUOTA,valoreCella,type Cella} from '../../../supabase/functions/_shared/computoGriglia';
const cell=(value:unknown):Cella=>{const v=valoreCella(value);return {...CELLA_VUOTA,testo:v.testo,testoUnito:v.testo,numero:v.numero,formulaSenzaRisultato:v.formula};};
const grid=()=>[
 ['ZONA A'],['Sub 4'],['Tracce (ml/cm)',8,16,3.5,56],['Posa corrugato (mt)',2,12,4,48],['Punti luce (cadauno)',3,3,35,105],['Punti presa (cadauno)',0,0,35,0],['TOTALE',null,null,null,209],
].map(r=>r.map(cell));
describe('tabelle di lavorazioni senza intestazioni',()=>{
 it('usa la quantità finale, conserva zero e unità composta senza inventare misure',()=>{const c=computoSenzaIntestazione(grid())!;expect(c.voci).toHaveLength(4);expect(c.voci[0]).toMatchObject({quantita:16,prezzo_unitario:3.5,unita_misura:'ml/cm',misure:[]});expect(c.voci[3].quantita).toBe(0);expect(c.voci[0].categoria?.nome).toBe('ZONA A · Sub 4');expect(c.voci[0].avvisi.join(' ')).toContain('Unità composta');});
 it('richiede un totale stampato riconciliato',()=>{const r=grid();r.pop();expect(computoSenzaIntestazione(r)).toBeNull();});
 it('non promuove una lettura parziale con somma diversa',()=>{const r=grid();r[6][4]=cell(210);expect(computoSenzaIntestazione(r)).toBeNull();});
 it('rifiuta un singolo importo di riga incoerente',()=>{const r=grid();r[2][4]=cell(57);r[6][4]=cell(210);expect(computoSenzaIntestazione(r)).toBeNull();});
 it('non inventa quantità o prezzi dalle formule senza risultato',()=>{const r=grid();r[5][2]=cell({formula:'A1*2'});r[5][4]=cell({formula:'C6*D6'});expect(computoSenzaIntestazione(r)).toBeNull();});
 it('non omette una riga con prezzo e quantità mancante',()=>{const r=grid();r[5][1]=cell(null);r[5][2]=cell(null);expect(computoSenzaIntestazione(r)).toBeNull();});
 it('se manca l’unità conserva la voce e chiede completamento',()=>{const r=grid();r[4][0]=cell('Cassetta derivazione');const c=computoSenzaIntestazione(r)!;expect(c.voci[2].unita_misura).toBe('');expect(c.voci[2].avvisi.join(' ')).toContain('Unità non indicata');});
});

it('recupera solo zeri di formula esplicitamente salvati anche dopo celle XML vuote',()=>{
 const xml='<c r="A1"/><c r="G1"><f>A1*2</f><v>0</v></c><c r="G2"><f t="shared" si="1"/><v>0</v></c><c r="G3"><f>A1*2</f><v/></c><c r="G4" t="str"><f>TEXT(A1)</f><v>0</v></c><c r="G5"><v>0</v></c>';
 expect([...zeriFormulaSalvati(xml)]).toEqual(['G1','G2']);
});
