import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ConsumiScorta } from "@/components/warehouse/ConsumiScorta";
import type { StockItem } from "@/types/warehouse";

const { filtra, leggi } = vi.hoisted(()=>({filtra:vi.fn().mockReturnThis(),leggi:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:leggi}}));
it("richiede i rapportini in formato JSON solo aprendo il pannello e distingue zero dai dati mancanti",async()=>{
  const client = new QueryClient();
  const range = vi.fn().mockResolvedValue({data:[],error:null});
  const eq=vi.fn().mockReturnThis();
  leggi.mockReturnValue({select:vi.fn().mockReturnThis(),eq,is:vi.fn().mockReturnThis(),
    gte:vi.fn().mockReturnThis(),lte:vi.fn().mockReturnThis(),contains:filtra,order:vi.fn().mockReturnThis(),
    range});
  render(<QueryClientProvider client={client}><ConsumiScorta
    item={{id:"art",company_id:"demo",unita_misura:"barre"} as StockItem} disponibile={8}/></QueryClientProvider>);
  expect(leggi).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Consumi e autonomia"));
  expect(await screen.findByText("Dati insufficienti per stimare l’autonomia")).toBeTruthy();
  expect(filtra).toHaveBeenCalledWith("materiali_usati",JSON.stringify([{stock_item_id:"art",provenienza:"magazzino"}]));
  expect(eq).toHaveBeenCalledWith("company_id","demo");
  expect(eq).toHaveBeenCalledWith("stato","approvato");
  const riepilogo = screen.getByText("Ultimi 7 giorni");
  let termina!: (risposta: unknown) => void;
  range.mockReturnValueOnce(new Promise(resolve => { termina = resolve; }));
  const rinnovo = client.invalidateQueries({ queryKey: ["consumi-materiali"] });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  expect(screen.getByText("Ultimi 7 giorni")).toBe(riepilogo);
  await act(async () => { termina({ data: [], error: null }); await rinnovo; });
});
