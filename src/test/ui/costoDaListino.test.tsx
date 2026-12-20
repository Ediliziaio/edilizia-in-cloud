import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, it, vi, expect } from "vitest";
import { fireEvent, cleanup, screen, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DatiLavorazione } from "@/components/orders/SchedaVoce";
import type { RigaDistinta } from "@/lib/orders/distintaLavorazioni";

const mock = vi.hoisted(() => ({ allowed: true, leggi: vi.fn(), filtra: vi.fn() }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "demo" }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewSettingsPricing: mock.allowed, canViewCosts: true }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({
  select() { return this; }, eq(k: string, v: string) { mock.filtra(k, v); return this; },
  limit() { return this; }, abortSignal: mock.leggi,
}) } }));
const riga = { voceId: "v", unita: "m²", codice: "A.01", quantita: 10, venduto: 300, costoManodopera: 0, costoMateriali: 0 } as RigaDistinta;
const voce = { descrizione: "Posa", costo_manodopera: 10.5, costo_materiali: 2, unita_misura: "mq" };
const mostra = () => {
  const salva = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><DatiLavorazione riga={riga} vedeCosti vedeVenduto onSalva={salva} /></QueryClientProvider>);
  return salva;
};
beforeEach(() => { vi.clearAllMocks(); mock.allowed = true; });
afterEach(cleanup);

it("compila i costi per codice e unità con conferma senza cambiare il prezzo di vendita", async () => {
  mock.leggi.mockResolvedValue({ data: [voce], count: 1 });
  const salva = mostra();
  expect(mock.leggi).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Cerca costo nel listino"));
  fireEvent.click(await screen.findByText("Compila i costi"));
  expect(mock.filtra).toHaveBeenCalledWith("company_id", "demo");
  expect(mock.filtra).toHaveBeenCalledWith("codice", "A.01");
  expect(salva).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Salva quantità e prezzi"));
  await waitFor(() => expect(salva).toHaveBeenCalledWith(riga, { quantita: 10, unita: "m²", costoManodopera: 10.5, costoMateriali: 2 }));
});

it.each([[ [voce, voce] ], [[{ ...voce, unita_misura: "kg" }]], [[{ ...voce, costo_manodopera: 0, costo_materiali: 0 }]]])("non propone costi ambigui o incompatibili", async data => {
  mock.leggi.mockResolvedValue({ data, count: data.length });
  mostra();
  fireEvent.click(screen.getByText("Cerca costo nel listino"));
  expect(await screen.findByText(/Nessun costo univoco/)).toBeVisible();
  expect(screen.queryByText("Compila i costi")).toBeNull();
});

it("non interroga il listino senza permesso", () => {
  mock.allowed = false;
  mostra();
  expect(screen.queryByText("Cerca costo nel listino")).toBeNull();
  expect(mock.leggi).not.toHaveBeenCalled();
});

it("sceglie i metri cubi e permette di scrivere un’unità personalizzata",async()=>{
  const salva=mostra();
  const campo=screen.getByLabelText("Unità di misura");
  fireEvent.keyDown(screen.getByRole("button",{name:"Scegli unità standard"}),{key:"Enter"});
  fireEvent.click(await screen.findByRole("menuitem",{name:/^m³/}));
  expect(campo).toHaveValue("m³");
  fireEvent.change(campo,{target:{value:"lotto"}});
  fireEvent.click(screen.getByText("Salva quantità e prezzi"));
  expect(salva).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({unita:"lotto",quantita:10}));
});

it("mantiene il rapporto originale del computo e accetta quantità con virgola", () => {
  const salva = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><DatiLavorazione riga={{...riga,quantita:51.9,venduto:213.31}} vedeCosti vedeVenduto onSalva={salva} /></QueryClientProvider>);
  fireEvent.change(screen.getByLabelText("Quantità"),{target:{value:"103,8"}});
  fireEvent.click(screen.getByText("Salva quantità e prezzi"));
  expect(salva).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({quantita:103.8,importo:426.62}));
});
