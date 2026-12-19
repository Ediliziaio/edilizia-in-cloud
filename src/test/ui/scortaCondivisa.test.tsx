import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { ScortaCondivisa } from "@/components/acquisti/ScortaCondivisa";
import type { RigaFabbisogno } from "@/lib/acquisti/fabbisogno";

const { from, eq } = vi.hoisted(() => ({ from:vi.fn(), eq:vi.fn().mockReturnThis() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
const riga: RigaFabbisogno = {
  order_item_id:"1", order_id:"a", commessa:"Cantiere A", phase_id:null, fase:null, name:"Viti",
  unita_misura:"pz", supplier_id:null, fornitore:null, previsto:60, ordinato:0, in_bozza:0,
  ricevuto:0, residuo:60, eccedenza:0, unita_diversa:false, stato:"da_ordinare",
  data_serve:null, giorni_consegna:null, ordina_entro:null,
};
function mostra(seconda: Partial<RigaFabbisogno>) {
  render(<QueryClientProvider client={new QueryClient()}><ScortaCondivisa azienda="azienda-test"
    righe={[riga, {...riga, order_item_id:"2", order_id:"b", commessa:"Cantiere B", ...seconda}]} /></QueryClientProvider>);
  fireEvent.click(screen.getByText("Simula ripartizione"));
}
afterEach(() => { cleanup(); vi.clearAllMocks(); });
it("solo lettura, scorta minima unica e scelta esplicita del deposito", async () => {
  const catena = { select:vi.fn().mockReturnThis(), eq, is:vi.fn().mockReturnThis(),
    ilike:vi.fn().mockReturnThis(), order:vi.fn().mockReturnThis(), range:async () => ({ data:[
      {id:"w1",name:"Viti",deposito:{name:"Centrale"},quantity_available:100,min_stock_level:10,unita_misura:"pz"},
      {id:"w2",name:"Viti",deposito:{name:"Nord"},quantity_available:18,min_stock_level:3,unita_misura:"pz"},
    ] }) };
  from.mockReturnValue(catena);
  mostra({});
  const select = await screen.findByRole("combobox");
  expect(screen.queryByText("Da coprire 30 pz")).toBeNull();
  fireEvent.change(select,{target:{value:"w1"}});
  expect(screen.getByText("Da coprire 30 pz")).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: /Nord/ }));
  expect(screen.getByText("Da coprire 15 pz")).toBeTruthy();
  expect(screen.getByText("Nord · 15")).toBeTruthy();
  fireEvent.change(select,{target:{value:"w2"}});
  expect(screen.getByText("Da coprire 105 pz")).toBeTruthy();
  expect(screen.getByText("Cantiere B")).toBeTruthy();
  expect(eq).toHaveBeenCalledWith("company_id","azienda-test");
  expect(eq).toHaveBeenCalledWith("tracking_mode","fungible");
  expect(from).toHaveBeenCalledTimes(1);
});
it("articoli diversi non attivano la ricerca delle scorte", () => {
  mostra({name:"Viti inox"});
  expect(screen.getByText(/Seleziona un solo articolo/)).toBeTruthy();
  expect(from).not.toHaveBeenCalled();
});
it("il trasferimento è solo ipotetico, esclude il cantiere di destinazione e tutela la scorta minima", async () => {
  const articolo = { name:"Viti", min_stock_level:10, quantity_available:50, unita_misura:"pz" };
  const range = vi.fn().mockResolvedValue({data:[
    {...articolo,id:"w1",deposito:{name:"Centrale",linked_order_id:null}},
    {...articolo,id:"w2",deposito:{name:"Destinazione",linked_order_id:"a"}},
    {...articolo,id:"w3",quantity_available:40,deposito:{name:"Sito esterno",linked_order_id:"c"}},
  ]});
  from.mockReturnValue({select:vi.fn().mockReturnThis(),eq,ilike:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),range});
  mostra({previsto:40,ordinato:20,residuo:20});
  fireEvent.change(await screen.findByRole("combobox"),{target:{value:"w1"}});
  expect(screen.queryByText(/Destinazione/)).toBeNull();
  expect(screen.getByText("Da coprire 40 pz")).toBeTruthy();
  const altro = screen.getByRole("checkbox",{name:/Sito esterno/});
  fireEvent.click(altro);
  expect(screen.getByText(/trasferire 30 pz.*acquistare 10 pz/)).toBeTruthy();
  expect(screen.getByText("Da coprire 40 pz")).toBeTruthy();
  fireEvent.click(altro);
  expect(screen.queryByText(/trasferire 30 pz/)).toBeNull();
  expect(range).toHaveBeenCalledWith(0,499);
});
