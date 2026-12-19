import { expect, it } from "vitest";
import { controlloPaghe } from "@/lib/paghe/controlloPaghe";
import { dettaglioTrattenute } from "@/lib/paghe/lettoreBustePaga";

it("distingue DM10, gestione separata, Cassa Edile e ritenute senza attribuire i collaboratori ai dipendenti", () => {
  const busta = {id:"1", lordo:2000, netto:1500, contributi_dipendente:200, contributi_datore:420, ritenute_irpef:220};
  const riga = {id:"a",sezione:"inps" as const, codice:"5106", ente:null as string | null, anno:2026, mese:12, credito:0};
  const doc = {cedolino_id:"1", cassa:"20.00", irpef:"220"};
  const v = controlloPaghe([busta],[doc,{cedolino_id:null,cassa:null,irpef:"40.01"}],[
    {...riga, causale:"DM10",debito:600},{...riga,id:"b",causale:"CXX",debito:250},
  ]);
  expect(v).toMatchObject({differenza:0,edile:2000,quotaInps:60000,cxx:25000,residuo:8000,ritenuteEsterne:4001});
  expect(controlloPaghe([busta],[],[]).differenza).toBeNaN();
  expect(controlloPaghe([busta],[doc,doc],[]).edile).toBeNaN();
});
it("non assegna un dettaglio ambiguo o non coincidente col residuo", () => {
  const righe = ["TOT. ADDIZIONALI","10,00 | 29 | 8,00","TRATTENUTE DA VOCI ARROTOND. PREC. ALTRE TRATTENUTE",
    "70,00 | 0,10 | 70,10 | 31","ARROTOND. ATT. NETTO","0,30 | 1.500,00"];
  expect(dettaglioTrattenute(righe,7980)).toEqual({voci:7000,precedente:10,attuale:30,addizionali:1000});
  expect(dettaglioTrattenute(righe,7981)).toBeNull();
  expect(dettaglioTrattenute([],0)).toBeNull();
});
