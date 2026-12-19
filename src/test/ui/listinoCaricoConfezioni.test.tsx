import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, onTestFinished, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ManualArticleAdder } from "@/components/warehouse/ManualArticleAdder";
import { daConfezioni, erroreQuantitaMovimento, leggiQuantitaMovimento } from "@/lib/magazzino/quantitaMovimento";

const api = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: api }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("applica il costo per pezzo solo al nuovo carico e segnala l'aumento", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const scroll = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  onTestFinished(() => { HTMLElement.prototype.scrollIntoView = scroll; });
  const change = vi.fn();
  const client = new QueryClient();
  client.setQueryData(["manual-adder-stock-listino","az","mag","","carico",true], [{
    id:"s",name:"Tavola",quantity:20,unit_cost:10,unita_misura:"pz",tracking_mode:"fungible",source:"warehouse",
  }]);
  const prima = { clientUuid: "a", stockItemId: "s", itemName: "Tavola", rawCode: "x", trackingMode: "fungible" as const,
    quantity: 3, serialNumbers: [] as string[], scannedAt: 1, purchasePrice: 10 };
  render(<QueryClientProvider client={client}><ManualArticleAdder companyId="az" warehouseId="mag" mode="carico"
    showPurchasePrice entries={[prima]} onEntriesChange={change}/></QueryClientProvider>);
  fireEvent.click(screen.getByRole("combobox"));
  fireEvent.click(await screen.findByRole("option", {name:/Tavola/}));
  fireEvent.click(screen.getByText(/confezioni →/));
  fireEvent.change(screen.getByLabelText("Contenuto confezione"), {target:{value:"100"}});
  fireEvent.change(screen.getByLabelText(/Prezzo acquisto € \/ /), {target:{value:"1500"}});
  fireEvent.click(screen.getByRole("button",{name:"Applica"}));
  expect(screen.getByText("+50% sul medio")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Aggiungi"}));
  expect(change).toHaveBeenCalledWith([prima,expect.objectContaining({quantity:100,purchasePrice:15})]);
});
it("non inventa quantità, non arrotonda le frazioni, respinge conversioni con perdita", () => {
  expect(daConfezioni("1","100","1200")).toEqual({quantita:100,prezzo:"12"});
  expect(daConfezioni("1","3","10")).toBeNull();
  expect(leggiQuantitaMovimento("1,25")).toBe(1.25);
  expect(leggiQuantitaMovimento("")).toBeNull();
  expect(erroreQuantitaMovimento(1.25,true)).toBeTruthy();
});

it("ricontrolla le scorte di famiglia prima di creare una riga di magazzino", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const scroll = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  onTestFinished(() => { HTMLElement.prototype.scrollIntoView = scroll; });
  const q = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({ data: [{name:"Tavola"}] }), insert: vi.fn() };
  api.from.mockReturnValue(q);
  const change = vi.fn();
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  const invalidate = vi.spyOn(client,"invalidateQueries").mockResolvedValue(undefined);
  for (const search of ["","Tavola"]) client.setQueryData(["manual-adder-stock-listino","az","mag",search,"carico",true], [{
    id:"listino:f",family_id:"f",name:"Tavola",quantity:0,unita_misura:"pz",tracking_mode:"fungible",source:"listino",
  }]);
  render(<QueryClientProvider client={client}><ManualArticleAdder companyId="az" warehouseId="mag" mode="carico"
    showPurchasePrice entries={[]} onEntriesChange={change}/></QueryClientProvider>);
  fireEvent.click(screen.getByRole("combobox"));
  fireEvent.click(await screen.findByRole("option", {name:/Tavola/}));
  fireEvent.click(screen.getByRole("button",{name:"Aggiungi"}));
  await waitFor(()=>expect(invalidate).toHaveBeenCalled());
  expect(q.eq.mock.calls).toEqual([["company_id","az"],["warehouse_id","mag"],["article_family_id","f"]]);
  expect(q.insert).not.toHaveBeenCalled();
  expect(change).not.toHaveBeenCalled();
});
