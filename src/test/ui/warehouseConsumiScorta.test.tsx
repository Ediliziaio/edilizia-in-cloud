import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ConsumiScorta } from "@/components/warehouse/ConsumiScorta";
import type { StockItem } from "@/types/warehouse";

const { filtra, leggi } = vi.hoisted(()=>({filtra:vi.fn().mockReturnThis(),leggi:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:leggi}}));
it("richiede i rapportini in formato JSON solo aprendo il pannello e distingue zero dai dati mancanti",async()=>{
  const eq=vi.fn().mockReturnThis();
  leggi.mockReturnValue({select:vi.fn().mockReturnThis(),eq,is:vi.fn().mockReturnThis(),
    gte:vi.fn().mockReturnThis(),lte:vi.fn().mockReturnThis(),contains:filtra,order:vi.fn().mockReturnThis(),
    range:vi.fn().mockResolvedValue({data:[],error:null})});
  render(<QueryClientProvider client={new QueryClient()}><ConsumiScorta
    item={{id:"art",company_id:"demo",unita_misura:"barre"} as StockItem} disponibile={8}/></QueryClientProvider>);
  expect(leggi).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Consumi e autonomia"));
  expect(await screen.findByText("Dati insufficienti per stimare l’autonomia")).toBeTruthy();
  expect(filtra).toHaveBeenCalledWith("materiali_usati",JSON.stringify([{stock_item_id:"art",provenienza:"magazzino"}]));
  expect(eq).toHaveBeenCalledWith("company_id","demo");
  expect(eq).toHaveBeenCalledWith("stato","approvato");
});
