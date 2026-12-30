/** Chi riceve le email delle commesse generali: spente di partenza, le accende l'amministratore. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const stato = vi.hoisted(() => ({ usa: true, errore: null as unknown, erroreScrittura: null as unknown, chiamate: [] as unknown[][], toast: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" } }) }));
vi.mock("@/hooks/useCommesseGenerali", () => ({ useImpostazioniCommesseGenerali: () => ({ attiva: stato.usa }) }));
vi.mock("sonner", () => ({ toast: { error: stato.toast } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (nome: string, argomenti: unknown) => {
      stato.chiamate.push([nome, argomenti]);
      if (nome === "generali_email_imposta") return { data: true, error: stato.erroreScrittura };
      return {
        data: [
          { user_id: "u1", nome: "Anna Bassi", email: "anna@esempio.it", amministratore: true, attiva: false },
          { user_id: "u2", nome: "Luca Neri", email: "luca@esempio.it", amministratore: false, attiva: false },
        ],
        error: stato.errore,
      };
    },
  },
}));
import { ChiRiceveEmailGenerali } from "@/components/notifications/ChiRiceveEmailGenerali";

const apri = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ChiRiceveEmailGenerali /></QueryClientProvider>,
);
const interruttore = (nome: string) => screen.findByRole("switch", { name: `Email delle commesse generali a ${nome}` });

beforeEach(() => { stato.usa = true; stato.errore = null; stato.erroreScrittura = null; stato.chiamate.length = 0; stato.toast.mockClear(); });
afterEach(cleanup);

it("nascono spente, e accenderne una scrive solo quella persona", async () => {
  apri();
  expect(await interruttore("Anna Bassi")).not.toBeChecked();
  expect(screen.getByText("Adesso non le riceve nessuno.")).toBeInTheDocument();
  fireEvent.click(await interruttore("Luca Neri"));
  await waitFor(async () => expect(await interruttore("Luca Neri")).toBeChecked());
  expect(await interruttore("Anna Bassi")).not.toBeChecked();
  expect(stato.chiamate[1]).toEqual(["generali_email_imposta", { p_company: "c1", p_user: "u2", p_attiva: true }]);
  expect(screen.queryByText("Adesso non le riceve nessuno.")).toBeNull();
});

it("se il salvataggio non riesce lo dice e l'interruttore resta com'era", async () => {
  stato.erroreScrittura = { code: "42501", message: "no" };
  apri();
  fireEvent.click(await interruttore("Anna Bassi"));
  await waitFor(() => expect(stato.toast).toHaveBeenCalled());
  expect(await interruttore("Anna Bassi")).not.toBeChecked();
});

it("una lettura fallita non sembra un elenco vuoto", async () => {
  stato.errore = { message: "rete" };
  apri();
  expect(await screen.findByText("Non riesco a leggere chi riceve queste email.")).toBeInTheDocument();
});

it("chi non usa le commesse generali non la vede", () => {
  stato.usa = false;
  const { container } = apri();
  expect(container).toBeEmptyDOMElement();
});
