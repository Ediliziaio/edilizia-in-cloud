import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import Tab from "@/components/warehouse/WarehousePurchaseListTab";
import type { WarehouseItem } from "@/types/warehouse";

const { permessi, salva } = vi.hoisted(()=>({permessi:{canViewCosts:true,isLoading:false},salva:vi.fn()}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>permessi}));
vi.mock("@/hooks/warehouse/useScopedStorage",()=>({useScopedStorage:()=>[new Set(),vi.fn()]}));
vi.mock("@/components/orders/OrderItemsList",()=>({PAYMENT_METHODS:[]}));
vi.mock("@/hooks/useWarehouses",()=>({useWarehouses:()=>({warehouses:[{id:"a",name:"Centrale"},{id:"b",name:"Nord"}]})}));
vi.mock("@/hooks/warehouse/useAcquistiAMano",()=>({useAcquistiAMano:()=>({voci:[] as unknown[],setVoci:salva})}));
vi.mock("@/hooks/warehouse/useReorderPreview",()=>({
  useReorderPreview:()=>({protocol:{},candidates:{data:[] as unknown[],isSuccess:true},v3:true}),
  daRiassortire:():never[]=>[],
}));
const articolo:WarehouseItem={
  id:"r", name:"Rete zincata", description:null, quantity:4, status:"da_ordinare",supplier_id:null,
  purchase_price:10, notes:null,order:{id:"comm",company_id:"az",order_code:"A",customer:null,
  expected_date:null,work_start_date:null,current_status_id:null},
};
const stock=["a","b"].map(id=>({id,warehouse_id:id,internal_code:"COD-"+id,name:"Viti",
  quantity:8,quantity_available:8,unit_cost:3,min_stock_level:10,supplier_id:null as string|null}));
function apri(warehouseFilter:string|null=null) {
  render(<MemoryRouter><Tab companyId="az" suppliers={[]} warehouseFilter={warehouseFilter}
    items={[articolo]} stockItems={stock}/></MemoryRouter>);
}
afterEach(()=>{cleanup();permessi.canViewCosts=true;vi.clearAllMocks();});
it("su una riga di commessa apre la fonte senza creare un acquisto manuale",async()=>{
  apri();
  fireEvent.keyDown(screen.getByRole("button",{name:"Azioni per Rete zincata"}),{key:"ArrowDown"});
  const link=await screen.findByText("Apri commessa");
  expect(link.closest("a")?.getAttribute("href")).toBe("/azienda/ordini/comm?tab=articoli&vista_materiali=articoli");
  expect(salva).not.toHaveBeenCalled();
});
it("mostra entrambi i codici omonimi e permette la ricerca per codice",()=>{
  apri();
  fireEvent.click(screen.getByText("Aggiungi acquisto"));
  const cerca=screen.getByPlaceholderText("Cerca o scrivi un prodotto...");
  fireEvent.click(cerca);
  expect(screen.getByText("Viti · COD-a")).toBeTruthy();
  expect(screen.getByText("Viti · COD-b")).toBeTruthy();
  fireEvent.change(cerca,{target:{value:"COD-b"}});
  expect(screen.queryByText("Viti · COD-a")).toBeNull();
  expect(screen.getByText("Viti · COD-b")).toBeTruthy();
});
it("senza visibilità costi non espone importi o inserimento economico",()=>{
  permessi.canViewCosts=false;
  apri();
  expect(screen.queryByText("Importo da acquistare")).toBeNull();
  expect(screen.queryByText("Aggiungi acquisto")).toBeNull();
  expect(screen.queryByText(/€/)).toBeNull();
});
