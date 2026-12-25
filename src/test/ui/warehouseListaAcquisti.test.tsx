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
function apri(warehouseFilter:string|null=null,items=[articolo]) {
  render(<MemoryRouter><Tab companyId="az" suppliers={[]} warehouseFilter={warehouseFilter}
    items={items} stockItems={stock}/></MemoryRouter>);
}
/** Il riquadro di un numero nella fascia in alto: etichetta, cifra e nota. */
const numero=(etichetta:string)=>screen.getByText(etichetta).closest(".dato")!;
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
it("conta solo ciò che è da ordinare e non ripropone la merce arrivata",()=>{
  apri(null,[{...articolo,quantity:1250,unita_misura:"kg"},{...articolo,id:"r2",name:"Malta",status:"ordinato"},{...articolo,id:"r3",name:"Gres",status:"in_magazzino"}]);
  expect(screen.getByText("Rete zincata")).toBeTruthy();
  expect(screen.getByText("Malta")).toBeTruthy();
  expect(screen.queryByText("Gres")).toBeNull();
  expect(numero("Da acquistare").textContent).toBe("Da acquistare 1righe operative");
  expect(screen.getByText((_,el)=>el?.tagName==="P"&&el.textContent==="1.250 kg")).toBeTruthy();
});
it("dice quanto manca davvero: il resto di ciò che è arrivato, e il resto di ciò che è ordinato in parte",()=>{
  apri(null,[{...articolo,quantity:10,da_comprare:6,unita_misura:"pz"},{...articolo,id:"r2",name:"Malta",quantity:10,da_comprare:4,status:"ordinato",unita_misura:"kg"},
    {...articolo,id:"r3",name:"Colla",quantity:10,da_comprare:0,status:"ordinato",unita_misura:"kg"}]);
  const cella=(testo:string)=>screen.getAllByText((_,el)=>el?.tagName==="P"&&el.textContent?.trim()===testo);
  // Rete zincata: arrivati 4 su 10, se ne comprano 6 (60 €); Malta: ordinati 6 su 10, ne mancano 4 (40 €).
  expect(cella("6 pz")).toHaveLength(1);
  expect(cella("su 10 pz")).toHaveLength(1);
  expect(cella("Da ordinare 4 kg")).toHaveLength(1);
  expect(screen.queryByText(/Da ordinare 0/)).toBeNull();
  expect(numero("Da acquistare").textContent).toBe("Da acquistare 2righe operative");
  expect(numero("Importo da acquistare").textContent).toMatch(/100,00/);
});
it("la riga di una commessa si legge in una volta: codice e cliente insieme, data all'italiana, azioni in vista",()=>{
  apri(null,[{...articolo,status:"ordinato",order:{...articolo.order,order_code:"ORD-008",client_name:"Cliente demo",work_start_date:"2026-07-15"}}]);
  const commessa=screen.getByText("ORD-008 · Cliente demo");
  expect(commessa.closest("a")?.getAttribute("href")).toBe("/azienda/ordini/comm?tab=articoli&vista_materiali=articoli");
  expect(screen.getAllByText(/ORD-008/)).toHaveLength(1);
  // Origine, commessa e cliente su una riga sola; senza un pagamento registrato niente etichetta colorata.
  expect(commessa.closest("p")!.textContent).toBe("Commessa · ORD-008 · Cliente demo");
  expect(screen.queryByText("pagamento da gestire")).toBeNull();
  expect(screen.getByText("15 lug 2026")).toBeTruthy();
  expect(screen.queryByText("2026-07-15")).toBeNull();
  expect(screen.getByRole("button",{name:"Azioni per Rete zincata"})).toBeTruthy();
  // Testata e righe hanno le stesse colonne, tutte elastiche o strette: nessun minimo che spinge fuori «Azioni».
  const colonne=[...document.querySelectorAll('[class*="xl:grid-cols-["]')].map(el=>[...el.classList].find(c=>c.startsWith("xl:grid-cols-[")));
  expect(new Set(colonne).size).toBe(1);
  expect(colonne[0]).not.toMatch(/minmax\([1-9]/);
});
it("senza visibilità costi non espone importi o inserimento economico",()=>{
  permessi.canViewCosts=false;
  apri();
  expect(screen.queryByText("Importo da acquistare")).toBeNull();
  expect(screen.queryByText("Aggiungi acquisto")).toBeNull();
  expect(screen.queryByText(/€/)).toBeNull();
});
