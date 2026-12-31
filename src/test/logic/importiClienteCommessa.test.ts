import { expect, it } from "vitest";
import { importiClienteCommessa } from "@/lib/orders/importiClienteCommessa";
import { lordoSalConfermato } from "@/lib/orders/consuntivoCommessa";
import type { SalCliente } from "@/lib/orders/quadroPagamenti";

it("usa le singole quote ivate senza sommare SAL cumulativi", () => {
  const sal = [
    { stato:"firmato", numero_sal:2, importo_totale:1500, importo_sal:500, importo_sal_ivato:610 },
    { stato:"approvato", numero_sal:1, importo_totale:1000, importo_sal:1000, importo_sal_ivato:1100 },
    { stato:"bozza", numero_sal:3, importo_totale:2000, importo_sal:500, importo_sal_ivato:610 },
  ] as SalCliente[];
  expect(lordoSalConfermato(sal)).toBe(1710);
  expect(lordoSalConfermato([sal[0]])).toBeNull();
  expect(lordoSalConfermato([...sal,sal[0]])).toBeNull();
  expect(lordoSalConfermato([{...sal[1],importo_sal_ivato:null}])).toBeNull();
});
it("separa la media dall'importo del documento e rifiuta basi diverse", () => {
  const base = { pattuito:1000, aliquota:22, lordoMisto:1150 };
  expect(importiClienteCommessa(base,1000,500).sal).toMatchObject({media:true, lordo:575});
  expect(importiClienteCommessa({...base,salIvato:550},1000,500).sal).toMatchObject({media:false, iva:50, lordo:550});
  expect(importiClienteCommessa(base,1100,500).contratto?.lordo).toBeNull();
  expect(importiClienteCommessa(base,1100,500).sal?.lordo).toBeNull();
});
it.each([[0,0,1000],[4,40,1040],[10,100,1100],[22,220,1220]])("aliquota %i", (aliquota,iva,lordo) => {
  expect(importiClienteCommessa({pattuito:1000,aliquota},1000).contratto).toMatchObject({netto:1000,iva,lordo});
});
