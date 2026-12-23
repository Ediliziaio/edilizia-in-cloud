/** Regole Google per tutte le aziende (22/12/2026): dicono il vero anche quando non si leggono, e spegnerle chiede conferma. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import AdminGoogleCalendarPolicies from "@/components/admin/settings/AdminGoogleCalendarPolicies";

let valori: Record<string, string>;
beforeEach(() => {
  valori = { google_calendar_allow_two_way: "true", google_calendar_allow_google_to_crm_import: "true" };
  invoke.mockReset().mockImplementation(async (_n: string, { body }: { body: { action: string; settings?: Record<string, string> } }) => {
    if (body.action === "update-settings") { Object.assign(valori, body.settings); return { data: {}, error: null }; }
    return { data: { settings: Object.fromEntries(Object.entries(valori).map(([k, value]) => [k, { value }])) }, error: null };
  });
});
afterEach(cleanup);
const monta = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AdminGoogleCalendarPolicies /></QueryClientProvider>);
const salvataggi = () => invoke.mock.calls.filter(([, o]) => o.body.action === "update-settings").map(([, o]) => o.body.settings);
const DUE = "Sincronizzazione nei due sensi";

it("se la lettura non riesce lo dice, senza interruttori finti spenti", async () => {
  invoke.mockResolvedValue({ data: null, error: { message: "501" } });
  monta();
  expect((await screen.findByRole("alert")).textContent).toContain("Non riesco a leggere le regole.");
  expect(screen.queryByRole("switch")).toBeNull();
});

it("solo le due regole che qualcuno legge", async () => {
  monta();
  await waitFor(() => expect(screen.getByRole("switch", { name: DUE }).getAttribute("aria-checked")).toBe("true"));
  expect(screen.getAllByRole("switch")).toHaveLength(2);
  expect(screen.queryByText(/invitati/)).toBeNull();
});

it("spegnere chiede conferma; senza i due sensi l'importazione è ferma e lo dice", async () => {
  monta();
  await waitFor(() => expect(screen.getByRole("switch", { name: DUE }).getAttribute("aria-checked")).toBe("true"));
  fireEvent.click(screen.getByRole("switch", { name: DUE }));
  expect(salvataggi()).toHaveLength(0);
  fireEvent.click(await screen.findByRole("button", { name: "Spegni per tutte" }));
  await waitFor(() => expect(salvataggi()).toEqual([{ google_calendar_allow_two_way: "false" }]));
  expect(await screen.findByText("Serve la sincronizzazione nei due sensi.")).toBeTruthy();
  expect(screen.getByRole("switch", { name: "Importa eventi Google" })).toHaveProperty("disabled", true);
  // riaccendere non toglie niente a nessuno: niente conferma
  fireEvent.click(screen.getByRole("switch", { name: DUE }));
  await waitFor(() => expect(salvataggi()).toHaveLength(2));
});
