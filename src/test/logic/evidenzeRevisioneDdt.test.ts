import { describe, expect, it } from 'vitest';
import { normalizzaEvidenze, evidenzaPerCampo, indiceFonteRiga, evidenzeLettura } from '@/lib/ddt/evidenzeLettura';
import { trovaCitazioneInElementi } from '@/lib/ddt/citazionePdf';
import { preparaProposta, revisioneLettura, type PropostaLettura } from '@/lib/ddt/revisioneLettura';
import { rigaBollaVuota, type TestataBolla } from '@/lib/ddt/righeBolla';
const fonte = {campo: 'righe_merce.2.quantita', pagina: 2, testo: '12 PZ', riquadro: [0.1,0.2,0.3,0.1]};
const testata: TestataBolla = {numero:'A1',data:'2026-11-30',supplierId:null,orderId:null,destinazione:'magazzino'};
const riga = {...rigaBollaVuota(1), descrizione:'Malta', quantita: 1, ai_originale: {_indice_ocr:2,quantita:1}};
const proposta: PropostaLettura = {campo:fonte.campo, prima:1, dopo:12, fonte: {...fonte, riquadro: [0.1,0.2,0.3,0.1]}};
describe('fonti dichiarate dal lettore', () => {
  it('accetta solo metadati validi e non flag di verifica del modello', () => {
    expect(normalizzaEvidenze([{...fonte,verificata:true}])).toEqual([fonte]);
    expect(normalizzaEvidenze([{...fonte,pagina:0},{...fonte,pagina:3}],2)).toEqual([]);
  });
  it('scarta coordinate fuori foglio senza perdere la citazione e rimuove duplicati', () => {
    expect(normalizzaEvidenze([{...fonte,riquadro:[.9,0,.2,.2]}, fonte, fonte])).toEqual([{campo:fonte.campo,pagina:2,testo:'12 PZ'}]);
  });
  it('seleziona prima il campo esatto e poi la fonte della riga', () => {
    const fonti = normalizzaEvidenze([fonte]);
    expect(evidenzaPerCampo(fonti,'righe_merce.2.descrizione')?.testo).toBe('12 PZ');
    expect(evidenzaPerCampo(fonti,'righe_merce.1.quantita')).toBeUndefined();
  });
  it('mantiene la riga originale dopo cancellazioni, inserimenti e riordino', () => {
    expect(indiceFonteRiga({},riga)).toBe(2);
    expect(indiceFonteRiga({},rigaBollaVuota(1))).toBeNull();
    expect(evidenzeLettura({}, [{...riga, ai_originale:{_indice_ocr:2,fonte}}])[0].campo).toBe('righe_merce.2.descrizione');
  });
  it('non assegna fonti legacy quando due righe sono identiche', () => {
    const r = {quantita:1};
    expect(indiceFonteRiga({righe_merce:[r,r]},{ai_originale:r})).toBeNull();
    expect(indiceFonteRiga({righe_merce:[{},r]},{ai_originale:r})).toBe(1);
  });
});
describe('citazione verificata nel testo PDF', () => {
  const vista = {width:100,height:100,convertToViewportPoint:(x:number,y:number)=>[x,100-y]};
  const item = {str:'12 PZ',width:30,height:10,transform:[10,0,0,10,10,70]};
  it('ricava il box dalla geometria del testo, senza coordinate del modello', () => expect(trovaCitazioneInElementi([item],vista,'12 PZ')).toEqual([.1,.2,.30000000000000004,.09999999999999998]));
  it('non dichiara verificate citazioni assenti o ambigue', () => {
    expect(trovaCitazioneInElementi([item],vista,'99 PZ')).toBeNull();
    expect(trovaCitazioneInElementi([item,item],vista,'12 PZ')).toBeNull();
  });
  it('supporta citazioni distribuite su più elementi PDF', () => {
    expect(trovaCitazioneInElementi([{...item,str:'12'}, {...item,str:'PZ',transform:[10,0,0,10,45,70]}],vista,'12 PZ')).not.toBeNull();
  });
});
describe('proposte della rilettura', () => {
  it('non accetta proposte senza citazione o fonte incoerente', () => {
    expect(revisioneLettura({revisione:{proposte:[{...proposta,fonte:null},{...proposta,fonte:{...fonte,campo:'altro'}}]}}).proposte).toEqual([]);
  });
  it('applica soltanto alla riga originale e conserva ai_originale', () => {
    const risultato = preparaProposta(proposta,{},testata,[rigaBollaVuota(1),riga]);
    expect(risultato?.righe?.[1]).toMatchObject({quantita:12,origine:'manuale',ai_originale:riga.ai_originale});
    expect(risultato?.righe?.[0].quantita).toBeNull();
  });
  it('non sovrascrive la correzione manuale né interpreta quantità testuali', () => {
    expect(preparaProposta(proposta,{},testata,[{...riga,quantita:7}])).toBeNull();
    expect(preparaProposta({...proposta,dopo:'12,5'}, {},testata,[riga])).toBeNull();
    expect(preparaProposta({...proposta,dopo:-1}, {},testata,[riga])).toBeNull();
  });
  it('non sceglie una riga ambigua e non modifica fornitori o date impossibili', () => {
    expect(preparaProposta(proposta,{},testata,[riga,riga])).toBeNull();
    expect(preparaProposta({...proposta,campo:'fornitore.ragione_sociale',prima:null,dopo:'Altro'}, {},testata,[riga])).toBeNull();
    expect(preparaProposta({...proposta,campo:'intestazione.data_ddt',prima:testata.data,dopo:'2026-02-30'}, {},testata,[riga])).toBeNull();
  });
});
