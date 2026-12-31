import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CodiciFornitori } from "@/components/warehouse/CodiciFornitori";
import type { StockItem } from "@/types/warehouse";

const h = vi.hoisted(() => ({ update: vi.fn(), edita: true, righe: [] as unknown[] }));
vi.mock("@/integrations/supabase/client", () => {
  const catena: Record<string, unknown> = {};
  for (const m of ["eq", "select", "delete", "insert"]) catena[m] = () => catena;
  catena.single = async () => ({ data: { id: "x" }, error: undefined as unknown });
  catena.update = (v: unknown) => { h.update(v); return catena; };
  return { supabase: { from: () => catena } };
});
vi.mock("@/hooks/warehouse/useCodiciFornitori", () => ({ useCodiciFornitori: () => ({ data: h.righe, isSuccess: true, isError: false }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ solaLettura: false }) }));
vi.mock("@/hooks/useMagazzinoAuthorization", () => ({ useMagazzinoAuthorization: () => ({ read: true, catalogo: h.edita }) }));
vi.mock("@/hooks/useArticoliMagazzinoAuthorization", () => ({ useArticoliMagazzinoAuthorization: () => ({ read: true, crea: h.edita }) }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => async () => true }));
vi.mock("@/components/orders/SupplierSelect", () => ({ SupplierSelect: (): null => null }));
afterEach(() => { cleanup(); h.update.mockClear(); });

const mostra = () => render(<QueryClientProvider client={new QueryClient()}>
  <CodiciFornitori item={{ id: "a", company_id: "c" } as StockItem} /></QueryClientProvider>);
const riga = (patch = {}) => ({ id: "x", code: "KL-25", origine: "bolla", attivo: true, suppliers: { name: "Rossi" }, ...patch });

it("dice che il codice viene da una bolla e lo sospende", async () => {
  h.edita = true; h.righe = [riga()];
  mostra();
  expect(screen.getByText("Imparato da una bolla")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Sospendi" }));
  await waitFor(() => expect(h.update).toHaveBeenCalledWith({ attivo: false }));
});
it("un codice sospeso si riattiva", async () => {
  h.edita = true; h.righe = [riga({ attivo: false })];
  mostra();
  expect(screen.getByText("Sospeso")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Riattiva" }));
  await waitFor(() => expect(h.update).toHaveBeenCalledWith({ attivo: true }));
});
it("chi può solo guardare vede il codice ma nessun comando", () => {
  h.edita = false; h.righe = [riga()];
  mostra();
  expect(screen.getByText("KL-25")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});
