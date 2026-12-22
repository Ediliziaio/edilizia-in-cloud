import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DaiAppDialog, type PersonaSenzaApp } from "@/components/manodopera/DaiAppDialog";

const m = vi.hoisted(() => ({ salva: vi.fn(), rpc: vi.fn(), invoke: vi.fn(), no: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ company: { name: "Rossi Srl" }, effectiveCompany: { id: "az", name: "Rossi Srl" } }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "az" }));
vi.mock("@/hooks/useAggiornaSchede", () => ({ useAggiornaSchede: () => ({ mutateAsync: m.salva, isPending: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc, functions: { invoke: m.invoke } } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: m.no } }));

const p = (id: string, nome: string, telefono: string | null = null): PersonaSenzaApp => ({ id, employee_id: `e-${id}`, nome, mansione: "Operaio", telefono, updated_at: `v-${id}` });
const PERSONE = [p("a", "Abate Zoe", "333 1112223"), p("b", "Bello Antonio", "333 4445556"), p("c", "Colombo Giovanni")];
const mostra = (persone = PERSONE, altre = 0) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><DaiAppDialog persone={persone} altre={altre} onClose={vi.fn()} /></QueryClientProvider>);
const spunta = (nome: string) => screen.getByRole("checkbox", { name: nome }).getAttribute("aria-checked");
const prepara = () => screen.getByRole("button", { name: /^Prepara i link/ }) as HTMLButtonElement;
const chiesti = () => m.invoke.mock.calls.map((c) => (c[1] as { body: { employee_ids: string[] } }).body.employee_ids);

beforeEach(() => {
  vi.clearAllMocks();
  m.salva.mockResolvedValue({ salvate: ["c"], errori: {} });
  m.rpc.mockResolvedValue({ data: [{ employee_id: "e-b", creato_il: "2026-12-20T10:00:00Z" }], error: null });
  m.invoke.mockImplementation(async (_f: string, { body }: { body: { employee_ids: string[] } }) => ({
    data: { risultati: body.employee_ids.map((id) => ({ employee_id: id, nome: `Persona ${id}`, telefono: null as string | null, url: `https://app/entra/${id}` })) }, error: null as unknown }));
});
afterEach(cleanup);

it("propone chi ha il numero e non ha già un link in tasca; aprire la finestra non ne crea", async () => {
  mostra(PERSONE, 13);
  await screen.findByText("Abate Zoe");
  expect([spunta("Abate Zoe"), spunta("Bello Antonio"), spunta("Colombo Giovanni")]).toEqual(["true", "false", "false"]);
  expect(screen.getByText(/Ha un link del 20 dic/)).toBeTruthy();
  expect(screen.getByText(/Altre 13 persone/)).toBeTruthy();
  expect(m.invoke).not.toHaveBeenCalled();
});

it("scrive il cellulare che manca, lo salva e prepara i link solo dei scelti", async () => {
  mostra();
  await screen.findByText("Abate Zoe");
  const campo = screen.getByLabelText("Cellulare — Colombo Giovanni");
  fireEvent.focus(campo); fireEvent.change(campo, { target: { value: "02 1234567" } }); fireEvent.blur(campo);
  expect(screen.getByText("Il cellulare non torna: controllalo.")).toBeTruthy();
  expect(spunta("Colombo Giovanni")).toBe("false");
  fireEvent.change(campo, { target: { value: "333 1112223" } });
  expect(screen.getByText("Questo numero è già di un'altra persona.")).toBeTruthy(); // si dice, non si blocca
  fireEvent.change(campo, { target: { value: "340 7778889" } });
  fireEvent.click(prepara());
  await waitFor(() => expect(m.invoke).toHaveBeenCalled());
  expect(m.salva.mock.calls[0][0]).toEqual([{ profilo: { id: "c", updated_at: "v-c" }, dati: { telefono: "340 7778889" } }]);
  expect(chiesti()).toEqual([["e-a", "e-c"]]);
  // Il numero appena scritto serve già al link di WhatsApp, anche se il server non lo restituisce ancora.
  const riga = (await screen.findByText("Persona e-c")).closest("li")!;
  expect(within(riga).getByRole("link").getAttribute("href")).toContain("393407778889");
});

it("se il cellulare non si salva il motivo sta accanto al nome e nessun link parte", async () => {
  m.salva.mockResolvedValue({ salvate: [], errori: { c: "Numero già usato." } });
  mostra();
  await screen.findByText("Abate Zoe");
  fireEvent.change(screen.getByLabelText("Cellulare — Colombo Giovanni"), { target: { value: "340 7778889" } });
  fireEvent.click(prepara());
  expect(await screen.findByText("Numero già usato.")).toBeTruthy();
  expect(m.invoke).not.toHaveBeenCalled();
});

it("senza la novità del database funziona lo stesso; oltre cento persone va a blocchi", async () => {
  m.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "non trovata" } });
  mostra(Array.from({ length: 130 }, (_, i) => p(`n${i}`, `Persona ${i}`, `333 1${String(i).padStart(6, "0")}`)));
  await waitFor(() => expect(prepara().textContent).toBe("Prepara i link (130)"));
  fireEvent.click(prepara());
  await waitFor(() => expect(m.invoke).toHaveBeenCalledTimes(2));
  expect(chiesti().map((x) => x.length)).toEqual([100, 30]);
});
