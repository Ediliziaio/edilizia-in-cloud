/**
 * Assistente AI → «Conversazioni precedenti» (22/12/2026).
 * - Le conversazioni con Silvio compaiono, col suo nome (prima l'elenco le toglieva).
 * - Una lettura fallita si dice, non diventa «nessuna conversazione».
 * - Archiviare senza toccare nessuna riga non dice «archiviata».
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const stato = vi.hoisted(() => ({
  conversazioni: { data: [] as unknown, error: null as unknown },
  modifica: { data: [] as unknown, error: null as unknown },
  success: vi.fn(), error: vi.fn(),
  azienda: { id: "azienda-1", name: "Rossi Costruzioni" }, utente: { id: "utente" },
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: stato.azienda, user: stato.utente, role: "company_admin" }) }));
vi.mock("sonner", () => ({ toast: { success: stato.success, error: stato.error, info: vi.fn(), message: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => {
  const catena = (tabella: string) => {
    let scrive = false;
    const b: Record<string, unknown> = {};
    for (const nome of ["select", "eq", "in", "gte", "ilike", "order", "range", "limit", "update", "maybeSingle", "single"]) {
      b[nome] = () => { if (nome === "update") scrive = true; return b; };
    }
    b.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(
      tabella === "ai_personas_public"
        ? { data: [{ persona_key: "silvio", display_name: "Silvio", category: "executive", color: null, icon: null }, { persona_key: "cfo", display_name: "Direttore finanziario", category: "finance", color: null, icon: null }], error: null }
        : scrive ? stato.modifica : stato.conversazioni,
    ).then(ok, ko);
    return b;
  };
  return { supabase: {
    from: catena,
    rpc: async () => ({ data: [{ sessions_count: 2, messages_count: 7, total_cost_eur: 1.5 }], error: null as unknown }),
  } };
});

import AIPersonasSessionsTab from "@/pages/azienda/impostazioni/AIPersonasSessionsTab";

const riga = (id: string, persona_key: string, title: string) => ({
  id, persona_key, title, message_count: 4, total_cost_billed_eur: 0.5, total_tokens_in: 1, total_tokens_out: 1,
  last_message_at: new Date().toISOString(), created_at: new Date().toISOString(), archived: false,
});
function apri() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={client}><AIPersonasSessionsTab /></QueryClientProvider></MemoryRouter>);
}

beforeEach(() => {
  stato.conversazioni = { data: [riga("s1", "silvio", "Quanto devo incassare"), riga("s2", "cfo", "Margine di giugno")], error: null };
  stato.modifica = { data: [], error: null };
  stato.success.mockClear(); stato.error.mockClear();
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("elenca anche le conversazioni con Silvio, ognuna col suo assistente, e i totali del periodo", async () => {
  apri();
  expect(await screen.findByText("Quanto devo incassare")).toBeInTheDocument();
  expect(await screen.findByText(/^Silvio · 4 messaggi/)).toBeInTheDocument();
  expect(screen.getByText(/^Direttore finanziario · 4 messaggi/)).toBeInTheDocument();
  expect(await screen.findByText(/2 conversazioni · 7 messaggi/)).toBeInTheDocument();
});

it("una lettura fallita si dice, e non diventa «nessuna conversazione»", async () => {
  stato.conversazioni = { data: null, error: { message: "Failed to fetch" } };
  apri();
  expect(await screen.findByText("Non riesco a leggere le conversazioni in questo momento.")).toBeInTheDocument();
  expect(screen.queryByText(/Nessuna conversazione/)).toBeNull();
});

it("archiviare senza toccare nessuna riga non dice «archiviata»", async () => {
  apri();
  await screen.findByText("Quanto devo incassare");
  fireEvent.click(screen.getAllByRole("button", { name: "Archivia" })[0]);
  await waitFor(() => expect(stato.error).toHaveBeenCalledWith("Conversazione non aggiornata", { description: "Nessuna conversazione è stata aggiornata." }));
  expect(stato.success).not.toHaveBeenCalled();
});
