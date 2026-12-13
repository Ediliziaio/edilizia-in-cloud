import { importiAcquisto } from "@/lib/magazzino/acquistiAMano";
import { expect, it } from "vitest";
import { daRiassortire } from "@/hooks/warehouse/useReorderPreview";
import type { ReorderCandidate } from "@/hooks/warehouse/useWarehouseOperations";

const barra: ReorderCandidate = {
  stockItemId:"art", warehouseId:"centrale", name:"Controtelaio", unit:"barre", tracking:"fungible",
  available:8, reserved:0, minLevel:10, incoming:2, deficit:0, suggested:0,
  supplierId:null, supplierName:null, unitCost:null,
};
const visibili = new Set(["art"]);
it("non ripropone le due barre già in ordine anche se sotto scorta",()=>{
  expect(daRiassortire([barra],null,visibili)).toEqual([]);
  expect(daRiassortire([{...barra,suggested:2}],null,visibili)).toEqual([]);
});
it("rispetta la proposta frazionaria, il deposito e la visibilità",()=>{
  const r={...barra,unit:"kg",incoming:1.75,deficit:0.25,suggested:0.25};
  expect(daRiassortire([r],"centrale",visibili)).toEqual([r]);
  expect(daRiassortire([r],"secondario",visibili)).toEqual([]);
  expect(daRiassortire([r],null,new Set())).toEqual([]);
});

it("non somma la stima ai pagamenti e mantiene il centesimo sulle rate",()=>{
  const base={quantity:1,unitCost:10.01,vatRate:0,paymentTerm:"acconto_saldo",paid:false,depositPaid:true,balancePaid:false,status:"ordinato" as const};
  expect(importiAcquisto(base)).toEqual({totale:10.01,acconto:5.01,saldo:5,residuo:5});
  expect(importiAcquisto({...base,status:"da_ordinare"}).residuo).toBe(0);
  expect(importiAcquisto({...base,paymentTerm:"30_70",unitCost:100,vatRate:22}).residuo).toBe(85.4);
  expect(importiAcquisto({...base,balancePaid:true}).residuo).toBe(0);
});
