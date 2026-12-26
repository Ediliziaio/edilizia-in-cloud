import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import WarehouseItemDetailDialog from "@/components/warehouse/WarehouseItemDetailDialog";
import type { WarehouseItem } from "@/types/warehouse";

const { from, permessi } = vi.hoisted(() => ({ from: vi.fn(), permessi: {canViewCosts:false,isLoading:false} }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => permessi }));
vi.mock("@/integrations/supabase/client", () => ({supabase:{from}}));
vi.mock("@/components/warehouse/ReceiveGoodsModal", () => ({ReceiveGoodsModal:(): null => null}));
vi.mock("@/components/warehouse/InstallationPhotoCaptureModal", () => ({InstallationPhotoCaptureModal:(): null => null}));
vi.mock("@/components/orders/TestataScheda", () => ({BOTTONE_NUOVO:""}));

afterEach(() => { cleanup(); vi.clearAllMocks(); });
const item: WarehouseItem = {
  id:"art", name:"Viti zincate", description:null, quantity:800, status:"in_cantiere",
  supplier_id:null, purchase_price:42, notes:null, unita_misura:"pz",
  order:{id:"comm",order_code:"SIM",expected_date:null,work_start_date:null,company_id:"demo",
    current_status_id:null,customer:{first_name:"Cliente",last_name:"Demo"}},
};
function scheda(errore=false) {
  const filtro = vi.fn().mockReturnThis();
  let fallisce = errore;
  const movimenti = Array.from({length:501},(_,i) => ({
    id:String(i), quantity:1, movement_type:"scarico", created_at:"2026-01-01",
    rientro_commessa:false, notes:i===1?"Divisione tra le fasi: test":null,
  }));
  movimenti.push({...movimenti[0],id:"reso",quantity:8,movement_type:"carico",rientro_commessa:true});
  movimenti.push({...movimenti[0],id:"ricezione",quantity:50,movement_type:"carico"});
  from.mockImplementation((table:string) => ({
    select:vi.fn().mockReturnThis(), eq:filtro, order:vi.fn().mockReturnThis(), in:vi.fn().mockReturnThis(),
    range:async (da:number,a:number) => fallisce ? {error:new Error("offline")} :
      { data:table==="warehouse_movements" ? movimenti.slice(da,a+1) : [],error:null as unknown },
  }));
  render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter>
    <WarehouseItemDetailDialog item={item} open onOpenChange={vi.fn()} onStatusChange={vi.fn()}
      getSupplierName={()=>null} isUpdating={false} readOnly />
  </MemoryRouter></QueryClientProvider>);
  return { filtro, ripristina:()=>{fallisce=false;} };
}

it("somma tutte le pagine, esclude ripartizioni e carichi, sottrae i resi e nasconde i prezzi",async()=>{
  const {filtro}=scheda();
  expect(await screen.findByText("492 pz")).toBeTruthy();
  expect(filtro).toHaveBeenCalledWith("company_id","demo");
  expect(screen.queryByText("Prezzo unitario")).toBeNull();
  expect(screen.queryByText("Totale")).toBeNull();
});

it("un errore non equivale a zero e la lettura è ripetibile",async()=>{
  const {ripristina}=scheda(true);
  await waitFor(()=>expect(screen.getAllByRole("alert")).toHaveLength(3));
  expect(screen.queryByText("0 pz")).toBeNull();
  expect(screen.queryByText(/Nessuna bolla collegata/)).toBeNull();
  expect(screen.queryByText(/Nessun ordine al fornitore/)).toBeNull();
  ripristina();
  screen.getAllByRole("button",{name:"Riprova"}).forEach(b=>fireEvent.click(b));
  expect(await screen.findByText("492 pz")).toBeTruthy();
  expect(screen.getAllByText("0 pz").length).toBeGreaterThan(0);
});
