import {describe,it,expect} from 'vitest';
import type {SaldoRicevuta} from '@/hooks/useSaldiRicevute';
import {saldoRicevutaConfermato,statoSaldoRicevuta,proiezioneSaldoDocumento,importataSaldoDaVerificare} from '@/lib/fatturazione/saldoDocumento';
const saldo=(s:Partial<SaldoRicevuta>)=>({id:'i',dovuto:100,pagato:0,residuo:100,stornata:false,...s})as SaldoRicevuta;
describe('proiezione unica saldo elenco e dettaglio',()=>{
 it('ignora date e rate pagate se resta debito reale',()=>{expect(statoSaldoRicevuta(saldo({pagata_il:'2026-01-01',rate_pagate:1,rate_totali:1}))).toBe('Da pagare');});
 it('mantiene storico senza prova da verificare anche se residuo zero',()=>{const s=saldo({residuo:0,pagato:100,segnata_non_registrata:100});expect(statoSaldoRicevuta(s)).toBe('Segnata, non registrata');expect(saldoRicevutaConfermato(s)).toBe(false);});
 it('parziale, saldo, storno e dato mancante hanno significati distinti',()=>{expect(statoSaldoRicevuta(saldo({pagato:30,residuo:70}))).toBe('Parziale');expect(statoSaldoRicevuta(saldo({pagato:100,residuo:0}))).toBe('Pagata');expect(statoSaldoRicevuta(saldo({stornata:true}))).toBe('Stornata');expect(statoSaldoRicevuta(undefined)).toBe('Da verificare');});
 it('native e importate danno lo stesso saldo netto senza sottrarre due volte la nota',()=>{const native=proiezioneSaldoDocumento(122-22,60),importate=proiezioneSaldoDocumento(100,60);expect(native).toEqual(importate);expect(native).toEqual({dovuto:100,pagato:60,residuo:40,eccedenza:0,progresso:60});});
 it('eccedenza resta distinta e progresso resta fra zero e cento',()=>{expect(proiezioneSaldoDocumento(100,120)).toEqual({dovuto:100,pagato:120,residuo:0,eccedenza:20,progresso:100});expect(proiezioneSaldoDocumento(0,20)?.eccedenza).toBe(20);expect(proiezioneSaldoDocumento(null,0)).toBeNull();expect(proiezioneSaldoDocumento(100,-10)?.progresso).toBe(0);});
});

it('uno storico importato pagato con residuo resta da verificare senza alterare stato o importi',()=>{
 const doc={origine:'importata',stato:'pagata',totale_da_pagare:100,importo_pagato:30};
 expect(importataSaldoDaVerificare(doc)).toBe(true);expect(doc.stato).toBe('pagata');expect(doc.importo_pagato).toBe(30);
 expect(importataSaldoDaVerificare({...doc,totale_da_pagare:30})).toBe(false);expect(importataSaldoDaVerificare({...doc,origine:'nativa'})).toBe(false);
});

import { conflittoPagamento, etichettaPagamento } from "@/lib/fatturazione/saldoDocumento";
import { righeElencoRicevute, type RigaRicevuta } from "@/lib/fatturazione/esportaRicevute";
it("separa la marcatura dal residuo anche in esportazione",()=>{
  const s=saldo({pagata_il:"2026-03-20",residuo:25,pagato:75});
  expect(conflittoPagamento(s)).toBe(true);
  expect(etichettaPagamento(s)).toBe("Da verificare");
  const r=righeElencoRicevute([{saldo:s,data_fattura:"2026-03-01",tipo_documento:"TD01"} as RigaRicevuta]);
  expect(r.dati[0]).toMatchObject({pagamento:"Da verificare",pagato:"75,00",residuo:"25,00",marcatura:"20/03/2026"});
  expect(saldoRicevutaConfermato(saldo({...s,residuo:0,rate_totali:2,rate_pagate:1}))).toBe(false);
});
