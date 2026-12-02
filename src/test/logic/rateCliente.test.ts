import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { daRigheRpc, prossimaRata, rataChiusa, riepilogoCommesse } from "@/lib/cliente/rateCliente";

// Contratto 10.000 € + IVA 22% = 12.200 €, acconto 3.660 € pagato, variante approvata 1.000 € + IVA:
// il saldo vale 9.760 € (la regola), non gli 8.540 € salvati sulla rata.
const righe = daRigheRpc([
  { order_id: "o", company_id: "c", order_code: "C-1", description: "Bagno", installment_id: "acc", posizione: 1,
    label: "Acconto", tipo: "deposit", importo: 3660, residuo: 0, is_paid: true, paid_date: "2026-09-01",
    expected_date: "2026-09-01", finanziamento: false, totale_commessa: 13420, incassato_commessa: 3660 },
  { order_id: "o", company_id: "c", order_code: "C-1", description: "Bagno", installment_id: "saldo", posizione: 2,
    label: "Saldo", tipo: "balance", importo: "9760.00", residuo: "9760.00", is_paid: false, paid_date: null,
    expected_date: "2026-12-01", finanziamento: false, totale_commessa: 13420, incassato_commessa: 3660 },
]);

describe("rate del portale cliente", () => {
  it("legge totale, pagato e residuo dalla regola, una volta per commessa", () => {
    expect(riepilogoCommesse(righe)).toEqual({ totale: 13420, pagato: 3660, residuo: 9760, finanziamento: 0 });
    expect(prossimaRata(righe)).toMatchObject({ label: "Saldo", residuo: 9760 });
  });
  it("la rata della finanziaria non è nel residuo del cliente: sta a parte", () => {
    const conFinanziaria = righe.map((r) => (r.label === "Saldo" ? { ...r, finanziamento: true } : r));
    expect(riepilogoCommesse(conFinanziaria)).toMatchObject({ residuo: 0, finanziamento: 9760 });
  });
  it("tratta come pagata la rata saldata sulla fattura, anche se non è segnata pagata", () => {
    expect(rataChiusa({ is_paid: false, residuo: 0 })).toBe(true);
    expect(rataChiusa({ is_paid: false, residuo: 120 })).toBe(false);
  });
  it("dà un id alla parte non pianificata e la mette dopo le rate con data", () => {
    const [riga] = daRigheRpc([
      { order_id: "o", company_id: "c", order_code: null, description: null, installment_id: null, posizione: 3,
        label: "Da pianificare", tipo: "non_pianificato", importo: 500, residuo: 500, is_paid: false,
        paid_date: null, expected_date: null, finanziamento: false, totale_commessa: 13920, incassato_commessa: 3660 },
    ]);
    expect(riga.id).toBe("non-pianificato-o");
    expect(prossimaRata([riga, ...righe])?.label).toBe("Saldo");
  });
});

import { interpretaRateCliente } from '@/lib/cliente/rateCliente';
it('filtra solo le commesse incerte e conserva le righe sane',()=>{
 const row={order_id:'o',company_id:'c',order_code:'O',description:'Lavoro',installment_id:'r',posizione:1,label:'Rata',tipo:'deposit',importo:100,residuo:75,is_paid:false,paid_date:null as null,expected_date:null as null,finanziamento:false,totale_commessa:100,incassato_commessa:25};
 const data={rate:[row,{...row,order_id:'incerta',installment_id:'r2'}],piani:[{order_id:'o',company_id:'c',da_verificare:false},{order_id:'incerta',company_id:'c',da_verificare:true}]};
 const result=interpretaRateCliente(data);
 expect(result.rate).toHaveLength(1);expect(result.rate[0].order_id).toBe('o');
 expect(result.pianiDaVerificare).toEqual([{order_id:'incerta',company_id:'c'}]);
});
it('non interpreta un ordine puntuale senza segnale come pagamenti completati',()=>{
 expect(()=>interpretaRateCliente({rate:[],piani:[]},'o')).toThrow('Pagamenti non verificabili');
});
it.each([null,undefined,'',NaN,Infinity,'non numerico'])('non converte importi mancanti o non validi (%s) in zero',importo=>{
 const row={order_id:'o',company_id:'c',order_code:'O',description:'',installment_id:'r',posizione:1,label:'Rata',tipo:'deposit',importo,residuo:0,is_paid:false,paid_date:null as null,expected_date:null as null,finanziamento:false,totale_commessa:100,incassato_commessa:0};
 expect(()=>interpretaRateCliente({rate:[row],piani:[{order_id:'o',company_id:'c',da_verificare:false}]})).toThrow('Pagamenti non verificabili');
});
it('non attribuisce righe senza segnale o riferite a un’altra azienda',()=>{
 const row={order_id:'o',company_id:'c',importo:100,residuo:0,totale_commessa:100,incassato_commessa:0,is_paid:true,finanziamento:false};
 expect(()=>interpretaRateCliente({rate:[row],piani:[]})).toThrow('Pagamenti non verificabili');
 expect(()=>interpretaRateCliente({rate:[row],piani:[{order_id:'o',company_id:'altra',da_verificare:false}]})).toThrow('Pagamenti non verificabili');
});
