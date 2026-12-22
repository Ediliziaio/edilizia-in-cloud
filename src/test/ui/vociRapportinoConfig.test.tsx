// Impostazioni → Rapportini → Voci e costi: un prezzo scritto male non cancella quello salvato, una lettura fallita si dice.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({ rotto: false, scritture: [] as unknown[], ko: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: stato.ko } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "a1" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditSettingsOrders: true }) }));
vi.mock("@/integrations/supabase/client", () => {
  const voce = { id: "v1", nome: "Trasporto", unita: "cad", costo_unitario: 12.5, vendita_unitaria: null as number | null, attivo: true, ordine: 0 };
  const lista = () => ({ data: stato.rotto ? null : [voce], error: stato.rotto ? { message: "x" } : null });
  return { supabase: { from: () => ({
    select: () => ({ eq: () => ({
      order: () => ({ order: async () => lista() }),
      maybeSingle: async () => ({ data: { a_mano: false }, error: null as unknown }),
    }) }),
    update: (campi: unknown) => { stato.scritture.push(campi); return { eq: () => ({ select: async () => ({ data: [{ id: "v1" }], error: null as unknown }) }) }; },
  }) } };
});

import VociRapportinoConfig from "@/components/settings/VociRapportinoConfig";

const apri = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><VociRapportinoConfig /></QueryClientProvider>,
);
beforeEach(() => { stato.rotto = false; stato.scritture = []; stato.ko.mockClear(); });
afterEach(cleanup);

it("un prezzo scritto male torna quello di prima e non si salva", async () => {
  apri();
  const costo = await screen.findByRole("textbox", { name: "Costo" });
  expect(costo).toHaveValue("12,5");
  fireEvent.change(costo, { target: { value: "12,5o" } });
  fireEvent.blur(costo);
  expect(stato.scritture).toEqual([]);
  expect(stato.ko).toHaveBeenCalled();
  expect(costo).toHaveValue("12,5");
});

it("uscire dal campo senza cambiare niente non scrive; «1.250,50» sono milleduecentocinquanta e cinquanta", async () => {
  apri();
  const costo = await screen.findByRole("textbox", { name: "Costo" });
  fireEvent.blur(costo);
  expect(stato.scritture).toEqual([]);
  fireEvent.change(costo, { target: { value: "1.250,50" } });
  fireEvent.blur(costo);
  await waitFor(() => expect(stato.scritture).toEqual([{ costo_unitario: 1250.5 }]));
});

it("se la lettura fallisce lo dice, senza mostrare un elenco vuoto", async () => {
  stato.rotto = true;
  apri();
  expect(await screen.findByRole("alert")).toHaveTextContent("Non riesco a leggere queste scelte");
  expect(screen.queryByRole("switch")).toBeNull();
});
