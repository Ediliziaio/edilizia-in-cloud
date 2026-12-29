import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SceltaPersonaBusta } from "@/pages/azienda/personale/tabs/SceltaPersonaBusta";
import { ArticoliDoppiCard } from "@/components/warehouse/ArticoliDoppiCard";
import { cercaArticoli } from "@/lib/magazzino/cercaArticoli";
import type { StockItem } from "@/types/warehouse";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditWarehouse: true, isAdmin: true }) }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => async () => true }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("distingue gli omonimi per matricola e richiede una scelta", async () => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  HTMLElement.prototype.scrollIntoView ??= vi.fn();
  const scegli = vi.fn();
  const profili = ["101", "102"].map(id => ({
    id, nome: "Luigi", cognome: "Rossi", matricola: id, codice_fiscale: null as string | null, attivo: id === "102", employee_id: id, user_id: id,
  }));
  render(<SceltaPersonaBusta valore={null} scegli={scegli} profili={profili} obbligatorio />);
  fireEvent.click(screen.getByRole("combobox"));
  fireEvent.change(await screen.findByPlaceholderText(/Nome, matricola/), { target: { value: "luigi 101" } });
  expect(scegli).not.toHaveBeenCalled();
  expect(screen.getAllByRole("option")).toHaveLength(1);
  fireEvent.click(screen.getByText(/Cessato/));
  expect(scegli).toHaveBeenCalledWith("101");
});

it("trova lo stesso materiale con più codici e privilegia quello esatto", () => {
  const colla = { name: "Colla", codiciFornitori: ["KER-A", "ALT-983"] };
  const altro = { name: "Colla KER-A in sacchi" };
  expect(cercaArticoli([altro, colla], "ker-a")).toEqual([colla, altro]);
  expect(cercaArticoli([altro, colla], "983 colla")).toEqual([colla]);
});

it("invia alla fusione il solo doppione selezionato", async () => {
  const item = { id: "a", warehouse_id: "w", name: "Colla", quantity: 3 } as StockItem;
  rpc.mockImplementation(async (nome: string) => nome === "magazzino_articoli_simili"
    ? { data: ["b", "c"].map(id => ({ ...item, id, internal_code: id, nome_identico: true })) }
    : { data: { tolti: 1 } });
  render(<QueryClientProvider client={new QueryClient()}><ArticoliDoppiCard item={item} /></QueryClientProvider>);
  const caselle = await screen.findAllByRole("checkbox");
  const pulsante = screen.getByRole("button", { name: /Unisci in questo/ }) as HTMLButtonElement;
  expect(pulsante.disabled).toBe(true);
  fireEvent.click(caselle[1]);
  fireEvent.click(pulsante);
  await waitFor(() => expect(rpc).toHaveBeenCalledWith("magazzino_unisci_articoli", { p_tieni: "a", p_togli: ["c"] }));
});
