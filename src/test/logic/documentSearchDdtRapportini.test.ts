import { withAbortableClientTimeout } from "@/lib/query-timeout";
import { describe, expect, it } from 'vitest';
import { campiRicercaBolla, leggiRigheRicercaBolle, type RigaRicercaBolla } from '@/lib/ddt/ricercaBolle';
import { matchesDocumentSearch } from '@/lib/search/documentTextSearch';
import { campiRicercaRapportino, filtraRapportini, type RapportinoRiga } from '@/lib/orders/rapportiniMese';
import type { DDTRicezioneWithJoins } from '@/hooks/useDDTRicezione';

const bolla = {
  id:'b1', numero_ddt:'DDT-001', note:'Consegnàre al cortile interno',
  suppliers:{name:'Edilizia Àlpina'}, orders:{order_code:'C-001'},
  righe_quantita:[{descrizione:'Collante bianco impermeabile', codice_articolo:'AB-001', note:'Sacco integro', testo_grezzo:'Keraflex Maxi', unita_misura:'kg', quantita:25}],
  attachments:[{name:'Bolla originale.pdf',url:'https://example.test/SEGRETO-URL'}],
  ai_lettura:{prezzo:987654,token:'SEGRETO-AI'},
} as unknown as DDTRicezioneWithJoins;
const rapporto: RapportinoRiga = {
  id:'r1',order_id:'o1',data_lavoro:'2026-12-01',stato:'approvato',
  order:{client_name:'Rossi',description:'Ristrutturazione bagno',order_code:'C-1',work_address:'Via Roma 18'},
  descrizione_lavori:'Posa del rivestimento',note:'Verificare il giunto elastico',
  presenze:[{nome:'Giovanni Bianchi',employee_id:'persona-segreta',ore:8}],
  materiali_usati:[{nome:'Collante cementizio',codice_articolo:'AB-001',prezzo:345678,internal:'NON-RICERCABILE'}],
  fasi_lavorate:[{nome:'Impermeabilizzazione doccia',phase_id:'FASE-UUID'}],
  mezzi_usati:[{nome:'Autocarro cantiere',costo:887766}],
  campi_extra:[{chiave:'nota-progettista',tipo:'text',etichetta:'Dettaglio',valore:'Sigillatura perimetrale',stampa:'interno'}],
  costo_manodopera:112233,
};

describe('ricerca documentale DDT nell’elenco esistente',()=>{
  it.each(['alpina cortile','"collante bianco"','"Keraflex Maxi"','cortile','AB-001','"bolla originale"','sacco integro'])('cerca campi e righe: %s',q=>{
    expect(matchesDocumentSearch(q,campiRicercaBolla(bolla))).toBe(true);
  });
  it.each(['"impermeabile collante"','AB-01','SEGRETO-URL','SEGRETO-AI','987654','prezzo<20'])('non inventa corrispondenze o ricerca metadati: %s',q=>{
    expect(matchesDocumentSearch(q,campiRicercaBolla(bolla))).toBe(false);
  });
  it('non modifica righe o documenti durante la ricerca',()=>{
    const prima=JSON.stringify(bolla);
    matchesDocumentSearch('collante',campiRicercaBolla(bolla));
    expect(JSON.stringify(bolla)).toBe(prima);
  });
});
describe('ricerca documentale rapportini',()=>{
  const ids=(testo:string,patch:Parameters<typeof filtraRapportini>[1]={})=>filtraRapportini([rapporto],{testo,...patch}).map(r=>r.id);
  it.each(['rivestimento elastico','"giunto elastico"','cementizio','impermeabilizzazione','autocarro','sigillatura','roma bianchi','AB-001'])('cerca contenuti già caricati: %s',q=>{
    expect(ids(q)).toEqual(['r1']);
  });
  it.each(['"elastico giunto"','FASE-UUID','NON-RICERCABILE','112233','345678','887766','persona-segreta','stato:approvato'])('esclude valori non documentali o query non ammesse: %s',q=>{
    expect(ids(q)).toEqual([]);
  });
  it('mantiene tutti i filtri di cantiere, data, stato e persona',()=>{
    expect(ids('cementizio',{cantiere:'o1',giorno:'2026-12-01',stato:'approvato',persona:'e:persona-segreta'})).toEqual(['r1']);
    for (const patch of [{cantiere:'o2'},{giorno:'2026-12-02'},{stato:'inviato'},{persona:'e:altra'}]) expect(ids('cementizio',patch)).toEqual([]);
  });
  it('non compone una frase tra nota e descrizione di una riga',()=>{
    expect(ids('"rivestimento verificare"')).toEqual([]);
  });
  it('non concatena campi arbitrari serializzando JSON e non modifica il rapporto',()=>{
    const prima=JSON.stringify(rapporto);
    expect(campiRicercaRapportino(rapporto).every(v=>v==null||typeof v!=='object'||Array.isArray(v))).toBe(true);
    ids('cementizio');expect(JSON.stringify(rapporto)).toBe(prima);
  });
});


describe('copertura delle righe DDT senza troncamento dell’embed',()=>{
  it('legge anche la riga 1001, solo dei parent e tenant richiesti',async()=>{
    const rows = Array.from({length:1001},(_,i)=>({ddt_ricezione_id:'b1',descrizione:`Articolo ${i+1}`} as RigaRicercaBolla));
    const calls: unknown[]=[];
    const result=await leggiRigheRicercaBolle('azienda',['b1'],async(company,ids,from,to)=>{
      calls.push([company,ids,from,to]);return {data:rows.slice(from,to+1),error:null};
    });
    expect(result.get('b1')).toHaveLength(1001);
    expect(result.get('b1')?.at(-1)?.descrizione).toBe('Articolo 1001');
    expect(calls).toEqual([['azienda',['b1'],0,499],['azienda',['b1'],500,999],['azienda',['b1'],1000,1499]]);
  });
  it('non maschera un errore delle righe come nessun risultato',async()=>{
    await expect(leggiRigheRicercaBolle('azienda',['b1'],async()=>({data:null,error:new Error('Righe non disponibili')}))).rejects.toThrow('Righe non disponibili');
  });
  it('non unisce prodotti diversi in un match tecnico',()=>{
    const d={...bolla,righe_quantita:[{descrizione:'Tubo zincato 20x40'},{descrizione:'Piastra alluminio 20x20'}]};
    expect(matchesDocumentSearch('tubo 20x20',campiRicercaBolla(d))).toBe(false);
    expect(matchesDocumentSearch('piastra 20x20',campiRicercaBolla(d))).toBe(true);
    const r={...rapporto,materiali_usati:[{nome:'Tubo zincato 20x40'},{nome:'Piastra alluminio 20x20'}]};
    expect(filtraRapportini([r],{testo:'tubo 20x20'})).toEqual([]);
    expect(filtraRapportini([r],{testo:'piastra 20x20'})).toHaveLength(1);
  });
});


it('annulla le pagine DDT successive e non restituisce copertura parziale',async()=>{
  const controller = new AbortController(); let calls=0;
  const reading=leggiRigheRicercaBolle('azienda',['b1'],async()=>{
    calls++; controller.abort(new DOMException('Cambio azienda','AbortError'));
    return {data:Array.from({length:500},()=>({ddt_ricezione_id:'b1',descrizione:'Prima pagina'} as RigaRicercaBolla)),error:null};
  },controller.signal);
  await expect(reading).rejects.toThrow('Cambio azienda');expect(calls).toBe(1);
});
it('non avvia alcuna pagina DDT con richiesta già annullata',async()=>{
  const controller=new AbortController();controller.abort();let calls=0;
  await expect(leggiRigheRicercaBolle('azienda',['b1'],async()=>{calls++;return {data:[],error:null};},controller.signal)).rejects.toMatchObject({name:'AbortError'});
  expect(calls).toBe(0);
});
it('il timeout totale interrompe la lettura delle righe DDT senza risultato parziale',async()=>{
  let cancelled=false;
  await expect(withAbortableClientTimeout(signal=>leggiRigheRicercaBolle('azienda',['b1'],()=>new Promise(resolve=>{
    signal.addEventListener('abort',()=>{cancelled=true;resolve({data:[],error:null});},{once:true});
  }),signal),'Ricerca righe bolle',10)).rejects.toThrow('timeout');
  expect(cancelled).toBe(true);
});
