import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { ModificaGeneraleDialog } from "@/components/orders/generali/ModificaGeneraleDialog";

const db = vi.hoisted(() => ({
  rpc: vi.fn().mockResolvedValue({ error: null }),
  from: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  is: vi.fn().mockReturnThis(),
  update: vi.fn().mockReturnThis(),
  maybeSingle: vi.fn().mockResolvedValue({ data: { id: "G" }, error: null }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "A" } }) }));
vi.mock("@/hooks/useGeneraleContratto", () => ({ useDatiContratto: (): { data: null } => ({ data: null }) }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

function apri() {
  const chiudi = vi.fn();
  const r = {
    generale: { id: "G", modello: "sviluppo", nome: "Interna", codice: "INT-01", clienteId: null, valore: 100 },
    permessi: { importi: true, costi: false },
  } as unknown as RiepilogoGenerale;
  render(<QueryClientProvider client={new QueryClient()}>
    <ModificaGeneraleDialog open onOpenChange={chiudi} riepilogo={r} />
  </QueryClientProvider>);
  return { chiudi, codice: screen.getByLabelText("Codice commessa"), salva: screen.getByRole("button", { name: "Salva" }) };
}
it("modifica solo il codice senza cliente e verifica azienda e codice precedente", async () => {
  const { chiudi, codice, salva } = apri();
  fireEvent.change(codice, { target: { value: "  " } });
  expect(salva).toBeDisabled();
  fireEvent.change(codice, { target: { value: " INT-02 " } });
  fireEvent.click(salva);
  await waitFor(() => expect(chiudi).toHaveBeenCalledWith(false));
  expect(db.update).toHaveBeenCalledWith({ order_code: "INT-02" });
  expect(db.eq).toHaveBeenCalledWith("company_id", "A");
  expect(db.eq).toHaveBeenCalledWith("order_code", "INT-01");
  expect(db.eq).toHaveBeenCalledWith("workflow_kind", "generale");
  expect(db.is).toHaveBeenCalledWith("deleted_at", null);
});
it("se cambia anche il nome invia una sola richiesta di modifica", async () => {
  const { chiudi, codice, salva } = apri();
  fireEvent.change(codice, { target: { value: "INT-02" } });
  fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Nuova" } });
  fireEvent.click(salva);
  await waitFor(() => expect(chiudi).toHaveBeenCalledWith(false));
  expect(db.update).not.toHaveBeenCalled();
  expect(db.rpc).toHaveBeenCalledWith("commessa_generale_aggiorna_con_codice", {
    p_nome: "Nuova", p_codice: "INT-02", p_codice_precedente: "INT-01", p_generale_id: "G", p_modello: "sviluppo", p_valore: 100,
  });
});
